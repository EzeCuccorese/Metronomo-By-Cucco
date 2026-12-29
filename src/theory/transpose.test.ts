import { describe, expect, it } from 'vitest';
import { resolveBassPitchForChord, toBassRegister } from '../audio/harmonyVoicing';
import { noteToMidi, pitchClass } from '../audio/piano/notes';
import type { ChordStep, HarmonySettings } from '../hooks/useHarmonySettings';
import { createVoicedStep, symbolForStep } from './chordVoicing';
import { isHarmonyStep } from './harmonicRhythm';
import { buildDiatonicChordModel, KEYS } from './harmony';
import { transpose } from './transpose';

const dm7OverFStep = (overrides: Partial<ChordStep> = {}): ChordStep => ({
    id: 'step-dm7-f',
    ...createVoicedStep('C', 'major', 1, 4, true, 1, true),
    durationUnits: 2,
    pulses: 3,
    ...overrides,
});

const legacyStep = (): ChordStep => ({
    id: 'step-legacy',
    degree: 'I',
    notes: ['C4', 'E4', 'G4'],
    durationUnits: 1,
    pulses: 2,
});

const makeSettings = (sequence: ChordStep[], rootKey = 'C', mode: HarmonySettings['mode'] = 'major'): HarmonySettings => ({
    rootKey,
    mode,
    octave: 4,
    volume: 0.4,
    style: 'band_bossa',
    sevenths: true,
    sequence,
});

