/**
 * Pure arrangement cues for optional intro, periodic breaks and final-bar endings.
 * Ready for Scheduler integration without altering bar duration, existing folk forms,
 * or the guide click.
 *
 * Integration contract for Scheduler:
 * - Call `evaluateArrangementCue(cues, context)` once per scheduled step or harmony slot,
 *   passing the 0-based `barIndex`, the active `timeSignature`, an optional explicit
 *   `grouping` (e.g. `[2, 2, 3]` or `[3, 2, 2]` for 7/8), `positionInBar` in `[0, totalUnits)`
 *   (or computed via `stepToBarPosition`), and `isFinalBar` when a cycle/ending stop was requested.
 * - Gate drum steps with `decision.percussion`, harmony/bass/piano accompaniment with
 *   `decision.accompaniment`, and always leave the guide click governed by `decision.click`
 *   (always `true`).
 * - Do not add extra notes or extend/shorten bar durations for any cue.
 * - Keep folk `formas` independent; skip calling this helper while a folk form is active.
 *
 * (ES) Módulo puro para cortes, entradas y finales opcionales según límites musicales explícitos.
 */
import { isCompoundMeter } from '../rhythms/meter';
import type { TimeSignature } from '../rhythms/meter';

export const ARRANGEMENT_BREAK_INTERVALS = [0, 4, 8] as const;
export type ArrangementBreakInterval = typeof ARRANGEMENT_BREAK_INTERVALS[number];

export type ArrangementCues = {
    /** When true, the first bar (barIndex 0) plays percussion only, without accompaniment. */
    intro: boolean;
    /** Silences the band on the last musical group of every Nth bar (0 = disabled). */
    breakEvery: ArrangementBreakInterval;
    /** When true on a known final bar, only the first musical group plays the band. */
    ending: boolean;
};

export const DEFAULT_ARRANGEMENT_CUES: ArrangementCues = {
    intro: false,
    breakEvery: 0,
    ending: false,
};

export type ArrangementCueKind = 'normal' | 'intro' | 'break' | 'ending' | 'ending_tail';

export interface ArrangementCueDecision {
    /** Guide click always remains enabled. */
    click: true;
    /** Whether percussion steps should sound at this position. */
    percussion: boolean;
    /** Whether chord/bass/piano accompaniment should sound at this position. */
    accompaniment: boolean;
    /** Semantic reason for this decision. */
    cue: ArrangementCueKind;
}

export interface ArrangementCueContext {
    /** 0-based musical bar index since playback started. */
    barIndex: number;
    /** Active time signature (e.g. [4, 4], [6, 8], [7, 8]). */
    timeSignature: TimeSignature;
    /**
     * Optional explicit musical grouping weights summing to the bar length in units
     * (e.g. [2, 2, 3] or [3, 2, 2] for 7/8, [3, 3] for 6/8).
     */
    grouping?: readonly number[];
    /** 0-based position within the bar in the same unit scale as `grouping`. */
    positionInBar: number;
    /** True only when the caller knows this is the final bar before stopping. */
    isFinalBar?: boolean;
}

export interface BarGroupBounds {
    /** Sum of all musical group weights in the bar. */
    totalUnits: number;
    /** Exclusive end of the first musical group. */
    firstGroupEnd: number;
    /** Inclusive start of the last musical group. */
    lastGroupStart: number;
}

const EPSILON = 1e-9;

const isBreakInterval = (value: unknown): value is ArrangementBreakInterval =>
    typeof value === 'number' && (ARRANGEMENT_BREAK_INTERVALS as readonly number[]).includes(value);

/** Strictly validates an untrusted value as `ArrangementCues`. */
export function isArrangementCues(value: unknown): value is ArrangementCues {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const candidate = value as Record<string, unknown>;
    return (
        typeof candidate.intro === 'boolean' &&
        isBreakInterval(candidate.breakEvery) &&
        typeof candidate.ending === 'boolean'
    );
}

