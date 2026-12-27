import { getGroupCount, type TimeSignature } from '../rhythms/meter';
import { isNumber, isPlainObject, isString } from '../state/storage';

export interface HarmonyStep {
    degree: string;
    notes: string[];
    /** Legacy duration, in half bars. Full bars stay relative to the meter. */
    durationUnits: number;
    /** Explicit counted beats, including dotted quarters in compound meters. */
    pulses?: number;
}

const validPulses = (v: unknown) => isNumber(v) && Number.isInteger(v) && v >= 1 && v <= 32;

export const isHarmonyStep = (v: unknown): v is HarmonyStep =>
    isPlainObject(v) && isString(v.degree) && Array.isArray(v.notes) && v.notes.every(isString) &&
    isNumber(v.durationUnits) && [1, 2, 4, 8].includes(v.durationUnits) &&
    (v.pulses === undefined || validPulses(v.pulses));

export const isHarmonySequence = (v: unknown): v is HarmonyStep[] => Array.isArray(v) && v.every(isHarmonyStep);

export function pulseCount(step: HarmonyStep, beats: number) {
    // Old half-bar chords in 3/4 used to be skipped. Round up to a whole beat instead.
    return step.pulses ?? Math.ceil(step.durationUnits * beats / 2);
}

/** Use the coarsest compatible grid so existing piano and percussion articulations keep their phrasing. */
export function harmonyGrid(sequence: HarmonyStep[], meter: TimeSignature) {
    const beats = getGroupCount(meter);
    const counts = sequence.map(step => pulseCount(step, beats));
    const defaultSpan = beats % 2 === 0 ? beats / 2 : beats;
    const span = counts.every(n => n % defaultSpan === 0) ? defaultSpan : 1;
    const indices = counts.flatMap((count, index) => Array<number>(count / span).fill(index));
    return { indices, segments: beats / span };
}

export type HarmonyGrid = ReturnType<typeof harmonyGrid>;

/** Tied slots sustain a single attack, but separate entries with identical notes rearticulate. */
export function attackLength(grid: HarmonyGrid, index: number, slotInBar: number) {
    const { indices, segments } = grid;
    if (slotInBar > 0 && index > 0 && indices[index] === indices[index - 1]) return 0;
    let span = 1;
    while (slotInBar + span < segments && indices[index + span] === indices[index]) span++;
    return span;
}
