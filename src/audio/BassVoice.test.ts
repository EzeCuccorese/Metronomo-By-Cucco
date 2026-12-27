import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BassVoice } from './BassVoice';

type MockAudioParam = {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
};

const createMockParam = (initial = 1): MockAudioParam => {
    const param: MockAudioParam = {
        value: initial,
        setValueAtTime: vi.fn((val: number) => {
            param.value = val;
        }),
        linearRampToValueAtTime: vi.fn((val: number) => {
            param.value = val;
        }),
        exponentialRampToValueAtTime: vi.fn((val: number) => {
            param.value = val;
        }),
        cancelScheduledValues: vi.fn(),
    };
    return param;
};

interface TrackedNode {
    connectedTo: Set<unknown>;
    disconnectCount: number;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
}

function createTrackedNode(): TrackedNode {
    const node: TrackedNode = {
        connectedTo: new Set(),
        disconnectCount: 0,
        connect: vi.fn((target: unknown) => {
            node.connectedTo.add(target);
        }),
        disconnect: vi.fn(() => {
            node.connectedTo.clear();
            node.disconnectCount += 1;
        }),
    };
    return node;
}

function createMockContext(sampleRate = 48000, currentTime = 0) {
    const gains: Array<TrackedNode & { gain: MockAudioParam }> = [];
    const filters: Array<TrackedNode & {
        type: BiquadFilterType;
        frequency: MockAudioParam;
        Q: MockAudioParam;
    }> = [];
    const oscillators: Array<TrackedNode & {
        type: OscillatorType;
        frequency: MockAudioParam;
        start: ReturnType<typeof vi.fn>;
        stop: ReturnType<typeof vi.fn>;
        addEventListener: ReturnType<typeof vi.fn>;
        triggerEnded: () => void;
    }> = [];

    const context = {
        currentTime,
        sampleRate,
        destination: createTrackedNode(),
        createGain: vi.fn(() => {
            const node = Object.assign(createTrackedNode(), { gain: createMockParam(1) });
            gains.push(node);
            return node;
        }),
        createBiquadFilter: vi.fn(() => {
            const node = Object.assign(createTrackedNode(), {
                type: 'lowpass' as BiquadFilterType,
                frequency: createMockParam(1000),
                Q: createMockParam(1),
            });
            filters.push(node);
            return node;
        }),
        createOscillator: vi.fn(() => {
            const listeners: Array<() => void> = [];
            const node = Object.assign(createTrackedNode(), {
                type: 'sine' as OscillatorType,
                frequency: createMockParam(440),
                start: vi.fn(),
                stop: vi.fn(),
                addEventListener: vi.fn((event: string, cb: () => void) => {
                    if (event === 'ended') listeners.push(cb);
                }),
                triggerEnded: () => {
                    listeners.forEach(cb => cb());
                },
            });
            oscillators.push(node);
            return node;
        }),
    };

    return {
        ctx: context as unknown as AudioContext,
        raw: context,
        gains,
        filters,
        oscillators,
    };
}

function createInvalidStateError(): Error {
    const error = new Error('cannot call stop without calling start first');
    error.name = 'InvalidStateError';
    return error;
}

