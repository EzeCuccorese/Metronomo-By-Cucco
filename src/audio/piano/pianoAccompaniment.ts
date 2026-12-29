/**
 * Piano accompaniment patterns for one harmonic segment (half bar or whole bar).
 * Pure: returns the notes to schedule, the Scheduler sends them to the PianoSampler.
 *
 * (ES) Patrones de acompañamiento de piano para un segmento armónico.
 */
import { noteToMidi, voiceLead } from './notes';
import type { ChordVoicing } from '../../theory/harmonicRhythm';
import { resolveBassPitchForChord } from '../harmonyVoicing';
import type { ScheduledNote } from './melody';
import type { TimeSignature } from '../../rhythms/meter';
import {
    BOSSA_BAR_PATTERN,
    ZAMBA_BAR_PATTERN,
    getBandBarPattern,
    sliceBandBarEvents,
    sliceBarEvents,
} from './bandGrid';
import { isDefaultBandPerformance } from './bandPerformance';
import type { PerformanceSettings } from './bandPerformance';

export const PIANO_STYLES = ['piano', 'piano_arpeggio', 'band_zamba', 'band_bossa'] as const;
export type PianoStyle = typeof PIANO_STYLES[number];

export const isPianoStyle = (style: string): style is PianoStyle =>
    (PIANO_STYLES as readonly string[]).includes(style);

export interface PianoSegment {
    /** Chord as note names, e.g. ["C4", "E4", "G4"]. */
    chord: readonly string[];
    /** Upper voices of the previous segment (MIDI), for voice leading. */
    previous: readonly number[];
    /** Segment length in seconds. */
    duration: number;
    /** Counted beats in the segment (2 in a 4/4 half bar, 3 in a 3/4 bar, 1 in a 6/8 half bar). */
    beats: number;
    /** Pulses per beat: 2 in simple meters (eighths), 3 in compound meters (eighths of a dotted quarter). */
    pulsesPerBeat: number;
    /** Real 0-based position of the segment start within the bar, in counted beats. */
    barBeatOffset?: number;
    /** Total counted beats per bar (3 in 3/4, 4 in 4/4, 2 in 6/8). */
    barBeats?: number;
    /** Active meter, used to fall back to a neutral pattern when incompatible with a band style. */
    timeSignature?: TimeSignature;
    /** Optional reproducible performance settings (density, articulation, variation). */
    performance?: PerformanceSettings;
    /** Absolute 0-based bar index for reproducible bar-by-bar variation. */
    barIndex?: number;
    /** Active seed chosen by the Scheduler (overrides performance.seed when null/set). */
    performanceSeed?: number;
    /** Optional inversion and voice-leading metadata from `HarmonyStep.voicing`. */
    voicing?: ChordVoicing;
}

export interface PianoSegmentResult {
    notes: ScheduledNote[];
    bassLine?: ScheduledNote[];
    /** Voicing used for the upper voices, to pass as `previous` next time. */
    voicing: number[];
}

/**
 * 'piano': left hand plays the root an octave down on the downbeat, right hand plays the
 * voice-led chord on every beat (downbeat accented).
 * 'piano_arpeggio': bass on the downbeat, then the chord tones rise and fall on every pulse,
 * left ringing (sustain pedal feel) until the end of the segment.
 */
export function buildPianoSegment(style: PianoStyle, segment: PianoSegment): PianoSegmentResult {
    const midis = segment.chord.map(noteToMidi).filter((m): m is number => m !== null);
    if (midis.length === 0) return { notes: [], voicing: [...segment.previous] };

    const voicing = segment.voicing && !segment.voicing.leading
        ? [...midis]
        : voiceLead(midis, segment.previous);
    const { bass, fifth } = resolveBassPitchForChord(midis, segment.voicing);

    if (style === 'band_zamba' || style === 'band_bossa') {
        return band(style, bass, fifth, voicing, segment);
    }
    return buildStandardPiano(style, bass, voicing, segment);
}

function buildStandardPiano(
    style: 'piano' | 'piano_arpeggio',
    bass: number,
    voicing: number[],
    segment: PianoSegment,
): PianoSegmentResult {
    const beats = Math.max(1, Math.round(segment.beats));
    const beat = segment.duration / beats;
    const notes: ScheduledNote[] = [{ midi: bass, offset: 0, duration: segment.duration * 0.95, velocity: 0.72 }];

    if (style === 'piano') {
        for (let b = 0; b < beats; b++) {
            const velocity = b === 0 ? 0.62 : 0.48;
            voicing.forEach(midi => notes.push({ midi, offset: b * beat, duration: beat * 0.9, velocity }));
        }
        return { notes, voicing };
    }

    const pulses = beats * Math.max(1, Math.round(segment.pulsesPerBeat));
    const pulse = segment.duration / pulses;
    // Up and down the chord: 1-3-5-8-5-3-...
    const top = voicing[0] + 12;
    const cycle = voicing.length > 1 ? [...voicing, top, ...voicing.slice(1).reverse()] : [voicing[0], top];
    for (let p = 1; p < pulses; p++) {
        const midi = cycle[(p - 1) % cycle.length];
        notes.push({ midi, offset: p * pulse, duration: segment.duration - p * pulse, velocity: p % 2 === 0 ? 0.5 : 0.42 });
    }
    if (pulses === 1) {
        voicing.forEach(midi => notes.push({ midi, offset: 0, duration: segment.duration * 0.95, velocity: 0.5 }));
    }
    return { notes, voicing };
}

// Slice the per-bar pattern onto the real [barBeatOffset, barBeatOffset + beats) window.
function band(
    style: 'band_zamba' | 'band_bossa',
    root: number,
    fifth: number,
    voicing: number[],
    segment: PianoSegment,
): PianoSegmentResult {
    const defaultBarBeats = style === 'band_zamba' ? 3 : 4;
    const barBeats = segment.barBeats ?? defaultBarBeats;
    const barBeatOffset = segment.barBeatOffset ?? 0;
    const beats = segment.beats > 0 ? segment.beats : defaultBarBeats;
    const pattern = getBandBarPattern(style, barBeats, segment.timeSignature);
    const isNativePattern = pattern === ZAMBA_BAR_PATTERN || pattern === BOSSA_BAR_PATTERN;
    const usePerformance = isNativePattern && !isDefaultBandPerformance(segment.performance);

    const bassSlices = usePerformance
        ? sliceBandBarEvents(pattern.bass, pattern.fullBass, pattern.barBeats, barBeatOffset, beats, segment.duration, {
            lane: `${style}:bass`,
            performance: segment.performance,
            barIndex: segment.barIndex,
            performanceSeed: segment.performanceSeed,
        })
        : sliceBarEvents(pattern.bass, pattern.barBeats, barBeatOffset, beats, segment.duration);

    const pianoSlices = usePerformance
        ? sliceBandBarEvents(pattern.piano, pattern.fullPiano, pattern.barBeats, barBeatOffset, beats, segment.duration, {
            lane: `${style}:piano`,
            performance: segment.performance,
            barIndex: segment.barIndex,
            performanceSeed: segment.performanceSeed,
        })
        : sliceBarEvents(pattern.piano, pattern.barBeats, barBeatOffset, beats, segment.duration);

    const bassLine = bassSlices.map(item => ({
        midi: item.event.degree === 'fifth' ? fifth : root,
        offset: item.offset,
        duration: item.duration,
        velocity: item.velocity,
    }));

    const notes = pianoSlices.flatMap(item =>
        voicing.map(midi => ({
            midi,
            offset: item.offset,
            duration: item.duration,
            velocity: item.velocity,
        }))
    );

    return { notes, voicing, bassLine };
}
