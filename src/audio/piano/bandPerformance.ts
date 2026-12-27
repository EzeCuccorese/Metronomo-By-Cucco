/**
 * Pure, deterministic performance variation helpers for band accompaniment
 * (zamba and bossa bass & piano). Keeps the bar pulse locked and preserves
 * whole-bar vs split-chord equivalence.
 *
 * (ES) Helpers puros y deterministas de interpretación para banda (zamba y bossa).
 */
import {
    DEFAULT_PERFORMANCE,
    PERFORMANCE_SEED_MAX,
    PERFORMANCE_VARIATION_MAX,
    randomAt,
} from '../performanceSettings';
import type {
    PerformanceArticulation,
    PerformanceDensity,
    PerformanceSettings,
} from '../performanceSettings';

export type { PerformanceArticulation, PerformanceDensity, PerformanceSettings };
export { DEFAULT_PERFORMANCE, randomAt };

export function normalizeSeed(seed: number): number {
    if (!Number.isFinite(seed)) return 0;
    return Math.max(0, Math.min(PERFORMANCE_SEED_MAX, Math.trunc(seed)));
}

export function clampVariation(variation: number): number {
    if (!Number.isFinite(variation)) return 0;
    return Math.max(0, Math.min(PERFORMANCE_VARIATION_MAX, variation));
}

export function isDefaultBandPerformance(performance?: PerformanceSettings): boolean {
    if (!performance) return true;
    return (
        performance.density === 'normal' &&
        performance.articulation === 'normal' &&
        clampVariation(performance.variation) === 0
    );
}

export function resolveBandPerformanceSeed(
    performance?: PerformanceSettings,
    explicitSeed?: number,
): number {
    if (typeof explicitSeed === 'number' && Number.isFinite(explicitSeed)) {
        return normalizeSeed(explicitSeed);
    }
    if (performance && typeof performance.seed === 'number' && Number.isFinite(performance.seed)) {
        return normalizeSeed(performance.seed);
    }
    return 0;
}

export function getArticulationFactor(articulation: PerformanceArticulation): number {
    switch (articulation) {
        case 'short':
            return 0.55;
        case 'long':
            return 1.35;
        default:
            return 1;
    }
}

export function clampVelocity(velocity: number): number {
    return Math.max(0.18, Math.min(0.96, velocity));
}
