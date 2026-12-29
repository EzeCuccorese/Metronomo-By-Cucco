/**
 * Pure constrained random harmony-exercise generator (Fase 8.5, Track A).
 * Reuses the deterministic mulberry32 PRNG from `src/audio/voices/prng.ts`.
 *
 * (ES) Generador puro de ejercicios aleatorios de armonía con restricciones.
 */
import { nextSeededValue, normalizeSeed } from '../audio/voices/prng';

export const MIN_EXERCISE_LENGTH = 1;
export const MAX_EXERCISE_LENGTH = 16;

export interface HarmonyExerciseConstraints {
    /** Integer seed; non-finite or out-of-range values are normalized to 0..999999. */
    seed: number;
    /** Number of steps to generate (integer in 1..16). */
    length: number;
    /** Allowed diatonic degree indices (0..6). Deduplicated and sorted. */
    allowedDegrees: readonly number[];
    /** Avoid repeating the same degree in consecutive steps, including loop closure for length > 1. */
    avoidRepeats: boolean;
}

export type HarmonyExerciseError =
    | 'no_allowed_degrees'
    | 'invalid_length'
    | 'cannot_avoid_repeats';

export type HarmonyExerciseResult =
    | { ok: true; seed: number; degrees: number[] }
    | { ok: false; reason: HarmonyExerciseError; message: string };

function normalizeAllowedDegrees(allowedDegrees: readonly number[]): number[] {
    if (!Array.isArray(allowedDegrees)) return [];
    const unique = new Set<number>();
    for (const degree of allowedDegrees) {
        if (typeof degree === 'number' && Number.isInteger(degree) && degree >= 0 && degree <= 6) {
            unique.add(degree);
        }
    }
    return Array.from(unique).sort((a, b) => a - b);
}

const isValidLength = (length: number): boolean =>
    typeof length === 'number' &&
    Number.isInteger(length) &&
    length >= MIN_EXERCISE_LENGTH &&
    length <= MAX_EXERCISE_LENGTH;

function validateConstraints(
    uniqueDegrees: readonly number[],
    length: number,
    avoidRepeats: boolean,
): { ok: false; reason: HarmonyExerciseError; message: string } | null {
    if (uniqueDegrees.length === 0) {
        return {
            ok: false,
            reason: 'no_allowed_degrees',
            message: 'Elegí al menos un grado.',
        };
    }
    if (!isValidLength(length)) {
        return {
            ok: false,
            reason: 'invalid_length',
            message: 'La longitud debe estar entre 1 y 16.',
        };
    }
    if (avoidRepeats && length > 1) {
        if (uniqueDegrees.length < 2) {
            return {
                ok: false,
                reason: 'cannot_avoid_repeats',
                message: 'Con un solo grado no se pueden evitar repeticiones.',
            };
        }
        if (uniqueDegrees.length === 2 && length % 2 === 1) {
            return {
                ok: false,
                reason: 'cannot_avoid_repeats',
                message: 'Con dos grados y longitud impar no se puede cerrar el loop sin repetir.',
            };
        }
    }
    return null;
}

function candidatesForStep(
    uniqueDegrees: readonly number[],
    degrees: readonly number[],
    index: number,
    length: number,
    avoidRepeats: boolean,
): readonly number[] {
    if (!avoidRepeats || index === 0) return uniqueDegrees;
    const prev = degrees[index - 1];
    const isClosingStep = index === length - 1 && length > 1;
    const first = degrees[0];
    return uniqueDegrees.filter(d => d !== prev && (!isClosingStep || d !== first));
}

/**
 * Generates a deterministic sequence of diatonic degree indices (0..6) matching `constraints`.
 * When `avoidRepeats` is true and `length > 1`, loop closure (`degrees[length - 1] !== degrees[0]`)
 * is guaranteed as well; impossible combinations return `{ ok: false, reason, message }`.
 */
export function generateHarmonyExercise(
    constraints: HarmonyExerciseConstraints,
): HarmonyExerciseResult {
    const seed = normalizeSeed(constraints.seed);
    const uniqueDegrees = normalizeAllowedDegrees(constraints.allowedDegrees);
    const error = validateConstraints(uniqueDegrees, constraints.length, constraints.avoidRepeats);
    if (error) return error;

    const { length, avoidRepeats } = constraints;
    let state = seed | 0;
    const degrees: number[] = [];

    for (let i = 0; i < length; i++) {
        const candidates = candidatesForStep(uniqueDegrees, degrees, i, length, avoidRepeats);
        const next = nextSeededValue(state);
        state = next.state;
        const pickIndex = Math.min(candidates.length - 1, Math.floor(next.value * candidates.length));
        degrees.push(candidates[pickIndex]);
    }

    return { ok: true, seed, degrees };
}
