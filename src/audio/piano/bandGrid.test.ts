import { describe, it, expect } from 'vitest';
import {
    BOSSA_BAR_PATTERN,
    ZAMBA_BAR_PATTERN,
    buildNeutralBarPattern,
    getBandBarPattern,
    sliceBarEvents,
} from './bandGrid';

describe('bandGrid', () => {
    it('returns native patterns for matching meters and neutral otherwise', () => {
        expect(getBandBarPattern('band_zamba', 3, [3, 4])).toBe(ZAMBA_BAR_PATTERN);
        expect(getBandBarPattern('band_bossa', 4, [4, 4])).toBe(BOSSA_BAR_PATTERN);

        // Without explicit timeSignature, match by barBeats.
        expect(getBandBarPattern('band_zamba', 3)).toBe(ZAMBA_BAR_PATTERN);
        expect(getBandBarPattern('band_bossa', 4)).toBe(BOSSA_BAR_PATTERN);

        // Incompatible meters fall back to neutral per-beat grid.
        expect(getBandBarPattern('band_zamba', 4, [4, 4])).toEqual(buildNeutralBarPattern(4));
        expect(getBandBarPattern('band_zamba', 2, [6, 8])).toEqual(buildNeutralBarPattern(2));
        expect(getBandBarPattern('band_zamba', 3, [9, 8])).toEqual(buildNeutralBarPattern(3));
        expect(getBandBarPattern('band_bossa', 3, [3, 4])).toEqual(buildNeutralBarPattern(3));
        expect(getBandBarPattern('band_bossa', 4, [12, 8])).toEqual(buildNeutralBarPattern(4));
        expect(getBandBarPattern('band_bossa', 5, [5, 4])).toEqual(buildNeutralBarPattern(5));
    });

    it('slices a full bar identically to the sum of adjacent splits (no duplication or drift)', () => {
        const whole = sliceBarEvents(ZAMBA_BAR_PATTERN.piano, 3, 0, 3, 3);
        const first2 = sliceBarEvents(ZAMBA_BAR_PATTERN.piano, 3, 0, 2, 2);
        const last1 = sliceBarEvents(ZAMBA_BAR_PATTERN.piano, 3, 2, 1, 1);

        const combined = [
            ...first2.map(e => e.offset),
            ...last1.map(e => 2 + e.offset),
        ];
        expect(combined).toEqual(whole.map(e => e.offset));
        // Beat 1.5 event rings for 0.8 beats, so at the split (beat 2) it clips to 0.5 s.
        expect(first2[1].duration).toBeCloseTo(0.5, 9);
    });

    it('tiles across multiple bars and across a bar boundary', () => {
        // 2 full bars of bossa bass (8 beats at 1 s/beat)
        const twoBars = sliceBarEvents(BOSSA_BAR_PATTERN.bass, 4, 0, 8, 8);
        expect(twoBars.map(e => e.offset)).toEqual([0, 1.5, 2, 3.5, 4, 5.5, 6, 7.5]);

        // Segment crossing the bar line: beats [3, 5) of 4/4 (last beat of bar 1 + first beat of bar 2)
        const cross = sliceBarEvents(BOSSA_BAR_PATTERN.piano, 4, 3, 2, 2);
        expect(cross.map(e => e.offset)).toEqual([0, 1]);
        expect(cross.map(e => e.duration)).toEqual([0.4, 0.8]);
    });

    it('returns empty for non-positive dimensions or intervals without attacks', () => {
        expect(sliceBarEvents(ZAMBA_BAR_PATTERN.bass, 3, 0, 0, 1)).toEqual([]);
        expect(sliceBarEvents(ZAMBA_BAR_PATTERN.bass, 0, 0, 3, 1)).toEqual([]);
        expect(sliceBarEvents(ZAMBA_BAR_PATTERN.bass, 3, 0, 3, 0)).toEqual([]);
        expect(sliceBarEvents(ZAMBA_BAR_PATTERN.bass, 3, 0.2, 0.5, 0.5)).toEqual([]);
    });
});
