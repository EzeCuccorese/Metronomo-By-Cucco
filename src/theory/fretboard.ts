/** Standard guitar tuning, ordered from the low E string to the high E string. */
export const STANDARD_GUITAR_TUNING = [40, 45, 50, 55, 59, 64] as const;
export const FRETBOARD_LAST_FRET = 12;

/** MIDI pitch for a string and fret, or null for an invalid position. */
export function fretboardMidi(stringIndex: number, fret: number): number | null {
    if (!Number.isInteger(stringIndex) || stringIndex < 0 || stringIndex >= STANDARD_GUITAR_TUNING.length) return null;
    if (!Number.isInteger(fret) || fret < 0 || fret > FRETBOARD_LAST_FRET) return null;
    return STANDARD_GUITAR_TUNING[stringIndex] + fret;
}

/** Return string/fret positions for a MIDI pitch within standard tuning and frets 0–12. */
export function fretboardPositions(midi: number): { stringIndex: number; fret: number }[] {
    if (!Number.isInteger(midi)) return [];
    return STANDARD_GUITAR_TUNING.flatMap((openMidi, stringIndex) => {
        const fret = midi - openMidi;
        return fret >= 0 && fret <= FRETBOARD_LAST_FRET ? [{ stringIndex, fret }] : [];
    });
}
