import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within, act } from '@testing-library/react';
import { useState } from 'react';
import HarmonyBuilder from '../HarmonyBuilder';
import PianoPanel from '../PianoPanel';
import { usePianoSession } from '../../hooks/usePianoSession';
import { useHarmonySync } from '../../hooks/useEngineSync';
import { useShortcutDispatcher } from '../../shortcuts/dispatcher';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';
import { STORAGE_PREFIX } from '../../state/storage';
import { createVoicedStep } from '../../theory/chordVoicing';
import { harmonyGrid } from '../../theory/harmonicRhythm';
import type { TimeSignature } from '../../rhythms/meter';
import type { MidiInputView } from '../../hooks/useMidiInput';

const chordNotes = ['F4', 'A4', 'C5', 'D5'];
const inversionStep = createVoicedStep('C', 'major', 1, 4, true, 1, false);
const INITIAL_SEQUENCE = [
    { id: 'dm7f', ...inversionStep, durationUnits: 1 },
    { id: 'f6', degree: 'IV', notes: chordNotes, durationUnits: 1 },
];

const meters: { name: string; meter: TimeSignature; grouping?: readonly number[] }[] = [
    { name: '4/4', meter: [4, 4] },
    { name: '6/8', meter: [6, 8] },
    { name: '7/8 agrupado 2+2+3', meter: [7, 8], grouping: [2, 2, 3] },
    { name: '7/8 agrupado 3+2+2', meter: [7, 8], grouping: [3, 2, 2] },
];

function TestStudio({ meter, grouping, store, onPianoNoteOn }: { meter: TimeSignature; grouping?: readonly number[]; store: ReturnType<typeof createPlaybackStore>; onPianoNoteOn: (midi: number, velocity: number) => void }) {
    const [progression, setProgression] = useState<string[][]>([]);
    const engine = {
        harmonyProgression: progression,
        pianoStatus: 'idle' as const,
        pianoNoteOn: onPianoNoteOn,
        pianoNoteOff: vi.fn(),
        setPianoSustain: vi.fn(),
        releaseAllPianoKeys: vi.fn(),
        preloadPiano: vi.fn(),
        setMelody: vi.fn(),
        subscribeMelodyRecorded: vi.fn(() => () => {}),
        recordMelody: vi.fn(async () => {}),
        cancelMelodyRecording: vi.fn(),
        setHarmonyProgression: setProgression,
        setHarmonyVolume: vi.fn(),
        setAccompanimentStyle: vi.fn(),
    };
    useHarmonySync(engine, meter, grouping);
    const session = usePianoSession(engine as never);
    useShortcutDispatcher();

    return (
        <PlaybackContext.Provider value={store}>
            <HarmonyBuilder meter={meter} grouping={grouping} isPlaying />
            <PianoPanel engine={engine as never} isPlaying session={session} meter={meter} grouping={grouping}
                midiInput={{ support: { kind: 'available' }, status: 'idle', devices: [], selected: 'all', bindings: { previous: null, next: null }, select: () => {}, connect: async () => {}, setBinding: () => {} } as MidiInputView}
                registerPianoMidiRoute={() => {}} />
        </PlaybackContext.Provider>
    );
}

