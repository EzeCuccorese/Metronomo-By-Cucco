import { describe, it, expect } from 'vitest';
import { arrange, isBarRange, isSong, isTempoRamp } from './setlist';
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
    it('selects an inclusive one-based range from the expanded repeated theme without changing its root', () => {
        const full = arrange(chart);
        const selected = arrange(chart, 0, -1, { start: 2, end: 5 });
        expect(selected.sequence.map(s => s.id)).toEqual(full.sequence.slice(1, 5).map(s => s.id));
        expect(selected.sequence.map(s => chordSymbol(s.notes))).toEqual(['Dm', 'E7', 'Am', 'Am']);
        expect(selected.rootKey).toBe(full.rootKey);
        expect(arrange(chart, 0, -1, { start: 4, end: 4 }).sequence.map(s => chordSymbol(s.notes))).toEqual(['Am']);
        expect(isBarRange({ start: 1, end: 1 })).toBe(true);
        expect(isBarRange({ start: 0, end: 1 })).toBe(false);
    });
    it('validates optional tempo ramps and preserves legacy songs without one', () => {
        const legacy = { id: 'old', title: 'Viejo', chart: 'A | Am', rhythm: 'zamba', bpm: 90, shift: 0 };
        const ramp = { targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' };
        expect(isSong(legacy)).toBe(true);
        expect(isTempoRamp(ramp)).toBe(true);
        expect(isSong({ ...legacy, tempoRamp: ramp })).toBe(true);
        expect(isSong({ ...legacy, tempoRamp: { ...ramp, mode: 'resistance_loop' } })).toBe(true);
        expect(isSong({ ...legacy, tempoRamp: { ...ramp, mode: 'resistance_loop', targetBpm: 90 } })).toBe(false);
        expect(isSong({ ...legacy, tempoRamp: { ...ramp, mode: 'resistance_loop', targetBpm: 89 } })).toBe(false);
        for (const invalid of [
            { ...ramp, targetBpm: 29 }, { ...ramp, targetBpm: 301 },
            { ...ramp, barsPerStep: 0 }, { ...ramp, barsPerStep: 65 },
            { ...ramp, bpmIncrement: 0 }, { ...ramp, bpmIncrement: 51 },
            { ...ramp, bpmIncrement: 2.5 }, { ...ramp, mode: 'other' },
        ]) expect(isTempoRamp(invalid)).toBe(false);
    });
    it.each([
        [{ start: 0, end: 2 }],
        [{ start: 3, end: 2 }],
        [{ start: 1, end: 13 }],
    ])('rejects impossible inclusive ranges %o', range => {
        expect(() => arrange(chart, 0, -1, range as { start: number; end: number })).toThrow();
    });
    it('rejects combining a section loop with an explicit bar range', () => {
        expect(() => arrange(chart, 0, 0, { start: 1, end: 1 })).toThrow(/Todo/);
    });
    it.each(['A | Am | 0', 'A | ???', 'A | D | 9', 'B | ', 'A | C | 3 | 2', 'A | ' + 'C '.repeat(513)])('rejects invalid charts', text => {
        expect(() => arrange(text)).toThrow();
        expect(isSong({ id: 'a', title: 'first', chart: text })).toBe(false);
    });
    it.each([
        ['band_zamba', 3, [3, 4], 3],
        ['band_bossa', 4, [4, 4], 4],
    ] as const)('articulates separate voices inside %s', (style, barBeats, timeSignature, expectedBassCount) => {
        const { notes, bassLine } = buildPianoSegment(style, {
            chord: ['A3', 'C4', 'E4'],
            previous: [],
            duration: 2,
            beats: barBeats,
            barBeats,
            barBeatOffset: 0,
            timeSignature: [...timeSignature],
            pulsesPerBeat: 2,
        });
        expect(bassLine?.length).toBe(expectedBassCount);
        expect(bassLine?.map(n => n.midi)).toContain(40);
        expect(notes.every(n => n.offset + n.duration <= 2)).toBe(true);
    });

    it('falls back to a neutral per-beat pattern when band_bossa runs in an incompatible meter', () => {
        const { notes, bassLine } = buildPianoSegment('band_bossa', {
            chord: ['A3', 'C4', 'E4'],
            previous: [],
            duration: 2,
            beats: 3,
            barBeats: 3,
            barBeatOffset: 0,
            timeSignature: [3, 4],
            pulsesPerBeat: 2,
        });
        expect(bassLine).toHaveLength(3);
        expect(bassLine?.map(n => n.midi)).toEqual([45, 45, 45]);
        expect(Array.from(new Set(notes.map(n => n.offset)))).toEqual([0, 2 / 3, 4 / 3]);
        expect(notes.every(n => n.offset + n.duration <= 2)).toBe(true);
    });
});
