import { afterEach, describe, expect, it, vi } from 'vitest';
import Scheduler from './Scheduler';
import { PRESET_PATTERNS } from '../rhythms/RhythmPatterns';
import { DEFAULT_PERFORMANCE } from './performanceSettings';
import type { HarmonyStep } from '../theory/harmonicRhythm';
import { frames, render, createOfflineContext, restoreAudioContext } from '../test/browser/audioHarness';

// The Worker clock is replaced by the harness: it ticks the scheduler at audio-time intervals
// while the OfflineAudioContext renders, which is what the real clock does in wall-clock time.
vi.mock('./clock.worker?worker', () => ({
    default: class {
        onmessage: ((e: MessageEvent) => void) | null = null;
        postMessage() {}
        terminate() {}
    },
}));

const metronome = PRESET_PATTERNS.find(p => p.id === 'metronome_4_4')!;

/** Renders `seconds` of a running Scheduler. */
async function renderScheduler(seconds: number, setup: (scheduler: Scheduler) => void = () => {}) {
    const ctx = createOfflineContext(seconds);
    const scheduler = new Scheduler();
    await scheduler.whenReady();
    setup(scheduler);
    scheduler.setPattern(metronome);
    scheduler.setTempo(120);
    scheduler.start();
    const tick = () => (scheduler as unknown as { scheduler(): void }).scheduler();
    const audio = await render(ctx, tick);
    scheduler.dispose();
    return audio;
}

const groupedPattern = (grouping: readonly number[], id = 'irregular-7-8') => ({
    ...metronome,
    id,
    timeSignature: [7, 8] as [number, number],
    grouping,
    subdivision: 7,
    steps: [],
});

async function renderGroupedPad(
    grouping: readonly number[],
    sequence: HarmonyStep[],
    seconds: number,
    setup: (scheduler: Scheduler) => void = () => {},
    onTick?: (scheduler: Scheduler, time: number) => void,
) {
    const ctx = createOfflineContext(seconds);
    const scheduler = new Scheduler();
    await scheduler.whenReady();
    const truncations: number[] = [];
    const chordSegments: Array<{ duration: number; time: number; notes: string[] }> = [];
    const polySynth = (scheduler as unknown as {
        polySynth: {
            truncateFrom: (fromTime: number, fadeSeconds?: number) => void;
            playChord: (notes: string[], duration: number, time: number, ...rest: unknown[]) => string[];
        };
    }).polySynth;
    const truncateFrom = polySynth.truncateFrom.bind(polySynth);
    polySynth.truncateFrom = (fromTime, fadeSeconds) => {
        truncations.push(fromTime);
        truncateFrom(fromTime, fadeSeconds);
    };
    const playChord = polySynth.playChord.bind(polySynth);
    polySynth.playChord = (notes, duration, time, ...rest) => {
        chordSegments.push({ duration, time, notes: [...notes] });
        return playChord(notes, duration, time, ...rest);
    };
    scheduler.setPattern(groupedPattern(grouping));
    scheduler.setHarmonySequence(sequence, grouping);
    scheduler.setAccompanimentStyle('pad');
    scheduler.setChannelMute('click', true);
    scheduler.setTempo(120);
    setup(scheduler);
    scheduler.start();
    const audio = await render(ctx, time => {
        onTick?.(scheduler, time);
        (scheduler as unknown as { scheduler(): void }).scheduler();
    });
    scheduler.dispose();
    return { audio, truncations, chordSegments };
}

