import { describe, it, expect } from 'vitest';
import { arrange, isSong } from './setlist';
import { chordSymbol } from './harmony';
import { buildPianoSegment } from '../audio/piano/pianoAccompaniment';

describe('stand charts', () => {
    const chart = 'A | Am Dm E7 Am | 2\nB | C F G7 C';
    it('expands repeats and transposes only the loop with stable intervals', () => {
        expect(arrange(chart).sequence).toHaveLength(12);
        const loop = arrange(chart, 1, 1);
        expect(loop.rootKey).toBe('C#');
        expect(loop.sequence.map(s => chordSymbol(s.notes))).toEqual(['C#','F#','G#7','C#']);
        expect(arrange(chart, -1, 0).sequence[0].notes[0]).toBe('Ab4');
        expect(isSong({ id: 'a', title: 'first', chart, shift: -1, rhythm: 'zamba', bpm: 90 })).toBe(true);
    });
    it.each(['A | Am | 0', 'A | ???', 'A | D | 9', 'B | ', 'A | C | 3 | 2', 'A | ' + 'C '.repeat(513)])('rejects invalid charts', text => {
        expect(() => arrange(text)).toThrow();
        expect(isSong({ id: 'a', title: 'first', chart: text })).toBe(false);
    });
    it.each(['band_zamba','band_bossa'] as const)('articulates separate voices inside %s', style => {
        const { notes, bassLine } = buildPianoSegment(style, { chord: ['A3','C4','E4'], previous: [], duration: 2, beats: 3, pulsesPerBeat: 2 });
        expect(bassLine?.length).toBe(style === 'band_zamba' ? 3 : 4);
        expect(bassLine?.map(n => n.midi)).toContain(40);
        expect(notes.every(n => n.offset + n.duration <= 2)).toBe(true);
    });
});
