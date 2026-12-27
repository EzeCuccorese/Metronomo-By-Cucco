import { afterEach, describe, expect, it } from 'vitest';
import DrumSynthesizer from './DrumSynthesizer';
import { renderBomboAro, renderBomboParche } from './voices';
import { frames, render, createOfflineContext, restoreAudioContext } from '../test/browser/audioHarness';

describe('DrumSynthesizer (real Web Audio, offline render)', () => {
    afterEach(restoreAudioContext);

    async function renderHits(hits: Array<[instrument: string, time: number, velocity: number]>, setup: (s: DrumSynthesizer) => void = () => {}) {
        const ctx = createOfflineContext(1.5);
        const synth = new DrumSynthesizer();
        await synth.loadPromise;
        setup(synth);
        hits.forEach(([instrument, time, velocity]) => synth.play(instrument, time, velocity));
        const audio = await render(ctx);
        synth.dispose();
        return audio;
    }

    it('starts the click exactly at the scheduled time', async () => {
        const audio = await renderHits([['click', 0.25, 1], ['click', 0.75, 1]]);
        const onsets = audio.onsets();

        expect(onsets).toHaveLength(2);
        expect(Math.abs(onsets[0].time - 0.25)).toBeLessThan(frames(8));
        expect(Math.abs(onsets[1].time - 0.75)).toBeLessThan(frames(8));
    });

    it('scales the level with the velocity', async () => {
        const audio = await renderHits([['click', 0.2, 1], ['click', 0.7, 0.5], ['click', 1.2, 0.25]]);
        const [loud, medium, soft] = audio.onsets().map(o => o.peak);

        expect(loud).toBeGreaterThan(medium);
        expect(medium).toBeGreaterThan(soft);
        expect(soft).toBeGreaterThan(0.01);
    });

    it('is silent before the first hit and after its decay', async () => {
        const audio = await renderHits([['click', 0.5, 1]]);

        expect(audio.peak(0, 0.49)).toBeLessThan(1e-4);
        expect(audio.peak(0.9, 1.5)).toBeLessThan(1e-4);
    });

    it('a muted channel produces no sound while the others keep playing', async () => {
        const audio = await renderHits(
            [['click', 0.2, 1], ['kick', 0.7, 1]],
            synth => synth.setChannelMute('click', true),
        );

        expect(audio.peak(0.1, 0.6)).toBeLessThan(1e-4); // click, muted
        expect(audio.peak(0.65, 1.2)).toBeGreaterThan(0.01); // kick, still audible
    });

    it('unmuting restores the channel', async () => {
        const audio = await renderHits([['click', 0.2, 1]], synth => {
            synth.setChannelMute('click', true);
            synth.setChannelMute('click', false);
        });

        expect(audio.onsets()).toHaveLength(1);
    });

    it('routes each instrument through its own channel volume', async () => {
        const full = await renderHits([['click', 0.2, 1]]);
        const half = await renderHits([['click', 0.2, 1]], synth => synth.setChannelVolume('click', 0.5));

        expect(half.maxPeak).toBeCloseTo(full.maxPeak * 0.5, 1);
    });

    describe.each([44100, 48000])('output protection & alignment (%i Hz)', (sampleRate) => {
        async function createSynth(seconds: number) {
            const ctx = createOfflineContext(seconds, sampleRate);
            const synth = new DrumSynthesizer();
            await synth.loadPromise;
            return { ctx, synth };
        }

        function createImpulseSource(ctx: OfflineAudioContext, amplitude: number): AudioBufferSourceNode {
            const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
            buf.getChannelData(0)[0] = amplitude;
            const src = ctx.createBufferSource();
            src.buffer = buf;
            return src;
        }

        function createStereoDcSource(
            ctx: OfflineAudioContext,
            leftAmp: number,
            rightAmp: number,
            duration: number,
        ): AudioBufferSourceNode {
            const len = Math.ceil(duration * ctx.sampleRate);
            const buf = ctx.createBuffer(2, len, ctx.sampleRate);
            buf.getChannelData(0).fill(leftAmp);
            buf.getChannelData(1).fill(rightAmp);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            return src;
        }

        it('keeps click and band impulse attacks aligned well under 2 ms', async () => {
            const targetTime = 0.2;

            const clickSetup = await createSynth(0.5);
            const clickSrc = createImpulseSource(clickSetup.ctx, 0.5);
            clickSrc.connect(clickSetup.synth.getChannelNode('click'));
            clickSrc.start(targetTime);
            const clickAudio = await render(clickSetup.ctx);
            clickSetup.synth.dispose();

            const bandSetup = await createSynth(0.5);
            const bandSrc = createImpulseSource(bandSetup.ctx, 0.5);
            bandSrc.connect(bandSetup.synth.getChannelNode('kick'));
            bandSrc.start(targetTime);
            const bandAudio = await render(bandSetup.ctx);
            bandSetup.synth.dispose();

            const [clickOnset] = clickAudio.onsets({ threshold: 0.05 });
            const [bandOnset] = bandAudio.onsets({ threshold: 0.05 });
            const deltaMs = Math.abs(bandOnset.time - clickOnset.time) * 1000;

            console.log(`[alignment ${sampleRate}Hz] click=${(clickOnset.time * 1000).toFixed(3)}ms band=${(bandOnset.time * 1000).toFixed(3)}ms delta=${deltaMs.toFixed(3)}ms`);
            expect(deltaMs).toBeLessThan(2);
            expect(clickAudio.maxPeak).toBeLessThanOrEqual(0.98);
            expect(bandAudio.maxPeak).toBeLessThanOrEqual(0.98);
        });

        it('keeps pure silence at exact zero (no DC offset)', async () => {
            const { ctx, synth } = await createSynth(0.3);
            const audio = await render(ctx);
            synth.dispose();

            console.log(`[silence ${sampleRate}Hz] maxPeak=${audio.maxPeak}`);
            expect(audio.maxPeak).toBe(0);
        });

        it('enforces ceiling <= 0.98 per channel under extreme 150 Hz + click + drum stress', async () => {
            const { ctx, synth } = await createSynth(0.6);

            // Loud 150 Hz sine hits the exact peak of the +3 dB ambienceFilter lowshelf
            const lowOsc = ctx.createOscillator();
            lowOsc.type = 'sine';
            lowOsc.frequency.value = 150;
            const lowGain = ctx.createGain();
            lowGain.gain.value = 3.0;
            lowOsc.connect(lowGain);
            lowGain.connect(synth.getChannelNode('kick'));
            lowOsc.start(0.05);
            lowOsc.stop(0.45);

            // Simultaneous full-velocity click + multiple drum hits
            synth.play('click', 0.1, 1.0);
            synth.play('kick', 0.1, 1.0);
            synth.play('snare', 0.1, 1.0);
            synth.play('bombo_leguero', 0.1, 1.0);
            synth.play('surdo', 0.1, 1.0);

            // Extra click impulse stacked on top
            const spike = createImpulseSource(ctx, 4.0);
            spike.connect(synth.getChannelNode('click'));
            spike.start(0.2);

            const audio = await render(ctx);
            synth.dispose();

            const peakL = audio.channelPeak(0, 0, 0.6);
            const peakR = audio.channelPeak(1, 0, 0.6);
            console.log(`[stress ${sampleRate}Hz] peakL=${peakL.toFixed(6)} peakR=${peakR.toFixed(6)} max=${audio.maxPeak.toFixed(6)}`);

            expect(peakL).toBeLessThanOrEqual(0.98);
            expect(peakR).toBeLessThanOrEqual(0.98);
            expect(audio.maxPeak).toBeLessThanOrEqual(0.98);
            expect(peakL).toBeGreaterThan(0.8);
            expect(peakR).toBeGreaterThan(0.8);
        });

        it('limits anti-phase stereo cancellation signals independently per channel', async () => {
            const { ctx, synth } = await createSynth(0.3);

            // Anti-phase +2.5 on L and -2.5 on R: mono downmix cancels to ~0, real channels clip without protection
            const stereo = createStereoDcSource(ctx, 2.5, -2.5, 0.15);
            stereo.connect(synth.getChannelNode('click'));
            stereo.start(0.05);

            const audio = await render(ctx);
            synth.dispose();

            const peakL = audio.channelPeak(0, 0.05, 0.2);
            const peakR = audio.channelPeak(1, 0.05, 0.2);
            let monoDownmixPeak = 0;
            for (let i = 0; i < audio.length; i++) {
                const m = Math.abs((audio.left[i] + audio.right[i]) / 2);
                if (m > monoDownmixPeak) monoDownmixPeak = m;
            }
            console.log(`[anti-phase ${sampleRate}Hz] peakL=${peakL.toFixed(6)} peakR=${peakR.toFixed(6)} monoDownmix=${monoDownmixPeak.toFixed(6)}`);

            expect(monoDownmixPeak).toBeLessThan(1e-4);
            expect(peakL).toBeGreaterThan(0.9);
            expect(peakR).toBeGreaterThan(0.9);
            expect(peakL).toBeLessThanOrEqual(0.98);
            expect(peakR).toBeLessThanOrEqual(0.98);
        });

        it('cuts ringing sound immediately on silence() with no limiter tail', async () => {
            const { ctx, synth } = await createSynth(0.6);
            // Trigger loud real voices on both buses (plus a future scheduled click that must be cancelled)
            synth.play('kick', 0.05, 1.0);
            synth.play('crash', 0.05, 1.0);
            synth.play('click', 0.3, 1.0);

            let silenced = false;
            const audio = await render(ctx, (time) => {
                if (!silenced && time >= 0.15) {
                    silenced = true;
                    synth.silence(0.012);
                }
            });
            synth.dispose();

            const beforePeak = audio.peak(0.05, 0.14);
            const afterPeak = audio.peak(0.22, 0.55);
            console.log(`[silence() ${sampleRate}Hz] before=${beforePeak.toFixed(6)} after=${afterPeak.toFixed(6)}`);
            expect(beforePeak).toBeGreaterThan(0.1);
            expect(afterPeak).toBeLessThan(1e-3);
        });
    });

    describe('reproducible performance (phase 6B)', () => {
        function maxChannelDiff(a: Float32Array, b: Float32Array): number {
            let max = 0;
            const len = Math.min(a.length, b.length);
            for (let i = 0; i < len; i++) {
                const d = Math.abs(a[i] - b[i]);
                if (d > max) max = d;
            }
            return max;
        }

        async function renderSeededSequence(seed: number, hits: Array<[instrument: string, time: number, velocity: number, modifier?: string]>) {
            const ctx = createOfflineContext(1.2, 44100);
            const synth = new DrumSynthesizer();
            await synth.loadPromise;
            // Force synthesis path so prerendered bombo buffers and noise voices are exercised directly.
            (synth as unknown as { audioBuffers: Map<string, AudioBuffer> }).audioBuffers.clear();
            const [bomboBuf, aroBuf] = await Promise.all([renderBomboParche(44100), renderBomboAro(44100)]);
            (synth as unknown as { bomboBuffer: AudioBuffer }).bomboBuffer = bomboBuf;
            (synth as unknown as { aroBuffer: AudioBuffer }).aroBuffer = aroBuf;

            synth.setPerformanceSeed(seed);
            hits.forEach(([instrument, time, velocity, modifier]) => synth.play(instrument, time, velocity, modifier));
            const audio = await render(ctx);
            synth.dispose();
            return audio;
        }

        it('renders reproducible stereo channels for the same seed and differs across seeds on percussion', async () => {
            const hits: Array<[string, number, number, string?]> = [
                ['bombo_leguero', 0.05, 0.9, 'parche'],
                ['bombo_leguero', 0.25, 0.85, 'aro'],
                ['shaker', 0.45, 0.8],
                ['shaker', 0.55, 0.7],
                ['snare', 0.65, 0.8],
                ['hihat', 0.80, 0.7, 'closed'],
                ['clave', 0.95, 0.8],
            ];

            const a1 = await renderSeededSequence(2026, hits);
            const a2 = await renderSeededSequence(2026, hits);
            const b = await renderSeededSequence(7777, hits);

            const sameDiffL = maxChannelDiff(a1.left, a2.left);
            const sameDiffR = maxChannelDiff(a1.right, a2.right);
            const otherDiffL = maxChannelDiff(a1.left, b.left);
            const otherDiffR = maxChannelDiff(a1.right, b.right);
            console.log(`[repro 6B] same=(L:${sameDiffL.toExponential(3)}, R:${sameDiffR.toExponential(3)}) diff=(L:${otherDiffL.toExponential(3)}, R:${otherDiffR.toExponential(3)})`);

            // OfflineAudioContext oscillators/filters introduce tiny float32 rounding (~1e-6 to 1e-5).
            expect(sameDiffL).toBeLessThan(1e-4);
            expect(sameDiffR).toBeLessThan(1e-4);
            expect(otherDiffL).toBeGreaterThan(1e-3);
            expect(otherDiffR).toBeGreaterThan(1e-3);
            expect(a1.maxPeak).toBeLessThanOrEqual(0.98);
        });

        it('keeps click rendering identical across different performance seeds', async () => {
            const hits: Array<[string, number, number]> = [
                ['click', 0.1, 1.0],
                ['click', 0.4, 0.5],
            ];

            const c1 = await renderSeededSequence(11, hits);
            const c2 = await renderSeededSequence(999_999, hits);

            expect(maxChannelDiff(c1.left, c2.left)).toBe(0);
            expect(maxChannelDiff(c1.right, c2.right)).toBe(0);
        });

        it('renders identical shared bombo buffers across calls', async () => {
            const [p1, a1] = await Promise.all([renderBomboParche(44100), renderBomboAro(44100)]);
            const [p2, a2] = await Promise.all([renderBomboParche(44100), renderBomboAro(44100)]);

            const parcheDiff = maxChannelDiff(p1.getChannelData(0), p2.getChannelData(0));
            const aroDiff = maxChannelDiff(a1.getChannelData(0), a2.getChannelData(0));
            console.log(`[repro 6B bombo] parche=${parcheDiff.toExponential(3)} aro=${aroDiff.toExponential(3)}`);

            expect(parcheDiff).toBeLessThan(1e-5);
            expect(aroDiff).toBeLessThan(1e-5);
        });

        it('keeps the second scheduled bombo hit identical when playPreview is interleaved (P3 regression)', async () => {
            async function renderWithPreview(interleavePreview: boolean) {
                const ctx = createOfflineContext(2.4, 44100);
                const synth = new DrumSynthesizer();
                await synth.loadPromise;
                (synth as unknown as { audioBuffers: Map<string, AudioBuffer> }).audioBuffers.clear();
                const [bomboBuf, aroBuf] = await Promise.all([renderBomboParche(44100), renderBomboAro(44100)]);
                (synth as unknown as { bomboBuffer: AudioBuffer }).bomboBuffer = bomboBuf;
                (synth as unknown as { aroBuffer: AudioBuffer }).aroBuffer = aroBuf;

                synth.setPerformanceSeed(6520);
                synth.play('bombo_leguero', 0.05, 0.9, 'parche');
                if (interleavePreview) {
                    synth.playPreview('bombo_leguero', 0.15, 0.9, 'parche');
                }
                // Scheduled second hit starts at 1.3s, well after the preview tail ends (1.15s).
                synth.play('bombo_leguero', 1.3, 0.9, 'parche');
                const audio = await render(ctx);
                synth.dispose();
                return audio;
            }

            const baseline = await renderWithPreview(false);
            const interleaved = await renderWithPreview(true);
            const start = Math.floor(1.3 * 44100);
            const diffL = maxChannelDiff(baseline.left.subarray(start), interleaved.left.subarray(start));
            const diffR = maxChannelDiff(baseline.right.subarray(start), interleaved.right.subarray(start));
            console.log(`[repro 6B P3 preview] diff=(L:${diffL.toExponential(3)}, R:${diffR.toExponential(3)})`);

            expect(diffL).toBeLessThan(1e-4);
            expect(diffR).toBeLessThan(1e-4);
        });

        it('rewinds scheduled bombo variation and shaker alternation when cancelled hits are reprogrammed', async () => {
            async function renderReprogrammed(cancelDiscardedHits: boolean) {
                const ctx = createOfflineContext(3.2, 44100);
                const synth = new DrumSynthesizer();
                await synth.loadPromise;
                (synth as unknown as { audioBuffers: Map<string, AudioBuffer> }).audioBuffers.clear();
                const [bomboBuf, aroBuf] = await Promise.all([renderBomboParche(44100), renderBomboAro(44100)]);
                (synth as unknown as { bomboBuffer: AudioBuffer }).bomboBuffer = bomboBuf;
                (synth as unknown as { aroBuffer: AudioBuffer }).aroBuffer = aroBuf;

                synth.setPerformanceSeed(31);
                synth.play('bombo_leguero', 0.2, 0.9, 'parche');
                synth.play('shaker', 0.4, 0.8);

                if (cancelDiscardedHits) {
                    synth.play('bombo_leguero', 1.5, 0.9, 'parche');
                    synth.play('shaker', 1.7, 0.8);
                    synth.cancelFrom(1.5);
                }

                synth.play('bombo_leguero', 2.0, 0.9, 'parche');
                synth.play('shaker', 2.2, 0.8);
                const audio = await render(ctx);
                synth.dispose();
                return audio;
            }

            const baseline = await renderReprogrammed(false);
            const reprogrammed = await renderReprogrammed(true);
            const start = Math.floor(2 * 44100);
            const diffL = maxChannelDiff(baseline.left.subarray(start), reprogrammed.left.subarray(start));
            const diffR = maxChannelDiff(baseline.right.subarray(start), reprogrammed.right.subarray(start));
            console.log(`[repro 6B P3 cancel/reprogram] diff=(L:${diffL.toExponential(3)}, R:${diffR.toExponential(3)})`);

            // Browser DSP may round oscillator/filter output differently by a few float32 ulps.
            expect(diffL).toBeLessThan(1e-4);
            expect(diffR).toBeLessThan(1e-4);
        });
    });

    describe('schedulePercussionCut (phase 6B)', () => {
        async function createCutSynth(seconds: number, useSynthesis: boolean) {
            const ctx = createOfflineContext(seconds, 48000);
            const synth = new DrumSynthesizer();
            await synth.loadPromise;
            if (useSynthesis) {
                (synth as unknown as { audioBuffers: Map<string, AudioBuffer> }).audioBuffers.clear();
            }
            return { ctx, synth };
        }

        it('silences crash tail during the cut and prevents it from reopening at endTime while preserving click and next bar', async () => {
            const { ctx, synth } = await createCutSynth(2.5, true);
            synth.play('crash', 1.575, 1.0);
            synth.play('click', 1.75, 1.0);
            synth.play('kick', 2.05, 1.0);
            synth.schedulePercussionCut(1.7, 2.05);

            const audio = await render(ctx);
            synth.dispose();

            const beforeCut = audio.peak(1.575, 1.69);
            const clickDuringCut = audio.peak(1.75, 1.82);
            const silentTailDuringCut = audio.peak(1.85, 2.04);
            const nextBarKick = audio.peak(2.05, 2.25);

            console.log(`[cut 6B synth] before=${beforeCut.toFixed(4)} click=${clickDuringCut.toFixed(4)} tail=${silentTailDuringCut.toFixed(6)} nextBar=${nextBarKick.toFixed(4)}`);
            expect(beforeCut).toBeGreaterThan(0.1);
            expect(clickDuringCut).toBeGreaterThan(0.1);
            expect(silentTailDuringCut).toBeLessThan(1e-3);
            expect(nextBarKick).toBeGreaterThan(0.1);
        });

        it('does not reopen a stopped crash tail after endTime when cut is scheduled BEFORE the crash (synth & sample)', async () => {
            for (const useSynthesis of [true, false]) {
                const { ctx, synth } = await createCutSynth(2.5, useSynthesis);
                synth.setChannelMute('click', true);
                // Match Scheduler ordering: cut is registered at bar start, BEFORE the crash at step 12.
                synth.schedulePercussionCut(1.7, 2.05);
                synth.play('crash', 1.575, 1.0);

                const audio = await render(ctx);
                synth.dispose();

                const beforeCut = audio.peak(1.575, 1.68);
                const rightAtCutStart = audio.peak(1.701, 1.75);
                const duringCut = audio.peak(1.701, 2.04);
                const afterEndTime = audio.peak(2.06, 2.45);

                console.log(`[cut 6B pre-scheduled ${useSynthesis ? 'synth' : 'sample'}] before=${beforeCut.toFixed(4)} start=${rightAtCutStart.toFixed(6)} during=${duringCut.toFixed(6)} after=${afterEndTime.toFixed(6)}`);
                expect(beforeCut).toBeGreaterThan(0.05);
                expect(rightAtCutStart).toBeLessThan(1e-3);
                expect(duringCut).toBeLessThan(1e-3);
                expect(afterEndTime).toBeLessThan(1e-3);
            }
        });

        it('does not reopen a stopped crash tail after endTime when cut is scheduled AFTER the crash', async () => {
            const { ctx, synth } = await createCutSynth(2.5, true);
            synth.setChannelMute('click', true);
            synth.play('crash', 1.575, 1.0);
            synth.schedulePercussionCut(1.7, 2.05);

            const audio = await render(ctx);
            synth.dispose();

            const beforeCut = audio.peak(1.575, 1.68);
            const duringCut = audio.peak(1.701, 2.04);
            const afterEndTime = audio.peak(2.06, 2.45);

            console.log(`[cut 6B post-scheduled] before=${beforeCut.toFixed(4)} during=${duringCut.toFixed(6)} after=${afterEndTime.toFixed(6)}`);
            expect(beforeCut).toBeGreaterThan(0.1);
            expect(duringCut).toBeLessThan(1e-3);
            expect(afterEndTime).toBeLessThan(1e-3);
        });

        it('cancels a scheduled cut automation on silence() so restarting plays normally', async () => {
            const { ctx, synth } = await createCutSynth(1.0, true);
            synth.schedulePercussionCut(0.2, 0.8);

            let restarted = false;
            const audio = await render(ctx, (time) => {
                if (!restarted && time >= 0.05) {
                    restarted = true;
                    synth.silence(0.01);
                    synth.play('kick', 0.35, 1.0);
                }
            });
            synth.dispose();

            const restartedHit = audio.peak(0.35, 0.55);
            console.log(`[cut 6B cancel-on-silence] restartedHit=${restartedHit.toFixed(4)}`);
            expect(restartedHit).toBeGreaterThan(0.1);
        });

        it('plays the first attack after a cut at 130 BPM when step-accumulated time drifts slightly below cut.endTime', async () => {
            const beatDuration = 60 / 130;
            const barDuration = beatDuration * 4;
            const stepDuration = barDuration / 16;
            const barStart = 0.05 + 3 * barDuration;
            const cutStart = barStart + 3 * beatDuration;
            const cutEnd = barStart + barDuration;

            let nextBarAttack = barStart;
            for (let i = 0; i < 16; i++) nextBarAttack += stepDuration;

            const renderCase = async (withCut: boolean, scheduleBeforeVoice: boolean) => {
                const { ctx, synth } = await createCutSynth(cutEnd + 0.3, true);
                synth.setChannelMute('click', true);
                if (withCut && scheduleBeforeVoice) {
                    synth.schedulePercussionCut(cutStart, cutEnd);
                }
                synth.play('kick', nextBarAttack, 1.0);
                if (withCut && !scheduleBeforeVoice) {
                    synth.schedulePercussionCut(cutStart, cutEnd);
                }
                const audio = await render(ctx);
                synth.dispose();
                return audio.peak(cutEnd, cutEnd + 0.2);
            };

            const baseline = await renderCase(false, false);
            const cutBefore = await renderCase(true, true);
            const cutAfter = await renderCase(true, false);

            console.log(`[cut 6B 130bpm] drift=${(nextBarAttack - cutEnd).toExponential(3)} baseline=${baseline.toFixed(4)} cutBefore=${cutBefore.toFixed(4)} cutAfter=${cutAfter.toFixed(4)}`);
            expect(baseline).toBeGreaterThan(0.1);
            expect(cutBefore).toBeCloseTo(baseline, 2);
            expect(cutAfter).toBeCloseTo(baseline, 2);
        });
    });
});
