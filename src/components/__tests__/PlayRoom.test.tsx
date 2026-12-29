import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, act } from '@testing-library/react';
import { PlayRoom } from '../PlayRoom';
import type { ExerciseLibrary } from '../../hooks/useExercises';
import type { MixerApi } from '../../hooks/useMixer';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';
import type { RhythmPattern } from '../../rhythms/RhythmPatterns';
import { STORAGE_PREFIX } from '../../state/storage';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('PlayRoom', () => {
    it('shows only the active chord while preserving neutral progression slots in 7/8', () => {
        localStorage.setItem(`${STORAGE_PREFIX}ui.showUpcomingChord.v1`, 'false');
        const pattern: RhythmPattern = {
            id: 'seven_223',
            name: 'Acentos 7/8 · 2+2+3',
            description: 'Siete corcheas agrupadas.',
            timeSignature: [7, 8],
            grouping: [2, 2, 3],
            subdivision: 7,
            instruments: ['kick', 'hihat'],
            steps: [],
            countingMode: 'numbers',
        };
        const sequence = [
            { id: 'a', degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { id: 'b', degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ];
        const library = {
            active: null,
            last: null,
            bpm: 88,
            harmony: { settings: { rootKey: 'C', sequence } },
        } as unknown as ExerciseLibrary;
        const mixer = {
            visibleChannels: [],
            channelLabels: {},
            toggleMute: vi.fn(),
        } as unknown as MixerApi;
        const store = createPlaybackStore();
        const view = (currentPattern: RhythmPattern) => (
            <PlaybackContext.Provider value={store}>
                <PlayRoom
                    pattern={currentPattern}
                    library={library}
                    mixer={mixer}
                    playing
                    locked={false}
                    toggle={vi.fn()}
                    nudge={vi.fn()}
                    tap={vi.fn()}
                    stage={vi.fn()}
                    browse={vi.fn()}
                    edit={vi.fn()}
                    clock={<span />}
                ><span /></PlayRoom>
            </PlaybackContext.Provider>
        );
        const { rerender } = render(view(pattern));

        act(() => store.update({ step: 2, chordIndex: 7 }));
        expect(screen.getByLabelText('3 pulsos')).toBeInTheDocument();
        expect(document.querySelector('.room-beats .lit')).toBe(screen.getByLabelText('3 pulsos').children[1]);
        const activeV = document.querySelector('.room-chords span[aria-current="true"]');
        expect(activeV).toHaveTextContent('G');
        expect(activeV).toHaveTextContent('V');
        expect(document.querySelectorAll('.room-chords span[aria-current="true"]')).toHaveLength(1);
        const hiddenI = document.querySelector('.room-chords span[aria-hidden="true"]');
        expect(screen.queryByLabelText('Acorde oculto')).not.toBeInTheDocument();
        expect(hiddenI).not.toHaveAttribute('aria-current');
        expect(hiddenI).toHaveTextContent('···');
        expect(hiddenI).not.toHaveTextContent('C');
        expect(hiddenI).not.toHaveTextContent('I');

        rerender(view({ ...pattern, id: 'seven_322', grouping: [3, 2, 2] }));
        expect(screen.getByLabelText('3 pulsos')).toBeInTheDocument();
        expect(document.querySelector('.room-chords span[aria-current="true"]')).toHaveTextContent('G');
        expect(document.querySelector('.room-beats .lit')).toBe(screen.getByLabelText('3 pulsos').children[0]);

        act(() => store.update({ step: 0, chordIndex: 0 }));
        const activeI = document.querySelector('.room-chords span[aria-current="true"]');
        expect(activeI).toHaveTextContent('C');
        expect(activeI).toHaveTextContent('I');
        expect(document.querySelectorAll('.room-chords span[aria-current="true"]')).toHaveLength(1);
        const hiddenV = document.querySelector('.room-chords span[aria-hidden="true"]');
        expect(screen.queryByLabelText('Acorde oculto')).not.toBeInTheDocument();
        expect(hiddenV).not.toHaveAttribute('aria-current');
        expect(hiddenV).toHaveTextContent('···');
        expect(hiddenV).not.toHaveTextContent('G');
        expect(hiddenV).not.toHaveTextContent('V');
        expect(library.harmony.settings.sequence).toBe(sequence);
    });

    it('shows chord symbol with bass for voiced inverted chords', () => {
        const pattern: RhythmPattern = {
            id: 'rock_basic',
            name: 'Rock',
            description: 'Base rock.',
            timeSignature: [4, 4],
            subdivision: 4,
            instruments: ['kick', 'hihat'],
            steps: [],
            countingMode: 'numbers',
        };
        const sequence = [
            {
                id: 'a',
                degree: 'I',
                durationUnits: 2,
                notes: ['E4', 'G4', 'C5'],
                voicing: {
                    root: 'C',
                    inversion: 1,
                    degreeIndex: 0,
                    sevenths: false,
                    rootKey: 'C',
                    mode: 'major',
                    octave: 4,
                    leading: false,
                },
            },
        ];
        const library = {
            active: null,
            last: null,
            bpm: 100,
            harmony: { settings: { rootKey: 'C', sequence } },
        } as unknown as ExerciseLibrary;
        const mixer = {
            visibleChannels: [],
            channelLabels: {},
            toggleMute: vi.fn(),
        } as unknown as MixerApi;
        const store = createPlaybackStore();
        render(
            <PlaybackContext.Provider value={store}>
                <PlayRoom
                    pattern={pattern}
                    library={library}
                    mixer={mixer}
                    playing={false}
                    locked={false}
                    toggle={vi.fn()}
                    nudge={vi.fn()}
                    tap={vi.fn()}
                    stage={vi.fn()}
                    browse={vi.fn()}
                    edit={vi.fn()}
                    clock={<span />}
                ><span /></PlayRoom>
            </PlaybackContext.Provider>
        );
        expect(document.querySelector('.room-chords span')).toHaveTextContent('C/EI');
    });
});