describe('harmony meter integration', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify(INITIAL_SEQUENCE));
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sevenths`, JSON.stringify(true));
        localStorage.setItem(`${STORAGE_PREFIX}piano.scale`, JSON.stringify('none'));
    });
    afterEach(cleanup);

    it.each(meters)('keeps the harmony grid, piano and fretboard aligned in $name', async ({ meter, grouping }) => {
        const store = createPlaybackStore();
        const onPianoNoteOn = vi.fn();
        const grid = harmonyGrid(INITIAL_SEQUENCE, meter, grouping);
        const secondStepSlot = grid.indices.findIndex(index => index === 1);
        expect(secondStepSlot).toBeGreaterThan(0);
        render(<TestStudio meter={meter} grouping={grouping} store={store} onPianoNoteOn={onPianoNoteOn} />);
        act(() => store.update({ chordIndex: 0 }));

        const steps = screen.getAllByTestId('harmony-step');
        expect(within(steps[0]).getByTestId('harmony-symbol')).toHaveTextContent('Dm7/F');
        expect(within(steps[1]).getByTestId('harmony-symbol')).toHaveTextContent('F6');
        expect(await screen.findByTestId('piano-chord')).toHaveTextContent('Acorde: Dm7/F');
        expect(steps[0]).toHaveAttribute('data-active', 'true');
        expect(screen.getByTestId('piano-key-62')).toHaveClass('is-root');
        expect(screen.getByTestId('piano-key-65')).not.toHaveClass('is-root');
        for (const midi of [62, 65, 69, 72]) expect(screen.getByTestId(`piano-key-${midi}`)).toHaveAttribute('data-chord', 'true');

        fireEvent.click(screen.getByRole('button', { name: 'Mostrar diapasón' }));
        const fretboardRoot = screen.getByTestId('fret-3-7'); // D4 on the G string
        expect(fretboardRoot).toHaveAttribute('data-root', 'true');
        expect(screen.getByTestId('fret-2-7')).toHaveAttribute('data-chord', 'true'); // A3

        act(() => store.update({ chordIndex: secondStepSlot }));
        expect(screen.getByTestId('piano-chord')).toHaveTextContent('Acorde: F6');
        expect(steps[1]).toHaveAttribute('data-active', 'true');
        expect(screen.getByTestId('piano-key-65')).toHaveClass('is-root');
        expect(screen.getByTestId('piano-key-62')).not.toHaveClass('is-root');
        expect(screen.getByTestId('piano-key-62')).toHaveAttribute('data-chord', 'true');
        expect(screen.getByTestId('piano-key-65')).toHaveAttribute('data-chord', 'true');
        expect(screen.getByTestId('fret-3-7')).not.toHaveAttribute('data-root', 'true');
        expect(screen.getByTestId('fret-2-3')).toHaveAttribute('data-root', 'true');

        act(() => store.update({ chordIndex: 0 }));
        expect(screen.getByTestId('piano-chord')).toHaveTextContent('Acorde: Dm7/F');
        expect(screen.getByTestId('piano-key-62')).toHaveClass('is-root');

        const pianoKey = screen.getByTestId('piano-key-62');
        fireEvent.pointerDown(pianoKey, { pointerId: 7, pointerType: 'mouse', button: 0 });
        expect(pianoKey).toHaveAttribute('aria-pressed', 'true');
        expect(onPianoNoteOn).toHaveBeenLastCalledWith(62, expect.any(Number));
        fireEvent.pointerUp(pianoKey, { pointerId: 7 });
        expect(pianoKey).toHaveAttribute('aria-pressed', 'false');

        const fretD4 = screen.getByTestId('fret-3-7');
        fireEvent.pointerDown(fretD4, { pointerId: 8, pointerType: 'mouse', button: 0 });
        expect(fretD4).toHaveAttribute('aria-pressed', 'true');
        expect(onPianoNoteOn).toHaveBeenLastCalledWith(62, expect.any(Number));
        fireEvent.pointerUp(fretD4, { pointerId: 8 });
        expect(fretD4).toHaveAttribute('aria-pressed', 'false');

        expect(screen.getByRole('combobox', { name: 'Inversión de ii7' })).toBeInTheDocument();
        fireEvent.mouseDown(within(steps[0]).getByRole('combobox', { name: 'Inversión de ii7' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Fund.' }));
        expect(within(steps[0]).getByTestId('harmony-symbol')).toHaveTextContent('Dm7');
        expect(screen.getByTestId('piano-chord')).toHaveTextContent('Acorde: Dm7');
        expect(screen.getByTestId('piano-key-62')).toHaveClass('is-root');
        expect(screen.getByTestId('piano-key-65')).toHaveAttribute('data-chord', 'true');
        expect(screen.getByTestId('fret-3-7')).toHaveAttribute('data-root', 'true');

        act(() => store.update({ chordIndex: secondStepSlot }));
        act(() => store.update({ chordIndex: 0 }));
        expect(steps[0]).toHaveAttribute('data-active', 'true');
        expect(screen.getByTestId('piano-chord')).toHaveTextContent('Acorde: Dm7');
    });
});
