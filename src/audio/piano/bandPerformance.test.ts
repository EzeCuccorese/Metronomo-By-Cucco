import { describe, it, expect } from 'vitest';
import {
    DEFAULT_PERFORMANCE,
    clampVariation,
    clampVelocity,
    getArticulationFactor,
    isDefaultBandPerformance,
    normalizeSeed,
    randomAt,
    resolveBandPerformanceSeed,
} from './bandPerformance';

describe('bandPerformance', () => {
    it('re-exports deterministic randomAt from performanceSettings', () => {
        const a = randomAt(12345, 'band_zamba:bass:vel', 3, 1);
        const b = randomAt(12345, 'band_zamba:bass:vel', 3, 1);
        expect(a).toBe(b);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(1);

        expect(randomAt(12346, 'band_zamba:bass:vel', 3, 1)).not.toBe(a);
        expect(randomAt(12345, 'band_zamba:piano:vel', 3, 1)).not.toBe(a);
        expect(randomAt(12345, 'band_zamba:bass:vel', 4, 1)).not.toBe(a);
        expect(randomAt(12345, 'band_zamba:bass:vel', 3, 2)).not.toBe(a);
    });

    it('normalizes seeds and variation safely', () => {
        expect(normalizeSeed(-5)).toBe(0);
        expect(normalizeSeed(12345678)).toBe(999999);
        expect(normalizeSeed(42.9)).toBe(42);
        expect(normalizeSeed(Number.NaN)).toBe(0);
        expect(normalizeSeed(Number.POSITIVE_INFINITY)).toBe(0);

        expect(clampVariation(-10)).toBe(0);
        expect(clampVariation(150)).toBe(100);
        expect(clampVariation(Number.NaN)).toBe(0);
    });

    it('resolves explicit performanceSeed ahead of performance.seed', () => {
        const perf = { ...DEFAULT_PERFORMANCE, seed: 42 };
        expect(resolveBandPerformanceSeed(perf, 99)).toBe(99);
        expect(resolveBandPerformanceSeed(perf)).toBe(42);
        expect(resolveBandPerformanceSeed({ ...DEFAULT_PERFORMANCE, seed: null })).toBe(0);
    });

    it('recognises default performance and orders articulation factors', () => {
        expect(isDefaultBandPerformance(undefined)).toBe(true);
        expect(isDefaultBandPerformance(DEFAULT_PERFORMANCE)).toBe(true);
        expect(isDefaultBandPerformance({ ...DEFAULT_PERFORMANCE, seed: 77 })).toBe(true);
        expect(isDefaultBandPerformance({ ...DEFAULT_PERFORMANCE, density: 'light' })).toBe(false);
        expect(isDefaultBandPerformance({ ...DEFAULT_PERFORMANCE, articulation: 'short' })).toBe(false);
        expect(isDefaultBandPerformance({ ...DEFAULT_PERFORMANCE, variation: 20 })).toBe(false);

        expect(getArticulationFactor('short')).toBeLessThan(getArticulationFactor('normal'));
        expect(getArticulationFactor('normal')).toBeLessThan(getArticulationFactor('long'));
        expect(clampVelocity(0.01)).toBe(0.18);
        expect(clampVelocity(1.5)).toBe(0.96);
    });
});
