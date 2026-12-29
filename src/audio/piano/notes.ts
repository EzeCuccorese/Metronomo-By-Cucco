/**
 * Note helpers for the piano: MIDI numbers, frequencies, Spanish note names,
 * scales and the computer-keyboard layout.
 *
 * (ES) Utilidades de notas para el piano: MIDI, frecuencias, nombres en español,
 * escalas y el mapeo del teclado de la computadora.
 */
import * as Note from '@tonaljs/note';
import { scaleChromas } from '../../theory/harmony';
import type { ModeId } from '../../theory/harmony';

const SPANISH_LETTERS: Record<string, string> = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };

export const MIDI_A4 = 69;

/** "C#4" / "Eb3" -> MIDI number (C4 = 60), or null when the name is not a note. */
export function noteToMidi(note: string): number | null {
    const trimmed = note.trim();
    // Tonal accepts lower-case letters and octave-less names; the app only writes "C#4".
    if (!/^[A-G]/.test(trimmed)) return null;
    return Note.midi(trimmed);
}

/** MIDI number -> "C#4" (sharps). */
export function midiToNoteName(midi: number): string {
    return Note.fromMidiSharps(midi);
}

export const midiToFrequency = (midi: number): number => 440 * Math.pow(2, (midi - MIDI_A4) / 12);

export const pitchClass = (midi: number): number => ((midi % 12) + 12) % 12;

// The 12 pitch classes parsed once by Tonal: the piano asks for these on every render.
const PITCH_CLASSES = Array.from({ length: 12 }, (_, pc) => Note.get(Note.fromMidiSharps(60 + pc)));
const parsed = (midi: number) => ({ ...PITCH_CLASSES[pitchClass(midi)], oct: Math.floor(midi / 12) - 1 });

export const isBlackKey = (midi: number): boolean => PITCH_CLASSES[pitchClass(midi)].acc !== '';

/** Visible Spanish name: "Do", "Do♯", "Sol". */
export function spanishNoteName(midi: number): string {
    const note = PITCH_CLASSES[pitchClass(midi)];
    return `${SPANISH_LETTERS[note.letter]}${note.acc ? '♯' : ''}`;
}

/** Screen-reader name with octave: "Do sostenido 4". */
export function spanishNoteLabel(midi: number): string {
    const note = parsed(midi);
    return `${SPANISH_LETTERS[note.letter]}${note.acc ? ' sostenido' : ''} ${note.oct}`;
}

// --- Scales ---

export type ScaleMode = ModeId;

/** Pitch classes (0-11) of a scale. */
export function scalePitchClasses(rootPc: number, mode: ScaleMode): Set<number> {
    return new Set(scaleChromas(rootPc, mode));
}

/** Pitch classes of a chord given as note names (invalid names are ignored). */
export function chordPitchClasses(notes: readonly string[]): Set<number> {
    const set = new Set<number>();
    notes.forEach(n => {
        const midi = noteToMidi(n);
        if (midi !== null) set.add(pitchClass(midi));
    });
    return set;
}

// --- Voice leading ---

/**
 * Picks, for every chord tone, the octave closest to the previous voicing so the
 * hand moves as little as possible (common tones stay, the rest move by step).
 * The result is sorted low -> high and kept inside [low, high].
 */
/**
 * Places extension tones strictly above the 4-note core in ascending order, avoiding
 * minor-second clashes when room remains under `ceiling`, without dropping pitch classes.
 */
function placeExtensionsAboveCore(
    extensions: readonly number[],
    core: readonly number[],
    ceiling = 96,
): number[] {
    if (extensions.length === 0) return [];
    const usedPcs = new Set(core.map(pitchClass));
    const placed: number[] = [];
    let floor = core.length > 0 ? Math.max(...core) + 1 : 60;

    for (const ext of extensions) {
        const pc = pitchClass(ext);
        if (usedPcs.has(pc)) continue;
        usedPcs.add(pc);
        let candidate = floor + pitchClass(pc - floor);
        if (candidate - (floor - 1) === 1 && candidate + 12 <= ceiling) {
            candidate += 12;
        }
        if (candidate > 108) {
            candidate -= 12;
        }
        placed.push(candidate);
        floor = candidate + 1;
    }
    return placed;
}

function voiceLeadCore(
    chord: readonly number[],
    previous: readonly number[],
    low: number,
    high: number,
): number[] {
    const center = previous.reduce((s, n) => s + n, 0) / previous.length;
    const voiced = chord.map(note => {
        const pc = pitchClass(note);
        let best = note;
        let bestCost = Infinity;
        for (let candidate = low + pitchClass(pc - low); candidate <= high; candidate += 12) {
            // Distance to the nearest previous voice, with a light pull to the previous center.
            const nearest = Math.min(...previous.map(p => Math.abs(p - candidate)));
            const cost = nearest + Math.abs(candidate - center) * 0.25;
            if (cost < bestCost) {
                bestCost = cost;
                best = candidate;
            }
        }
        return best;
    });
    return Array.from(new Set(voiced)).sort((a, b) => a - b);
}

/**
 * Picks, for every chord tone, the octave closest to the previous voicing so the
 * hand moves as little as possible (common tones stay, the rest move by step).
 * The result is sorted low -> high and kept inside [low, high]. For extended chords
 * (> 4 tones), only the 4-note core is voice-led and extensions sit above it to avoid
 * collapsing into a scale cluster.
 */
