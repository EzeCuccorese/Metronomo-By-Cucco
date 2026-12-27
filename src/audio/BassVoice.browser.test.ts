import { describe, expect, it } from 'vitest';
import { BassVoice } from './BassVoice';
import { render, createOfflineContext } from '../test/browser/audioHarness';

describe('BassVoice (real Web Audio, offline render)', () => {
    it('renders a silent lead-in, defined onset, warm body, and clean release for a single note', async () => {
        const ctx = createOfflineContext(1.5);
        const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
        bass.playNote(40, 0.6, 0.2, 0.85); // E2

        const audio = await render(ctx);
        bass.dispose();

        expect(audio.peak(0, 0.19)).toBeLessThan(1e-4);
        const firstOnset = audio.onsets({ threshold: 0.005 })[0];
        expect(firstOnset).toBeDefined();
        expect(Math.abs(firstOnset.time - 0.2)).toBeLessThan(0.01);
        expect(audio.peak(0.21, 0.45)).toBeGreaterThan(0.15);
        expect(audio.maxPeak).toBeLessThan(0.95);
        expect(audio.peak(0.9, 1.45)).toBeLessThan(1e-3);
    });

    it('responds dynamically to velocity (louder note has higher peak amplitude)', async () => {
        const renderNote = async (velocity: number) => {
            const ctx = createOfflineContext(1.0);
            const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
            bass.playNote(36, 0.45, 0.1, velocity); // C2
            const audio = await render(ctx);
            bass.dispose();
            return audio;
        };

        const soft = await renderNote(0.25);
        const loud = await renderNote(0.95);

        expect(loud.maxPeak).toBeGreaterThan(soft.maxPeak * 3);
    });

    it('scales output level with setVolume()', async () => {
        const renderWithVolume = async (vol: number) => {
            const ctx = createOfflineContext(0.8);
            const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
            bass.setVolume(vol);
            bass.playNote(38, 0.4, 0.1, 0.8); // D2
            const audio = await render(ctx);
            bass.dispose();
            return audio;
        };

        const quiet = await renderWithVolume(0.2);
        const loud = await renderWithVolume(0.8);

        expect(loud.maxPeak).toBeGreaterThan(quiet.maxPeak * 3);
    });

    it('silence() fades out active notes and cancels pending scheduled notes', async () => {
        const ctx = createOfflineContext(1.6);
        const bass = new BassVoice(ctx as unknown as AudioContext, ctx.destination);
        bass.playNote(36, 0.9, 0.1, 0.9); // active when silence() fires at 0.35 s
        bass.playNote(43, 0.5, 0.8, 0.9); // pending when silence() fires at 0.35 s

        const audio = await render(ctx, time => {
            if (Math.abs(time - 0.35) < 0.015) bass.silence(0.015);
        });
        bass.dispose();

        expect(audio.peak(0.15, 0.32)).toBeGreaterThan(0.1);
        expect(audio.peak(0.45, 1.5)).toBeLessThan(1e-3);
    });

    it('routes audio only to the provided destination node', async () => {
        const ctx = createOfflineContext(0.8);
        const mutedBus = ctx.createGain();
        mutedBus.gain.value = 0;
        mutedBus.connect(ctx.destination);

        const bass = new BassVoice(ctx as unknown as AudioContext, mutedBus);
        bass.playNote(40, 0.4, 0.1, 0.9);
        const audio = await render(ctx);
        bass.dispose();

        expect(audio.maxPeak).toBeLessThan(1e-5);
    });
});
