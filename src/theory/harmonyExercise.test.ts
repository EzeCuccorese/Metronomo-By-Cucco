import { describe, expect, it } from 'vitest';
import {
    generateHarmonyExercise,
    type HarmonyExerciseConstraints,
} from './harmonyExercise';

const base = (overrides: Partial<HarmonyExerciseConstraints> = {}): HarmonyExerciseConstraints => ({
    seed: 42,
    length: 4,
    allowedDegrees: [0, 3, 4, 5],
    avoidRepeats: false,
    ...overrides,
});

function hasNoRepeatsWithClosure(degrees: readonly number[]): boolean {
    if (degrees.length <= 1) return true;
    for (let i = 0; i < degrees.length; i++) {
        const next = degrees[(i + 1) % degrees.length];
        if (degrees[i] === next) return false;
    }
    return true;
}

function expectValidLoop(allowedDegrees: readonly number[], length: number, seed: number) {
    const res = generateHarmonyExercise(base({ seed, length, allowedDegrees, avoidRepeats: true }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.degrees).toHaveLength(length);
    res.degrees.forEach(d => expect(allowedDegrees).toContain(d));
    expect(hasNoRepeatsWithClosure(res.degrees)).toBe(true);
}

describe('generateHarmonyExercise', () => {
    it('is deterministic for the same seed and constraints', () => {
        const first = generateHarmonyExercise(base({ seed: 1234, length: 8, avoidRepeats: true }));
        const second = generateHarmonyExercise(base({ seed: 1234, length: 8, avoidRepeats: true }));
        expect(first).toEqual(second);
        expect(first.ok).toBe(true);
    });

    it('produces different sequences across different seeds', () => {
        const results = new Set(
            [1, 2, 3, 4, 5, 6].map(seed => {
                const res = generateHarmonyExercise(base({ seed, length: 8, allowedDegrees: [0, 1, 2, 3, 4, 5, 6] }));
                expect(res.ok).toBe(true);
                return res.ok ? res.degrees.join(',') : '';
            }),
        );
        expect(results.size).toBeGreaterThan(1);
    });

    it('normalizes non-finite, negative and out-of-range seeds to 0..999999', () => {
        const nan = generateHarmonyExercise(base({ seed: Number.NaN }));
        const inf = generateHarmonyExercise(base({ seed: Number.POSITIVE_INFINITY }));
        const zero = generateHarmonyExercise(base({ seed: 0 }));
        expect(nan).toEqual(zero);
        expect(inf).toEqual(zero);

        const neg = generateHarmonyExercise(base({ seed: -1 }));
        expect(neg.ok).toBe(true);
        if (neg.ok) expect(neg.seed).toBe(999_999);

        const wrapped = generateHarmonyExercise(base({ seed: 1_000_042 }));
        const exact = generateHarmonyExercise(base({ seed: 42 }));
        expect(wrapped).toEqual(exact);
    });

    it('returns no_allowed_degrees when allowedDegrees has no valid integers in 0..6', () => {
        for (const allowedDegrees of [[], [-1, 7, 1.5, Number.NaN]]) {
            const res = generateHarmonyExercise(base({ allowedDegrees }));
            expect(res.ok).toBe(false);
            if (!res.ok) expect(res.reason).toBe('no_allowed_degrees');
        }
    });

    it('returns invalid_length for out-of-range or non-integer lengths', () => {
        for (const length of [0, -2, 17, 3.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            const res = generateHarmonyExercise(base({ length }));
            expect(res.ok).toBe(false);
            if (!res.ok) expect(res.reason).toBe('invalid_length');
        }
    });

    it('deduplicates, sorts, filters invalid degrees and never mutates the input array', () => {
        const allowed = [4, 0, 4, -1, 9, 2.5, 0];
        const snapshot = [...allowed];
        const res = generateHarmonyExercise(base({ allowedDegrees: allowed, length: 6, avoidRepeats: true }));
        expect(allowed).toEqual(snapshot);
        expect(res.ok).toBe(true);
        if (res.ok) {
            expect(res.degrees).toHaveLength(6);
            res.degrees.forEach(d => expect([0, 4]).toContain(d));
            expect(hasNoRepeatsWithClosure(res.degrees)).toBe(true);
        }
    });

    it('allows length 1 even with a single degree and avoidRepeats enabled', () => {
        const res = generateHarmonyExercise(base({ length: 1, allowedDegrees: [4], avoidRepeats: true }));
        expect(res).toEqual({ ok: true, seed: 42, degrees: [4] });
    });

    it('returns cannot_avoid_repeats for 1 degree with length > 1', () => {
        const res = generateHarmonyExercise(base({ length: 2, allowedDegrees: [0], avoidRepeats: true }));
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.reason).toBe('cannot_avoid_repeats');
    });

    it('returns cannot_avoid_repeats for 2 degrees with odd length > 1 (loop closure)', () => {
        for (const length of [3, 5, 7, 15]) {
            const res = generateHarmonyExercise(base({ length, allowedDegrees: [0, 4], avoidRepeats: true }));
            expect(res.ok).toBe(false);
            if (!res.ok) expect(res.reason).toBe('cannot_avoid_repeats');
        }
    });

    it('alternates cleanly for 2 degrees with even length when avoidRepeats is true', () => {
        for (const length of [2, 4, 8, 16]) {
            const res = generateHarmonyExercise(base({ length, allowedDegrees: [1, 5], avoidRepeats: true }));
            expect(res.ok).toBe(true);
            if (res.ok) {
                expect(res.degrees).toHaveLength(length);
                expect(hasNoRepeatsWithClosure(res.degrees)).toBe(true);
            }
        }
    });

    it('guarantees no consecutive repeats including loop closure for 3+ degrees across lengths and seeds', () => {
        const cases: [readonly number[], number][] = [
            [0, 3, 4],
            [0, 1, 2, 3, 4, 5, 6],
        ].flatMap(allowed => [2, 3, 4, 5, 7, 11, 16].map(length => [allowed, length] as [readonly number[], number]));

        for (const [allowedDegrees, length] of cases) {
            for (let seed = 0; seed < 10; seed++) {
                expectValidLoop(allowedDegrees, length, seed);
            }
        }
    });
});
