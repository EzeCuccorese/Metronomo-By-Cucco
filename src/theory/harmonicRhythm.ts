import { getGroupCount, getMeterGrouping, type TimeSignature } from '../rhythms/meter';
import { isBoolean, isNumber, isPlainObject, isString } from '../state/storage';
import { buildDiatonicChordModel, canApplyDominant, isModeId, parallelModesFor, type ModeId } from './harmony';

export type DiatonicExtension = 9 | 11 | 13;

export const DIATONIC_EXTENSIONS: readonly DiatonicExtension[] = [9, 11, 13];

export type AppliedDominantKind = 'secondary' | 'tritone';

export interface AppliedDominant {
    kind: AppliedDominantKind;
    /** Target diatonic degree index (0..6) within (rootKey, mode). */
    targetDegreeIndex: number;
}

export interface BorrowedChord {
    /** Parallel mode (same tonic `rootKey`) from which the chord is borrowed. */
    sourceMode: ModeId;
}

export interface ChordVoicing {
    root: string;
    inversion: number;
    degreeIndex: number;
    sevenths: boolean;
    rootKey: string;
    mode: ModeId;
    octave: number;
    leading: boolean;
    /** Optional diatonic upper tensions in strictly ascending unique order (requires sevenths: true). */
    extensions?: readonly DiatonicExtension[];
    /** Optional applied dominant targeting a non-diminished diatonic degree (requires sevenths: true). */
    applied?: AppliedDominant;
    /** Optional borrowed chord from a parallel mode (mutually exclusive with applied). */
    borrowed?: BorrowedChord;
}

export interface HarmonyStep {
    degree: string;
    notes: string[];
    /** Legacy duration, in half bars. Full bars stay relative to the meter. */
    durationUnits: number;
    /** Explicit counted beats, including dotted quarters in compound meters. */
    pulses?: number;
    /** Optional theoretical voicing metadata preserved across edits and backups. */
    voicing?: ChordVoicing;
}

export interface HarmonyGrid {
    indices: number[];
    segments: number;
    /** Starts of chord attacks, needed when a one-step sequence repeats the same chord index. */
    attackSlots?: number[];
}

