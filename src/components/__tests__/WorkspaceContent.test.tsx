import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { WorkspaceContent, type WorkspaceContentProps } from '../WorkspaceContent';
import type { RhythmPattern } from '../../rhythms/RhythmPatterns';
import type { MidiInputView } from '../../hooks/useMidiInput';

afterEach(cleanup);

describe('WorkspaceContent', () => {
    it('passes the selected pattern grouping to the harmony panel', () => {
        const currentPattern: RhythmPattern = {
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
        const props = {
            activeTab: 'armonia',
            shown: (id: string) => id === 'harmony',
            onRestoreTabPanels: () => {},
            skin: 'classic',
            bpm: 88,
            isPlaying: false,
            currentPattern,
            canRestorePattern: false,
            onPatternUpdate: () => {},
            onRestorePattern: () => {},
            engine: {},
            mixer: {},
            harmonySummary: '7/8',
            pianoSession: {},
            trainer: {},
            onTrainerChange: () => {},
            silence: {},
            onSilenceChange: () => {},
            formas: {},
            onFormasChange: () => {},
            studySession: {},
            studyPinned: false,
            onToggleStudyPin: () => {},
            midiInput: { support: { kind: 'available' }, status: 'idle', devices: [], selected: 'all', bindings: { previous: null, next: null }, select: () => {}, connect: async () => {}, setBinding: () => {} } as MidiInputView,
            registerPianoMidiRoute: () => {},
        } as unknown as WorkspaceContentProps;

        render(<WorkspaceContent {...props} />);

        expect(screen.getByText(/7\/8 · 3 grupos de corcheas \(2\+2\+3\) por compás/)).toBeInTheDocument();
    });
});