describe('BassVoice', () => {
    let mock: ReturnType<typeof createMockContext>;
    let destination: AudioNode;
    let voice: BassVoice;

    beforeEach(() => {
        mock = createMockContext(48000, 1.0);
        destination = { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode;
        voice = new BassVoice(mock.ctx, destination);
    });

    it('connects ONLY to the provided destination and not context.destination', () => {
        expect(mock.gains).toHaveLength(2);
        const [output, fade] = mock.gains;
        expect(output.connect).toHaveBeenCalledWith(fade);
        expect(fade.connect).toHaveBeenCalledWith(destination);
        expect(fade.connect).not.toHaveBeenCalledWith(mock.raw.destination);
    });

    it('schedules a note with sine sub + sawtooth body, filter decay, and velocity curve', () => {
        voice.playNote(40, 0.5, 1.2, 0.8); // E2 (~82.41 Hz)

        expect(mock.oscillators).toHaveLength(2);
        const [sub, body] = mock.oscillators;
        expect(sub.type).toBe('sine');
        expect(body.type).toBe('sawtooth');
        expect(sub.frequency.setValueAtTime).toHaveBeenCalledWith(expect.closeTo(82.41, 1), 1.2);
        expect(body.frequency.setValueAtTime).toHaveBeenCalledWith(expect.closeTo(82.41, 1), 1.2);
        expect(sub.start).toHaveBeenCalledWith(1.2);
        expect(body.start).toHaveBeenCalledWith(1.2);
        expect(sub.stop).toHaveBeenCalledWith(expect.closeTo(1.71, 3));
        expect(body.stop).toHaveBeenCalledWith(expect.closeTo(1.71, 3));

        const filter = mock.filters[0];
        expect(filter.type).toBe('lowpass');
        expect(filter.frequency.setValueAtTime).toHaveBeenCalled();
        expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalled();
    });

    it('ignores non-finite parameters, non-positive duration, and zero velocity', () => {
        voice.playNote(Number.NaN, 0.5, 1.0, 0.8);
        voice.playNote(Number.POSITIVE_INFINITY, 0.5, 1.0, 0.8);
        voice.playNote(40, Number.NaN, 1.0, 0.8);
        voice.playNote(40, 0, 1.0, 0.8);
        voice.playNote(40, -1, 1.0, 0.8);
        voice.playNote(40, 0.5, Number.NaN, 0.8);
        voice.playNote(40, 0.5, 1.0, Number.NaN);
        voice.playNote(40, 0.5, 1.0, 0);

        expect(mock.oscillators).toHaveLength(0);
    });

    it('clamps out-of-range midi, past time, huge duration, and excessive velocity', () => {
        voice.playNote(-10, 100, 0.2, 5); // past time -> currentTime (1.0), midi -> 0, dur -> 10, vel -> 1

        expect(mock.oscillators).toHaveLength(2);
        const [sub] = mock.oscillators;
        expect(sub.start).toHaveBeenCalledWith(1.0);
        expect(sub.stop).toHaveBeenCalledWith(expect.closeTo(11.01, 3));
        const freqArg = sub.frequency.setValueAtTime.mock.calls[0][0] as number;
        expect(freqArg).toBeGreaterThanOrEqual(20);
        expect(freqArg).toBeLessThan(48000 * 0.45);
    });

    it('clamps setVolume to [0, 1] and ignores non-finite values', () => {
        const output = mock.gains[0];
        const initialVolume = output.gain.value;
        voice.setVolume(Number.NaN);
        voice.setVolume(Number.POSITIVE_INFINITY);
        expect(output.gain.value).toBe(initialVolume);

        voice.setVolume(2.5);
        expect(output.gain.value).toBe(1);

        voice.setVolume(-0.4);
        expect(output.gain.value).toBe(0);

        voice.setVolume(0.55);
        expect(output.gain.value).toBe(0.55);
    });

    it('silence() fades out and stops sounding and pending voices, ignoring InvalidStateError', () => {
        voice.playNote(36, 1.0, 1.0, 0.9);
        voice.playNote(43, 1.0, 2.5, 0.9);
        mock.oscillators[0].stop.mockImplementationOnce(() => {
            throw createInvalidStateError();
        });

        voice.silence(0.02);

        const fade = mock.gains[1];
        expect(fade.gain.value).toBe(1);
        expect(fade.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 1.02);
        mock.oscillators.forEach(osc => {
            expect(osc.stop).toHaveBeenCalledWith(1.02);
        });
    });

    it('rethrows unexpected errors when stopping a source in silence()', () => {
        voice.playNote(36, 1.0, 1.0, 0.9);
        const unexpected = new Error('unexpected audio failure');
        mock.oscillators[0].stop.mockImplementationOnce(() => {
            throw unexpected;
        });

        expect(() => voice.silence(0.02)).toThrow(unexpected);
    });

    it('silence() falls back to default fade when given a non-finite fadeSeconds', () => {
        voice.silence(Number.NaN);
        const fade = mock.gains[1];
        expect(fade.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.closeTo(1.015, 4));
    });

    it('disconnects per-note nodes idempotently on ended event', () => {
        voice.playNote(40, 0.3, 1.0, 0.8);
        const [sub, body] = mock.oscillators;
        const filter = mock.filters[0];
        const [, , subGain, bodyGain, env] = mock.gains;
        const perNoteNodes = [sub, body, subGain, bodyGain, filter, env];

        expect(perNoteNodes.every(node => node.connectedTo.size > 0)).toBe(true);

        sub.triggerEnded();
        sub.triggerEnded();

        expect(perNoteNodes.every(node => node.connectedTo.size === 0)).toBe(true);
        expect(perNoteNodes.every(node => node.disconnectCount === 1)).toBe(true);
    });

    it('dispose() stops all voices, disconnects everything, and turns subsequent calls into no-ops', () => {
        voice.playNote(40, 1.0, 1.0, 0.8);
        mock.oscillators[0].stop.mockImplementationOnce(() => {
            throw createInvalidStateError();
        });
        const [output, fade] = mock.gains;

        voice.dispose();
        voice.dispose(); // idempotent
        voice.playNote(45, 0.5, 1.1, 0.9);
        voice.setVolume(0.2);
        voice.silence();

        expect(output.connectedTo.size).toBe(0);
        expect(fade.connectedTo.size).toBe(0);
        expect(output.disconnectCount).toBe(1);
        expect(fade.disconnectCount).toBe(1);
        expect(mock.oscillators).toHaveLength(2);
    });
});
