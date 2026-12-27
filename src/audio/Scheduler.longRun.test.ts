import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { DEFAULT_PERFORMANCE } from './performanceSettings';

interface ClickEvent {
    time: number;
    velocity: number;
}

const ctx = { currentTime: 0 };

vi.mock('./AudioContextManager', () => ({
    default: { getInstance: () => ({ getContext: () => ctx, resume: vi.fn() }) },
}));

let clicks: ClickEvent[] = [];
let drumHits = 0;
let drumVelocitySum = 0;
let lastSeed: number | null = null;
let onDrumHit: ((instrument: string, time: number, velocity: number) => void) | null = null;

vi.mock('./DrumSynthesizer', () => ({
    default: class {
        play(instrument: string, time: number, velocity: number) {
            if (instrument === 'click') {
                clicks.push({ time, velocity });
                return;
            }
            drumHits++;
            drumVelocitySum += velocity;
            onDrumHit?.(instrument, time, velocity);
        }
        silence() {}
        cancelFrom(fromTime: number) {
            clicks = clicks.filter(c => c.time < fromTime - 1e-6);
        }
        dispose() {}
        getChannelNode() { return {}; }
        setChannelVolume() {}
        setChannelPan() {}
        setChannelMute() {}
        getChannelLevel() { return 0; }
        setPerformanceSeed(seed: number) { lastSeed = seed; }
    },
}));

vi.mock('./PolyphonicSynth', () => ({
    PolyphonicSynth: class {
        playChord() {}
        playNote() {}
        silence() {}
        cancelFrom(fromTime: number) {
            clicks = clicks.filter(c => c.time < fromTime - 1e-6);
        }
        dispose() {}
        connect() {}
        setVolume() {}
    },
}));

vi.mock('./BassVoice', () => ({
    BassVoice: class {
        playNote() {}
        setVolume() {}
        silence() {}
        cancelFrom(fromTime: number) {
            clicks = clicks.filter(c => c.time < fromTime - 1e-6);
        }
        dispose() {}
    },
}));

vi.mock('./piano/PianoSampler', () => ({
    PianoSampler: class {
        status = 'idle';
        connect() {}
        async load() { return true; }
        onStatusChange() { return () => {}; }
        setHarmonyVolume() {}
        noteOn() { return 1; }
        noteOff() {}
        play() {}
        silence() {}
        cancelFrom(fromTime: number) {
            clicks = clicks.filter(c => c.time < fromTime - 1e-6);
        }
        dispose() {}
    },
}));

vi.mock('./clock.worker?worker', () => ({
    default: class {
        onmessage: unknown = null;
        postMessage() {}
        terminate() {}
    },
}));

import Scheduler from './Scheduler';

const tickScheduler = (scheduler: Scheduler) => {
    (scheduler as unknown as { scheduler: () => void }).scheduler();
};

/**
 * Advances the controlled audio clock in 50 ms steps (half the 100 ms lookahead window),
 * avoiding missed-step stalls while running 30+ minutes efficiently.
 */
function advanceClock(scheduler: Scheduler, seconds: number, tick = 0.05) {
    const end = ctx.currentTime + seconds;
    while (ctx.currentTime < end - 1e-9) {
        ctx.currentTime = Math.min(end, Math.round((ctx.currentTime + tick) * 1e6) / 1e6);
        tickScheduler(scheduler);
    }
}

const fourFourPattern = (): RhythmPattern => ({
    id: 'long-4-4',
    name: 'Long Run 4/4',
    description: '',
    timeSignature: [4, 4],
    subdivision: 8,
    instruments: ['kick', 'snare', 'hihat'],
    countingMode: 'numbers',
    steps: [
        { step: 1, instrument: 'kick', velocity: 0.9 },
        { step: 3, instrument: 'hihat', velocity: 0.6 },
        { step: 5, instrument: 'snare', velocity: 0.8 },
        { step: 7, instrument: 'hihat', velocity: 0.6 },
    ],
});

