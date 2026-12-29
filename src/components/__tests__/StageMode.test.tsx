import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { StageMode } from '../StageMode';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';
import { PRESET_PATTERNS } from '../../rhythms/RhythmPatterns';
import { STORAGE_PREFIX } from '../../state/storage';
import { isFullscreenSupported } from '../../hooks/useFullscreen';
import type { ChannelId } from '../../audio/instrumentChannels';

const pattern = PRESET_PATTERNS.find(p => p.id === 'rock_basic')!;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1';

function setup(props: Partial<React.ComponentProps<typeof StageMode>> = {}) {
    const store = createPlaybackStore();
    const handlers = { onClose: vi.fn(), onTogglePlay: vi.fn(), onNudgeBpm: vi.fn() };
    const view = (extra: Partial<React.ComponentProps<typeof StageMode>> = {}) => (
        <PlaybackContext.Provider value={store}>
            <StageMode open pattern={pattern} bpm={100} isPlaying={false} {...handlers} {...props} {...extra} />
        </PlaybackContext.Provider>
    );
    const utils = render(view());
    return { ...utils, ...handlers, store, rerenderWith: (extra: Partial<React.ComponentProps<typeof StageMode>>) => utils.rerender(view(extra)) };
}

const stubFullscreen = (enabled: boolean | undefined, ua?: string) => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: enabled });
    if (ua) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
};

