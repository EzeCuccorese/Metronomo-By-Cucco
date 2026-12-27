import { midiToNoteName, noteToMidi, pitchClass } from '../audio/piano/notes';
import type { HarmonySettings } from '../hooks/useHarmonySettings';
import { KEYS } from './harmony';

export function transpose(source: HarmonySettings, semitones: number): HarmonySettings {
    const shift = pitchClass(semitones + 6) - 6;
    if (!shift) return source;
    const tonic = KEYS.findIndex(key => key === source.rootKey);
    return {
        ...source, rootKey: KEYS[pitchClass(tonic + shift)],
        sequence: source.sequence.map(chord => ({
            ...chord,
            notes: chord.notes.map(note => {
                const midi = noteToMidi(note);
                if (midi === null) return note;
                const pitch = midi + shift;
                return midiToNoteName(pitch < 12 ? pitch + 12 : pitch > 119 ? pitch - 12 : pitch);
            }),
        })),
    };
}
