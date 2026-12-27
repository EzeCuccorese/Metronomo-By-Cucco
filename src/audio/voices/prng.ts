/**
 * Deterministic, non-cryptographic PRNG (mulberry32) used for reproducible
 * percussion nuances and shared synthesis noise buffers.
 *
 * (ES) Generador pseudoaleatorio determinista (no criptográfico) para repetir
 * matices de percusión y buffers compartidos de ruido.
 */

const SEED_MODULUS = 1_000_000;

/** Fixed internal seeds for shared buffers so renders do not depend on load order. */
export const SHARED_NOISE_SEED = 104_729;
export const BOMBO_PARCHE_SEED = 209_441;
export const BOMBO_ARO_SEED = 314_159;

/** Maps any number to an integer seed in 0..999999 (non-finite values map to 0). */
export function normalizeSeed(seed: number): number {
    if (!Number.isFinite(seed)) return 0;
    const truncated = Math.trunc(seed);
    return ((truncated % SEED_MODULUS) + SEED_MODULUS) % SEED_MODULUS;
}

/** Returns a stateful generator producing numbers in [0, 1) for the given seed. */
export function createSeededRandom(seed: number): () => number {
    let state = normalizeSeed(seed) | 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}
