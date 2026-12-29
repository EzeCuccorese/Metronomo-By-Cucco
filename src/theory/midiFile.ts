export const MAX_MIDI_BYTES = 2_097_152;
const MAX_TRACKS = 64;
const MAX_EVENTS = 100_000;
const MAX_TICK = 100_000_000;
const MAX_VLQ_BYTES = 4;

export type MidiImportWarning = { code: string; severity: "omitted" | "approximate"; message: string; count: number };
export type MidiFileData = {
  title: string;
  ppq: number;
  tracks: number;
  notes: { tick: number; endTick: number; midi: number; channel: number }[];
  tempos: { tick: number; bpm: number }[];
  meters: { tick: number; numerator: number; denominator: number }[];
  warnings: MidiImportWarning[];
};

type Reader = { bytes: Uint8Array; pos: number; end: number };
type Pending = { tick: number; midi: number; channel: number };
type ParsedTrack = Omit<MidiFileData, "ppq" | "tracks">;
const fail = (message: string): never => { throw new Error(`Archivo MIDI inválido: ${message}`); };

function need(r: Reader, count: number): void {
  if (!Number.isSafeInteger(count) || count < 0 || r.pos + count > r.end) fail("el contenido está truncado o excede su bloque");
}
function u8(r: Reader): number { need(r, 1); return r.bytes[r.pos++]; }
function u16(r: Reader): number { return (u8(r) << 8) | u8(r); }
function u32(r: Reader): number { return (u8(r) * 0x1000000) + (u8(r) << 16) + (u8(r) << 8) + u8(r); }
function tag(r: Reader): string { need(r, 4); const s = String.fromCharCode(...r.bytes.subarray(r.pos, r.pos + 4)); r.pos += 4; return s; }
function vlq(r: Reader): number {
  let value = 0;
  for (let i = 0; i < MAX_VLQ_BYTES; i += 1) {
    const byte = u8(r);
    value = value * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) return value;
  }
  return fail("un valor VLQ supera cuatro bytes");
}
function warn(warnings: MidiImportWarning[], code: string, severity: MidiImportWarning["severity"], message: string): void {
  const found = warnings.find((item) => item.code === code);
  if (found) found.count += 1;
  else warnings.push({ code, severity, message, count: 1 });
}
function textValue(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/\0/g, "").trim();
}
function readTempo(r: Reader, tick: number, size: number, output: ParsedTrack): void {
  if (size !== 3) fail("evento de tempo con longitud incorrecta");
  const micros = (u8(r) << 16) | (u8(r) << 8) | u8(r);
  if (micros === 0) fail("el tempo no puede ser cero");
  output.tempos.push({ tick, bpm: 60_000_000 / micros });
}
function readMeter(r: Reader, tick: number, size: number, output: ParsedTrack): void {
  if (size !== 4) fail("evento de compás con longitud incorrecta");
  const numerator = u8(r); const exponent = u8(r); u8(r); u8(r);
  if (!numerator || exponent > 7) fail("métrica fuera de rango");
  output.meters.push({ tick, numerator, denominator: 2 ** exponent });
}
function warnMeta(warnings: MidiImportWarning[], kind: number): void {
  if (kind >= 0x01 && kind <= 0x09) warn(warnings, "texto_ignorado", "omitted", "Se ignoraron eventos de texto MIDI.");
  else warn(warnings, "meta_ignorada", "omitted", "Se ignoraron eventos de metadatos MIDI no compatibles.");
}
function readMeta(r: Reader, tick: number, output: ParsedTrack): boolean {
  const kind = u8(r); const size = vlq(r); need(r, size);
  const start = r.pos;
  if (kind === 0x2f) { if (size !== 0) fail("fin de pista con longitud incorrecta"); return true; }
  if (kind === 0x51) readTempo(r, tick, size, output);
  else if (kind === 0x58) readMeter(r, tick, size, output);
  else if (kind === 0x03 && !output.title) output.title = textValue(r.bytes.subarray(start, start + size));
  else warnMeta(output.warnings, kind);
  r.pos = start + size;
  return false;
}
function closeNote(output: ParsedTrack, pending: Map<string, Pending[]>, tick: number, channel: number, midi: number): void {
  const key = `${channel}:${midi}`; const queue = pending.get(key);
  if (!queue?.length) { warn(output.warnings, "note_off_sin_inicio", "omitted", "Se ignoraron finales de nota sin inicio correspondiente."); return; }
  const note = queue.shift()!;
  if (tick > note.tick) output.notes.push({ ...note, endTick: tick });
  else warn(output.warnings, "nota_duracion_cero", "omitted", "Se ignoraron notas sin duración positiva.");
  if (!queue.length) pending.delete(key);
}
function readChannelEvent(r: Reader, status: number, firstData: number | undefined, tick: number, output: ParsedTrack, pending: Map<string, Pending[]>): void {
  const command = status >> 4; const channel = status & 0x0f;
  const data = readChannelData(r, command, firstData);
  if (data.a > 127 || data.b > 127) fail("dato de canal fuera de rango");
  if (handleNoteEvent(command, data, tick, channel, output, pending)) return;
  warn(output.warnings, "evento_canal_ignorado", "omitted", "Se ignoraron eventos MIDI de canal distintos de notas.");
}
function readChannelData(r: Reader, command: number, firstData: number | undefined): { a: number; b: number } {
  return { a: firstData ?? u8(r), b: command === 0xc || command === 0xd ? 0 : u8(r) };
}
function handleNoteEvent(command: number, data: { a: number; b: number }, tick: number, channel: number, output: ParsedTrack, pending: Map<string, Pending[]>): boolean {
  if (command === 0x9 && data.b > 0) pendingNote(pending, tick, channel, data.a);
  else if (command === 0x8 || (command === 0x9 && data.b === 0)) closeNote(output, pending, tick, channel, data.a);
  else return false;
  return true;
}
function dispatchEvent(r: Reader, status: number, firstData: number | undefined, tick: number, output: ParsedTrack, pending: Map<string, Pending[]>): boolean {
  if (status === 0xff) return readMeta(r, tick, output);
  if (status === 0xf0 || status === 0xf7) { skipSysEx(r, output); return false; }
  if (status >= 0x80 && status <= 0xef) readChannelEvent(r, status, firstData, tick, output, pending);
  else fail("evento MIDI no admitido");
  return false;
}
function skipSysEx(r: Reader, output: ParsedTrack): void {
  const size = vlq(r); need(r, size); r.pos += size;
  warn(output.warnings, "sysex_ignorado", "omitted", "Se ignoraron eventos SysEx.");
}
function readEvent(r: Reader, state: { tick: number; running: number }, output: ParsedTrack, pending: Map<string, Pending[]>): boolean {
  state.tick += vlq(r); if (state.tick > MAX_TICK) fail("la duración en ticks excede el límite");
  let status = u8(r); let firstData: number | undefined;
  if (status < 0x80) {
    if (state.running < 0x80 || state.running >= 0xf0) fail("running status sin estado previo");
    firstData = status; status = state.running;
  } else if (status < 0xf0) state.running = status;
  else if (status !== 0xff) state.running = 0;
  return dispatchEvent(r, status, firstData, state.tick, output, pending);
}
function readTrack(bytes: Uint8Array, start: number, end: number, eventCounter: { value: number }): ParsedTrack {
  const r: Reader = { bytes, pos: start, end };
  const output: ParsedTrack = { title: "", notes: [], tempos: [], meters: [], warnings: [] };
  const pending = new Map<string, Pending[]>(); const state = { tick: 0, running: 0 }; let ended = false;
  while (r.pos < r.end && !ended) {
    eventCounter.value += 1;
    if (eventCounter.value > MAX_EVENTS) fail("el archivo supera el límite de eventos");
    ended = readEvent(r, state, output, pending);
  }
  if (!ended) fail("falta el evento de fin de pista");
  if (r.pos !== r.end) fail("hay datos después del fin de pista");
  warnUnclosed(output, pending);
  return output;
}
function warnUnclosed(output: ParsedTrack, pending: Map<string, Pending[]>): void {
  for (const queue of pending.values()) for (const _note of queue) warn(output.warnings, "nota_sin_fin", "omitted", "Se ignoraron notas sin evento de final correspondiente.");
}
function pendingNote(pending: Map<string, Pending[]>, tick: number, channel: number, midi: number): void {
  const key = `${channel}:${midi}`; const queue = pending.get(key) ?? [];
  queue.push({ tick, midi, channel }); pending.set(key, queue);
}
function mergeWarning(target: MidiImportWarning[], source: MidiImportWarning): void {
  const found = target.find((item) => item.code === source.code);
  if (found) found.count += source.count;
  else target.push({ ...source });
}
function validateHeader(format: number, tracks: number, division: number): void {
  if (format > 1) fail("solo se admiten archivos SMF tipo 0 o 1");
  if (!tracks || tracks > MAX_TRACKS || (format === 0 && tracks !== 1)) fail("cantidad o formato de pistas inválido");
  if (!division || (division & 0x8000)) fail("solo se admite división temporal PPQ positiva");
}
function readHeader(r: Reader): { format: number; tracks: number; division: number } {
  if (tag(r) !== "MThd") fail("firma MThd incorrecta");
  if (u32(r) !== 6) fail("encabezado SMF inconsistente");
  const header = { format: u16(r), tracks: u16(r), division: u16(r) };
  validateHeader(header.format, header.tracks, header.division);
  return header;
}
function appendTrack(all: MidiFileData, parsed: ParsedTrack): void {
  all.title ||= parsed.title; all.notes.push(...parsed.notes); all.tempos.push(...parsed.tempos); all.meters.push(...parsed.meters);
  for (const warning of parsed.warnings) mergeWarning(all.warnings, warning);
}
function readTracks(r: Reader, tracks: number, all: MidiFileData): void {
  const eventCounter = { value: 0 };
  for (let i = 0; i < tracks; i += 1) {
    if (tag(r) !== "MTrk") fail("falta un bloque de pista MTrk");
    const length = u32(r); need(r, length);
    appendTrack(all, readTrack(r.bytes, r.pos, r.pos + length, eventCounter)); r.pos += length;
  }
  if (r.pos !== r.end) fail("hay bloques adicionales o datos sobrantes");
}
function parseFile(bytes: Uint8Array): MidiFileData {
  if (!(bytes instanceof Uint8Array)) fail("la entrada debe ser una secuencia de bytes");
  if (bytes.length > MAX_MIDI_BYTES) fail("el archivo supera el máximo de 2 MiB");
  if (bytes.length < 14) fail("el encabezado está incompleto");
  const r: Reader = { bytes, pos: 0, end: bytes.length }; const header = readHeader(r);
  const all: MidiFileData = { title: "", ppq: header.division, tracks: header.tracks, notes: [], tempos: [], meters: [], warnings: [] };
  readTracks(r, header.tracks, all);
  all.notes.sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.midi - b.midi);
  all.tempos.sort((a, b) => a.tick - b.tick); all.meters.sort((a, b) => a.tick - b.tick);
  return all;
}
export function readMidiFile(bytes: Uint8Array): MidiFileData { return parseFile(bytes); }
