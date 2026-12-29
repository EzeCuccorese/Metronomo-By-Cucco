import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import { isCursor, isRoutine, sanitizeLogHistory, type Cursor, type LogEntry, type Routine, type SessionSnapshot } from '../state/routine';
import { STORAGE_PREFIX } from '../state/storage';
import { transpose } from '../theory/transpose';
import { usePersistentState } from './usePersistentState';
import type { ExerciseLibrary } from './useExercises';
import type { useMetronomeEngine } from './useMetronomeEngine';

export type Transport = Pick<ReturnType<typeof useMetronomeEngine>, 'start' | 'stop' | 'isPlaying'>;

const HISTORY_KEY = 'log.v1';
const HISTORY_BACKUP_KEY = `${HISTORY_KEY}.recovery`;

function backupHistoryBeforeRepair(): boolean {
    try {
        const storageKey = STORAGE_PREFIX + HISTORY_KEY;
        const original = window.localStorage.getItem(storageKey);
        if (original === null) return false;
        for (let attempt = 0; attempt < 1000; attempt++) {
            const suffix = attempt === 0 ? '' : `.${attempt}`;
            const backupKey = STORAGE_PREFIX + HISTORY_BACKUP_KEY + suffix;
            const existing = window.localStorage.getItem(backupKey);
            if (existing === original) return true;
            if (existing !== null) continue;
            window.localStorage.setItem(backupKey, original);
            return window.localStorage.getItem(backupKey) === original;
        }
    } catch {
        return false;
    }
    return false;
}

export function useRoutines(library: ExerciseLibrary, transport: Transport, finishCycle: boolean) {
    const [plans, setPlans] = usePersistentState<Routine[]>('plans.v1', [],
        (v): v is Routine[] => Array.isArray(v) && v.every(isRoutine));
    const historyNeedsRepair = useRef(false);
    const [historyBlocked, blockHistory] = useState(false);
    const [history, setHistory] = usePersistentState<LogEntry[]>(HISTORY_KEY, [], {
        sanitize: value => {
            const entries = sanitizeLogHistory(value);
            if (entries && Array.isArray(value) && entries.length !== value.length) historyNeedsRepair.current = true;
            return entries;
        },
    });
    const [cursor, checkpoint] = usePersistentState<Cursor | null>('cursor.v1', null, isCursor);
    const [engaged, engage] = useState(false);
    const [message, notify] = useState('');
    const [request, launch] = useState(0);
    useEffect(() => {
        queueMicrotask(() => {
            let hasUnreadableHistory = historyNeedsRepair.current;
            try {
                const raw = window.localStorage.getItem(STORAGE_PREFIX + HISTORY_KEY);
                if (raw !== null && !Array.isArray(JSON.parse(raw))) hasUnreadableHistory = true;
            } catch {
                hasUnreadableHistory = true;
            }
            historyNeedsRepair.current = false;
            if (!hasUnreadableHistory) return;
            if (backupHistoryBeforeRepair()) {
                notify('Se quitaron registros inválidos del historial. Guardé una copia local del historial anterior.');
                setHistory(current => [...current]);
            } else {
                blockHistory(true);
                notify('No pude guardar una copia local del historial. No reparé ni sobrescribí esos datos.');
            }
        });
    }, [setHistory]);
    const { clock } = library;
    const current = plans.find(item => item.id === cursor?.id);
    const index = cursor?.index ?? 0;
    const block = current?.blocks[index];

    function stop() {
        engage(false);
        transport.stop();
        library.finish();
        clock.configureFocus(clock.focusMinutes);
        checkpoint(null);
    }

    function enter(plan: Routine, position: number, remaining?: number) {
        const next = plan.blocks[position];
        if (!next) {
            stop();
            notify('Rutina completada');
            return;
        }
        const exercise = library.items.find(item => item.id === next.exercise);
        if (next.exercise && !exercise) {
            stop();
            notify('Falta un ejercicio de esta rutina. Volvé a armar el bloque.');
            return;
        }
        notify('');
        if (exercise) {
            library.load({ ...exercise, harmony: transpose(exercise.harmony, next.shift) });
            launch(n => n + 1);
        } else {
            transport.stop();
            library.finish();
        }
        const seconds = next.minutes * 60;
        clock.runBlock(exercise ? 'pomodoro' : 'break', remaining ?? seconds, seconds);
        checkpoint({ id: plan.id, index: position, remaining: remaining ?? seconds });
        engage(true);
    }

    const { start, isPlaying } = transport;
    // Apply the new pattern and mixer before starting the next block.
    useEffect(() => {
        if (request > 0) void start();
    }, [request, start]);

    const tick = useEffectEvent(() => {
        if (!current || !block || !engaged) return;
        if (clock.timeLeft > 0) {
            if (clock.timeLeft !== cursor?.remaining) checkpoint({ id: current.id, index, remaining: clock.timeLeft });
        } else if (!finishCycle || !isPlaying || !block.exercise) {
            if (block.exercise) recordNaturalEnd(block.exercise);
            enter(current, index + 1);
        }
    });
    useEffect(() => {
        if (!engaged) return;
        const timer = window.setTimeout(tick, 0);
        return () => window.clearTimeout(timer);
    }, [engaged, clock.timeLeft, clock.isActive, isPlaying, finishCycle]);

    function pause() {
        if (clock.isActive) clock.toggle();
        transport.stop();
        engage(false);
    }

    function updateHistory(update: SetStateAction<LogEntry[]>) {
        if (historyBlocked) return;
        setHistory(update);
    }

    function appendLog(exercise: string, result: string, notes: string, session?: SessionSnapshot) {
        if (historyBlocked) return;
        const entry = { id: crypto.randomUUID(), exercise, date: Date.now(), bpm: library.bpm, result, notes,
            ...(session ? { session } : {}) };
        updateHistory(prev => [entry, ...prev]);
    }

    function log(exercise: string, result: string, notes: string) {
        if (historyBlocked) return;
        const session = library.takeSession();
        appendLog(exercise, result, notes, session ?? undefined);
    }

    function recordNaturalEnd(exercise: string) {
        if (historyBlocked) return;
        const session = library.takeSession();
        if (session) appendLog(exercise, '', '', session);
    }

    const extend = () => {
        const seconds = Math.min(7200, clock.timeLeft + 300);
        clock.runBlock(clock.mode, seconds, Math.max(seconds, (block?.minutes ?? 1) * 60), clock.isActive);
    };
    return { plans, setPlans, history, setHistory: updateHistory, historyBlocked, checkpoint, cursor, current, index, block,
        engaged, enter, stop, pause, extend, log, message };
}
export type RoutineControls = ReturnType<typeof useRoutines>;
