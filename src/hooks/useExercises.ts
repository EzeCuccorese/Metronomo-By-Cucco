import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import { isDefaultPerformance, readExercises, type Exercise, type PracticeSettings } from '../state/exercise';
import { usePersistentState } from './usePersistentState';
import { useHarmonySettings } from './useHarmonySettings';
import type { MixerApi } from './useMixer';
import type { usePomodoro } from './usePomodoro';
import { isNumber, isPlainObject, isString, readStored, writeStored } from '../state/storage';
import type { SessionSnapshot } from '../state/routine';

const KEY = 'study.exercises.v1';
const SESSION_KEY = 'study.exercise-session.v1';
type SavedSession = { exerciseId: string; snapshot: SessionSnapshot };
type Clock = ReturnType<typeof usePomodoro>;
type Inputs = PracticeSettings & {
    mixer: MixerApi;
    isPlaying: boolean;
    clock: Clock;
    restore: (saved: PracticeSettings) => void;
};
export type Details = Pick<Exercise, 'title' | 'notes' | 'comfortable' | 'minutes'>;

export function addPracticeTime(list: Exercise[], id: string, ms: number, playing: boolean) {
    return list.map(item => item.id !== id ? item : {
        ...item, elapsedMs: item.elapsedMs + ms, playingMs: item.playingMs + (playing ? ms : 0),
    });
}

const emptySession = (title: string): SessionSnapshot => ({ title, focusMs: 0, playingMs: 0, elapsedMs: 0 });
const isSavedSession = (value: unknown): value is SavedSession => {
    if (!isPlainObject(value) || !isString(value.exerciseId) || !isPlainObject(value.snapshot)) return false;
    const snapshot = value.snapshot;
    return isString(snapshot.title) && isNumber(snapshot.focusMs) && snapshot.focusMs >= 0 &&
        isNumber(snapshot.playingMs) && snapshot.playingMs >= 0 &&
        isNumber(snapshot.elapsedMs) && snapshot.elapsedMs >= 0;
};

/** Count the union of active focus and transport intervals, including the musical tail. */
function usePracticeTime(selected: string | null, patternId: string, title: string, playing: boolean, focus: boolean) {
    const [items, setItemsState] = usePersistentState<Exercise[]>(KEY, [], { sanitize: readExercises });
    const latest = useRef(items);
    const setItems = useCallback((update: SetStateAction<Exercise[]>) => {
        const nextItems = typeof update === 'function' ? update(latest.current) : update;
        latest.current = nextItems;
        setItemsState(nextItems);
    }, [setItemsState]);
    const [savedSession, setSavedSession] = usePersistentState<SavedSession | null>(SESSION_KEY, null, value =>
        value === null || isSavedSession(value));
    const active = items.some(item => item.id === selected && item.pattern.id === patternId) &&
        savedSession?.exerciseId === selected ? selected : null;
    const latestSession = useRef(savedSession);
    const flushCurrent = useRef<() => void>(() => {});
    const skipCleanupFlush = useRef<(() => void) | null>(null);
    useEffect(() => { latest.current = items; }, [items]);
    useEffect(() => { latestSession.current = savedSession; }, [savedSession]);

    useEffect(() => {
        if (!active) return;
        if (latestSession.current?.exerciseId === active && latestSession.current.snapshot.title === title) return;
        const next: SavedSession = latestSession.current?.exerciseId === active
            ? { exerciseId: active, snapshot: { ...latestSession.current.snapshot, title } }
            : { exerciseId: active, snapshot: emptySession(title) };
        latestSession.current = next;
        setSavedSession(next);
    }, [active, title, setSavedSession]);

    const session = active && savedSession?.exerciseId === active ? savedSession.snapshot : active ? emptySession(title) : null;
    const commit = useCallback((id: string, sessionTitle: string, delta: number, wasPlaying: boolean, wasFocused: boolean) => {
        if (!(delta > 0)) return;
        const nextItems = addPracticeTime(latest.current, id, delta, wasPlaying);
        latest.current = nextItems;
        setItems(nextItems);
        if (latestSession.current && latestSession.current.exerciseId !== id) return;
        const previous = latestSession.current?.exerciseId === id ? latestSession.current.snapshot : emptySession(sessionTitle);
        const next: SavedSession = { exerciseId: id, snapshot: {
            title: sessionTitle,
            focusMs: previous.focusMs + (wasFocused ? delta : 0),
            playingMs: previous.playingMs + (wasPlaying ? delta : 0),
            elapsedMs: previous.elapsedMs + delta,
        } };
        latestSession.current = next;
        setSavedSession(next);
    }, [setItems, setSavedSession]);

    useEffect(() => {
        if (!active || (!playing && !focus)) return;
        let previous = performance.now();
        const flush = () => {
            const now = performance.now();
            const delta = now - previous;
            previous = now;
            commit(active, title, delta, playing, focus);
        };
        flushCurrent.current = flush;
        const persist = () => {
            flush();
            writeStored(KEY, latest.current);
            writeStored(SESSION_KEY, latestSession.current);
        };
        const timer = window.setInterval(flush, 5000);
        window.addEventListener('pagehide', persist);
        return () => {
            clearInterval(timer);
            window.removeEventListener('pagehide', persist);
            if (skipCleanupFlush.current === flush) skipCleanupFlush.current = null;
            else flush();
            flushCurrent.current = () => {};
        };
    }, [active, title, playing, focus, commit]);

    function takeSession(): SessionSnapshot | null {
        if (!active) return null;
        flushCurrent.current();
        const previous = latestSession.current?.exerciseId === active
            ? latestSession.current.snapshot : emptySession(title);
        if (previous.elapsedMs <= 0) return null;
        const closed = { ...previous };
        const next: SavedSession = { exerciseId: active, snapshot: emptySession(title) };
        latestSession.current = next;
        setSavedSession(next);
        writeStored(SESSION_KEY, next);
        return closed;
    }
    const activate = useCallback((id: string, sessionTitle: string) => {
        const previous = latestSession.current?.exerciseId === id
            ? latestSession.current.snapshot : emptySession(sessionTitle);
        const next: SavedSession = { exerciseId: id, snapshot: { ...previous, title: sessionTitle } };
        latestSession.current = next;
        setSavedSession(next);
    }, [setSavedSession]);
    const deactivate = useCallback(() => {
        const flush = flushCurrent.current;
        skipCleanupFlush.current = flush;
        flush();
        flushCurrent.current = () => {};
        latestSession.current = null;
        setSavedSession(null);
        writeStored(SESSION_KEY, null);
    }, [setSavedSession]);
    return { items, setItems, session, takeSession, activate, deactivate };
}

