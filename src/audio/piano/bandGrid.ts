/**
 * Bar-relative accompaniment grid helpers for band styles (zamba, bossa, neutral).
 * Patterns are defined once per bar in counted beats so chord splits, pickups and
 * multi-bar sustains stay locked to the bar grid without stretching or duplicating attacks.
 *
 * (ES) Helpers puros de grilla por compás para los estilos de banda.
 */
import type { TimeSignature } from '../../rhythms/meter';
import {
    clampVariation,
    clampVelocity,
    getArticulationFactor,
    isDefaultBandPerformance,
    randomAt,
    resolveBandPerformanceSeed,
} from './bandPerformance';
import type { PerformanceDensity, PerformanceSettings } from './bandPerformance';

export type BandBassDegree = 'root' | 'fifth';
export type BandEventRole = 'core' | 'support' | 'optional';

export interface BandBassEvent {
    offsetBeat: number;
    durationBeats: number;
    velocity: number;
    degree: BandBassDegree;
    /** Structural importance: core attacks remain in light density. */
    role?: BandEventRole;
    /** Canonical slot inside the bar for deterministic variation. */
    slot?: number;
}

export interface BandPianoEvent {
    offsetBeat: number;
    durationBeats: number;
    velocity: number;
    /** Structural importance: core attacks remain in light density. */
    role?: BandEventRole;
    /** Canonical slot inside the bar for deterministic variation. */
    slot?: number;
}

export interface BandBarPattern {
    barBeats: number;
    bass: readonly BandBassEvent[];
    piano: readonly BandPianoEvent[];
    /** Metric-appropriate optional support hits enabled only in 'full' density. */
    fullBass?: readonly BandBassEvent[];
    fullPiano?: readonly BandPianoEvent[];
}

export interface SlicedBandEvent<T> {
    offset: number;
    duration: number;
    velocity: number;
    event: T;
}

const EPS = 1e-9;

// 3/4 zamba: three quarter-note bass pulses crossed against two dotted-quarter piano hits (and an upbeat).
export const ZAMBA_BAR_PATTERN: BandBarPattern = {
    barBeats: 3,
    bass: [
        { offsetBeat: 0, durationBeats: 0.775, velocity: 0.76, degree: 'root', role: 'core' },
        { offsetBeat: 1, durationBeats: 0.775, velocity: 0.58, degree: 'root', role: 'support' },
        { offsetBeat: 2, durationBeats: 0.775, velocity: 0.58, degree: 'fifth', role: 'core' },
    ],
    piano: [
        { offsetBeat: 0, durationBeats: 0.8, velocity: 0.6, role: 'core' },
        { offsetBeat: 1.5, durationBeats: 0.8, velocity: 0.48, role: 'core' },
        { offsetBeat: 2.5, durationBeats: 0.4, velocity: 0.48, role: 'support' },
    ],
    fullBass: [
        { offsetBeat: 2.5, durationBeats: 0.35, velocity: 0.46, degree: 'fifth', role: 'optional' },
    ],
    fullPiano: [
        { offsetBeat: 1, durationBeats: 0.38, velocity: 0.42, role: 'optional' },
    ],
};

// 4/4 bossa: anticipated bass and chord hits across the four-beat bar.
export const BOSSA_BAR_PATTERN: BandBarPattern = {
    barBeats: 4,
    bass: [
        { offsetBeat: 0, durationBeats: 0.775, velocity: 0.76, degree: 'root', role: 'core' },
        { offsetBeat: 1.5, durationBeats: 0.35, velocity: 0.58, degree: 'root', role: 'support' },
        { offsetBeat: 2, durationBeats: 0.775, velocity: 0.58, degree: 'fifth', role: 'core' },
        { offsetBeat: 3.5, durationBeats: 0.35, velocity: 0.58, degree: 'fifth', role: 'support' },
    ],
    piano: [
        { offsetBeat: 0, durationBeats: 0.8, velocity: 0.6, role: 'core' },
        { offsetBeat: 1.5, durationBeats: 0.8, velocity: 0.48, role: 'core' },
        { offsetBeat: 2.5, durationBeats: 0.4, velocity: 0.48, role: 'support' },
        { offsetBeat: 3, durationBeats: 0.4, velocity: 0.48, role: 'core' },
    ],
    fullBass: [
        { offsetBeat: 3, durationBeats: 0.35, velocity: 0.45, degree: 'fifth', role: 'optional' },
    ],
    fullPiano: [
        { offsetBeat: 1, durationBeats: 0.38, velocity: 0.4, role: 'optional' },
        { offsetBeat: 3.5, durationBeats: 0.38, velocity: 0.42, role: 'optional' },
    ],
};

