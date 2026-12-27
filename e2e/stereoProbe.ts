import type { Page } from '@playwright/test';

export interface StereoStats {
    leftPeak: number;
    rightPeak: number;
    leftRms: number;
    rightRms: number;
    samples: number;
}

/**
 * Stereo audio probe & speaker silencer injected before the app loads.
 * Every connection to AudioDestinationNode is routed through a unity-gain stereo tap
 * (`ChannelSplitterNode` -> separate L/R `AnalyserNode`s) and THEN a zero-gain silencer
 * before reaching the destination, so tests capture true L/R audio while speakers stay silent.
 */
export function installStereoProbe() {
    type StereoSample = {
        t: number;
        leftPeak: number;
        rightPeak: number;
        leftMeanSq: number;
        rightMeanSq: number;
    };
    type GlobalWithStereoProbe = typeof window & {
        __stereoProbe?: { samples: StereoSample[]; ctx: AudioContext | null };
        __stereoSilencerInstalled?: boolean;
    };

    const w = window as GlobalWithStereoProbe;
    if (!w.__stereoProbe) {
        w.__stereoProbe = { samples: [], ctx: null };
    }
    const probe = w.__stereoProbe;
    if (w.__stereoSilencerInstalled) return;
    w.__stereoSilencerInstalled = true;

    type StereoAudioContext = AudioContext & { __stereoTap?: GainNode; __stereoSilencer?: GainNode };

    const originalConnect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
        const target = args[0];
        if (target instanceof AudioDestinationNode) {
            // Ignore OfflineAudioContext used to pre-render drum buffers: it never reaches speakers
            // and would otherwise overwrite `probe.ctx` with a closed context.
            if (typeof AudioContext === 'function' && !(target.context instanceof AudioContext)) {
                return originalConnect.apply(this, args);
            }
            const ctx = target.context as StereoAudioContext;
            if (!ctx.__stereoTap) {
                const tap = ctx.createGain();
                tap.channelCount = 2;
                tap.channelCountMode = 'explicit';

                const splitter = ctx.createChannelSplitter(2);
                const leftAnalyser = ctx.createAnalyser();
                const rightAnalyser = ctx.createAnalyser();
                leftAnalyser.fftSize = 512;
                rightAnalyser.fftSize = 512;

                const silencer = ctx.createGain();
                silencer.gain.value = 0;

                originalConnect.call(tap, splitter);
                originalConnect.call(splitter, leftAnalyser, 0);
                originalConnect.call(splitter, rightAnalyser, 1);
                originalConnect.call(tap, silencer);
                originalConnect.call(silencer, target);

                ctx.__stereoTap = tap;
                ctx.__stereoSilencer = silencer;
                probe.ctx = ctx;

                const leftBuf = new Float32Array(leftAnalyser.fftSize);
                const rightBuf = new Float32Array(rightAnalyser.fftSize);
                setInterval(() => {
                    if (ctx.state !== 'running') return;
                    leftAnalyser.getFloatTimeDomainData(leftBuf);
                    rightAnalyser.getFloatTimeDomainData(rightBuf);
                    let leftPeak = 0;
                    let rightPeak = 0;
                    let leftSq = 0;
                    let rightSq = 0;
                    for (let i = 0; i < leftBuf.length; i++) {
                        const l = leftBuf[i];
                        const r = rightBuf[i];
                        const absL = Math.abs(l);
                        const absR = Math.abs(r);
                        if (absL > leftPeak) leftPeak = absL;
                        if (absR > rightPeak) rightPeak = absR;
                        leftSq += l * l;
                        rightSq += r * r;
                    }
                    probe.samples.push({
                        t: ctx.currentTime,
                        leftPeak,
                        rightPeak,
                        leftMeanSq: leftSq / leftBuf.length,
                        rightMeanSq: rightSq / rightBuf.length,
                    });
                    if (probe.samples.length > 20000) probe.samples.splice(0, 10000);
                }, 5);
            }
            args[0] = ctx.__stereoTap;
        }
        return originalConnect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
}

export class StereoProbe {
    constructor(private readonly page: Page) {}

    async now(): Promise<number> {
        return this.page.evaluate(() => {
            const w = window as unknown as { __stereoProbe?: { ctx: AudioContext | null } };
            return w.__stereoProbe?.ctx?.currentTime ?? 0;
        });
    }

    async statsBetween(from: number, to: number): Promise<StereoStats> {
        return this.page.evaluate(([a, b]) => {
            const w = window as unknown as {
                __stereoProbe?: {
                    samples: { t: number; leftPeak: number; rightPeak: number; leftMeanSq: number; rightMeanSq: number }[];
                };
            };
            const windowSamples = (w.__stereoProbe?.samples ?? []).filter(s => s.t >= a && s.t <= b);
            if (windowSamples.length === 0) {
                return { leftPeak: 0, rightPeak: 0, leftRms: 0, rightRms: 0, samples: 0 };
            }
            let leftPeak = 0;
            let rightPeak = 0;
            let leftSumSq = 0;
            let rightSumSq = 0;
            for (const s of windowSamples) {
                if (s.leftPeak > leftPeak) leftPeak = s.leftPeak;
                if (s.rightPeak > rightPeak) rightPeak = s.rightPeak;
                leftSumSq += s.leftMeanSq;
                rightSumSq += s.rightMeanSq;
            }
            return {
                leftPeak,
                rightPeak,
                leftRms: Math.sqrt(leftSumSq / windowSamples.length),
                rightRms: Math.sqrt(rightSumSq / windowSamples.length),
                samples: windowSamples.length,
            };
        }, [from, to] as const);
    }

    async waitAudio(seconds: number): Promise<number> {
        const start = await this.now();
        await this.page.waitForFunction(
            ([t0, d]) => {
                const w = window as unknown as { __stereoProbe?: { ctx: AudioContext | null } };
                return (w.__stereoProbe?.ctx?.currentTime ?? 0) >= t0 + d;
            },
            [start, seconds] as const,
            { timeout: (seconds + 10) * 1000 },
        );
        return this.now();
    }

    async listenStereo(seconds: number): Promise<StereoStats> {
        const start = await this.now();
        await this.waitAudio(seconds);
        return this.statsBetween(start, start + seconds);
    }
}
