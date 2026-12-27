import { describe, it, expect, vi } from 'vitest';
import type { VoiceHost } from './types';
import {
    BOMBO_ARO_SEED, BOMBO_PARCHE_SEED, createSeededRandom, normalizeSeed,
    synthBomboAro, synthBomboParche, synthClave, synthClick, synthCrash, synthHiHat,
    synthHiHatFoot, synthKick, synthRide, synthShaker, synthSnare, synthSurdo, synthTom,
} from './index';

function param() {
    return {
        value: 0,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
    };
}

function node() {
    return {
        connect: vi.fn(),
        frequency: param(),
        gain: param(),
        Q: param(),
        playbackRate: param(),
        type: '',
        buffer: null as unknown,
        onended: null as (() => void) | null,
        stop: vi.fn(),
    };
}

function makeHost(withBuffers: boolean) {
    const buf = withBuffers ? ({} as AudioBuffer) : null;
    let push = false;
    const started: unknown[] = [];
    const host: VoiceHost = {
        context: {
            createOscillator: () => node(),
            createBufferSource: () => node(),
            createGain: () => node(),
            createBiquadFilter: () => node(),
        } as unknown as AudioContext,
        noiseBuffer: buf,
        bomboBuffer: buf,
        aroBuffer: buf,
        getGain: () => node() as unknown as GainNode,
        getFilter: () => node() as unknown as BiquadFilterNode,
        releaseGain: vi.fn(),
        releaseFilter: vi.fn(),
        startVoice: (n) => { started.push(n); },
        connectVoiceToChannel: vi.fn(),
        nextShakerPush: () => { const p = push; push = !push; return p; },
    };
    return { host, started };
}

describe('synth voices', () => {
    it('ride still plays the impact ping and the hum when the noise buffer is missing', () => {
        const { host, started } = makeHost(false);
        synthRide(host, 0, 1);
        expect(started).toHaveLength(2);
    });

    it('start at least one voice and release pooled nodes on end when buffers are ready', () => {
        const { host, started } = makeHost(true);
        const voices = [
            () => synthKick(host, 0, 1),
            () => synthTom(host, 0, 1, 150, 'snare'),
            () => synthSurdo(host, 0, 1),
            () => synthSnare(host, 0, 1, true),
            () => synthSnare(host, 0, 1, false),
            () => synthClick(host, 0, 1),
            () => synthClick(host, 0, 0.5),
            () => synthHiHat(host, 0, 1, true),
            () => synthHiHat(host, 0, 1, false),
            () => synthHiHatFoot(host, 0, 1),
            () => synthCrash(host, 0, 1),
            () => synthRide(host, 0, 1),
            () => synthShaker(host, 0, 1),
            () => synthShaker(host, 0, 1),
            () => synthBomboParche(host, 0, 1),
            () => synthBomboAro(host, 0, 1),
            () => synthClave(host, 0, 1),
        ];
        voices.forEach((play) => {
            const before = started.length;
            play();
            expect(started.length).toBeGreaterThan(before);
            const last = started[started.length - 1] as { onended?: () => void };
            last.onended?.();
        });
    });

    it('buffer-based voices stay silent until their buffer exists', () => {
        const { host, started } = makeHost(false);
        synthHiHat(host, 0, 1, false);
        synthHiHatFoot(host, 0, 1);
        synthCrash(host, 0, 1);
        synthShaker(host, 0, 1);
        synthClave(host, 0, 1);
        synthBomboParche(host, 0, 1);
        synthBomboAro(host, 0, 1);
        expect(started).toHaveLength(0);
    });

    it('shaker alternates push/pull through the host', () => {
        const { host } = makeHost(true);
        const spy = vi.spyOn(host, 'nextShakerPush');
        synthShaker(host, 0, 1);
        synthShaker(host, 0, 1);
        expect(spy.mock.results.map((r) => r.value)).toEqual([false, true]);
    });

    it('normalizes seeds into integers in 0..999999 and handles non-finite inputs', () => {
        expect(normalizeSeed(0)).toBe(0);
        expect(normalizeSeed(42)).toBe(42);
        expect(normalizeSeed(999_999)).toBe(999_999);
        expect(normalizeSeed(12.9)).toBe(12);
        expect(normalizeSeed(-1)).toBe(999_999);
        expect(normalizeSeed(1_000_005)).toBe(5);
        expect(normalizeSeed(Number.NaN)).toBe(0);
        expect(normalizeSeed(Number.POSITIVE_INFINITY)).toBe(0);
        expect(normalizeSeed(Number.NEGATIVE_INFINITY)).toBe(0);
        expect(BOMBO_PARCHE_SEED).not.toBe(BOMBO_ARO_SEED);
    });

    it('createSeededRandom produces deterministic values in [0, 1) that differ across seeds', () => {
        const a1 = createSeededRandom(12345);
        const a2 = createSeededRandom(12345);
        const b = createSeededRandom(54321);

        const seqA1 = Array.from({ length: 8 }, () => a1());
        const seqA2 = Array.from({ length: 8 }, () => a2());
        const seqB = Array.from({ length: 8 }, () => b());

        expect(seqA1).toEqual(seqA2);
        expect(seqA1).not.toEqual(seqB);
        seqA1.forEach((v) => {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        });
    });

    it('percussionVoices use nextVariationRandom and default to neutral playbackRate when omitted', () => {
        const { host, started } = makeHost(true);
        synthBomboParche(host, 0, 1);
        synthBomboAro(host, 0, 1);
        expect((started[0] as { playbackRate: { value: number } }).playbackRate.value).toBe(1);
        expect((started[1] as { playbackRate: { value: number } }).playbackRate.value).toBe(1);

        const randomSpy = vi.spyOn(Math, 'random');
        const seq = createSeededRandom(77);
        const seededHost: VoiceHost = { ...host, nextVariationRandom: () => seq() };
        synthBomboParche(seededHost, 0, 1);
        synthBomboAro(seededHost, 0, 1);
        expect(randomSpy).not.toHaveBeenCalled();

        const expected = createSeededRandom(77);
        expect((started[2] as { playbackRate: { value: number } }).playbackRate.value).toBeCloseTo(1 + (expected() - 0.5) * 0.02, 10);
        expect((started[3] as { playbackRate: { value: number } }).playbackRate.value).toBeCloseTo(1 + (expected() - 0.5) * 0.04, 10);
        randomSpy.mockRestore();
    });
});
