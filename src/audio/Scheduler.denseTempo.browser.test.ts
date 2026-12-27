import { afterEach, describe, expect, it, vi } from 'vitest';
import Scheduler from './Scheduler';
import { DEFAULT_PERFORMANCE } from './performanceSettings';
import { PRESET_PATTERNS } from '../rhythms/RhythmPatterns';
import { restoreAudioContext } from '../test/browser/audioHarness';
import AudioContextManager from './AudioContextManager';

vi.mock('./clock.worker?worker', () => ({
    default: class {
        onmessage: ((e: MessageEvent) => void) | null = null;
        postMessage() {}
        terminate() {}
    },
}));

const SAMPLE_RATE = 48000;
const bossa = PRESET_PATTERNS.find(p => p.id === 'bossa_nova')!;

type SchedulerInternals = {
    scheduler(): void;
    barIndex: number;
    synthesizer: {
        audioBuffers: Map<string, AudioBuffer>;
    };
};

function windowPeak(buffer: AudioBuffer, time: number, channel: number): number {
    const data = buffer.getChannelData(channel);
    const start = Math.max(0, Math.floor(time * SAMPLE_RATE) - 1);
    const end = Math.min(data.length, start + 144);
    let peak = 0;
    for (let i = start; i < end; i++) {
        const abs = Math.abs(data[i]);
        if (abs > peak) peak = abs;
    }
    return peak;
}

function maxAbsDiff(a: AudioBuffer, b: AudioBuffer, startTime: number, endTime: number): number {
    const start = Math.max(0, Math.floor(startTime * SAMPLE_RATE));
    const end = Math.min(a.length, b.length, Math.floor(endTime * SAMPLE_RATE));
    let maxDiff = 0;
    for (let ch = 0; ch < 2; ch++) {
        const da = a.getChannelData(ch);
        const db = b.getChannelData(ch);
        for (let i = start; i < end; i++) {
            const diff = Math.abs(da[i] - db[i]);
            if (diff > maxDiff) maxDiff = diff;
        }
    }
    return maxDiff;
}

async function renderDense96StepRun(requestAt: number): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, SAMPLE_RATE * 3, SAMPLE_RATE);
    const manager = AudioContextManager as unknown as { instance: AudioContextManager | undefined };
    (window as unknown as { AudioContext: typeof AudioContext }).AudioContext = function () {
        return ctx as unknown as AudioContext;
    } as unknown as typeof AudioContext;
    manager.instance = undefined;

    const scheduler = new Scheduler();
    await scheduler.whenReady();

    const internals = scheduler as unknown as SchedulerInternals;
    const pulse = ctx.createBuffer(1, 1, SAMPLE_RATE);
    pulse.getChannelData(0)[0] = 0.5;
    internals.synthesizer.audioBuffers.set('kick', pulse);

    scheduler.setPattern({
        ...bossa,
        grooveType: 'straight',
        subdivision: 96,
        steps: Array.from({ length: 96 }, (_, i) => ({
            step: i + 1,
            instrument: 'kick',
            velocity: 0.7,
        })),
    });
    scheduler.setPerformance({
        ...DEFAULT_PERFORMANCE,
        seed: 31,
        cues: { intro: false, breakEvery: 4, ending: false },
    });
    scheduler.setTempo(120);
    scheduler.setChannelMute('click', true);
    scheduler.start();
    internals.barIndex = 3;

    let changed = false;
    for (let i = 1; i < 295; i++) {
        const t = i / 100;
        void ctx.suspend(t).then(() => {
            if (!changed && t >= requestAt) {
                scheduler.setTempo(240);
                changed = true;
            }
            internals.scheduler();
            return ctx.resume();
        });
    }

    const rendered = await ctx.startRendering();
    scheduler.dispose();
    return rendered;
}

describe('Scheduler dense 96-step lookahead tempo change (real Web Audio)', () => {
    afterEach(restoreAudioContext);

    it('matches early vs late (2.00 s) 120->240 BPM PCM with exact 2.06041667 and 2.09166667 attacks and no duplicates', async () => {
        const early = await renderDense96StepRun(0.4);
        const late = await renderDense96StepRun(2.0);

        const attackTimes = [2.05, 2.06041667, 2.07083333, 2.08125, 2.09166667, 2.10208333];
        for (const t of attackTimes) {
            const earlyL = windowPeak(early, t, 0);
            const lateL = windowPeak(late, t, 0);
            const earlyR = windowPeak(early, t, 1);
            const lateR = windowPeak(late, t, 1);
            expect(earlyL).toBeGreaterThan(0.2);
            expect(Math.abs(lateL - earlyL)).toBeLessThan(1e-4);
            expect(Math.abs(lateR - earlyR)).toBeLessThan(1e-4);
        }

        // Whole bar-4 opening window matches between early and late requests (no double hit).
        expect(maxAbsDiff(early, late, 2.04, 2.3)).toBeLessThan(1e-4);
    });
});
