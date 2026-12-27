import { describe, expect, it } from 'vitest';
import {
    DEFAULT_PERFORMANCE,
    PERFORMANCE_HUMANIZE_MAX_MS,
    PERFORMANCE_SEED_MAX,
    PERFORMANCE_VARIATION_MAX,
    clampPerformanceSettings,
    createPerformanceSeed,
    isPerformanceSettings,
    randomAt,
} from './performanceSettings';
import type { PerformanceSettings } from './performanceSettings';

describe('performanceSettings', () => {
    it('exports safe neutral defaults', () => {
        expect(DEFAULT_PERFORMANCE).toEqual({
            seed: null,
            humanizeMs: 0,
            density: 'normal',
            articulation: 'normal',
            variation: 0,
        });
        expect(isPerformanceSettings(DEFAULT_PERFORMANCE)).toBe(true);
    });

    it('validates PerformanceSettings shapes and ranges', () => {
        const valid: PerformanceSettings = {
            seed: 123456,
            humanizeMs: 12.5,
            density: 'light',
            articulation: 'short',
            variation: 80,
        };
        expect(isPerformanceSettings(valid)).toBe(true);
        expect(isPerformanceSettings({ ...valid, seed: 0 })).toBe(true);
        expect(isPerformanceSettings({ ...valid, seed: PERFORMANCE_SEED_MAX })).toBe(true);
        expect(isPerformanceSettings({ ...valid, seed: null })).toBe(true);
        expect(isPerformanceSettings({ ...valid, humanizeMs: PERFORMANCE_HUMANIZE_MAX_MS })).toBe(true);
        expect(isPerformanceSettings({ ...valid, variation: PERFORMANCE_VARIATION_MAX })).toBe(true);

        expect(isPerformanceSettings(null)).toBe(false);
        expect(isPerformanceSettings([])).toBe(false);
        expect(isPerformanceSettings({ ...valid, seed: -1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, seed: PERFORMANCE_SEED_MAX + 1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, seed: 1.5 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, humanizeMs: -0.1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, humanizeMs: PERFORMANCE_HUMANIZE_MAX_MS + 1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, humanizeMs: Number.NaN })).toBe(false);
        expect(isPerformanceSettings({ ...valid, variation: -1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, variation: PERFORMANCE_VARIATION_MAX + 1 })).toBe(false);
        expect(isPerformanceSettings({ ...valid, variation: Number.POSITIVE_INFINITY })).toBe(false);
        expect(isPerformanceSettings({ ...valid, density: 'dense' })).toBe(false);
        expect(isPerformanceSettings({ ...valid, articulation: 'legato' })).toBe(false);
    });

    it('clamps out-of-range values and restores invalid enums', () => {
        expect(clampPerformanceSettings({
            seed: -5,
            humanizeMs: 99,
            density: 'invalid' as PerformanceSettings['density'],
            articulation: 'invalid' as PerformanceSettings['articulation'],
            variation: 150,
        })).toEqual({
            seed: 0,
            humanizeMs: PERFORMANCE_HUMANIZE_MAX_MS,
            density: 'normal',
            articulation: 'normal',
            variation: PERFORMANCE_VARIATION_MAX,
        });

        expect(clampPerformanceSettings({
            seed: Number.NaN,
            humanizeMs: Number.POSITIVE_INFINITY,
            density: 'full',
            articulation: 'long',
            variation: -20,
        })).toEqual({
            seed: null,
            humanizeMs: 0,
            density: 'full',
            articulation: 'long',
            variation: 0,
        });
    });

    it('generates integer seeds within [0, 999999]', () => {
        for (let i = 0; i < 100; i++) {
            const seed = createPerformanceSeed();
            expect(Number.isInteger(seed)).toBe(true);
            expect(seed).toBeGreaterThanOrEqual(0);
            expect(seed).toBeLessThanOrEqual(PERFORMANCE_SEED_MAX);
        }
    });

    describe('randomAt', () => {
        it('is deterministic and stays strictly within [0, 1)', () => {
            for (let bar = 0; bar < 50; bar++) {
                for (let idx = 0; idx < 16; idx++) {
                    const a = randomAt(42, 'drum-timing', bar, idx);
                    const b = randomAt(42, 'drum-timing', bar, idx);
                    expect(a).toBe(b);
                    expect(a).toBeGreaterThanOrEqual(0);
                    expect(a).toBeLessThan(1);
                }
            }
        });

        it('separates streams across seed, lane, bar and index', () => {
            const base = randomAt(42, 'drum-timing', 1, 2);
            expect(randomAt(43, 'drum-timing', 1, 2)).not.toBe(base);
            expect(randomAt(42, 'practice-silence', 1, 2)).not.toBe(base);
            expect(randomAt(42, 'drum-velocity:kick', 1, 2)).not.toBe(base);
            expect(randomAt(42, 'drum-timing', 2, 2)).not.toBe(base);
            expect(randomAt(42, 'drum-timing', 1, 3)).not.toBe(base);
        });

        it('handles non-finite inputs without returning NaN', () => {
            const val = randomAt(Number.NaN, 'lane', Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
            expect(Number.isFinite(val)).toBe(true);
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThan(1);
        });
    });
});
