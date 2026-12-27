import { describe, it, expect } from 'vitest';
import {
    BOSSA_BAR_PATTERN,
    ZAMBA_BAR_PATTERN,
    buildNeutralBarPattern,
    getBandBarPattern,
    sliceBandBarEvents,
    sliceBarEvents,
} from './bandGrid';
import { DEFAULT_PERFORMANCE } from './bandPerformance';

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

    describe('sliceBandBarEvents performance options', () => {
        it('returns exact default slices when performance is omitted or default', () => {
            const base = sliceBarEvents(ZAMBA_BAR_PATTERN.bass, 3, 0, 3, 3);
            expect(sliceBandBarEvents(ZAMBA_BAR_PATTERN.bass, ZAMBA_BAR_PATTERN.fullBass, 3, 0, 3, 3, {
                lane: 'band_zamba:bass',
            })).toEqual(base);
            expect(sliceBandBarEvents(ZAMBA_BAR_PATTERN.bass, ZAMBA_BAR_PATTERN.fullBass, 3, 0, 3, 3, {
                lane: 'band_zamba:bass',
                performance: DEFAULT_PERFORMANCE,
                barIndex: 2,
                performanceSeed: 123,
            })).toEqual(base);
        });

        it('gives light more space and full metric-appropriate optional hits without overlap', () => {
            const lightZambaBass = sliceBandBarEvents(ZAMBA_BAR_PATTERN.bass, ZAMBA_BAR_PATTERN.fullBass, 3, 0, 3, 3, {
                lane: 'band_zamba:bass',
                performance: { ...DEFAULT_PERFORMANCE, density: 'light' },
            });
            expect(lightZambaBass.map(e => e.offset)).toEqual([0, 2]);

            const fullZambaBass = sliceBandBarEvents(ZAMBA_BAR_PATTERN.bass, ZAMBA_BAR_PATTERN.fullBass, 3, 0, 3, 3, {
                lane: 'band_zamba:bass',
                performance: { ...DEFAULT_PERFORMANCE, density: 'full' },
            });
            expect(fullZambaBass.map(e => e.offset)).toEqual([0, 1, 2, 2.5]);

            const lightBossaBass = sliceBandBarEvents(BOSSA_BAR_PATTERN.bass, BOSSA_BAR_PATTERN.fullBass, 4, 0, 4, 4, {
                lane: 'band_bossa:bass',
                performance: { ...DEFAULT_PERFORMANCE, density: 'light' },
            });
            expect(lightBossaBass.map(e => e.offset)).toEqual([0, 2]);

            const fullBossaPiano = sliceBandBarEvents(BOSSA_BAR_PATTERN.piano, BOSSA_BAR_PATTERN.fullPiano, 4, 0, 4, 4, {
                lane: 'band_bossa:piano',
                performance: { ...DEFAULT_PERFORMANCE, density: 'full' },
            });
            expect(fullBossaPiano.map(e => e.offset)).toEqual([0, 1, 1.5, 2.5, 3, 3.5]);
            for (let i = 0; i < fullBossaPiano.length - 1; i++) {
                expect(fullBossaPiano[i].offset + fullBossaPiano[i].duration).toBeLessThanOrEqual(fullBossaPiano[i + 1].offset + 1e-9);
            }
        });

        it('applies distinct short, normal and long articulations capped by next attack and segment end', () => {
            const short = sliceBandBarEvents(BOSSA_BAR_PATTERN.piano, BOSSA_BAR_PATTERN.fullPiano, 4, 0, 4, 4, {
                lane: 'band_bossa:piano',
                performance: { ...DEFAULT_PERFORMANCE, articulation: 'short' },
            });
            const normal = sliceBandBarEvents(BOSSA_BAR_PATTERN.piano, BOSSA_BAR_PATTERN.fullPiano, 4, 0, 4, 4, {
                lane: 'band_bossa:piano',
                performance: DEFAULT_PERFORMANCE,
            });
            const long = sliceBandBarEvents(BOSSA_BAR_PATTERN.piano, BOSSA_BAR_PATTERN.fullPiano, 4, 0, 4, 4, {
                lane: 'band_bossa:piano',
                performance: { ...DEFAULT_PERFORMANCE, articulation: 'long' },
            });

            expect(short[0].duration).toBeLessThan(normal[0].duration);
            expect(normal[0].duration).toBeLessThan(long[0].duration);
            // Beat 2.5 event is followed by beat 3.0 (0.5 beat gap), so long must not cross 3.0.
            expect(long[2].offset + long[2].duration).toBeLessThan(long[3].offset);
            // Last event never exceeds segment end.
            expect(long[3].offset + long[3].duration).toBeLessThanOrEqual(4 + 1e-9);
        });

        it('keeps split-bar variation strictly equivalent to the whole bar', () => {
            const opts = {
                lane: 'band_zamba:piano',
                performance: {
                    seed: 777,
                    humanizeMs: 0,
                    density: 'full' as const,
                    articulation: 'long' as const,
                    variation: 80,
                },
                barIndex: 5,
            };
            const whole = sliceBandBarEvents(ZAMBA_BAR_PATTERN.piano, ZAMBA_BAR_PATTERN.fullPiano, 3, 0, 3, 3, opts);
            const first2 = sliceBandBarEvents(ZAMBA_BAR_PATTERN.piano, ZAMBA_BAR_PATTERN.fullPiano, 3, 0, 2, 2, opts);
            const last1 = sliceBandBarEvents(ZAMBA_BAR_PATTERN.piano, ZAMBA_BAR_PATTERN.fullPiano, 3, 2, 1, 1, opts);

            const combinedOffsets = [...first2.map(e => e.offset), ...last1.map(e => 2 + e.offset)];
            const combinedVelocities = [...first2.map(e => e.velocity), ...last1.map(e => e.velocity)];
            expect(combinedOffsets).toEqual(whole.map(e => e.offset));
            expect(combinedVelocities).toEqual(whole.map(e => e.velocity));
        });
    });
});
