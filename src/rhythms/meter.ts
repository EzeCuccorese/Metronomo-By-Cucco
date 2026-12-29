/**
 * Meter helpers shared by the scheduler and the UI.
 * BPM always refers to the quarter note (♩), as in the scheduler's bar formula.
 *
 * (ES) Utilidades de compás compartidas por el scheduler y la UI.
 * El BPM siempre se refiere a la negra (♩).
 */

export type TimeSignature = [number, number];

export const MIN_BPM = 30;
export const MAX_BPM = 300;

export const clampBpm = (bpm: number): number => {
    if (!Number.isFinite(bpm)) return 120;
    return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
};

/** Compound meters (6/8, 9/8, 12/8) group their pulses in threes. */
export const isCompoundMeter = ([num, den]: TimeSignature): boolean =>
    den === 8 && num % 3 === 0 && num > 3;

/** A grid must represent each denominator-note pulse without rounding. */
export const isCompatibleMeterGrid = (ts: TimeSignature, subdivision: number): boolean =>
    Number.isInteger(ts[0]) && ts[0] > 0 && Number.isInteger(subdivision) &&
    subdivision > 0 && subdivision % ts[0] === 0;

/** Validates an explicit grouping and, when supplied, its representable grid. */
export const isValidMeterGrouping = (
    ts: TimeSignature,
    grouping: unknown,
    subdivision?: number,
): grouping is readonly number[] => {
    const numerator = ts[0];
    return Number.isInteger(numerator) && numerator > 0 &&
        Array.isArray(grouping) && grouping.length > 0 &&
        grouping.every(weight => Number.isInteger(weight) && weight > 0) &&
        grouping.reduce((sum: number, weight: number) => sum + weight, 0) === numerator &&
        (subdivision === undefined || isCompatibleMeterGrid(ts, subdivision));
};

/**
 * Musical beat grouping in denominator-note units. Invalid explicit groupings
 * fall back to the historical simple or compound meter interpretation.
 */
export const getMeterGrouping = (ts: TimeSignature, grouping?: readonly number[]): readonly number[] => {
    const numerator = ts[0];
    if (
        Number.isInteger(numerator) && numerator > 0 &&
        isValidMeterGrouping(ts, grouping)
    ) return grouping;

    if (!Number.isInteger(numerator) || numerator <= 0) return [1];
    const groupSize = isCompoundMeter(ts) ? 3 : 1;
    return Array.from({ length: numerator / groupSize }, () => groupSize);
};

/** Number of counted beats shown to the musician (6/8 -> 2, 3/4 -> 3). */
export const getGroupCount = (ts: TimeSignature, grouping?: readonly number[]): number =>
    getMeterGrouping(ts, grouping).length;

export const getBarDurationSeconds = (bpm: number, [num, den]: TimeSignature): number =>
    (60 / bpm) * (4 / den) * num;

/** True when the 0-based step falls exactly on a pulse (denominator note) of the bar. */
export const isPulseStart = (stepIndex: number, subdivision: number, ts: TimeSignature): boolean =>
    (stepIndex * ts[0]) % subdivision === 0;

/** True when the 0-based step starts one of the counted groups in the bar. */
export const isGroupStart = (
    stepIndex: number,
    subdivision: number,
    ts: TimeSignature,
    grouping?: readonly number[],
): boolean => {
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || !Number.isInteger(subdivision) || subdivision <= 0) return false;
    const groups = getMeterGrouping(ts, grouping);
    if (stepIndex === 0) return true;
    let groupStart = 0;
    for (const weight of groups.slice(0, -1)) {
        groupStart += weight;
        if (stepIndex * ts[0] === groupStart * subdivision) return true;
    }
    return false;
};

/**
 * Guide click velocity for a step, or null when no click belongs there.
 * Downbeat > beat start > remaining pulses, so compound meters keep their feel.
 */
export const getClickVelocity = (
    stepIndex: number,
    subdivision: number,
    ts: TimeSignature,
    grouping?: readonly number[],
): number | null => {
    if (!isPulseStart(stepIndex, subdivision, ts)) return null;
    if (stepIndex === 0) return 1.0;
    if (isGroupStart(stepIndex, subdivision, ts, grouping)) return 0.7;
    return 0.45;
};
