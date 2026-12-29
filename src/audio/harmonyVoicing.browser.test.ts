/**
 * Real Web Audio (`OfflineAudioContext`) verification for Fase 8.2:
 * inversion bass anchoring, optional voice leading, piano accompaniment and
 * band bass rendered directly by the engine with Goertzel spectral checks.
 *
 * No mocks and no manual oscillator synthesis are used here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BassVoice } from './BassVoice';
import { PolyphonicSynth } from './PolyphonicSynth';
import { midiToFrequency, midiToNoteName, noteToMidi } from './piano/notes';
import { buildPianoSegment } from './piano/pianoAccompaniment';
import type { ChordVoicing } from '../theory/harmonicRhythm';
import { createOfflineContext, render, restoreAudioContext, SAMPLE_RATE } from '../test/browser/audioHarness';

const dm7OverF: ChordVoicing = {
    root: 'D',
    inversion: 1,
    degreeIndex: 1,
    sevenths: true,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: true,
};

const em7OverG: ChordVoicing = {
    root: 'E',
    inversion: 1,
    degreeIndex: 2,
    sevenths: true,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: true,
};

const cRoot: ChordVoicing = {
    root: 'C',
    inversion: 0,
    degreeIndex: 0,
    sevenths: false,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: false,
};

const bm7b5OverD: ChordVoicing = {
    root: 'B',
    inversion: 1,
    degreeIndex: 6,
    sevenths: true,
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    leading: false,
};

function hasOnlyFiniteSamples(samples: Float32Array): boolean {
    for (let i = 0; i < samples.length; i++) {
        if (!Number.isFinite(samples[i])) return false;
    }
    return true;
}

function rms(samples: Float32Array, sampleRate: number, startSec: number, endSec: number): number {
    const start = Math.max(0, Math.floor(startSec * sampleRate));
    const end = Math.min(samples.length, Math.ceil(endSec * sampleRate));
    if (end <= start) return 0;
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / (end - start));
}

/** Single-bin Goertzel magnitude normalized by window length (spectral measurement only). */
function goertzelMagnitude(
    samples: Float32Array,
    sampleRate: number,
    targetFreq: number,
    startSec: number,
    endSec: number,
): number {
    const start = Math.max(0, Math.floor(startSec * sampleRate));
    const end = Math.min(samples.length, Math.ceil(endSec * sampleRate));
    const count = end - start;
    if (count <= 0) return 0;

    const omega = (2 * Math.PI * targetFreq) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let q1 = 0;
    let q2 = 0;
    for (let i = start; i < end; i++) {
        const q0 = coeff * q1 - q2 + samples[i];
        q2 = q1;
        q1 = q0;
    }
    const power = q1 * q1 + q2 * q2 - coeff * q1 * q2;
    return Math.sqrt(Math.max(0, power)) / count;
}

const freqOf = (note: string): number => midiToFrequency(noteToMidi(note)!);

