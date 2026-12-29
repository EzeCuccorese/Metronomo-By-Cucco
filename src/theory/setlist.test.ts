import { describe, it, expect } from 'vitest';
import { arrange, compileChart, isBarRange, isSong, isTempoRamp, parseChart } from './setlist';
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
    it('compiles intro, two bodies with first and second endings, and coda with aligned source visits', () => {
        const text = 'I | Am | 1 | intro\nA | C G | 2\nB | F | 1 | primera\nC | Dm | 1 | segunda\nD | E7\nO | Am | 1 | coda';
        const result = arrange(text);
        expect(result.sequence.map(step => chordSymbol(step.notes))).toEqual(['Am', 'C', 'G', 'F', 'C', 'G', 'Dm', 'E7', 'Am']);
        expect(result.visits).toEqual([
            { partIndex: 0, sourceBar: 1, pass: 1 },
            { partIndex: 1, sourceBar: 2, pass: 1 }, { partIndex: 1, sourceBar: 3, pass: 1 },
            { partIndex: 2, sourceBar: 4, pass: 1 },
            { partIndex: 1, sourceBar: 2, pass: 2 }, { partIndex: 1, sourceBar: 3, pass: 2 },
            { partIndex: 3, sourceBar: 5, pass: 2 }, { partIndex: 4, sourceBar: 6, pass: 1 },
            { partIndex: 5, sourceBar: 7, pass: 1 },
        ]);
        expect(result.visits).toHaveLength(result.sequence.length);
        expect(arrange(text, 1).sequence[0].notes[0]).toBe('Bb4');
        expect(arrange(text, 0, -1, { start: 3, end: 6 }).visits).toEqual(result.visits.slice(2, 6));
        expect(arrange(text, 0, 1).sequence.map(step => chordSymbol(step.notes))).toEqual(['C', 'G', 'C', 'G']);
        expect(arrange(text, 0, 999).sequence.map(step => chordSymbol(step.notes))).toEqual(result.sequence.map(step => chordSymbol(step.notes)));
    });
    it('parses roles and rejects role placement, pairing, and repeat violations', () => {
        expect(parseChart('A | Am | 1 | intro')[0].role).toBe('intro');
        for (const invalid of [
            'A | Am | 1 | bridge',
            'A | Am | 2 | intro',
            'A | Am\nB | C | 1 | intro',
            'A | Am | 1 | coda\nB | C',
            'A | Am | 2\nB | C | 1 | primera',
            'A | Am | 2\nB | C | 1 | primera\nC | D',
            'A | Am | 2\nB | C | 1 | segunda',
        ]) expect(() => arrange(invalid)).toThrow();
    });
    it('keeps isolated section loops and enforces the compiled 512-bar ceiling', () => {
        const twoPassPart = 'A | Am | 2';
        expect(arrange(twoPassPart, 0, 0).visits).toEqual([
            { partIndex: 0, sourceBar: 1, pass: 1 },
            { partIndex: 0, sourceBar: 1, pass: 2 },
        ]);
        expect(arrange('A | Am | 2\nB | C | 1 | primera\nC | D | 1 | segunda', 0, 1).sequence)
            .toHaveLength(1);
        expect(() => arrange('A | ' + 'Am '.repeat(257) + '| 2')).toThrow(/512/);
        expect(compileChart(parseChart('A | Am | 2')).visits.map(visit => visit.pass)).toEqual([1, 2]);
    });
    it('compiles multiple first and second ending groups independently', () => {
        const text = 'A | C | 2\nB | Dm | 1 | primera\nC | Em | 1 | segunda\nD | F | 2\nE | G | 1 | primera\nF | Am | 1 | segunda';
        const result = arrange(text);
        expect(result.sequence.map(step => chordSymbol(step.notes))).toEqual(['C', 'Dm', 'C', 'Em', 'F', 'G', 'F', 'Am']);
        expect(result.visits.filter(visit => visit.partIndex === 2 || visit.partIndex === 5).map(visit => visit.pass)).toEqual([2, 2]);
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
