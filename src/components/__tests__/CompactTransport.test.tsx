import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { CompactTransport } from '../CompactTransport';
import { BeatLeds } from '../TransportControls';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';
import { PRESET_PATTERNS } from '../../rhythms/RhythmPatterns';
import { useElementOutOfView } from '../../hooks/useElementOutOfView';

const pattern = PRESET_PATTERNS.find(p => p.id === 'rock_basic')!;

const renderBar = (props: Partial<React.ComponentProps<typeof CompactTransport>> = {}) => {
    const store = createPlaybackStore();
    const handlers = { onTogglePlay: vi.fn(), onNudgeBpm: vi.fn(), onTapTempo: vi.fn() };
    const utils = render(
        <PlaybackContext.Provider value={store}>
            <CompactTransport pattern={pattern} bpm={96} isPlaying={false} {...handlers} {...props} />
        </PlaybackContext.Provider>
    );
    return { ...utils, ...handlers, store };
};

describe('CompactTransport', () => {
    afterEach(cleanup);

    it('shows tempo, rhythm and the controls', () => {
        renderBar();
        expect(screen.getByRole('toolbar', { name: 'Transporte' })).toBeInTheDocument();
        expect(screen.getByTestId('compact-bpm')).toHaveTextContent('96');
        expect(screen.getByText(pattern.name)).toBeInTheDocument();
    });

    it('plays, taps and nudges the tempo', () => {
        const { onTogglePlay, onTapTempo, onNudgeBpm } = renderBar();
        fireEvent.click(screen.getByTestId('compact-play-toggle'));
        fireEvent.click(screen.getByRole('button', { name: 'Tap tempo' }));
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Subir tempo' }), { button: 0 });
        fireEvent.pointerDown(screen.getByRole('button', { name: 'Bajar tempo' }), { button: 0 });
        expect(onTogglePlay).toHaveBeenCalled();
        expect(onTapTempo).toHaveBeenCalled();
        expect(onNudgeBpm).toHaveBeenNthCalledWith(1, 1);
        expect(onNudgeBpm).toHaveBeenNthCalledWith(2, -1);
    });

    it('offers Stop while playing and locks the tempo while the trainer runs', () => {
        renderBar({ isPlaying: true, tempoLocked: true });
        expect(screen.getByTestId('compact-play-toggle')).toHaveTextContent('DETENER');
        expect(screen.getByRole('button', { name: 'Tap tempo' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Subir tempo' })).toBeDisabled();
    });

    it.each([
        { props: { rehearsalActive: true, isPaused: true }, testId: 'compact-resume', label: 'Reanudar ensayo' },
        { props: { rehearsalActive: true, isPlaying: true, pausePending: true }, testId: 'compact-pause', label: 'Pausa al final del compás' },
        { props: { rehearsalActive: true, isPlaying: true }, testId: 'compact-pause', label: 'Pausar ensayo' },
    ])('keeps rehearsal transport action $testId accessible when its visual label is compact', ({ props, testId, label }) => {
        renderBar(props);
        expect(screen.getByTestId(testId)).toHaveAttribute('aria-label', label);
        expect(screen.getByTestId(testId).querySelector('.transport-action-label')).toBeInTheDocument();
    });

    it('renders the view control it is given', () => {
        renderBar({ viewControl: <button type="button">Vista</button> });
        expect(screen.getByRole('button', { name: 'Vista' })).toBeInTheDocument();
    });

    it('shows one seven-pulse LED row for grouped 7/8', () => {
        renderBar({ pattern: { ...pattern, timeSignature: [7, 8], subdivision: 14, grouping: [2, 2, 3] } });
        expect(screen.getAllByTestId('beat-leds')).toHaveLength(1);
        expect(screen.getByTestId('beat-leds').children).toHaveLength(7);
    });
});

describe('BeatLeds', () => {
    afterEach(cleanup);

    it('lights the current beat only while playing', () => {
        const store = createPlaybackStore();
        const view = (isPlaying: boolean) => (
            <PlaybackContext.Provider value={store}>
                <BeatLeds pattern={pattern} isPlaying={isPlaying} />
            </PlaybackContext.Provider>
        );
        const { rerender } = render(view(false));
        expect(screen.getByTestId('beat-leds')).toHaveAttribute('aria-label', '4 pulsos por compás');
        expect(document.querySelectorAll('[data-active="true"]')).toHaveLength(0);

        const stepsPerBeat = pattern.subdivision / pattern.timeSignature[0];
        act(() => store.update({ step: stepsPerBeat * 2 }));
        rerender(view(true));
        expect(screen.getByTestId('beat-leds')).toHaveAttribute('aria-label', 'Pulso 3 de 4');
        const lit = [...document.querySelectorAll('[data-active]')].map(el => el.getAttribute('data-active'));
        expect(lit).toEqual(['false', 'false', 'true', 'false']);
    });

    it.each([
        { grouping: [2, 2, 3], starts: [0, 2, 4], activeGroup: 2 },
        { grouping: [3, 2, 2], starts: [0, 3, 5], activeGroup: 1 },
    ])('marks the $grouping group starts on 7- and 14-step 7/8 grids', ({ grouping, starts, activeGroup }) => {
        for (const subdivision of [7, 14]) {
            const store = createPlaybackStore();
            const sevenEight = { ...pattern, timeSignature: [7, 8] as [number, number], subdivision, grouping };
            const view = (isPlaying: boolean) => (
                <PlaybackContext.Provider value={store}>
                    <BeatLeds pattern={sevenEight} isPlaying={isPlaying} />
                </PlaybackContext.Provider>
            );
            const { rerender, unmount } = render(view(false));
            const leds = screen.getByTestId('beat-leds');
            expect(leds.children).toHaveLength(7);
            expect(leds).toHaveAttribute('aria-label', `Compás 7/8, agrupación ${grouping.join('+')}, 7 pulsos de corchea`);
            expect([...leds.children].map(led => led.getAttribute('data-group-start')))
                .toEqual(Array.from({ length: 7 }, (_, index) => String(starts.includes(index))));

            const stepPerEighth = subdivision / 7;
            act(() => store.update({ step: stepPerEighth * 2 }));
            rerender(view(true));
            expect(screen.getByTestId('beat-leds')).toHaveAttribute(
                'aria-label',
                `Compás 7/8, agrupación ${grouping.join('+')}, pulso 3 de 7, grupo ${activeGroup} de 3`,
            );
            unmount();
        }
    });

    it.each([7, 14])('keeps legacy 7/8 with %i grid steps evenly pulsed and ungrouped', (subdivision) => {
        const store = createPlaybackStore();
        const legacySevenEight = { ...pattern, timeSignature: [7, 8] as [number, number], subdivision, grouping: undefined };
        const view = (isPlaying: boolean) => (
            <PlaybackContext.Provider value={store}>
                <BeatLeds pattern={legacySevenEight} isPlaying={isPlaying} />
            </PlaybackContext.Provider>
        );
        const { rerender } = render(view(false));
        const leds = screen.getByTestId('beat-leds');
        expect(leds.children).toHaveLength(7);
        expect(leds).toHaveAttribute('aria-label', 'Compás 7/8, agrupación 1+1+1+1+1+1+1, 7 pulsos de corchea');
        expect([...leds.children].every(led => led.getAttribute('data-group-start') === null)).toBe(true);

        const stepsPerEighth = subdivision / 7;
        act(() => store.update({ step: stepsPerEighth * 4 }));
        rerender(view(true));
        expect(screen.getByTestId('beat-leds')).toHaveAttribute(
            'aria-label',
            'Compás 7/8, agrupación 1+1+1+1+1+1+1, pulso 5 de 7',
        );
    });
});

describe('useElementOutOfView', () => {
    afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

    function Probe({ element }: { element: Element | null }) {
        return <span data-testid="out">{String(useElementOutOfView(element))}</span>;
    }

    it('follows the intersection of the element', () => {
        const target = document.createElement('div');
        let callback!: (entries: { isIntersecting: boolean }[]) => void;
        const disconnect = vi.fn();
        vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof callback) { callback = cb; } observe() {} disconnect = disconnect; });
        const { unmount } = render(<Probe element={target} />);
        expect(screen.getByTestId('out')).toHaveTextContent('false');
        act(() => callback([{ isIntersecting: false }]));
        expect(screen.getByTestId('out')).toHaveTextContent('true');
        act(() => callback([{ isIntersecting: true }]));
        expect(screen.getByTestId('out')).toHaveTextContent('false');
        unmount();
        expect(disconnect).toHaveBeenCalled();
    });

    it('stays false without an element or without IntersectionObserver', () => {
        render(<Probe element={null} />);
        expect(screen.getByTestId('out')).toHaveTextContent('false');
        cleanup();
        vi.stubGlobal('IntersectionObserver', undefined);
        render(<Probe element={document.createElement('div')} />);
        expect(screen.getByTestId('out')).toHaveTextContent('false');
    });
});
