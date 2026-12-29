import { useEffect } from 'react';
import type { AccompanimentStyle } from '../audio/PolyphonicSynth';
import { usePersistentState } from './usePersistentState';
import { MODES } from '../theory/harmony';
import { harmonyGrid, isHarmonySequence, type HarmonyGrid, type HarmonyStep } from '../theory/harmonicRhythm';
import type { TimeSignature } from '../rhythms/meter';
import { isNumber, isString } from '../state/storage';

/**
 * Keeps the audio engine in step with settings that are edited in the Armonía card.
 * These hooks live in App: the card may be hidden (unmounted) or folded and the sound must not change.
 * They read the very same persisted values the cards write (see `usePersistentState`, which keeps
 * every instance of a key in step), so no state needs to be threaded through the cards.
 *
 * (ES) Estos hooks viven en App: ocultar o plegar una tarjeta no cambia lo que suena.
 */

export interface HarmonyEngine {
    setHarmonyProgression: (progression: string[][], grid?: HarmonyGrid) => void;
    setHarmonySequence?: (sequence: HarmonyStep[], grouping?: readonly number[]) => void;
    setHarmonyVolume: (volume: number) => void;
    setAccompanimentStyle: (style: AccompanimentStyle) => void;
}

const isVolume = (v: unknown): v is number => isNumber(v) && v >= 0 && v <= 1;
const isStyle = (v: unknown): v is AccompanimentStyle => isString(v);


/** Pushes the chord progression, style and volume to the engine; returns a one-line summary for the folded card. */
export function useHarmonySync(
    { setHarmonyProgression, setHarmonySequence, setHarmonyVolume, setAccompanimentStyle }: HarmonyEngine,
    meter?: TimeSignature,
    grouping?: readonly number[],
): string {
    const [sequence] = usePersistentState<HarmonyStep[]>('harmony.sequence', [], isHarmonySequence);
    const [style] = usePersistentState<AccompanimentStyle>('harmony.style', 'pad', isStyle);
    const [volume] = usePersistentState('harmony.volume', 0.3, isVolume);
    const [rootKey] = usePersistentState('harmony.key', 'C', isString);
    const [mode] = usePersistentState('harmony.mode', 'major', isString);

    useEffect(() => { setAccompanimentStyle(style); }, [style, setAccompanimentStyle]);
    useEffect(() => { setHarmonyVolume(volume); }, [volume, setHarmonyVolume]);
    useEffect(() => {
        if (setHarmonySequence) {
            setHarmonySequence(sequence, grouping);
            return;
        }
        const grid = harmonyGrid(sequence, meter ?? [4, 4], grouping);
        const notes = grid.indices.map(i => sequence[i].notes);
        if (meter) setHarmonyProgression(notes, grid);
        else setHarmonyProgression(notes);
    }, [sequence, setHarmonyProgression, setHarmonySequence, meter, grouping]);

    const degrees = sequence.map(step => step.degree).join('–');
    return `${rootKey} ${MODES.find(m => m.id === mode)?.short ?? mode} · ${degrees || 'sin acordes'}`;
}