export function voiceLead(chord: readonly number[], previous: readonly number[], low = 48, high = 79): number[] {
    if (chord.length === 0) return [];
    if (previous.length === 0) return [...chord].sort((a, b) => a - b);
    if (chord.length <= 4) {
        return voiceLeadCore(chord, previous, low, high);
    }
    const core = voiceLeadCore(chord.slice(0, 4), previous.slice(0, 4), low, high);
    return [...core, ...placeExtensionsAboveCore(chord.slice(4), core)];
}

/**
 * Keeps the first chord tone (`chord[0]`) fixed as the bass voice and voice-leads the
 * upper voices strictly above it inside `[Math.max(low, bass + 1), Math.max(high, upperLow + 11)]`.
 * Common tones stay in place and other upper voices move to the nearest octave. For extended
 * chords (> 4 tones), only the 4-note core is voice-led and extensions sit above it to avoid
 * collapsing into a scale cluster.
 */
export function voiceLeadWithFixedBass(
    chord: readonly number[],
    previous: readonly number[],
    low = 48,
    high = 79,
): number[] {
    if (chord.length === 0) return [];
    const [bass, ...upper] = chord;
    if (upper.length === 0) return [bass];
    if (previous.length === 0) return [bass, ...upper];

    const hasExtensions = chord.length > 4;
    const coreUpper = hasExtensions ? upper.slice(0, 3) : upper;
    const prevPool = hasExtensions ? previous.slice(0, 4) : previous;
    const prevUpper = prevPool.length > 1 ? prevPool.slice(1) : prevPool;
    const upperLow = Math.max(low, bass + 1);
    const upperHigh = Math.max(high, upperLow + 11);
    const core = [bass, ...voiceLeadCore(coreUpper, prevUpper, upperLow, upperHigh)];
    if (!hasExtensions) return core;
    return [...core, ...placeExtensionsAboveCore(upper.slice(3), core)];
}

// --- Computer keyboard ---

/** KeyboardEvent.code -> semitones above the lowest visible C. */
export const COMPUTER_KEY_SEMITONES: Readonly<Record<string, number>> = {
    KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7,
    KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};

/** Keys that shift the playing octave. */
export const OCTAVE_KEYS: Readonly<Record<string, -1 | 1>> = { KeyZ: -1, KeyX: 1 };

/**
 * Computer-keyboard layouts. "Ableton": one row of white keys (A S D F…) with the black keys above.
 * "Tracker" (FastTracker / qwerty-hancock style): two rows, Z S X D C V… for the low octave and
 * Q 2 W 3 E R… for the one above, which covers all 25 visible keys. Octave and velocity move to
 * other keys there because Z / X / C / V are notes.
 */
export type PianoLayout = 'ableton' | 'tracker';

export interface ComputerLayout {
    /** KeyboardEvent.code -> semitones above the lowest visible C. */
    notes: Readonly<Record<string, number>>;
    octave: { down: string; up: string };
    velocity: { down: string; up: string };
}

export const COMPUTER_LAYOUTS: Readonly<Record<PianoLayout, ComputerLayout>> = {
    ableton: {
        notes: COMPUTER_KEY_SEMITONES,
        octave: { down: 'KeyZ', up: 'KeyX' },
        velocity: { down: 'KeyC', up: 'KeyV' },
    },
    tracker: {
        notes: {
            KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
            KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24,
        },
        octave: { down: 'Minus', up: 'Equal' },
        velocity: { down: 'PageDown', up: 'PageUp' },
    },
};

/** Label a key shows when the browser cannot tell us the real layout (QWERTY, Spanish Ñ). */
export function fallbackKeyLabel(code: string): string {
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    const named: Record<string, string> = { Semicolon: 'Ñ', Comma: ',', Period: '.', Slash: '/', Minus: '-', Equal: '=', PageUp: 'RePág', PageDown: 'AvPág' };
    return named[code] ?? code;
}

const SEMITONE_TO_CODE: Readonly<Record<PianoLayout, ReadonlyMap<number, string>>> = {
    ableton: new Map(Object.entries(COMPUTER_LAYOUTS.ableton.notes).map(([code, semitone]) => [semitone, code])),
    tracker: new Map(Object.entries(COMPUTER_LAYOUTS.tracker.notes).map(([code, semitone]) => [semitone, code])),
};

/** Key of a layout that plays a semitone offset, if any. */
export const computerKeyCode = (semitone: number, layout: PianoLayout = 'ableton'): string | null =>
    SEMITONE_TO_CODE[layout].get(semitone) ?? null;

/** Letter shown on the on-screen key for a semitone offset (for the hint labels). */
export function computerKeyLabel(semitone: number, layout: PianoLayout = 'ableton'): string | null {
    const code = computerKeyCode(semitone, layout);
    return code ? fallbackKeyLabel(code) : null;
}

/** Highest semitone offset a layout reaches. */
const LAYOUT_SPAN: Readonly<Record<PianoLayout, number>> = {
    ableton: Math.max(...Object.values(COMPUTER_LAYOUTS.ableton.notes)),
    tracker: Math.max(...Object.values(COMPUTER_LAYOUTS.tracker.notes)),
};
export const layoutSpan = (layout: PianoLayout): number => LAYOUT_SPAN[layout];