const isValidGrouping = (grouping: readonly number[] | undefined): grouping is readonly number[] =>
    Array.isArray(grouping) &&
    grouping.length > 0 &&
    grouping.every(weight => typeof weight === 'number' && Number.isFinite(weight) && weight > 0);

/**
 * Resolves explicit musical groups for a bar:
 * 1. Valid caller-supplied `grouping` (e.g. [2, 2, 3] or [3, 2, 2]).
 * 2. Compound meters (6/8, 9/8, 12/8): equal groups of 3 eighths.
 * 3. Simple meters (e.g. 4/4, 3/4): numerator equal groups of 1 beat.
 */
export function resolveBarGrouping(
    timeSignature: TimeSignature,
    grouping?: readonly number[],
): readonly number[] {
    if (isValidGrouping(grouping)) return grouping;
    const [numerator] = timeSignature;
    if (!Number.isFinite(numerator) || numerator <= 0) return [1];
    if (isCompoundMeter(timeSignature)) {
        return Array.from({ length: Math.max(1, Math.round(numerator / 3)) }, () => 3);
    }
    return Array.from({ length: Math.max(1, Math.round(numerator)) }, () => 1);
}

/** Computes the first-group end and last-group start in bar units. */
export function getBarGroupBounds(
    timeSignature: TimeSignature,
    grouping?: readonly number[],
): BarGroupBounds {
    const groups = resolveBarGrouping(timeSignature, grouping);
    const totalUnits = groups.reduce((sum, w) => sum + w, 0);
    const firstGroupEnd = groups[0];
    const lastGroupStart = totalUnits - groups[groups.length - 1];
    return { totalUnits, firstGroupEnd, lastGroupStart };
}

/** Converts a 0-based scheduler step index into bar position units for a grouping. */
export function stepToBarPosition(
    stepIndex: number,
    subdivision: number,
    timeSignature: TimeSignature,
    grouping?: readonly number[],
): number {
    if (!Number.isFinite(stepIndex) || !Number.isFinite(subdivision) || subdivision <= 0) return 0;
    const { totalUnits } = getBarGroupBounds(timeSignature, grouping);
    return (stepIndex / subdivision) * totalUnits;
}

const isBreakBar = (barIndex: number, breakEvery: ArrangementBreakInterval): boolean =>
    breakEvery > 0 && Number.isInteger(barIndex) && barIndex >= 0 && (barIndex + 1) % breakEvery === 0;

/**
 * Pure decision function returning whether click, percussion and accompaniment sound
 * at the given bar position.
 *
 * Precedence:
 * 1. `ending` on a known final bar (`isFinalBar === true`): first musical group plays
 *    full band; remaining groups mute percussion and accompaniment.
 * 2. `intro` on bar 0: percussion only, accompaniment muted for the entire first bar.
 * 3. `breakEvery` (4 or 8): last musical group of every Nth bar mutes band (click only).
 * 4. `normal`: full band and click.
 */
export function evaluateArrangementCue(
    cues: ArrangementCues,
    context: ArrangementCueContext,
): ArrangementCueDecision {
    const { barIndex, timeSignature, grouping, positionInBar, isFinalBar = false } = context;
    const { firstGroupEnd, lastGroupStart } = getBarGroupBounds(timeSignature, grouping);
    const pos = Number.isFinite(positionInBar) ? positionInBar : 0;

    if (cues.ending && isFinalBar) {
        if (pos < firstGroupEnd - EPSILON) {
            return { click: true, percussion: true, accompaniment: true, cue: 'ending' };
        }
        return { click: true, percussion: false, accompaniment: false, cue: 'ending_tail' };
    }

    if (cues.intro && barIndex === 0) {
        return { click: true, percussion: true, accompaniment: false, cue: 'intro' };
    }

    if (isBreakBar(barIndex, cues.breakEvery) && pos >= lastGroupStart - EPSILON) {
        return { click: true, percussion: false, accompaniment: false, cue: 'break' };
    }

    return { click: true, percussion: true, accompaniment: true, cue: 'normal' };
}
