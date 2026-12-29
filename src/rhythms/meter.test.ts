import { describe, it, expect } from 'vitest';
import { clampBpm, getBarDurationSeconds, getClickVelocity, getGroupCount, getMeterGrouping, isCompoundMeter, isGroupStart, isPulseStart, MAX_BPM, MIN_BPM } from './meter';

describe('meter', () => {
    it('clamps and rounds BPM, falling back to 120 for garbage', () => {
        expect(clampBpm(10)).toBe(MIN_BPM);
        expect(clampBpm(999)).toBe(MAX_BPM);
        expect(clampBpm(120.6)).toBe(121);
        expect(clampBpm(NaN)).toBe(120);
        expect(clampBpm(Infinity)).toBe(120);
    });

    it('detects compound meters', () => {
        expect(isCompoundMeter([6, 8])).toBe(true);
        expect(isCompoundMeter([12, 8])).toBe(true);
        expect(isCompoundMeter([9, 8])).toBe(true);
        expect(isCompoundMeter([3, 8])).toBe(false);
        expect(isCompoundMeter([3, 4])).toBe(false);
        expect(getGroupCount([6, 8])).toBe(2);
        expect(getGroupCount([3, 4])).toBe(3);
    });

    it('computes bar length with BPM referring to the quarter note', () => {
        expect(getBarDurationSeconds(120, [4, 4])).toBeCloseTo(2);
        expect(getBarDurationSeconds(120, [6, 8])).toBeCloseTo(1.5);
        expect(getBarDurationSeconds(120, [3, 4])).toBeCloseTo(getBarDurationSeconds(120, [6, 8]));
    });

    it('finds pulses and beat groups even when steps per pulse is not an integer', () => {
        expect([0, 4, 8, 12].every(i => isPulseStart(i, 16, [4, 4]))).toBe(true);
        expect(isPulseStart(2, 16, [4, 4])).toBe(false);
        // 5 steps across a 4/4 bar never align except the downbeat
        expect([1, 2, 3, 4].some(i => isPulseStart(i, 5, [4, 4]))).toBe(false);
        expect(isGroupStart(6, 12, [6, 8])).toBe(true);
        expect(isGroupStart(2, 12, [6, 8])).toBe(false);
    });

    it('returns click accents: downbeat, beat, pulse', () => {
        expect(getClickVelocity(0, 12, [6, 8])).toBe(1);
        expect(getClickVelocity(6, 12, [6, 8])).toBe(0.7);
        expect(getClickVelocity(2, 12, [6, 8])).toBe(0.45);
        expect(getClickVelocity(1, 12, [6, 8])).toBeNull();
    });

    it('uses valid irregular groupings and falls back for invalid groupings', () => {
        expect(getMeterGrouping([7, 8], [2, 2, 3])).toEqual([2, 2, 3]);
        expect(getMeterGrouping([7, 8], [3, 2, 2])).toEqual([3, 2, 2]);
        expect(getMeterGrouping([7, 8], [2, 2, 2])).toEqual([1, 1, 1, 1, 1, 1, 1]);
        expect(getMeterGrouping([6, 8], [2, 3])).toEqual([3, 3]);
        expect(getMeterGrouping([6, 8], [3, 0, 3])).toEqual([3, 3]);
        expect(getGroupCount([7, 8], [2, 2, 3])).toBe(3);
        expect(getGroupCount([7, 8])).toBe(7);
    });

    it.each([
        { grouping: [2, 2, 3], starts7: [0, 2, 4], starts14: [0, 4, 8] },
        { grouping: [3, 2, 2], starts7: [0, 3, 5], starts14: [0, 6, 10] },
    ])('accents 7/8 grouping $grouping on 7 and 14 step grids', ({ grouping, starts7, starts14 }) => {
        const expected7 = Array.from({ length: 7 }, (_, step) => starts7.includes(step) ? (step === 0 ? 1 : 0.7) : 0.45);
        const expected14 = Array.from({ length: 7 }, (_, pulse) => starts14.includes(pulse * 2) ? (pulse === 0 ? 1 : 0.7) : 0.45);
        expect(Array.from({ length: 7 }, (_, step) => getClickVelocity(step, 7, [7, 8], grouping))).toEqual(expected7);
        expect(Array.from({ length: 14 }, (_, step) => getClickVelocity(step, 14, [7, 8], grouping)).filter(v => v !== null)).toEqual(expected14);
        expect(Array.from({ length: 7 }, (_, step) => isGroupStart(step, 7, [7, 8], grouping))).toEqual(
            Array.from({ length: 7 }, (_, step) => starts7.includes(step)),
        );
    });

    it('keeps quarter-note BPM and bar duration unchanged for irregular grouping', () => {
        expect(getBarDurationSeconds(120, [7, 8])).toBeCloseTo(1.75);
    });
});
