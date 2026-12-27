import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { getMeterGrouping } from '../rhythms/meter';

/** Returns the counted group containing a zero-based sequencer step. */
export function getRhythmGroupIndexAtStep(pattern: RhythmPattern, stepIndex: number): number {
    if (!Number.isInteger(stepIndex) || !Number.isInteger(pattern.subdivision) || pattern.subdivision <= 0) return -1;

    const step = ((stepIndex % pattern.subdivision) + pattern.subdivision) % pattern.subdivision;
    const position = step * pattern.timeSignature[0] / pattern.subdivision;
    const grouping = getMeterGrouping(pattern.timeSignature, pattern.grouping);
    const groupEnds = grouping.map((_, index) =>
        grouping.slice(0, index + 1).reduce((sum, size) => sum + size, 0));

    return groupEnds.findIndex(end => position < end);
}
