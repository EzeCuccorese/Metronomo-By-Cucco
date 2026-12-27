/**
 * Bar-relative accompaniment grid helpers for band styles (zamba, bossa, neutral).
 * Patterns are defined once per bar in counted beats so chord splits, pickups and
 * multi-bar sustains stay locked to the bar grid without stretching or duplicating attacks.
 *
 * (ES) Helpers puros de grilla por compás para los estilos de banda.
 */
import type { TimeSignature } from '../../rhythms/meter';

export type BandBassDegree = 'root' | 'fifth';

export interface BandBassEvent {
    offsetBeat: number;
    durationBeats: number;
    velocity: number;
    degree: BandBassDegree;
}

export interface BandPianoEvent {
    offsetBeat: number;
    durationBeats: number;
    velocity: number;
}

export interface BandBarPattern {
    barBeats: number;
    bass: readonly BandBassEvent[];
    piano: readonly BandPianoEvent[];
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
        { offsetBeat: 0, durationBeats: 0.775, velocity: 0.76, degree: 'root' },
        { offsetBeat: 1, durationBeats: 0.775, velocity: 0.58, degree: 'root' },
        { offsetBeat: 2, durationBeats: 0.775, velocity: 0.58, degree: 'fifth' },
    ],
    piano: [
        { offsetBeat: 0, durationBeats: 0.8, velocity: 0.6 },
        { offsetBeat: 1.5, durationBeats: 0.8, velocity: 0.48 },
        { offsetBeat: 2.5, durationBeats: 0.4, velocity: 0.48 },
    ],
};

// 4/4 bossa: anticipated bass and chord hits across the four-beat bar.
export const BOSSA_BAR_PATTERN: BandBarPattern = {
    barBeats: 4,
    bass: [
        { offsetBeat: 0, durationBeats: 0.775, velocity: 0.76, degree: 'root' },
        { offsetBeat: 1.5, durationBeats: 0.35, velocity: 0.58, degree: 'root' },
        { offsetBeat: 2, durationBeats: 0.775, velocity: 0.58, degree: 'fifth' },
        { offsetBeat: 3.5, durationBeats: 0.35, velocity: 0.58, degree: 'fifth' },
    ],
    piano: [
        { offsetBeat: 0, durationBeats: 0.8, velocity: 0.6 },
        { offsetBeat: 1.5, durationBeats: 0.8, velocity: 0.48 },
        { offsetBeat: 2.5, durationBeats: 0.4, velocity: 0.48 },
        { offsetBeat: 3, durationBeats: 0.4, velocity: 0.48 },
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
