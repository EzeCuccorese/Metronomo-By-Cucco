/**
 * Exact harmony boundary timing inside discrete scheduler steps.
 * Computes which bar-slot boundaries fall inside `[idx / sub, (idx + 1) / sub)`
 * using integer arithmetic so non-divisible subdivisions (e.g. 3/4 with 8 steps)
 * and dense grids (segments > sub) schedule every chord change at its true
 * theoretical time within the bar.
 *
 * (ES) Cálculo exacto de fronteras armónicas dentro de cada paso discreto del Scheduler.
 */

export interface HarmonySlotTiming {
    slot: number;
    time: number;
}

/**
 * Returns the 0-based harmony slots whose theoretical boundary `slot / segments`
 * falls in the half-open step interval `[stepIndex / subdivision, (stepIndex + 1) / subdivision)`.
 */
export function harmonySlotsInStep(stepIndex: number, subdivision: number, segments: number): number[] {
    if (!(subdivision > 0) || !(segments > 0) || stepIndex < 0 || stepIndex >= subdivision) return [];

    // stepIndex / subdivision <= slot / segments < (stepIndex + 1) / subdivision
    // <=> stepIndex * segments <= slot * subdivision < (stepIndex + 1) * segments
    const first = Math.floor((stepIndex * segments + subdivision - 1) / subdivision);
    const endExclusive = Math.floor(((stepIndex + 1) * segments + subdivision - 1) / subdivision);

    const slots: number[] = [];
    for (let slot = first; slot < endExclusive && slot < segments; slot++) {
        slots.push(slot);
    }
    return slots;
}

/**
 * Computes the exact scheduled time of each harmony slot inside the current step.
 */
export function harmonySlotTimingsInStep(
    stepIndex: number,
    subdivision: number,
    segments: number,
    stepTime: number,
    barDuration: number,
): HarmonySlotTiming[] {
    return harmonySlotsInStep(stepIndex, subdivision, segments).map(slot => ({
        slot,
        time: stepTime + (slot / segments - stepIndex / subdivision) * barDuration,
    }));
}
