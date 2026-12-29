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
export type SectionRole = 'intro' | 'primera' | 'segunda' | 'coda';
export interface ChartPart {
    name: string;
    steps: Array<{ degree: string; durationUnits: number; notes: string[] }>;
    count: number;
    role?: SectionRole;
}
export interface Visit { partIndex: number; sourceBar: number; pass: number }
export interface Arrangement {
    parts: ChartPart[];
    sequence: Array<{ degree: string; durationUnits: number; notes: string[]; id: string }>;
    visits: Visit[];
    rootKey: string;
}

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

function section(line: string, shift: number): ChartPart {
    const [name, chords, count = '1', roleText, ...extra] = line.split('|').map(s => s.trim());
    const role = roleText || undefined;
    if (!name || !chords || extra.length || !/^[1-8]$/.test(count)) throw Error('Usá sección | acordes | vueltas (1 a 8)');
    if (role && !['intro', 'primera', 'segunda', 'coda'].includes(role)) throw Error('El rol debe ser intro, primera, segunda o coda');
    if (role && count !== '1') throw Error('Las secciones con rol deben tener 1 vuelta');
    const symbols = chords.split(/\s+/);
    const first = Chord.get(symbols[0]).notes[0];
    const key = first && KEYS[pitchClass(Note.chroma(first) + shift)];
    const flat = ['F','Bb','Eb','Ab'].includes(key);
    const steps = symbols.map(symbol => ({ degree: name, durationUnits: 2, notes: voices(symbol, shift, flat) }));
    return { name, steps, count: Number(count), ...(role ? { role: role as SectionRole } : {}) };
}

export function parseChart(chart: string, shift = 0): ChartPart[] {
    if (chart.length > 4000) throw Error('El cifrado supera los 4000 caracteres');
    if (!chart.trim()) throw Error('El cifrado debe tener al menos una sección');
    const parts = chart.trim().split(/\n+/).map(line => section(line, shift));
    validateRolePlacement(parts);
    validateEndingPairs(parts);
    return parts;
}

function validateRolePlacement(parts: ChartPart[]) {
    const introIndexes = parts.flatMap((part, index) => part.role === 'intro' ? [index] : []);
    const codaIndexes = parts.flatMap((part, index) => part.role === 'coda' ? [index] : []);
    if (introIndexes.length > 1 || (introIndexes.length && introIndexes[0] !== 0)) throw Error('Intro solo puede aparecer al inicio');
    if (codaIndexes.length > 1 || (codaIndexes.length && codaIndexes[0] !== parts.length - 1)) throw Error('Coda solo puede aparecer al final');
}

function validateEndingPairs(parts: ChartPart[]) {
    parts.forEach((part, index) => {
        if (part.role === 'primera' && (parts[index - 1]?.count !== 2 || parts[index - 1]?.role || parts[index + 1]?.role !== 'segunda')) {
            throw Error('Primera y segunda deben seguir inmediatamente una sección normal de 2 vueltas');
        }
        if (part.role === 'segunda' && parts[index - 1]?.role !== 'primera') throw Error('Segunda debe seguir inmediatamente a primera');
    });
    if (parts.filter(part => part.role === 'primera').length !== parts.filter(part => part.role === 'segunda').length) {
        throw Error('Cada primera debe tener su segunda');
    }
}

function appendPart(parts: ChartPart[], sourceStarts: number[], sequence: Arrangement['sequence'], visits: Visit[], partIndex: number, pass: number) {
    parts[partIndex].steps.forEach((step, barIndex) => {
        sequence.push({ ...step, id: 'bar-' + sequence.length });
        visits.push({ partIndex, sourceBar: sourceStarts[partIndex] + barIndex, pass });
    });
}

const isEnding = (part: ChartPart) => part.role === 'primera' || part.role === 'segunda';
const hasEndingPair = (parts: ChartPart[], index: number) =>
    parts[index].count === 2 && parts[index + 1]?.role === 'primera' && parts[index + 2]?.role === 'segunda';

function appendEndingGroup(parts: ChartPart[], sourceStarts: number[], sequence: Arrangement['sequence'], visits: Visit[], partIndex: number) {
    appendPart(parts, sourceStarts, sequence, visits, partIndex, 1);
    appendPart(parts, sourceStarts, sequence, visits, partIndex + 1, 1);
    appendPart(parts, sourceStarts, sequence, visits, partIndex, 2);
    appendPart(parts, sourceStarts, sequence, visits, partIndex + 2, 2);
}

function appendSelectedPart(parts: ChartPart[], sourceStarts: number[], sequence: Arrangement['sequence'], visits: Visit[], partIndex: number, useFullChart: boolean) {
    const part = parts[partIndex];
    if (useFullChart && isEnding(part)) return 0;
    if (useFullChart && hasEndingPair(parts, partIndex)) {
        appendEndingGroup(parts, sourceStarts, sequence, visits, partIndex);
        return 2;
    }
    for (let pass = 1; pass <= part.count; pass++) appendPart(parts, sourceStarts, sequence, visits, partIndex, pass);
    return 0;
}

export function compileChart(parts: ChartPart[], loop = -1): { sequence: Arrangement['sequence']; visits: Visit[] } {
    const useFullChart = loop === -1 || !parts[loop];
    const selected = useFullChart ? parts.map((_, index) => index) : [loop];
    const sequence: Arrangement['sequence'] = [];
    const visits: Visit[] = [];
    const sourceStarts: number[] = [];
    let sourceBar = 1;
    for (const part of parts) { sourceStarts.push(sourceBar); sourceBar += part.steps.length; }
    for (let cursor = 0; cursor < selected.length; cursor++) {
        cursor += appendSelectedPart(parts, sourceStarts, sequence, visits, selected[cursor], useFullChart);
    }
    if (sequence.length > 512) throw Error('Máximo de 512 compases por tema');
    return { sequence, visits };
}

export function arrange(chart: string, shift = 0, loop = -1, range?: BarRange): Arrangement {
    const parts = parseChart(chart, shift);
    const compiled = compileChart(parts, loop);
    const { sequence: expanded } = compiled;
    const rootKey = KEYS[Note.chroma(expanded[0]?.notes[0])];
    const base = { parts, rootKey };
    if (!range) return { ...base, sequence: expanded, visits: compiled.visits };
    if (loop !== -1) throw Error('Elegí Todo para aplicar un rango de compases');
    if (!isBarRange(range) || range.end > expanded.length) throw Error('El rango de compases no existe en el tema');
    return { ...base, sequence: expanded.slice(range.start - 1, range.end), visits: compiled.visits.slice(range.start - 1, range.end) };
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
