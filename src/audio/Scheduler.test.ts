import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';

// --- Test doubles: the Scheduler is tested in isolation from the synthesis code. ---
const ctx = { currentTime: 0 };

vi.mock('./AudioContextManager', () => ({
    default: { getInstance: () => ({ getContext: () => ctx, resume: vi.fn() }) }
}));

const drum = {
    play: vi.fn(),
    playPreview: vi.fn(),
    schedulePercussionCut: vi.fn(),
    cancelFrom: vi.fn(),
    silence: vi.fn(),
    dispose: vi.fn(),
    getChannelNode: vi.fn(() => ({})),
    setChannelVolume: vi.fn(),
    setChannelPan: vi.fn(),
    setChannelMute: vi.fn(),
    getChannelLevel: vi.fn(() => 0),
    setPerformanceSeed: vi.fn(),
};
vi.mock('./DrumSynthesizer', () => ({
    default: class { constructor() { return drum; } }
}));

const poly = {
    playChord: vi.fn(),
    truncateFrom: vi.fn(),
    playNote: vi.fn(),
    cancelFrom: vi.fn(),
    silence: vi.fn(),
    dispose: vi.fn(),
    connect: vi.fn(),
    setVolume: vi.fn(),
};
// Each Scheduler builds: harmony synth, live fallback, melody fallback, harmony fallback.
const pianoFallback = { ...poly, playNote: vi.fn(), cancelFrom: vi.fn(), silence: vi.fn(), dispose: vi.fn(), connect: vi.fn(), setVolume: vi.fn() };
const melodyFallback = { ...poly, playNote: vi.fn(), cancelFrom: vi.fn(), silence: vi.fn(), dispose: vi.fn(), connect: vi.fn(), setVolume: vi.fn() };
const harmonyFallback = { ...poly, playNote: vi.fn(), cancelFrom: vi.fn(), silence: vi.fn(), dispose: vi.fn(), connect: vi.fn(), setVolume: vi.fn() };
let polyInstances = 0;
vi.mock('./PolyphonicSynth', () => ({
    PolyphonicSynth: class {
        constructor() {
            const slot = polyInstances++ % 4;
            if (slot === 0) return poly;
            if (slot === 1) return pianoFallback;
            if (slot === 2) return melodyFallback;
            return harmonyFallback;
        }
    }
}));

const bass = {
    playNote: vi.fn(),
    setVolume: vi.fn(),
    cancelFrom: vi.fn(),
    silence: vi.fn(),
    dispose: vi.fn(),
};
const bassCtor = vi.fn();
vi.mock('./BassVoice', () => ({
    BassVoice: class {
        constructor(context: unknown, destination: unknown) {
            bassCtor(context, destination);
            return bass;
        }
    }
}));

let nextVoice = 1;
const piano = {
    status: 'idle',
    connect: vi.fn(),
    load: vi.fn(async () => true),
    onStatusChange: vi.fn(() => () => {}),
    setHarmonyVolume: vi.fn(),
    noteOn: vi.fn(() => nextVoice++),
    noteOff: vi.fn(),
    play: vi.fn(),
    cancelFrom: vi.fn(),
    silence: vi.fn(),
    dispose: vi.fn(),
};
let pianoFallbackVoice: ((midi: number, time: number, velocity: number, duration: number, bus?: string) => void) | null = null;
vi.mock('./piano/PianoSampler', () => ({
    PianoSampler: class {
        constructor(_ctx: unknown, fallback: typeof pianoFallbackVoice) {
            pianoFallbackVoice = fallback;
            return piano;
        }
    }
}));

const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null as unknown };
vi.mock('./clock.worker?worker', () => ({
    default: class { constructor() { return worker; } }
}));


let rafCallbacks: FrameRequestCallback[] = [];
globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    rafCallbacks.push(cb);
    return rafCallbacks.length;
}) as typeof requestAnimationFrame;
globalThis.cancelAnimationFrame = vi.fn();

import Scheduler, { buildFormSections } from './Scheduler';
import type { PlaybackEvent } from './Scheduler';
import { DEFAULT_PERFORMANCE } from './performanceSettings';
import * as pianoAccompaniment from './piano/pianoAccompaniment';

const makePattern = (overrides: Partial<RhythmPattern> = {}): RhythmPattern => ({
    id: 'test',
    name: 'Test',
    description: '',
    timeSignature: [4, 4],
    subdivision: 4,
    instruments: ['kick'],
    countingMode: 'numbers',
    steps: [{ step: 1, instrument: 'kick', velocity: 1 }],
    ...overrides,
});

/** Advances the audio clock in worker-sized ticks, running scheduler and visual loop like the browser would. */
function run(scheduler: Scheduler, seconds: number, tick = 0.025) {
    const end = ctx.currentTime + seconds;
    while (ctx.currentTime < end - 1e-9) {
        ctx.currentTime = Math.round((ctx.currentTime + tick) * 1e6) / 1e6;
        (scheduler as unknown as { scheduler: () => void }).scheduler();
        const callbacks = rafCallbacks;
        rafCallbacks = [];
        callbacks.forEach(cb => cb(0));
    }
}

const playsOf = (instrument: string) =>
    drum.play.mock.calls.filter(c => c[0] === instrument).map(c => ({ time: c[1] as number, velocity: c[2] as number }));

