/* oxlint-disable typescript/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Define complete AudioContext mocks
const mockAudioParam = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
});

const mockAudioContext = {
    createGain: vi.fn(() => ({
        gain: mockAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: mockAudioParam(),
        gain: mockAudioParam(),
        Q: mockAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: mockAudioParam(),
        detune: mockAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        addEventListener: vi.fn(),
        stop: vi.fn(),
    })),
    destination: {},
    currentTime: 0,
    sampleRate: 44100,
};

class MockAudioContext {
    createGain() { return mockAudioContext.createGain(); }
    createBiquadFilter() { return mockAudioContext.createBiquadFilter(); }
    createOscillator() { return mockAudioContext.createOscillator(); }
    destination = mockAudioContext.destination;
    currentTime = mockAudioContext.currentTime;
    sampleRate = mockAudioContext.sampleRate;
}

(globalThis as any).window = (globalThis as any).window || {};
(globalThis as any).window.AudioContext = MockAudioContext;

vi.mock('./AudioContextManager', () => {
    return {
        default: {
            getInstance: vi.fn(() => ({
                getContext: vi.fn(() => new MockAudioContext() as any),
                resume: vi.fn(async () => {}),
            })),
        },
    };
});

import { PolyphonicSynth } from './PolyphonicSynth';

describe('PolyphonicSynth', () => {
    let synth: PolyphonicSynth;

    beforeEach(() => {
        vi.clearAllMocks();
        synth = new PolyphonicSynth();
    });

    it('should initialize correctly with master volume', () => {
        expect(synth).toBeDefined();
        expect(mockAudioContext.createGain).toHaveBeenCalled();
    });

    it('should allow setting the volume', () => {
        synth.setVolume(0.8);
        expect(synth).toBeDefined();
    });

    it('should connect to another AudioNode', () => {
        const dummyNode = { connect: vi.fn() } as any;
        synth.connect(dummyNode);
        expect(synth).toBeDefined();
    });

    it('should play chords in pad style', () => {
        const notes = ['C4', 'E4', 'G4'];
        const res = synth.playChord(notes, 2.0, 0, 'pad');
        expect(res).toEqual(notes);
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    it('should play chords in quarters style', () => {
        const notes = ['C4', 'E4', 'G4'];
        const res = synth.playChord(notes, 1.0, 0, 'quarters');
        expect(res).toEqual(notes);
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    it('should play chords in offbeats style', () => {
        const notes = ['A4', 'C#5', 'E5'];
        const res = synth.playChord(notes, 2.0, 0, 'offbeats');
        expect(res).toEqual(notes);
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    it('should play chords in arpeggio_8 style', () => {
        const notes = ['C4', 'E4', 'G4', 'B4'];
        const res = synth.playChord(notes, 2.0, 0, 'arpeggio_8');
        expect(res).toEqual(notes);
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    it('should handle unhandled/default accompaniment style', () => {
        const notes = ['C4'];
        const res = synth.playChord(notes, 1.0, 0, 'zamba_base' as any);
        expect(res).toEqual(notes);
    });

    it('should handle previous notes for voice leading', () => {
        const prevNotes = ['C4', 'E4', 'G4'];
        const currentNotes = ['F4', 'A4', 'C5'];
        const res = synth.playChord(currentNotes, 1.0, 0, 'pad', prevNotes);
        expect(res).toEqual(currentNotes);
    });

    it('should calculate frequencies correctly for flats, sharps, octaves, and invalid notes', () => {
        // Test diverse note formats
        const notes = ['Db3', 'F#4', 'A4', 'X9', 'Z1'];
        synth.playChord(notes, 0.5, 0, 'pad');
        expect(mockAudioContext.createOscillator).toHaveBeenCalled();
    });

    const startTimesOf = () => {
        const times = new Set<number>();
        mockAudioContext.createOscillator.mock.results.forEach(r => {
            (r.value as any).start.mock.calls.forEach((c: number[]) => times.add(Math.round(c[0] * 1000) / 1000));
        });
        return [...times].sort((a, b) => a - b);
    };

    it('places "quarters" hits on the beats of the half bar at any tempo', () => {
        synth.playChord(['C4', 'E4', 'G4'], 1.5, 10, 'quarters');
        expect(startTimesOf()).toEqual([10, 10.75]);
    });

    it('places "offbeats" between the beats of the half bar', () => {
        synth.playChord(['C4', 'E4', 'G4'], 2, 0, 'offbeats');
        expect(startTimesOf()).toEqual([0.5, 1.5]);
    });

    it('plays the "zamba_base" style on a 3-beat bar: low bass on 1, chord on 2 and 3', () => {
        synth.playChord(['C4', 'E4', 'G4'], 1.5, 0, 'zamba_base', [], 3);
        expect(startTimesOf()).toEqual([0, 0.5, 1]);
        const firstFundamental = mockAudioContext.createOscillator.mock.results[0].value as any;
        expect(firstFundamental.frequency.value).toBeCloseTo(130.81, 1); // C3: one octave below the root
    });

    it('silence() fades out and stops every voice', () => {
        synth.playChord(['C4', 'E4', 'G4'], 2, 0, 'pad');
        synth.silence();
        mockAudioContext.createOscillator.mock.results.forEach(r => {
            expect((r.value as any).stop).toHaveBeenCalled();
        });
    });

    it('dispose() disconnects the output', () => {
        const before = mockAudioContext.createGain.mock.results.length;
        synth.dispose();
        expect(before).toBeGreaterThan(0);
        mockAudioContext.createGain.mock.results.slice(0, 2).forEach(r => {
            expect((r.value as any).disconnect).toHaveBeenCalled();
        });
    });

    it('lands "quarters" on every beat of a 3/4 bar', () => {
        synth.playChord(['C4', 'E4', 'G4'], 1.5, 0, 'quarters', [], 3);
        expect(startTimesOf()).toEqual([0, 0.5, 1]);
    });

    it('plays single notes for the piano fallback (pluck when short, sustained when long)', () => {
        synth.playNote('C4', 0.2, 1);
        synth.playNote('E4', 1.5, 2);
        expect(startTimesOf()).toEqual([1, 2]);
    });

    it('schedules a short fade-out at the requested end of short fallback piano notes', () => {
        const beforeGains = mockAudioContext.createGain.mock.results.length;
        synth.playNote('C4', 0.08, 1.0, 0.8);
        const createdGains = mockAudioContext.createGain.mock.results.slice(beforeGains).map(r => r.value as any);
        const gate = createdGains.find(g =>
            g.gain.linearRampToValueAtTime.mock.calls.some((c: number[]) => c[0] === 0 && Math.abs(c[1] - 1.102) < 1e-6),
        );
        expect(gate).toBeDefined();
        expect(gate.gain.setValueAtTime).toHaveBeenCalledWith(1, 1.08);
    });

    it('plays a piano style as a sustained chord if it ever reaches the synth', () => {
        expect(synth.playChord(['C4', 'E4', 'G4'], 2, 0, 'piano')).toEqual(['C4', 'E4', 'G4']);
        expect(startTimesOf()).toEqual([0]);
    });

    describe('effectiveDuration (cuts and endings without rhythmic compression)', () => {
        const stopTimesOf = () =>
            mockAudioContext.createOscillator.mock.results
                .flatMap(r => (r.value as any).stop.mock.calls.map((c: number[]) => c[0]));

        it.each([
            { name: 'quarters break', style: 'quarters' as const, notes: ['C4', 'E4', 'G4'], dur: 2.0, start: 6.05, beats: 4, eff: 1.5, expected: [6.05, 6.55, 7.05] },
            { name: 'quarters ending', style: 'quarters' as const, notes: ['C4', 'E4', 'G4'], dur: 2.0, start: 6.05, beats: 4, eff: 0.5, expected: [6.05] },
            { name: 'offbeats break', style: 'offbeats' as const, notes: ['C4', 'E4', 'G4'], dur: 2.0, start: 6.05, beats: 4, eff: 1.5, expected: [6.3, 6.8, 7.3] },
            { name: 'offbeats ending', style: 'offbeats' as const, notes: ['C4', 'E4', 'G4'], dur: 2.0, start: 6.05, beats: 4, eff: 0.5, expected: [6.3] },
            { name: 'arpeggio_8 break', style: 'arpeggio_8' as const, notes: ['C4', 'E4', 'G4', 'B4'], dur: 2.0, start: 0, beats: 4, eff: 1.5, expected: [0, 0.25, 0.5, 0.75, 1, 1.25] },
            { name: 'arpeggio_8 ending', style: 'arpeggio_8' as const, notes: ['C4', 'E4', 'G4', 'B4'], dur: 2.0, start: 0, beats: 4, eff: 0.5, expected: [0, 0.25] },
            { name: 'zamba_base break', style: 'zamba_base' as const, notes: ['C4', 'E4', 'G4'], dur: 1.5, start: 0, beats: 3, eff: 1.0, expected: [0, 0.5] },
            { name: 'zamba_base ending', style: 'zamba_base' as const, notes: ['C4', 'E4', 'G4'], dur: 1.5, start: 0, beats: 3, eff: 0.5, expected: [0] },
        ])('keeps $name attacks locked to the original grid', ({ style, notes, dur, start, beats, eff, expected }) => {
            synth.playChord(notes, dur, start, style, [], beats, eff);
            expect(startTimesOf()).toEqual(expected);
        });

        it('smoothly fades out and stops voices crossing effectiveDuration (pad and rhythmic)', () => {
            const beforeGains = mockAudioContext.createGain.mock.results.length;
            synth.playChord(['C4', 'E4', 'G4'], 2.0, 1.0, 'quarters', [], 4, 1.1);
            const createdGains = mockAudioContext.createGain.mock.results.slice(beforeGains).map(r => r.value as any);
            const gate = createdGains.find(g =>
                g.gain.linearRampToValueAtTime.mock.calls.some((c: number[]) => c[0] === 0 && Math.abs(c[1] - 2.1) < 1e-6),
            );
            expect(gate).toBeDefined();
            expect(Math.max(...stopTimesOf())).toBeCloseTo(2.105, 6);

            vi.clearAllMocks();
            synth = new PolyphonicSynth();
            const padBefore = mockAudioContext.createGain.mock.results.length;
            synth.playChord(['C4', 'E4', 'G4'], 2.0, 1.0, 'pad', [], 4, 0.5);
            const padGains = mockAudioContext.createGain.mock.results.slice(padBefore).map(r => r.value as any);
            const padGate = padGains.find(g =>
                g.gain.linearRampToValueAtTime.mock.calls.some((c: number[]) => c[0] === 0 && Math.abs(c[1] - 1.5) < 1e-6),
            );
            expect(padGate).toBeDefined();
            expect(Math.max(...stopTimesOf())).toBeCloseTo(1.505, 6);
        });

        it('leaves default unclipped behavior unchanged and plays nothing when effectiveDuration is 0', () => {
            const res = synth.playChord(['C4', 'E4', 'G4'], 2.0, 0, 'quarters', [], 4, 0);
            expect(res).toEqual(['C4', 'E4', 'G4']);
            expect(mockAudioContext.createOscillator).not.toHaveBeenCalled();

            synth.playChord(['C4', 'E4', 'G4'], 2.0, 0, 'quarters', [], 4);
            const withoutArg = startTimesOf();

            vi.clearAllMocks();
            synth = new PolyphonicSynth();
            synth.playChord(['C4', 'E4', 'G4'], 2.0, 0, 'quarters', [], 4, 2.0);
            expect(startTimesOf()).toEqual(withoutArg);
            expect(withoutArg).toEqual([0, 0.5, 1, 1.5]);
        });
    });

    describe('voicing and inversion bass', () => {
        const sineFundamentals = () => {
            const sines = mockAudioContext.createOscillator.mock.results
                .map(r => r.value as any)
                .filter(o => o.type === 'sine' && o.frequency.value > 20)
                .map(o => o.frequency.value as number);
            const fundamentals: number[] = [];
            for (let i = 0; i < sines.length; i += 3) fundamentals.push(sines[i]);
            return fundamentals;
        };

        const makeVoicing = (leading: boolean, inversion = 1) => ({
            root: 'C',
            inversion,
            degreeIndex: 0,
            sevenths: false,
            rootKey: 'C',
            mode: 'major' as const,
            octave: 4,
            leading,
        });

        it('respects exact notes and order when leading is false', () => {
            const res = synth.playChord(['E4', 'G4', 'C5'], 2.0, 0, 'pad', ['F4', 'A4', 'C5'], 2, undefined, makeVoicing(false));
            expect(res).toEqual(['E4', 'G4', 'C5']);
            const freqs = sineFundamentals();
            expect(freqs[0]).toBeCloseTo(329.63, 1); // E4
            expect(freqs[1]).toBeCloseTo(392.0, 1); // G4
            expect(freqs[2]).toBeCloseTo(523.25, 1); // C5
        });

        it('keeps the selected inversion bass and voice-leads upper voices when leading is true', () => {
            const res = synth.playChord(['E3', 'G5', 'C6'], 2.0, 0, 'pad', ['F4', 'A4', 'C5'], 2, undefined, makeVoicing(true));
            expect(res).toEqual(['E3', 'G4', 'C5']);
            const freqs = sineFundamentals();
            expect(freqs[0]).toBeCloseTo(164.81, 1); // E3 (fixed bass)
            expect(freqs[1]).toBeCloseTo(392.0, 1); // G4
            expect(freqs[2]).toBeCloseTo(523.25, 1); // C5 (common tone)
        });

        it('uses the selected inversion bass on beat 1 in zamba_base', () => {
            synth.playChord(['E4', 'G4', 'C5'], 1.5, 0, 'zamba_base', [], 3, undefined, makeVoicing(false));
            const freqs = sineFundamentals();
            expect(freqs[0]).toBeCloseTo(164.81, 1); // E3 (E4 dropped one octave)
        });
    });

    describe('polyphony gain scaling', () => {
        const envPeaksFor = (notes: string[], style: 'pad' | 'quarters' | 'offbeats' | 'zamba_base' | 'arpeggio_8' = 'pad') => {
            vi.clearAllMocks();
            synth = new PolyphonicSynth();
            synth.setVolume(1.0);
            synth.playChord(notes, 2.0, 0, style, [], style === 'zamba_base' ? 3 : 2);
            return mockAudioContext.createGain.mock.results
                .map(r => r.value as any)
                .flatMap(g => g.gain.linearRampToValueAtTime.mock.calls as [number, number][])
                .filter(([val]) => val > 0)
                .map(([val]) => val);
        };

        it('leaves 1–3 voice pad envelope peaks unchanged at 0.28 per voice', () => {
            for (const notes of [
                ['C4'],
                ['C4', 'E4'],
                ['C4', 'E4', 'G4'],
            ]) {
                const peaks = envPeaksFor(notes, 'pad');
                expect(peaks).toHaveLength(notes.length);
                peaks.forEach(p => expect(p).toBeCloseTo(0.28, 6));
            }
        });

        it('scales 4–7 voice pad and simultaneous rhythmic chords to 3 / notes.length', () => {
            const chords = [
                ['F4', 'A4', 'C5', 'D5'],
                ['F4', 'A4', 'C5', 'D5', 'E5'],
                ['F4', 'A4', 'C5', 'D5', 'E5', 'G5'],
                ['F4', 'A4', 'C5', 'D5', 'E5', 'G5', 'B5'],
            ];
            for (const notes of chords) {
                const expectedPadPeak = 0.28 * (3 / notes.length);
                const padPeaks = envPeaksFor(notes, 'pad');
                expect(padPeaks).toHaveLength(notes.length);
                padPeaks.forEach(p => expect(p).toBeCloseTo(expectedPadPeak, 6));
                expect(padPeaks.reduce((sum, p) => sum + p, 0)).toBeCloseTo(0.28 * 3, 5);

                const expectedShortPeak = 0.35 * (3 / notes.length);
                for (const style of ['quarters', 'offbeats'] as const) {
                    const peaks = envPeaksFor(notes, style);
                    expect(peaks).toHaveLength(notes.length * 2); // 2 beats
                    peaks.forEach(p => expect(p).toBeCloseTo(expectedShortPeak, 6));
                }
            }
        });

        it('keeps zamba_base bass unscaled while capping 4+ simultaneous upper voices', () => {
            const notes = ['F4', 'A4', 'C5', 'D5', 'E5', 'G5']; // 1 bass + 5 upper
            const peaks = envPeaksFor(notes, 'zamba_base');
            // Beat 1 bass is unscaled (0.35); beats 2 and 3 have 5 upper voices scaled by 3 / 5.
            expect(peaks[0]).toBeCloseTo(0.35, 6);
            peaks.slice(1).forEach(p => expect(p).toBeCloseTo(0.35 * (3 / 5), 6));
        });

        it('keeps isolated single notes (playNote) unscaled at full velocity', () => {
            vi.clearAllMocks();
            synth = new PolyphonicSynth();
            synth.setVolume(1.0);
            synth.playNote('C4', 1.0, 0, 1.0);
            const peaks = mockAudioContext.createGain.mock.results
                .map(r => r.value as any)
                .flatMap(g => g.gain.linearRampToValueAtTime.mock.calls as [number, number][])
                .filter(([val]) => val > 0)
                .map(([val]) => val);
            expect(peaks).toEqual([0.28]);
        });
    });
});
