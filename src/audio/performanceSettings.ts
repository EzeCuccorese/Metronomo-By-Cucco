/**
 * Shared performance variation settings and deterministic per-position PRNG.
 * Used by the Scheduler, DrumSynthesizer and piano accompaniment without
 * affecting the guide click or practice-silence decisions.
 *
 * (ES) Configuración compartida de interpretación reproducible y azar determinista.
 */

import {
    ARRANGEMENT_BREAK_INTERVALS,
    DEFAULT_ARRANGEMENT_CUES,
    isArrangementCues,
} from './arrangementCues';
import type { ArrangementCues } from './arrangementCues';

export const PERFORMANCE_SEED_MIN = 0;
export const PERFORMANCE_SEED_MAX = 999999;
export const PERFORMANCE_HUMANIZE_MAX_MS = 30;
export const PERFORMANCE_VARIATION_MAX = 100;

export const PERFORMANCE_DENSITIES = ['light', 'normal', 'full'] as const;
export type PerformanceDensity = typeof PERFORMANCE_DENSITIES[number];

export const PERFORMANCE_ARTICULATIONS = ['short', 'normal', 'long'] as const;
export type PerformanceArticulation = typeof PERFORMANCE_ARTICULATIONS[number];

export interface PerformanceSettings {
    /** Fixed integer seed in 0..999999, or null to pick a fresh seed on start. */
    seed: number | null;
    /** Random microtiming deviation window in ms (0..30) for instruments only. */
    humanizeMs: number;
    /** Accompaniment rhythmic density. */
    density: PerformanceDensity;
    /** Accompaniment note articulation / gate feel. */
    articulation: PerformanceArticulation;
    /** Subtle velocity and phrasing variation amount (0..100). */
    variation: number;
    /** Optional intro, periodic breaks and final-bar ending cues. */
    cues?: ArrangementCues;
}

export const DEFAULT_PERFORMANCE: PerformanceSettings = {
    seed: null,
    humanizeMs: 0,
    density: 'normal',
    articulation: 'normal',
    variation: 0,
};

const isDensity = (value: unknown): value is PerformanceDensity =>
    typeof value === 'string' && (PERFORMANCE_DENSITIES as readonly string[]).includes(value);

const isArticulation = (value: unknown): value is PerformanceArticulation =>
    typeof value === 'string' && (PERFORMANCE_ARTICULATIONS as readonly string[]).includes(value);

const isValidSeed = (value: unknown): value is number | null =>
    value === null ||
    (typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= PERFORMANCE_SEED_MIN &&
        value <= PERFORMANCE_SEED_MAX);

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function isDefaultArrangementCues(cues: ArrangementCues): boolean {
    return (
        cues.intro === DEFAULT_ARRANGEMENT_CUES.intro &&
        cues.breakEvery === DEFAULT_ARRANGEMENT_CUES.breakEvery &&
        cues.ending === DEFAULT_ARRANGEMENT_CUES.ending
    );
}

function clampCues(cues: ArrangementCues | undefined): ArrangementCues | undefined {
    if (cues === undefined || cues === null || typeof cues !== 'object' || Array.isArray(cues)) {
        return undefined;
    }
    const normalized: ArrangementCues = {
        intro: typeof cues.intro === 'boolean' ? cues.intro : DEFAULT_ARRANGEMENT_CUES.intro,
        breakEvery: typeof cues.breakEvery === 'number' && (ARRANGEMENT_BREAK_INTERVALS as readonly number[]).includes(cues.breakEvery)
            ? cues.breakEvery
            : DEFAULT_ARRANGEMENT_CUES.breakEvery,
        ending: typeof cues.ending === 'boolean' ? cues.ending : DEFAULT_ARRANGEMENT_CUES.ending,
    };
    return isDefaultArrangementCues(normalized) ? undefined : normalized;
}

export function isPerformanceSettings(value: unknown): value is PerformanceSettings {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const candidate = value as Record<string, unknown>;
    return (
        isValidSeed(candidate.seed) &&
        isFiniteInRange(candidate.humanizeMs, 0, PERFORMANCE_HUMANIZE_MAX_MS) &&
        isDensity(candidate.density) &&
        isArticulation(candidate.articulation) &&
        isFiniteInRange(candidate.variation, 0, PERFORMANCE_VARIATION_MAX) &&
        (candidate.cues === undefined || isArrangementCues(candidate.cues))
    );
}

/** Clamps untrusted numeric fields and falls back invalid enums to safe defaults. */
export function clampPerformanceSettings(settings: PerformanceSettings): PerformanceSettings {
    const seed = settings.seed === null
        ? null
        : Number.isFinite(settings.seed)
            ? Math.min(PERFORMANCE_SEED_MAX, Math.max(PERFORMANCE_SEED_MIN, Math.round(settings.seed)))
            : null;
    const humanizeMs = Number.isFinite(settings.humanizeMs)
        ? Math.min(PERFORMANCE_HUMANIZE_MAX_MS, Math.max(0, settings.humanizeMs))
        : 0;
    const variation = Number.isFinite(settings.variation)
        ? Math.min(PERFORMANCE_VARIATION_MAX, Math.max(0, settings.variation))
        : 0;
    const cues = clampCues(settings.cues);

    return {
        seed,
        humanizeMs,
        density: isDensity(settings.density) ? settings.density : DEFAULT_PERFORMANCE.density,
        articulation: isArticulation(settings.articulation) ? settings.articulation : DEFAULT_PERFORMANCE.articulation,
        variation,
        ...(cues !== undefined ? { cues } : {}),
    };
}

/** Picks a fresh non-cryptographic seed in [0, 999999]. */
export function createPerformanceSeed(): number {
    return Math.floor(Math.random() * (PERFORMANCE_SEED_MAX + 1));
}

function hashString(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/**
 * Deterministic, stateless, non-cryptographic pseudo-random number in [0, 1).
 * Independent across seed, lane name, bar index and event index.
 */
export function randomAt(seed: number, lane: string, bar: number, index: number): number {
    const s = Number.isFinite(seed) ? Math.trunc(seed) | 0 : 0;
    const b = Number.isFinite(bar) ? Math.trunc(bar) | 0 : 0;
    const i = Number.isFinite(index) ? Math.trunc(index) | 0 : 0;

    let h = Math.imul(s ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ hashString(lane), 0xc2b2ae35);
    h = Math.imul(h ^ b, 0x27d4eb2f);
    h = Math.imul(h ^ i, 0x165667b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;

    return (h >>> 0) / 0x100000000;
}
