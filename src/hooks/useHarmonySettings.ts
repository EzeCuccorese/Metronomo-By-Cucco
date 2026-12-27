import type { AccompanimentStyle } from '../audio/PolyphonicSynth';
import { usePersistentState } from './usePersistentState';
import { isBoolean, isNumber, isPlainObject, isString } from '../state/storage';
import { isModeId, KEYS, type ModeId } from '../theory/harmony';
import { isHarmonyStep, type HarmonyStep } from '../theory/harmonicRhythm';

export const STYLES: { id: AccompanimentStyle; label: string }[] = [
    { id: 'pad', label: 'Pad (Sostenido)' },
    { id: 'quarters', label: 'Negras (Marcato)' },
    { id: 'offbeats', label: 'Contratiempos (Reggae/Ska)' },
    { id: 'arpeggio_8', label: 'Arpegio (8 corcheas)' },
    { id: 'zamba_base', label: 'Base Zamba' },
    { id: 'piano', label: 'Piano (bajo + acordes)' },
    { id: 'piano_arpeggio', label: 'Piano (arpegio)' },
    { id: 'band_zamba', label: 'Zamba · bajo y piano' },
    { id: 'band_bossa', label: 'Bossa · bajo y piano' },
];

export const OCTAVES = [3, 4, 5];

export interface ChordStep extends HarmonyStep { id: string }

const isChordStep = (v: unknown): v is ChordStep =>
    isPlainObject(v) && isString(v.id) && isHarmonyStep(v) &&
    v.notes.every(n => /^[A-G](#|##|b|bb)?[0-8]$/.test(n));
export const isSequence = (v: unknown): v is ChordStep[] => Array.isArray(v) && v.every(isChordStep);
const isKey = (v: unknown): v is string => isString(v) && (KEYS as readonly string[]).includes(v);
const isMode = isModeId;
const isOctave = (v: unknown): v is number => isNumber(v) && OCTAVES.includes(v);
const isVolume = (v: unknown): v is number => isNumber(v) && v >= 0 && v <= 1;
const isStyle = (v: unknown): v is AccompanimentStyle => STYLES.some(s => s.id === v);

export interface HarmonySettings {
    rootKey: string; mode: ModeId; octave: number; volume: number;
    style: AccompanimentStyle; sevenths: boolean; sequence: ChordStep[];
}

export const isHarmonySettings = (v: unknown): v is HarmonySettings =>
    isPlainObject(v) && isKey(v.rootKey) && isMode(v.mode) && isOctave(v.octave) &&
    isVolume(v.volume) && isStyle(v.style) && isBoolean(v.sevenths) && isSequence(v.sequence);

export function useHarmonySettings() {
    const [rootKey, setRootKey] = usePersistentState('harmony.key', 'C', isKey);
    const [mode, setMode] = usePersistentState<ModeId>('harmony.mode', 'major', isMode);
    const [octave, setOctave] = usePersistentState('harmony.octave', 4, isOctave);
    const [volume, setVolume] = usePersistentState('harmony.volume', 0.3, isVolume);
    const [style, setStyle] = usePersistentState<AccompanimentStyle>('harmony.style', 'pad', isStyle);
    const [sevenths, setSevenths] = usePersistentState('harmony.sevenths', false, isBoolean);
    const [sequence, setSequence] = usePersistentState<ChordStep[]>('harmony.sequence', [], isSequence);

    const settings = { rootKey, mode, octave, volume, style, sevenths, sequence };
    function restore(saved: HarmonySettings) {
        setRootKey(saved.rootKey);
        setMode(saved.mode);
        setOctave(saved.octave);
        setVolume(saved.volume);
        setStyle(saved.style);
        setSevenths(saved.sevenths);
        setSequence(saved.sequence);
    }
    return { settings, restore, setRootKey, setMode, setOctave, setVolume, setStyle, setSevenths, setSequence };
}
