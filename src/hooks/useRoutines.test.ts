import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_PREFIX } from '../state/storage';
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
        expect(hook.result.current.routine.cursor).toEqual({ id: 'routine-1', index: 0, remaining: 60 });
    });

    it('backs up the original log, keeps valid entries, and reloads the repaired history', async () => {
        const valid = { id: 'kept', exercise: 'exercise-1', date: 1, bpm: 80, notes: 'ok', result: 'bien' };
        const invalid = { id: 'broken', exercise: 'exercise-1', date: 2, bpm: 80, notes: 'bad', result: 'bien',
            session: { title: 'Métrica inválida', focusMs: -1, playingMs: 0, elapsedMs: 0 } };
        const original = JSON.stringify([valid, invalid]);
        localStorage.setItem(`${STORAGE_PREFIX}log.v1`, original);
        const library = { takeSession: vi.fn(() => null), bpm: 80, clock: { timeLeft: 0, isActive: false } } as unknown as ExerciseLibrary;

        const first = renderHook(() => useRoutines(library, transport, false));
        await act(async () => { await Promise.resolve(); });

        expect(first.result.current.history).toEqual([valid]);
        expect(localStorage.getItem(`${STORAGE_PREFIX}log.v1.recovery`)).toBe(original);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}log.v1`)!)).toEqual([valid]);
        expect(first.result.current.message).toMatch(/copia local/);
        first.unmount();

        const reloaded = renderHook(() => useRoutines(library, transport, false));
        expect(reloaded.result.current.history).toEqual([valid]);
        expect(reloaded.result.current.message).toBe('');
        expect(localStorage.getItem(`${STORAGE_PREFIX}log.v1.recovery`)).toBe(original);
    });

    it('leaves invalid history untouched and reports the backup failure', async () => {
        const valid = { id: 'kept', exercise: 'exercise-1', date: 1, bpm: 80, notes: 'ok', result: 'bien' };
        const invalid = { id: 'broken', session: { focusMs: -1 } };
        const original = JSON.stringify([valid, invalid]);
        localStorage.setItem(`${STORAGE_PREFIX}log.v1`, original);
        const originalSetItem = Storage.prototype.setItem;
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
            if (key.startsWith(`${STORAGE_PREFIX}log.v1.recovery`)) throw new Error('quota');
            originalSetItem.call(this, key, value);
        });
        const library = { takeSession: vi.fn(() => null), bpm: 80, clock: { timeLeft: 0, isActive: false } } as unknown as ExerciseLibrary;

        const hook = renderHook(() => useRoutines(library, transport, false));
        await act(async () => { await Promise.resolve(); });

        expect(localStorage.getItem(`${STORAGE_PREFIX}log.v1`)).toBe(original);
        expect(hook.result.current.message).toMatch(/No pude guardar una copia/);
        expect(hook.result.current.historyBlocked).toBe(true);
        expect(hook.result.current.history).toEqual([valid]);

        act(() => {
            hook.result.current.setHistory([]);
            hook.result.current.log('exercise-1', 'Bien', 'no guardar');
        });

        expect(hook.result.current.history).toEqual([valid]);
        expect(localStorage.getItem(`${STORAGE_PREFIX}log.v1`)).toBe(original);
        expect(library.takeSession).not.toHaveBeenCalled();
        setItem.mockRestore();
    });

    it.each([
        ['malformed JSON', '[{bad json'],
        ['unknown object', '{"future":"format"}'],
    ])('backs up %s exactly before allowing the next log', async (_name, original) => {
        localStorage.setItem(`${STORAGE_PREFIX}log.v1`, original);
        const library = { takeSession: vi.fn(() => session), bpm: 80,
            clock: { timeLeft: 0, isActive: false } } as unknown as ExerciseLibrary;
        const hook = renderHook(() => useRoutines(library, transport, false));
        await act(async () => { await Promise.resolve(); });

        expect(localStorage.getItem(`${STORAGE_PREFIX}log.v1.recovery`)).toBe(original);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}log.v1`)!)).toEqual([]);
        expect(hook.result.current.historyBlocked).toBe(false);
        expect(hook.result.current.message).toMatch(/copia local/);

        act(() => hook.result.current.log('exercise-1', 'Bien', 'nuevo'));
        expect(hook.result.current.history).toHaveLength(1);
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
