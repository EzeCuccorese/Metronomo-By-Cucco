/* oxlint-disable typescript/no-explicit-any */
/**
 * Offline signal verification for Fase 8.2 (Node-only, zero audio device, zero browser).
 * Records every oscillator scheduled by `PolyphonicSynth` and every note emitted by
 * `buildPianoSegment`, then renders a deterministic Float64Array waveform to assert:
 * - non-zero RMS, finite samples, no clipping;
 * - inversion bass frequency present as lowest fundamental;
 * - exact frequency set/order when `leading: false`;
 * - fixed bass + reduced upper-voice movement (common tones kept) when `leading: true`;
 * - zero dropped chord segments across a 7/8 ([2, 2, 3]) bar.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { midiToFrequency, noteToMidi } from './piano/notes';
import { buildPianoSegment } from './piano/pianoAccompaniment';
import type { ChordVoicing } from '../theory/harmonicRhythm';

interface RecordedOsc {
    freq: number;
    start: number;
    stop: number;
    type: string;
}

let recordedOscs: RecordedOsc[] = [];

const makeParam = (initial = 1) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
});

class RecordingAudioContext {
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    createGain() {
        return { gain: makeParam(1), connect: vi.fn(), disconnect: vi.fn() };
    }
    createBiquadFilter() {
        return { type: 'lowpass', frequency: makeParam(450), gain: makeParam(0), Q: makeParam(1), connect: vi.fn(), disconnect: vi.fn() };
    }
    createOscillator() {
        const freq = makeParam(440);
        const osc: any = {
            type: 'sine',
            frequency: freq,
            detune: makeParam(0),
            connect: vi.fn(),
            disconnect: vi.fn(),
            addEventListener: vi.fn(),
            startTime: 0,
            start(t: number) { this.startTime = t; },
            stop(t: number) {
                recordedOscs.push({
                    freq: freq.value,
                    start: this.startTime,
                    stop: t,
                    type: this.type,
                });
            },
        };
        return osc;
    }
}

vi.mock('./AudioContextManager', () => ({
    default: {
        getInstance: () => ({
            getContext: () => new RecordingAudioContext() as any,
            resume: async () => {},
        }),
    },
}));

import { PolyphonicSynth } from './PolyphonicSynth';

function renderOfflineSignal(events: { freq: number; start: number; end: number; amp: number }[], totalDuration: number, sampleRate = 8000): Float64Array {
    const length = Math.max(1, Math.ceil(totalDuration * sampleRate));
    const buffer = new Float64Array(length);
    for (const ev of events) {
        const s = Math.max(0, Math.floor(ev.start * sampleRate));
        const e = Math.min(length, Math.ceil(ev.end * sampleRate));
        for (let i = s; i < e; i++) {
            const t = i / sampleRate;
            buffer[i] += ev.amp * Math.sin(2 * Math.PI * ev.freq * t);
        }
    }
    return buffer;
}

function rms(buf: Float64Array, startSec = 0, endSec = buf.length / 8000, sampleRate = 8000): number {
    const s = Math.max(0, Math.floor(startSec * sampleRate));
    const e = Math.min(buf.length, Math.ceil(endSec * sampleRate));
    if (e <= s) return 0;
    let sum = 0;
    for (let i = s; i < e; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / (e - s));
}

/** Extract fundamental frequencies of sine voices (ignore LFO at 5 Hz and 2x/3x harmonics). */
function fundamentalFrequencies(oscs: RecordedOsc[]): number[] {
    const sines = oscs.filter(o => o.type === 'sine' && o.freq > 20).map(o => o.freq);
    // PolyphonicSynth emits [1x, 2x, 3x] per voice in exact order.
    const fundamentals: number[] = [];
    for (let i = 0; i < sines.length; i += 3) fundamentals.push(sines[i]);
    return fundamentals;
}

const voicing = (overrides: Partial<ChordVoicing> = {}): ChordVoicing => ({
    root: 'C',
    inversion: 1,
    degreeIndex: 0,
    sevenths: false,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: false,
    ...overrides,
});