describe('StageMode', () => {
    beforeEach(() => stubFullscreen(false));
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        Reflect.deleteProperty(document, 'fullscreenEnabled');
        Reflect.deleteProperty(document, 'fullscreenElement');
        localStorage.clear();
    });

    it('shows the tempo and rhythm big, and stays closed when not open', async () => {
        const { rerenderWith } = setup();
        expect(screen.getByRole('dialog', { name: 'Modo escenario' })).toBeInTheDocument();
        expect(screen.getByTestId('stage-bpm')).toHaveTextContent('100');
        expect(screen.getByText(pattern.name)).toBeInTheDocument();
        rerenderWith({ open: false });
        await waitFor(() => expect(screen.queryByTestId('stage-bpm')).toBeNull());
    });

    it('lights the beat that is sounding', () => {
        const { store, rerenderWith } = setup();
        expect(screen.getByTestId('stage-beats')).toHaveAttribute('aria-label', '4 pulsos por compás');
        const stepsPerBeat = pattern.subdivision / pattern.timeSignature[0];
        act(() => store.update({ step: stepsPerBeat }));
        rerenderWith({ isPlaying: true });
        expect(screen.getByTestId('stage-beats')).toHaveAttribute('aria-label', 'Pulso 2 de 4');
        const lit = [...document.querySelectorAll('[data-testid="stage-beats"] [data-active]')].map(el => el.getAttribute('data-active'));
        expect(lit).toEqual(['false', 'true', 'false', 'false']);
    });

    it('keeps the active chord and lights the correct group in 7/8 after regrouping', () => {
        const sevenEight = {
            ...pattern,
            id: 'seven_223',
            name: 'Acentos 7/8 · 2+2+3',
            timeSignature: [7, 8] as [number, number],
            grouping: [2, 2, 3],
            subdivision: 7,
        };
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store, rerenderWith } = setup({ pattern: sevenEight });

        act(() => store.update({ step: 2, chordIndex: 7 }));
        rerenderWith({ isPlaying: true });

        expect(screen.getByTestId('stage-beats')).toHaveAttribute('aria-label', 'Pulso 2 de 3');
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('V · Sol');
        const lit = [...document.querySelectorAll('[data-testid="stage-beats"] [data-active]')]
            .map(el => el.getAttribute('data-active'));
        expect(lit).toEqual(['false', 'true', 'false']);
    });

    it('never reads a beat beyond the bar, even for a transient out-of-range step', () => {
        const { store, rerenderWith } = setup();
        act(() => store.update({ step: pattern.subdivision + 3 }));
        rerenderWith({ isPlaying: true });
        const label = screen.getByTestId('stage-beats').getAttribute('aria-label')!;
        const n = Number(/Pulso (\d+) de 4/.exec(label)![1]);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(4);
    });

    it('starts and stops, nudges the tempo and closes', () => {
        const { onTogglePlay, onNudgeBpm, onClose } = setup();
        fireEvent.click(screen.getByTestId('stage-play-toggle'));
        fireEvent.pointerDown(screen.getByTestId('stage-bpm-up'), { button: 0 });
        fireEvent.pointerDown(screen.getByTestId('stage-bpm-down'), { button: 0 });
        fireEvent.click(screen.getByTestId('stage-close'));
        expect(onTogglePlay).toHaveBeenCalled();
        expect(onNudgeBpm).toHaveBeenNthCalledWith(1, 1);
        expect(onNudgeBpm).toHaveBeenNthCalledWith(2, -1);
        expect(onClose).toHaveBeenCalled();
    });

    it.each([
        { state: 'paused', props: { rehearsalActive: true, isPaused: true }, testId: 'stage-resume', label: 'Reanudar ensayo' },
        { state: 'pause pending', props: { rehearsalActive: true, isPlaying: true, pausePending: true }, testId: 'stage-pause', label: 'Pausa al final del compás' },
        { state: 'playing', props: { rehearsalActive: true, isPlaying: true }, testId: 'stage-pause', label: 'Pausar ensayo' },
    ])('keeps the $state stage action accessible for narrow layouts', ({ props, testId, label }) => {
        setup(props);
        expect(screen.getByTestId(testId)).toHaveAttribute('aria-label', label);
        expect(screen.getByTestId(testId).querySelector('.stage-transport__action-label')).toBeInTheDocument();
    });

    it('closes with Escape', () => {
        const { onClose } = setup();
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(onClose).toHaveBeenCalled();
    });

    it('locks the tempo buttons while the trainer runs and offers Stop while playing', () => {
        setup({ isPlaying: true, tempoLocked: true });
        expect(screen.getByTestId('stage-play-toggle')).toHaveTextContent('DETENER');
        expect(screen.getByTestId('stage-bpm-up')).toBeDisabled();
    });

    it('renders quick mute buttons using channel labels including Bajo', () => {
        const toggleMute = vi.fn();
        const mixer = {
            channels: [],
            channelLabels: { bombo: 'Bombo', clave: 'Clave', shaker: 'Shaker', kick: 'Bombo de batería', snare: 'Redoblante', hihat: 'Hi-hat', click: 'Click', bass: 'Bajo', synth: 'Teclado', piano: 'Piano' },
            visibleChannels: [
                { id: 'bass' as const, name: 'BAJO', volume: 0.85, pan: 0, isMuted: false },
                { id: 'synth' as const, name: 'TECLADO', volume: 0.7, pan: -0.3, isMuted: false },
            ],
            showAll: false,
            setShowAll: vi.fn(),
            view: 'console' as const,
            setView: vi.fn(),
            solo: new Set<ChannelId>(),
            toggleSolo: vi.fn(),
            setVolume: vi.fn(),
            setPan: vi.fn(),
            toggleMute,
        };
        setup({ mixer });
        fireEvent.click(screen.getByRole('button', { name: 'Silenciar Bajo' }));
        expect(toggleMute).toHaveBeenCalledWith('bass');
        expect(screen.getByRole('button', { name: 'Silenciar Teclado' })).toBeInTheDocument();
    });

    it('shows the sounding chord from the saved progression', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store, rerenderWith } = setup({ isPlaying: true });
        expect(screen.queryByTestId('stage-chord')).toBeNull();
        act(() => store.update({ chordIndex: 3 }));
        rerenderWith({ isPlaying: true });
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('V · Sol');
        act(() => store.update({ chordIndex: 9 }));
        rerenderWith({ isPlaying: true });
        expect(screen.queryByTestId('stage-chord')).toBeNull();
    });

    it('shows slash chord symbol with bass for voiced chords in inversion', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            {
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
            { degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store, rerenderWith } = setup({ isPlaying: true });
        act(() => store.update({ chordIndex: 0 }));
        rerenderWith({ isPlaying: true });
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('I · C/E');
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('Sigue V · Sol');
    });

    it('removes the upcoming chord from visual and accessible stage content when disabled', () => {
        localStorage.setItem(`${STORAGE_PREFIX}ui.showUpcomingChord.v1`, 'false');
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store } = setup({ isPlaying: true });

        act(() => store.update({ chordIndex: 0 }));
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('I · Do');
        expect(screen.queryByText(/Sigue/)).toBeNull();
        expect(screen.queryByText(/Sol/)).toBeNull();
    });

    it('keeps only the current chord in visual and accessible stage content when previews are disabled', () => {
        const sevenEight = {
            ...pattern,
            id: 'seven_223',
            timeSignature: [7, 8] as [number, number],
            grouping: [2, 2, 3],
            subdivision: 7,
        };
        localStorage.setItem(`${STORAGE_PREFIX}ui.showUpcomingChord.v1`, 'false');
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store, rerenderWith } = setup({ pattern: sevenEight, isPlaying: true });

        act(() => store.update({ step: 0, chordIndex: 0 }));
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('I · Do');
        expect(screen.queryByText(/Sigue/)).toBeNull();
        expect(screen.queryByText(/Sol/)).toBeNull();

        act(() => store.update({ step: 2, chordIndex: 7 }));
        rerenderWith({ pattern: sevenEight, isPlaying: true });
        expect(screen.getByTestId('stage-chord')).toHaveTextContent('V · Sol');
        expect(screen.queryByText(/Sigue/)).toBeNull();
        expect(screen.queryByText(/Do/)).toBeNull();
    });

    describe('fullscreen', () => {
        it('hides the button where element fullscreen is not available', () => {
            stubFullscreen(false);
            setup();
            expect(screen.queryByRole('button', { name: /pantalla completa/i })).toBeNull();
        });

        it('hides the button on iPhone even if the browser claims support', () => {
            stubFullscreen(true, IPHONE);
            expect(isFullscreenSupported()).toBe(false);
            setup();
            expect(screen.queryByRole('button', { name: /pantalla completa/i })).toBeNull();
        });

        it('offers it on other devices, enters on demand and follows the browser state', async () => {
            stubFullscreen(true, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15');
            const request = vi.fn(async () => {});
            HTMLElement.prototype.requestFullscreen = request;
            document.exitFullscreen = vi.fn(async () => {});
            setup();
            const button = await screen.findByRole('button', { name: 'Pantalla completa' });
            await act(async () => { fireEvent.click(button); });
            expect(request).toHaveBeenCalled();
            Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.body });
            act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
            const exit = screen.getByRole('button', { name: 'Salir de pantalla completa' });
            await act(async () => { fireEvent.click(exit); });
            expect(document.exitFullscreen).toHaveBeenCalled();
        });

        it('does not fail when the browser refuses fullscreen', async () => {
            stubFullscreen(true, 'Mozilla/5.0 (Macintosh)');
            HTMLElement.prototype.requestFullscreen = vi.fn(async () => { throw new Error('denied'); });
            setup();
            await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Pantalla completa' })); });
            expect(screen.getByTestId('stage-bpm')).toBeInTheDocument();
        });

        it('leaves fullscreen when closing', async () => {
            stubFullscreen(true, 'Mozilla/5.0 (Macintosh)');
            document.exitFullscreen = vi.fn(async () => {});
            Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.body });
            const { onClose } = setup();
            await act(async () => { fireEvent.click(screen.getByTestId('stage-close')); });
            expect(document.exitFullscreen).toHaveBeenCalled();
            expect(onClose).toHaveBeenCalled();
        });
    });
});
