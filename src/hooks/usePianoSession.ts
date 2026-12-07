import { useEffect, useRef, useState } from 'react';
import { isMelody, MELODY_BAR_OPTIONS, type Melody } from '../audio/piano/melody';
import { spanishNoteName, type PianoLayout } from '../audio/piano/notes';
import { isBoolean, isNumber, isPlainObject, isString } from '../state/storage';
import { MODES } from '../theory/harmony';
import type { MetronomeEngine } from './useMetronomeEngine';
import { VELOCITY_LEVELS } from './usePianoComputerKeyboard';
import { usePersistentState } from './usePersistentState';

interface PianoSettings {
    /** Octave of the lowest visible C (2 -> C2..C4). */
    octave: number;
    /** Computer keyboard plays the piano from anywhere (not only with focus in the panel). */
    computerKeys: boolean;
    /** "none" or "<pitch class>-<mode>", e.g. "9-minor" (La menor). */
    scale: string;
    bars: number;
    loop: boolean;
    /** Computer-keyboard letters on the keys (desktop only). Absent in older saves: on. */
    showLetters?: boolean;
    /** Velocity level (C / V) of the computer keyboard, an index of VELOCITY_LEVELS. */
    velocityLevel?: number;
    /** Computer-keyboard layout: one row (Ableton, default) or two rows (tracker). */
    layout?: PianoLayout;
}

export const MIN_OCTAVE = 2;
export const MAX_OCTAVE = 4;
const DEFAULT_SETTINGS: PianoSettings = { octave: 3, computerKeys: false, scale: 'none', bars: 2, loop: true };
const HISTORY_LIMIT = 20;

export const SCALES: { id: string; label: string }[] = [
    { id: 'none', label: 'Sin escala' },
    ...Array.from({ length: 12 }, (_, pc) => MODES.map(mode => ({
        id: `${pc}-${mode.id}`,
        label: `${spanishNoteName(pc + 60)} ${mode.short}`,
    }))).flat(),
];

const isOctave = (value: unknown) =>
    isNumber(value) && Number.isInteger(value) && value >= MIN_OCTAVE && value <= MAX_OCTAVE;
const isVelocityLevel = (value: unknown) =>
    isNumber(value) && Number.isInteger(value) && value >= 0 && value < VELOCITY_LEVELS.length;
const hasValidKeyboardOptions = (v: Record<string, unknown>) =>
    (v.showLetters === undefined || isBoolean(v.showLetters)) &&
    (v.velocityLevel === undefined || isVelocityLevel(v.velocityLevel)) &&
    (v.layout === undefined || v.layout === 'ableton' || v.layout === 'tracker');
const isSettings = (v: unknown): v is PianoSettings =>
    isPlainObject(v) && isOctave(v.octave) && isBoolean(v.computerKeys) &&
    isString(v.scale) && SCALES.some(s => s.id === v.scale) &&
    isNumber(v.bars) && (MELODY_BAR_OPTIONS as readonly number[]).includes(v.bars) &&
    isBoolean(v.loop) && hasValidKeyboardOptions(v);

const isStoredMelody = (v: unknown): v is Melody | null => v === null || isMelody(v);

/** Keeps a piano take and its undo history alive when the piano panel is hidden. */
export function usePianoSession({ setMelody: syncMelody, subscribeMelodyRecorded }: Pick<MetronomeEngine, 'setMelody' | 'subscribeMelodyRecorded'>) {
    const [settings, setSettings] = usePersistentState('piano.settings', DEFAULT_SETTINGS, isSettings);
    const [melody, setMelody] = usePersistentState<Melody | null>('piano.melody.v1', null, isStoredMelody);
    const [history, setHistory] = useState<(Melody | null)[]>([]);
    const melodyRef = useRef(melody);

    useEffect(() => { melodyRef.current = melody; }, [melody]);
    useEffect(() => { syncMelody(settings.loop ? melody : null); }, [melody, settings.loop, syncMelody]);
    useEffect(() => subscribeMelodyRecorded((take, isLateUpdate) => {
        if (!isLateUpdate) setHistory(prev => [...prev, melodyRef.current].slice(-HISTORY_LIMIT));
        setMelody(take);
        setSettings(prev => (prev.loop ? prev : { ...prev, loop: true }));
    }), [subscribeMelodyRecorded, setMelody, setSettings]);

    const replaceMelody = (next: Melody | null) => {
        setHistory(prev => [...prev, melody].slice(-HISTORY_LIMIT));
        setMelody(next);
    };

    const undo = () => {
        if (history.length === 0) return;
        setMelody(history[history.length - 1]);
        setHistory(prev => prev.slice(0, -1));
    };

    return { settings, setSettings, melody, canUndo: history.length > 0, replaceMelody, undo };
}