/** Neutral per-beat pattern for meters without a style-specific arrangement. */
export function buildNeutralBarPattern(barBeats: number): BandBarPattern {
    const count = Math.max(1, Math.round(barBeats));
    const bass: BandBassEvent[] = [];
    const piano: BandPianoEvent[] = [];
    for (let b = 0; b < count; b++) {
        bass.push({
            offsetBeat: b,
            durationBeats: 0.85,
            velocity: b === 0 ? 0.72 : 0.54,
            degree: 'root',
        });
        piano.push({
            offsetBeat: b,
            durationBeats: 0.9,
            velocity: b === 0 ? 0.6 : 0.48,
        });
    }
    return { barBeats: count, bass, piano };
}

/**
 * Selects the bar pattern for a band style and meter, falling back to a neutral
 * per-beat pattern whenever the meter does not match the style's native bar.
 */
export function getBandBarPattern(
    style: 'band_zamba' | 'band_bossa',
    barBeats: number,
    timeSignature?: TimeSignature,
): BandBarPattern {
    const isExactMeter = (expected: TimeSignature) =>
        !timeSignature || (timeSignature[0] === expected[0] && timeSignature[1] === expected[1]);

    if (style === 'band_zamba' && barBeats === 3 && isExactMeter([3, 4])) {
        return ZAMBA_BAR_PATTERN;
    }
    if (style === 'band_bossa' && barBeats === 4 && isExactMeter([4, 4])) {
        return BOSSA_BAR_PATTERN;
    }
    return buildNeutralBarPattern(barBeats);
}

/**
 * Extracts and clips events falling inside `[barBeatOffset, barBeatOffset + beats)`
 * across one or more bars. Attacks outside the interval are dropped; attacks
 * ringing past `barBeatOffset + beats` are clipped to the interval end.
 */
export function sliceBarEvents<T extends { offsetBeat: number; durationBeats: number; velocity: number }>(
    events: readonly T[],
    barBeats: number,
    barBeatOffset: number,
    beats: number,
    durationSeconds: number,
): SlicedBandEvent<T>[] {
    if (!(barBeats > 0) || !(beats > 0) || !(durationSeconds > 0)) return [];

    const start = barBeatOffset;
    const end = barBeatOffset + beats;
    const beatSeconds = durationSeconds / beats;
    const firstBar = Math.floor(start / barBeats);
    const lastBar = Math.floor((end - EPS) / barBeats);
    const sliced: SlicedBandEvent<T>[] = [];

    for (let bar = firstBar; bar <= lastBar; bar++) {
        const barStart = bar * barBeats;
        for (const event of events) {
            const eventStart = barStart + event.offsetBeat;
            if (eventStart < start - EPS || eventStart >= end - EPS) continue;
            const clippedBeats = Math.min(event.durationBeats, end - eventStart);
            if (clippedBeats <= EPS) continue;
            sliced.push({
                offset: Math.max(0, eventStart - start) * beatSeconds,
                duration: clippedBeats * beatSeconds,
                velocity: event.velocity,
                event,
            });
        }
    }

    return sliced;
}

export interface BandSlicePerformanceOptions {
    lane: string;
    performance?: PerformanceSettings;
    barIndex?: number;
    performanceSeed?: number;
}

interface BarSlotEvent<T> {
    event: T;
    slot: number;
    role: BandEventRole;
}

function buildEffectiveBarEvents<T extends { offsetBeat: number; durationBeats: number; velocity: number; role?: BandEventRole; slot?: number }>(
    baseEvents: readonly T[],
    fullEvents: readonly T[] | undefined,
    lane: string,
    absBar: number,
    seed: number,
    density: PerformanceDensity,
    variationRatio: number,
): BarSlotEvent<T>[] {
    const merged: BarSlotEvent<T>[] = (density === 'full' && fullEvents ? [...baseEvents, ...fullEvents] : [...baseEvents])
        .sort((a, b) => a.offsetBeat - b.offsetBeat)
        .map((event, idx) => ({
            event,
            slot: event.slot ?? idx,
            role: event.role ?? 'core',
        }));

    if (density === 'light') {
        return merged.filter(item => item.role === 'core');
    }
    if (density === 'full') {
        if (variationRatio === 0) return merged;
        const keepOptionalProb = 1 - 0.35 * variationRatio;
        return merged.filter(item => {
            if (item.role !== 'optional') return true;
            return randomAt(seed, `${lane}:opt`, absBar, item.slot) < keepOptionalProb;
        });
    }
    return merged;
}

interface BarTimingContext {
    barBeats: number;
    baseBar: number;
    start: number;
    end: number;
    beatSeconds: number;
    lane: string;
    seed: number;
    variationRatio: number;
    articulationFactor: number;
}

function findNextAttackStart<T extends { offsetBeat: number }>(
    active: readonly BarSlotEvent<T>[],
    index: number,
    bar: number,
    barStart: number,
    barBeats: number,
    getBarEvents: (bar: number) => BarSlotEvent<T>[],
): number {
    if (index + 1 < active.length) {
        return barStart + active[index + 1].event.offsetBeat;
    }
    const nextBar = getBarEvents(bar + 1);
    return nextBar.length > 0 ? (bar + 1) * barBeats + nextBar[0].event.offsetBeat : Infinity;
}

