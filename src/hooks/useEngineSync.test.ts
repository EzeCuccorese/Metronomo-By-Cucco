import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Melody } from '../audio/piano/melody';
import { useHarmonySync } from './useEngineSync';
import { usePianoSession } from './usePianoSession';
import { usePersistentState } from './usePersistentState';
import { STORAGE_PREFIX, isNumber } from '../state/storage';

const engine = () => ({ setHarmonyProgression: vi.fn(), setHarmonyVolume: vi.fn(), setAccompanimentStyle: vi.fn() });
const put = (key: string, value: unknown) => localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
const step = (degree: string, durationUnits: number, notes: string[]) => ({ id: degree, degree, durationUnits, notes });

describe('useHarmonySync', () => {
    afterEach(() => localStorage.clear());

    it('pushes the stored progression, style and volume with no card mounted', () => {
        put('harmony.sequence', [step('I', 2, ['C4', 'E4', 'G4']), step('V', 1, ['G3', 'B3', 'D4'])]);
        put('harmony.style', 'zamba_base');
        put('harmony.volume', 0.5);
        const e = engine();
        renderHook(() => useHarmonySync(e));
        // One entry per half bar: I lasts 2, V lasts 1.
        expect(e.setHarmonyProgression).toHaveBeenLastCalledWith([['C4', 'E4', 'G4'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']]);
        expect(e.setAccompanimentStyle).toHaveBeenLastCalledWith('zamba_base');
        expect(e.setHarmonyVolume).toHaveBeenLastCalledWith(0.5);
    });

    it('sends an empty progression and the defaults when nothing is stored', () => {
        const e = engine();
        const { result } = renderHook(() => useHarmonySync(e));
        expect(e.setHarmonyProgression).toHaveBeenLastCalledWith([]);
        expect(e.setAccompanimentStyle).toHaveBeenLastCalledWith('pad');
        expect(e.setHarmonyVolume).toHaveBeenLastCalledWith(0.3);
        expect(result.current).toBe('C mayor · sin acordes');
    });

    it('summarises the key, mode and degrees', () => {
        put('harmony.key', 'D');
        put('harmony.mode', 'minor');
        put('harmony.sequence', [step('i', 2, ['D4']), step('v', 2, ['A3'])]);
        const { result } = renderHook(() => useHarmonySync(engine()));
        expect(result.current).toBe('D menor · i–v');
    });

    it('follows edits made by a card that is mounted later (same persisted key)', () => {
        const e = engine();
        renderHook(() => useHarmonySync(e));
        const card = renderHook(() => usePersistentState<unknown[]>('harmony.sequence', [], (v): v is unknown[] => Array.isArray(v)));
        act(() => card.result.current[1]([step('IV', 2, ['F4', 'A4', 'C5'])]));
        expect(e.setHarmonyProgression).toHaveBeenLastCalledWith([['F4', 'A4', 'C5'], ['F4', 'A4', 'C5']]);
        // And the mirrored value is not written back (no ping-pong between instances).
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)!)).toHaveLength(1);
    });

    it('ignores a corrupt stored sequence', () => {
        put('harmony.sequence', [{ degree: 'I' }]);
        const e = engine();
        renderHook(() => useHarmonySync(e));
        expect(e.setHarmonyProgression).toHaveBeenLastCalledWith([]);
    });

    it('prefers setHarmonySequence when provided by the engine so meter changes rebuild inside Scheduler', () => {
        const stored = [step('I', 2, ['C4', 'E4', 'G4']), step('V', 2, ['G3', 'B3', 'D4'])];
        put('harmony.sequence', stored);
        const e = { ...engine(), setHarmonySequence: vi.fn() };
        const { result, rerender } = renderHook(
            ({ meter }: { meter: [number, number] }) => useHarmonySync(e, meter),
            { initialProps: { meter: [3, 4] as [number, number] } },
        );
        expect(result.current).toBe('C mayor · I–V');
        expect(e.setHarmonySequence).toHaveBeenLastCalledWith(stored, undefined);
        expect(e.setHarmonyProgression).not.toHaveBeenCalled();

        rerender({ meter: [4, 4] });
        expect(result.current).toBe('C mayor · I–V');
        expect(e.setHarmonySequence).toHaveBeenLastCalledWith(stored, undefined);
        expect(e.setHarmonyProgression).not.toHaveBeenCalled();
    });

    it('passes irregular grouping to the fallback harmony grid and rebuilds it when grouping changes', () => {
        const stored = [
            { ...step('A', 1, ['C4']), pulses: 1 },
            { ...step('B', 1, ['G4']), pulses: 1 },
        ];
        put('harmony.sequence', stored);
        const e = engine();
        const { rerender } = renderHook(
            ({ grouping }: { grouping: readonly number[] }) => useHarmonySync(e, [7, 8], grouping),
            { initialProps: { grouping: [2, 2, 3] } },
        );
        const firstGrid = e.setHarmonyProgression.mock.calls.at(-1)?.[1];
        expect(firstGrid?.segments).toBe(7);
        expect(firstGrid?.attackSlots).toEqual([0, 2, 4, 7, 9, 11]);

        rerender({ grouping: [3, 2, 2] });
        const secondGrid = e.setHarmonyProgression.mock.calls.at(-1)?.[1];
        expect(secondGrid?.segments).toBe(7);
        expect(secondGrid?.attackSlots).toEqual([0, 3, 5, 7, 10, 12]);
        expect(e.setHarmonyProgression).toHaveBeenCalledTimes(2);
    });
});

describe('usePianoSession', () => {
    afterEach(() => localStorage.clear());
    const take = { bars: 1, subdivision: 4, notes: [{ step: 0, midi: 60, velocity: 0.9, length: 1 }] };

    it('loops the stored melody', () => {
        put('piano.melody.v1', take);
        let playingMelody: Melody | null | undefined;
        const setMelody = (melody: Melody | null) => { playingMelody = melody; };
        renderHook(() => usePianoSession({ setMelody, subscribeMelodyRecorded: () => () => {} }));
        expect(playingMelody).toEqual(take);
    });

    it('sends nothing to loop when the loop is switched off', () => {
        put('piano.melody.v1', take);
        put('piano.settings', { octave: 3, computerKeys: false, scale: 'none', bars: 2, loop: false });
        let playingMelody: Melody | null | undefined;
        const setMelody = (melody: Melody | null) => { playingMelody = melody; };
        renderHook(() => usePianoSession({ setMelody, subscribeMelodyRecorded: () => () => {} }));
        expect(playingMelody).toBeNull();
    });

    it('does not mirror unrelated keys', () => {
        const a = renderHook(() => usePersistentState('n', 0, isNumber));
        const b = renderHook(() => usePersistentState('other', 0, isNumber));
        act(() => a.result.current[1](5));
        expect(b.result.current[0]).toBe(0);
    });
});
