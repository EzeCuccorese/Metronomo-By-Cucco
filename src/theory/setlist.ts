import * as Chord from '@tonaljs/chord';
import * as Note from '@tonaljs/note';
import { isNumber, isPlainObject, isString } from '../state/storage';
import { pitchClass } from '../audio/piano/notes';
import { KEYS } from './harmony';
import type { TrainerMode } from '../audio/Scheduler';

export interface TempoRamp {
    targetBpm: number;
    barsPerStep: number;
    bpmIncrement: number;
    mode: TrainerMode;
}
export interface Song { id: string; title: string; chart: string; rhythm: 'zamba' | 'bossa_nova'; bpm: number; shift: number; tempoRamp?: TempoRamp }
export type BarRange = { start: number; end: number };

export function isBarRange(value: unknown): value is BarRange {
    if (!isPlainObject(value) || !isNumber(value.start) || !Number.isInteger(value.start) ||
        !isNumber(value.end) || !Number.isInteger(value.end)) return false;
    return value.start >= 1 && value.end >= value.start;
}

function voices(symbol: string, shift: number, flat: boolean) {
    const chord = Chord.get(symbol);
    if (chord.empty || chord.notes.length < 2) throw Error('Revisá el acorde ' + symbol);
    let last = 59;
    return chord.notes.map(note => {
        last += 1 + pitchClass(Note.chroma(note) + shift - last - 1);
        if (!shift) return Note.simplify(note) + (Math.floor(last / 12) - 1);
        return flat ? Note.fromMidi(last) : Note.fromMidiSharps(last);
    });
}

function section(line: string, shift: number) {
    const [name, chords, count = '1', ...extra] = line.split('|').map(s => s.trim());
    if (!name || !chords || extra.length || !/^[1-8]$/.test(count)) throw Error('Usá sección | acordes | vueltas (1 a 8)');
    const symbols = chords.split(/\s+/);
    const first = Chord.get(symbols[0]).notes[0];
    const key = first && KEYS[pitchClass(Note.chroma(first) + shift)];
    const flat = ['F','Bb','Eb','Ab'].includes(key);
    const steps = symbols.map(symbol => ({ degree: name, durationUnits: 2, notes: voices(symbol, shift, flat) }));
    return { name, steps, count: Number(count) };
}

export function arrange(chart: string, shift = 0, loop = -1, range?: BarRange) {
    if (chart.length > 4000) throw Error('El cifrado supera los 4000 caracteres');
    const parts = chart.trim().split(/\n+/).map(line => section(line, shift));
    const selected = parts[loop] ? [parts[loop]] : parts;
    const steps = selected.flatMap(part => Array.from({ length: part.count }, () => part.steps).flat());
    if (steps.length > 512) throw Error('Máximo de 512 compases por tema');
    const expanded = steps.map((step, i) => ({ ...step, id: 'bar-' + i }));
    const rootKey = KEYS[Note.chroma(expanded[0].notes[0])];
    if (!range) return { parts, sequence: expanded, rootKey };
    if (loop !== -1) throw Error('Elegí Todo para aplicar un rango de compases');
    if (!isBarRange(range) || range.end > expanded.length) throw Error('El rango de compases no existe en el tema');
    return { parts, sequence: expanded.slice(range.start - 1, range.end), rootKey };
}

function validChart(chart: string) {
    try { arrange(chart); return true; } catch { return false; }
}
const validTempo = (bpm: unknown) => isNumber(bpm) && Number.isInteger(bpm) && bpm >= 30 && bpm <= 300;
const integerInRange = (value: unknown, min: number, max: number) =>
    isNumber(value) && Number.isInteger(value) && value >= min && value <= max;
export function isTempoRamp(value: unknown): value is TempoRamp {
    if (!isPlainObject(value)) return false;
    const validMode = value.mode === 'linear' || value.mode === 'resistance_loop';
    return validTempo(value.targetBpm) && integerInRange(value.barsPerStep, 1, 64) &&
        integerInRange(value.bpmIncrement, 1, 50) && validMode;
}
const validShift = (shift: unknown) => isNumber(shift) && Number.isInteger(shift) && Math.abs(shift) <= 11;
function validSongFields(value: Record<string, unknown>) {
    return isString(value.id) && isString(value.title) && isString(value.chart) && validChart(value.chart) &&
        (value.rhythm === 'zamba' || value.rhythm === 'bossa_nova') && validTempo(value.bpm) && validShift(value.shift);
}
function validSongRamp(value: Record<string, unknown>) {
    if (value.tempoRamp === undefined) return true;
    if (!isTempoRamp(value.tempoRamp)) return false;
    return value.tempoRamp.mode !== 'resistance_loop' ||
        (isNumber(value.bpm) && value.tempoRamp.targetBpm > value.bpm);
}
export const isSong = (value: unknown): value is Song =>
    isPlainObject(value) && validSongFields(value) && validSongRamp(value);
