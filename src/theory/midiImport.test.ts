import { describe, expect, it, vi } from 'vitest';
import { arrange } from './setlist';
import type { MidiFileData } from './midiFile';
import { parseMidiFile } from './midiImport';

vi.mock('./midiFile', () => ({ readMidiFile: vi.fn() }));
import { readMidiFile } from './midiFile';

const file = (meters: MidiFileData['meters'], notes: MidiFileData['notes']): MidiFileData => ({
    title: 'Prueba sintética', ppq: 480, tracks: 1, notes, tempos: [{ tick: 0, bpm: 96 }], meters, warnings: [],
});
const triad = (tick: number, midi: number[]) => midi.map(value => ({ tick, endTick: tick + 120, midi: value, channel: 0 }));

describe('parseMidiFile', () => {
    it('creates a 4/4 draft with uniquely recognized chords that arrange successfully', () => {
        vi.mocked(readMidiFile).mockReturnValue(file([{ tick: 0, numerator: 4, denominator: 4 }], [...triad(0, [60, 64, 67]), ...triad(1920, [57, 60, 64])]));
        const result = parseMidiFile(new Uint8Array([1]), 'synthetic.mid');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.chart).toBe('A | C Am');
        expect(arrange(result.draft.chart).sequence).toHaveLength(2);
        expect(result.draft.bpm).toBe(96);
    });

    it('converts 6/8 and keeps an unrecognized bar position as an editable invalid marker', () => {
        vi.mocked(readMidiFile).mockReturnValue(file([{ tick: 0, numerator: 6, denominator: 8 }], [...triad(0, [60, 64, 67]), { tick: 1440, endTick: 1560, midi: 62, channel: 0 }]));
        const result = parseMidiFile(new Uint8Array([1]), 'meter.midi');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.rhythm).toBe('zamba');
        expect(result.draft.chart).toBe('A | C ???');
        expect(result.draft.warnings.some(warning => warning.code === 'bars_unrecognized' && warning.count === 1)).toBe(true);
        expect(() => arrange(result.draft.chart)).toThrow();
    });

    it('returns the parser explanation on malformed input', () => {
        vi.mocked(readMidiFile).mockImplementation(() => { throw Error('Archivo MIDI truncado.'); });
        expect(parseMidiFile(new Uint8Array(), 'bad.mid')).toEqual({ ok: false, error: 'Archivo MIDI truncado.' });
    });

    it('excludes percussion and keeps defaults when tempo and meter begin after tick zero', () => {
        vi.mocked(readMidiFile).mockReturnValue({
            ...file([{ tick: 480, numerator: 6, denominator: 8 }], [...triad(0, [60, 64, 67]), ...triad(0, [36, 40, 43]).map(note => ({ ...note, channel: 9 }))]),
            tempos: [{ tick: 480, bpm: 88 }],
        });
        const result = parseMidiFile(new Uint8Array([1]), 'late-metadata.mid');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.bpm).toBe(120);
        expect(result.draft.rhythm).toBe('bossa_nova');
        expect(result.draft.chart).toBe('A | C');
        expect(result.draft.warnings.map(warning => warning.code)).toEqual(expect.arrayContaining(['percussion_omitted', 'meter_defaulted', 'tempo_defaulted']));
    });
});