describe('offline signal verification (Fase 8.2, no audio device)', () => {
    beforeEach(() => {
        recordedOscs = [];
    });

    it('renders pad with leading=false preserving exact chord fundamentals and order', () => {
        const synth = new PolyphonicSynth();
        const chord = ['E4', 'G4', 'C5']; // C/E
        synth.playChord(chord, 1.0, 0, 'pad', ['F4', 'A4', 'C5'], 2, undefined, voicing({ leading: false }));

        const fundamentals = fundamentalFrequencies(recordedOscs);
        expect(fundamentals).toHaveLength(3);
        chord.forEach((n, idx) => {
            expect(fundamentals[idx]).toBeCloseTo(midiToFrequency(noteToMidi(n)!), 2);
        });

        const buf = renderOfflineSignal(
            fundamentals.map(freq => ({ freq, start: 0, end: 1.0, amp: 0.25 })),
            1.0,
        );
        expect(rms(buf)).toBeGreaterThan(0.1);
        for (const sample of buf) {
            expect(Number.isFinite(sample)).toBe(true);
            expect(Math.abs(sample)).toBeLessThanOrEqual(1.0);
        }
    });

    it('renders pad with leading=true keeping inversion bass and minimizing upper movement', () => {
        const synth = new PolyphonicSynth();
        const prev = ['F4', 'A4', 'C5']; // F4(65), A4(69), C5(72)
        const nextRaw = ['E3', 'G5', 'C6']; // C/E wide upper voicing
        const voiced = synth.playChord(nextRaw, 1.0, 0, 'pad', prev, 2, undefined, voicing({ leading: true }));

        expect(voiced[0]).toBe('E3');
        const fundamentals = fundamentalFrequencies(recordedOscs);
        expect(fundamentals[0]).toBeCloseTo(midiToFrequency(noteToMidi('E3')!), 2);
        expect(fundamentals[1]).toBeCloseTo(midiToFrequency(noteToMidi('G4')!), 2);
        expect(fundamentals[2]).toBeCloseTo(midiToFrequency(noteToMidi('C5')!), 2);

        const buf = renderOfflineSignal(
            fundamentals.map(freq => ({ freq, start: 0, end: 1.0, amp: 0.25 })),
            1.0,
        );
        expect(rms(buf)).toBeGreaterThan(0.1);
    });

    it('renders all 3 chord segments in a 7/8 [2, 2, 3] band bar with zero dropped signal bursts', () => {
        const barDuration = 3.5; // 0.5 s per eighth note
        const segments = [
            { chord: ['E4', 'G4', 'C5'], offset: 0, beats: 2, voicing: voicing({ root: 'C', inversion: 1, leading: true }) },
            { chord: ['B3', 'D4', 'G4'], offset: 2, beats: 2, voicing: voicing({ root: 'G', degreeIndex: 4, inversion: 1, leading: true }) },
            { chord: ['A3', 'C4', 'F4'], offset: 4, beats: 3, voicing: voicing({ root: 'F', degreeIndex: 3, inversion: 1, leading: false }) },
        ];

        const events: { freq: number; start: number; end: number; amp: number }[] = [];
        let previous: number[] = [];
        for (const seg of segments) {
            const segDuration = (seg.beats / 7) * barDuration;
            const res = buildPianoSegment('band_zamba', {
                chord: seg.chord,
                previous,
                duration: segDuration,
                beats: seg.beats,
                barBeats: 7,
                barBeatOffset: seg.offset,
                timeSignature: [7, 8],
                pulsesPerBeat: 2,
                voicing: seg.voicing,
            });
            previous = res.voicing;
            const segStart = (seg.offset / 7) * barDuration;
            for (const n of res.bassLine ?? []) {
                events.push({ freq: midiToFrequency(n.midi), start: segStart + n.offset, end: segStart + n.offset + n.duration, amp: 0.12 });
            }
            for (const n of res.notes) {
                events.push({ freq: midiToFrequency(n.midi), start: segStart + n.offset, end: segStart + n.offset + n.duration, amp: 0.08 });
            }
        }

        const buf = renderOfflineSignal(events, barDuration);
        // Every single 8th-note slice (0..6) must carry audible energy.
        for (let eighth = 0; eighth < 7; eighth++) {
            const energy = rms(buf, eighth * 0.5, eighth * 0.5 + 0.4);
            expect(energy).toBeGreaterThan(0.05);
        }
        for (const sample of buf) {
            expect(Number.isFinite(sample)).toBe(true);
            expect(Math.abs(sample)).toBeLessThanOrEqual(1.0);
        }
    });
});