describe('transpose', () => {
    it('transposes Dm7/F +2 to Em7/G with root E, key D, G2/B2 band bass, round-trip, and no mutation', () => {
        const source = makeSettings([dm7OverFStep()]);
        const snapshot = structuredClone(source);

        const up = transpose(source, 2);
        const step = up.sequence[0];

        expect(source).toEqual(snapshot);
        expect(up.rootKey).toBe('D');
        expect(step.id).toBe('step-dm7-f');
        expect(step.degree).toBe('ii7');
        expect(step.durationUnits).toBe(2);
        expect(step.pulses).toBe(3);
        expect(step.notes).toEqual(['G4', 'B4', 'D5', 'E5']);
        expect(step.voicing).toEqual({
            root: 'E',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'D',
            mode: 'major',
            octave: 4,
            leading: true,
        });
        expect(isHarmonyStep(step)).toBe(true);
        expect(symbolForStep(step)).toBe('Em7/G');

        const midis = step.notes.map(note => noteToMidi(note)!);
        expect(resolveBassPitchForChord(midis, step.voicing)).toEqual({
            bass: 43, // G2
            fifth: 47, // B2 (chord fifth of E, not D2)
        });

        const back = transpose(up, -2);
        expect(back).toEqual(snapshot);
        expect(symbolForStep(back.sequence[0])).toBe('Dm7/F');
    });

    it('keeps voicing, symbol, metadata, and band alternating bass coherent across all 12 keys', () => {
        const source = makeSettings([dm7OverFStep()]);
        const sourceMidis = source.sequence[0].notes.map(note => noteToMidi(note)!);

        for (let semitones = 0; semitones < 12; semitones++) {
            const expectedShift = pitchClass(semitones + 6) - 6;
            const moved = transpose(source, semitones);
            const step = moved.sequence[0];
            const model = buildDiatonicChordModel(
                step.voicing!.rootKey,
                step.voicing!.mode,
                step.voicing!.degreeIndex,
                step.voicing!.octave,
                { sevenths: step.voicing!.sevenths, inversion: step.voicing!.inversion },
            );

            expect(moved.rootKey).toBe(KEYS[semitones]);
            expect(isHarmonyStep(step)).toBe(true);
            expect(step.id).toBe('step-dm7-f');
            expect(step.durationUnits).toBe(2);
            expect(step.pulses).toBe(3);
            expect(step.voicing).toMatchObject({
                degreeIndex: 1,
                mode: 'major',
                sevenths: true,
                inversion: 1,
                leading: true,
                rootKey: KEYS[semitones],
                root: model.root,
            });
            expect(symbolForStep(step)).toBe(model.symbol);
            expect(symbolForStep(step)).toContain('/');

            const midis = step.notes.map(note => noteToMidi(note)!);
            expect(midis).toEqual(sourceMidis.map(midi => midi + expectedShift));

            const bass = resolveBassPitchForChord(midis, step.voicing);
            expect(bass.bass).toBe(toBassRegister(midis[0]));
            const rootPc = pitchClass(noteToMidi(`${step.voicing!.root}4`)!);
            expect(pitchClass(bass.fifth)).toBe((rootPc + 7) % 12);

            const back = transpose(moved, -semitones);
            const backStep = back.sequence[0];
            expect(back.rootKey).toBe('C');
            expect(backStep.voicing?.rootKey).toBe('C');
            expect(backStep.voicing?.root).toBe('D');
            expect(symbolForStep(backStep)).toBe('Dm7/F');
            if (semitones !== 6) {
                expect(back).toEqual(source);
            }
        }
    });

    it('preserves short-displacement octave wraps and other modes', () => {
        const untouched = makeSettings([dm7OverFStep()]);
        expect(transpose(untouched, 0)).toBe(untouched);
        expect(transpose(untouched, 12)).toBe(untouched);

        const bStep: ChordStep = {
            id: 'b-tonic',
            ...createVoicedStep('B', 'harmonic_minor', 0, 4, false, 0, true),
            durationUnits: 2,
        };
        const bUp = transpose(makeSettings([bStep], 'B', 'harmonic_minor'), 1);
        expect(bUp.rootKey).toBe('C');
        expect(bUp.sequence[0].voicing).toMatchObject({
            rootKey: 'C',
            mode: 'harmonic_minor',
            degreeIndex: 0,
            octave: 5,
            leading: true,
        });
        expect(bUp.sequence[0].notes.map(n => noteToMidi(n)!))
            .toEqual(bStep.notes.map(n => noteToMidi(n)! + 1));

        const cStep: ChordStep = {
            id: 'c-tonic',
            ...createVoicedStep('C', 'dorian', 0, 4, true, 2, false),
            durationUnits: 4,
        };
        const cDown = transpose(makeSettings([cStep], 'C', 'dorian'), -1);
        expect(cDown.rootKey).toBe('B');
        expect(cDown.sequence[0].voicing).toMatchObject({
            rootKey: 'B',
            mode: 'dorian',
            degreeIndex: 0,
            octave: 3,
            inversion: 2,
            sevenths: true,
            leading: false,
        });
        expect(cDown.sequence[0].notes.map(n => noteToMidi(n)!))
            .toEqual(cStep.notes.map(n => noteToMidi(n)! - 1));
    });

    it('keeps legacy steps without voicing compatible while shifting their notes', () => {
        const source = makeSettings([legacyStep(), dm7OverFStep()]);
        const moved = transpose(source, 2);

        expect(moved.sequence[0]).toEqual({
            id: 'step-legacy',
            degree: 'I',
            notes: ['D4', 'F#4', 'A4'],
            durationUnits: 1,
            pulses: 2,
        });
        expect(moved.sequence[0].voicing).toBeUndefined();
        expect(isHarmonyStep(moved.sequence[1])).toBe(true);
        expect(symbolForStep(moved.sequence[1])).toBe('Em7/G');
    });

    it('transposes extended voiced steps coherently across all 12 keys and round-trips', () => {
        const dm9OverF: ChordStep = {
            id: 'step-dm9-f',
            ...createVoicedStep('C', 'major', 1, 4, true, 1, true, [9, 13]),
            durationUnits: 2,
            pulses: 3,
        };
        const source = makeSettings([dm9OverF]);
        const snapshot = structuredClone(source);

        const up = transpose(source, 2);
        const step = up.sequence[0];
        expect(source).toEqual(snapshot);
        expect(step.id).toBe('step-dm9-f');
        expect(step.durationUnits).toBe(2);
        expect(step.pulses).toBe(3);
        expect(step.voicing).toEqual({
            root: 'E',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'D',
            mode: 'major',
            octave: 4,
            leading: true,
            extensions: [9, 13],
        });
        expect(isHarmonyStep(step)).toBe(true);
        expect(symbolForStep(step)).toBe('Em7(9,13)/G');

        for (let semitones = 0; semitones < 12; semitones++) {
            const moved = transpose(source, semitones);
            const movedStep = moved.sequence[0];
            expect(isHarmonyStep(movedStep)).toBe(true);
            expect(movedStep.voicing?.extensions).toEqual([9, 13]);
            expect(symbolForStep(movedStep)).toContain('(9,13)/');
            const back = transpose(moved, -semitones);
            expect(back.sequence[0].voicing?.extensions).toEqual([9, 13]);
            expect(symbolForStep(back.sequence[0])).toBe('Dm7(9,13)/F');
        }
    });

    it('transposes 2nd and 3rd inversions with full extensions keeping ascending order', () => {
        const dm13A: ChordStep = {
            id: 'step-dm13-a',
            ...createVoicedStep('C', 'major', 1, 4, true, 2, false, [9, 11, 13]),
            durationUnits: 2,
        };
        const cmaj13B: ChordStep = {
            id: 'step-cmaj13-b',
            ...createVoicedStep('C', 'major', 0, 4, true, 3, false, [9, 11, 13]),
            durationUnits: 2,
        };
        const source = makeSettings([dm13A, cmaj13B]);

        for (let semitones = 0; semitones < 12; semitones++) {
            const moved = transpose(source, semitones);
            for (const step of moved.sequence) {
                const midis = step.notes.map(note => noteToMidi(note)!);
                expect(midis).toHaveLength(7);
                expect(midis.every((midi, i) => i === 0 || midi > midis[i - 1])).toBe(true);
                expect(isHarmonyStep(step)).toBe(true);
            }
            const back = transpose(moved, -semitones);
            if (semitones !== 6) {
                expect(back.sequence[0].notes).toEqual(dm13A.notes);
                expect(back.sequence[1].notes).toEqual(cmaj13B.notes);
            } else {
                expect(symbolForStep(back.sequence[0])).toBe('Dm13/A');
                expect(symbolForStep(back.sequence[1])).toBe('Cmaj13/B');
            }
        }
    });

    it('transposes secondary dominants and tritone substitutions across 12 keys preserving bass and octave continuity', () => {
        const vOfIi: ChordStep = {
            id: 'step-v7-ii',
            ...createVoicedStep('C', 'major', 1, 4, true, 1, false, {
                extensions: [9],
                applied: { kind: 'secondary', targetDegreeIndex: 1 },
            }),
            durationUnits: 2,
            pulses: 4,
        };
        const subVOfI: ChordStep = {
            id: 'step-subv7-i',
            ...createVoicedStep('C', 'major', 0, 4, true, 1, true, {
                extensions: [11],
                applied: { kind: 'tritone', targetDegreeIndex: 0 },
            }),
            durationUnits: 2,
        };
        const source = makeSettings([vOfIi, subVOfI]);

        const up2 = transpose(source, 2);
        expect(up2.sequence[0].degree).toBe('V7/ii');
        expect(up2.sequence[0].voicing?.root).toBe('B');
        expect(up2.sequence[0].voicing?.applied).toEqual({ kind: 'secondary', targetDegreeIndex: 1 });
        expect(symbolForStep(up2.sequence[0])).toBe('B7(b9)/D#');
        expect(up2.sequence[1].degree).toBe('subV7/I');
        expect(up2.sequence[1].voicing?.root).toBe('Eb');
        expect(up2.sequence[1].voicing?.applied).toEqual({ kind: 'tritone', targetDegreeIndex: 0 });
        expect(symbolForStep(up2.sequence[1])).toBe('Eb7(#11)/G');

        const vOfIiMidis = up2.sequence[0].notes.map(note => noteToMidi(note)!);
        expect(resolveBassPitchForChord(vOfIiMidis, up2.sequence[0].voicing)).toEqual({
            bass: 39, // D#2 (3rd of B7)
            fifth: 42, // F#2 (5th of B7)
        });

        for (let semitones = 0; semitones < 12; semitones++) {
            const moved = transpose(source, semitones);
            for (const step of moved.sequence) {
                expect(isHarmonyStep(step)).toBe(true);
            }
            const back = transpose(moved, -semitones);
            expect(symbolForStep(back.sequence[0])).toBe('A7(b9)/C#');
            expect(symbolForStep(back.sequence[1])).toBe('Db7(#11)/F');
            if (semitones !== 6) {
                expect(back).toEqual(source);
            }
        }

        // Verify continuous octave wrap B4 -> C5 without jumping an extra octave.
        const bVOfIi: ChordStep = {
            id: 'b-v7-ii',
            ...createVoicedStep('B', 'major', 1, 4, true, 0, false, {
                applied: { kind: 'secondary', targetDegreeIndex: 1 },
            }),
            durationUnits: 2,
        };
        const wrapped = transpose(makeSettings([bVOfIi], 'B'), 1);
        expect(wrapped.sequence[0].notes.map(n => noteToMidi(n)!))
            .toEqual(bVOfIi.notes.map(n => noteToMidi(n)! + 1));

        // Verify functional enharmonic spelling when transposing to E major and B major.
        expect(transpose(source, 4).sequence[1].voicing?.root).toBe('F'); // subV7/I in E -> F7
        const vOfIii: ChordStep = {
            id: 'c-v7-iii',
            ...createVoicedStep('C', 'major', 2, 4, true, 0, false, {
                applied: { kind: 'secondary', targetDegreeIndex: 2 },
            }),
            durationUnits: 2,
        };
        expect(transpose(makeSettings([vOfIii]), 4).sequence[0].voicing?.root).toBe('D#'); // V7/iii in E -> D#7
        expect(transpose(makeSettings([bVOfIi], 'B'), 0).sequence[0].voicing?.root).toBe('G#'); // V7/ii in B -> G#7
    });

    it('transposes borrowed chords across all 12 keys preserving metadata, inversion, and extensions', () => {
        const iv: ChordStep = {
            id: 'step-iv',
            ...createVoicedStep('C', 'major', 3, 4, false, 1, false, {
                borrowed: { sourceMode: 'minor' },
            }),
            durationUnits: 2,
            pulses: 3,
        };
        const bVImaj7: ChordStep = {
            id: 'step-bvi',
            ...createVoicedStep('C', 'major', 5, 4, true, 1, true, {
                extensions: [11],
                borrowed: { sourceMode: 'minor' },
            }),
            durationUnits: 2,
        };
        const source = makeSettings([iv, bVImaj7]);

        const up2 = transpose(source, 2);
        expect(up2.sequence[0].degree).toBe('iv');
        expect(up2.sequence[0].voicing?.root).toBe('G');
        expect(up2.sequence[0].voicing?.borrowed).toEqual({ sourceMode: 'minor' });
        expect(symbolForStep(up2.sequence[0])).toBe('Gm/Bb');
        expect(up2.sequence[1].degree).toBe('bVImaj7');
        expect(up2.sequence[1].voicing?.root).toBe('Bb');
        expect(up2.sequence[1].voicing?.borrowed).toEqual({ sourceMode: 'minor' });
        expect(up2.sequence[1].voicing?.extensions).toEqual([11]);
        expect(symbolForStep(up2.sequence[1])).toBe('Bbmaj7(#11)/D');

        for (let semitones = 0; semitones < 12; semitones++) {
            const moved = transpose(source, semitones);
            for (const step of moved.sequence) {
                expect(isHarmonyStep(step)).toBe(true);
            }
            const back = transpose(moved, -semitones);
            expect(symbolForStep(back.sequence[0])).toBe('Fm/Ab');
            expect(symbolForStep(back.sequence[1])).toBe('Abmaj7(#11)/C');
            if (semitones !== 6) {
                expect(back).toEqual(source);
            }
        }
    });
});
