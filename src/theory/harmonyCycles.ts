/**
 * Pure key-cycle generator for fifths, major thirds, and minor thirds.
 *
 * (ES) Generador puro de ciclos de tonalidades por quintas justas, terceras mayores y menores.
 */
import * as Note from '@tonaljs/note';
import { KEYS } from './harmony';

export type CycleInterval = 7 | 4 | 3;
export type CycleDirection = 1 | -1;

const CYCLE_LENGTHS: Record<CycleInterval, number> = {
    7: 12,
    4: 3,
    3: 4,
};

const wrap = (value: number, mod: number): number => ((value % mod) + mod) % mod;

function resolveStartChroma(rootKey: string): number | null {
    const trimmed = rootKey.trim();
    if (!/^[A-G](#|##|b|bb)?$/.test(trimmed)) return null;
    const chroma = Note.chroma(trimmed);
    return Number.isFinite(chroma) ? chroma : null;
}

/**
 * Generates the ordered sequence of canonical `KEYS` names starting at `rootKey`,
 * stepping by `interval` semitones in `direction` without repeating the starting key.
 * Returns `[]` for invalid key, interval, or direction inputs.
 */
export function cycleKeys(
    rootKey: string,
    interval: CycleInterval,
    direction: CycleDirection,
): string[] {
    const length = CYCLE_LENGTHS[interval];
    if (!length || (direction !== 1 && direction !== -1)) return [];
    const startChroma = resolveStartChroma(rootKey);
    if (startChroma === null) return [];

    const step = interval * direction;
    return Array.from({ length }, (_, index) => KEYS[wrap(startChroma + index * step, 12)]);
}
