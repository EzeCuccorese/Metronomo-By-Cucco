import * as Chord from '@tonaljs/chord';
import * as Note from '@tonaljs/note';
import type { MidiFileData, MidiImportWarning } from './midiFile';
import { readMidiFile } from './midiFile';
import { arrange } from './setlist';

export type MidiImportDraft = {
    title: string;
    bpm: number;
    rhythm: 'zamba' | 'bossa_nova';
    chart: string;
    shift: number;
    sourceName: string;
    warnings: MidiImportWarning[];
};
export type MidiImportResult = { ok: true; draft: MidiImportDraft } | { ok: false; error: string };

const pc = (midi: number) => ((midi % 12) + 12) % 12;
const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

function chordForBar(notes: MidiFileData['notes'], start: number, end: number, grid: number): string | undefined {
    const inside = notes.filter(note => note.tick >= start && note.tick < end);
    if (!inside.length || inside.some(note => Math.abs(note.tick - start) > grid / 8)) return undefined;
    const pcs = unique(inside.map(note => pc(note.midi)));
    if (pcs.length !== 3) return undefined;
    const matches: string[] = [];
    for (let root = 0; root < 12; root++) {
        for (const suffix of ['', 'm']) {
            const symbol = Note.fromMidi(root + 60).replace(/-?\d+$/, '') + suffix;
            const chord = Chord.get(symbol);
            if (!chord.empty && unique(chord.notes.map(value => Note.chroma(value))).join(',') === pcs.join(',')) matches.push(symbol);
        }
    }
    return matches.length === 1 ? matches[0] : undefined;
}

function addWarning(warnings: MidiImportWarning[], code: string, severity: MidiImportWarning['severity'], message: string, count: number) {
    const found = warnings.find(warning => warning.code === code);
    if (found) found.count += count;
    else warnings.push({ code, severity, message, count });
}

function safeTitle(title: string, fileName: string) {
    const base = title.trim() || fileName.replace(/\.(mid|midi)$/i, '').trim() || 'MIDI importado';
    return base.slice(0, 120);
}

function initialMeter(data: MidiFileData) {
    const first = data.meters[0];
    const meter = first?.tick === 0 ? first : { tick: 0, numerator: 4, denominator: 4 };
    return { first, meter };
}

function warnMeterSimplification(data: MidiFileData, meter: MidiFileData['meters'][number], warnings: MidiImportWarning[]) {
    if (data.meters.some(item => item.numerator !== meter.numerator || item.denominator !== meter.denominator || item.tick !== 0)) {
        addWarning(warnings, 'meter_simplified', 'approximate', 'Se propone una sola métrica para todo el borrador.', 1);
    }
}

function barLength(data: MidiFileData, numerator: number, denominator: number) {
    const supported = (numerator === 4 && denominator === 4) || (numerator === 6 && denominator === 8);
    const ticks = denominator === 8 ? data.ppq * numerator / 2 : data.ppq * numerator * 4 / denominator;
    if (!supported || !Number.isInteger(ticks) || ticks <= 0) throw Error('Solo se pueden convertir compases 4/4 y 6/8.');
    return ticks;
}

function measureTicks(data: MidiFileData, warnings: MidiImportWarning[]) {
    const { first, meter } = initialMeter(data);
    if (first && first.tick !== 0) addWarning(warnings, 'meter_defaulted', 'approximate', 'La métrica empieza después del inicio; se usa 4/4 desde el primer compás.', 1);
    warnMeterSimplification(data, meter, warnings);
    return { meter, barTicks: barLength(data, meter.numerator, meter.denominator) };
}

function convertBars(data: MidiFileData, barTicks: number) {
    let lastTick = 0;
    for (const note of data.notes) lastTick = Math.max(lastTick, note.endTick);
    const bars = Math.max(1, Math.ceil(lastTick / barTicks));
    if (bars > 512) throw Error('El MIDI supera el límite de 512 compases.');
    const chords: string[] = [];
    let unknown = 0;
    let quantized = 0;
    for (let index = 0; index < bars; index++) {
        const start = index * barTicks;
        const notes = data.notes.filter(note => note.channel !== 9 && note.tick >= start && note.tick < start + barTicks);
        if (notes.some(note => note.tick % Math.max(1, data.ppq / 2) !== 0)) quantized++;
        const chord = chordForBar(notes, start, start + barTicks, Math.max(1, data.ppq / 2));
        chords.push(chord ?? '???');
        if (!chord) unknown++;
    }
    return { chords, unknown, quantized };
}

function convert(data: MidiFileData, fileName: string): MidiImportDraft {
    const warnings = [...data.warnings.map(warning => ({ ...warning }))];
    const { meter, barTicks } = measureTicks(data, warnings);
    const musicalNotes = data.notes.filter(note => note.channel !== 9);
    warnPercussion(data.notes.length - musicalNotes.length, warnings);
    const { chords, unknown, quantized } = convertBars({ ...data, notes: musicalNotes }, barTicks);
    const firstTempo = data.tempos[0];
    const bpm = Math.round(firstTempo?.tick === 0 ? firstTempo.bpm : 120);
    addConversionWarnings(data, warnings, musicalNotes.length, unknown, quantized, firstTempo);
    const chart = 'A | ' + chords.join(' ');
    validateRecognizedChart(chart, unknown);
    return { title: safeTitle(data.title, fileName), bpm, rhythm: meter.numerator === 6 ? 'zamba' : 'bossa_nova', chart, shift: 0, sourceName: fileName, warnings };
}

function warnPercussion(count: number, warnings: MidiImportWarning[]) {
    if (count) addWarning(warnings, 'percussion_omitted', 'omitted', 'Se excluyó el canal de percusión del análisis armónico.', count);
}

function addConversionWarnings(data: MidiFileData, warnings: MidiImportWarning[], noteCount: number, unknown: number, quantized: number, tempo?: MidiFileData['tempos'][number]) {
    if (unknown) addWarning(warnings, 'bars_unrecognized', 'omitted', 'Los compases sin acorde inequívoco quedan como ??? y requieren edición.', unknown);
    if (quantized) addWarning(warnings, 'notes_quantized', 'approximate', 'Se aproximan ataques a la grilla de corcheas del cifrado.', quantized);
    if (tempo && tempo.tick !== 0) addWarning(warnings, 'tempo_defaulted', 'approximate', 'El tempo empieza después del inicio; se usa 120 BPM desde el primer compás.', 1);
    if (data.tempos.length > 1) addWarning(warnings, 'tempo_simplified', 'approximate', 'Se usa un solo tempo: los cambios de tempo se omiten.', data.tempos.length - 1);
    addWarning(warnings, 'style_proposed', 'approximate', 'El estilo y la métrica del acompañamiento son una propuesta editable.', 1);
    if (noteCount) addWarning(warnings, 'performance_omitted', 'omitted', 'Se omiten duración, articulación, registro y voces originales; se conserva solo el cifrado reconocido.', noteCount);
    if (data.tracks > 1) addWarning(warnings, 'tracks_merged', 'omitted', 'Se combinan las pistas para proponer acordes; la instrumentación no se conserva.', data.tracks - 1);
}

function validateRecognizedChart(chart: string, unknown: number) {
    if (!unknown) arrange(chart);
}

export function parseMidiFile(bytes: Uint8Array, fileName: string): MidiImportResult {
    try {
        return { ok: true, draft: convert(readMidiFile(bytes), fileName) };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'No se pudo leer el archivo MIDI.' };
    }
}
