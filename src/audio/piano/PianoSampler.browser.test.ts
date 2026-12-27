import { afterEach, describe, expect, it } from 'vitest';
import { PianoSampler } from './PianoSampler';
import { buildPianoSegment } from './pianoAccompaniment';
import { frames, render, createOfflineContext, restoreAudioContext } from '../../test/browser/audioHarness';

describe('PianoSampler (real Web Audio, offline render)', () => {
    afterEach(restoreAudioContext);

    async function renderNotes(notes: Array<{ midi: number; time: number; velocity: number; duration: number }>) {
        const ctx = createOfflineContext(3);
        const piano = new PianoSampler(ctx);
        expect(await piano.load()).toBe(true); // real Ogg Opus samples decode in Chromium
        notes.forEach(n => piano.play(n.midi, n.time, n.velocity, n.duration, 'harmony'));
        const audio = await render(ctx);
        piano.dispose();
        return audio;
    }

    it('starts a note at its scheduled time and stays silent before it', async () => {
        const audio = await renderNotes([{ midi: 60, time: 0.5, velocity: 0.8, duration: 1 }]);
        const [onset] = audio.onsets();

        expect(audio.peak(0, 0.49)).toBeLessThan(1e-4);
        expect(onset.time).toBeGreaterThanOrEqual(0.5);
        expect(onset.time).toBeLessThan(0.5 + frames(2400));
        expect(onset.peak).toBeGreaterThan(0.01);
    });

    it('plays harder notes louder', async () => {
        const audio = await renderNotes([
            { midi: 60, time: 0.3, velocity: 0.9, duration: 0.5 },
            { midi: 60, time: 1.5, velocity: 0.3, duration: 0.5 },
        ]);
        const [hard, soft] = audio.onsets({ quietSeconds: 0.2 });

        expect(hard.peak).toBeGreaterThan(soft.peak * 1.5);
    });

    it('releases a note after its duration', async () => {
        const audio = await renderNotes([{ midi: 64, time: 0.2, velocity: 0.8, duration: 0.5 }]);

        expect(audio.peak(0.3, 0.6)).toBeGreaterThan(0.01);
        expect(audio.peak(1.5, 3)).toBeLessThan(1e-3);
    });

    it('clears zamba accompaniment piano tail below 0.005 per channel 30 ms after the chord boundary', async () => {
        const ctx = createOfflineContext(1.2);
        const piano = new PianoSampler(ctx);
        expect(await piano.load()).toBe(true);
        const t = 0.2;
        const segment = buildPianoSegment('band_zamba', {
            chord: ['C4', 'E4', 'G4'],
            previous: [],
            duration: 0.5,
            beats: 2,
            pulsesPerBeat: 2,
            barBeats: 3,
            barBeatOffset: 0,
            timeSignature: [3, 4],
        });
        segment.notes
            .filter(n => n.offset > 0.3)
            .forEach(n => piano.play(n.midi, t + n.offset, n.velocity, n.duration, 'harmony'));
        const audio = await render(ctx);
        piano.dispose();

        const peakL = audio.channelPeak(0, 0.73, 0.78);
        const peakR = audio.channelPeak(1, 0.73, 0.78);
        console.log(`[piano zamba tail] L=${peakL.toFixed(6)} R=${peakR.toFixed(6)}`);
        expect(audio.peak(0.58, 0.69)).toBeGreaterThan(0.01);
        expect(peakL).toBeLessThan(0.005);
        expect(peakR).toBeLessThan(0.005);
    });

    it.each([0.04, 0.1, 0.5])('clears isolated harmony note (duration %ss) below 0.005 per channel after +30 ms', async (duration) => {
        const start = 0.2;
        const audio = await renderNotes([{ midi: 60, time: start, velocity: 0.85, duration }]);
        const bodyPeak = audio.peak(start + 0.005, start + duration);
        const tailL = audio.channelPeak(0, start + duration + 0.03, start + duration + 0.15);
        const tailR = audio.channelPeak(1, start + duration + 0.03, start + duration + 0.15);
        console.log(`[piano harmony dur=${duration}s] body=${bodyPeak.toFixed(4)} tailL=${tailL.toFixed(6)} tailR=${tailR.toFixed(6)}`);

        expect(bodyPeak).toBeGreaterThan(0.01);
        expect(tailL).toBeLessThan(0.005);
        expect(tailR).toBeLessThan(0.005);
    });

    it('keeps natural release tail on melody and sustain pedal on live bus', async () => {
        const ctx = createOfflineContext(1.2);
        const piano = new PianoSampler(ctx);
        expect(await piano.load()).toBe(true);
        piano.play(64, 0.2, 0.8, 0.2, 'melody');
        const melodyAudio = await render(ctx);
        piano.dispose();

        // Melody still has a natural damper tail 30 ms after release (much higher than harmony's cutoff).
        expect(melodyAudio.peak(0.43, 0.5)).toBeGreaterThan(0.01);

        const liveCtx = createOfflineContext(1.2);
        const livePiano = new PianoSampler(liveCtx);
        expect(await livePiano.load()).toBe(true);
        livePiano.setSustain(true);
        const id = livePiano.noteOn(64, 0.2, 0.8, 'live');
        livePiano.noteOff(id, 0.35);
        const liveAudio = await render(liveCtx);
        livePiano.dispose();

        // With sustain pedal down, the live note keeps ringing well past noteOff.
        expect(liveAudio.peak(0.6, 0.8)).toBeGreaterThan(0.01);
    });
});