const isPitchClass = (v: unknown): v is string => isString(v) && /^[A-G](#|##|b|bb)?$/.test(v);

const isIntInRange = (v: unknown, min: number, max: number): v is number =>
    isNumber(v) && Number.isInteger(v) && v >= min && v <= max;

const hasValidInversion = (inversion: unknown, sevenths: boolean): inversion is number =>
    isIntInRange(inversion, 0, sevenths ? 3 : 2);

const hasValidExtensions = (
    extensions: unknown,
    sevenths: boolean,
): extensions is readonly DiatonicExtension[] | undefined => {
    if (extensions === undefined) return true;
    if (!sevenths || !Array.isArray(extensions) || extensions.length === 0) return false;
    let prev = 0;
    for (const ext of extensions) {
        if (ext !== 9 && ext !== 11 && ext !== 13) return false;
        if (ext <= prev) return false;
        prev = ext;
    }
    return true;
};

const hasValidAppliedDominant = (
    applied: unknown,
    sevenths: boolean,
    degreeIndex: number,
    rootKey: string,
    mode: ModeId,
): applied is AppliedDominant | undefined => {
    if (applied === undefined) return true;
    if (!sevenths || !isPlainObject(applied)) return false;
    if (applied.kind !== 'secondary' && applied.kind !== 'tritone') return false;
    if (!isIntInRange(applied.targetDegreeIndex, 0, 6)) return false;
    if (applied.targetDegreeIndex !== degreeIndex) return false;
    return canApplyDominant(rootKey, mode, applied.targetDegreeIndex);
};

const hasValidBorrowedChord = (
    borrowed: unknown,
    applied: unknown,
    mode: ModeId,
): borrowed is BorrowedChord | undefined => {
    if (borrowed === undefined) return true;
    if (applied !== undefined || !isPlainObject(borrowed)) return false;
    if (!isModeId(borrowed.sourceMode) || borrowed.sourceMode === mode) return false;
    return parallelModesFor(mode).includes(borrowed.sourceMode);
};

const hasVoicingModifiers = (v: Record<string, unknown> & Omit<ChordVoicing, 'extensions' | 'applied' | 'borrowed'>): v is Record<string, unknown> & ChordVoicing =>
    hasValidExtensions(v.extensions, v.sevenths) &&
    hasValidAppliedDominant(v.applied, v.sevenths, v.degreeIndex, v.rootKey, v.mode) &&
    hasValidBorrowedChord(v.borrowed, v.applied, v.mode);

const hasVoicingCore = (
    v: Record<string, unknown>,
): v is Record<string, unknown> & Omit<ChordVoicing, 'extensions' | 'applied' | 'borrowed'> =>
    isPitchClass(v.root) &&
    isPitchClass(v.rootKey) &&
    isModeId(v.mode) &&
    isIntInRange(v.degreeIndex, 0, 6) &&
    isBoolean(v.sevenths) &&
    isIntInRange(v.octave, 0, 8) &&
    hasValidInversion(v.inversion, v.sevenths) &&
    isBoolean(v.leading);

const hasVoicingShape = (v: Record<string, unknown>): v is Record<string, unknown> & ChordVoicing =>
    hasVoicingCore(v) && hasVoicingModifiers(v);

const matchesDiatonicRoot = (voicing: ChordVoicing): boolean =>
    buildDiatonicChordModel(voicing.rootKey, voicing.mode, voicing.degreeIndex, voicing.octave, {
        sevenths: voicing.sevenths,
        inversion: voicing.inversion,
        extensions: voicing.extensions,
        applied: voicing.applied,
        borrowed: voicing.borrowed,
    }).root === voicing.root;

export const isChordVoicing = (v: unknown): v is ChordVoicing =>
    isPlainObject(v) && hasVoicingShape(v) && matchesDiatonicRoot(v);

const validPulses = (v: unknown) => isNumber(v) && Number.isInteger(v) && v >= 1 && v <= 32;

export const isHarmonyStep = (v: unknown): v is HarmonyStep =>
    isPlainObject(v) && isString(v.degree) && Array.isArray(v.notes) && v.notes.every(isString) &&
    isNumber(v.durationUnits) && [1, 2, 4, 8].includes(v.durationUnits) &&
    (v.pulses === undefined || validPulses(v.pulses)) &&
    (v.voicing === undefined || isChordVoicing(v.voicing));

export const isHarmonySequence = (v: unknown): v is HarmonyStep[] => Array.isArray(v) && v.every(isHarmonyStep);

export function pulseCount(step: HarmonyStep, beats: number) {
    // Old half-bar chords in 3/4 used to be skipped. Round up to a whole beat instead.
    return step.pulses ?? Math.ceil(step.durationUnits * beats / 2);
}

const greatestCommonDivisor = (left: number, right: number): number =>
    right === 0 ? left : greatestCommonDivisor(right, left % right);

const leastCommonMultiple = (left: number, right: number): number =>
    left === 0 || right === 0 ? 0 : left / greatestCommonDivisor(left, right) * right;

const groupedHarmonyGrid = (counts: number[], meterGroups: readonly number[]): HarmonyGrid => {
    const progressionPulses = counts.reduce((sum, count) => sum + count, 0);
    const meterPulses = meterGroups.length;
    const cyclePulses = leastCommonMultiple(progressionPulses, meterPulses);
    const indices: number[] = [];
    const attackSlots: number[] = [];
    let groupIndex = 0;
    let chordIndex = 0;
    let chordPulsesLeft = counts[0] ?? 0;
    let startsAttack = true;
    for (let pulse = 0; pulse < cyclePulses; pulse++) {
        if (startsAttack) attackSlots.push(indices.length);
        const groupSize = meterGroups[groupIndex % meterPulses] ?? 1;
        indices.push(...Array<number>(groupSize).fill(chordIndex));
        groupIndex++;
        chordPulsesLeft--;
        startsAttack = false;
        if (chordPulsesLeft === 0) {
            chordIndex = (chordIndex + 1) % counts.length;
            chordPulsesLeft = counts[chordIndex] ?? 0;
            startsAttack = true;
        }
    }
    return { indices, segments: meterGroups.reduce((sum, size) => sum + size, 0), attackSlots };
};

/**
 * Use the coarsest compatible grid so existing piano and percussion articulations keep their phrasing.
 * With explicit grouping, each pulse occupies its real denominator-note duration.
 */
export function harmonyGrid(sequence: HarmonyStep[], meter: TimeSignature, grouping?: readonly number[]): HarmonyGrid {
    if (grouping !== undefined) {
        const meterGroups = getMeterGrouping(meter, grouping);
        const counts = sequence.map(step => pulseCount(step, meterGroups.length));
        return groupedHarmonyGrid(counts, meterGroups);
    }

    const beats = getGroupCount(meter);
    const counts = sequence.map(step => pulseCount(step, beats));
    const defaultSpan = beats % 2 === 0 ? beats / 2 : beats;
    const span = counts.every(n => n % defaultSpan === 0) ? defaultSpan : 1;
    const indices = counts.flatMap((count, index) => Array<number>(count / span).fill(index));
    return { indices, segments: beats / span };
}

/** Tied slots sustain a single attack, but separate entries with identical notes rearticulate. */
export function attackLength(grid: HarmonyGrid, index: number, slotInBar: number) {
    const { indices, segments } = grid;
    if (grid.attackSlots) {
        if (!grid.attackSlots.includes(index) && slotInBar !== 0) return 0;
        const nextAttack = grid.attackSlots.find(slot => slot > index) ?? indices.length;
        return Math.min(nextAttack - index, Math.max(0, segments - slotInBar));
    }
    if (slotInBar > 0 && index > 0 && indices[index] === indices[index - 1]) return 0;
    let span = 1;
    while (slotInBar + span < segments && indices[index + span] === indices[index]) span++;
    return span;
}
