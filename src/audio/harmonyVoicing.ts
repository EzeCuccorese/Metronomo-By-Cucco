/**
 * Shared audio-layer voicing helpers for Fase 8.2.
 * Supports optional inversion bass anchoring and voice leading on `HarmonyStep`
 * without editing `src/theory/harmonicRhythm.ts`.
 *
 * (ES) Helpers de voicing e inversión para el motor de audio.
 */
import { isChordVoicing, type ChordVoicing } from '../theory/harmonicRhythm';
import { midiToNoteName, noteToMidi, pitchClass, voiceLeadWithFixedBass } from './piano/notes';

/** Safely extracts validated `voicing` metadata from a `HarmonyStep`-like object. */
export function readHarmonyVoicing(step: unknown): ChordVoicing | undefined {
    if (typeof step !== 'object' || step === null) return undefined;
    const candidate = (step as { voicing?: unknown }).voicing;
    return isChordVoicing(candidate) ? candidate : undefined;
}

/** Moves a MIDI pitch into the bass register [36, 47] (C2..B2). */
export function toBassRegister(midi: number): number {
    let bass = midi;
    while (bass >= 48) bass -= 12;
    while (bass < 36) bass += 12;
    return bass;
}

function nearestBassRegister(targetPc: number, anchorBass: number): number {
    const base = toBassRegister(targetPc + 36);
    const candidates = [base - 12, base, base + 12].filter(m => m >= 33 && m <= 52);
    let best = base;
    let bestDist = Infinity;
    for (const candidate of candidates) {
        const dist = Math.abs(candidate - anchorBass);
        if (dist < bestDist) {
            bestDist = dist;
            best = candidate;
        }
    }
    return best;
}

/**
 * Resolves the primary bass note and alternating fifth bass note for piano/band styles.
 *
 * - Without `voicing` (or in root position `inversion === 0`), keeps the exact legacy
 *   behavior: `bass = toBassRegister(midis[0])` and `fifth = bass + (bass > 41 ? -5 : 7)`.
 * - For inverted steps (`inversion > 0`), `bass` stays locked to the selected inversion
 *   bass (`midis[0]`), while `fifth` resolves to the chord's actual fifth (relative to
 *   `voicing.root`) when present in `midis`, or falls back to the chord root in bass
 *   register so non-chord tones (like the fifth of the bass) are never introduced.
 */
export function resolveBassPitchForChord(
    midis: readonly number[],
    voicing?: ChordVoicing,
): { bass: number; fifth: number } {
    const bass = toBassRegister(midis[0]);
    if (!voicing || voicing.inversion <= 0) {
        return { bass, fifth: bass + (bass > 41 ? -5 : 7) };
    }

    const rootMidi = noteToMidi(`${voicing.root.trim()}4`);
    if (rootMidi === null) {
        return { bass, fifth: bass };
    }

    const rootPc = pitchClass(rootMidi);
    const fifthPc = (rootPc + 7) % 12;
    const hasPerfectFifth = midis.some(m => pitchClass(m) === fifthPc);
    if (hasPerfectFifth) {
        return { bass, fifth: nearestBassRegister(fifthPc, bass) };
    }
    return { bass, fifth: nearestBassRegister(rootPc, bass) };
}

/**
 * Resolves the note list to sound in `PolyphonicSynth` for a chord step.
 *
 * - Without `voicing`: returns `currentNotes` unchanged (legacy behavior).
 * - With `voicing.leading === false`: returns a shallow copy of `currentNotes` in exact
 *   order with no reordering or octave shifts.
 * - With `voicing.leading === true`: keeps `currentNotes[0]` (the selected inversion bass)
 *   fixed as the lowest voice and optimizes upper voices against `prevNotes` using common
 *   tones and register proximity.
 */
export function resolveChordNoteStrings(
    currentNotes: readonly string[],
    prevNotes: readonly string[],
    voicing?: ChordVoicing,
): string[] {
    if (!voicing || !voicing.leading) return [...currentNotes];
    if (currentNotes.length <= 1 || prevNotes.length === 0) return [...currentNotes];

    const currentMidis = currentNotes.map(noteToMidi);
    const prevMidis = prevNotes.map(noteToMidi).filter((m): m is number => m !== null);
    if (currentMidis.some(m => m === null) || prevMidis.length === 0) {
        return [...currentNotes];
    }

    const validCurrent = currentMidis as number[];
    const voicedMidis = voiceLeadWithFixedBass(validCurrent, prevMidis);

    return voicedMidis.map((midi, idx) => {
        if (idx === 0) return currentNotes[0];
        const exactOriginal = currentNotes.find((_, nIdx) => nIdx > 0 && validCurrent[nIdx] === midi);
        return exactOriginal ?? midiToNoteName(midi);
    });
}
