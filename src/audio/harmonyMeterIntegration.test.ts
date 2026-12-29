import { describe, expect, it } from 'vitest';
import { createVoicedStep } from '../theory/chordVoicing';
import { harmonyGrid } from '../theory/harmonicRhythm';
import { KEYS } from '../theory/harmony';
import type { ChordStep, HarmonySettings } from '../hooks/useHarmonySettings';
import { noteToMidi, pitchClass } from './piano/notes';
import { resolveBassPitchForChord } from './harmonyVoicing';
import { transpose } from '../theory/transpose';

const makeSequence = (pulses: number): ChordStep[] => [
    { id: 'tonic-first-inversion', ...createVoicedStep('C', 'major', 0, 4, true, 1, false), durationUnits: 2, pulses },
    { id: 'dominant-second-inversion', ...createVoicedStep('C', 'major', 4, 4, true, 2, false), durationUnits: 2, pulses },
];
const meters: { meter: [number, number]; grouping?: readonly number[] }[] = [
    { meter: [4, 4] },
    { meter: [6, 8] },
    { meter: [7, 8], grouping: [2, 2, 3] },
    { meter: [7, 8], grouping: [3, 2, 2] },
];

describe('harmony meter integration data', () => {
    it.each(meters)('builds complete alternating chord slots for $meter $grouping', ({ meter, grouping }) => {
        const sequence = makeSequence(meter[0]);
        const grid = harmonyGrid(sequence, meter, grouping);
        expect(grid.indices.length).toBeGreaterThan(0);
        expect(new Set(grid.indices)).toEqual(new Set([0, 1]));
        expect(grid.segments).toBeGreaterThan(0);
        if (grouping) expect(grid.attackSlots?.length).toBeGreaterThan(0);
    });

    it('transposes inverted notes, roots and bass pitch classes through all twelve keys', () => {
        const sequence = makeSequence(4);
        const source: HarmonySettings = { rootKey: 'C', mode: 'major', octave: 4, volume: 0.3, style: 'band_bossa', sevenths: true, sequence };
        for (let semitones = 0; semitones < 12; semitones++) {
            const moved = transpose(source, semitones);
            expect(moved.rootKey).toBe(KEYS[semitones]);
            for (let i = 0; i < sequence.length; i++) {
                const before = sequence[i];
                const after = moved.sequence[i];
                expect(after.notes.map(note => noteToMidi(note)).map(note => pitchClass(note!)))
                    .toEqual(before.notes.map(note => noteToMidi(note)).map(note => pitchClass((note ?? 0) + semitones)));
                expect(after.voicing?.inversion).toBe(before.voicing?.inversion);
                expect(pitchClass(noteToMidi(`${after.voicing?.root}4`)!)).toBe((semitones + (i === 0 ? 0 : 7)) % 12);
                const notes = after.notes.map(note => noteToMidi(note)).filter((note): note is number => note !== null);
                const bass = resolveBassPitchForChord(notes, after.voicing).bass;
                expect(bass).toBeGreaterThanOrEqual(24);
                expect(bass).toBeLessThanOrEqual(55);
            }
        }
    });
});
