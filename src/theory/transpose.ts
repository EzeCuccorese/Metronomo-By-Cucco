import { midiToNoteName, noteToMidi, pitchClass } from '../audio/piano/notes';
import type { ChordStep, HarmonySettings } from '../hooks/useHarmonySettings';
import { createVoicedStep } from './chordVoicing';
import { isChordVoicing } from './harmonicRhythm';
import { KEYS, transposeKey } from './harmony';

function clampShiftedMidi(midi: number, shift: number): number {
    const pitch = midi + shift;
    return pitch < 12 ? pitch + 12 : pitch > 119 ? pitch - 12 : pitch;
}

function shiftNote(note: string, shift: number): string {
    const midi = noteToMidi(note);
    return midi === null ? note : midiToNoteName(clampShiftedMidi(midi, shift));
}

function transposeStep(chord: ChordStep, shift: number): ChordStep {
    const { voicing } = chord;
    if (!isChordVoicing(voicing)) {
        return {
            ...chord,
            notes: chord.notes.map(note => shiftNote(note, shift)),
        };
    }

    const tonicMidi = noteToMidi(`${voicing.rootKey}${voicing.octave}`);
    const targetKey = transposeKey(voicing.rootKey, shift);
    const targetOctave = tonicMidi === null
        ? voicing.octave
        : Math.floor(clampShiftedMidi(tonicMidi, shift) / 12) - 1;

    const transposed = createVoicedStep(
        targetKey,
        voicing.mode,
        voicing.degreeIndex,
        targetOctave,
        voicing.sevenths,
        voicing.inversion,
        voicing.leading,
        { extensions: voicing.extensions, applied: voicing.applied, borrowed: voicing.borrowed },
    );
    return { ...chord, ...transposed };
}

export function transpose(source: HarmonySettings, semitones: number): HarmonySettings {
    const shift = pitchClass(semitones + 6) - 6;
    if (!shift) return source;
    const tonic = KEYS.findIndex(key => key === source.rootKey);
    return {
        ...source,
        rootKey: KEYS[pitchClass(tonic + shift)],
        sequence: source.sequence.map(chord => transposeStep(chord, shift)),
    };
}