function computePerformedSlice<T extends { offsetBeat: number; durationBeats: number; velocity: number }>(
    item: BarSlotEvent<T>,
    eventStart: number,
    nextAttackStart: number,
    absBar: number,
    ctx: BarTimingContext,
): SlicedBandEvent<T> | null {
    const { event, slot } = item;
    const durJitter = ctx.variationRatio > 0
        ? 1 + (randomAt(ctx.seed, `${ctx.lane}:dur`, absBar, slot) * 2 - 1) * 0.12 * ctx.variationRatio
        : 1;
    let targetDurationBeats = event.durationBeats * ctx.articulationFactor * durJitter;

    if (Number.isFinite(nextAttackStart)) {
        const gapBeats = Math.max(0, nextAttackStart - eventStart);
        const releaseGap = Math.min(0.02, gapBeats * 0.05);
        const maxBeforeNext = Math.max(0, gapBeats - releaseGap);
        if (targetDurationBeats > maxBeforeNext) {
            targetDurationBeats = maxBeforeNext;
        }
    }

    const clippedBeats = Math.min(targetDurationBeats, ctx.end - eventStart);
    if (clippedBeats <= EPS) return null;

    const velSwing = event.offsetBeat === 0 ? 0.08 : 0.16;
    const velJitter = ctx.variationRatio > 0
        ? 1 + (randomAt(ctx.seed, `${ctx.lane}:vel`, absBar, slot) * 2 - 1) * velSwing * ctx.variationRatio
        : 1;
    const velocity = ctx.variationRatio > 0 ? clampVelocity(event.velocity * velJitter) : event.velocity;

    return {
        offset: Math.max(0, eventStart - ctx.start) * ctx.beatSeconds,
        duration: clippedBeats * ctx.beatSeconds,
        velocity,
        event,
    };
}

function slicePerformedBar<T extends { offsetBeat: number; durationBeats: number; velocity: number }>(
    bar: number,
    ctx: BarTimingContext,
    getBarEvents: (bar: number) => BarSlotEvent<T>[],
    out: SlicedBandEvent<T>[],
): void {
    const barStart = bar * ctx.barBeats;
    const active = getBarEvents(bar);
    for (let i = 0; i < active.length; i++) {
        const eventStart = barStart + active[i].event.offsetBeat;
        if (eventStart < ctx.start - EPS || eventStart >= ctx.end - EPS) continue;
        const nextAttackStart = findNextAttackStart(active, i, bar, barStart, ctx.barBeats, getBarEvents);
        const item = computePerformedSlice(active[i], eventStart, nextAttackStart, ctx.baseBar + bar, ctx);
        if (item) out.push(item);
    }
}

/**
 * Slices bar events while applying reproducible density, articulation and
 * per-bar velocity/duration variations. Attack offsets remain strictly locked
 * to the bar grid, and durations are bounded by both the next kept attack in
 * the same lane and the segment end.
 */
export function sliceBandBarEvents<T extends { offsetBeat: number; durationBeats: number; velocity: number; role?: BandEventRole; slot?: number }>(
    baseEvents: readonly T[],
    fullEvents: readonly T[] | undefined,
    barBeats: number,
    barBeatOffset: number,
    beats: number,
    durationSeconds: number,
    options: BandSlicePerformanceOptions,
): SlicedBandEvent<T>[] {
    if (isDefaultBandPerformance(options.performance)) {
        return sliceBarEvents(baseEvents, barBeats, barBeatOffset, beats, durationSeconds);
    }
    if (!(barBeats > 0) || !(beats > 0) || !(durationSeconds > 0)) return [];

    const perf = options.performance!;
    const ctx: BarTimingContext = {
        barBeats,
        baseBar: Math.trunc(options.barIndex ?? 0),
        start: barBeatOffset,
        end: barBeatOffset + beats,
        beatSeconds: durationSeconds / beats,
        lane: options.lane,
        seed: resolveBandPerformanceSeed(perf, options.performanceSeed),
        variationRatio: clampVariation(perf.variation) / 100,
        articulationFactor: getArticulationFactor(perf.articulation),
    };

    const barCache = new Map<number, BarSlotEvent<T>[]>();
    const getBarEvents = (bar: number): BarSlotEvent<T>[] => {
        const cached = barCache.get(bar);
        if (cached) return cached;
        const built = buildEffectiveBarEvents(baseEvents, fullEvents, ctx.lane, ctx.baseBar + bar, ctx.seed, perf.density, ctx.variationRatio);
        barCache.set(bar, built);
        return built;
    };

    const firstBar = Math.floor(ctx.start / barBeats);
    const lastBar = Math.floor((ctx.end - EPS) / barBeats);
    const sliced: SlicedBandEvent<T>[] = [];
    for (let bar = firstBar; bar <= lastBar; bar++) {
        slicePerformedBar(bar, ctx, getBarEvents, sliced);
    }
    return sliced;
}