describe('Scheduler (real Web Audio, offline render)', () => {
    afterEach(restoreAudioContext);

    it('places the metronome click on every beat of a 4/4 bar at 120 BPM', async () => {
        const audio = await renderScheduler(2.3);
        const onsets = audio.onsets();

        // First click 50 ms after start(), then one every 0.5 s.
        expect(onsets).toHaveLength(5);
        onsets.forEach((onset, i) => {
            expect(Math.abs(onset.time - (0.05 + i * 0.5))).toBeLessThan(frames(8));
        });
    });

    it('accents the downbeat: it is louder than the other beats', async () => {
        const audio = await renderScheduler(2.3);
        const [downbeat, ...others] = audio.onsets();

        expect(downbeat.peak).toBeGreaterThan(0.01);
        others.slice(0, 3).forEach(o => expect(downbeat.peak).toBeGreaterThan(o.peak * 1.3));
        // The next bar's downbeat is accented again.
        expect(audio.onsets()[4].peak).toBeGreaterThan(others[0].peak * 1.3);
    });

    it('follows the tempo: 60 BPM doubles the distance between clicks', async () => {
        const ctx = createOfflineContext(2.3);
        const scheduler = new Scheduler();
        await scheduler.whenReady();
        scheduler.setPattern(metronome);
        scheduler.setTempo(60);
        scheduler.start();
        const audio = await render(ctx, () => (scheduler as unknown as { scheduler(): void }).scheduler());
        scheduler.dispose();

        const times = audio.onsets().map(o => o.time);
        expect(times).toHaveLength(3);
        expect(times[1] - times[0]).toBeCloseTo(1, 2);
        expect(times[2] - times[1]).toBeCloseTo(1, 2);
    });

    it('a muted channel is silent', async () => {
        const audio = await renderScheduler(1.2, scheduler => scheduler.setChannelMute('click', true));
        expect(audio.maxPeak).toBeLessThan(1e-4);
    });

    it('stops sounding after stop()', async () => {
        const ctx = createOfflineContext(2);
        const scheduler = new Scheduler();
        await scheduler.whenReady();
        scheduler.setPattern(metronome);
        scheduler.setTempo(120);
        scheduler.start();
        const audio = await render(ctx, time => {
            if (time >= 0.7 && scheduler.getIsPlaying()) scheduler.stop();
            (scheduler as unknown as { scheduler(): void }).scheduler();
        });
        scheduler.dispose();

        // Clicks at 0.05, 0.55 (and the 1.05 one was already queued only if scheduled before 0.7: it was not).
        expect(audio.onsets().length).toBeLessThanOrEqual(3);
        expect(audio.peak(1.3, 2)).toBeLessThan(1e-4);
    });

    it.each([
        { grouping: [2, 2, 3], name: '2+2+3' },
        { grouping: [3, 2, 2], name: '3+2+2' },
    ])('keeps a long grouped pad continuous across the bar for $name', async ({ grouping }) => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        const { audio, chordSegments } = await renderGroupedPad(grouping, sequence, 3.2);

        expect(chordSegments[0].duration).toBeCloseTo(1.75 * (7 + grouping[0]) / 7, 8);
        expect(chordSegments.filter(segment => segment.time >= 1.8 && segment.time < 1.95)).toHaveLength(0);
        expect(audio.peak(1.55, 1.7)).toBeGreaterThan(0.01);
        expect(audio.peak(1.8, 1.95)).toBeGreaterThan(0.01);
        expect(audio.peak(1.8, 1.95)).toBeGreaterThan(audio.peak(1.55, 1.7) * 0.5);
        expect(audio.peak(2.3, 2.5)).toBeGreaterThan(0.01); // The next chord reattacks at its intended group boundary.
    });

    it('cuts a cross-bar pad when tempo changes during playback', async () => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        let changed = false;
        const { audio, truncations } = await renderGroupedPad([2, 2, 3], sequence, 3.2, () => {}, (scheduler, time) => {
            if (!changed && time >= 1.0) {
                changed = true;
                scheduler.setTempo(90);
            }
        });

        expect(audio.peak(0.6, 0.9)).toBeGreaterThan(0.01);
        expect(truncations[0]).toBeCloseTo(1, 2);
        expect(audio.peak(1.1, 1.35)).toBeLessThan(1e-3);
    });

    it('cuts a cross-bar pad at a queued pattern change and does not leave it ringing', async () => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        const alternate = groupedPattern([3, 2, 2], 'alternate-7-8');
        let changed = false;
        const { audio, truncations, chordSegments } = await renderGroupedPad([2, 2, 3], sequence, 3.2, () => {}, (scheduler, time) => {
            if (!changed && time >= 1.0) {
                changed = true;
                scheduler.setPattern(alternate);
            }
        });

        expect(truncations[0]).toBeCloseTo(1.8, 2);
        expect(chordSegments.filter(segment => segment.time >= 1.8 && segment.time < 2.2), JSON.stringify(chordSegments)).toHaveLength(0);
        expect(chordSegments.find(segment => Math.abs(segment.time - 2.55) < 0.01)?.notes).toEqual(['F4', 'A4', 'C5']);
        expect(audio.peak(1.55, 1.7)).toBeGreaterThan(0.01);
        expect(audio.peak(1.85, 2.5)).toBeLessThan(1e-3);
        expect(audio.peak(2.6, 2.8)).toBeGreaterThan(0.01);
    });

    it('does not revive a cross-bar pad after synth mute is released', async () => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        let muted = false;
        let unmuted = false;
        const { audio, truncations } = await renderGroupedPad([2, 2, 3], sequence, 3.2, () => {}, (scheduler, time) => {
            if (!muted && time >= 1.0) {
                muted = true;
                scheduler.setChannelMute('synth', true);
            }
            if (!unmuted && time >= 1.5) {
                unmuted = true;
                scheduler.setChannelMute('synth', false);
            }
        });

        expect(audio.peak(0.6, 0.9)).toBeGreaterThan(0.01);
        expect(truncations[0]).toBeCloseTo(1, 2);
        expect(audio.peak(1.55, 1.75)).toBeLessThan(1e-3);
    });

    it('keeps arrangement cues from extending a grouped pad through a breakable bar', async () => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        const { audio, chordSegments } = await renderGroupedPad([2, 2, 3], sequence, 7.3, scheduler => {
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
        });

        expect(chordSegments[0].duration).toBeCloseTo(1.75, 8);
        expect(audio.peak(6.1, 6.28)).toBeGreaterThan(0.01);
        expect(audio.peak(6.32, 7.0)).toBeLessThan(1e-3);
        expect(audio.peak(7.1, 7.25)).toBeGreaterThan(0.01);
    });

    it('cuts a grouped pad cleanly when transport stops during a cross-bar note', async () => {
        const sequence: HarmonyStep[] = [
            { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 1, pulses: 4 },
            { degree: 'IV', notes: ['F4', 'A4', 'C5'], durationUnits: 1, pulses: 2 },
        ];
        let stopped = false;
        const { audio } = await renderGroupedPad([3, 2, 2], sequence, 2.2, () => {}, (scheduler, time) => {
            if (!stopped && time >= 1.0) {
                stopped = true;
                scheduler.stop();
            }
        });

        expect(audio.peak(0.6, 0.9)).toBeGreaterThan(0.01);
        expect(audio.peak(1.1, 2.1)).toBeLessThan(1e-3);
    });
});
