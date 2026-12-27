import { describe, it, expect } from 'vitest';
import { harmonyGrid, isHarmonySequence, pulseCount } from './harmonicRhythm';

const bar = { degree: 'I', notes: ['C4'], durationUnits: 2 };
const one = { ...bar, pulses: 1 };
const two = { ...bar, pulses: 2 };

describe('harmonic rhythm', () => {
    it('counts three quarter notes in 3/4 and two dotted quarters in 6/8', () => {
        expect(harmonyGrid([two, one, bar], [3, 4])).toEqual({ segments: 3, indices: [0, 0, 1, 2, 2, 2] });
        expect(harmonyGrid([one, one, bar], [6, 8])).toEqual({ segments: 2, indices: [0, 1, 2, 2] });
        expect(harmonyGrid([one, bar], [12, 8]).indices).toEqual([0, 1, 1, 1, 1]);
    });

    it('keeps previous half bars and never drops an odd-meter chord', () => {
        const half = { ...bar, durationUnits: 1 };
        expect(harmonyGrid([half, bar], [4, 4]).indices).toEqual([0, 1, 1]);
        expect(harmonyGrid([half, one], [3, 4]).indices).toEqual([0, 0, 1]);
        expect(pulseCount({ ...bar, durationUnits: 8 }, 3)).toBe(12);
        expect(harmonyGrid([], [2, 4]).indices).toEqual([]);
    });

    it('rejects unbounded and fractional stored durations', () => {
        expect(isHarmonySequence([one, bar])).toBe(true);
        expect(isHarmonySequence([{ ...one, pulses: 0.5 }])).toBe(false);
        expect(isHarmonySequence([{ ...bar, durationUnits: 1e12 }])).toBe(false);
    });
});
