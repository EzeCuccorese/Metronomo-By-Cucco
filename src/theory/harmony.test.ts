import { describe, expect, it } from 'vitest';
import * as Note from '@tonaljs/note';
import {
    buildDiatonicChord,
    buildDiatonicChordModel,
    buildDiatonicProgression,
    canApplyDominant,
    chordSymbol,
    harmonicFunction,
    isModeId,
    KEYS,
    MODES,
    parallelModesFor,
    scaleChromas,
    transposeChord,
    transposeKey,
    transposeProgression,
    transposeProgressionBySemitones,
} from './harmony';

const byValue = (a: number, b: number) => a - b;

describe('buildDiatonicChord', () => {
    it('spells seventh chords of the major scale', () => {
        const chords = [0, 1, 2, 3, 4, 5, 6].map(i => buildDiatonicChord('C', 'major', i, 4, true));
        expect(chords.map(c => c.degree)).toEqual(['Imaj7', 'ii7', 'iii7', 'IVmaj7', 'V7', 'vi7', 'viiø7']);
        expect(chords.map(c => c.symbol)).toEqual(['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5']);
        expect(chords[6].notes).toEqual(['B4', 'D5', 'F5', 'A5']);
    });

    it('uses proper spelling instead of sharps (Bb in F major, flats in Eb)', () => {
        expect(buildDiatonicChord('F', 'major', 3, 4).notes).toEqual(['Bb4', 'D5', 'F5']);
        expect(buildDiatonicChord('Eb', 'major', 4, 3).notes).toEqual(['Bb3', 'D4', 'F4']);
        expect(buildDiatonicChord('E', 'major', 5, 4).notes).toEqual(['C#5', 'E5', 'G#5']);
    });

    it('builds the extra modes with the right degrees', () => {
        const degrees = (mode: Parameters<typeof buildDiatonicChord>[1]) =>
            [0, 1, 2, 3, 4, 5, 6].map(i => buildDiatonicChord('C', mode, i, 4).degree);
        expect(degrees('phrygian')).toEqual(['i', 'II', 'III', 'iv', 'v°', 'VI', 'vii']);
        expect(degrees('lydian')).toEqual(['I', 'II', 'iii', 'iv°', 'V', 'vi', 'vii']);
        expect(degrees('locrian')).toEqual(['i°', 'II', 'iii', 'iv', 'V', 'VI', 'vii']);
        expect(degrees('harmonic_minor')).toEqual(['i', 'ii°', 'III+', 'iv', 'V', 'VI', 'vii°']);
        expect(degrees('melodic_minor')).toEqual(['i', 'ii', 'III+', 'IV', 'V', 'vi°', 'vii°']);
    });

    it('respells double accidentals without changing the sounding pitch', () => {
        const { notes } = buildDiatonicChord('C#', 'lydian', 3, 4); // F## A# C#
        expect(notes.every(n => /^[A-G][#b]?\d$/.test(n))).toBe(true);
        expect(notes[0]).toBe('G4');
    });
});

describe('chordSymbol', () => {
    it('names triads, sevenths and falls back to Tonal for other shapes', () => {
        expect(chordSymbol(['C4', 'E4', 'G4'])).toBe('C');
        expect(chordSymbol(['A4', 'C5', 'E5'])).toBe('Am');
        expect(chordSymbol(['B4', 'D5', 'F5'])).toBe('Bdim');
        expect(chordSymbol(['G4', 'B4', 'D5', 'F5'])).toBe('G7');
        expect(chordSymbol(['C4', 'D4', 'G4'])).toMatch(/^C/);
        expect(chordSymbol([])).toBe('');
    });

    it('deduplicates repeated pitch classes and names open root-position voicings', () => {
        expect(chordSymbol(['C4', 'E4', 'G4', 'C5'])).toBe('C');
        expect(chordSymbol(['C4', 'E4', 'G4', 'G4'])).toBe('C');
        expect(chordSymbol(['C4', 'G4', 'E5'])).toBe('C');
    });

    it('prefers the known root for inversions without heuristically guessing ambiguous shapes', () => {
        expect(chordSymbol(['F4', 'A4', 'C5', 'D5'], 'D')).toBe('Dm7/F');
        expect(chordSymbol(['E4', 'G4', 'C5'], 'C')).toBe('C/E');
        expect(chordSymbol(['E5', 'G#5', 'C6'], 'C')).toBe('Caug/E');
        expect(chordSymbol(['B5', 'D6', 'F6', 'G#6'], 'G#')).toBe('G#dim7/B');
        expect(chordSymbol(['F4', 'A4', 'C5', 'D5'])).toBe('F6');
    });
});

describe('modes and scales', () => {
    it('lists every mode once and validates ids', () => {
        expect(new Set(MODES.map(m => m.id)).size).toBe(MODES.length);
        expect(MODES.every(m => isModeId(m.id))).toBe(true);
        expect(isModeId('bebop')).toBe(false);
    });

    it('computes scale pitch classes for the new modes', () => {
        expect(scaleChromas(0, 'dorian').sort(byValue)).toEqual([0, 2, 3, 5, 7, 9, 10]);
        expect(scaleChromas(4, 'phrygian').sort(byValue)).toEqual([0, 2, 4, 5, 7, 9, 11]);
        expect(scaleChromas(9, 'harmonic_minor').sort(byValue)).toEqual([0, 2, 4, 5, 8, 9, 11]);
        expect(scaleChromas(9, 'melodic_minor').sort(byValue)).toEqual([0, 2, 4, 6, 8, 9, 11]);
    });
});

function assertChordParity(mode: Parameters<typeof buildDiatonicChord>[1], key: string, sevenths: boolean) {
    for (let degree = 0; degree < 7; degree++) {
        const legacy = buildDiatonicChord(key, mode, degree, 4, sevenths);
        const model = buildDiatonicChordModel(key, mode, degree, 4, { sevenths });
        expect(model.degree).toBe(legacy.degree);
        expect(model.notes).toEqual(legacy.notes);
        expect(model.inversion).toBe(0);
        expect(model.bass).toBe(model.root);
        if (!model.spelledNotes.some(n => /(##|bb)/.test(n))) {
            expect(model.symbol).toBe(legacy.symbol);
            expect(model.baseSymbol).toBe(legacy.symbol);
        }
    }
}

describe('buildDiatonicChordModel', () => {
    it('stays compatible with buildDiatonicChord in root position across all 9 modes', () => {
        for (const mode of MODES) {
            for (const key of KEYS) {
                assertChordParity(mode.id, key, false);
                assertChordParity(mode.id, key, true);
            }
        }
    });

    it('uses mode-aware harmonic functions and keeps default harmonicFunction for major', () => {
        const majorFunctions = [0, 1, 2, 3, 4, 5, 6].map(d => harmonicFunction(d));
        expect(majorFunctions).toEqual(['tonic', 'subdominant', 'tonic', 'subdominant', 'dominant', 'tonic', 'dominant']);
        expect(harmonicFunction(Number.NaN)).toBe('modal');
        expect(harmonicFunction(Number.POSITIVE_INFINITY)).toBe('modal');

        expect(buildDiatonicChordModel('C', 'dorian', 5, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('C', 'mixolydian', 2, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('C', 'harmonic_minor', 2, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('A', 'melodic_minor', 5, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('C', 'phrygian', 1, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('C', 'phrygian', 4, 4, { sevenths: true }).function).toBe('modal');
        expect(buildDiatonicChordModel('C', 'locrian', 4, 4, { sevenths: true }).function).toBe('modal');

        expect(buildDiatonicChordModel('A', 'harmonic_minor', 0, 4).function).toBe('tonic');
        expect(buildDiatonicChordModel('A', 'harmonic_minor', 3, 4).function).toBe('subdominant');
        expect(buildDiatonicChordModel('A', 'harmonic_minor', 4, 4, { sevenths: true }).function).toBe('dominant');
    });

    it('preserves theoretical double accidentals in metadata while keeping engine notes MIDI-equivalent', () => {
        const abLocII = buildDiatonicChordModel('Ab', 'locrian', 1, 4);
        expect(abLocII.root).toBe('Bbb');
        expect(abLocII.baseSymbol).toBe('Bbb');
        expect(abLocII.spelledNotes).toEqual(['Bbb4', 'Db5', 'Fb5']);
        expect(abLocII.notes).toEqual(['A4', 'Db5', 'Fb5']);
        expect(abLocII.notes.map(n => Note.midi(n))).toEqual(abLocII.spelledNotes.map(n => Note.midi(n)));

        const abLocV = buildDiatonicChordModel('Ab', 'locrian', 4, 4);
        expect(abLocV.root).toBe('Ebb');
        expect(abLocV.baseSymbol).toBe('Ebb');
        expect(abLocV.notes).toEqual(['D5', 'Gb5', 'A5']);
        expect(abLocV.notes.map(n => Note.midi(n))).toEqual(abLocV.spelledNotes.map(n => Note.midi(n)));

        const cSharpLydIV = buildDiatonicChordModel('C#', 'lydian', 3, 4);
        expect(cSharpLydIV.root).toBe('F##');
        expect(cSharpLydIV.baseSymbol).toBe('F##dim');
        expect(cSharpLydIV.spelledNotes).toEqual(['F##4', 'A#4', 'C#5']);
        expect(cSharpLydIV.notes).toEqual(['G4', 'A#4', 'C#5']);
        expect(cSharpLydIV.notes.map(n => Note.midi(n))).toEqual(cSharpLydIV.spelledNotes.map(n => Note.midi(n)));
    });

    it('normalizes keys with octaves or lowercase and handles invalid or non-finite inputs', () => {
        const withOctave = buildDiatonicChordModel('C4', 'major', 0, 4);
        expect(withOctave.rootKey).toBe('C');
        expect(withOctave.notes).toEqual(['C4', 'E4', 'G4']);

        const lowercase = buildDiatonicChordModel('c', 'major', 0, 4);
        expect(lowercase.rootKey).toBe('C');
        expect(lowercase.notes).toEqual(['C4', 'E4', 'G4']);

        const badDegree = buildDiatonicChordModel('C', 'major', Number.NaN, 4, { inversion: Number.NaN });
        expect(badDegree.degreeIndex).toBe(0);
        expect(badDegree.inversion).toBe(0);
        expect(badDegree.degree).toBe('I');
        expect(badDegree.function).toBe('tonic');
        expect(badDegree.notes).toEqual(['C4', 'E4', 'G4']);

        const legacyNeg = buildDiatonicChord('C', 'major', -1, 4);
        expect(legacyNeg.degree).toBe('vii°');
        expect(legacyNeg.notes).toEqual(['B4', 'D5', 'F5']);

        expect(transposeKey('H', 2)).toBe('H');
        expect(transposeKey('C', Number.NaN)).toBe('C');
    });

    it('computes harmonic function, intervals, semitones and bass for triads and sevenths', () => {
        const cmaj7 = buildDiatonicChordModel('C', 'major', 0, 4, { sevenths: true });
        expect(cmaj7).toMatchObject({
            rootKey: 'C',
            mode: 'major',
            degreeIndex: 0,
            degree: 'Imaj7',
            function: 'tonic',
            root: 'C',
            bass: 'C',
            inversion: 0,
            baseSymbol: 'Cmaj7',
            symbol: 'Cmaj7',
            intervals: ['1P', '3M', '5P', '7M'],
            semitones: [0, 4, 7, 11],
            notes: ['C4', 'E4', 'G4', 'B4'],
        });

        const dm7 = buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true });
        expect(dm7.function).toBe('subdominant');
        expect(dm7.intervals).toEqual(['1P', '3m', '5P', '7m']);

        const g7 = buildDiatonicChordModel('C', 'major', 4, 4, { sevenths: true });
        expect(g7.function).toBe('dominant');
        expect(g7.intervals).toEqual(['1P', '3M', '5P', '7m']);

        const functions = [0, 1, 2, 3, 4, 5, 6].map(d => harmonicFunction(d));
        expect(functions).toEqual(['tonic', 'subdominant', 'tonic', 'subdominant', 'dominant', 'tonic', 'dominant']);
    });

    it('handles inversions for triads and sevenths with slash notation and ascending pitch', () => {
        const triad1 = buildDiatonicChordModel('C', 'major', 0, 4, { inversion: 1 });
        expect(triad1.notes).toEqual(['E4', 'G4', 'C5']);
        expect(triad1.bass).toBe('E');
        expect(triad1.symbol).toBe('C/E');
        expect(triad1.baseSymbol).toBe('C');
        expect(triad1.intervals).toEqual(['1P', '3M', '5P']);

        const triad2 = buildDiatonicChordModel('C', 'major', 0, 4, { inversion: 2 });
        expect(triad2.notes).toEqual(['G4', 'C5', 'E5']);
        expect(triad2.bass).toBe('G');
        expect(triad2.symbol).toBe('C/G');

        const seventh3 = buildDiatonicChordModel('G', 'major', 4, 3, { sevenths: true, inversion: 3 });
        expect(seventh3.baseSymbol).toBe('D7');
        expect(seventh3.bass).toBe('C');
        expect(seventh3.symbol).toBe('D7/C');
        expect(seventh3.notes).toEqual(['C5', 'D5', 'F#5', 'A5']);

        const clampedHigh = buildDiatonicChordModel('C', 'major', 0, 4, { inversion: 3 });
        expect(clampedHigh.inversion).toBe(2);
        expect(clampedHigh.bass).toBe('G');

        const clampedLow = buildDiatonicChordModel('C', 'major', 0, 4, { inversion: -2 });
        expect(clampedLow.inversion).toBe(0);
        expect(clampedLow.bass).toBe('C');
    });

    it('respects key signatures and enharmonic spelling', () => {
        const fSharpVii = buildDiatonicChordModel('F#', 'major', 6, 4);
        expect(fSharpVii.root).toBe('E#');
        expect(fSharpVii.notes).toEqual(['E#5', 'G#5', 'B5']);
        expect(fSharpVii.baseSymbol).toBe('E#dim');

        const gFlatIV = buildDiatonicChordModel('Gb', 'major', 3, 4, { inversion: 1 });
        expect(gFlatIV.root).toBe('Cb');
        expect(gFlatIV.notes).toEqual(['Eb5', 'Gb5', 'Cb6']);
        expect(gFlatIV.bass).toBe('Eb');
        expect(gFlatIV.symbol).toBe('Cb/Eb');

        const cSharpI = buildDiatonicChordModel('C#', 'major', 0, 4, { sevenths: true, inversion: 1 });
        const dFlatI = buildDiatonicChordModel('Db', 'major', 0, 4, { sevenths: true, inversion: 1 });
        expect(cSharpI.root).toBe('C#');
        expect(dFlatI.root).toBe('Db');
        expect(cSharpI.bass).toBe('E#');
        expect(dFlatI.bass).toBe('F');
        expect(cSharpI.notes.map(n => Note.midi(n))).toEqual(dFlatI.notes.map(n => Note.midi(n)));
    });

    it('models minor modes accurately with degrees, functions and intervals', () => {
        const aHarm = [0, 1, 2, 3, 4, 5, 6].map(i => buildDiatonicChordModel('A', 'harmonic_minor', i, 4, { sevenths: true }));
        expect(aHarm.map(c => c.degree)).toEqual(['imaj7', 'iiø7', 'III+maj7', 'iv7', 'V7', 'VImaj7', 'vii°7']);
        expect(aHarm.map(c => c.baseSymbol)).toEqual(['AmMaj7', 'Bm7b5', 'Cmaj7#5', 'Dm7', 'E7', 'Fmaj7', 'G#dim7']);
        expect(aHarm[4].function).toBe('dominant');
        expect(aHarm[6].intervals).toEqual(['1P', '3m', '5d', '7d']);

        const aMel = [0, 1, 2, 3, 4, 5, 6].map(i => buildDiatonicChordModel('A', 'melodic_minor', i, 4, { sevenths: true }));
        expect(aMel[0].baseSymbol).toBe('AmMaj7');
        expect(aMel[3].baseSymbol).toBe('D7');
        expect(aMel[5].baseSymbol).toBe('F#m7b5');
    });
});

describe('transportable progressions', () => {
    const majorSpecs = [
        { degreeIndex: 1, sevenths: true, inversion: 0 },
        { degreeIndex: 4, sevenths: true, inversion: 3 },
        { degreeIndex: 0, sevenths: true, inversion: 0 },
        { degreeIndex: 5, sevenths: false, inversion: 1 },
    ] as const;

    it('transposes a major progression across all 12 keys preserving degree, function, intervals and inversion', () => {
        const source = buildDiatonicProgression('C', 'major', majorSpecs, 4);
        for (const key of KEYS) {
            const moved = transposeProgression(source, key);
            expect(moved.rootKey).toBe(key);
            expect(moved.mode).toBe('major');
            expect(moved.chords).toHaveLength(source.chords.length);
            moved.chords.forEach((chord, idx) => {
                const orig = source.chords[idx];
                expect(chord.degree).toBe(orig.degree);
                expect(chord.function).toBe(orig.function);
                expect(chord.intervals).toEqual(orig.intervals);
                expect(chord.semitones).toEqual(orig.semitones);
                expect(chord.inversion).toBe(orig.inversion);
                expect(chord.notes).toHaveLength(orig.notes.length);
                const midis = chord.notes.map(n => Note.midi(n) ?? -1);
                expect([...midis].sort(byValue)).toEqual(midis);
                expect(chord.bass).toBe(Note.pitchClass(chord.notes[0]));
                expect(chord.symbol).toBe(chord.inversion > 0 ? `${chord.baseSymbol}/${chord.bass}` : chord.baseSymbol);
            });
        }
    });

    it('transposes a minor-mode progression across all 12 keys', () => {
        const minorSpecs = [
            { degreeIndex: 0, sevenths: false, inversion: 0 },
            { degreeIndex: 3, sevenths: false, inversion: 2 },
            { degreeIndex: 4, sevenths: true, inversion: 1 },
            { degreeIndex: 0, sevenths: false, inversion: 0 },
        ];
        const source = buildDiatonicProgression('A', 'harmonic_minor', minorSpecs, 3);
        for (const key of KEYS) {
            const moved = transposeProgression(source, key);
            expect(moved.chords.map(c => c.degree)).toEqual(['i', 'iv', 'V7', 'i']);
            expect(moved.chords.map(c => c.function)).toEqual(['tonic', 'subdominant', 'dominant', 'tonic']);
            expect(moved.chords.map(c => c.inversion)).toEqual([0, 2, 1, 0]);
            expect(moved.chords[2].intervals).toEqual(['1P', '3M', '5P', '7m']);
            moved.chords.forEach(c => {
                expect(c.notes.every(n => /^[A-G][#b]?\d$/.test(n))).toBe(true);
            });
        }
    });

    it('supports transposeKey with canonical, flat and sharp spelling options', () => {
        expect(transposeKey('Db', 0)).toBe('Db');
        expect(transposeKey('F#', 12)).toBe('F#');
        expect(transposeKey('C', 1)).toBe('C#');
        expect(transposeKey('C', 1, { preferFlats: true })).toBe('Db');
        expect(transposeKey('C', 3, { preferFlats: false })).toBe('D#');
        expect(transposeKey('C', -2)).toBe('Bb');
    });

    it('round-trips progressions back to the exact original state for all semitone shifts', () => {
        const source = buildDiatonicProgression('C', 'major', majorSpecs, 4);
        for (let shift = -13; shift <= 13; shift++) {
            const away = transposeProgressionBySemitones(source, shift);
            away.chords.forEach((chord, idx) => {
                const origMidis = source.chords[idx].notes.map(n => Note.midi(n) ?? Number.NaN);
                const awayMidis = chord.notes.map(n => Note.midi(n) ?? Number.NaN);
                expect(awayMidis).toEqual(origMidis.map(m => m + shift));
                expect(Note.midi(chord.notes[0])).toBe(origMidis[0] + shift);
                expect(chord.inversion).toBe(source.chords[idx].inversion);
            });
            const back = transposeProgressionBySemitones(away, -shift);
            expect(back).toEqual(source);
            back.chords.forEach((chord, idx) => {
                expect(chord.notes.map(n => Note.midi(n))).toEqual(
                    source.chords[idx].notes.map(n => Note.midi(n)),
                );
            });
        }
    });

    it('shifts exact MIDI pitches across octave boundaries, +/-12, +/-13, enharmonics and per-chord octaves', () => {
        const bSource = buildDiatonicProgression(
            'B',
            'major',
            [
                { degreeIndex: 0, sevenths: true, inversion: 0, octave: 3 },
                { degreeIndex: 4, sevenths: true, inversion: 1, octave: 5 },
            ],
            3,
        );
        const bUp1 = transposeProgressionBySemitones(bSource, 1);
        expect(bUp1.rootKey).toBe('C');
        expect(bUp1.octave).toBe(4);
        expect(bUp1.chords[0].notes[0]).toBe('C4');
        expect(bUp1.chords[0].octave).toBe(4);
        expect(bUp1.chords[1].octave).toBe(6);
        bUp1.chords.forEach((chord, idx) => {
            expect(chord.notes.map(n => Note.midi(n))).toEqual(
                bSource.chords[idx].notes.map(n => (Note.midi(n) ?? 0) + 1),
            );
        });
        expect(transposeProgressionBySemitones(bUp1, -1)).toEqual(bSource);

        const cSource = buildDiatonicProgression(
            'C',
            'major',
            [
                { degreeIndex: 0, sevenths: false, inversion: 0, octave: 4 },
                { degreeIndex: 3, sevenths: true, inversion: 2, octave: 3 },
            ],
            4,
        );
        const cDown1 = transposeProgressionBySemitones(cSource, -1);
        expect(cDown1.rootKey).toBe('B');
        expect(cDown1.octave).toBe(3);
        expect(cDown1.chords[0].notes[0]).toBe('B3');
        cDown1.chords.forEach((chord, idx) => {
            expect(chord.notes.map(n => Note.midi(n))).toEqual(
                cSource.chords[idx].notes.map(n => (Note.midi(n) ?? 0) - 1),
            );
        });
        expect(transposeProgressionBySemitones(cDown1, 1)).toEqual(cSource);

        const dbSource = buildDiatonicProgression('Db', 'major', majorSpecs, 4);
        for (const shift of [-13, -12, 12, 13]) {
            const moved = transposeProgressionBySemitones(dbSource, shift, { preferFlats: true });
            moved.chords.forEach((chord, idx) => {
                expect(chord.notes.map(n => Note.midi(n))).toEqual(
                    dbSource.chords[idx].notes.map(n => (Note.midi(n) ?? 0) + shift),
                );
            });
            if (Math.abs(shift) === 12) {
                expect(moved.rootKey).toBe('Db');
            }
            expect(transposeProgressionBySemitones(moved, -shift, { preferFlats: true })).toEqual(dbSource);
        }

        const overridden = transposeProgressionBySemitones(bSource, 1, { octave: 2 });
        expect(overridden.rootKey).toBe('C');
        expect(overridden.octave).toBe(2);
        expect(overridden.chords.every(c => c.octave === 2)).toBe(true);
        expect(overridden.chords[0].notes[0]).toBe('C2');
    });

    it('does not mutate input specs, chords, or progressions', () => {
        const specs = Object.freeze(majorSpecs.map(s => Object.freeze({ ...s })));
        const source = buildDiatonicProgression('C', 'major', specs, 4);
        source.chords.forEach(chord => {
            Object.freeze(chord.notes);
            Object.freeze(chord.intervals);
            Object.freeze(chord.semitones);
            Object.freeze(chord);
        });
        Object.freeze(source.chords);
        Object.freeze(source);

        const snapshot = JSON.stringify(source);
        const movedProg = transposeProgression(source, 'Eb');
        const movedChord = transposeChord(source.chords[0], 'F#');

        expect(movedProg).not.toBe(source);
        expect(movedProg.chords).not.toBe(source.chords);
        expect(movedChord).not.toBe(source.chords[0]);
        expect(JSON.stringify(source)).toBe(snapshot);
    });
});

describe('diatonic extensions (9, 11, 13)', () => {
    it('builds exact symbols according to real intervals without implying omitted extensions', () => {
        const dm9 = buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [9] });
        expect(dm9.symbol).toBe('Dm9');
        expect(dm9.extensions).toEqual([9]);
        expect(dm9.notes).toEqual(['D4', 'F4', 'A4', 'C5', 'E5']);
        expect(dm9.intervals).toEqual(['1P', '3m', '5P', '7m', '9M']);
        expect(dm9.semitones).toEqual([0, 3, 7, 10, 14]);

        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [9, 11] }).symbol).toBe('Dm11');
        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [9, 11, 13] }).symbol).toBe('Dm13');
        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [11] }).symbol).toBe('Dm7(11)');
        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [13] }).symbol).toBe('Dm7(13)');
        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [9, 13] }).symbol).toBe('Dm7(9,13)');
        expect(buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: true, extensions: [11, 13] }).symbol).toBe('Dm7(11,13)');

        expect(buildDiatonicChordModel('C', 'major', 2, 4, { sevenths: true, extensions: [9] }).symbol).toBe('Em7(b9)');
        expect(buildDiatonicChordModel('C', 'major', 2, 4, { sevenths: true, extensions: [9, 11, 13] }).symbol).toBe('Em7(b9,11,b13)');
        expect(buildDiatonicChordModel('C', 'major', 3, 4, { sevenths: true, extensions: [11] }).symbol).toBe('Fmaj7(#11)');
        expect(buildDiatonicChordModel('C', 'major', 3, 4, { sevenths: true, extensions: [9, 11] }).symbol).toBe('Fmaj7(9,#11)');
        expect(buildDiatonicChordModel('C', 'major', 6, 4, { sevenths: true, extensions: [9, 11, 13] }).symbol).toBe('Bm7b5(b9,11,b13)');
        expect(buildDiatonicChordModel('A', 'harmonic_minor', 4, 4, { sevenths: true, extensions: [9, 13] }).symbol).toBe('E7(b9,b13)');
        expect(buildDiatonicChordModel('D', 'dorian', 0, 4, { sevenths: true, extensions: [9, 11, 13] }).symbol).toBe('Dm13');
        expect(buildDiatonicChordModel('E', 'phrygian', 0, 4, { sevenths: true, extensions: [9] }).symbol).toBe('Em7(b9)');
        expect(buildDiatonicChordModel('F', 'lydian', 0, 4, { sevenths: true, extensions: [9, 11, 13] }).symbol).toBe('Fmaj7(9,#11,13)');
    });

    it('keeps inversions anchored to the four core tones and ignores extensions on triads', () => {
        const triad = buildDiatonicChordModel('C', 'major', 1, 4, { sevenths: false, extensions: [9] });
        expect(triad.symbol).toBe('Dm');
        expect(triad.extensions).toBeUndefined();
        expect(triad.notes).toEqual(['D4', 'F4', 'A4']);

        const dm9OverF = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 1,
            extensions: [9],
        });
        expect(dm9OverF.symbol).toBe('Dm9/F');
        expect(dm9OverF.notes).toEqual(['F4', 'A4', 'C5', 'D5', 'E5']);
        expect(dm9OverF.bass).toBe('F');

        const dm13Inv3 = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 3,
            extensions: [9, 11, 13],
        });
        expect(dm13Inv3.symbol).toBe('Dm13/C');
        expect(dm13Inv3.inversion).toBe(3);
        expect(dm13Inv3.notes).toEqual(['C5', 'D5', 'F5', 'A5', 'E6', 'G6', 'B6']);
        expect(dm13Inv3.bass).toBe('C');

        const dm13Inv2 = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 2,
            extensions: [9, 11, 13],
        });
        expect(dm13Inv2.symbol).toBe('Dm13/A');
        expect(dm13Inv2.notes).toEqual(['A4', 'C5', 'D5', 'F5', 'E6', 'G6', 'B6']);

        const cmaj13Inv3 = buildDiatonicChordModel('C', 'major', 0, 4, {
            sevenths: true,
            inversion: 3,
            extensions: [9, 11, 13],
        });
        expect(cmaj13Inv3.symbol).toBe('Cmaj13/B');
        expect(cmaj13Inv3.notes).toEqual(['B4', 'C5', 'E5', 'G5', 'D6', 'F6', 'A6']);

        const em13Inv3 = buildDiatonicChordModel('C', 'major', 2, 4, {
            sevenths: true,
            inversion: 3,
            extensions: [9, 11, 13],
        });
        expect(em13Inv3.symbol).toBe('Em7(b9,11,b13)/D');
        expect(em13Inv3.notes).toEqual(['D5', 'E5', 'G5', 'B5', 'F6', 'A6', 'C7']);
    });

    it('keeps notes strictly ascending with tensions above the core across all degrees and inversions', () => {
        const cases = [0, 1, 2, 3, 4, 5, 6].flatMap(degree =>
            [0, 1, 2, 3].map(inversion => ({ degree, inversion })),
        );
        for (const { degree, inversion } of cases) {
            const chord = buildDiatonicChordModel('C', 'major', degree, 4, {
                sevenths: true,
                inversion,
                extensions: [9, 11, 13],
            });
            const midis = chord.notes.map(note => Note.midi(note)!);
            expect(midis).toHaveLength(7);
            expect(midis.every((midi, i) => i === 0 || midi > midis[i - 1])).toBe(true);
            expect(chord.spelledNotes.map(note => Note.midi(note))).toEqual(midis);
            expect(Note.pitchClass(chord.notes[0])).toBe(Note.pitchClass(chord.bass));
            expect(chord.notes.every(note => /^[A-G](#|##|b|bb)?[0-8]$/.test(note))).toBe(true);
        }

        const dm11Inv2 = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 2,
            extensions: [11],
        });
        expect(dm11Inv2.notes).toEqual(['A4', 'C5', 'D5', 'F5', 'G5']);

        const dm11Inv3 = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 3,
            extensions: [11],
        });
        expect(dm11Inv3.notes).toEqual(['C5', 'D5', 'F5', 'A5', 'G6']);
    });

    it('keeps all 12 keys, 7 degrees, and octaves 3..5 strictly ascending within engine note regex [0-8]', () => {
        const combinations = KEYS.flatMap(key =>
            [3, 4, 5].flatMap(octave =>
                [0, 1, 2, 3, 4, 5, 6].map(degree => ({ key, octave, degree })),
            ),
        );
        for (const { key, octave, degree } of combinations) {
            const chord = buildDiatonicChordModel(key, 'major', degree, octave, {
                sevenths: true,
                inversion: 3,
                extensions: [9, 11, 13],
            });
            const midis = chord.notes.map(note => Note.midi(note)!);
            expect(midis).toHaveLength(7);
            expect(midis.every((midi, i) => i === 0 || midi > midis[i - 1])).toBe(true);
            expect(chord.notes.every(note => /^[A-G](#|##|b|bb)?[0-8]$/.test(note))).toBe(true);
        }
    });
});

describe('applied dominants (secondary and tritone substitution)', () => {
    it('gates tonicizable targets with canApplyDominant', () => {
        expect([0, 1, 2, 3, 4, 5].map(deg => canApplyDominant('C', 'major', deg))).toEqual([
            true, true, true, true, true, true,
        ]);
        expect(canApplyDominant('C', 'major', 6)).toBe(false); // vii°
        expect(canApplyDominant('A', 'minor', 1)).toBe(false); // ii°
        expect(canApplyDominant('A', 'minor', 3)).toBe(true);  // iv
        expect(canApplyDominant('A', 'harmonic_minor', 2)).toBe(false); // III+
        expect(canApplyDominant('A', 'harmonic_minor', 6)).toBe(false); // vii°
        expect(canApplyDominant('C', 'major', Number.NaN)).toBe(false);
    });

    it('builds secondary dominants and tritone substitutions with shared guide tones and exact function', () => {
        const vOfIi = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            applied: { kind: 'secondary', targetDegreeIndex: 1 },
        });
        expect(vOfIi.degree).toBe('V7/ii');
        expect(vOfIi.symbol).toBe('A7');
        expect(vOfIi.function).toBe('dominant');
        expect(vOfIi.root).toBe('A');
        expect(vOfIi.applied).toEqual({ kind: 'secondary', targetDegreeIndex: 1 });
        expect(vOfIi.intervals).toEqual(['1P', '3M', '5P', '7m']);

        const vOfV = buildDiatonicChordModel('C', 'major', 4, 4, {
            sevenths: true,
            applied: { kind: 'secondary', targetDegreeIndex: 4 },
        });
        expect(vOfV.symbol).toBe('D7');
        expect(vOfV.degree).toBe('V7/V');

        const subVOfV = buildDiatonicChordModel('C', 'major', 4, 4, {
            sevenths: true,
            applied: { kind: 'tritone', targetDegreeIndex: 4 },
        });
        expect(subVOfV.degree).toBe('subV7/V');
        expect(subVOfV.symbol).toBe('Ab7');
        expect(subVOfV.function).toBe('dominant');
        expect(subVOfV.root).toBe('Ab');

        // Shared tritone guide tones (3rd and 7th swapped enharmonically)
        const vOfVGuides = [Note.chroma(vOfV.notes[1]), Note.chroma(vOfV.notes[3])].sort((a, b) => a - b);
        const subVOfVGuides = [Note.chroma(subVOfV.notes[1]), Note.chroma(subVOfV.notes[3])].sort((a, b) => a - b);
        expect(subVOfVGuides).toEqual(vOfVGuides);

        const subVOfI = buildDiatonicChordModel('C', 'major', 0, 4, {
            sevenths: true,
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVOfI.degree).toBe('subV7/I');
        expect(subVOfI.symbol).toBe('Db7');
        expect(subVOfI.function).toBe('dominant');
    });

    it('uses functional enharmonic spelling for sharp and flat keys while keeping readable MIDI-equivalent roots', () => {
        // V7/iii in E major targets G#m -> D#7 (not Eb7)
        const vOfIiiInE = buildDiatonicChordModel('E', 'major', 2, 4, {
            sevenths: true,
            applied: { kind: 'secondary', targetDegreeIndex: 2 },
        });
        expect(vOfIiiInE.root).toBe('D#');
        expect(vOfIiiInE.symbol).toBe('D#7');

        // V7/ii in B major targets C#m -> G#7 (not Ab7)
        const vOfIiInB = buildDiatonicChordModel('B', 'major', 1, 4, {
            sevenths: true,
            applied: { kind: 'secondary', targetDegreeIndex: 1 },
        });
        expect(vOfIiInB.root).toBe('G#');
        expect(vOfIiInB.symbol).toBe('G#7');

        // subV7/I in E major -> F7, in C major -> Db7
        const subVInE = buildDiatonicChordModel('E', 'major', 0, 4, {
            sevenths: true,
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVInE.root).toBe('F');
        expect(subVInE.symbol).toBe('F7');

        // Flat keys simplify rare double/white enharmonics to readable MIDI-equivalent roots
        const subVInEb = buildDiatonicChordModel('Eb', 'major', 0, 4, {
            sevenths: true,
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVInEb.root).toBe('E');
        expect(subVInEb.symbol).toBe('E7');
        expect(Note.chroma(subVInEb.root)).toBe((Note.chroma('Eb') + 1) % 12);

        const subVInAb = buildDiatonicChordModel('Ab', 'major', 0, 4, {
            sevenths: true,
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVInAb.root).toBe('A');
        expect(subVInAb.symbol).toBe('A7');
        expect(Note.chroma(subVInAb.root)).toBe((Note.chroma('Ab') + 1) % 12);
    });

    it('supports inversions and deterministic tensions for major, minor, and tritone targets', () => {
        const vOfV9 = buildDiatonicChordModel('C', 'major', 4, 4, {
            sevenths: true,
            extensions: [9],
            applied: { kind: 'secondary', targetDegreeIndex: 4 },
        });
        expect(vOfV9.symbol).toBe('D9');

        const vOfViAltered = buildDiatonicChordModel('C', 'major', 5, 4, {
            sevenths: true,
            extensions: [9, 13],
            applied: { kind: 'secondary', targetDegreeIndex: 5 },
        });
        expect(vOfViAltered.symbol).toBe('E7(b9,b13)');

        const subVOfILydianDom = buildDiatonicChordModel('C', 'major', 0, 4, {
            sevenths: true,
            inversion: 1,
            extensions: [9, 11, 13],
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVOfILydianDom.symbol).toBe('Db7(9,#11,13)/F');
        const midis = subVOfILydianDom.notes.map(n => Note.midi(n)!);
        expect(midis.every((m, i) => i === 0 || m > midis[i - 1])).toBe(true);

        const vOfIiInv3 = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            inversion: 3,
            extensions: [9, 11, 13],
            applied: { kind: 'secondary', targetDegreeIndex: 1 },
        });
        expect(vOfIiInv3.symbol).toBe('A7(b9,11,b13)/G');
        const inv3Midis = vOfIiInv3.notes.map(n => Note.midi(n)!);
        expect(inv3Midis.every((m, i) => i === 0 || m > inv3Midis[i - 1])).toBe(true);
    });

    it('stays valid and strictly ascending across all 12 keys and octaves 3..5', () => {
        const combos = KEYS.flatMap(key =>
            [3, 4, 5].flatMap(octave =>
                (['secondary', 'tritone'] as const).map(kind => ({ key, octave, kind })),
            ),
        );
        for (const { key, octave, kind } of combos) {
            const chord = buildDiatonicChordModel(key, 'major', 1, octave, {
                sevenths: true,
                inversion: 3,
                extensions: [9, 11, 13],
                applied: { kind, targetDegreeIndex: 1 },
            });
            const midis = chord.notes.map(n => Note.midi(n)!);
            expect(midis).toHaveLength(7);
            expect(midis.every((m, i) => i === 0 || m > midis[i - 1])).toBe(true);
            expect(chord.notes.every(n => /^[A-G](#|##|b|bb)?[0-8]$/.test(n))).toBe(true);
            expect(chord.function).toBe('dominant');
        }
    });
});

describe('modal interchange (borrowed chords)', () => {
    it('lists parallel modes excluding the home mode', () => {
        expect(parallelModesFor('major')).toEqual(['minor', 'phrygian', 'lydian', 'mixolydian']);
        expect(parallelModesFor('minor')).toEqual(['major', 'dorian', 'phrygian', 'lydian']);
        expect(parallelModesFor('dorian')).toEqual(['major', 'minor']);
        for (const { id } of MODES) {
            expect(parallelModesFor(id)).not.toContain(id);
        }
    });

    it('borrows chords in C major and A minor with chromatic roman numerals relative to the tonic major scale', () => {
        const iv = buildDiatonicChordModel('C', 'major', 3, 4, {
            sevenths: false,
            borrowed: { sourceMode: 'minor' },
        });
        expect(iv.degree).toBe('iv');
        expect(iv.symbol).toBe('Fm');
        expect(iv.mode).toBe('major');
        expect(iv.function).toBe('subdominant');
        expect(iv.borrowed).toEqual({ sourceMode: 'minor' });

        const bVImaj7 = buildDiatonicChordModel('C', 'major', 5, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'minor' },
        });
        expect(bVImaj7.degree).toBe('bVImaj7');
        expect(bVImaj7.symbol).toBe('Abmaj7');

        const bVII = buildDiatonicChordModel('C', 'major', 6, 4, {
            sevenths: false,
            borrowed: { sourceMode: 'minor' },
        });
        expect(bVII.degree).toBe('bVII');
        expect(bVII.symbol).toBe('Bb');

        const bIII = buildDiatonicChordModel('C', 'major', 2, 4, {
            sevenths: false,
            borrowed: { sourceMode: 'minor' },
        });
        expect(bIII.degree).toBe('bIII');
        expect(bIII.symbol).toBe('Eb');

        const bII = buildDiatonicChordModel('C', 'major', 1, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'phrygian' },
        });
        expect(bII.degree).toBe('bIImaj7');
        expect(bII.symbol).toBe('Dbmaj7');

        const sharpIv = buildDiatonicChordModel('C', 'major', 3, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'lydian' },
        });
        expect(sharpIv.degree).toBe('#ivø7');
        expect(sharpIv.symbol).toBe('F#m7b5');

        // A minor borrowing from parallel major, dorian, phrygian
        const picardy = buildDiatonicChordModel('A', 'minor', 0, 4, {
            sevenths: false,
            borrowed: { sourceMode: 'major' },
        });
        expect(picardy.degree).toBe('I');
        expect(picardy.symbol).toBe('A');
        expect(picardy.mode).toBe('minor');

        const dorianIV7 = buildDiatonicChordModel('A', 'minor', 3, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'dorian' },
        });
        expect(dorianIV7.degree).toBe('IV7');
        expect(dorianIV7.symbol).toBe('D7');

        const majorV = buildDiatonicChordModel('A', 'minor', 4, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'major' },
        });
        expect(majorV.degree).toBe('V7');
        expect(majorV.symbol).toBe('E7');
        expect(majorV.function).toBe('dominant');

        const neapolitan = buildDiatonicChordModel('A', 'minor', 1, 4, {
            sevenths: true,
            borrowed: { sourceMode: 'phrygian' },
        });
        expect(neapolitan.degree).toBe('bIImaj7');
        expect(neapolitan.symbol).toBe('Bbmaj7');
    });

    it('preserves inversions, extensions, ascending order, and MIDI range across all 12 keys', () => {
        const bVIInv1 = buildDiatonicChordModel('C', 'major', 5, 4, {
            sevenths: true,
            inversion: 1,
            extensions: [11],
            borrowed: { sourceMode: 'minor' },
        });
        expect(bVIInv1.symbol).toBe('Abmaj7(#11)/C');
        const bVImidis = bVIInv1.notes.map(n => Note.midi(n)!);
        expect(bVImidis.every((m, i) => i === 0 || m > bVImidis[i - 1])).toBe(true);

        const combos = KEYS.flatMap(key =>
            [3, 4, 5].map(octave => ({ key, octave })),
        );
        for (const { key, octave } of combos) {
            const chord = buildDiatonicChordModel(key, 'major', 5, octave, {
                sevenths: true,
                inversion: 3,
                extensions: [9, 11, 13],
                borrowed: { sourceMode: 'minor' },
            });
            const midis = chord.notes.map(n => Note.midi(n)!);
            expect(midis).toHaveLength(7);
            expect(midis.every((m, i) => i === 0 || m > midis[i - 1])).toBe(true);
            expect(chord.notes.every(n => /^[A-G](#|##|b|bb)?[0-8]$/.test(n))).toBe(true);
            expect(chord.degree).toBe('bVImaj7');
            expect(chord.borrowed).toEqual({ sourceMode: 'minor' });
        }
    });
});
