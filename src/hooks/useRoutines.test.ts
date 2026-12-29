import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSnapshot } from '../state/routine';
import type { ExerciseLibrary } from './useExercises';
import { useRoutines } from './useRoutines';

const session: SessionSnapshot = { title: 'Zamba en La', focusMs: 1200, playingMs: 800, elapsedMs: 1500 };
const transport = { start: vi.fn(async () => {}), stop: vi.fn(), isPlaying: false };

function setupRoutine(options: { blocks?: { exercise: string | null; minutes: number; shift: number }[]; playing?: boolean;
    finishCycle?: boolean; sessions?: (SessionSnapshot | null)[] } = {}) {
    const blocks = options.blocks ?? [
        { exercise: 'exercise-1', minutes: 1, shift: 0 },
        { exercise: null, minutes: 1, shift: 0 },
    ];
    const plan = { id: 'routine-1', title: 'Rutina', days: [1], blocks };
    const sessions = [...(options.sessions ?? [session, null])];
    const takeSession = vi.fn(() => sessions.shift() ?? null);
    let setTimeLeft: (seconds: number) => void = () => {};
    const hook = renderHook(({ playing, revision }: { playing: boolean; revision: number }) => {
        const [timeLeft, updateTimeLeft] = useState(0);
        setTimeLeft = updateTimeLeft;
        const clock = {
            timeLeft, isActive: true, focusMinutes: 25, mode: 'pomodoro',
            runBlock: (_mode: string, seconds: number) => updateTimeLeft(seconds),
            configureFocus: vi.fn(), toggle: vi.fn(),
        };
        const library = {
            items: [{ id: 'exercise-1', harmony: {} }], bpm: 80, clock, takeSession,
            load: vi.fn(), finish: vi.fn(),
        } as unknown as ExerciseLibrary;
        const currentTransport = { ...transport, isPlaying: playing };
        return { routine: useRoutines(library, currentTransport, options.finishCycle ?? false), revision };
    }, { initialProps: { playing: options.playing ?? false, revision: 0 } });
    act(() => hook.result.current.routine.setPlans([plan]));
    return { ...hook, takeSession, plan, expire: () => act(() => { setTimeLeft(0); }) };
}

describe('routine session logging', () => {
    afterEach(() => { localStorage.clear(); vi.clearAllMocks(); vi.useRealTimers(); });

    it('attaches a consumed session to the manual log and leaves legacy fields intact', () => {
        const takeSession = vi.fn(() => session);
        const library = { takeSession, bpm: 80, clock: { timeLeft: 0, isActive: false } } as unknown as ExerciseLibrary;
        const { result } = renderHook(() => useRoutines(library, transport, false));

        act(() => result.current.log('exercise-1', 'Bien', 'Revisar el final'));

        expect(takeSession).toHaveBeenCalledOnce();
        expect(result.current.history).toEqual([expect.objectContaining({
            exercise: 'exercise-1', result: 'Bien', notes: 'Revisar el final', bpm: 80, session,
        })]);
    });

    it('does not consume session measurements on pause', () => {
        vi.useFakeTimers();
        const hook = setupRoutine();
        act(() => hook.result.current.routine.enter(hook.plan, 0));
        act(() => { vi.advanceTimersByTime(1); });
        act(() => hook.result.current.routine.pause());
        hook.expire();
        act(() => { vi.advanceTimersByTime(1); });

        expect(hook.takeSession).not.toHaveBeenCalled();
        expect(hook.result.current.routine.history).toEqual([]);
    });

    it('closes once and advances naturally from exercise to a break across rerenders', () => {
        vi.useFakeTimers();
        const hook = setupRoutine();
        act(() => hook.result.current.routine.enter(hook.plan, 0));
        act(() => { vi.advanceTimersByTime(1); });
        hook.expire();
        act(() => { vi.advanceTimersByTime(1); });
        hook.rerender({ playing: false, revision: 1 });
        act(() => { vi.advanceTimersByTime(1); });

        expect(hook.result.current.routine.index).toBe(1);
        expect(hook.result.current.routine.block?.exercise).toBeNull();
        expect(hook.takeSession).toHaveBeenCalledOnce();
        expect(hook.result.current.routine.history).toHaveLength(1);
        expect(hook.result.current.routine.history[0].session).toEqual(session);
    });

    it('waits for playback to stop when finishCycle is enabled, then closes the last block once', () => {
        vi.useFakeTimers();
        const hook = setupRoutine({ blocks: [{ exercise: 'exercise-1', minutes: 1, shift: 0 }],
            playing: true, finishCycle: true });
        act(() => hook.result.current.routine.enter(hook.plan, 0));
        act(() => { vi.advanceTimersByTime(1); });
        hook.expire();
        act(() => { vi.advanceTimersByTime(1); });

        expect(hook.takeSession).not.toHaveBeenCalled();
        expect(hook.result.current.routine.index).toBe(0);

        hook.rerender({ playing: false, revision: 1 });
        act(() => { vi.advanceTimersByTime(1); });
        hook.rerender({ playing: false, revision: 2 });
        act(() => { vi.advanceTimersByTime(1); });

        expect(hook.takeSession).toHaveBeenCalledOnce();
        expect(hook.result.current.routine.history).toHaveLength(1);
        expect(hook.result.current.routine.message).toBe('Rutina completada');
    });

    it('does not duplicate the manual session when the same exercise later ends naturally', () => {
        vi.useFakeTimers();
        const hook = setupRoutine();
        act(() => hook.result.current.routine.enter(hook.plan, 0));
        act(() => { vi.advanceTimersByTime(1); });
        act(() => hook.result.current.routine.log('exercise-1', 'Bien', 'Cierre manual'));
        hook.expire();
        act(() => { vi.advanceTimersByTime(1); });

        expect(hook.takeSession).toHaveBeenCalledTimes(2);
        expect(hook.result.current.routine.history).toHaveLength(1);
        expect(hook.result.current.routine.history[0].session).toEqual(session);
        expect(hook.result.current.routine.history[0].notes).toBe('Cierre manual');
    });
});
