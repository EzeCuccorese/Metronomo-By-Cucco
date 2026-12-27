import { describe, it, expect, vi } from 'vitest';
import {
    OUTPUT_CEILING,
    OUTPUT_CURVE_SIZE,
    OUTPUT_LINEAR_THRESHOLD,
    OUTPUT_MAX_INPUT,
    SATURATOR_CURVE_SIZE,
    createOutputLimiterCurve,
    createOutputProtection,
    createSaturatorCurve,
    evaluateOutputLimiter,
} from './outputProtection';

describe('outputProtection', () => {
    describe('evaluateOutputLimiter', () => {
        it('passes signals within the linear threshold untouched', () => {
            const samples = [0, 0.01, -0.01, 0.25, -0.5, OUTPUT_LINEAR_THRESHOLD, -OUTPUT_LINEAR_THRESHOLD];
            for (const x of samples) {
                expect(evaluateOutputLimiter(x)).toBe(x);
            }
        });

        it('limits extreme inputs strictly below or equal to OUTPUT_CEILING and <= 0.98', () => {
            const extremes = [0.9, 1.0, 1.5, 2.0, 4.0, 10.0, 1000, -1.0, -4.0, -1000, Infinity, -Infinity];
            for (const x of extremes) {
                const y = evaluateOutputLimiter(x);
                expect(Math.abs(y)).toBeLessThanOrEqual(OUTPUT_CEILING);
                expect(Math.abs(y)).toBeLessThanOrEqual(0.98);
                expect(Math.sign(y)).toBe(Math.sign(x));
            }
            expect(evaluateOutputLimiter(NaN)).toBe(0);
        });

        it('is strictly monotonic and odd-symmetric', () => {
            let prev = evaluateOutputLimiter(-4);
            for (let i = -399; i <= 400; i++) {
                const x = i / 100;
                const y = evaluateOutputLimiter(x);
                expect(y).toBeGreaterThanOrEqual(prev);
                expect(evaluateOutputLimiter(-x)).toBe(-y);
                prev = y;
            }
        });

        it('has a continuous slope (C1) across the knee threshold', () => {
            const eps = 1e-5;
            const leftSlope = (evaluateOutputLimiter(OUTPUT_LINEAR_THRESHOLD) - evaluateOutputLimiter(OUTPUT_LINEAR_THRESHOLD - eps)) / eps;
            const rightSlope = (evaluateOutputLimiter(OUTPUT_LINEAR_THRESHOLD + eps) - evaluateOutputLimiter(OUTPUT_LINEAR_THRESHOLD)) / eps;
            expect(leftSlope).toBeCloseTo(1, 5);
            expect(rightSlope).toBeCloseTo(1, 3);
        });
    });

    describe('createOutputLimiterCurve', () => {
        it('builds an odd, symmetric curve centered at exact zero and bounded by 0.98 even in float32', () => {
            const curve = createOutputLimiterCurve();
            expect(curve.length).toBe(OUTPUT_CURVE_SIZE);
            expect(curve.length % 2).toBe(1);

            const mid = (curve.length - 1) / 2;
            expect(curve[mid]).toBe(0);

            for (let i = 0; i < curve.length; i++) {
                expect(Math.abs(curve[i])).toBeLessThanOrEqual(0.98);
                if (i !== mid) {
                    expect(curve[i]).toBe(-curve[curve.length - 1 - i]);
                }
            }

            // Endpoints hit the ceiling
            expect(curve[0]).toBeCloseTo(-OUTPUT_CEILING, 5);
            expect(curve[curve.length - 1]).toBeCloseTo(OUTPUT_CEILING, 5);
        });

        it('forces an odd curve length when an even size is passed', () => {
            const curve = createOutputLimiterCurve({ size: 1024 });
            expect(curve.length).toBe(1025);
            expect(curve[512]).toBe(0);
        });

        it('rejects invalid ceiling, threshold, or maxInput parameters', () => {
            expect(() => createOutputLimiterCurve({ ceiling: 0 })).toThrow(RangeError);
            expect(() => createOutputLimiterCurve({ ceiling: 1.1 })).toThrow(RangeError);
            expect(() => createOutputLimiterCurve({ linearThreshold: 0.99, ceiling: 0.98 })).toThrow(RangeError);
            expect(() => createOutputLimiterCurve({ maxInput: 0.5, linearThreshold: 0.8 })).toThrow(RangeError);
            expect(() => createOutputLimiterCurve({ ceiling: NaN })).toThrow(RangeError);
        });
    });

    describe('createSaturatorCurve', () => {
        it('builds an odd, symmetric curve with exact zero at the center', () => {
            const curve = createSaturatorCurve(1.2);
            expect(curve.length).toBe(SATURATOR_CURVE_SIZE);
            expect(curve.length % 2).toBe(1);

            const mid = (curve.length - 1) / 2;
            expect(curve[mid]).toBe(0);
            expect(curve[0]).toBe(-curve[curve.length - 1]);
            expect(curve[curve.length - 1]).toBeCloseTo(Math.tanh(1.2), 5);
        });
    });

    describe('createOutputProtection', () => {
        it('wires preGain -> zero-latency WaveShaper -> destination and disconnects on dispose', () => {
            const preGain = {
                gain: { value: 1 },
                connect: vi.fn(),
                disconnect: vi.fn(),
            };
            const limiter = {
                curve: null as Float32Array<ArrayBuffer> | null,
                oversample: '4x' as OverSampleType,
                connect: vi.fn(),
                disconnect: vi.fn(),
            };
            const destination = {} as AudioNode;
            const ctx = {
                createGain: vi.fn(() => preGain),
                createWaveShaper: vi.fn(() => limiter),
            } as unknown as AudioContext;

            const protection = createOutputProtection(ctx, destination);

            expect(preGain.gain.value).toBeCloseTo(1 / OUTPUT_MAX_INPUT, 10);
            expect(limiter.oversample).toBe('none');
            expect(limiter.curve).not.toBeNull();
            expect(preGain.connect).toHaveBeenCalledWith(limiter);
            expect(limiter.connect).toHaveBeenCalledWith(destination);

            protection.dispose();
            expect(preGain.disconnect).toHaveBeenCalledTimes(1);
            expect(limiter.disconnect).toHaveBeenCalledTimes(1);
        });
    });
});
