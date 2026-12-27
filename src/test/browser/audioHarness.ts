/**
 * Helpers for the Vitest browser project: the engine runs on a real (offline) Web Audio graph in
 * Chromium and the tests measure the rendered samples, instead of asserting calls on mocks.
 */
import { vi } from 'vitest';
import AudioContextManager from '../../audio/AudioContextManager';

export const SAMPLE_RATE = 48000;
/** Frames between scheduler wake-ups while rendering (a multiple of the 128-frame render quantum). */
const TICK_FRAMES = 1024;

/**
 * Makes the engine's AudioContext singleton an OfflineAudioContext of `seconds` length.
 * Every test needs its own context: an offline context renders only once.
 */
export function createOfflineContext(seconds: number, sampleRate = SAMPLE_RATE): OfflineAudioContext {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    // AudioContextManager does `new window.AudioContext(...)`; a constructor returning an object yields that object.
    vi.stubGlobal('AudioContext', function FakeAudioContext() {
        return ctx;
    });
    (AudioContextManager as unknown as { instance?: AudioContextManager }).instance = undefined;
    return ctx;
}

/** Undoes createOfflineContext(): the global constructor and the engine singleton go back to normal. */
export function restoreAudioContext(): void {
    vi.unstubAllGlobals();
    (AudioContextManager as unknown as { instance?: AudioContextManager }).instance = undefined;
}

/**
 * Renders the context, pausing every few milliseconds of audio time so `onTick(time)` can schedule
 * events exactly like the Worker clock does in real time (the lookahead scheduler reads `currentTime`).
 */
export async function render(ctx: OfflineAudioContext, onTick?: (time: number) => void): Promise<RenderedAudio> {
    // An error thrown by onTick must not leave the context suspended (startRendering would hang): resume
    // anyway, skip the remaining ticks and rethrow once the render ends.
    let tickError: unknown = null;
    if (onTick) {
        for (let frame = 0; frame < ctx.length; frame += TICK_FRAMES) {
            const time = frame / ctx.sampleRate;
            void ctx.suspend(time).then(async () => {
                try {
                    if (tickError === null) onTick(time);
                } catch (error) {
                    tickError = error ?? new Error('onTick failed');
                } finally {
                    await ctx.resume();
                }
            });
        }
    }
    const buffer = await ctx.startRendering();
    if (tickError !== null) throw tickError;
    return new RenderedAudio(buffer);
}

export interface Onset {
    /** Seconds from the start of the render. */
    time: number;
    /** Peak absolute amplitude within `windowSeconds` after the onset. */
    peak: number;
}

export class RenderedAudio {
    readonly sampleRate: number;
    readonly length: number;
    readonly numberOfChannels: number;
    /** Individual channel buffers (never downmixed to mono, so anti-phase peaks are preserved). */
    readonly channels: Float32Array[];

    constructor(buffer: AudioBuffer) {
        this.sampleRate = buffer.sampleRate;
        this.length = buffer.length;
        this.numberOfChannels = buffer.numberOfChannels;
        this.channels = [];
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
            this.channels.push(new Float32Array(buffer.getChannelData(ch)));
        }
    }

    /** Left channel samples (channel 0). */
    get left(): Float32Array {
        return this.channels[0];
    }

    /** Right channel samples (channel 1, or channel 0 for mono buffers). */
    get right(): Float32Array {
        return this.channels[1] ?? this.channels[0];
    }

    /** Peak absolute amplitude for a single channel in [from, to) seconds. */
    channelPeak(channel: number, from: number, to: number): number {
        const data = this.channels[channel];
        if (!data) return 0;
        const a = Math.max(0, Math.floor(from * this.sampleRate));
        const b = Math.min(data.length, Math.floor(to * this.sampleRate));
        let max = 0;
        for (let i = a; i < b; i++) {
            const abs = Math.abs(data[i]);
            if (abs > max) max = abs;
        }
        return max;
    }

    /** Peak absolute amplitude across all individual channels in [from, to) seconds (no mono downmix). */
    peak(from: number, to: number): number {
        let max = 0;
        for (let ch = 0; ch < this.channels.length; ch++) {
            const chPeak = this.channelPeak(ch, from, to);
            if (chPeak > max) max = chPeak;
        }
        return max;
    }

    /** Peak absolute amplitude over the whole render across all individual channels. */
    get maxPeak(): number {
        return this.peak(0, this.length / this.sampleRate);
    }

    /**
     * Finds sound onsets: the first sample above `threshold` on any channel after at least
     * `quietSeconds` below it. (Two events closer than `quietSeconds` count as one onset.)
     */
    onsets({ threshold = 0.002, quietSeconds = 0.06, windowSeconds = 0.05 } = {}): Onset[] {
        const quiet = Math.floor(quietSeconds * this.sampleRate);
        const found: Onset[] = [];
        let lastLoud = -Infinity;
        for (let i = 0; i < this.length; i++) {
            let sampleMax = 0;
            for (let ch = 0; ch < this.channels.length; ch++) {
                const abs = Math.abs(this.channels[ch][i]);
                if (abs > sampleMax) sampleMax = abs;
            }
            if (sampleMax < threshold) continue;
            if (i - lastLoud > quiet) {
                const time = i / this.sampleRate;
                found.push({ time, peak: this.peak(time, time + windowSeconds) });
            }
            lastLoud = i;
        }
        return found;
    }
}

/** Frames of tolerance expressed in seconds (onsets must land within a few samples of the schedule). */
export const frames = (n: number, sampleRate = SAMPLE_RATE) => n / sampleRate;