const sixEightPattern = (): RhythmPattern => ({
    id: 'long-6-8',
    name: 'Long Run 6/8',
    description: '',
    timeSignature: [6, 8],
    subdivision: 12,
    instruments: ['bombo_leguero', 'hihat'],
    countingMode: 'numbers',
    steps: [
        { step: 1, instrument: 'bombo_leguero', velocity: 0.95 },
        { step: 4, instrument: 'hihat', velocity: 0.55 },
        { step: 7, instrument: 'bombo_leguero', velocity: 0.85 },
        { step: 10, instrument: 'hihat', velocity: 0.55 },
    ],
});

/**
 * Independently verifies a constant-tempo segment of click events against theoretical
 * pulse spacing: strictly monotonic, no double attacks, no skips, bounded drift, and
 * exact accent velocity cycle.
 */
function assertClickGrid(
    segment: ClickEvent[],
    expectedPulseSeconds: number,
    expectedVelocities: readonly number[],
    anchorIndex = 0,
    maxDriftSeconds = 1e-6,
) {
    expect(segment.length).toBeGreaterThan(expectedVelocities.length * 4);
    const anchorTime = segment[anchorIndex].time;
    expect(segment[anchorIndex].velocity).toBe(expectedVelocities[0]);

    let maxDrift = 0;
    for (let i = anchorIndex; i < segment.length; i++) {
        if (i > 0) {
            const delta = segment[i].time - segment[i - 1].time;
            expect(delta).toBeGreaterThan(expectedPulseSeconds * 0.9);
            expect(delta).toBeLessThan(expectedPulseSeconds * 1.1);
        }

        const expectedTime = anchorTime + (i - anchorIndex) * expectedPulseSeconds;
        const drift = Math.abs(segment[i].time - expectedTime);
        if (drift > maxDrift) maxDrift = drift;
        expect(drift).toBeLessThanOrEqual(maxDriftSeconds);

        const expectedVel = expectedVelocities[(i - anchorIndex) % expectedVelocities.length];
        expect(segment[i].velocity).toBe(expectedVel);
    }
    return maxDrift;
}

