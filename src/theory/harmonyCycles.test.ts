import { describe, expect, it } from 'vitest';
import * as Note from '@tonaljs/note';
import { KEYS } from './harmony';
import { cycleKeys, type CycleDirection, type CycleInterval } from './harmonyCycles';

const wrap = (value: number, mod: number) => ((value % mod) + mod) % mod;
const INTERVALS: readonly CycleInterval[] = [7, 4, 3];
const DIRECTIONS: readonly CycleDirection[] = [1, -1];
const EXPECTED_LENGTH: Record<CycleInterval, number> = { 7: 12, 4: 3, 3: 4 };

describe('harmonyCycles', () => {
    it('produces the expected C cycles for fifths, major thirds, and minor thirds', () => {
        expect(cycleKeys('C', 7, 1)).toEqual(['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'Ab', 'Eb', 'Bb', 'F']);
        expect(cycleKeys('C', 7, -1)).toEqual(['C', 'F', 'Bb', 'Eb', 'Ab', 'C#', 'F#', 'B', 'E', 'A', 'D', 'G']);
        expect(cycleKeys('C', 4, 1)).toEqual(['C', 'E', 'Ab']);
        expect(cycleKeys('C', 4, -1)).toEqual(['C', 'Ab', 'E']);
        expect(cycleKeys('C', 3, 1)).toEqual(['C', 'Eb', 'F#', 'A']);
        expect(cycleKeys('C', 3, -1)).toEqual(['C', 'A', 'F#', 'Eb']);
    });

    it('covers all 12 KEYS in both directions with exact length, uniqueness, canonical spelling, and closure', () => {
        const combos = KEYS.flatMap(key =>
            INTERVALS.flatMap(interval =>
                DIRECTIONS.map(direction => ({ key, interval, direction })),
            ),
        );
        for (const { key, interval, direction } of combos) {
            const result = cycleKeys(key, interval, direction);
            const expectedLen = EXPECTED_LENGTH[interval];

            expect(result).toHaveLength(expectedLen);
            expect(result[0]).toBe(key);
            expect(new Set(result).size).toBe(expectedLen);
            expect(result.every(item => (KEYS as readonly string[]).includes(item))).toBe(true);

            // Verify every consecutive step matches interval * direction modulo 12.
            const chromas = result.map(item => Note.chroma(item));
            for (let i = 1; i < chromas.length; i++) {
                expect(wrap(chromas[i] - chromas[i - 1], 12)).toBe(wrap(interval * direction, 12));
            }
            // One additional jump closes back onto the starting key without repeating it in the output.
            expect(wrap(chromas[chromas.length - 1] + interval * direction, 12)).toBe(chromas[0]);
        }
    });

    it('maps valid enharmonic aliases to canonical KEYS names and returns empty array for invalid input', () => {
        expect(cycleKeys('Db', 4, 1)).toEqual(['C#', 'F', 'A']);
        expect(cycleKeys('Gb', 3, -1)).toEqual(['F#', 'Eb', 'C', 'A']);

        expect(cycleKeys('', 7, 1)).toEqual([]);
        expect(cycleKeys('   ', 7, 1)).toEqual([]);
        expect(cycleKeys('H', 7, 1)).toEqual([]);
        expect(cycleKeys('C4', 7, 1)).toEqual([]);
        expect(cycleKeys('C', 5 as CycleInterval, 1)).toEqual([]);
        expect(cycleKeys('C', 7, 0 as CycleDirection)).toEqual([]);
    });
});
