import { useEffect, useEffectEvent, useState } from 'react';
import { isCursor, isLogEntry, isRoutine, type Cursor, type LogEntry, type Routine, type SessionSnapshot } from '../state/routine';
import { transpose } from '../theory/transpose';
import { usePersistentState } from './usePersistentState';
import type { ExerciseLibrary } from './useExercises';
import type { useMetronomeEngine } from './useMetronomeEngine';

export type Transport = Pick<ReturnType<typeof useMetronomeEngine>, 'start' | 'stop' | 'isPlaying'>;

export function useRoutines(library: ExerciseLibrary, transport: Transport, finishCycle: boolean) {
    const [plans, setPlans] = usePersistentState<Routine[]>('plans.v1', [],
        (v): v is Routine[] => Array.isArray(v) && v.every(isRoutine));
    const [history, setHistory] = usePersistentState<LogEntry[]>('log.v1', [],
        (v): v is LogEntry[] => Array.isArray(v) && v.every(isLogEntry));
    const [cursor, checkpoint] = usePersistentState<Cursor | null>('cursor.v1', null, isCursor);
    const [engaged, engage] = useState(false);
    const [message, notify] = useState('');
    const [request, launch] = useState(0);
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

    function appendLog(exercise: string, result: string, notes: string, session?: SessionSnapshot) {
        const entry = { id: crypto.randomUUID(), exercise, date: Date.now(), bpm: library.bpm, result, notes,
            ...(session ? { session } : {}) };
        setHistory(prev => [entry, ...prev]);
    }

    function log(exercise: string, result: string, notes: string) {
        const session = library.takeSession();
        appendLog(exercise, result, notes, session ?? undefined);
    }

    function recordNaturalEnd(exercise: string) {
        const session = library.takeSession();
        if (session) appendLog(exercise, '', '', session);
    }

    const extend = () => {
        const seconds = Math.min(7200, clock.timeLeft + 300);
        clock.runBlock(clock.mode, seconds, Math.max(seconds, (block?.minutes ?? 1) * 60), clock.isActive);
    };
    return { plans, setPlans, history, setHistory, checkpoint, cursor, current, index, block, engaged, enter, stop, pause, extend, log, message };
}
export type RoutineControls = ReturnType<typeof useRoutines>;