describe('Scheduler long-run stability (30+ min controlled clock)', () => {
    let scheduler: Scheduler;

    beforeEach(() => {
        ctx.currentTime = 0;
        clicks = [];
        drumHits = 0;
        drumVelocitySum = 0;
        lastSeed = null;
        onDrumHit = null;
        globalThis.requestAnimationFrame = (() => 1) as typeof requestAnimationFrame;
        globalThis.cancelAnimationFrame = vi.fn();
        scheduler = new Scheduler();
    });

    afterEach(() => {
        scheduler.dispose();
    });

    it('runs 31 minutes across BPM changes and 6/8 compound meter without click drift, skips or double attacks', () => {
        const expected44Velocities = [1, 0.7, 0.7, 0.7] as const;
        const expected68Velocities = [1, 0.45, 0.45, 0.7, 0.45, 0.45] as const;

        scheduler.setPerformance({
            ...DEFAULT_PERFORMANCE,
            seed: 202606,
            humanizeMs: 25,
            density: 'normal',
            articulation: 'normal',
            variation: 80,
        });
        scheduler.setPattern(fourFourPattern());
        scheduler.setTempo(120);
        scheduler.start();
        expect(lastSeed).toBe(202606);

        // Phase 1: 10 minutes (600 s) in 4/4 at 120 BPM => 1200 quarter beats at 0.5 s.
        advanceClock(scheduler, 600);
        const phase1End = clicks.length;
        expect(phase1End).toBeGreaterThanOrEqual(1199);
        expect(phase1End).toBeLessThanOrEqual(1202);
        // Anchor at the exact theoretical start (start buffer = 0.05 s).
        expect(Math.abs(clicks[0].time - 0.05)).toBeLessThanOrEqual(1e-9);
        assertClickGrid(clicks.slice(0, phase1End), 0.5, expected44Velocities);

        // Phase 2: change BPM to 150 and run 10 more minutes (600 s) => 1500 quarter beats at 0.4 s.
        scheduler.setTempo(150);
        advanceClock(scheduler, 600);
        const phase2End = clicks.length;
        const phase2Clicks = clicks.slice(phase1End, phase2End);
        expect(phase2Clicks.length).toBeGreaterThanOrEqual(1498);
        expect(phase2Clicks.length).toBeLessThanOrEqual(1502);
        // Verify the transition beat itself did not double-attack or jump backwards.
        expect(phase2Clicks[0].time - clicks[phase1End - 1].time).toBeGreaterThan(0.1);
        expect(phase2Clicks[0].time - clicks[phase1End - 1].time).toBeLessThan(0.6);
        // Skip the single transition pulse and align at the first downbeat of the steady 0.4 s segment.
        const steadyPhase2 = phase2Clicks.slice(1);
        const firstPhase2Downbeat = steadyPhase2.findIndex(c => c.velocity === 1);
        expect(firstPhase2Downbeat).toBeGreaterThanOrEqual(0);
        expect(firstPhase2Downbeat).toBeLessThan(4);
        assertClickGrid(steadyPhase2.slice(firstPhase2Downbeat), 0.4, expected44Velocities);

        // Phase 3: queue compound 6/8 meter and switch to 100 BPM for 11 minutes (660 s) => 2200 eighths at 0.3 s.
        // Wait for the bar line where 6/8 takes effect, then verify 11 steady minutes.
        const sixEight = sixEightPattern();
        scheduler.setPattern(sixEight);
        advanceClock(scheduler, 2.0); // crosses the bar line and switches to 6/8
        scheduler.setTempo(100);
        advanceClock(scheduler, 1.0); // skip tempo-transition pulse
        const phase3Start = clicks.length;
        advanceClock(scheduler, 660);
        const phase3Clicks = clicks.slice(phase3Start);
        expect(phase3Clicks.length).toBeGreaterThanOrEqual(2198);
        expect(phase3Clicks.length).toBeLessThanOrEqual(2202);
        const first68Downbeat = phase3Clicks.findIndex(c => c.velocity === 1);
        expect(first68Downbeat).toBeGreaterThanOrEqual(0);
        expect(first68Downbeat).toBeLessThan(6);
        assertClickGrid(phase3Clicks.slice(first68Downbeat), 0.3, expected68Velocities);

        // Verify the drum engine stayed active with variation/humanize throughout all 31 minutes.
        expect(drumHits).toBeGreaterThan(4000);
        expect(drumVelocitySum).toBeGreaterThan(0);
    });

    it('keeps practice-silence bars identical when variation changes with the same fixed seed', () => {
        const collectSilentBars = (variation: number, density: 'light' | 'full') => {
            clicks = [];
            drumHits = 0;
            drumVelocitySum = 0;
            ctx.currentTime = 0;

            const barDuration = 2.0; // 4/4 at 120 BPM
            const totalBars = 300; // 10 minutes
            const localScheduler = new Scheduler();
            localScheduler.setPattern(fourFourPattern());
            localScheduler.setTempo(120);
            localScheduler.setSilenceMode(true, 0.35);
            localScheduler.setPerformance({
                ...DEFAULT_PERFORMANCE,
                seed: 777123,
                humanizeMs: 18,
                density,
                articulation: 'normal',
                variation,
            });
            localScheduler.start();
            advanceClock(localScheduler, totalBars * barDuration);
            localScheduler.stop();
            localScheduler.dispose();

            const activeBars = new Set<number>();
            for (const c of clicks) {
                const bar = Math.floor((c.time - 0.05 + 1e-6) / barDuration);
                if (bar >= 0 && bar < totalBars) activeBars.add(bar);
            }

            const silentBars: number[] = [];
            for (let b = 0; b < totalBars; b++) {
                if (!activeBars.has(b)) silentBars.push(b);
            }
            return { silentBars, velocitySum: drumVelocitySum };
        };

        const lowVariation = collectSilentBars(0, 'light');
        const highVariation = collectSilentBars(100, 'full');

        expect(lowVariation.silentBars.length).toBeGreaterThan(20);
        expect(lowVariation.silentBars.length).toBeLessThan(280);
        expect(highVariation.silentBars).toEqual(lowVariation.silentBars);
        // Confirm variation actually affected drum velocities while silence bars stayed identical.
        expect(highVariation.velocitySum).not.toBeCloseTo(lowVariation.velocitySum, 4);
    });

    it('matches exact theoretical click times and accents through BPM changes and queued 6/8 switch with zero skipped or duplicate pulses', () => {
        scheduler.setPerformance({
            ...DEFAULT_PERFORMANCE,
            seed: 424242,
            humanizeMs: 25,
            density: 'normal',
            articulation: 'normal',
            variation: 80,
        });
        scheduler.setPattern(fourFourPattern());
        scheduler.setTempo(120);
        scheduler.start();

        // Advance to 1.90 s (lookahead = 0.10 s => horizon 2.00 s): bar 1 (4/4 @ 120 BPM) is scheduled,
        // and bar 2 downbeat at 2.05 s is NOT scheduled yet (timeToNext = 0.15 s).
        advanceClock(scheduler, 1.9);
        // Change tempo to 150 BPM at now = 1.90 s -> 1.90 + 0.15 * (120 / 150) = 2.02 s.
        scheduler.setTempo(150);

        // Advance to 3.00 s (mid bar 2, which runs 2.02..3.62 s in 4/4 @ 150 BPM) and queue 6/8.
        advanceClock(scheduler, 1.1);
        scheduler.setPattern(sixEightPattern());

        // Advance to 4.65 s (horizon 4.75 s): bar 2 finished in 4/4, bar 3 switched to 6/8 at 3.62 s
        // (1.2 s bar, 0.2 s eighth), and bar 4 downbeat at 4.82 s is NOT scheduled yet (timeToNext = 0.17 s).
        advanceClock(scheduler, 1.65);
        // Rescale nextNoteTime (4.82 s) from now = 4.65 s by 150 / 100: 4.65 + 0.17 * 1.5 = 4.905 s.
        scheduler.setTempo(100);

        // Advance to 6.80 s (horizon 6.90 s) to cover bar 4 in 6/8 @ 100 BPM and bar 5 downbeat at 6.705 s.
        advanceClock(scheduler, 2.15);

        const expected: ClickEvent[] = [
            // Bar 1: 4/4 @ 120 BPM
            { time: 0.05, velocity: 1 },
            { time: 0.55, velocity: 0.7 },
            { time: 1.05, velocity: 0.7 },
            { time: 1.55, velocity: 0.7 },
            // Bar 2: 4/4 @ 150 BPM (starts at 2.02 s, finishes before queued 6/8 activates)
            { time: 2.02, velocity: 1 },
            { time: 2.42, velocity: 0.7 },
            { time: 2.82, velocity: 0.7 },
            { time: 3.22, velocity: 0.7 },
            // Bar 3: 6/8 @ 150 BPM (activates right on bar line 3.62 s)
            { time: 3.62, velocity: 1 },
            { time: 3.82, velocity: 0.45 },
            { time: 4.02, velocity: 0.45 },
            { time: 4.22, velocity: 0.7 },
            { time: 4.42, velocity: 0.45 },
            { time: 4.62, velocity: 0.45 },
            // Bar 4: 6/8 @ 100 BPM (starts at 4.905 s, 0.3 s/eighth)
            { time: 4.905, velocity: 1 },
            { time: 5.205, velocity: 0.45 },
            { time: 5.505, velocity: 0.45 },
            { time: 5.805, velocity: 0.7 },
            { time: 6.105, velocity: 0.45 },
            { time: 6.405, velocity: 0.45 },
            // Bar 5 downbeat: 6/8 @ 100 BPM
            { time: 6.705, velocity: 1 },
        ];

        // Exact length guarantees no skipped or duplicated click anywhere in the window.
        expect(clicks.length).toBe(expected.length);
        expected.forEach((exp, i) => {
            expect(clicks[i].time).toBeCloseTo(exp.time, 6);
            expect(clicks[i].velocity).toBe(exp.velocity);
        });
    });
});
