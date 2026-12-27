/**
 * Zero-latency, per-channel stereo output protection helpers for the final audio sum.
 *
 * Unlike DynamicsCompressorNode (which introduces ~6 ms lookahead latency and can pump or
 * overshoot on fast transients), a memoryless symmetric soft-clipping WaveShaperNode with
 * `oversample = 'none'`:
 * - Adds 0 samples of latency (click and band stay sample-aligned).
 * - Processes each channel independently (never downmixes to mono).
 * - Is strictly linear (y = x) below `OUTPUT_LINEAR_THRESHOLD`, preserving normal dynamics
 *   and keeping the guide click clean.
 * - Asymptotically approaches `OUTPUT_CEILING` with a C1-continuous tanh knee and hard-clamps
 *   beyond `OUTPUT_MAX_INPUT`, guaranteeing |sample| <= 0.98 for any finite input.
 *
 * (ES) Protección de salida estéreo sin latencia y por canal para la mezcla final.
 */

/**
 * Maximum absolute peak allowed at the output (<= 0.98 even after float32 rounding:
 * Math.fround(0.979) === 0.9789999723434448 < 0.98).
 */
export const OUTPUT_CEILING = 0.979;

/** Signals with |x| <= OUTPUT_LINEAR_THRESHOLD pass through untouched (y = x). */
export const OUTPUT_LINEAR_THRESHOLD = 0.8;

/**
 * Input domain [-OUTPUT_MAX_INPUT, +OUTPUT_MAX_INPUT] mapped onto the WaveShaper [-1, +1]
 * table via a pre-gain of 1 / OUTPUT_MAX_INPUT. Inputs beyond this range clamp to +-ceiling.
 */
export const OUTPUT_MAX_INPUT = 4.0;

/** Odd table size so index (size - 1) / 2 is exactly x = 0 (zero DC offset on silence). */
export const OUTPUT_CURVE_SIZE = 65537;

/** Odd table size for the drum bus soft saturator (exact zero on silence, exact symmetry). */
export const SATURATOR_CURVE_SIZE = 4097;

export interface OutputLimiterCurveOptions {
    ceiling?: number;
    linearThreshold?: number;
    maxInput?: number;
    size?: number;
}

function ensureOddSize(size: number): number {
    const rounded = Math.max(3, Math.floor(size));
    return rounded % 2 === 0 ? rounded + 1 : rounded;
}

/**
 * Evaluates the soft-knee limiter transfer function for a single input sample `x`.
 * Strictly linear for |x| <= linearThreshold, C1-smooth tanh knee up to ceiling.
 */
export function evaluateOutputLimiter(
    x: number,
    ceiling: number = OUTPUT_CEILING,
    linearThreshold: number = OUTPUT_LINEAR_THRESHOLD,
): number {
    if (!Number.isFinite(x)) return x > 0 ? ceiling : x < 0 ? -ceiling : 0;
    const absX = Math.abs(x);
    if (absX <= linearThreshold) return x;
    const headroom = ceiling - linearThreshold;
    const limited = linearThreshold + headroom * Math.tanh((absX - linearThreshold) / headroom);
    const clamped = Math.min(ceiling, limited);
    return x < 0 ? -clamped : clamped;
}

function validateLimiterOptions(ceiling: number, linearThreshold: number, maxInput: number): void {
    if (!Number.isFinite(ceiling) || ceiling <= 0 || ceiling > 1) {
        throw new RangeError(`Invalid output ceiling: ${ceiling}`);
    }
    if (!Number.isFinite(linearThreshold) || linearThreshold <= 0 || linearThreshold >= ceiling) {
        throw new RangeError(`Invalid linear threshold: ${linearThreshold} (ceiling ${ceiling})`);
    }
    if (!Number.isFinite(maxInput) || maxInput <= linearThreshold) {
        throw new RangeError(`Invalid max input: ${maxInput} (threshold ${linearThreshold})`);
    }
}

function resolveLimiterOptions(options: OutputLimiterCurveOptions) {
    const ceiling = options.ceiling ?? OUTPUT_CEILING;
    const linearThreshold = options.linearThreshold ?? OUTPUT_LINEAR_THRESHOLD;
    const maxInput = options.maxInput ?? OUTPUT_MAX_INPUT;
    const size = ensureOddSize(options.size ?? OUTPUT_CURVE_SIZE);

    validateLimiterOptions(ceiling, linearThreshold, maxInput);
    return { ceiling, linearThreshold, maxInput, size };
}

function buildSymmetricCurve(
    size: number,
    evaluate: (normalizedX: number) => number,
): Float32Array<ArrayBuffer> {
    const oddSize = ensureOddSize(size);
    const curve = new Float32Array(oddSize);
    const mid = (oddSize - 1) / 2;
    for (let i = 0; i < oddSize; i++) {
        curve[i] = i === mid ? 0 : evaluate((i - mid) / mid);
    }
    return curve;
}

/**
 * Builds an odd, symmetric WaveShaper transfer curve covering [-maxInput, +maxInput].
 * Designed to be preceded by a GainNode set to `1 / maxInput`.
 */
export function createOutputLimiterCurve(options: OutputLimiterCurveOptions = {}): Float32Array<ArrayBuffer> {
    const { ceiling, linearThreshold, maxInput, size } = resolveLimiterOptions(options);
    return buildSymmetricCurve(size, normalized =>
        evaluateOutputLimiter(normalized * maxInput, ceiling, linearThreshold),
    );
}

/**
 * Builds an odd, symmetric tanh saturation curve for the drum bus.
 * Using an odd size eliminates the tiny DC offset caused by even-length WaveShaper tables.
 */
export function createSaturatorCurve(
    drive: number = 1.2,
    size: number = SATURATOR_CURVE_SIZE,
): Float32Array<ArrayBuffer> {
    return buildSymmetricCurve(size, x => Math.tanh(x * drive));
}

export interface OutputProtection {
    /** Summing node where both the band bus and the clean click bus connect. */
    readonly input: GainNode;
    /** Zero-latency per-channel WaveShaper limiter connected to the destination. */
    readonly limiter: WaveShaperNode;
    /** Disconnects the output protection nodes. */
    dispose(): void;
}

/**
 * Creates a zero-latency per-channel output protection stage connected to `destination`.
 * Graph: input (GainNode, gain = 1 / maxInput) -> limiter (WaveShaperNode, oversample = 'none') -> destination.
 */
export function createOutputProtection(
    context: AudioContext,
    destination: AudioNode,
    options: OutputLimiterCurveOptions = {},
): OutputProtection {
    const maxInput = options.maxInput ?? OUTPUT_MAX_INPUT;
    const preGain = context.createGain();
    preGain.gain.value = 1 / maxInput;

    const limiter = context.createWaveShaper();
    limiter.curve = createOutputLimiterCurve(options);
    limiter.oversample = 'none';

    preGain.connect(limiter);
    limiter.connect(destination);

    return {
        input: preGain,
        limiter,
        dispose() {
            preGain.disconnect();
            limiter.disconnect();
        },
    };
}
