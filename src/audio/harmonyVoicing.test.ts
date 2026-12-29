import { describe, it, expect } from 'vitest';
import { isChordVoicing, type ChordVoicing } from '../theory/harmonicRhythm';
import {
    readHarmonyVoicing,
    resolveBassPitchForChord,
    resolveChordNoteStrings,
} from './harmonyVoicing';
import { noteToMidi, voiceLeadWithFixedBass } from './piano/notes';

const makeVoicing = (overrides: Partial<ChordVoicing> = {}): ChordVoicing => ({
    root: 'C',
    inversion: 1,
    degreeIndex: 0,
    sevenths: false,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: false,
    ...overrides,
});

describe('harmonyVoicing helpers', () => {
    it('extracts HarmonyStep voicing via shared isChordVoicing validator', () => {
        const valid = makeVoicing();
        expect(isChordVoicing(valid)).toBe(true);
        expect(readHarmonyVoicing({ degree: 'I', notes: ['E4', 'G4', 'C5'], durationUnits: 2, voicing: valid })).toEqual(valid);

        expect(readHarmonyVoicing({ degree: 'I', notes: ['E4', 'G4', 'C5'], durationUnits: 2, voicing: { ...valid, mode: 'invalid_mode' } })).toBeUndefined();
        expect(readHarmonyVoicing({ degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 })).toBeUndefined();
        expect(readHarmonyVoicing(null)).toBeUndefined();
    });

    describe('resolveBassPitchForChord', () => {
        it('keeps exact legacy bass and fifth when voicing is absent or root position', () => {
            expect(resolveBassPitchForChord([60, 64, 67])).toEqual({ bass: 36, fifth: 43 }); // C2, G2
            expect(resolveBassPitchForChord([67, 71, 74])).toEqual({ bass: 43, fifth: 38 }); // G2, D2
            expect(resolveBassPitchForChord([60, 64, 67], makeVoicing({ inversion: 0 }))).toEqual({ bass: 36, fifth: 43 });
        });

        it('anchors bass to the selected inversion and uses the chord real fifth when inverted', () => {
            // C/E: E4(64), G4(67), C5(72). Bass E2(40), real fifth of C is G2(43) (not B2=47).
            expect(resolveBassPitchForChord([64, 67, 72], makeVoicing({ root: 'C', inversion: 1 }))).toEqual({
                bass: 40,
                fifth: 43,
            });
            // C/G: G4(67), C5(72), E5(76). Bass G2(43), real fifth of C is G2(43).
            expect(resolveBassPitchForChord([67, 72, 76], makeVoicing({ root: 'C', inversion: 2 }))).toEqual({
                bass: 43,
                fifth: 43,
            });
        });

        it('falls back to the chord root in bass register for inverted chords without a perfect fifth', () => {
            // Bdim/D: D4(62), F4(65), B4(71). No F#, so fifth resolves to root B2(47) near D2(38) -> B1(35) or B2(47).
            const res = resolveBassPitchForChord([62, 65, 71], makeVoicing({ root: 'B', degreeIndex: 6, inversion: 1 }));
            expect(res.bass).toBe(38); // D2
            expect(res.fifth % 12).toBe(11); // B pitch class (never F#)
        });
    });

    describe('resolveChordNoteStrings', () => {
        it('returns exact notes without reordering when voicing is absent or leading is false', () => {
            const notes = ['E4', 'G4', 'C5'];
            const prev = ['F4', 'A4', 'C5'];
            expect(resolveChordNoteStrings(notes, prev)).toEqual(notes);
            expect(resolveChordNoteStrings(notes, prev, makeVoicing({ leading: false }))).toEqual(notes);

            // Unsorted input stays in exact original order when leading=false.
            const unsorted = ['G4', 'C4', 'E4'];
            expect(resolveChordNoteStrings(unsorted, prev, makeVoicing({ leading: false }))).toEqual(unsorted);
        });

        it('keeps the selected bass and voice-leads upper tones with common tones when leading is true', () => {
            const prev = ['F4', 'A4', 'C5']; // F4(65), A4(69), C5(72)
            const current = ['E3', 'G5', 'C6']; // C/E with wide upper jump
            const voiced = resolveChordNoteStrings(current, prev, makeVoicing({ root: 'C', inversion: 1, leading: true }));
            expect(voiced[0]).toBe('E3'); // selected bass strictly preserved
            expect(voiced.slice(1).map(noteToMidi)).toEqual([67, 72]); // G4 (near A4) and C5 (common tone!)
        });

        it('handles invalid or single-note chords gracefully', () => {
            expect(resolveChordNoteStrings(['E4'], ['C4', 'E4', 'G4'], makeVoicing({ leading: true }))).toEqual(['E4']);
            expect(resolveChordNoteStrings(['E4', 'X9'], ['C4', 'E4', 'G4'], makeVoicing({ leading: true }))).toEqual(['E4', 'X9']);
            expect(resolveChordNoteStrings(['E4', 'G4', 'C5'], [], makeVoicing({ leading: true }))).toEqual(['E4', 'G4', 'C5']);
        });
    });

    describe('voiceLeadWithFixedBass', () => {
        it('handles empty, single-tone and first-chord cases', () => {
            expect(voiceLeadWithFixedBass([], [60, 64, 67])).toEqual([]);
            expect(voiceLeadWithFixedBass([64], [60, 64, 67])).toEqual([64]);
            expect(voiceLeadWithFixedBass([64, 72, 67], [])).toEqual([64, 72, 67]);
        });

        it('keeps the bass strictly lowest even when previous voices sit below it', () => {
            const voiced = voiceLeadWithFixedBass([64, 67, 72], [53, 57, 60], 48, 79);
            expect(voiced[0]).toBe(64);
            voiced.slice(1).forEach(m => expect(m).toBeGreaterThan(64));
        });

        it('always finds upper candidates even when the selected bass is very high', () => {
            const voiced = voiceLeadWithFixedBass([84, 60, 64, 67], [72, 76, 79], 48, 79);
            expect(voiced[0]).toBe(84);
            expect(voiced.length).toBeGreaterThan(1);
            voiced.slice(1).forEach(m => expect(m).toBeGreaterThan(84));
        });

        it('keeps fixed bass and places extensions above the 4-note core in pad leading', () => {
            const dm13 = ['F4', 'A4', 'C5', 'D5', 'E5', 'G5', 'B5'];
            const dm13Voiced = resolveChordNoteStrings(
                dm13,
                ['C4', 'E4', 'G4'],
                makeVoicing({ root: 'D', degreeIndex: 1, sevenths: true, inversion: 1, leading: true }),
            );
            expect(dm13Voiced[0]).toBe('F4');
            expect(dm13Voiced).toEqual(['F4', 'A4', 'C5', 'D5', 'E5', 'G5', 'B5']);

            const g13 = ['B4', 'D5', 'F5', 'G5', 'A5', 'C6', 'E6'];
            const g13Voiced = resolveChordNoteStrings(
                g13,
                dm13Voiced,
                makeVoicing({ root: 'G', degreeIndex: 4, sevenths: true, inversion: 1, leading: true }),
            );
            expect(g13Voiced[0]).toBe('B4');
            const g13Midis = g13Voiced.map(n => noteToMidi(n)!);
            expect(g13Midis).toEqual([71, 74, 77, 79, 81, 84, 88]);
            for (let i = 1; i < g13Midis.length; i++) {
                expect(g13Midis[i] - g13Midis[i - 1]).toBeGreaterThan(1);
            }
        });
    });
});