describe('Scheduler', () => {
    let scheduler: Scheduler;

    beforeEach(() => {
        vi.clearAllMocks();
        ctx.currentTime = 0;
        rafCallbacks = [];
        scheduler = new Scheduler();
    });

    describe('guide click', () => {
        it('clicks every quarter note exactly on the grid (no humanize jitter)', () => {
            scheduler.setPattern(makePattern({ subdivision: 16, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 2.1);

            const clicks = playsOf('click');
            expect(clicks.length).toBeGreaterThanOrEqual(4);
            for (let i = 1; i < clicks.length; i++) {
                expect(clicks[i].time - clicks[i - 1].time).toBeCloseTo(0.5, 9);
            }
            expect(clicks[0].velocity).toBe(1);
            expect(clicks[1].velocity).toBe(0.7);
        });

        it('accents compound meters by dotted-quarter groups (6/8)', () => {
            scheduler.setPattern(makePattern({ timeSignature: [6, 8], subdivision: 12, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 1.45); // one 6/8 bar at ♩=120 lasts 1.5 s

            const velocities = playsOf('click').slice(0, 6).map(c => c.velocity);
            expect(velocities).toEqual([1, 0.45, 0.45, 0.7, 0.45, 0.45]);
        });

        it.each([
            { subdivision: 7, expected: [1, 0.45, 0.45, 0.7, 0.45, 0.7, 0.45] },
            { subdivision: 14, expected: [1, 0.45, 0.45, 0.7, 0.45, 0.7, 0.45] },
        ])('accents explicit 7/8 groups on a $subdivision-step grid', ({ subdivision, expected }) => {
            scheduler.setPattern(makePattern({
                timeSignature: [7, 8],
                grouping: [3, 2, 2],
                subdivision,
                steps: [],
            }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 1.7);

            expect(playsOf('click').slice(0, 7).map(c => c.velocity)).toEqual(expected);
            expect(playsOf('click').slice(0, 7).map(c => c.time)).toEqual(
                [0.05, 0.3, 0.55, 0.8, 1.05, 1.3, 1.55],
            );
        });

        it('keeps the click on time even when humanize moves the instruments', () => {
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 42, humanizeMs: 10 });
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [{ step: 2, instrument: 'kick', velocity: 1 }] }));
            scheduler.start();
            run(scheduler, 0.8);

            const kick = playsOf('kick')[0];
            const click = playsOf('click')[1];
            expect(click.time).toBeCloseTo(0.55, 6);
            expect(Math.abs(kick.time - click.time)).toBeLessThanOrEqual(0.005 + 1e-9);
            expect(kick.time).not.toBeCloseTo(click.time, 5);
        });
    });

    describe('main-thread stalls', () => {
        /** Freezes the scheduler for `seconds` while the audio clock keeps running. */
        const stall = (seconds: number) => {
            ctx.currentTime = Math.round((ctx.currentTime + seconds) * 1e6) / 1e6;
        };

        it('skips the steps missed during a short stall and stays on the original grid', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.5);
            const before = playsOf('click');
            const gridStart = before[0].time;

            // Longer than the lookahead window: the beat at 1.05 s is missed.
            stall(0.9);
            const resumedAt = ctx.currentTime;
            run(scheduler, 1.5);

            const clicks = playsOf('click');
            const after = clicks.slice(before.length);
            // No burst: the missed beat is dropped, not played late.
            expect(after[0].time).toBeGreaterThan(resumedAt);
            // Phase is kept: every click lies on the grid that started before the stall.
            clicks.forEach(c => {
                const beats = (c.time - gridStart) / 0.5;
                expect(beats).toBeCloseTo(Math.round(beats), 9);
            });
        });

        it('keeps harmony voice leading on the progression across a stall', () => {
            scheduler.setHarmonyProgression([['C4'], ['D4'], ['E4'], ['F4']]);
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.5); // C4 sounds at 0.05 s

            stall(1.0); // the D4 half bar (1.05 s) is missed
            run(scheduler, 0.6);

            const played = poly.playChord.mock.calls.map(c => ({ chord: c[0], previous: c[4] }));
            expect(played.map(p => p.chord)).toEqual([['C4'], ['E4']]);
            expect(played[1].previous).toEqual(['D4']);
        });

        it('anchors the grid on the first note when the clock jumps while starting', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start(); // first beat planned at 0.05 s
            stall(0.07); // the context resumes late: 20 ms past that beat
            const startedAt = ctx.currentTime;
            (scheduler as unknown as { scheduler: () => void }).scheduler();
            run(scheduler, 1.2);

            const clicks = playsOf('click');
            expect(clicks[0].time).toBeCloseTo(startedAt, 9);
            for (let i = 1; i < clicks.length; i++) {
                expect(clicks[i].time - clicks[i - 1].time).toBeCloseTo(0.5, 9);
            }
        });

        it('never schedules a slightly late chord in the past', () => {
            scheduler.setHarmonyProgression([['C4'], ['D4']]);
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.5);

            stall(1.05 + 0.01 - ctx.currentTime); // D4 is due at 1.05 s
            (scheduler as unknown as { scheduler: () => void }).scheduler();
            const [chord, , time] = poly.playChord.mock.calls[1];
            expect(chord).toEqual(['D4']);
            expect(time).toBeCloseTo(ctx.currentTime, 9);
        });

        it('still plays a note that is only slightly late', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.5);
            const count = playsOf('click').length;

            // Beats at 0.05 and 0.55 s are already queued; the next one (1.05 s) is
            // reached by a scheduler that wakes up 10 ms after it.
            stall(1.05 + 0.01 - ctx.currentTime);
            (scheduler as unknown as { scheduler: () => void }).scheduler();
            const late = playsOf('click')[count];
            expect(late.time).toBeCloseTo(ctx.currentTime, 9);
        });

        it('restarts the grid from now after a long stall instead of fast-forwarding', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.5);
            const count = playsOf('click').length;

            stall(5);
            run(scheduler, 0.025);
            const resumeAt = ctx.currentTime;
            run(scheduler, 0.1);

            const next = playsOf('click')[count];
            expect(next.time).toBeCloseTo(resumeAt, 9);
            // ~10 bars of silence did not count as practised bars.
            expect(Math.max(...events.map(e => e.totalBars))).toBeLessThanOrEqual(1);
        });
    });

    describe('pattern changes', () => {
        it('hot-swaps edits of the playing pattern on the next step (C2/C3 regression)', () => {
            const original = makePattern({ subdivision: 4 });
            scheduler.setPattern(original);
            scheduler.start();
            run(scheduler, 0.3);
            expect(playsOf('snare')).toHaveLength(0);

            scheduler.setPattern({ ...original, steps: [...original.steps, { step: 3, instrument: 'snare', velocity: 1 }] });
            expect(scheduler.getQueuedPatternId()).toBeNull();
            run(scheduler, 2);
            expect(playsOf('snare').length).toBeGreaterThan(0);
        });

        it('applies edits immediately while stopped', () => {
            const original = makePattern();
            scheduler.setPattern(original);
            scheduler.setPattern({ ...original, steps: [{ step: 2, instrument: 'snare', velocity: 1 }] });
            scheduler.start();
            run(scheduler, 1);
            expect(playsOf('snare').length).toBeGreaterThan(0);
            expect(playsOf('kick')).toHaveLength(0);
        });

        it('queues a different pattern until the bar line and adopts its recommended tempo', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.setPattern(makePattern());
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.6);

            scheduler.setPattern(makePattern({ id: 'b', recommendedTempo: 90, steps: [{ step: 1, instrument: 'snare', velocity: 1 }] }));
            expect(scheduler.getQueuedPatternId()).toBe('b');
            expect(events.at(-1)?.pattern.id).toBe('test');

            run(scheduler, 2);
            expect(scheduler.getQueuedPatternId()).toBeNull();
            expect(scheduler.getTempo()).toBe(90);
            const firstSnare = playsOf('snare')[0].time;
            expect(firstSnare).toBeCloseTo(2.05, 6); // exactly one 4/4 bar (2 s) after the 50 ms start offset
            expect(events.at(-1)?.pattern.id).toBe('b');
        });

        it('keeps a queued switch when the playing pattern is edited meanwhile', () => {
            const original = makePattern();
            scheduler.setPattern(original);
            scheduler.start();
            run(scheduler, 0.2);
            scheduler.setPattern(makePattern({ id: 'b' }));
            scheduler.setPattern({ ...original, steps: [] });
            expect(scheduler.getQueuedPatternId()).toBe('b');
        });

        it('re-selecting the active pattern cancels a pending switch', () => {
            const original = makePattern();
            scheduler.setPattern(original);
            scheduler.start();
            scheduler.setPattern(makePattern({ id: 'b' }));
            scheduler.setPattern(original);
            expect(scheduler.getQueuedPatternId()).toBeNull();
        });

        it('requeues a meter change of the same pattern for the bar line', () => {
            const original = makePattern();
            scheduler.setPattern(original);
            scheduler.start();
            scheduler.setPattern({ ...original, subdivision: 8 });
            expect(scheduler.getQueuedPatternId()).toBe('test');
        });
    });

    describe('timing safety', () => {
        it('never schedules notes in the past, even with anticipating grooves', () => {
            const pattern = makePattern({
                timeSignature: [6, 8], subdivision: 12, grooveType: 'chamame_saltadito',
                steps: Array.from({ length: 12 }, (_, i) => ({ step: i + 1, instrument: 'cajon' as const, velocity: 1 }))
            });
            scheduler.setPattern(pattern);
            scheduler.start();
            const times: { scheduledAt: number; time: number }[] = [];
            drum.play.mockImplementation((_i: string, time: number) => times.push({ scheduledAt: ctx.currentTime, time }));
            run(scheduler, 3);
            expect(times.length).toBeGreaterThan(20);
            times.forEach(t => expect(t.time).toBeGreaterThanOrEqual(t.scheduledAt));
        });

        it('rescales the wait for the next step when the tempo changes', () => {
            scheduler.setPattern(makePattern());
            scheduler.setTempo(60);
            scheduler.start();
            run(scheduler, 0.1);
            scheduler.setTempo(120);
            expect(scheduler.getTempo()).toBe(120);
        });

        it('ignores invalid tempos', () => {
            scheduler.setTempo(0);
            scheduler.setTempo(NaN);
            expect(scheduler.getTempo()).toBe(120);
        });
    });

    describe('transport', () => {
        it('stop() silences scheduled voices and harmony immediately', () => {
            scheduler.setPattern(makePattern());
            scheduler.start();
            run(scheduler, 0.5);
            scheduler.stop();
            expect(drum.silence).toHaveBeenCalledTimes(1);
            expect(poly.silence).toHaveBeenCalledTimes(1);
            expect(worker.postMessage).toHaveBeenLastCalledWith({ action: 'stop' });

            const calls = drum.play.mock.calls.length;
            run(scheduler, 1);
            expect(drum.play.mock.calls.length).toBe(calls);
        });

        it('dispose() releases the worker, the synths and further callbacks', () => {
            const listener = vi.fn();
            scheduler.setOnPlaybackUpdate(listener);
            scheduler.setPattern(makePattern());
            scheduler.start();
            scheduler.dispose();
            scheduler.dispose(); // idempotent

            expect(worker.terminate).toHaveBeenCalledTimes(1);
            expect(drum.dispose).toHaveBeenCalledTimes(1);
            expect(poly.dispose).toHaveBeenCalledTimes(1);
            scheduler.start();
            expect(scheduler.getIsPlaying()).toBe(false);
        });

        it('only runs the animation loop while playing', () => {
            scheduler.setPattern(makePattern());
            expect(rafCallbacks).toHaveLength(0);
            scheduler.start();
            expect(rafCallbacks).toHaveLength(1);
            scheduler.stop();
            expect(globalThis.cancelAnimationFrame).toHaveBeenCalled();
        });

        it('delivers visual events only once their audio time is reached', () => {
            const listener = vi.fn();
            scheduler.setOnPlaybackUpdate(listener);
            scheduler.setPattern(makePattern());
            scheduler.start();
            (scheduler as unknown as { scheduler: () => void }).scheduler();
            rafCallbacks.splice(0).forEach(cb => cb(0));
            expect(listener).not.toHaveBeenCalled(); // first step sounds at t = 0.05
            run(scheduler, 0.1);
            expect(listener).toHaveBeenCalledWith(expect.objectContaining({ step: 0 }));
        });

        it('previews a single instrument at full velocity via playPreview without altering scheduled playback', () => {
            const runSequence = (withPreview: boolean) => {
                drum.play.mockClear();
                drum.playPreview.mockClear();
                ctx.currentTime = 0;
                scheduler.resetPracticeStats();
                scheduler.setPattern(makePattern({ subdivision: 4, steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }] }));
                scheduler.setTempo(120);
                scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 5150, humanizeMs: 15, variation: 60 });
                scheduler.start();
                run(scheduler, 1.0);
                if (withPreview) scheduler.playOneShot('bombo_leguero', 'aro');
                run(scheduler, 3.0);
                const stats = scheduler.getPracticeStats();
                const playing = scheduler.getIsPlaying();
                scheduler.stop();
                return {
                    stats,
                    playing,
                    hits: drum.play.mock.calls.map(c => ({ inst: c[0], time: c[1], vel: c[2] })),
                };
            };

            const baseline = runSequence(false);
            const withPreview = runSequence(true);

            expect(drum.playPreview).toHaveBeenCalledWith('bombo_leguero', 1, 1, 'aro');
            expect(withPreview.playing).toBe(true);
            expect(withPreview.stats).toEqual(baseline.stats);
            expect(withPreview.hits).toEqual(baseline.hits);
        });

        it('forwards mixer settings to the synthesizer', () => {
            scheduler.setChannelVolume('kick', 0.5);
            scheduler.setChannelPan('kick', -1);
            scheduler.setChannelMute('kick', true);
            expect(drum.setChannelVolume).toHaveBeenCalledWith('kick', 0.5);
            expect(drum.setChannelPan).toHaveBeenCalledWith('kick', -1);
            expect(drum.setChannelMute).toHaveBeenCalledWith('kick', true);
        });
    });

    describe('practice features', () => {
        it('counts practiced bars without any harmony loaded (C6 regression)', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.setPattern(makePattern());
            scheduler.setTempo(240); // 1 s per bar
            scheduler.start();
            run(scheduler, 3.2);
            expect(scheduler.getPracticeStats().totalBars).toBe(3);
            expect(events.at(-1)?.totalBars).toBe(3);
            scheduler.resetPracticeStats();
            expect(scheduler.getPracticeStats().totalBars).toBe(0);
        });

        it('speed trainer raises the tempo every N bars up to the target', () => {
            scheduler.configureTrainer({ active: true, startBpm: 200, targetBpm: 210, barsPerStep: 1, bpmIncrement: 5, mode: 'linear' });
            scheduler.setPattern(makePattern());
            scheduler.start();
            expect(scheduler.getTempo()).toBe(200);
            run(scheduler, 6);
            expect(scheduler.getTempo()).toBe(210);
        });

        it('speed trainer can also slow down', () => {
            scheduler.configureTrainer({ active: true, startBpm: 220, targetBpm: 210, barsPerStep: 1, bpmIncrement: 5, mode: 'linear' });
            scheduler.setPattern(makePattern());
            scheduler.start();
            run(scheduler, 6);
            expect(scheduler.getTempo()).toBe(210);
        });

        it('resistance loop cools down after holding the target', () => {
            scheduler.configureTrainer({ active: true, startBpm: 235, targetBpm: 240, barsPerStep: 1, bpmIncrement: 5, mode: 'resistance_loop' });
            scheduler.setPattern(makePattern());
            scheduler.start();
            const seen = new Set<number>();
            for (let i = 0; i < 12; i++) {
                run(scheduler, 1);
                seen.add(scheduler.getTempo());
            }
            expect(seen.has(240)).toBe(true);
            expect(seen.has(Math.round(240 * 0.95))).toBe(true);
        });

        it('a trainer keeps its tempo when a queued preset arrives', () => {
            scheduler.configureTrainer({ active: true, startBpm: 100, targetBpm: 100, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' });
            scheduler.setPattern(makePattern());
            scheduler.start();
            scheduler.setPattern(makePattern({ id: 'b', recommendedTempo: 60 }));
            run(scheduler, 3);
            expect(scheduler.getTempo()).toBe(100);
        });

        it('silence mode mutes whole bars (instruments, click and harmony)', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.setSilenceMode(true, 1);
            scheduler.setPattern(makePattern());
            scheduler.setTempo(240);
            scheduler.start();
            run(scheduler, 1.02); // first bar plays normally
            const afterFirstBar = drum.play.mock.calls.length;
            const chordsAfterFirstBar = poly.playChord.mock.calls.length;
            run(scheduler, 2);
            expect(afterFirstBar).toBeGreaterThan(0);
            expect(drum.play.mock.calls.length).toBe(afterFirstBar);
            expect(poly.playChord.mock.calls.length).toBe(chordsAfterFirstBar);

            scheduler.setSilenceMode(false);
            run(scheduler, 1.2);
            expect(drum.play.mock.calls.length).toBeGreaterThan(afterFirstBar);
        });

        it('finishes a 2 + 1 progression in 3/4 without attacking the next downbeat', () => {
            const stopped = vi.fn();
            scheduler.setOnStopped(stopped);
            scheduler.setPattern(makePattern({ timeSignature: [3, 4], subdivision: 12 }));
            scheduler.setHarmonyProgression([['C4'], ['C4'], ['G3']], { segments: 3, indices: [0, 0, 1] });
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.7);
            scheduler.finishCycle();
            run(scheduler, 0.8);
            expect(stopped).not.toHaveBeenCalled();
            expect(poly.playChord.mock.calls.map(c => c[0])).toEqual([['C4'], ['G3']]);
            expect(poly.playChord.mock.calls[0][1]).toBeCloseTo(1, 6);
            expect(poly.playChord.mock.calls[1][2]).toBeCloseTo(1.05, 6);
            run(scheduler, 0.15);
            expect(stopped).toHaveBeenCalledWith('cycle_finished');
            expect(poly.playChord).toHaveBeenCalledTimes(2);
            expect(scheduler.getIsPlaying()).toBe(false);
        });

        it('ends at the next bar without chords, but manual stop cancels the request', () => {
            scheduler.setPattern(makePattern());
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.3);
            scheduler.finishCycle();
            scheduler.stop();
            scheduler.start();
            run(scheduler, 2.3);
            expect(scheduler.getIsPlaying()).toBe(true);
            scheduler.finishCycle();
            run(scheduler, 1.9);
            expect(scheduler.getIsPlaying()).toBe(false);
        });

        it('plays the harmony twice per bar with half-bar durations', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['F4', 'A4', 'C5']]);
            scheduler.setAccompanimentStyle('quarters');
            scheduler.setHarmonyVolume(0.5);
            scheduler.setPattern(makePattern());
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 2);

            expect(poly.setVolume).toHaveBeenCalledWith(0.5);
            const calls = poly.playChord.mock.calls;
            expect(calls.length).toBeGreaterThanOrEqual(2);
            expect(calls[0][0]).toEqual(['C4', 'E4', 'G4']);
            expect(calls[0][1]).toBeCloseTo(1, 9);
            expect(calls[0][3]).toBe('quarters');
            expect(calls[1][0]).toEqual(['F4', 'A4', 'C5']);
            expect(calls[1][4]).toEqual(['C4', 'E4', 'G4']);
            expect(calls[0][5]).toBe(2); // two quarter-note beats per half bar of 4/4
        });

        it('in 3/4 changes chord once per bar, on the downbeat, with a 3-beat grid (zamba)', () => {
            scheduler.setHarmonyProgression([['C4'], ['C4'], ['G3'], ['G3']]); // two 1-bar chords
            scheduler.setAccompanimentStyle('zamba_base');
            scheduler.setPattern(makePattern({ timeSignature: [3, 4], subdivision: 12 }));
            scheduler.setTempo(120); // 1.5 s per bar
            scheduler.start();
            run(scheduler, 2.9);

            const calls = poly.playChord.mock.calls;
            expect(calls).toHaveLength(2);
            expect(calls[0][0]).toEqual(['C4']);
            expect(calls[1][0]).toEqual(['G3']);
            expect(calls[1][2] - calls[0][2]).toBeCloseTo(1.5, 6); // one bar apart: never on the "and" of 2
            expect(calls[0][1]).toBeCloseTo(1.5, 6);
            expect(calls[0][5]).toBe(3);
        });

        it('splits 6/8 into its two dotted-quarter halves', () => {
            scheduler.setHarmonyProgression([['C4'], ['F4']]);
            scheduler.setPattern(makePattern({ timeSignature: [6, 8], subdivision: 12 }));
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 1.4);
            const calls = poly.playChord.mock.calls;
            expect(calls).toHaveLength(2);
            expect(calls[1][2] - calls[0][2]).toBeCloseTo(0.75, 6);
            expect(calls[0][5]).toBe(1);
        });

        it('restarts the progression when it changes', () => {
            scheduler.setHarmonyProgression([['C4']]);
            scheduler.setHarmonyProgression([['C4']]);
            scheduler.setHarmonyProgression([['D4']]);
            scheduler.setPattern(makePattern());
            scheduler.start();
            run(scheduler, 0.2);
            expect(poly.playChord.mock.calls[0][0]).toEqual(['D4']);
        });
    });

    describe('folk forms', () => {
        it('builds two parts separated by a silent bar', () => {
            const sections = buildFormSections('Zamba', 4);
            expect(sections[0]).toMatchObject({ audioId: 'Precuenta', bars: 2, part: 1 });
            expect(sections.find(s => s.audioId === 'Silencio')).toBeDefined();
            expect(sections.at(-1)).toMatchObject({ isFinal: true, part: 2 });
            expect(sections.filter(s => s.isFinal)).toHaveLength(2);
            expect(buildFormSections('Gato Norteño', 8).some(s => s.audioId === 'Zapateo')).toBe(true);
            expect(buildFormSections('Chacarera Doble', 8).filter(s => s.audioId === 'Estrofa')[0].bars).toBe(12);
        });

        it('only plays the click during the count-in and silences the bombo skin in the intro', () => {
            scheduler.configureFormas(true, 'Chacarera Simple', 1);
            scheduler.setPattern(makePattern({
                instruments: ['bombo_leguero', 'click'],
                steps: [
                    { step: 1, instrument: 'bombo_leguero', velocity: 1, modifier: 'parche' },
                    { step: 2, instrument: 'bombo_leguero', velocity: 1, modifier: 'aro' },
                ]
            }));
            scheduler.setTempo(240);
            scheduler.start();
            run(scheduler, 1.95); // 2 bars of count-in
            expect(playsOf('bombo_leguero')).toHaveLength(0);
            expect(playsOf('click').length).toBeGreaterThan(0);

            run(scheduler, 0.85); // intro bar: only the rim
            const bombo = drum.play.mock.calls.filter(c => c[0] === 'bombo_leguero');
            expect(bombo.length).toBeGreaterThan(0);
            bombo.forEach(c => expect(c[3]).toBe('aro'));
        });

        it('stops by itself when the last bar has been heard and reports it once', () => {
            const onStopped = vi.fn();
            const events: PlaybackEvent[] = [];
            scheduler.setOnStopped(onStopped);
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.configureFormas(true, 'Zamba', 1);
            scheduler.setPattern(makePattern());
            scheduler.setTempo(300); // 0.8 s per bar
            scheduler.start();

            const totalBars = buildFormSections('Zamba', 1).reduce((a, s) => a + s.bars, 0);
            const lengthSeconds = totalBars * 0.8 + 0.05;
            run(scheduler, lengthSeconds - 0.2);
            expect(onStopped).not.toHaveBeenCalled();
            const lastNote = Math.max(...drum.play.mock.calls.map(c => c[1] as number));
            expect(lastNote).toBeLessThan(lengthSeconds);

            run(scheduler, 0.5);
            expect(onStopped).toHaveBeenCalledTimes(1);
            expect(onStopped).toHaveBeenCalledWith('form_finished');
            expect(scheduler.getIsPlaying()).toBe(false);
            expect(events.at(-1)?.formState).toMatchObject({ finished: true, totalFormBars: totalBars });
            expect(events.some(e => e.formState?.part === 2)).toBe(true);
        });
    });

    describe('piano', () => {
        // 4/4 at 120 BPM on a quarter-note grid: bar = 2 s, step = 0.5 s; the first bar starts at 0.05 s.
        const BAR = 2;
        const T0 = 0.05;
        const melodyPlays = () => piano.play.mock.calls.filter(c => c[4] === 'melody').map(c => ({ midi: c[0] as number, time: c[1] as number }));

        beforeEach(() => {
            piano.status = 'idle';
            (ctx as { outputLatency?: number }).outputLatency = undefined;
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
        });

        it('routes the piano styles to the sampler, voice-led, on the harmony bus', () => {
            scheduler.setAccompanimentStyle('piano');
            expect(piano.load).toHaveBeenCalled();
            scheduler.setHarmonyVolume(0.4);
            expect(piano.setHarmonyVolume).toHaveBeenCalledWith(0.4);
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['G4', 'B4', 'D5']]);
            scheduler.start();
            run(scheduler, 1.1);

            expect(poly.playChord).not.toHaveBeenCalled();
            const calls = piano.play.mock.calls;
            expect(calls.every(c => c[4] === 'harmony')).toBe(true);
            const first = calls.filter(c => (c[1] as number) < T0 + 0.01).map(c => c[0]);
            expect(first).toEqual([36, 60, 64, 67]); // bass + C major
            const second = calls.filter(c => Math.abs((c[1] as number) - (T0 + 1)) < 0.01).map(c => c[0]);
            expect(second).toEqual([43, 59, 62, 67]); // bass + G major voice-led (G stays)
        });

        it('keeps the synth styles on the synth', () => {
            scheduler.setAccompanimentStyle('pad');
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.start();
            run(scheduler, 0.2);
            expect(poly.playChord).toHaveBeenCalled();
            expect(piano.play).not.toHaveBeenCalled();
        });

        it('plays the arpeggio in triplets in 6/8', () => {
            scheduler.setPattern(makePattern({ timeSignature: [6, 8], subdivision: 12, steps: [] }));
            scheduler.setAccompanimentStyle('piano_arpeggio');
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.start();
            run(scheduler, 0.7); // first half bar of 6/8 at ♩=120 lasts 0.75 s
            const times = piano.play.mock.calls.map(c => Math.round(((c[1] as number) - T0) * 1000) / 1000);
            expect(times).toEqual([0, 0.25, 0.5]);
        });

        it('plays live notes now, retriggers a held key and releases it', () => {
            ctx.currentTime = 3;
            scheduler.pianoNoteOn(60, 0.7);
            expect(piano.noteOn).toHaveBeenLastCalledWith(60, 3, 0.7, 'live');
            const firstVoice = piano.noteOn.mock.results.at(-1)!.value;
            scheduler.pianoNoteOn(60, 0.9);
            expect(piano.noteOff).toHaveBeenCalledWith(firstVoice, 3);
            scheduler.pianoNoteOn(64, 0.9);
            scheduler.pianoNoteOff(99); // never pressed
            scheduler.releaseAllPianoKeys();
            expect(piano.noteOff).toHaveBeenCalledTimes(3);
            scheduler.pianoNoteOff(64); // already released
            expect(piano.noteOff).toHaveBeenCalledTimes(3);
        });

        it('exposes the sample status and preloading', async () => {
            piano.status = 'ready';
            expect(scheduler.getPianoStatus()).toBe('ready');
            await scheduler.preloadPiano();
            const listener = vi.fn();
            scheduler.onPianoStatusChange(listener);
            expect(piano.onStatusChange).toHaveBeenCalledWith(listener);
        });

        it('records a take after the count-in bar and loops it at once', () => {
            const recorded = vi.fn();
            const events: PlaybackEvent[] = [];
            scheduler.setOnMelodyRecorded(recorded);
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.start();
            scheduler.armMelodyRecording(1, 1);
            expect(scheduler.getMelodyState()).toBe('armed');

            run(scheduler, T0 + BAR + 0.05); // into bar 2 (the recorded one)
            expect(scheduler.getMelodyState()).toBe('recording');
            scheduler.pianoNoteOn(60, 0.9); // on the downbeat of the take
            run(scheduler, 0.5);
            scheduler.pianoNoteOff(60);
            scheduler.pianoNoteOn(65, 0.5);
            run(scheduler, 0.25);
            scheduler.pianoNoteOff(65);
            expect(recorded).not.toHaveBeenCalled();

            run(scheduler, BAR); // the take ends at the next bar line
            expect(recorded).toHaveBeenCalledTimes(1);
            expect(recorded).toHaveBeenCalledWith({
                bars: 1,
                subdivision: 4,
                notes: [
                    { step: 0, midi: 60, velocity: 0.9, length: 1 },
                    { step: 1, midi: 65, velocity: 0.5, length: 1 },
                ],
            }, false);
            expect(scheduler.getMelodyState()).toBe('idle');

            // Visual events follow the recorder: armed during the count-in, then recording bar 0.
            const states = events.map(e => e.melodyState);
            expect(states.indexOf('armed')).toBeLessThan(states.indexOf('recording'));
            expect(events.find(e => e.melodyState === 'recording')!.recordingBar).toBe(0);

            // The loop starts on the bar line that closed the take and repeats every bar.
            run(scheduler, BAR);
            const loop = melodyPlays();
            expect(loop.filter(p => p.midi === 60).map(p => p.time)).toEqual([T0 + 2 * BAR, T0 + 3 * BAR]);
            expect(loop.filter(p => p.midi === 65).map(p => p.time)).toEqual([T0 + 2 * BAR + 0.5, T0 + 3 * BAR + 0.5]);
        });

        it('compensates the output latency when quantizing', () => {
            (ctx as { outputLatency?: number }).outputLatency = 0.2; // a key pressed "with" the heard beat 2
            const recorded = vi.fn();
            scheduler.setOnMelodyRecorded(recorded);
            scheduler.start();
            scheduler.armMelodyRecording(1, 0);
            run(scheduler, T0 + 0.5 + 0.15); // audio clock 0.7, heard 0.5 -> step 1 (0.55)
            scheduler.pianoNoteOn(62, 1);
            run(scheduler, BAR);
            expect(recorded.mock.calls[0][0].notes).toEqual([{ step: 1, midi: 62, velocity: 1, length: 3 }]);
        });

        it('takes a note played just before the closing downbeat (wraps to beat 1)', () => {
            const recorded = vi.fn();
            scheduler.setOnMelodyRecorded(recorded);
            scheduler.start();
            scheduler.armMelodyRecording(1, 0);
            run(scheduler, 1.975); // the closing bar line (2.05) is already scheduled
            expect(recorded).toHaveBeenCalledTimes(1);
            scheduler.pianoNoteOn(67, 0.8);
            expect(recorded).toHaveBeenCalledTimes(2);
            expect(recorded.mock.calls[1]).toEqual([{ bars: 1, subdivision: 4, notes: [{ step: 0, midi: 67, velocity: 0.8, length: 1 }] }, true]);
            run(scheduler, 1);
            scheduler.pianoNoteOn(69, 0.8); // too late now: just played, not recorded
            expect(recorded).toHaveBeenCalledTimes(2);
        });

        it('waits for the form count-in before recording', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.configureFormas(true, 'Zamba', 1);
            scheduler.start();
            scheduler.armMelodyRecording(2, 0);
            run(scheduler, 3 * BAR + 0.2);
            const firstRecording = events.find(e => e.melodyState === 'recording')!;
            expect(firstRecording.formState?.sectionName).toMatch(/INTRODUCCI/);
            expect(firstRecording.totalBars).toBe(2); // after the two count-in bars
        });

        it('loops a stored multi-bar melody in sync with the bar, also on a finer grid', () => {
            scheduler.setPattern(makePattern({ subdivision: 16, steps: [] }));
            scheduler.setMelody({ bars: 2, subdivision: 4, notes: [
                { step: 0, midi: 60, velocity: 1, length: 1 },
                { step: 6, midi: 67, velocity: 1, length: 2 },
            ] });
            expect(piano.load).toHaveBeenCalled();
            scheduler.start();
            run(scheduler, 2 * BAR * 2 - 0.2);
            expect(melodyPlays()).toEqual([
                { midi: 60, time: T0 },
                { midi: 67, time: T0 + BAR + 1 },
                { midi: 60, time: T0 + 2 * BAR },
                { midi: 67, time: T0 + 3 * BAR + 1 },
            ]);
            const durations = piano.play.mock.calls.filter(c => c[4] === 'melody').map(c => c[3]);
            expect(durations[1]).toBeCloseTo(1, 9);
        });

        it('does not play the old melody while recording, nor in silent bars', () => {
            scheduler.setMelody({ bars: 1, subdivision: 4, notes: [{ step: 0, midi: 72, velocity: 1, length: 1 }] });
            scheduler.start();
            scheduler.armMelodyRecording(1, 0);
            run(scheduler, BAR - 0.2);
            expect(melodyPlays()).toEqual([]);
            scheduler.setMelody(null);
            scheduler.setSilenceMode(true, 1);
            scheduler.setMelody({ bars: 1, subdivision: 4, notes: [{ step: 0, midi: 72, velocity: 1, length: 1 }] });
            run(scheduler, 2 * BAR);
            expect(melodyPlays().filter(p => p.midi === 72)).toEqual([]);
        });

        it('does not play the old melody over the count-in of an armed take', () => {
            scheduler.setMelody({ bars: 1, subdivision: 4, notes: [{ step: 0, midi: 72, velocity: 1, length: 1 }] });
            scheduler.start();
            scheduler.armMelodyRecording(1, 2);
            run(scheduler, 2 * BAR - 0.2);
            expect(scheduler.getMelodyState()).toBe('armed');
            expect(melodyPlays()).toEqual([]);
        });

        it('drops a take if the meter changes under it, and cancel/stop clear the recorder', () => {
            const recorded = vi.fn();
            scheduler.setOnMelodyRecorded(recorded);
            scheduler.start();
            scheduler.armMelodyRecording(2, 0);
            run(scheduler, 0.3);
            expect(scheduler.getMelodyState()).toBe('recording');
            scheduler.setPattern(makePattern({ id: 'test', subdivision: 8, steps: [] }));
            run(scheduler, BAR + 0.2);
            expect(scheduler.getMelodyState()).toBe('idle');
            expect(recorded).not.toHaveBeenCalled();

            scheduler.armMelodyRecording(1, 3);
            expect(scheduler.getMelodyState()).toBe('armed');
            scheduler.cancelMelodyRecording();
            expect(scheduler.getMelodyState()).toBe('idle');

            scheduler.armMelodyRecording(1, 0);
            run(scheduler, BAR + 0.2);
            expect(scheduler.getMelodyState()).toBe('recording');
            scheduler.stop();
            expect(scheduler.getMelodyState()).toBe('idle');
            expect(piano.silence).toHaveBeenCalledWith(['harmony', 'melody']);
            expect(pianoFallback.silence).toHaveBeenCalled();
        });

        it('dispose() stops playback, blocks restarts, and releases voices once', () => {
            scheduler.start();
            expect(scheduler.getIsPlaying()).toBe(true);

            scheduler.dispose();
            expect(scheduler.getIsPlaying()).toBe(false);
            scheduler.start();
            expect(scheduler.getIsPlaying()).toBe(false);

            // Second dispose is a no-op.
            scheduler.dispose();
            expect(piano.dispose).toHaveBeenCalledTimes(1);
            expect(pianoFallback.dispose).toHaveBeenCalledTimes(1);
            expect(harmonyFallback.dispose).toHaveBeenCalledTimes(1);
            expect(bass.dispose).toHaveBeenCalledTimes(1);
        });

        it('connects band bassLine to BassVoice on the bass channel and forwards volume/stop', () => {
            expect(drum.getChannelNode).toHaveBeenCalledWith('bass');
            expect(bassCtor).toHaveBeenCalledWith(ctx, drum.getChannelNode.mock.results.at(-1)!.value);

            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setHarmonyVolume(0.5);
            expect(bass.setVolume).toHaveBeenCalledWith(Math.pow(0.5, 0.35));

            scheduler.setPattern(makePattern({ timeSignature: [3, 4], subdivision: 12, steps: [] }));
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']], { segments: 3, indices: [0, 0, 1] });
            scheduler.setTempo(120); // 0.5 s per beat, 1.5 s per bar
            scheduler.start();
            run(scheduler, 1.45);

            // Bass attacks stay locked to beats 0, 1, 2 across the 2+1 split.
            const bassTimes = bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000);
            expect(bassTimes).toEqual([0, 0.5, 1]);
            // Beat 2 (G3 = 43) plays the fifth role (D2 = 38) instead of restarting on root.
            expect(bass.playNote.mock.calls.map(c => c[0])).toEqual([36, 36, 38]);
            expect(poly.playNote).not.toHaveBeenCalled();

            const pianoTimes = Array.from(new Set(piano.play.mock.calls.map(c => Math.round(((c[1] as number) - T0) * 1000) / 1000)));
            expect(pianoTimes).toEqual([0, 0.75, 1.25]);

            scheduler.stop();
            expect(bass.silence).toHaveBeenCalled();
        });

        it('keeps band_zamba 1+2 and band_bossa 2+2 aligned with the bar across chord changes and loop wrap', () => {
            // 1 + 2 in 3/4 at 120 BPM (0.5 s/beat, 1.5 s/bar), across 2 bars (loop wrap)
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(makePattern({ timeSignature: [3, 4], subdivision: 12, steps: [] }));
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['G3', 'B3', 'D4'], ['G3', 'B3', 'D4']], { segments: 3, indices: [0, 1, 1] });
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 2.85);

            expect(bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000))
                .toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
            expect(Array.from(new Set(piano.play.mock.calls.map(c => Math.round(((c[1] as number) - T0) * 1000) / 1000))))
                .toEqual([0, 0.75, 1.25, 1.5, 2.25, 2.75]);
            scheduler.stop();

            // 2 + 2 in 4/4 at 120 BPM (0.5 s/beat, 2.0 s/bar)
            bass.playNote.mockClear();
            piano.play.mockClear();
            const bossaT0 = ctx.currentTime + 0.05;
            scheduler.setAccompanimentStyle('band_bossa');
            scheduler.setPattern(makePattern({ timeSignature: [4, 4], subdivision: 16, steps: [] }));
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']]);
            scheduler.start();
            run(scheduler, 1.85);

            expect(bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - bossaT0) * 1000) / 1000))
                .toEqual([0, 0.75, 1, 1.75]);
            expect(Array.from(new Set(piano.play.mock.calls.map(c => Math.round(((c[1] as number) - bossaT0) * 1000) / 1000))))
                .toEqual([0, 0.75, 1.25, 1.5]);
        });

        it('falls back to neutral beat grid in Scheduler when band style meter mismatches, and passes real bar offsets across bar boundaries', () => {
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(makePattern({ timeSignature: [4, 4], subdivision: 16, steps: [] }));
            // Chord 0 lasts 3 beats in bar 1; chord 1 lasts beat 4 of bar 1 + beats 1-2 of bar 2.
            scheduler.setHarmonyProgression(
                [['C4'], ['C4'], ['C4'], ['G3'], ['G3'], ['G3']],
                { segments: 4, indices: [0, 0, 0, 1, 1, 1] },
            );
            scheduler.setTempo(120); // 0.5 s/beat
            scheduler.start();
            run(scheduler, 2.85);

            // Neutral pattern plays every beat: 0, 0.5, 1, 1.5, 2, 2.5
            expect(bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000))
                .toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
        });

        it('rebuilds the harmony grid synchronously on queued meter change without double-scheduling or resetting chord continuity', () => {
            const zamba = makePattern({ id: 'zamba', timeSignature: [3, 4], subdivision: 12, steps: [] });
            const bossa = makePattern({ id: 'bossa', timeSignature: [4, 4], subdivision: 16, steps: [], recommendedTempo: 120 });
            const sequence = [
                { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 },
                { degree: 'V', notes: ['G3', 'B3', 'D4'], durationUnits: 2 },
            ];

            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(zamba);
            scheduler.setHarmonySequence(sequence);
            scheduler.setTempo(120);
            scheduler.start();

            // Play bar 1 of zamba (1.5 s, chord I = C4).
            run(scheduler, 0.7);
            scheduler.setPattern(bossa); // queued for the next bar line (1.55 s)
            run(scheduler, 1.8); // enters bar 2 (4/4) before any React effect could run

            // No duplicate timestamps on bass: every attack has a unique time.
            const bassTimes = bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000);
            expect(new Set(bassTimes).size).toBe(bassTimes.length);

            // Bar 2 starts at 1.5 s on chord V (G3 -> bass 43) under the new 4/4 grid (no jump back to I).
            const bar2Bass = bass.playNote.mock.calls.filter(c => (c[2] as number) >= T0 + 1.49);
            expect(bar2Bass.length).toBeGreaterThan(0);
            expect(bar2Bass[0][0]).toBe(43);

            // Calling setHarmonySequence later with the same sequence (as React would) is a no-op.
            const callsBefore = bass.playNote.mock.calls.length;
            scheduler.setHarmonySequence(sequence);
            expect(bass.playNote.mock.calls.length).toBe(callsBefore);
        });

        it('preserves the loop slot when alternating 7/8 groupings at bar lines', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            const grouping223 = makePattern({ id: '7-8', timeSignature: [7, 8], grouping: [2, 2, 3], subdivision: 7, steps: [] });
            const grouping322 = { ...grouping223, grouping: [3, 2, 2] };
            const sequence = [
                { degree: 'A', notes: ['C4'], durationUnits: 1, pulses: 1 },
                { degree: 'B', notes: ['G4'], durationUnits: 1, pulses: 1 },
            ];

            scheduler.setPattern(grouping223);
            scheduler.setHarmonySequence(sequence);
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.6);

            scheduler.setPattern(grouping322);
            expect(scheduler.getQueuedPatternId()).toBe('7-8');
            run(scheduler, 1.4); // Apply grouping 3+2+2 at the bar line, preserving the loop slot at index 7.
            expect(scheduler.getQueuedPatternId()).toBeNull();

            scheduler.setPattern(grouping223);
            run(scheduler, 3.2); // Apply 2+2+3 at the next bar line and observe the following attacks.

            const calls = poly.playChord.mock.calls;
            const attacks = calls.map(call => ({
                time: Math.round(((call[2] as number) - 0.05) * 1000) / 1000,
                note: (call[0] as string[])[0],
            }));
            expect(attacks.slice(0, 9)).toEqual([
                { time: 0, note: 'C4' },
                { time: 0.5, note: 'G4' },
                { time: 1, note: 'C4' },
                { time: 1.75, note: 'G4' },
                { time: 2.5, note: 'C4' },
                { time: 3, note: 'G4' },
                { time: 3.5, note: 'C4' },
                { time: 4, note: 'G4' },
                { time: 4.5, note: 'C4' },
            ]);
            expect(attacks.map(attack => attack.time)).toEqual([...new Set(attacks.map(attack => attack.time))]);
            expect(events.some(event => event.pattern.grouping === grouping322.grouping)).toBe(true);
        });

        it('keeps accompaniment beats and offsets aligned to denominator units in irregular 7/8', () => {
            scheduler.setAccompanimentStyle('band_bossa');
            scheduler.setPattern(makePattern({
                timeSignature: [7, 8], grouping: [2, 2, 3], subdivision: 7, steps: [],
            }));
            scheduler.setHarmonySequence([
                { degree: 'A', notes: ['C4'], durationUnits: 1, pulses: 1 },
                { degree: 'B', notes: ['G4'], durationUnits: 1, pulses: 1 },
            ]);
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 1.7);

            expect(bass.playNote.mock.calls.map(call => Math.round(((call[2] as number) - 0.05) * 1000) / 1000))
                .toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]);
        });

        it('schedules harmony boundaries at exact theoretical times on non-divisible subdivisions (3/4 with 8 steps)', () => {
            const zamba8 = makePattern({ id: 'zamba8', timeSignature: [3, 4], subdivision: 8, steps: [] });
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(zamba8);
            scheduler.setHarmonyProgression(
                [['C4', 'E4', 'G4'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']],
                { segments: 3, indices: [0, 0, 1] },
            );
            scheduler.setTempo(120); // 1.5 s per bar, 0.5 s per beat
            scheduler.start();
            run(scheduler, 1.35);

            // Theoretical times from bar start: bass at 0, 0.5, 1.0 (NOT quantized to step 6 = 1.125).
            const bassTimes = bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000);
            expect(bassTimes).toEqual([0, 0.5, 1]);

            const pianoTimes = Array.from(new Set(piano.play.mock.calls.map(c => Math.round(((c[1] as number) - T0) * 1000) / 1000)));
            expect(pianoTimes).toEqual([0, 0.75, 1.25]);
        });

        it('publishes visual chordIndex at the real slot boundary for non-divisible subdivisions (3/4, 8 steps)', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(makePattern({ id: 'zamba8-vis', timeSignature: [3, 4], subdivision: 8, steps: [] }));
            scheduler.setHarmonyProgression(
                [['C4', 'E4', 'G4'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']],
                { segments: 3, indices: [0, 0, 1] },
            );
            scheduler.setTempo(120); // bar = 1.5 s, beat = 0.5 s, T0 = 0.05
            scheduler.start();

            // Step 5 starts at 0.9875 s, but slot 2 starts at 1.05 s.
            // At 1.00 s the visual chord must still be slot 1 (chordIndex = 1), NOT slot 2.
            run(scheduler, 1.00);
            expect(events.at(-1)?.chordIndex).toBe(1);

            // Once the clock crosses 1.05 s, visual chordIndex advances to 2.
            run(scheduler, 0.10);
            expect(events.at(-1)?.chordIndex).toBe(2);
        });

        it('publishes every visual chordIndex when multiple harmony slots fall inside one step (4/4, 2 steps, 4 segments)', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            scheduler.setAccompanimentStyle('pad');
            scheduler.setPattern(makePattern({ id: 'dense-vis', timeSignature: [4, 4], subdivision: 2, steps: [] }));
            scheduler.setHarmonyProgression(
                [['C4'], ['D4'], ['E4'], ['F4']],
                { segments: 4, indices: [0, 1, 2, 3] },
            );
            scheduler.setTempo(120); // bar = 2.0 s, beat = 0.5 s, T0 = 0.05
            scheduler.start();

            run(scheduler, 0.25); // before slot 1 (0.55 s)
            expect(events.at(-1)?.chordIndex).toBe(0);
            run(scheduler, 0.40); // at 0.65 s (after slot 1)
            expect(events.at(-1)?.chordIndex).toBe(1);
            run(scheduler, 0.50); // at 1.15 s (after slot 2 at 1.05 s)
            expect(events.at(-1)?.chordIndex).toBe(2);
            run(scheduler, 0.50); // at 1.65 s (after slot 3 at 1.55 s)
            expect(events.at(-1)?.chordIndex).toBe(3);
        });

        it('finishCycle waits for the last attack on non-divisible subdivisions (3/4, 8 steps)', () => {
            const stopped = vi.fn();
            scheduler.setOnStopped(stopped);
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(makePattern({ id: 'zamba8-finish', timeSignature: [3, 4], subdivision: 8, steps: [] }));
            scheduler.setHarmonyProgression(
                [['C4', 'E4', 'G4'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4']],
                { segments: 3, indices: [0, 0, 1] },
            );
            scheduler.setTempo(120); // bar = 1.5 s, T0 = 0.05, bar end = 1.55
            scheduler.start();

            run(scheduler, 0.5);
            scheduler.finishCycle();

            // At 1.35 s (after step 6 at 1.175 s and piano upbeat at 1.30 s), it must still be playing.
            run(scheduler, 0.85);
            expect(stopped).not.toHaveBeenCalled();
            expect(scheduler.getIsPlaying()).toBe(true);
            const pianoTimes = Array.from(new Set(piano.play.mock.calls.map(c => Math.round(((c[1] as number) - T0) * 1000) / 1000)));
            expect(pianoTimes).toEqual([0, 0.75, 1.25]);

            // At 1.60 s (past bar end 1.55 s), it stops cleanly without attacking bar 2.
            run(scheduler, 0.25);
            expect(stopped).toHaveBeenCalledWith('cycle_finished');
            expect(scheduler.getIsPlaying()).toBe(false);
            expect(bass.playNote).toHaveBeenCalledTimes(3);
        });

        it('finishCycle closes at 1.55 s even when a meter change is queued on the exact end of the progression', () => {
            const stopped = vi.fn();
            scheduler.setOnStopped(stopped);
            const zamba8 = makePattern({ id: 'zamba8-close', timeSignature: [3, 4], subdivision: 8, steps: [] });
            const bossa = makePattern({ id: 'bossa-queued', timeSignature: [4, 4], subdivision: 16, steps: [], recommendedTempo: 120 });
            const sequence = [{ degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 }];

            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(zamba8);
            scheduler.setHarmonySequence(sequence);
            scheduler.setTempo(120); // bar = 1.5 s, T0 = 0.05, cycle end = 1.55
            scheduler.start();

            run(scheduler, 0.5);
            scheduler.finishCycle();
            scheduler.setPattern(bossa);

            // At 1.605 s (past 1.55 s), playback must already be stopped with zero bossa bar-2 attacks.
            run(scheduler, 1.105);
            expect(stopped).toHaveBeenCalledTimes(1);
            expect(stopped).toHaveBeenCalledWith('cycle_finished');
            expect(scheduler.getIsPlaying()).toBe(false);
            const bassTimes = bass.playNote.mock.calls.map(c => Math.round(((c[2] as number) - T0) * 1000) / 1000);
            expect(bassTimes).toEqual([0, 0.5, 1]);
        });

        it('keeps future harmony slots inside a missed long step while still skipping overdue slots', () => {
            const events: PlaybackEvent[] = [];
            scheduler.setOnPlaybackUpdate(e => events.push(e));
            const zamba2 = makePattern({ id: 'zamba2-stall', timeSignature: [3, 4], subdivision: 2, steps: [] });
            const sequence = [
                { degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2, pulses: 2 },
                { degree: 'V', notes: ['G3', 'B3', 'D4'], durationUnits: 2, pulses: 1 },
            ];

            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setPattern(zamba2);
            scheduler.setHarmonySequence(sequence);
            scheduler.setTempo(120); // bar = 1.5 s, step = 0.75 s, T0 = 0.05, slot 2 at 1.05
            scheduler.start();

            // Schedule step 0 (0.05 s -> bass 0.05 and 0.55).
            (scheduler as unknown as { scheduler: () => void }).scheduler();
            // Resume at 0.90 s: step 1 (0.80 s) is missed, but slot 2 (1.05 s) is still 150 ms in the future.
            ctx.currentTime = 0.90;
            (scheduler as unknown as { scheduler: () => void }).scheduler();

            const bassTimes = bass.playNote.mock.calls.map(c => Math.round((c[2] as number) * 1000) / 1000);
            expect(bassTimes).toEqual([0.05, 0.55, 1.05]);

            // Visual event for the future slot (1.05 s) is preserved and fires when the clock passes 1.05 s.
            run(scheduler, 0.20);
            expect(events.at(-1)?.chordIndex).toBe(2);

            // Negative control: if the clock jumps past 1.05 s + lateTolerance (e.g. 1.15 s), slot 2 is skipped.
            const s2 = new Scheduler();
            bass.playNote.mockClear();
            s2.setAccompanimentStyle('band_zamba');
            s2.setPattern(zamba2);
            s2.setHarmonySequence(sequence);
            s2.setTempo(120);
            ctx.currentTime = 0;
            s2.start();
            (s2 as unknown as { scheduler: () => void }).scheduler();
            ctx.currentTime = 1.15;
            (s2 as unknown as { scheduler: () => void }).scheduler();
            const overdueTimes = bass.playNote.mock.calls.map(c => Math.round((c[2] as number) * 1000) / 1000);
            expect(overdueTimes).toEqual([0.05, 0.55]);
            s2.dispose();
        });

        it('cancels active and pending bass, harmony piano, and harmony fallback when leaving a band style without cutting live piano or melody', () => {
            scheduler.setAccompanimentStyle('band_bossa');
            scheduler.setHarmonyVolume(0.5);
            scheduler.setPattern(makePattern({ timeSignature: [4, 4], subdivision: 16, steps: [] }));
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 0.2);
            expect(scheduler.getIsPlaying()).toBe(true);
            expect(bass.playNote).toHaveBeenCalled();

            // Verify fallback routing isolates harmony, live keys and recorded melody.
            pianoFallbackVoice!(60, 0.5, 0.7, 0.4, 'harmony');
            pianoFallbackVoice!(64, 0.5, 0.7, 0.4, 'live');
            pianoFallbackVoice!(67, 0.5, 0.7, 0.4, 'melody');
            expect(harmonyFallback.playNote).toHaveBeenCalledWith('C4', 0.4, 0.5, 0.7);
            expect(harmonyFallback.setVolume).toHaveBeenCalledWith(Math.pow(0.5, 0.35));
            expect(pianoFallback.playNote).toHaveBeenCalledWith('E4', 0.4, 0.5, 0.7);
            expect(melodyFallback.playNote).toHaveBeenCalledWith('G4', 0.4, 0.5, 0.7);

            bass.silence.mockClear();
            piano.silence.mockClear();
            harmonyFallback.silence.mockClear();
            pianoFallback.silence.mockClear();
            melodyFallback.silence.mockClear();
            poly.playChord.mockClear();
            bass.playNote.mockClear();

            scheduler.setAccompanimentStyle('pad');

            // Transport stays running while only accompaniment voices are canceled.
            expect(scheduler.getIsPlaying()).toBe(true);
            expect(bass.silence).toHaveBeenCalledTimes(1);
            expect(piano.silence).toHaveBeenCalledTimes(1);
            expect(piano.silence).toHaveBeenCalledWith(['harmony']);
            expect(harmonyFallback.silence).toHaveBeenCalledTimes(1);
            expect(pianoFallback.silence).not.toHaveBeenCalled();
            expect(melodyFallback.silence).not.toHaveBeenCalled();

            // Subsequent segments play on polySynth (not bass or piano).
            run(scheduler, 1.0);
            expect(poly.playChord).toHaveBeenCalled();
            expect(bass.playNote).not.toHaveBeenCalled();
        });

        it('falls back to the synth voice with note names', () => {
            // The sampler routes each fallback bus through its own voice on the piano strip.
            expect(typeof pianoFallbackVoice).toBe('function');
            expect(piano.connect).toHaveBeenCalled();
            expect(pianoFallback.connect).toHaveBeenCalled();
            expect(melodyFallback.connect).toHaveBeenCalled();
            expect(drum.getChannelNode).toHaveBeenCalledWith('piano');
            pianoFallbackVoice!(61, 1.5, 0.6, 0.4);
            expect(pianoFallback.playNote).toHaveBeenCalledWith('C#4', 0.4, 1.5, 0.6);
            pianoFallbackVoice!(67, 1.5, 0.6, 0.4, 'melody');
            expect(melodyFallback.playNote).toHaveBeenCalledWith('G4', 0.4, 1.5, 0.6);
        });

        it('preserves user tempo when editing meter of the active pattern', () => {
            scheduler.setPattern(makePattern({ id: 'rock', recommendedTempo: 110, timeSignature: [4, 4], subdivision: 4 }));
            scheduler.setTempo(140);
            scheduler.start();
            // Same id, different subdivision -> queued for next bar, must NOT reset tempo to recommendedTempo.
            scheduler.setPattern(makePattern({ id: 'rock', recommendedTempo: 110, timeSignature: [4, 4], subdivision: 8 }));
            run(scheduler, 2.0);
            expect(scheduler.getTempo()).toBe(140);
        });

        it('clamps resistance trainer cooldown at MIN_BPM', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.configureTrainer({ active: true, startBpm: 30, targetBpm: 30, barsPerStep: 1, bpmIncrement: 5, mode: 'resistance_loop' });
            scheduler.start();
            // 6 bars at 30 BPM (8 s/bar) triggers resistance hold cooldown
            run(scheduler, 50);
            expect(scheduler.getTempo()).toBeGreaterThanOrEqual(30);
        });
    });

    describe('performance settings (reproducible variation)', () => {
        const groovePattern = () => makePattern({
            subdivision: 8,
            steps: [
                { step: 1, instrument: 'kick', velocity: 0.9 },
                { step: 3, instrument: 'hihat', velocity: 0.6 },
                { step: 5, instrument: 'snare', velocity: 0.8 },
                { step: 7, instrument: 'hihat', velocity: 0.6 },
            ],
        });

        it('passes a fixed seed to DrumSynthesizer on start and updates observable playback when changed', () => {
            const captureBar = () => {
                drum.play.mockClear();
                run(scheduler, 2.0);
                return drum.play.mock.calls
                    .filter(c => c[0] !== 'click')
                    .map(c => ({ inst: c[0] as string, vel: Number((c[2] as number).toFixed(6)) }));
            };

            scheduler.setPattern(groovePattern());
            scheduler.setTempo(120);
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 1234, humanizeMs: 15, variation: 70 });
            expect(drum.setPerformanceSeed).toHaveBeenCalledWith(1234);

            drum.setPerformanceSeed.mockClear();
            scheduler.start();
            expect(drum.setPerformanceSeed).toHaveBeenCalledWith(1234);
            const runWith1234 = captureBar();

            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 5678, humanizeMs: 15, variation: 70 });
            expect(drum.setPerformanceSeed).toHaveBeenCalledWith(5678);
            const runWith5678 = captureBar();

            expect(runWith1234.length).toBeGreaterThan(0);
            expect(runWith5678).not.toEqual(runWith1234);
        });

        it('reproduces identical drum timings and velocities across restarts with the same seed', () => {
            const settings = {
                ...DEFAULT_PERFORMANCE,
                seed: 4242,
                humanizeMs: 18,
                variation: 60,
            };

            const recordRun = () => {
                drum.play.mockClear();
                ctx.currentTime = 0;
                scheduler.setPattern(groovePattern());
                scheduler.setTempo(120);
                scheduler.setPerformance(settings);
                scheduler.start();
                run(scheduler, 8.0);
                scheduler.stop();
                return drum.play.mock.calls.map(c => ({
                    inst: c[0] as string,
                    time: Number((c[1] as number).toFixed(9)),
                    velocity: Number((c[2] as number).toFixed(9)),
                }));
            };

            const first = recordRun();
            const second = recordRun();
            expect(first.length).toBeGreaterThan(16);
            expect(second).toEqual(first);
        });

        it('produces different drum timings and velocities for different seeds', () => {
            const recordRun = (seed: number) => {
                drum.play.mockClear();
                ctx.currentTime = 0;
                scheduler.setPattern(groovePattern());
                scheduler.setTempo(120);
                scheduler.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    seed,
                    humanizeMs: 20,
                    variation: 70,
                });
                scheduler.start();
                run(scheduler, 8.0);
                scheduler.stop();
                return drum.play.mock.calls
                    .filter(c => c[0] !== 'click')
                    .map(c => ({ time: Number((c[1] as number).toFixed(6)), velocity: Number((c[2] as number).toFixed(6)) }));
            };

            expect(recordRun(101)).not.toEqual(recordRun(202));
        });

        it('picks a fresh seed on start when seed is null', () => {
            scheduler.setPattern(groovePattern());
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: null });
            drum.setPerformanceSeed.mockClear();

            const spy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.9);
            try {
                scheduler.start();
                scheduler.stop();
                scheduler.start();
                scheduler.stop();
            } finally {
                spy.mockRestore();
            }

            expect(drum.setPerformanceSeed).toHaveBeenCalledTimes(2);
            expect(drum.setPerformanceSeed.mock.calls[0][0]).not.toBe(drum.setPerformanceSeed.mock.calls[1][0]);
        });

        it('clamps out-of-range humanizeMs and variation via setPerformance and setHumanize', () => {
            scheduler.setPattern(makePattern({ subdivision: 4 }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                seed: 7,
                humanizeMs: 500,
                variation: 300,
            });
            scheduler.start();
            run(scheduler, 4.0);

            const clicks = playsOf('click').filter(c => c.velocity === 1);
            const kicks = playsOf('kick');
            expect(kicks.length).toBe(clicks.length);
            kicks.forEach((kick, i) => {
                // Max clamped humanizeMs is 30 ms => +-15 ms around the downbeat click.
                expect(Math.abs(kick.time - clicks[i].time)).toBeLessThanOrEqual(0.015 + 1e-9);
                // Max clamped variation is 100 => +-25% around base velocity 1 (within 0..1.5).
                expect(kick.velocity).toBeGreaterThanOrEqual(0.75 - 1e-9);
                expect(kick.velocity).toBeLessThanOrEqual(1.25 + 1e-9);
            });

            drum.play.mockClear();
            ctx.currentTime = 0;
            scheduler.stop();
            scheduler.setHumanize(120);
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [{ step: 2, instrument: 'kick', velocity: 1 }] }));
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 7, humanizeMs: 120 });
            scheduler.start();
            run(scheduler, 0.8);
            const firstKick = playsOf('kick')[0];
            const secondClick = playsOf('click')[1];
            expect(Math.abs(firstKick.time - secondClick.time)).toBeLessThanOrEqual(0.015 + 1e-9);
            expect(firstKick.time).not.toBeCloseTo(secondClick.time, 5);
        });

        it('never anticipates step 0 before the bar downbeat', () => {
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [{ step: 1, instrument: 'kick', velocity: 1 }],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 123, humanizeMs: 30 });
            scheduler.start();
            run(scheduler, 8.0);

            const clicks = playsOf('click').filter(c => c.velocity === 1);
            const kicks = playsOf('kick');
            expect(kicks.length).toBe(clicks.length);
            kicks.forEach((kick, i) => {
                expect(kick.time).toBeGreaterThanOrEqual(clicks[i].time - 1e-9);
            });
        });

        it('never pushes the last hit into the next bar or a silenced bar (96 steps, 300 BPM)', () => {
            scheduler.setPattern(makePattern({
                subdivision: 96,
                steps: [
                    { step: 1, instrument: 'snare', velocity: 0.8 },
                    { step: 96, instrument: 'kick', velocity: 0.9 },
                ],
            }));
            scheduler.setTempo(300);
            scheduler.setSilenceMode(true, 0.5);
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 31, humanizeMs: 30 });
            scheduler.start();
            run(scheduler, 1.8); // bar 0: 0.05..0.85, bar 1: 0.85..1.65 (silenced for seed 31)

            const bar0Kicks = playsOf('kick').filter(k => k.time < 0.9);
            expect(bar0Kicks.length).toBe(1);
            // Must stay strictly inside bar 0 (< 0.85 s).
            expect(bar0Kicks[0].time).toBeLessThan(0.85);
            expect(bar0Kicks[0].time).toBeGreaterThanOrEqual(0.05);
        });

        it('discards overdue percussion when a stall recovers past the bar end (0.855 s) without affecting recovery inside the bar or counters', () => {
            const pattern = makePattern({
                subdivision: 96,
                steps: [
                    { step: 1, instrument: 'snare', velocity: 0.5 },
                    { step: 96, instrument: 'kick', velocity: 0.5 },
                ],
            });
            const runWithRecoveryAt = (recoverAt: number) => {
                drum.play.mockClear();
                ctx.currentTime = 0;
                const local = new Scheduler();
                local.setPattern(pattern);
                local.setTempo(300);
                local.setSilenceMode(true, 0.5);
                local.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 31, humanizeMs: 30 });
                local.start();
                run(local, 0.73, 0.005);
                ctx.currentTime = recoverAt;
                (local as unknown as { scheduler: () => void }).scheduler();
                run(local, 1.6 - recoverAt, 0.005);
                const stats = local.getPracticeStats();
                local.stop();
                local.dispose();
                return {
                    kicks: playsOf('kick'),
                    snares: playsOf('snare'),
                    clicks: playsOf('click'),
                    stats,
                };
            };

            const pastBarEnd = runWithRecoveryAt(0.855);
            expect(pastBarEnd.kicks.filter(k => k.time < 0.9)).toHaveLength(0);
            expect(pastBarEnd.snares.filter(s => s.time >= 0.85 && s.time < 1.6)).toHaveLength(0);
            expect(pastBarEnd.stats.totalBars).toBeGreaterThanOrEqual(2);
            expect(pastBarEnd.clicks[0].time).toBeCloseTo(0.05, 6);

            const withinBar = runWithRecoveryAt(0.848);
            const recoveredKick = withinBar.kicks.filter(k => k.time < 0.9);
            expect(recoveredKick).toHaveLength(1);
            expect(recoveredKick[0].time).toBeGreaterThanOrEqual(0.848 - 1e-9);
            expect(recoveredKick[0].time).toBeLessThan(0.85);
        });

        it('preserves proportional variation within 0..1.5 velocity bounds at extreme dynamics', () => {
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [
                    { step: 1, instrument: 'kick', velocity: 1.5 },
                    { step: 2, instrument: 'snare', velocity: 0.01 },
                ],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({ ...DEFAULT_PERFORMANCE, seed: 31, humanizeMs: 0, variation: 5 });
            scheduler.start();
            run(scheduler, 8.0);

            const kicks = playsOf('kick');
            const snares = playsOf('snare');
            expect(kicks.length).toBeGreaterThanOrEqual(3);
            expect(snares.length).toBeGreaterThanOrEqual(3);
            // At variation = 5, spread is +-1.25%.
            for (const kick of kicks) {
                expect(kick.velocity).toBeGreaterThanOrEqual(1.5 * 0.9875 - 1e-9);
                expect(kick.velocity).toBeLessThanOrEqual(1.5 + 1e-9);
            }
            for (const snare of snares) {
                expect(snare.velocity).toBeGreaterThanOrEqual(0.01 * 0.9875 - 1e-9);
                expect(snare.velocity).toBeLessThanOrEqual(0.01 * 1.0125 + 1e-9);
            }
        });

        it('keeps automatic-seed silence bars independent of humanize and variation', () => {
            const runAutoSeed = (humanizeMs: number, variation: number) => {
                drum.play.mockClear();
                ctx.currentTime = 0;
                const local = new Scheduler();
                local.setPattern(makePattern({
                    subdivision: 4,
                    steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }],
                }));
                local.setTempo(120);
                local.setSilenceMode(true, 0.5);
                local.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    seed: null,
                    humanizeMs,
                    variation,
                });
                const spy = vi.spyOn(Math, 'random').mockReturnValue(0.652084);
                try {
                    local.start();
                    run(local, 28.0); // 14 bars
                } finally {
                    spy.mockRestore();
                    local.stop();
                    local.dispose();
                }
                const activeBars = new Set<number>();
                playsOf('click').forEach(c => {
                    activeBars.add(Math.floor((c.time - 0.05 + 1e-6) / 2.0));
                });
                return Array.from(activeBars).sort((a, b) => a - b);
            };

            const baseline = runAutoSeed(0, 0);
            const varied = runAutoSeed(30, 100);
            expect(baseline.length).toBeGreaterThan(0);
            expect(baseline.length).toBeLessThan(14);
            expect(varied).toEqual(baseline);
        });

        it('keeps the guide click exact with zero drift across many bars and tempo changes', () => {
            scheduler.setPattern(groovePattern());
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                seed: 999,
                humanizeMs: 30,
                density: 'full',
                articulation: 'short',
                variation: 100,
            });
            scheduler.start();

            // 32 bars at 120 BPM (64 s), switch to 150 BPM, 32 more bars (51.2 s)
            run(scheduler, 64.0);
            const midClicks = playsOf('click').length;
            expect(midClicks).toBeGreaterThanOrEqual(120);

            scheduler.setTempo(150);
            run(scheduler, 51.2);
            const allClicks = playsOf('click');
            expect(allClicks.length).toBeGreaterThanOrEqual(240);

            // Check click velocity is never affected by variation
            for (const c of allClicks) {
                expect([1, 0.7]).toContain(c.velocity);
            }
            // Check every interval before the tempo change is strictly 0.5 s
            for (let i = 1; i < midClicks - 1; i++) {
                expect(allClicks[i].time - allClicks[i - 1].time).toBeCloseTo(0.5, 9);
            }
            // Check every interval well after the tempo change is strictly 0.4 s
            for (let i = midClicks + 2; i < allClicks.length; i++) {
                expect(allClicks[i].time - allClicks[i - 1].time).toBeCloseTo(0.4, 9);
            }
        });

        it('keeps practice silence decisions independent of density and variation', () => {
            const runSilencePattern = (density: 'light' | 'normal' | 'full', variation: number) => {
                drum.play.mockClear();
                ctx.currentTime = 0;
                scheduler.setPattern(makePattern({ subdivision: 4, steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }] }));
                scheduler.setTempo(120);
                scheduler.setSilenceMode(true, 0.5);
                scheduler.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    seed: 777,
                    humanizeMs: 0,
                    density,
                    articulation: 'normal',
                    variation,
                });
                scheduler.start();
                run(scheduler, 32.0); // 16 bars
                scheduler.stop();
                return playsOf('click').map(c => Math.floor((c.time - 0.05 + 1e-6) / 2.0));
            };

            const a = runSilencePattern('light', 0);
            const b = runSilencePattern('full', 100);
            expect(a.length).toBeGreaterThan(0);
            expect(a.length).toBeLessThan(64);
            expect(b).toEqual(a);
        });

        it('passes performance, barIndex and performanceSeed to buildPianoSegment', () => {
            const spy = vi.spyOn(pianoAccompaniment, 'buildPianoSegment');
            const settings = {
                ...DEFAULT_PERFORMANCE,
                seed: 31415,
                density: 'light' as const,
                articulation: 'short' as const,
                variation: 40,
            };
            try {
                scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
                scheduler.setAccompanimentStyle('piano');
                scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
                scheduler.setTempo(120);
                scheduler.setPerformance(settings);
                scheduler.start();
                run(scheduler, 4.1);

                expect(spy).toHaveBeenCalled();
                const firstCall = spy.mock.calls[0][1];
                expect(firstCall.performance).toEqual(settings);
                expect(firstCall.barIndex).toBe(0);
                expect(firstCall.performanceSeed).toBe(31415);

                const barIndices = spy.mock.calls.map(c => c[1].barIndex);
                expect(barIndices).toContain(1);
                expect(barIndices).toContain(2);
            } finally {
                spy.mockRestore();
            }
        });
    });

    describe('arrangement cues integration', () => {
        it('plays intro bar with percussion and click only while advancing harmony to bar 1', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['F4', 'A4', 'C5'], ['G4', 'B4', 'D5'], ['C4', 'E4', 'G4']]);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }] }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: true, breakEvery: 0, ending: false },
            });
            scheduler.start();
            run(scheduler, 3.1); // bar 0: 0.05..2.05 (intro), bar 1 starts at 2.05

            // Bar 0 has percussion + click, zero chords.
            expect(playsOf('kick').filter(k => k.time < 2.0)).toHaveLength(1);
            expect(playsOf('click').filter(c => c.time < 2.0)).toHaveLength(4);
            expect(poly.playChord.mock.calls.filter(c => (c[2] as number) < 2.0)).toHaveLength(0);

            // Bar 1 plays the 3rd chord (index 2, since bar 0 had 2 half-bar segments).
            const bar1Chords = poly.playChord.mock.calls.filter(c => (c[2] as number) >= 2.0);
            expect(bar1Chords.length).toBeGreaterThanOrEqual(1);
            expect(bar1Chords[0][0]).toEqual(['G4', 'B4', 'D5']);
        });

        it('mutes percussion and pre-scheduled bass/piano attacks on break beat 4 in 4/4 while keeping click and user melody', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.setAccompanimentStyle('piano');
            scheduler.setMelody({
                bars: 1,
                subdivision: 4,
                notes: [{ step: 3, midi: 76, velocity: 0.8, length: 1 }],
            });
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [
                    { step: 1, instrument: 'kick', velocity: 0.8 },
                    { step: 2, instrument: 'snare', velocity: 0.7 },
                    { step: 3, instrument: 'kick', velocity: 0.8 },
                    { step: 4, instrument: 'snare', velocity: 0.7 },
                ],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 8.1); // bars 0..3; bar 3 runs 6.05..8.05, break beat 4 = 7.55..8.05

            // Click stays exact on all 4 beats of bar 3.
            const bar3Clicks = playsOf('click').filter(c => c.time >= 6.0 && c.time < 8.0);
            expect(bar3Clicks).toHaveLength(4);

            // Drums are muted on beat 4 (7.55 s) of bar 3.
            expect(playsOf('snare').filter(s => s.time >= 7.5 && s.time < 8.0)).toHaveLength(0);
            expect(playsOf('kick').filter(k => k.time >= 6.0 && k.time < 7.5)).toHaveLength(2);

            // Harmony piano has no new attack at or after 7.55 s in bar 3.
            const bar3BreakPiano = piano.play.mock.calls.filter(
                c => c[4] === 'harmony' && (c[1] as number) >= 7.5 && (c[1] as number) < 8.0,
            );
            expect(bar3BreakPiano).toHaveLength(0);

            // User melody on beat 4 is never muted.
            const bar3Melody = piano.play.mock.calls.filter(
                c => c[4] === 'melody' && (c[1] as number) >= 7.5 && (c[1] as number) < 8.0,
            );
            expect(bar3Melody.length).toBeGreaterThanOrEqual(1);
        });

        it('mutes the second dotted-quarter group on break bars in compound 6/8', () => {
            scheduler.setPattern(makePattern({
                timeSignature: [6, 8],
                subdivision: 6,
                steps: [
                    { step: 1, instrument: 'bombo_leguero', velocity: 0.9 },
                    { step: 2, instrument: 'hihat', velocity: 0.5 },
                    { step: 3, instrument: 'hihat', velocity: 0.5 },
                    { step: 4, instrument: 'bombo_leguero', velocity: 0.8 },
                    { step: 5, instrument: 'hihat', velocity: 0.5 },
                    { step: 6, instrument: 'hihat', velocity: 0.5 },
                ],
            }));
            scheduler.setTempo(120); // 6/8 bar = 1.5 s (group 1: 0..0.75, group 2: 0.75..1.5)
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 6.1); // bar 3 runs 4.55..6.05; break starts at 5.30

            expect(playsOf('click').filter(c => c.time >= 4.5 && c.time < 6.0)).toHaveLength(6);
            expect(playsOf('bombo_leguero').filter(b => b.time >= 4.5 && b.time < 5.29)).toHaveLength(1);
            expect(playsOf('bombo_leguero').filter(b => b.time >= 5.29 && b.time < 6.0)).toHaveLength(0);
            expect(playsOf('hihat').filter(h => h.time >= 5.29 && h.time < 6.0)).toHaveLength(0);
        });

        it('uses the configured final 7/8 group boundary for a break cue', () => {
            scheduler.setPattern(makePattern({
                timeSignature: [7, 8],
                grouping: [3, 2, 2],
                subdivision: 7,
                steps: Array.from({ length: 7 }, (_, index) => ({
                    step: index + 1,
                    instrument: 'kick' as const,
                    velocity: 0.8,
                })),
            }));
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 7.1);

            const clicks = playsOf('click');
            const fourthBarClicks = clicks.slice(21, 28);
            expect(fourthBarClicks).toHaveLength(7);
            const fourthBarStart = fourthBarClicks[0].time;
            const fourthBarKicks = playsOf('kick').filter(k =>
                k.time >= fourthBarStart - 1e-9 && k.time < fourthBarStart + 1.75 - 1e-9,
            );
            expect(fourthBarKicks).toHaveLength(5);
            expect(fourthBarKicks.at(-1)?.time).toBeCloseTo(fourthBarStart + 1.0, 6);
            expect(fourthBarClicks.map(c => c.velocity)).toEqual([1, 0.45, 0.45, 0.7, 0.45, 0.7, 0.45]);
        });

        it('plays only the first musical group on the final bar when ending is enabled and finishCycle is called', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['D4', 'F4', 'A4'], ['E4', 'G4', 'B4'], ['F4', 'A4', 'C5']]);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [
                    { step: 1, instrument: 'kick', velocity: 0.9 },
                    { step: 2, instrument: 'snare', velocity: 0.7 },
                    { step: 3, instrument: 'kick', velocity: 0.8 },
                    { step: 4, instrument: 'snare', velocity: 0.7 },
                ],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 0, ending: true },
            });
            scheduler.start();
            run(scheduler, 0.2); // inside bar 0
            scheduler.finishCycle();
            run(scheduler, 4.2); // bar 0 plays normally (0.05..2.05), bar 1 is final (2.05..4.05)

            // Bar 0 plays all drum hits normally.
            expect(playsOf('kick').filter(k => k.time < 2.0)).toHaveLength(2);
            expect(playsOf('snare').filter(s => s.time < 2.0)).toHaveLength(2);

            // Bar 1 is the final bar: beat 1 plays, beats 2..4 are muted for drums and click stays exact.
            expect(playsOf('kick').filter(k => k.time >= 2.0 && k.time < 4.0)).toHaveLength(1);
            expect(playsOf('snare').filter(s => s.time >= 2.0 && s.time < 4.0)).toHaveLength(0);
            expect(playsOf('click').filter(c => c.time >= 2.0 && c.time < 4.0)).toHaveLength(4);
            // The chord at bar 1 downbeat (2.05 s) keeps original duration (1.0 s) and passes clipped 7th arg (0.5 s).
            const bar1Chords = poly.playChord.mock.calls.filter(c => (c[2] as number) >= 2.0);
            expect(bar1Chords).toHaveLength(1);
            expect(bar1Chords[0][1]).toBeCloseTo(1.0, 6);
            expect(bar1Chords[0][6]).toBeCloseTo(0.5, 6);
            // Percussion cut is scheduled once for the final bar tail (2.55..4.05 s).
            expect(drum.schedulePercussionCut).toHaveBeenCalledTimes(1);
            expect(drum.schedulePercussionCut.mock.calls[0][0]).toBeCloseTo(2.55, 6);
            expect(drum.schedulePercussionCut.mock.calls[0][1]).toBeCloseTo(4.05, 6);
            expect(scheduler.getIsPlaying()).toBe(false);
        });

        it('does not apply a partial ending cut when finishCycle is requested mid-bar', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['G4', 'B4', 'D5']]);
            scheduler.setAccompanimentStyle('band_bossa');
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [
                    { step: 1, instrument: 'kick', velocity: 0.9 },
                    { step: 2, instrument: 'snare', velocity: 0.7 },
                    { step: 3, instrument: 'kick', velocity: 0.8 },
                    { step: 4, instrument: 'snare', velocity: 0.7 },
                ],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 0, ending: true },
            });
            scheduler.start();
            run(scheduler, 0.35); // mid bar 0 (after beat 1 at 0.05 s already scheduled)
            scheduler.finishCycle();
            run(scheduler, 1.9); // finishes bar 0 cleanly at 2.05 s

            // Bar 0 finishes consistently with no partial ending cut on percussion or accompaniment.
            expect(playsOf('kick').filter(k => k.time < 2.0)).toHaveLength(2);
            expect(playsOf('snare').filter(s => s.time < 2.0)).toHaveLength(2);
            expect(drum.schedulePercussionCut).not.toHaveBeenCalled();
            expect(scheduler.getIsPlaying()).toBe(false);
        });

        it('keeps original segmentDuration and passes 7th effectiveDuration arg only when a break clips polySynth', () => {
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4']]);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setPattern(makePattern({
                timeSignature: [4, 4],
                subdivision: 4,
                steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 8.1); // bars 0..3; bar 3 break starts at 7.55 s

            // Bar 0..2 chords use original 6-arg signature (no 7th effectiveDuration arg).
            const earlyChords = poly.playChord.mock.calls.filter(c => (c[2] as number) < 6.0);
            expect(earlyChords.length).toBeGreaterThan(0);
            earlyChords.forEach(call => expect(call).toHaveLength(6));

            // Bar 3 slot at 7.05 s keeps duration 1.0 s (arg 2) and passes clipped 0.5 s (arg 7).
            const bar3Clipped = poly.playChord.mock.calls.find(c => Math.abs((c[2] as number) - 7.05) < 1e-6);
            expect(bar3Clipped).toBeDefined();
            expect(bar3Clipped![1]).toBeCloseTo(1.0, 6);
            expect(bar3Clipped![6]).toBeCloseTo(0.5, 6);

            // Percussion cut scheduled once for bar 3 break (7.55..8.05 s).
            expect(drum.schedulePercussionCut).toHaveBeenCalledTimes(1);
            expect(drum.schedulePercussionCut.mock.calls[0][0]).toBeCloseTo(7.55, 6);
            expect(drum.schedulePercussionCut.mock.calls[0][1]).toBeCloseTo(8.05, 6);
        });

        it('ignores arrangement cues while a folk form is active', () => {
            scheduler.configureFormas(true, 'Chacarera Simple', 2);
            scheduler.setHarmonyProgression([['A3', 'C4', 'E4']]);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [{ step: 4, instrument: 'snare', velocity: 0.7 }],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: true, breakEvery: 4, ending: true },
            });
            scheduler.start();
            run(scheduler, 8.2); // bars 0..3 (Precuenta = 2 bars, Intro = 2 bars)

            // Bar 3 (end of Intro) still plays snare on beat 4 (break cue ignored in formas).
            expect(playsOf('snare').filter(s => s.time >= 7.5 && s.time < 8.0)).toHaveLength(1);
        });

        it('mutes a drum hit pushed by humanize into the break zone', () => {
            scheduler.setPattern(makePattern({
                subdivision: 16,
                // Step 12 sits just before beat 4 (1.50 s); positive jitter pushes it into the break.
                steps: [{ step: 12, instrument: 'snare', velocity: 0.8 }],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                seed: 31,
                humanizeMs: 30,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 8.1);

            const bar3BreakSnares = playsOf('snare').filter(s => s.time >= 7.55 && s.time < 8.05);
            expect(bar3BreakSnares).toHaveLength(0);
        });

        it('defers acceleration (120 -> 240) and deceleration (120 -> 60) during a cut bar without shifting the boundary or losing next-bar hits', () => {
            const runDeferredTempo = (nextBpm: number, nextBeatSeconds: number) => {
                drum.play.mockClear();
                drum.schedulePercussionCut.mockClear();
                poly.playChord.mockClear();
                ctx.currentTime = 0;
                const events: PlaybackEvent[] = [];
                const local = new Scheduler();
                local.setOnPlaybackUpdate(e => events.push(e));
                local.setHarmonyProgression([['C4', 'E4', 'G4']]);
                local.setAccompanimentStyle('pad');
                local.setPattern(makePattern({
                    subdivision: 4,
                    steps: [
                        { step: 1, instrument: 'kick', velocity: 0.9 },
                        { step: 2, instrument: 'kick', velocity: 0.8 },
                        { step: 3, instrument: 'kick', velocity: 0.8 },
                        { step: 4, instrument: 'kick', velocity: 0.8 },
                    ],
                }));
                local.setTempo(120);
                local.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    cues: { intro: false, breakEvery: 4, ending: false },
                });
                local.start();
                run(local, 6.4); // inside bar 3 (6.05..8.05 s, cut scheduled at 7.55..8.05 s)
                local.setTempo(nextBpm);
                expect(local.getTempo()).toBe(120);
                run(local, 3.0);
                local.stop();
                local.dispose();

                // Bar 3 cut window stays strictly 7.55..8.05 s.
                expect(drum.schedulePercussionCut).toHaveBeenCalledTimes(1);
                expect(drum.schedulePercussionCut.mock.calls[0][0]).toBeCloseTo(7.55, 6);
                expect(drum.schedulePercussionCut.mock.calls[0][1]).toBeCloseTo(8.05, 6);

                // Bar 4 starts at EXACTLY 8.05 s at the requested BPM with no lost hits.
                const bar4Clicks = playsOf('click').filter(c => c.time >= 8.05 - 1e-6);
                expect(bar4Clicks[0].time).toBeCloseTo(8.05, 6);
                expect(bar4Clicks[1].time - bar4Clicks[0].time).toBeCloseTo(nextBeatSeconds, 6);
                const bar4Kicks = playsOf('kick').filter(k => k.time >= 8.05 - 1e-6);
                expect(bar4Kicks[0].time).toBeCloseTo(8.05, 6);

                // No harmony attack falls inside the break window (7.55..8.05 s).
                const breakChords = poly.playChord.mock.calls.filter(
                    c => (c[2] as number) >= 7.55 - 1e-6 && (c[2] as number) < 8.05 - 1e-6,
                );
                expect(breakChords).toHaveLength(0);

                // Pending visual events from bar 3 keep 120 BPM; bar 4 events report the new BPM.
                const bar3Visual = events.find(e => e.totalBars === 3);
                const bar4Visual = events.find(e => e.totalBars === 4);
                expect(bar3Visual?.bpm).toBe(120);
                expect(bar4Visual?.bpm).toBe(nextBpm);
            };

            runDeferredTempo(240, 0.25);
            runDeferredTempo(60, 1.0);
        });

        it('still defers tempo changes requested during the lookahead window before step 0 of the next bar', () => {
            scheduler.setPattern(makePattern({
                subdivision: 4,
                steps: [{ step: 1, instrument: 'kick', velocity: 0.9 }],
            }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            // Advance to 7.90 s (horizon 8.00 s): step 3 of bar 3 (7.55 s) is scheduled,
            // currentStepIndex wrapped to 0, and bar 4 (8.05 s) has NOT been scheduled yet.
            run(scheduler, 7.9);
            scheduler.setTempo(240);
            expect(scheduler.getTempo()).toBe(120);

            run(scheduler, 1.0);
            const bar4Clicks = playsOf('click').filter(c => c.time >= 8.0 - 1e-6);
            expect(bar4Clicks[0].time).toBeCloseTo(8.05, 6);
            expect(bar4Clicks[1].time).toBeCloseTo(8.3, 6);
        });

        it('applies the latest deferred BPM, supports reverting to original, and preserves requested BPM after stop', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 6.4); // bar 3 cut active
            scheduler.setTempo(240);
            expect(scheduler.getTempo()).toBe(120);
            expect(scheduler.getRequestedTempo()).toBe(240);
            scheduler.setTempo(180);
            expect(scheduler.getRequestedTempo()).toBe(180);
            run(scheduler, 2.0);
            expect(scheduler.getTempo()).toBe(180);
            expect(scheduler.getRequestedTempo()).toBe(180);
            scheduler.stop();

            // Reverting back to original BPM during a cut bar cancels the deferred change.
            drum.play.mockClear();
            ctx.currentTime = 0;
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 6.4);
            scheduler.setTempo(240);
            scheduler.setTempo(120);
            expect(scheduler.getRequestedTempo()).toBe(120);
            run(scheduler, 2.2);
            expect(scheduler.getTempo()).toBe(120);

            // Stopping during a cut bar preserves the last requested BPM.
            ctx.currentTime = 0;
            scheduler.stop();
            scheduler.start();
            run(scheduler, 6.4);
            scheduler.setTempo(200);
            expect(scheduler.getRequestedTempo()).toBe(200);
            scheduler.stop();
            expect(scheduler.getTempo()).toBe(200);
            expect(scheduler.getRequestedTempo()).toBe(200);
        });

        it('anchors tempo changes to the future bar line when next bar step 0 is already scheduled (2.05 then 2.30)', () => {
            const runAnchored = (requests: number[], expectedBeat2: number) => {
                drum.play.mockClear();
                drum.schedulePercussionCut.mockClear();
                ctx.currentTime = 0;
                const events: PlaybackEvent[] = [];
                const local = new Scheduler();
                local.setOnPlaybackUpdate(e => events.push(e));
                local.setPattern(makePattern({
                    subdivision: 16,
                    steps: Array.from({ length: 16 }, (_, i) => ({
                        step: i + 1,
                        instrument: 'kick',
                        velocity: 0.8,
                    })),
                }));
                local.setTempo(120);
                local.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    cues: { intro: false, breakEvery: 4, ending: false },
                });
                local.start();
                // Advance to 8.00 s: bar 3 cut (7.55..8.05 s) is still audible, while bar 4 step 0
                // (8.05 s) has already been scheduled in the future lookahead.
                run(local, 8.0);
                expect(playsOf('click').some(c => Math.abs(c.time - 8.05) < 1e-6)).toBe(true);

                requests.forEach(bpm => {
                    drum.play.mockClear();
                    local.setTempo(bpm);
                });
                run(local, 1.5);
                local.stop();
                local.dispose();

                const bar4Clicks = playsOf('click').filter(c => c.time >= 8.05 - 1e-6);
                expect(bar4Clicks[0].time).toBeCloseTo(8.05, 6);
                expect(bar4Clicks[1].time).toBeCloseTo(expectedBeat2, 6);

                const bar3LastVisual = events.filter(e => e.totalBars === 3).at(-1);
                const bar4FirstVisual = events.find(e => e.totalBars === 4);
                expect(bar3LastVisual?.bpm).toBe(120);
                expect(bar4FirstVisual?.bpm).toBe(requests[requests.length - 1]);
            };

            // Single acceleration: 8.05 + 0.25 = 8.30 s (not 8.275 s).
            runAnchored([240], 8.3);
            // Multiple changes before bar 4 sounds: 120 -> 240 -> 180 (8.05 + 60/180).
            runAnchored([240, 180], 8.05 + 60 / 180);
            // Reverting back to original BPM: 120 -> 240 -> 120 (8.05 + 0.50 = 8.55 s).
            runAnchored([240, 120], 8.55);
            // Deceleration: 120 -> 60 (8.05 + 1.00 = 9.05 s).
            runAnchored([60], 9.05);
        });

        it('replaces already-scheduled harmony voices when tempo changes right before the next bar starts (including multiple changes and deceleration)', () => {
            const runLookaheadHarmony = (requests: number[], expectedBassTimes: number[]) => {
                drum.play.mockClear();
                bass.playNote.mockClear();
                bass.cancelFrom.mockClear();
                piano.cancelFrom.mockClear();
                melodyFallback.cancelFrom.mockClear();
                harmonyFallback.cancelFrom.mockClear();
                poly.cancelFrom.mockClear();
                ctx.currentTime = 0;

                const local = new Scheduler();
                local.setHarmonySequence([{ degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 }]);
                local.setMelody({ bars: 2, subdivision: 16, notes: [
                    { step: 16, midi: 76, velocity: 0.8, length: 2 },
                    { step: 17, midi: 81, velocity: 0.8, length: 2 },
                ] });
                local.setAccompanimentStyle('band_bossa');
                local.setPattern(makePattern({
                    subdivision: 16,
                    steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }],
                }));
                local.setTempo(120);
                local.setPerformance({
                    ...DEFAULT_PERFORMANCE,
                    seed: 31,
                    cues: { intro: false, breakEvery: 4, ending: false },
                });
                local.start();
                // Advance to 8.00 s: bar 4 step 0 (8.05 s) and its band_bossa bass/piano are already scheduled.
                run(local, 8.0);
                bass.playNote.mockClear();
                bass.cancelFrom.mockClear();
                piano.cancelFrom.mockClear();
                melodyFallback.cancelFrom.mockClear();
                harmonyFallback.cancelFrom.mockClear();
                poly.cancelFrom.mockClear();

                requests.forEach(bpm => local.setTempo(bpm));
                expect(drum.cancelFrom).toHaveBeenLastCalledWith(8.05);
                expect(bass.cancelFrom).toHaveBeenCalledTimes(requests.length);
                expect(bass.cancelFrom).toHaveBeenLastCalledWith(8.05);
                expect(piano.cancelFrom).toHaveBeenLastCalledWith(8.05, ['harmony', 'melody']);
                expect(melodyFallback.cancelFrom).toHaveBeenCalledTimes(requests.length);
                expect(melodyFallback.cancelFrom).toHaveBeenLastCalledWith(8.05);
                expect(harmonyFallback.cancelFrom).toHaveBeenLastCalledWith(8.05);
                expect(poly.cancelFrom).toHaveBeenLastCalledWith(8.05);

                // Latest reschedule emits the exact bass offsets for the requested BPM.
                const lastFour = bass.playNote.mock.calls
                    .slice(-4)
                    .map(c => Number((c[2] as number).toFixed(6)));
                expect(lastFour).toEqual(expectedBassTimes);
                local.stop();
                local.dispose();
            };

            // 120 -> 240: 1.0 s bar => 8.05, 8.425, 8.55, 8.925.
            runLookaheadHarmony([240], [8.05, 8.425, 8.55, 8.925]);
            // Multiple changes 120 -> 240 -> 180: 4/3 s bar.
            runLookaheadHarmony([240, 180], [
                8.05,
                Number((8.05 + 0.375 * (4 / 3)).toFixed(6)),
                Number((8.05 + 0.5 * (4 / 3)).toFixed(6)),
                Number((8.05 + 0.875 * (4 / 3)).toFixed(6)),
            ]);
            // Deceleration 120 -> 60: 4.0 s bar => 8.05, 9.55, 10.05, 11.55.
            runLookaheadHarmony([60], [8.05, 9.55, 10.05, 11.55]);
        });

        it('keeps immediate tempo changes on non-cut bars and lets deferred BPM override trainer at the bar line', () => {
            scheduler.setPattern(makePattern({ subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                cues: { intro: false, breakEvery: 4, ending: false },
            });
            scheduler.start();
            run(scheduler, 0.4); // bar 0 (no cut)
            scheduler.setTempo(150);
            expect(scheduler.getTempo()).toBe(150);
            scheduler.stop();

            // Trainer active during bar 3 cut: user deferred BPM wins cleanly at bar 4.
            ctx.currentTime = 0;
            scheduler.configureTrainer({
                active: true,
                startBpm: 120,
                targetBpm: 160,
                barsPerStep: 4,
                bpmIncrement: 10,
                mode: 'linear',
            });
            scheduler.start();
            run(scheduler, 6.4);
            scheduler.setTempo(140);
            run(scheduler, 2.2);
            expect(scheduler.getTempo()).toBe(140);
        });
    });

    describe('harmony voicing and 7/8 preservation (Fase 8.2)', () => {
        const makeVoicedStep = (
            degree: string,
            notes: string[],
            pulses: number,
            voicing?: {
                root: string;
                inversion: number;
                degreeIndex: number;
                sevenths: boolean;
                rootKey: string;
                mode: 'major';
                octave: number;
                leading: boolean;
            },
        ) => ({ degree, notes, durationUnits: 2, pulses, ...(voicing ? { voicing } : {}) });

        it('forwards voicing metadata to PolyphonicSynth and stores returned voiced notes as lastChord', () => {
            const v1 = { root: 'F', inversion: 0, degreeIndex: 3, sevenths: false, rootKey: 'C', mode: 'major' as const, octave: 4, leading: false };
            const v2 = { root: 'C', inversion: 1, degreeIndex: 0, sevenths: false, rootKey: 'C', mode: 'major' as const, octave: 4, leading: true };
            poly.playChord.mockImplementationOnce(() => ['F4', 'A4', 'C5']);
            poly.playChord.mockImplementationOnce(() => ['E3', 'G4', 'C5']);

            scheduler.setPattern(makePattern({ timeSignature: [4, 4], subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setHarmonySequence([
                makeVoicedStep('IV', ['F4', 'A4', 'C5'], 2, v1),
                makeVoicedStep('I', ['E3', 'G5', 'C6'], 2, v2),
            ]);
            scheduler.start();
            run(scheduler, 2.1);

            expect(poly.playChord.mock.calls[0][7]).toEqual(v1);
            expect(poly.playChord.mock.calls[1][7]).toEqual(v2);
            expect(poly.playChord.mock.calls[1][4]).toEqual(['F4', 'A4', 'C5']);
            expect(poly.playChord.mock.calls[2][4]).toEqual(['E3', 'G4', 'C5']);
            poly.playChord.mockReset();
        });

        it('forwards voicing to buildPianoSegment in 7/8 [2, 2, 3] without losing any chord or bass attack', () => {
            const spy = vi.spyOn(pianoAccompaniment, 'buildPianoSegment');
            const v1 = { root: 'C', inversion: 1, degreeIndex: 0, sevenths: false, rootKey: 'C', mode: 'major' as const, octave: 4, leading: true };
            const v2 = { root: 'G', inversion: 1, degreeIndex: 4, sevenths: false, rootKey: 'C', mode: 'major' as const, octave: 4, leading: true };
            const v3 = { root: 'F', inversion: 1, degreeIndex: 3, sevenths: false, rootKey: 'C', mode: 'major' as const, octave: 4, leading: false };

            scheduler.setPattern(makePattern({ timeSignature: [7, 8], grouping: [2, 2, 3], subdivision: 7, steps: [] }));
            scheduler.setTempo(120);
            scheduler.setAccompanimentStyle('band_zamba');
            scheduler.setHarmonySequence([
                makeVoicedStep('I', ['E4', 'G4', 'C5'], 1, v1),
                makeVoicedStep('V', ['B3', 'D4', 'G4'], 1, v2),
                makeVoicedStep('IV', ['A3', 'C4', 'F4'], 1, v3),
            ]);
            scheduler.start();
            run(scheduler, 2.0);

            expect(spy.mock.calls.slice(0, 3).map(c => c[1].voicing)).toEqual([v1, v2, v3]);
            expect(spy.mock.calls.slice(0, 3).map(c => c[1].beats)).toEqual([2, 2, 3]);
            expect(bass.playNote.mock.calls.slice(0, 7).map(c => c[0])).toEqual([40, 40, 47, 47, 45, 45, 45]);
            spy.mockRestore();
        });

        it('keeps non-voicing steps passing undefined voicing unchanged', () => {
            scheduler.setPattern(makePattern({ timeSignature: [4, 4], subdivision: 4, steps: [] }));
            scheduler.setTempo(120);
            scheduler.setAccompanimentStyle('pad');
            scheduler.setHarmonySequence([
                makeVoicedStep('I', ['C4', 'E4', 'G4'], 2),
                makeVoicedStep('V', ['G4', 'B4', 'D5'], 2),
            ]);
            scheduler.start();
            run(scheduler, 2.1);

            expect(poly.playChord.mock.calls[0][7]).toBeUndefined();
            expect(poly.playChord.mock.calls[1][7]).toBeUndefined();
        });
    });

    describe('bar-aligned transport pause', () => {
        it('confirms at the next bar line and resumes the A-B harmony and partial trainer interval', () => {
            const states: string[] = [];
            const events: PlaybackEvent[] = [];
            scheduler.setPauseListener(state => states.push(state));
            scheduler.setOnPlaybackUpdate(event => events.push(event));
            scheduler.setPattern(makePattern());
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['F4', 'A4', 'C5'], ['G4', 'B4', 'D5']]);
            scheduler.configureTrainer({ active: true, startBpm: 60, targetBpm: 80, barsPerStep: 2, bpmIncrement: 10, mode: 'linear' });
            scheduler.start();

            scheduler.pause();
            expect(scheduler.getIsPlaying()).toBe(true);
            expect(scheduler.getPausePending()).toBe(true);
            expect(states).toEqual(['pending']);
            run(scheduler, 4.2);

            const pausedHarmonyPosition = (scheduler as unknown as { harmonyPosition: number }).harmonyPosition;
            const pausedTrainerBars = (scheduler as unknown as { trainerCurrentBarCount: number }).trainerCurrentBarCount;
            const pausedEvents = events.length;
            expect(scheduler.getIsPlaying()).toBe(false);
            expect(scheduler.getIsPaused()).toBe(true);
            expect(scheduler.getTempo()).toBe(60);
            expect(pausedTrainerBars).toBe(1);
            expect(states).toEqual(['pending', 'paused']);
            expect(drum.silence).toHaveBeenCalled();

            run(scheduler, 8);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBe(pausedHarmonyPosition);
            expect((scheduler as unknown as { trainerCurrentBarCount: number }).trainerCurrentBarCount).toBe(1);
            expect(scheduler.getTempo()).toBe(60);
            expect(events).toHaveLength(pausedEvents);

            scheduler.resume();
            expect(scheduler.getIsPlaying()).toBe(true);
            expect(scheduler.getIsPaused()).toBe(false);
            expect(states).toEqual(['pending', 'paused', 'idle']);
            const resumedAt = ctx.currentTime;
            run(scheduler, 2.8);
            expect((scheduler as unknown as { trainerCurrentBarCount: number }).trainerCurrentBarCount).toBe(1);
            run(scheduler, 5.7);
            const resumedClicks = playsOf('click').filter(click => click.time >= resumedAt + 0.049);
            expect(resumedClicks[0].time).toBeCloseTo(resumedAt + 0.05, 6);
            expect(resumedClicks[4].time - resumedClicks[0].time).toBeCloseTo(4, 5);
            expect(resumedClicks[8].time - resumedClicks[4].time).toBeCloseTo(4 * 60 / 70, 5);
            expect(scheduler.getTempo()).toBe(70);
            expect((scheduler as unknown as { trainerCurrentBarCount: number }).trainerCurrentBarCount).toBe(1);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBeGreaterThan(pausedHarmonyPosition);
        });

        it('cancels a next-bar step already queued in lookahead and plays the first pulse on resume', () => {
            const states: string[] = [];
            scheduler.setPauseListener(state => states.push(state));
            scheduler.setPattern(makePattern({ steps: [{ step: 1, instrument: 'kick', velocity: 1 }] }));
            scheduler.setHarmonyProgression([['C4', 'E4', 'G4'], ['F4', 'A4', 'C5'], ['G4', 'B4', 'D5']]);
            scheduler.setTempo(120);
            scheduler.start();
            run(scheduler, 1.975);

            scheduler.pause();
            expect(states).toEqual(['pending']);
            expect(drum.cancelFrom).toHaveBeenCalledWith(expect.closeTo(2.05, 2));
            expect(bass.cancelFrom).toHaveBeenCalledWith(expect.closeTo(2.05, 2));
            expect(piano.cancelFrom).toHaveBeenCalledWith(expect.closeTo(2.05, 2), ['harmony', 'melody', 'live']);
            run(scheduler, 0.15);
            expect(scheduler.getIsPaused()).toBe(true);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBe(2);

            const resumedAt = ctx.currentTime;
            scheduler.resume();
            run(scheduler, 0.15);
            const kickTimes = playsOf('kick').map(hit => hit.time).filter(time => time >= resumedAt);
            expect(kickTimes[0]).toBeCloseTo(resumedAt + 0.05, 6);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBe(3);
            expect(states).toEqual(['pending', 'paused', 'idle']);
        });

        it('stop cancels a pending pause and resets a paused trainer session', () => {
            const states: string[] = [];
            scheduler.setPauseListener(state => states.push(state));
            scheduler.setPattern(makePattern());
            scheduler.configureTrainer({ active: true, startBpm: 120, targetBpm: 140, barsPerStep: 1, bpmIncrement: 5, mode: 'linear' });
            scheduler.start();
            run(scheduler, 2.2);
            expect(scheduler.getTempo()).toBe(125);

            scheduler.pause();
            expect(scheduler.getPausePending()).toBe(true);
            scheduler.stop();
            expect(scheduler.getIsPlaying()).toBe(false);
            expect(scheduler.getIsPaused()).toBe(false);
            expect(scheduler.getPausePending()).toBe(false);
            expect(scheduler.getTempo()).toBe(120);
            expect((scheduler as unknown as { trainerCurrentBarCount: number }).trainerCurrentBarCount).toBe(0);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBe(0);
            expect(states).toEqual(['pending', 'idle']);
        });

        it('stop from paused state resets position and reports idle', () => {
            const states: string[] = [];
            scheduler.setPauseListener(state => states.push(state));
            scheduler.setPattern(makePattern());
            scheduler.setTempo(120);
            scheduler.start();
            scheduler.pause();
            run(scheduler, 2.2);
            expect(scheduler.getIsPaused()).toBe(true);

            scheduler.stop();
            expect(scheduler.getIsPaused()).toBe(false);
            expect((scheduler as unknown as { currentStepIndex: number }).currentStepIndex).toBe(0);
            expect((scheduler as unknown as { harmonyPosition: number }).harmonyPosition).toBe(0);
            expect(states).toEqual(['pending', 'paused', 'idle']);
        });
    });
});
