import { describe, it, expect } from 'vitest';
import { harmonySlotsInStep, harmonySlotTimingsInStep } from './harmonyTiming';

describe('harmonyTiming', () => {
    it('places every slot in a non-divisible subdivision (3/4, 8 steps, 3 segments) at its true bar time', () => {
        const barDuration = 1.5; // 120 BPM in 3/4
        const barStart = 0.15;
        const collected: Array<{ slot: number; time: number; step: number }> = [];

        for (let idx = 0; idx < 8; idx++) {
            const stepTime = barStart + (idx / 8) * barDuration;
            for (const item of harmonySlotTimingsInStep(idx, 8, 3, stepTime, barDuration)) {
                collected.push({ ...item, step: idx });
            }
        }

        expect(collected.map(c => c.slot)).toEqual([0, 1, 2]);
        expect(collected.map(c => c.step)).toEqual([0, 2, 5]);
        expect(collected[0].time).toBeCloseTo(0.15, 9);
        expect(collected[1].time).toBeCloseTo(0.65, 9);
        expect(collected[2].time).toBeCloseTo(1.15, 9);
    });

    it('handles more harmony segments than scheduler steps (4 segments, 2 steps)', () => {
        expect(harmonySlotsInStep(0, 2, 4)).toEqual([0, 1]);
        expect(harmonySlotsInStep(1, 2, 4)).toEqual([2, 3]);

        const step0 = harmonySlotTimingsInStep(0, 2, 4, 0.1, 2.0);
        const step1 = harmonySlotTimingsInStep(1, 2, 4, 1.1, 2.0);
        expect([...step0, ...step1].map(t => Number(t.time.toFixed(6)))).toEqual([0.1, 0.6, 1.1, 1.6]);
    });

    it('partitions exact divisible grids without duplicates or gaps', () => {
        const slots = Array.from({ length: 12 }, (_, idx) => harmonySlotsInStep(idx, 12, 3));
        expect(slots.flat()).toEqual([0, 1, 2]);
        expect(slots[0]).toEqual([0]);
        expect(slots[4]).toEqual([1]);
        expect(slots[8]).toEqual([2]);
    });

    it('returns empty for invalid dimensions or out-of-range steps', () => {
        expect(harmonySlotsInStep(-1, 8, 3)).toEqual([]);
        expect(harmonySlotsInStep(8, 8, 3)).toEqual([]);
        expect(harmonySlotsInStep(0, 0, 3)).toEqual([]);
        expect(harmonySlotsInStep(0, 8, 0)).toEqual([]);
    });
});
