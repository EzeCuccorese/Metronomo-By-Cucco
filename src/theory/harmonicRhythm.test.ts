import { describe, it, expect } from 'vitest';
import {
    attackLength,
    harmonyGrid,
    isChordVoicing,
    isHarmonySequence,
    isHarmonyStep,
    pulseCount,
    type ChordVoicing,
} from './harmonicRhythm';

const bar = { degree: 'I', notes: ['C4'], durationUnits: 2 };
const one = { ...bar, pulses: 1 };
const two = { ...bar, pulses: 2 };

const attackSegmentsUntilNextChord = (grid: ReturnType<typeof harmonyGrid>, start: number) => {
    const nextAttack = grid.attackSlots?.find(slot => slot > start) ?? grid.indices.length;
    const segments: number[] = [];
    for (let position = start; position < nextAttack;) {
        const span = attackLength(grid, position, position % grid.segments);
        expect(span).toBeGreaterThan(0);
        segments.push(span);
        position += span;
    }
    return segments;
};

describe('harmonic rhythm', () => {
    it('counts three quarter notes in 3/4 and two dotted quarters in 6/8', () => {
        expect(harmonyGrid([two, one, bar], [3, 4])).toEqual({ segments: 3, indices: [0, 0, 1, 2, 2, 2] });
        expect(harmonyGrid([one, one, bar], [6, 8])).toEqual({ segments: 2, indices: [0, 1, 2, 2] });
        expect(harmonyGrid([one, bar], [12, 8]).indices).toEqual([0, 1, 1, 1, 1]);
    });

    it('keeps previous half bars and never drops an odd-meter chord', () => {
        const half = { ...bar, durationUnits: 1 };
        expect(harmonyGrid([half, bar], [4, 4]).indices).toEqual([0, 1, 1]);
        expect(harmonyGrid([half, one], [3, 4]).indices).toEqual([0, 0, 1]);
        expect(pulseCount({ ...bar, durationUnits: 8 }, 3)).toBe(12);
        expect(harmonyGrid([], [2, 4]).indices).toEqual([]);
    });

    it('aligns the harmonic cycle with 2+2+3 and preserves every pulse attack position', () => {
        const sequence = [one, one];
        const originalSequence = sequence.map(step => ({ ...step, notes: [...step.notes] }));
        const grid = harmonyGrid(sequence, [7, 8], [2, 2, 3]);
        const attackPositions = grid.indices.flatMap((chord, slot) =>
            slot === 0 || chord !== grid.indices[slot - 1] ? [slot] : []);

        expect(sequence).toEqual(originalSequence);
        expect(grid.segments).toBe(7);
        expect(grid.indices).toHaveLength(14);
        expect(attackPositions).toEqual([0, 2, 4, 7, 9, 11]);
        expect([0, 2, 4, 7, 9, 11].map(slot => attackLength(grid, slot, slot % grid.segments)))
            .toEqual([2, 2, 3, 2, 2, 3]);
    });

    it('adapts legacy half-bar durations and a single pulse to the full 3+2+2 bar', () => {
        expect(harmonyGrid([bar], [5, 8], [2, 3])).toEqual({
            segments: 5,
            indices: [0, 0, 0, 0, 0],
            attackSlots: [0],
        });
        const twoTwoThree = harmonyGrid([one], [7, 8], [2, 2, 3]);
        expect(twoTwoThree.attackSlots).toEqual([0, 2, 4]);
        expect([0, 2, 4].map(slot => attackLength(twoTwoThree, slot, slot % twoTwoThree.segments)))
            .toEqual([2, 2, 3]);

        const grid = harmonyGrid([one], [7, 8], [3, 2, 2]);
        expect(grid).toEqual({
            segments: 7,
            indices: Array<number>(7).fill(0),
            attackSlots: [0, 3, 5],
        });
        expect([0, 3, 5].map(slot => attackLength(grid, slot, slot % grid.segments))).toEqual([3, 2, 2]);
        expect(attackLength(grid, 1, 1)).toBe(0);
    });

    it('restarts a continuing two- or four-pulse chord at the bar line without gaps', () => {
        const twoPulseGrid = harmonyGrid([one, one, two], [7, 8], [2, 2, 3]);
        expect(twoPulseGrid.attackSlots).not.toContain(7);
        expect(attackLength(twoPulseGrid, 4, 4)).toBe(3); // Positions 4..6.
        expect(attackLength(twoPulseGrid, 7, 0)).toBe(2); // Positions 7..8 continue the chord.
        expect(attackLength(twoPulseGrid, 8, 1)).toBe(0);

        const fourPulseGrid = harmonyGrid([one, one, { ...bar, pulses: 4 }], [7, 8], [2, 2, 3]);
        expect(fourPulseGrid.attackSlots).not.toContain(7);
        expect(attackLength(fourPulseGrid, 4, 4)).toBe(3); // Positions 4..6.
        expect(attackLength(fourPulseGrid, 7, 0)).toBe(7); // Positions 7..13 continue the chord.
        expect(attackLength(fourPulseGrid, 8, 1)).toBe(0);
    });

    it('covers every 3+2+2 segment for two- and four-pulse chords across the bar line', () => {
        const twoPulseGrid = harmonyGrid([one, one, two], [7, 8], [3, 2, 2]);
        expect(twoPulseGrid.attackSlots).toContain(5);
        expect(attackSegmentsUntilNextChord(twoPulseGrid, 5)).toEqual([2, 3]);

        const fourPulseGrid = harmonyGrid([one, one, { ...bar, pulses: 4 }], [7, 8], [3, 2, 2]);
        expect(fourPulseGrid.attackSlots).toContain(5);
        expect(attackSegmentsUntilNextChord(fourPulseGrid, 5)).toEqual([2, 7]);
    });

    it('rejects unbounded and fractional stored durations', () => {
        expect(isHarmonySequence([one, bar])).toBe(true);
        expect(isHarmonySequence([{ ...one, pulses: 0.5 }])).toBe(false);
        expect(isHarmonySequence([{ ...bar, durationUnits: 1e12 }])).toBe(false);
    });

    it('validates optional voicing metadata while preserving legacy steps and durations', () => {
        const voicing: ChordVoicing = {
            root: 'D',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: false,
        };
        const voiced = { degree: 'ii7', notes: ['F4', 'A4', 'C5', 'D5'], durationUnits: 2, pulses: 3, voicing };

        expect(isChordVoicing(voicing)).toBe(true);
        expect(isHarmonyStep(voiced)).toBe(true);
        expect(isHarmonySequence([bar, voiced])).toBe(true);
        expect(pulseCount(voiced, 4)).toBe(3);
        expect(harmonyGrid([voiced], [4, 4]).indices).toEqual([0, 0, 0]);

        expect(isHarmonyStep({ ...voiced, voicing: null })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, root: 'H' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, rootKey: 'C4' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, mode: 'invalid' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, degreeIndex: 7 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, degreeIndex: 1.5 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, octave: 9 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, inversion: -1 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, sevenths: false, inversion: 3 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, sevenths: true, inversion: 4 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, leading: 'yes' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, leading: undefined } })).toBe(false);
        // Reject voicing whose root contradicts key, mode, and degreeIndex.
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, root: 'C' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, degreeIndex: 0 } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, rootKey: 'G' } })).toBe(false);
        expect(isHarmonyStep({ ...voiced, voicing: { ...voicing, mode: 'locrian' } })).toBe(false);
    });

    it('validates optional diatonic extensions in voicing metadata', () => {
        const base: ChordVoicing = {
            root: 'D',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: false,
        };
        const validSets = [[9], [11], [13], [9, 11], [9, 13], [11, 13], [9, 11, 13]] as const;
        for (const extensions of validSets) {
            expect(isChordVoicing({ ...base, extensions })).toBe(true);
        }

        // Legacy without extensions stays valid.
        expect(isChordVoicing(base)).toBe(true);

        // Reject empty, unsorted, duplicate, out-of-set, non-array, and extensions without sevenths.
        expect(isChordVoicing({ ...base, extensions: [] })).toBe(false);
        expect(isChordVoicing({ ...base, extensions: [11, 9] })).toBe(false);
        expect(isChordVoicing({ ...base, extensions: [9, 9] })).toBe(false);
        expect(isChordVoicing({ ...base, extensions: [7] })).toBe(false);
        expect(isChordVoicing({ ...base, extensions: '9' })).toBe(false);
        expect(isChordVoicing({ ...base, sevenths: false, extensions: [9] })).toBe(false);
    });

    it('validates optional applied dominant metadata and preserves legacy steps', () => {
        const vOfIi: ChordVoicing = {
            root: 'A',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: false,
            applied: { kind: 'secondary', targetDegreeIndex: 1 },
        };
        const subVOfI: ChordVoicing = {
            root: 'Db',
            inversion: 0,
            degreeIndex: 0,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: true,
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        };

        expect(isChordVoicing(vOfIi)).toBe(true);
        expect(isChordVoicing(subVOfI)).toBe(true);
        expect(isHarmonyStep(bar)).toBe(true); // legacy without voicing/applied

        expect(isChordVoicing({ ...vOfIi, sevenths: false })).toBe(false);
        expect(isChordVoicing({ ...vOfIi, applied: { kind: 'other', targetDegreeIndex: 1 } })).toBe(false);
        expect(isChordVoicing({ ...vOfIi, applied: { kind: 'secondary', targetDegreeIndex: 2 } })).toBe(false);
        expect(isChordVoicing({ ...vOfIi, applied: { kind: 'secondary', targetDegreeIndex: 7 } })).toBe(false);
        expect(isChordVoicing({ ...vOfIi, degreeIndex: 6, root: 'F#', applied: { kind: 'secondary', targetDegreeIndex: 6 } })).toBe(false);
        expect(isChordVoicing({ ...vOfIi, root: 'D' })).toBe(false); // contradicts V7/ii root A
    });

    it('validates optional borrowed chord metadata and enforces mutual exclusion with applied', () => {
        const bVI: ChordVoicing = {
            root: 'Ab',
            inversion: 1,
            degreeIndex: 5,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: false,
            borrowed: { sourceMode: 'minor' },
        };
        expect(isChordVoicing(bVI)).toBe(true);
        expect(isHarmonyStep(bar)).toBe(true); // legacy without borrowed

        expect(isChordVoicing({ ...bVI, applied: { kind: 'secondary', targetDegreeIndex: 5 } })).toBe(false);
        expect(isChordVoicing({ ...bVI, borrowed: { sourceMode: 'major' } })).toBe(false); // self-borrow
        expect(isChordVoicing({ ...bVI, borrowed: { sourceMode: 'locrian' } })).toBe(false); // outside parallelModesFor
        expect(isChordVoicing({ ...bVI, borrowed: { sourceMode: 'invalid' } })).toBe(false);
        expect(isChordVoicing({ ...bVI, root: 'A' })).toBe(false); // contradicts bVI root Ab
    });
});