export function useExercises({ mixer, clock, restore, isPlaying, ...settings }: Inputs) {
    const harmony = useHarmonySettings();
    const storedSession = readStored<SavedSession | null>(SESSION_KEY, null, value => value === null || isSavedSession(value));
    const [selected, setSelected] = useState<string | null>(() => storedSession?.exerciseId ?? null);
    const [sessionTitle, setSessionTitle] = useState(storedSession?.snapshot.title ?? '');
    const [recent, remember] = usePersistentState('study.recent', '', isString);
    const { items, setItems, session, takeSession, activate, deactivate } = usePracticeTime(
        selected, settings.pattern.id, sessionTitle, isPlaying, clock.isActive && clock.mode === 'pomodoro',
    );
    const last = items.find(item => item.id === recent) ?? items.at(-1);
    const selectedExercise = items.find(item => item.id === selected);
    const isPatternMismatch = Boolean(selectedExercise && selectedExercise.pattern.id !== settings.pattern.id);
    const active = !isPatternMismatch && session ? selectedExercise : undefined;

    useEffect(() => {
        if (!selected || !isPatternMismatch) return;
        deactivate();
    }, [selected, isPatternMismatch, deactivate]);

    function save(details: Details, existing?: Exercise) {
        const id = existing?.id ?? crypto.randomUUID();
        const { performance, ...baseSettings } = settings;
        const hasCustomPerformance = performance !== undefined && !isDefaultPerformance(performance);
        const snapshot: Omit<Exercise, 'elapsedMs' | 'playingMs'> = {
            ...baseSettings, ...details, id, harmony: harmony.settings,
            channels: mixer.channels, solo: [...mixer.solo],
            ...(hasCustomPerformance ? { performance } : {}),
        };
        setItems(list => existing
            ? list.map(item => {
                if (item.id !== id) return item;
                const next: Exercise = { ...item, ...snapshot };
                if (!hasCustomPerformance) delete next.performance;
                return next;
            })
            : [...list, { ...snapshot, elapsedMs: 0, playingMs: 0 }]);
        setSessionTitle(details.title);
        remember(id);
        activate(id, details.title);
        setSelected(id);
        if (clock.focusMinutes !== details.minutes) clock.configureFocus(details.minutes);
    }

    function load(item: Exercise) {
        restore(item);
        harmony.restore(item.harmony);
        mixer.restore?.(item.pattern.id, item.channels, item.solo);
        clock.configureFocus(item.minutes);
        setSessionTitle(item.title);
        remember(item.id);
        activate(item.id, item.title);
        setSelected(item.id);
    }

    function remove(id: string) {
        if (id === selected) {
            deactivate();
            setSelected(null);
        }
        setItems(list => list.filter(item => item.id !== id));
    }

    return { items, setItems, active, last, save, load, remove, harmony, session, takeSession,
        finish: () => { deactivate(); setSelected(null); },
        bpm: settings.bpm, rhythm: settings.pattern.name, clock };
}
export type ExerciseLibrary = ReturnType<typeof useExercises>;