describe('harmony voicing (real Web Audio, OfflineAudioContext)', () => {
    afterEach(restoreAudioContext);

    it('renders pad Dm7/F with F4 as lowest fundamental and clean spectrum', async () => {
        const ctx = createOfflineContext(2.4, SAMPLE_RATE);
        const synth = new PolyphonicSynth();
        synth.playChord(['F4', 'A4', 'C5', 'D5'], 1.8, 0.2, 'pad', [], 4, undefined, dm7OverF);
        const audio = await render(ctx);
        synth.dispose();

        expect(hasOnlyFiniteSamples(audio.left)).toBe(true);
        expect(audio.peak(0, 0.18)).toBeLessThan(1e-4);
        expect(rms(audio.left, audio.sampleRate, 0.5, 1.6)).toBeGreaterThan(0.05);
        expect(audio.maxPeak).toBeLessThan(0.95);

        const winStart = 1.05;
        const winEnd = 1.75;
        for (const note of ['F4', 'A4', 'C5', 'D5']) {
            expect(goertzelMagnitude(audio.left, audio.sampleRate, freqOf(note), winStart, winEnd)).toBeGreaterThan(0.008);
        }
        for (const absent of ['D4', 'E4', 'G4']) {
            expect(goertzelMagnitude(audio.left, audio.sampleRate, freqOf(absent), winStart, winEnd)).toBeLessThan(0.002);
        }
    });

    it('renders pad Dm7/F -> C with optional voice leading (leading=false vs leading=true)', async () => {
        const renderStep = async (leading: boolean) => {
            const ctx = createOfflineContext(2.0, SAMPLE_RATE);
            const synth = new PolyphonicSynth();
            const returned = synth.playChord(
                ['C4', 'E4', 'G4'],
                1.4,
                0.2,
                'pad',
                ['F4', 'A4', 'C5', 'D5'],
                4,
                undefined,
                { ...cRoot, leading },
            );
            const audio = await render(ctx);
            synth.dispose();
            return { returned, audio };
        };

        const exact = await renderStep(false);
        expect(exact.returned).toEqual(['C4', 'E4', 'G4']);
        expect(goertzelMagnitude(exact.audio.left, exact.audio.sampleRate, freqOf('C4'), 0.6, 1.3)).toBeGreaterThan(0.008);
        expect(goertzelMagnitude(exact.audio.left, exact.audio.sampleRate, freqOf('E4'), 0.6, 1.3)).toBeGreaterThan(0.008);
        expect(goertzelMagnitude(exact.audio.left, exact.audio.sampleRate, freqOf('G4'), 0.6, 1.3)).toBeGreaterThan(0.008);

        const led = await renderStep(true);
        expect(led.returned).toEqual(['C4', 'G4', 'E5']);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('C4'), 0.6, 1.3)).toBeGreaterThan(0.008);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('G4'), 0.6, 1.3)).toBeGreaterThan(0.008);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('E5'), 0.6, 1.3)).toBeGreaterThan(0.008);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('E4'), 0.6, 1.3)).toBeLessThan(0.002);
    });

    it('renders piano Dm7/F with inversion bass F2 and optional upper-voice leading', async () => {
        const renderPiano = async (leading: boolean) => {
            const segment = buildPianoSegment('piano', {
                chord: ['F4', 'A4', 'C5', 'D5'],
                previous: [60, 64, 67],
                duration: 1.0,
                beats: 2,
                pulsesPerBeat: 2,
                voicing: { ...dm7OverF, leading },
            });
            const ctx = createOfflineContext(1.4, SAMPLE_RATE);
            const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
            const keys = new PolyphonicSynth();

            for (const note of segment.notes) {
                const start = 0.1 + note.offset;
                if (note.midi < 48) {
                    bass.playNote(note.midi, note.duration, start, note.velocity);
                } else {
                    keys.playNote(midiToNoteName(note.midi), note.duration, start, note.velocity);
                }
            }
            const audio = await render(ctx);
            bass.dispose();
            keys.dispose();
            return { segment, audio };
        };

        const exact = await renderPiano(false);
        expect(exact.segment.notes[0].midi).toBe(41); // F2
        expect(exact.segment.voicing).toEqual([65, 69, 72, 74]); // F4 A4 C5 D5
        expect(hasOnlyFiniteSamples(exact.audio.left)).toBe(true);
        expect(rms(exact.audio.left, exact.audio.sampleRate, 0.12, 0.5)).toBeGreaterThan(0.04);
        expect(goertzelMagnitude(exact.audio.left, exact.audio.sampleRate, midiToFrequency(41), 0.14, 0.45)).toBeGreaterThan(0.01);
        expect(goertzelMagnitude(exact.audio.left, exact.audio.sampleRate, freqOf('D5'), 0.14, 0.45)).toBeGreaterThan(0.005);

        const led = await renderPiano(true);
        expect(led.segment.notes[0].midi).toBe(41); // F2 kept
        expect(led.segment.voicing).toEqual([60, 62, 65, 69]); // C4 D4 F4 A4
        expect(hasOnlyFiniteSamples(led.audio.left)).toBe(true);
        expect(rms(led.audio.left, led.audio.sampleRate, 0.12, 0.5)).toBeGreaterThan(0.04);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, midiToFrequency(41), 0.14, 0.45)).toBeGreaterThan(0.01);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('C4'), 0.14, 0.45)).toBeGreaterThan(0.005);
        expect(goertzelMagnitude(led.audio.left, led.audio.sampleRate, freqOf('D4'), 0.14, 0.45)).toBeGreaterThan(0.005);
    });

    it('renders band_bossa bass for Dm7/F with real inversion bass F2 and fifth A2', async () => {
        const segment = buildPianoSegment('band_bossa', {
            chord: ['F4', 'A4', 'C5', 'D5'],
            previous: [],
            duration: 2.0,
            beats: 4,
            barBeats: 4,
            barBeatOffset: 0,
            timeSignature: [4, 4],
            pulsesPerBeat: 2,
            voicing: dm7OverF,
        });
        expect(segment.bassLine?.map(n => n.midi)).toEqual([41, 41, 45, 45]); // F2, F2, A2, A2

        const ctx = createOfflineContext(2.2, SAMPLE_RATE);
        const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
        for (const note of segment.bassLine ?? []) {
            bass.playNote(note.midi, note.duration, note.offset, note.velocity);
        }
        const audio = await render(ctx);
        bass.dispose();

        expect(hasOnlyFiniteSamples(audio.left)).toBe(true);
        expect(audio.maxPeak).toBeLessThan(0.95);

        const f2 = midiToFrequency(41);
        const a2 = midiToFrequency(45);
        const c3 = midiToFrequency(48);
        const d2 = midiToFrequency(38);

        expect(goertzelMagnitude(audio.left, audio.sampleRate, f2, 0.04, 0.34)).toBeGreaterThan(0.02);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, f2, 0.04, 0.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, c3, 0.04, 0.34) * 4,
        );
        expect(goertzelMagnitude(audio.left, audio.sampleRate, f2, 0.78, 0.91)).toBeGreaterThan(0.015);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, a2, 1.04, 1.34)).toBeGreaterThan(0.02);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, a2, 1.04, 1.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, d2, 1.04, 1.34) * 4,
        );
        expect(goertzelMagnitude(audio.left, audio.sampleRate, a2, 1.78, 1.91)).toBeGreaterThan(0.015);
    });

    it('renders band_bossa bass for Em7/G with G2 and B2 (never D2)', async () => {
        const segment = buildPianoSegment('band_bossa', {
            chord: ['G4', 'B4', 'D5', 'E5'],
            previous: [],
            duration: 2.0,
            beats: 4,
            barBeats: 4,
            barBeatOffset: 0,
            timeSignature: [4, 4],
            pulsesPerBeat: 2,
            voicing: em7OverG,
        });
        expect(segment.bassLine?.map(n => n.midi)).toEqual([43, 43, 47, 47]); // G2, G2, B2, B2

        const ctx = createOfflineContext(2.2, SAMPLE_RATE);
        const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
        for (const note of segment.bassLine ?? []) {
            bass.playNote(note.midi, note.duration, note.offset, note.velocity);
        }
        const audio = await render(ctx);
        bass.dispose();

        expect(hasOnlyFiniteSamples(audio.left)).toBe(true);
        expect(audio.maxPeak).toBeLessThan(0.95);

        const g2 = midiToFrequency(43);
        const b2 = midiToFrequency(47);
        const d2 = midiToFrequency(38);
        const e2 = midiToFrequency(40);

        // Attacks 1 & 2 -> G2
        expect(goertzelMagnitude(audio.left, audio.sampleRate, g2, 0.04, 0.34)).toBeGreaterThan(0.02);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, g2, 0.04, 0.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, d2, 0.04, 0.34) * 4,
        );
        expect(goertzelMagnitude(audio.left, audio.sampleRate, g2, 0.78, 0.91)).toBeGreaterThan(0.015);

        // Attacks 3 & 4 -> B2 (real fifth of E, not D2)
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b2, 1.04, 1.34)).toBeGreaterThan(0.02);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b2, 1.04, 1.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, d2, 1.04, 1.34) * 4,
        );
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b2, 1.04, 1.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, e2, 1.04, 1.34) * 4,
        );
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b2, 1.78, 1.91)).toBeGreaterThan(0.015);
    });

    it('renders band_zamba bass for Bm7b5/D falling back to root B1 instead of A2', async () => {
        const segment = buildPianoSegment('band_zamba', {
            chord: ['D4', 'F4', 'A4', 'B4'],
            previous: [],
            duration: 1.5,
            beats: 3,
            barBeats: 3,
            barBeatOffset: 0,
            timeSignature: [3, 4],
            pulsesPerBeat: 2,
            voicing: bm7b5OverD,
        });
        expect(segment.bassLine?.map(n => n.midi)).toEqual([38, 38, 35]); // D2, D2, B1

        const ctx = createOfflineContext(1.7, SAMPLE_RATE);
        const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
        for (const note of segment.bassLine ?? []) {
            bass.playNote(note.midi, note.duration, note.offset, note.velocity);
        }
        const audio = await render(ctx);
        bass.dispose();

        expect(hasOnlyFiniteSamples(audio.left)).toBe(true);
        const d2 = midiToFrequency(38);
        const b1 = midiToFrequency(35);
        const a2 = midiToFrequency(45);

        expect(goertzelMagnitude(audio.left, audio.sampleRate, d2, 0.04, 0.34)).toBeGreaterThan(0.02);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b1, 1.04, 1.34)).toBeGreaterThan(0.015);
        expect(goertzelMagnitude(audio.left, audio.sampleRate, b1, 1.04, 1.34)).toBeGreaterThan(
            goertzelMagnitude(audio.left, audio.sampleRate, a2, 1.04, 1.34) * 4,
        );
    });
});
