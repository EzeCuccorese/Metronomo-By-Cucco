import { describe, expect, it } from 'vitest';
import { fretboardMidi, fretboardPositions, FRETBOARD_LAST_FRET, STANDARD_GUITAR_TUNING } from './fretboard';

describe('standard guitar fretboard map', () => {
    it('maps open strings and the octave fret to MIDI pitches', () => {
        expect(STANDARD_GUITAR_TUNING).toEqual([40, 45, 50, 55, 59, 64]);
        expect(fretboardMidi(0, 0)).toBe(40);
        expect(fretboardMidi(5, 0)).toBe(64);
        expect(fretboardMidi(0, FRETBOARD_LAST_FRET)).toBe(52);
        expect(fretboardMidi(5, FRETBOARD_LAST_FRET)).toBe(76);
    });

    it('finds every in-range position for the same MIDI pitch', () => {
        expect(fretboardPositions(64)).toEqual([
            { stringIndex: 3, fret: 9 },
            { stringIndex: 4, fret: 5 },
            { stringIndex: 5, fret: 0 },
        ]);
        expect(fretboardPositions(39)).toEqual([]);
    });

    it('rejects invalid strings, frets, and fractional pitches', () => {
        expect(fretboardMidi(-1, 0)).toBeNull();
        expect(fretboardMidi(6, 0)).toBeNull();
        expect(fretboardMidi(0, -1)).toBeNull();
        expect(fretboardMidi(0, 13)).toBeNull();
        expect(fretboardMidi(0, 1.5)).toBeNull();
        expect(fretboardPositions(60.5)).toEqual([]);
    });
});
