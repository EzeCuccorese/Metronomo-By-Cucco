/**
 * Harmony theory on top of Tonal.js: modes, diatonic triads/sevenths, roman-numeral labels
 * and chord symbols. Pure (no React, no audio).
 *
 * (ES) Teoría armónica sobre Tonal.js: modos, tríadas y séptimas diatónicas, grados en
 * números romanos y cifrados de acordes.
 */
import * as Chord from '@tonaljs/chord';
import * as Note from '@tonaljs/note';
import * as Scale from '@tonaljs/scale';
import type { AppliedDominant, BorrowedChord, DiatonicExtension } from './harmonicRhythm';

export type ModeId =
    | 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian'
    | 'harmonic_minor' | 'melodic_minor';

export interface ModeInfo {
    id: ModeId;
    /** Scale name Tonal understands. */
    tonal: string;
    /** Label in the harmony builder. */
    label: string;
    /** Short lower-case name used next to a tonic ("Do mayor", "La menor armónica"). */
    short: string;
}

export const MODES: readonly ModeInfo[] = [
    { id: 'major', tonal: 'major', label: 'Mayor (Natural)', short: 'mayor' },
    { id: 'minor', tonal: 'minor', label: 'Menor (Natural)', short: 'menor' },
    { id: 'dorian', tonal: 'dorian', label: 'Dórico (Jazzy)', short: 'dórico' },
    { id: 'phrygian', tonal: 'phrygian', label: 'Frigio (Flamenco)', short: 'frigio' },
    { id: 'lydian', tonal: 'lydian', label: 'Lidio (Soñador)', short: 'lidio' },
    { id: 'mixolydian', tonal: 'mixolydian', label: 'Mixolidio (Bluesy)', short: 'mixolidio' },
    { id: 'locrian', tonal: 'locrian', label: 'Locrio', short: 'locrio' },
    { id: 'harmonic_minor', tonal: 'harmonic minor', label: 'Menor armónica', short: 'menor armónica' },
    { id: 'melodic_minor', tonal: 'melodic minor', label: 'Menor melódica', short: 'menor melódica' },
];

export const isModeId = (v: unknown): v is ModeId => MODES.some(m => m.id === v);

const modeInfo = (id: ModeId): ModeInfo => MODES.find(m => m.id === id) ?? MODES[0];

/** Tonics offered by the builder (spelled the way the UI always showed them). */
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** Pitch classes (0-11) of a scale built on `rootPc`. */
export function scaleChromas(rootPc: number, mode: ModeId): number[] {
    let offsets = MODE_OFFSETS.get(mode);
    if (!offsets) {
        offsets = Scale.get(`C ${modeInfo(mode).tonal}`).notes.map(n => Note.chroma(n));
        MODE_OFFSETS.set(mode, offsets);
    }
    return offsets.map(o => (o + rootPc + 12) % 12);
}

/** Semitones above the tonic of each mode, computed once per mode. */
const MODE_OFFSETS = new Map<ModeId, number[]>();

