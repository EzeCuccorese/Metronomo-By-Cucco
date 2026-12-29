import { describe, expect, it } from "vitest";
import { MAX_MIDI_BYTES, readMidiFile } from "./midiFile";

const vlq = (value: number): number[] => {
  const parts = [value & 0x7f]; let rest = value >> 7;
  while (rest) { parts.unshift((rest & 0x7f) | 0x80); rest >>= 7; }
  return parts;
};
const ascii = (value: string): number[] => Array.from({ length: value.length }, (_, index) => value.charCodeAt(index));
const chunk = (name: string, data: number[]): number[] => [...ascii(name), (data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255, ...data];
const track = (events: number[]): number[] => chunk("MTrk", events);
const smf = (format: number, tracks: number[][], division = 480): Uint8Array => Uint8Array.from([
  ...ascii("MThd"), 0, 0, 0, 6, (format >> 8) & 255, format & 255, 0, tracks.length,
  (division >> 8) & 255, division & 255, ...tracks.flat(),
]);
const end = [0, 0xff, 0x2f, 0];

describe("readMidiFile", () => {
  it("lee SMF 0, metadatos y notas con running status y note-off por velocity cero", () => {
    const bytes = smf(0, [track([
      0, 0xff, 3, 4, ...ascii("Demo"),
      0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20,
      0, 0xff, 0x58, 4, 4, 2, 24, 8,
      ...vlq(0), 0x90, 60, 100,
      ...vlq(120), 64, 90,
      ...vlq(120), 60, 0,
      ...vlq(120), 0x80, 64, 0,
      ...end,
    ])]);
    expect(readMidiFile(bytes)).toMatchObject({ title: "Demo", ppq: 480, tracks: 1,
      notes: [{ tick: 0, endTick: 240, midi: 60, channel: 0 }, { tick: 120, endTick: 360, midi: 64, channel: 0 }],
      tempos: [{ tick: 0, bpm: 120 }], meters: [{ tick: 0, numerator: 4, denominator: 4 }], warnings: [] });
  });
  it("combina tracks 1 en orden global de ticks y agrega avisos de eventos ignorados", () => {
    const data = readMidiFile(smf(1, [
      track([0, 0xff, 3, 3, ...ascii("One"), 0x00, 0x90, 67, 70, ...vlq(90), 0x80, 67, 0, ...end]),
      track([0, 0xb0, 64, 127, ...end]),
    ]));
    expect(data.title).toBe("One");
    expect(data.notes[0]).toMatchObject({ tick: 0, endTick: 90, midi: 67, channel: 0 });
    expect(data.warnings).toContainEqual(expect.objectContaining({ code: "evento_canal_ignorado", count: 1 }));
  });
  it("rechaza firma, división SMPTE, VLQ largo, running status huérfano y pista sin fin", () => {
    expect(() => readMidiFile(new Uint8Array())).toThrow(/encabezado está incompleto/);
    expect(() => readMidiFile(smf(0, [track(end)]).map((b, i) => i === 0 ? 88 : b))).toThrow(/firma MThd/);
    expect(() => readMidiFile(smf(0, [track(end)], 0x8001))).toThrow(/PPQ/);
    expect(() => readMidiFile(smf(0, [track([0x81, 0x80, 0x80, 0x80, 0, ...end])]))).toThrow(/VLQ/);
    expect(() => readMidiFile(smf(0, [track([0, 60, 90, ...end])]))).toThrow(/running status/);
    expect(() => readMidiFile(smf(0, [track([0, 0x90, 60, 90])]))).toThrow(/fin de pista/);
  });
  it("rechaza deltas excesivos y excedentes de eventos", () => {
    expect(() => readMidiFile(smf(0, [track([...vlq(100_000_001), 0xff, 0x2f, 0])]))).toThrow(/duración en ticks/);
    const events = Array.from({ length: 100_001 }, () => [0, 0xb0, 1, 2]).flat();
    expect(() => readMidiFile(smf(0, [track([...events, ...end])]))).toThrow(/límite de eventos/);
  });
  it("rechaza tamaños superiores al límite y notas abiertas sin perder seguridad", () => {
    expect(() => readMidiFile(new Uint8Array(MAX_MIDI_BYTES + 1))).toThrow(/2 MiB/);
    const data = readMidiFile(smf(0, [track([0, 0x90, 60, 90, ...end])]));
    expect(data.notes).toEqual([]);
    expect(data.warnings).toContainEqual(expect.objectContaining({ code: "nota_sin_fin", count: 1 }));
  });
});
