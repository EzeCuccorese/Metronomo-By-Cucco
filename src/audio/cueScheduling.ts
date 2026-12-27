/**
 * Pure helpers to apply `ArrangementCues` to scheduled drum hits and
 * pre-scheduled harmony/bass/piano segments without altering the guide click,
 * user melody, bar duration, or folk forms.
 *
 * (ES) Auxiliares puros para aplicar cortes, entradas y finales a eventos programados.
 */
import {
    evaluateArrangementCue,
    getBarGroupBounds,
} from './arrangementCues';
import type { ArrangementCues } from './arrangementCues';
import type { TimeSignature } from '../rhythms/meter';
import type { ScheduledNote } from './piano/melody';

export interface SlotCueContext {
    barIndex: number;
    timeSignature: TimeSignature;
    grouping?: readonly number[];
    /** Start of the harmony slot in seconds from the start of the bar. */
    slotStartSeconds: number;
    barDurationSeconds: number;
    isFinalBar: boolean;
}

const EPSILON = 1e-9;

export function hasActiveCues(cues: ArrangementCues | undefined): cues is ArrangementCues {
    return cues !== undefined && (cues.intro || cues.breakEvery > 0 || cues.ending);
}

const isBreakBarIndex = (barIndex: number, cues: ArrangementCues): boolean =>
    cues.breakEvery > 0 && Number.isInteger(barIndex) && barIndex >= 0 && (barIndex + 1) % cues.breakEvery === 0;

/**
 * Computes the allowed duration for an accompaniment event starting at
 * `eventOffsetSeconds` inside a bar. Returns `0` when the attack falls inside a
 * muted cue zone (intro, break, or ending tail).
 */
export function clipAccompanimentDuration(
    cues: ArrangementCues,
    context: SlotCueContext,
    eventOffsetSeconds: number,
    durationSeconds: number,
): number {
    if (durationSeconds <= 0 || context.barDurationSeconds <= 0) return 0;

    const { totalUnits, firstGroupEnd, lastGroupStart } = getBarGroupBounds(
        context.timeSignature,
        context.grouping,
    );
    const barOffset = Math.max(0, eventOffsetSeconds);
    const positionInBar = (barOffset / context.barDurationSeconds) * totalUnits;
    const decision = evaluateArrangementCue(cues, {
        barIndex: context.barIndex,
        timeSignature: context.timeSignature,
        grouping: context.grouping,
        positionInBar,
        isFinalBar: context.isFinalBar,
    });

    if (!decision.accompaniment) return 0;

    let maxEndSeconds = Number.POSITIVE_INFINITY;
    if (decision.cue === 'ending') {
        maxEndSeconds = (firstGroupEnd / totalUnits) * context.barDurationSeconds;
    } else if (isBreakBarIndex(context.barIndex, cues) && positionInBar < lastGroupStart - EPSILON) {
        maxEndSeconds = (lastGroupStart / totalUnits) * context.barDurationSeconds;
    }

    const remaining = maxEndSeconds - barOffset;
    if (remaining <= EPSILON) return 0;
    return Math.min(durationSeconds, remaining);
}

export interface PercussionCutWindow {
    /** Seconds from the start of the bar where percussion silence begins. */
    startOffsetSeconds: number;
    /** Seconds from the start of the bar where percussion silence ends (bar end). */
    endOffsetSeconds: number;
}

/**
 * Returns the relative [start, end] silence window inside a bar when a break
 * or known final-bar ending cuts percussion, or `null` when no cut applies.
 */
export function getPercussionCutWindow(
    cues: ArrangementCues | undefined,
    context: Pick<SlotCueContext, 'barIndex' | 'timeSignature' | 'grouping' | 'barDurationSeconds' | 'isFinalBar'>,
): PercussionCutWindow | null {
    if (!hasActiveCues(cues) || context.barDurationSeconds <= 0) return null;
    const { totalUnits, firstGroupEnd, lastGroupStart } = getBarGroupBounds(
        context.timeSignature,
        context.grouping,
    );

    if (cues.ending && context.isFinalBar) {
        if (firstGroupEnd >= totalUnits - EPSILON) return null;
        return {
            startOffsetSeconds: (firstGroupEnd / totalUnits) * context.barDurationSeconds,
            endOffsetSeconds: context.barDurationSeconds,
        };
    }

    if (isBreakBarIndex(context.barIndex, cues) && lastGroupStart < totalUnits - EPSILON) {
        return {
            startOffsetSeconds: (lastGroupStart / totalUnits) * context.barDurationSeconds,
            endOffsetSeconds: context.barDurationSeconds,
        };
    }

    return null;
}

/**
 * Filters and clips pre-scheduled piano/bass notes for a harmony slot so no
 * attack starts in a muted cue zone and ringing notes stop at the boundary.
 */
export function filterNotesForCues(
    notes: ScheduledNote[],
    cues: ArrangementCues | undefined,
    context: SlotCueContext,
): ScheduledNote[] {
    if (!hasActiveCues(cues) || notes.length === 0) return notes;

    const result: ScheduledNote[] = [];
    for (const note of notes) {
        const clipped = clipAccompanimentDuration(
            cues,
            context,
            context.slotStartSeconds + note.offset,
            note.duration,
        );
        if (clipped > 0) {
            result.push(clipped === note.duration ? note : { ...note, duration: clipped });
        }
    }
    return result;
}