export interface BuiltChord {
    /**
     * Mode-relative roman-numeral degree (I/i .. VII/vii with quality modifiers such as
     * `°`, `+`, `ø7`, `maj7`, `7`; no modal alteration prefixes like `bII` or `#iv°`).
     */
    degree: string;
    /** Chord symbol, e.g. "Dm", "G7", "Cmaj7". */
    symbol: string;
    /** Engine-compatible note names with octave, root first (double accidentals simplified). */
    notes: string[];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** Roman numeral from the semitone distances above the chord root. */
function romanNumeral(degreeIndex: number, third: number, fifth: number, seventh: number | null): string {
    const minorThird = third === 3;
    let label = minorThird ? ROMAN[degreeIndex].toLowerCase() : ROMAN[degreeIndex];
    if (minorThird && fifth === 6) label += '°';
    else if (!minorThird && fifth === 8) label += '+';
    if (seventh === null) return label;
    if (seventh === 11) return `${label}maj7`;
    if (seventh === 10) return label.endsWith('°') ? `${label.slice(0, -1)}ø7` : `${label}7`;
    return `${label}7`; // 9 (diminished seventh): "vii°7"
}

/** Suffix of the stacked-thirds chords, keyed by the semitones of third, fifth[, seventh]. */
const SUFFIXES: Record<string, string> = {
    '4,7': '', '3,7': 'm', '3,6': 'dim', '4,8': 'aug',
    '4,7,11': 'maj7', '4,7,10': '7', '3,7,10': 'm7', '3,7,11': 'mMaj7',
    '3,6,10': 'm7b5', '3,6,9': 'dim7', '4,8,11': 'maj7#5', '4,8,10': '7#5',
};

const wrap = (value: number, mod: number): number => ((value % mod) + mod) % mod;

function normalizeInt(value: number, fallback = 0): number {
    return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function normalizeKeyName(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const stripped = trimmed.replace(/-?\d+$/, '');
    const parsed = Note.get(stripped);
    if (parsed.empty || !parsed.pc || !Number.isFinite(parsed.chroma)) return null;
    return parsed.pc;
}

function uniquePitchClasses(notes: readonly string[]): { names: string[]; chromas: number[] } {
    const names: string[] = [];
    const chromas: number[] = [];
    const seen = new Set<number>();
    for (const note of notes) {
        const name = Note.pitchClass(note);
        if (!name) continue;
        const chroma = Note.chroma(name);
        if (!Number.isFinite(chroma) || seen.has(chroma)) continue;
        seen.add(chroma);
        names.push(name);
        chromas.push(chroma);
    }
    return { names, chromas };
}

function sortedRelativeIntervals(chromas: readonly number[], rootChroma: number): string {
    return chromas
        .map(c => wrap(c - rootChroma, 12))
        .filter(interval => interval > 0)
        .sort((a, b) => a - b)
        .join(',');
}

function symbolForKnownRoot(
    names: readonly string[],
    chromas: readonly number[],
    root: string,
): string | null {
    const rootPc = normalizeKeyName(root);
    if (!rootPc) return null;
    const rootChroma = Note.chroma(rootPc);
    if (!Number.isFinite(rootChroma) || !chromas.includes(rootChroma)) return null;
    const suffix = SUFFIXES[sortedRelativeIntervals(chromas, rootChroma)];
    if (suffix === undefined) return null;
    return chromas[0] !== rootChroma ? `${rootPc}${suffix}/${names[0]}` : `${rootPc}${suffix}`;
}

/**
 * Chord symbol for `notes` (bass first). Repeated pitch classes are deduplicated.
 * When `root` is provided, stacked-thirds matching is anchored to that known root so
 * inversions keep their functional symbol (e.g. `['F4','A4','C5','D5']` with root `'D'`
 * returns `'Dm7/F'` instead of `'F6'`). Without `root`, ambiguous inversions fall back to
 * Tonal's detector without heuristic guessing.
 */
export function chordSymbol(notes: readonly string[], root?: string): string {
    const { names, chromas } = uniquePitchClasses(notes);
    if (names.length === 0) return '';

    if (root && names.length >= 3) {
        const anchored = symbolForKnownRoot(names, chromas, root);
        if (anchored !== null) return anchored;
    }

    if (names.length >= 3) {
        const suffix = SUFFIXES[sortedRelativeIntervals(chromas, chromas[0])];
        if (suffix !== undefined) return names[0] + suffix;
    }
    return Chord.detect(names)[0] ?? names[0];
}

/**
 * Diatonic chord on `degreeIndex` (0-6) of `rootKey` in `mode`, voiced upwards from `octave`.
 * Triad by default, with the seventh when `sevenths` is set.
 * Note: `octave` is the reference octave of the key tonic.
 */
export function buildDiatonicChord(
    rootKey: string, mode: ModeId, degreeIndex: number, octave: number, sevenths = false,
): BuiltChord {
    const safeDegree = wrap(normalizeInt(degreeIndex, 0), 7);
    const safeOctave = normalizeInt(octave, 4);
    const built = spellChordNotes(rootKey, mode, safeDegree, safeOctave, sevenths);
    return {
        degree: romanNumeral(built.degreeIndex, built.third, built.fifth, built.seventh),
        symbol: chordSymbol(built.notes, Note.pitchClass(built.notes[0])),
        notes: built.notes,
    };
}

export type HarmonicFunction = 'tonic' | 'subdominant' | 'dominant' | 'modal';

export interface BuildDiatonicChordOptions {
    /** Include the diatonic seventh. Defaults to false. */
    sevenths?: boolean;
    /** Inversion index (0 = root, 1..2 for triads, 1..3 for sevenths). Defaults to 0. */
    inversion?: number;
    /** Optional diatonic upper tensions (9, 11, 13). Applied only when `sevenths` is true. */
    extensions?: readonly DiatonicExtension[];
    /** Optional applied dominant (`V7/x` or `subV7/x`) targeting a non-diminished degree (requires `sevenths: true`). */
    applied?: AppliedDominant;
    /** Optional borrowed chord from a parallel mode (mutually exclusive with `applied`). */
    borrowed?: BorrowedChord;
}

export interface DiatonicChord extends BuiltChord {
    /** Normalized key tonic the chord is spelled in (e.g. "C", "Eb", "F#"). */
    rootKey: string;
    /** Mode id the chord is built from. */
    mode: ModeId;
    /** Diatonic degree index (0 = I/i .. 6 = VII/vii). */
    degreeIndex: number;
    /** Whether the chord includes the seventh. */
    sevenths: boolean;
    /** Optional diatonic upper tensions (sorted, unique) when present on a seventh chord. */
    extensions?: readonly DiatonicExtension[];
    /** Optional applied dominant metadata when this chord resolves to `degreeIndex`. */
    applied?: AppliedDominant;
    /** Optional borrowed chord metadata when borrowed from a parallel mode. */
    borrowed?: BorrowedChord;
    /** Reference octave of the key tonic (not necessarily the chord root when degree > 0). */
    octave: number;
    /** Mode-aware functional role: tonic, subdominant, dominant, or modal (contextual). */
    function: HarmonicFunction;
    /** Theoretical root pitch class (without octave), preserving double accidentals. */
    root: string;
    /** Theoretical bass pitch class (without octave). Equals `root` in root position. */
    bass: string;
    /** Effective inversion index (clamped to valid chord tones). */
    inversion: number;
    /** Intervals above the chord root in root position (e.g. ["1P", "3m", "5P", "7m"]). */
    intervals: readonly string[];
    /** Semitone offsets above the chord root in root position (e.g. [0, 3, 7, 10]). */
    semitones: readonly number[];
    /** Chord symbol in root position without slash bass, using theoretical spelling. */
    baseSymbol: string;
    /** Theoretical diatonic chord tones with original accidentals (may include `##` or `bb`). */
    spelledNotes: readonly string[];
}

export interface DiatonicChordSpec {
    /** Diatonic degree index (0..6). */
    degreeIndex: number;
    /** Include the diatonic seventh. Defaults to false. */
    sevenths?: boolean;
    /** Inversion index (0 = root, 1..2 for triads, 1..3 for sevenths). Defaults to 0. */
    inversion?: number;
    /** Reference octave of the key tonic. Defaults to the progression octave. */
    octave?: number;
}

export interface DiatonicProgression {
    /** Normalized key tonic the progression is spelled in. */
    rootKey: string;
    /** Mode id of the progression. */
    mode: ModeId;
    /** Default reference octave of the key tonic for chords that do not specify one. */
    octave: number;
    /** Ordered chords of the progression. */
    chords: readonly DiatonicChord[];
}

const MODE_FUNCTIONS: Record<ModeId, readonly HarmonicFunction[]> = {
    major: ['tonic', 'subdominant', 'tonic', 'subdominant', 'dominant', 'tonic', 'dominant'],
    minor: ['tonic', 'subdominant', 'tonic', 'subdominant', 'modal', 'tonic', 'modal'],
    harmonic_minor: ['tonic', 'subdominant', 'modal', 'subdominant', 'dominant', 'tonic', 'dominant'],
    melodic_minor: ['tonic', 'subdominant', 'modal', 'subdominant', 'dominant', 'modal', 'dominant'],
    dorian: ['tonic', 'modal', 'modal', 'subdominant', 'modal', 'modal', 'modal'],
    phrygian: ['tonic', 'modal', 'modal', 'modal', 'modal', 'modal', 'modal'],
    lydian: ['tonic', 'modal', 'modal', 'modal', 'modal', 'modal', 'modal'],
    mixolydian: ['tonic', 'modal', 'modal', 'subdominant', 'modal', 'modal', 'modal'],
    locrian: ['modal', 'modal', 'modal', 'modal', 'modal', 'modal', 'modal'],
};

const THIRD_INTERVAL: Record<number, string> = { 3: '3m', 4: '3M' };
const FIFTH_INTERVAL: Record<number, string> = { 6: '5d', 7: '5P', 8: '5A' };
const SEVENTH_INTERVAL: Record<number, string> = { 9: '7d', 10: '7m', 11: '7M' };

const EXTENSION_ORDER: readonly DiatonicExtension[] = [9, 11, 13];
const EXTENSION_STEP: Record<DiatonicExtension, number> = { 9: 8, 11: 10, 13: 12 };
const EXTENSION_INTERVAL_LABELS: Record<DiatonicExtension, Record<number, string>> = {
    9: { 13: '9m', 14: '9M', 15: '9A' },
    11: { 16: '11d', 17: '11P', 18: '11A' },
    13: { 20: '13m', 21: '13M', 22: '13A' },
};
const EXTENSION_SYMBOL_LABELS: Record<DiatonicExtension, Record<number, string>> = {
    9: { 13: 'b9', 14: '9', 15: '#9' },
    11: { 16: 'b11', 17: '11', 18: '#11' },
    13: { 20: 'b13', 21: '13', 22: '#13' },
};
const NATURAL_EXTENSION_SEMITONES: Record<DiatonicExtension, number> = { 9: 14, 11: 17, 13: 21 };
const SEVENTH_TO_EXTENSION_SUFFIX: Record<string, string> = {
    maj7: 'maj',
    '7': '',
    m7: 'm',
    mMaj7: 'mMaj',
};

function normalizeExtensions(
    extensions: readonly DiatonicExtension[] | undefined,
    sevenths: boolean,
): DiatonicExtension[] {
    if (!sevenths || !extensions || extensions.length === 0) return [];
    const selected = new Set(extensions);
    return EXTENSION_ORDER.filter(ext => selected.has(ext));
}

function isContiguousNaturalStack(
    extensions: readonly DiatonicExtension[],
    extSemitones: readonly number[],
): boolean {
    return extensions.every((ext, idx) =>
        ext === EXTENSION_ORDER[idx] && extSemitones[idx] === NATURAL_EXTENSION_SEMITONES[ext],
    );
}

function formatExtendedBaseSymbol(
    root: string,
    seventhSuffix: string,
    extensions: readonly DiatonicExtension[],
    extSemitones: readonly number[],
): string {
    if (extensions.length === 0) return `${root}${seventhSuffix}`;
    const extPrefix = SEVENTH_TO_EXTENSION_SUFFIX[seventhSuffix];
    if (extPrefix !== undefined && isContiguousNaturalStack(extensions, extSemitones)) {
        return `${root}${extPrefix}${extensions[extensions.length - 1]}`;
    }
    const labels = extensions.map((ext, idx) =>
        EXTENSION_SYMBOL_LABELS[ext][extSemitones[idx]] ?? String(ext),
    );
    return `${root}${seventhSuffix}(${labels.join(',')})`;
}

const SHARP_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

function resolveKeyScale(rootKey: string, mode: ModeId): { key: string; scale: string[] } {
    const tonalMode = modeInfo(mode).tonal;
    const normalized = normalizeKeyName(rootKey);
    if (normalized) {
        const scale = Scale.get(`${normalized} ${tonalMode}`).notes;
        if (scale.length >= 7) {
            return { key: normalized, scale };
        }
    }
    return { key: 'C', scale: Scale.get(`C ${tonalMode}`).notes };
}

function shiftNoteOctave(note: string, octaves: number): string {
    const parsed = Note.get(note);
    if (!parsed.pc || parsed.oct === undefined) return note;
    return `${parsed.pc}${parsed.oct + octaves}`;
}

function invertNotes(notes: readonly string[], inversion: number): { notes: string[]; inversion: number } {
    const count = notes.length;
    if (count === 0) return { notes: [], inversion: 0 };
    const safeInversion = normalizeInt(inversion, 0);
    const clamped = Math.max(0, Math.min(count - 1, safeInversion));
    if (clamped === 0) return { notes: [...notes], inversion: 0 };
    const head = notes.slice(clamped);
    const tail = notes.slice(0, clamped).map(n => shiftNoteOctave(n, 1));
    return { notes: [...head, ...tail], inversion: clamped };
}

function placeExtensionsAboveCore(
    coreSpelled: readonly string[],
    coreEngine: readonly string[],
    extSpelled: readonly string[],
    extEngine: readonly string[],
): { spelledNotes: string[]; notes: string[] } {
    if (extEngine.length === 0 || coreEngine.length === 0) {
        return {
            spelledNotes: [...coreSpelled, ...extSpelled],
            notes: [...coreEngine, ...extEngine],
        };
    }
    const coreTopMidi = Note.midi(coreEngine[coreEngine.length - 1]);
    const firstExtMidi = Note.midi(extEngine[0]);
    const needed = (coreTopMidi !== null && firstExtMidi !== null && firstExtMidi <= coreTopMidi)
        ? Math.floor((coreTopMidi - firstExtMidi) / 12) + 1
        : 0;
    const liftedExtSpelled = extSpelled.map(note => shiftNoteOctave(note, needed));
    const liftedExtEngine = extEngine.map(note => shiftNoteOctave(note, needed));

    const maxMidi = Note.midi(liftedExtEngine[liftedExtEngine.length - 1]);
    const dropOctaves = (maxMidi !== null && maxMidi > 119)
        ? Math.ceil((maxMidi - 119) / 12)
        : 0;
    const minCoreMidi = Note.midi(coreEngine[0]);
    const safeDrop = minCoreMidi !== null
        ? Math.min(dropOctaves, Math.max(0, Math.floor((minCoreMidi - 12) / 12)))
        : dropOctaves;

    const shift = (note: string) => safeDrop > 0 ? shiftNoteOctave(note, -safeDrop) : note;
    return {
        spelledNotes: [...coreSpelled.map(shift), ...liftedExtSpelled.map(shift)],
        notes: [...coreEngine.map(shift), ...liftedExtEngine.map(shift)],
    };
}

function chordIntervals(
    third: number,
    fifth: number,
    seventh: number | null,
    extensions: readonly DiatonicExtension[] = [],
    extSemitones: readonly number[] = [],
): { intervals: string[]; semitones: number[] } {
    const semitones = [
        0,
        third,
        fifth,
        ...(seventh === null ? [] : [seventh]),
        ...extSemitones,
    ];
    const intervals = [
        '1P',
        THIRD_INTERVAL[third] ?? `${third}st`,
        FIFTH_INTERVAL[fifth] ?? `${fifth}st`,
        ...(seventh === null ? [] : [SEVENTH_INTERVAL[seventh] ?? `${seventh}st`]),
        ...extensions.map((ext, idx) =>
            EXTENSION_INTERVAL_LABELS[ext][extSemitones[idx]] ?? `${extSemitones[idx]}st`,
        ),
    ];
    return { intervals, semitones };
}

function formatTone(name: string, targetMidi: number): string {
    const reference = Note.midi(`${name}4`) ?? 60;
    return `${name}${4 + Math.round((targetMidi - reference) / 12)}`;
}

function formatStepTone(
    scale: readonly string[],
    offsets: readonly number[],
    normalizedDegree: number,
    safeOctave: number,
    rootChroma: number,
    step: number,
): { spelled: string; engine: string; semitoneOffset: number } {
    const theoreticalName = scale[(normalizedDegree + step) % 7];
    const engineName = /(##|bb)/.test(theoreticalName)
        ? Note.simplify(theoreticalName)
        : theoreticalName;
    const semitoneOffset = offsets[(normalizedDegree + step) % 7] + 12 * Math.floor((normalizedDegree + step) / 7);
    const midi = (safeOctave + 1) * 12 + rootChroma + semitoneOffset;
    return {
        spelled: formatTone(theoreticalName, midi),
        engine: formatTone(engineName, midi),
        semitoneOffset,
    };
}

function spellChordNotes(
    rootKey: string,
    mode: ModeId,
    degreeIndex: number,
    octave: number,
    sevenths: boolean,
    extensions: readonly DiatonicExtension[] = [],
): {
    key: string;
    degreeIndex: number;
    spelledNotes: string[];
    notes: string[];
    extSpelledNotes: string[];
    extNotes: string[];
    extSemitones: number[];
    third: number;
    fifth: number;
    seventh: number | null;
} {
    const normalizedDegree = wrap(normalizeInt(degreeIndex, 0), 7);
    const safeOctave = normalizeInt(octave, 4);
    const { key, scale } = resolveKeyScale(rootKey, mode);
    const rootChroma = Note.chroma(key);
    const offsets = scale.map(n => wrap(Note.chroma(n) - rootChroma, 12));
    const coreSteps = sevenths ? [0, 2, 4, 6] : [0, 2, 4];
    const coreTones = coreSteps.map(step =>
        formatStepTone(scale, offsets, normalizedDegree, safeOctave, rootChroma, step),
    );
    const base = coreTones[0].semitoneOffset;
    const extTones = extensions.map(ext =>
        formatStepTone(scale, offsets, normalizedDegree, safeOctave, rootChroma, EXTENSION_STEP[ext]),
    );

    return {
        key,
        degreeIndex: normalizedDegree,
        spelledNotes: coreTones.map(t => t.spelled),
        notes: coreTones.map(t => t.engine),
        extSpelledNotes: extTones.map(t => t.spelled),
        extNotes: extTones.map(t => t.engine),
        extSemitones: extTones.map(t => t.semitoneOffset - base),
        third: coreTones[1].semitoneOffset - base,
        fifth: coreTones[2].semitoneOffset - base,
        seventh: sevenths ? coreTones[3].semitoneOffset - base : null,
    };
}

function shiftedOctave(rootKey: string, octave: number, semitones: number): number {
    const safeOctave = normalizeInt(octave, 4);
    const safeShift = normalizeInt(semitones, 0);
    const normalized = normalizeKeyName(rootKey);
    if (!normalized) return safeOctave;
    const chroma = Note.chroma(normalized);
    if (!Number.isFinite(chroma)) return safeOctave;
    return Math.floor(((safeOctave + 1) * 12 + chroma + safeShift) / 12) - 1;
}

/**
 * Harmonic function of a diatonic degree index (0..6). Defaults to `major` when `mode` is
 * omitted; non-functional or ambiguous modal degrees return `'modal'`. Non-finite indices
 * return `'modal'`.
 */
export function harmonicFunction(degreeIndex: number, mode: ModeId = 'major'): HarmonicFunction {
    if (!Number.isFinite(degreeIndex)) return 'modal';
    const table = MODE_FUNCTIONS[mode] ?? MODE_FUNCTIONS.major;
    return table[wrap(Math.trunc(degreeIndex), 7)];
}

/**
 * Returns whether a secondary dominant (`V7/x`) or tritone substitution (`subV7/x`)
 * can target `degreeIndex` in `(rootKey, mode)` (requires a non-diminished, non-augmented
 * diatonic triad with a perfect fifth, `fifth === 7`).
 */
export function canApplyDominant(rootKey: string, mode: ModeId, degreeIndex: number): boolean {
    if (!Number.isFinite(degreeIndex)) return false;
    const normalizedDegree = wrap(Math.trunc(degreeIndex), 7);
    const built = spellChordNotes(rootKey, mode, normalizedDegree, 4, false);
    return built.fifth === 7;
}

const APPLIED_FLAT_ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const RARE_APPLIED_ACCIDENTAL = /(##|bb|E#|B#|Fb|Cb)/;

function simplifyAppliedRoot(name: string, chroma: number): string {
    if (!name || RARE_APPLIED_ACCIDENTAL.test(name)) {
        const simplified = Note.simplify(name);
        if (simplified && !RARE_APPLIED_ACCIDENTAL.test(simplified)) return simplified;
        return APPLIED_FLAT_ROOTS[wrap(chroma, 12)];
    }
    return name;
}

function resolveAppliedRoot(targetRoot: string, targetChroma: number, kind: AppliedDominant['kind']): string {
    const raw = kind === 'tritone'
        ? Scale.get(`${targetRoot} phrygian`).notes[1]
        : Scale.get(`${targetRoot} major`).notes[4];
    const targetOffset = kind === 'tritone' ? 1 : 7;
    return simplifyAppliedRoot(raw ?? '', wrap(targetChroma + targetOffset, 12));
}

function appliedExtensionSemitones(
    kind: AppliedDominant['kind'],
    targetIsMinor: boolean,
    ext: DiatonicExtension,
): number {
    if (kind === 'tritone') {
        return ext === 11 ? 18 : NATURAL_EXTENSION_SEMITONES[ext];
    }
    if (targetIsMinor && ext === 9) return 13;
    if (targetIsMinor && ext === 13) return 20;
    return NATURAL_EXTENSION_SEMITONES[ext];
}

function appliedScaleName(kind: AppliedDominant['kind'], targetIsMinor: boolean): string {
    if (kind === 'tritone') return 'lydian dominant';
    return targetIsMinor ? 'phrygian dominant' : 'mixolydian';
}

function spellAppliedTone(theoreticalName: string, rootMidi: number, semitoneOffset: number): {
    spelled: string;
    engine: string;
} {
    const engineName = /(##|bb)/.test(theoreticalName) ? Note.simplify(theoreticalName) : theoreticalName;
    const midi = rootMidi + semitoneOffset;
    return {
        spelled: formatTone(theoreticalName, midi),
        engine: formatTone(engineName, midi),
    };
}

function buildAppliedDominantModel(
    rootKey: string,
    mode: ModeId,
    safeOctave: number,
    requestedInversion: number,
    extensions: readonly DiatonicExtension[],
    applied: AppliedDominant,
): DiatonicChord {
    const target = spellChordNotes(rootKey, mode, applied.targetDegreeIndex, safeOctave, false);
    const targetRoot = Note.pitchClass(target.spelledNotes[0]);
    const targetChroma = Note.chroma(targetRoot);
    const targetRootMidi = Note.midi(target.notes[0]) ?? (safeOctave + 1) * 12 + targetChroma;
    const targetDegree = romanNumeral(target.degreeIndex, target.third, target.fifth, null);
    const targetIsMinor = target.third === 3;

    const root = resolveAppliedRoot(targetRoot, targetChroma, applied.kind);
    const appliedRootMidi = applied.kind === 'tritone' ? targetRootMidi + 1 : targetRootMidi - 5;
    const scale = Scale.get(`${root} ${appliedScaleName(applied.kind, targetIsMinor)}`).notes;

    const coreSpecs: [number, number][] = [[0, 0], [2, 4], [4, 7], [6, 10]];
    const coreTones = coreSpecs.map(([scaleIdx, semi]) => spellAppliedTone(scale[scaleIdx] ?? root, appliedRootMidi, semi));
    const extScaleIndex: Record<DiatonicExtension, number> = { 9: 1, 11: 3, 13: 5 };
    const extSemitones = extensions.map(ext => appliedExtensionSemitones(applied.kind, targetIsMinor, ext));
    const extTones = extensions.map((ext, idx) =>
        spellAppliedTone(scale[extScaleIndex[ext]] ?? root, appliedRootMidi, extSemitones[idx]),
    );

    const { intervals, semitones } = chordIntervals(4, 7, 10, extensions, extSemitones);
    const baseSymbol = formatExtendedBaseSymbol(root, '7', extensions, extSemitones);
    const invertedSpelled = invertNotes(coreTones.map(t => t.spelled), requestedInversion);
    const invertedEngine = invertNotes(coreTones.map(t => t.engine), requestedInversion);
    const placed = placeExtensionsAboveCore(
        invertedSpelled.notes,
        invertedEngine.notes,
        extTones.map(t => t.spelled),
        extTones.map(t => t.engine),
    );
    const bass = Note.pitchClass(invertedSpelled.notes[0]) || root;
    const symbol = invertedSpelled.inversion > 0 ? `${baseSymbol}/${bass}` : baseSymbol;
    const degree = applied.kind === 'tritone' ? `subV7/${targetDegree}` : `V7/${targetDegree}`;

    return {
        rootKey: target.key,
        mode,
        degreeIndex: target.degreeIndex,
        sevenths: true,
        ...(extensions.length > 0 ? { extensions } : {}),
        applied: { kind: applied.kind, targetDegreeIndex: target.degreeIndex },
        octave: safeOctave,
        degree,
        function: 'dominant',
        root,
        bass,
        inversion: invertedSpelled.inversion,
        intervals,
        semitones,
        baseSymbol,
        symbol,
        spelledNotes: placed.spelledNotes,
        notes: placed.notes,
    };
}

const PARALLEL_MODES: Record<ModeId, readonly ModeId[]> = {
    major: ['minor', 'phrygian', 'lydian', 'mixolydian'],
    minor: ['major', 'dorian', 'phrygian', 'lydian'],
    harmonic_minor: ['major', 'dorian', 'phrygian', 'lydian'],
    melodic_minor: ['major', 'dorian', 'phrygian', 'lydian'],
    dorian: ['major', 'minor'],
    phrygian: ['major', 'minor'],
    lydian: ['major', 'minor'],
    mixolydian: ['major', 'minor'],
    locrian: ['major', 'minor'],
};

const MAJOR_DEGREE_OFFSETS = [0, 2, 4, 5, 7, 9, 11] as const;

/** Parallel modes (same tonic) offered for modal interchange from `homeMode`. */
export function parallelModesFor(homeMode: ModeId): readonly ModeId[] {
    return PARALLEL_MODES[homeMode] ?? PARALLEL_MODES.major;
}

function chromaticDegreePrefix(rootKey: string, borrowedRoot: string, degreeIndex: number): string {
    const tonicChroma = Note.chroma(normalizeKeyName(rootKey) ?? 'C');
    const borrowedChroma = Note.chroma(borrowedRoot);
    if (!Number.isFinite(tonicChroma) || !Number.isFinite(borrowedChroma)) return '';
    const actualOffset = wrap(borrowedChroma - tonicChroma, 12);
    const majorOffset = MAJOR_DEGREE_OFFSETS[wrap(degreeIndex, 7)];
    const diff = wrap(actualOffset - majorOffset + 6, 12) - 6;
    if (diff === -1) return 'b';
    if (diff === 1) return '#';
    return '';
}

function resolveBorrowedChord(
    rootKey: string,
    homeMode: ModeId,
    degreeIndex: number,
    safeOctave: number,
    options: {
        sevenths: boolean;
        inversion: number;
        extensions: readonly DiatonicExtension[];
        borrowed?: BorrowedChord;
    },
): DiatonicChord | null {
    const { borrowed } = options;
    if (!borrowed || borrowed.sourceMode === homeMode) return null;
    if (!parallelModesFor(homeMode).includes(borrowed.sourceMode)) return null;
    const sourceModel = buildDiatonicChordModel(rootKey, borrowed.sourceMode, degreeIndex, safeOctave, {
        sevenths: options.sevenths,
        inversion: options.inversion,
        extensions: options.extensions,
    });
    const prefix = chromaticDegreePrefix(sourceModel.rootKey, sourceModel.root, sourceModel.degreeIndex);
    return {
        ...sourceModel,
        mode: homeMode,
        degree: `${prefix}${sourceModel.degree}`,
        borrowed: { sourceMode: borrowed.sourceMode },
    };
}

function resolveAppliedDominant(
    rootKey: string,
    mode: ModeId,
    safeOctave: number,
    requestedInversion: number,
    sevenths: boolean,
    extensions: readonly DiatonicExtension[],
    applied?: AppliedDominant,
): DiatonicChord | null {
    if (!applied || !sevenths || !canApplyDominant(rootKey, mode, applied.targetDegreeIndex)) {
        return null;
    }
    return buildAppliedDominantModel(rootKey, mode, safeOctave, requestedInversion, extensions, applied);
}

function resolveDiatonicBaseSymbol(
    root: string,
    spelledNotes: readonly string[],
    third: number,
    fifth: number,
    seventh: number | null,
    extensions: readonly DiatonicExtension[],
    extSemitones: readonly number[],
): string {
    if (extensions.length === 0) return chordSymbol(spelledNotes, root);
    const key = seventh === null ? `${third},${fifth}` : `${third},${fifth},${seventh}`;
    return formatExtendedBaseSymbol(root, SUFFIXES[key] ?? '', extensions, extSemitones);
}

/**
 * Full transportable diatonic chord model on `degreeIndex` (0-6) of `rootKey` in `mode`.
 * Preserves theoretical diatonic spelling (including double accidentals) in `spelledNotes`,
 * `root`, `bass`, `baseSymbol` and `symbol`, while keeping `notes` simplified for the engine
 * with identical MIDI pitches.
 */
export function buildDiatonicChordModel(
    rootKey: string,
    mode: ModeId,
    degreeIndex: number,
    octave: number,
    options?: BuildDiatonicChordOptions,
): DiatonicChord {
    const safeOctave = normalizeInt(octave, 4);
    const sevenths = options?.sevenths ?? false;
    const requestedInversion = options?.inversion ?? 0;
    const extensions = normalizeExtensions(options?.extensions, sevenths);
    const appliedModel = resolveAppliedDominant(
        rootKey,
        mode,
        safeOctave,
        requestedInversion,
        sevenths,
        extensions,
        options?.applied,
    );
    if (appliedModel) return appliedModel;
    const borrowedModel = resolveBorrowedChord(rootKey, mode, degreeIndex, safeOctave, {
        sevenths,
        inversion: requestedInversion,
        extensions,
        borrowed: options?.borrowed,
    });
    if (borrowedModel) return borrowedModel;
    const built = spellChordNotes(rootKey, mode, degreeIndex, safeOctave, sevenths, extensions);
    const { intervals, semitones } = chordIntervals(
        built.third,
        built.fifth,
        built.seventh,
        extensions,
        built.extSemitones,
    );
    const degree = romanNumeral(built.degreeIndex, built.third, built.fifth, built.seventh);
    const root = Note.pitchClass(built.spelledNotes[0]);
    const baseSymbol = resolveDiatonicBaseSymbol(
        root,
        built.spelledNotes,
        built.third,
        built.fifth,
        built.seventh,
        extensions,
        built.extSemitones,
    );
    const invertedSpelled = invertNotes(built.spelledNotes, requestedInversion);
    const invertedEngine = invertNotes(built.notes, requestedInversion);
    const placed = placeExtensionsAboveCore(
        invertedSpelled.notes,
        invertedEngine.notes,
        built.extSpelledNotes,
        built.extNotes,
    );
    const bass = Note.pitchClass(invertedSpelled.notes[0]) || root;
    const symbol = invertedSpelled.inversion > 0 ? `${baseSymbol}/${bass}` : baseSymbol;

    return {
        rootKey: built.key,
        mode,
        degreeIndex: built.degreeIndex,
        sevenths,
        ...(extensions.length > 0 ? { extensions } : {}),
        octave: safeOctave,
        degree,
        function: harmonicFunction(built.degreeIndex, mode),
        root,
        bass,
        inversion: invertedSpelled.inversion,
        intervals,
        semitones,
        baseSymbol,
        symbol,
        spelledNotes: placed.spelledNotes,
        notes: placed.notes,
    };
}

/** Build a pure, transportable diatonic progression from degree specs. */
export function buildDiatonicProgression(
    rootKey: string,
    mode: ModeId,
    specs: readonly DiatonicChordSpec[],
    octave = 4,
): DiatonicProgression {
    const safeOctave = normalizeInt(octave, 4);
    const { key } = resolveKeyScale(rootKey, mode);
    const chords = specs.map(spec =>
        buildDiatonicChordModel(key, mode, spec.degreeIndex, spec.octave ?? safeOctave, {
            sevenths: spec.sevenths,
            inversion: spec.inversion,
        }),
    );
    return { rootKey: key, mode, octave: safeOctave, chords };
}

/**
 * Transpose a key name by `semitones`. Returns the normalized key (or raw input if invalid)
 * for 0 or octave shifts. Uses `KEYS` by default to match the app's canonical key spelling,
 * or explicit flat/sharp tables when `preferFlats` is provided.
 */
export function transposeKey(
    rootKey: string,
    semitones: number,
    options?: { preferFlats?: boolean },
): string {
    const finiteShift = normalizeInt(semitones, 0);
    const shift = wrap(finiteShift, 12);
    const normalized = normalizeKeyName(rootKey);
    if (shift === 0) return normalized ?? rootKey;
    if (!normalized) return rootKey;
    const chroma = Note.chroma(normalized);
    if (!Number.isFinite(chroma)) return rootKey;
    const table = options?.preferFlats === true
        ? FLAT_KEYS
        : options?.preferFlats === false
            ? SHARP_KEYS
            : KEYS;
    return table[wrap(chroma + shift, 12)];
}

/** Transpose a single `DiatonicChord` to `targetKey` without mutating the source chord. */
export function transposeChord(
    chord: DiatonicChord,
    targetKey: string,
    options?: { mode?: ModeId; octave?: number },
): DiatonicChord {
    return buildDiatonicChordModel(
        targetKey,
        options?.mode ?? chord.mode,
        chord.degreeIndex,
        options?.octave ?? chord.octave,
        { sevenths: chord.sevenths, inversion: chord.inversion },
    );
}

/** Transpose a `DiatonicProgression` to `targetKey` without mutating the source. */
export function transposeProgression(
    progression: DiatonicProgression,
    targetKey: string,
    options?: { mode?: ModeId; octave?: number },
): DiatonicProgression {
    const mode = options?.mode ?? progression.mode;
    const octave = normalizeInt(options?.octave ?? progression.octave, 4);
    const { key } = resolveKeyScale(targetKey, mode);
    const chords = progression.chords.map(chord =>
        transposeChord(chord, key, { mode, octave: options?.octave ?? chord.octave }),
    );
    return { rootKey: key, mode, octave, chords };
}

/**
 * Transpose a `DiatonicProgression` by a number of semitones without mutating the source.
 * When `options.octave` is omitted, each chord and bass voice shifts by the exact MIDI delta
 * (including octave wraps like B3 +1 -> C4, C4 -1 -> B3, and shifts of +/-12, +/-13).
 */
export function transposeProgressionBySemitones(
    progression: DiatonicProgression,
    semitones: number,
    options?: { preferFlats?: boolean; octave?: number },
): DiatonicProgression {
    const exactShift = normalizeInt(semitones, 0);
    const targetKey = transposeKey(progression.rootKey, exactShift, {
        preferFlats: options?.preferFlats,
    });
    if (options?.octave !== undefined) {
        return transposeProgression(progression, targetKey, { octave: normalizeInt(options.octave, 4) });
    }
    const { key } = resolveKeyScale(targetKey, progression.mode);
    const octave = shiftedOctave(progression.rootKey, progression.octave, exactShift);
    const chords = progression.chords.map(chord =>
        transposeChord(chord, key, {
            mode: chord.mode,
            octave: shiftedOctave(chord.rootKey, chord.octave, exactShift),
        }),
    );
    return { rootKey: key, mode: progression.mode, octave, chords };
}
