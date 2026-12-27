import { useEffect, useRef, useState } from 'react';
import { isDefaultPerformance, readExercises, type Exercise, type PracticeSettings } from '../state/exercise';
import { usePersistentState } from './usePersistentState';
import { useHarmonySettings } from './useHarmonySettings';
import type { MixerApi } from './useMixer';
import type { usePomodoro } from './usePomodoro';
import { isString, writeStored } from '../state/storage';

const KEY = 'study.exercises.v1';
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

/** Count the union of active focus and transport intervals, including the musical tail. */
function usePracticeTime(active: string | null, playing: boolean, focus: boolean) {
    const [items, setItems] = usePersistentState<Exercise[]>(KEY, [], { sanitize: readExercises });
    const latest = useRef(items);
    useEffect(() => { latest.current = items; }, [items]);
    useEffect(() => {
        if (!active || (!playing && !focus)) return;
        let previous = performance.now();
        const commit = () => {
            const now = performance.now();
            const delta = now - previous;
            previous = now;
            if (delta > 0) setItems(list => addPracticeTime(list, active, delta, playing));
        };
        const flush = () => {
            const now = performance.now();
            const next = addPracticeTime(latest.current, active, now - previous, playing);
            previous = now;
            writeStored(KEY, next);
            setItems(next);
        };
        const timer = window.setInterval(commit, 5000);
        window.addEventListener('pagehide', flush);
        return () => {
            clearInterval(timer);
            window.removeEventListener('pagehide', flush);
            commit();
        };
    }, [active, playing, focus, setItems]);
    return { items, setItems };
}

export function useExercises({ mixer, clock, restore, isPlaying, ...settings }: Inputs) {
    const harmony = useHarmonySettings();
    const [selected, setSelected] = useState<string | null>(null);
    const { items, setItems } = usePracticeTime(selected, isPlaying, clock.isActive && clock.mode === 'pomodoro');
    const [recent, remember] = usePersistentState('study.recent', '', isString);
    const last = items.find(item => item.id === recent) ?? items.at(-1);
    const active = items.find(item => item.id === selected);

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
        remember(id);
        setSelected(id);
        if (clock.focusMinutes !== details.minutes) clock.configureFocus(details.minutes);
    }

    function load(item: Exercise) {
        restore(item);
        harmony.restore(item.harmony);
        mixer.restore?.(item.pattern.id, item.channels, item.solo);
        clock.configureFocus(item.minutes);
        remember(item.id);
        setSelected(item.id);
    }

    function remove(id: string) {
        if (id === selected) setSelected(null);
        setItems(list => list.filter(item => item.id !== id));
    }

    return { items, setItems, active, last, save, load, remove, harmony, finish: () => setSelected(null),
        bpm: settings.bpm, rhythm: settings.pattern.name, clock };
}
export type ExerciseLibrary = ReturnType<typeof useExercises>;
