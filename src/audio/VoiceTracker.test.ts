import { describe, expect, it, vi } from 'vitest';
import { VoiceTracker } from './VoiceTracker';

function sourceNode() {
    return {
        stop: vi.fn(),
        disconnect: vi.fn(),
        addEventListener: vi.fn(),
    } as unknown as AudioScheduledSourceNode;
}

describe('VoiceTracker', () => {
    it('does not extend a previous stop time on one or repeated truncations', () => {
        const tracker = new VoiceTracker();
        const node = sourceNode();
        const truncations: Array<[number, number]> = [];
        tracker.add(node, 0.1, 1.005, (when, fade) => truncations.push([when, fade]));

        tracker.truncateFrom(1, 0.5, 0.02);
        tracker.truncateFrom(1.002, 0.5, 0.02);

        expect(node.stop).toHaveBeenNthCalledWith(1, 1.005);
        expect(node.stop).toHaveBeenNthCalledWith(2, 1.005);
        expect(truncations[0][0]).toBe(1);
        expect(truncations[0][1]).toBeCloseTo(0.005, 9);
        expect(truncations[1][0]).toBe(1.002);
        expect(truncations[1][1]).toBeCloseTo(0.003, 9);
    });

    it('keeps cancelFrom limited to voices that have not started yet', () => {
        const tracker = new VoiceTracker();
        const active = sourceNode();
        const pending = sourceNode();
        tracker.add(active, 0.5, 3);
        tracker.add(pending, 2, 3);

        tracker.cancelFrom(1, 0.75);

        expect(active.stop).not.toHaveBeenCalled();
        expect(pending.stop).toHaveBeenCalledWith(2);
        expect(pending.disconnect).toHaveBeenCalledTimes(1);
        expect(tracker.size).toBe(1);
    });
});
