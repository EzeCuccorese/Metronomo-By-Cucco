import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within, waitFor, waitForElementToBeRemoved } from '@testing-library/react';
import type { PlaybackEvent } from './audio/Scheduler';
import type { RhythmPattern } from './rhythms/RhythmPatterns';
import type { HarmonyStep } from './theory/harmonicRhythm';

// The real audio engine is covered by its own tests and by the Playwright suite;
// here a scripted Scheduler lets us drive the whole UI deterministically.
const { FakeScheduler } = vi.hoisted(() => {
class FakeScheduler {
    static last: FakeScheduler | null = null;
    onUpdate: ((e: PlaybackEvent) => void) | null = null;
    onStopped: (() => void) | null = null;
    pauseListener: ((state: 'pending' | 'paused' | 'idle') => void) | null = null;
    pattern: RhythmPattern | null = null;
    queued: RhythmPattern | null = null;
    patternGeneration = 0;
    playing = false;
    calls: Record<string, unknown[][]> = {};
    constructor() { FakeScheduler.last = this; }
    private record(name: string, args: unknown[]) { (this.calls[name] ??= []).push(args); }
    setPattern(p: RhythmPattern) {
        this.record('setPattern', [p]);
        if (this.playing && this.pattern && p.id !== this.pattern.id) this.queued = p;
        else if (this.pattern !== p) { this.pattern = p; this.queued = null; this.patternGeneration++; }
        else this.queued = null;
    }
    getQueuedPatternId() { return this.queued?.id ?? null; }
    getPatternGeneration() { return this.patternGeneration; }
    setTempo(bpm: number) { this.record('setTempo', [bpm]); }
    start() { this.playing = true; this.record('start', []); }
    stop() { this.playing = false; this.queued = null; this.record('stop', []); }
    pause() { this.record('pause', []); this.pauseListener?.('pending'); }
    resume() { this.playing = true; this.record('resume', []); }
    setPauseListener(cb: ((state: 'pending' | 'paused' | 'idle') => void) | null) { this.pauseListener = cb; }
    dispose() { this.record('dispose', []); }
    resetPracticeStats() {}
    whenReady() { return Promise.resolve(); }
    setOnPlaybackUpdate(cb: (e: PlaybackEvent) => void) { this.onUpdate = cb; }
    setOnStopped(cb: () => void) { this.onStopped = cb; }
    confirmPause() { this.playing = false; this.pauseListener?.('paused'); }
    setChannelVolume(...a: unknown[]) { this.record('setChannelVolume', a); }
    setChannelPan(...a: unknown[]) { this.record('setChannelPan', a); }
    setChannelMute(...a: unknown[]) { this.record('setChannelMute', a); }
    getChannelLevel() { return 0; }
    setHarmonyProgression(...a: unknown[]) { this.record('setHarmonyProgression', a); }
    setHarmonySequence(sequence: HarmonyStep[]) { this.record('setHarmonySequence', [sequence]); }
    setHarmonyVolume(...a: unknown[]) { this.record('setHarmonyVolume', a); }
    setAccompanimentStyle(...a: unknown[]) { this.record('setAccompanimentStyle', a); }
    configureTrainer(...a: unknown[]) { this.record('configureTrainer', a); }
    setSilenceMode(...a: unknown[]) { this.record('setSilenceMode', a); }
    configureFormas(...a: unknown[]) { this.record('configureFormas', a); }
    setPerformance(...a: unknown[]) { this.record('setPerformance', a); }
    playOneShot(...a: unknown[]) { this.record('playOneShot', a); }
    setMelody(...a: unknown[]) { this.record('setMelody', a); }
    setOnMelodyRecorded() {}
    getPianoStatus() { return 'idle' as const; }
    onPianoStatusChange() { return () => {}; }
    preloadPiano() { this.record('preloadPiano', []); return Promise.resolve(true); }
    pianoNoteOn(...a: unknown[]) { this.record('pianoNoteOn', a); }
    pianoNoteOff(...a: unknown[]) { this.record('pianoNoteOff', a); }
    setPianoSustain(...a: unknown[]) { this.record('setPianoSustain', a); }
    releaseAllPianoKeys() {}
    armMelodyRecording(...a: unknown[]) { this.record('armMelodyRecording', a); }
    cancelMelodyRecording() {}
    emit(partial: Partial<PlaybackEvent>) {
        this.onUpdate?.({ step: 0, patternGeneration: 0, bpm: 120, trainerBar: 0, totalBars: 0, pattern: this.pattern!, formState: null, chordIndex: -1, queuedPatternId: this.getQueuedPatternId(), melodyState: 'idle', recordingBar: 0, ...partial });
    }
}
    return { FakeScheduler };
});

vi.mock('./audio/Scheduler', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./audio/Scheduler')>();
    return { ...actual, default: FakeScheduler };
});
vi.mock('./audio/AudioContextManager', () => ({ default: { getInstance: () => ({ resume: async () => {}, onContextReplaced: () => () => {}, getOutputLatency: () => 0 }) } }));

import App from './App';
import { STORAGE_PREFIX } from './state/storage';
import { LAYOUT_TODO } from './state/layout';
import { FakeMidiAccess, stubRequestMidiAccess, unstubRequestMidiAccess } from './test/fakeMidi';

const scheduler = () => FakeScheduler.last!;
const bpmInput = () => screen.getByTestId('bpm-input') as HTMLInputElement;

const choose = async (comboboxName: string | RegExp, option: string | RegExp) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: comboboxName }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByText(option));
};
const openTab = (name: string | RegExp) => fireEvent.click(screen.getByRole('tab', { name }));

describe('App (integration with a scripted engine)', () => {
    beforeEach(() => {
        localStorage.clear();
        // Most of these tests exercise every panel: start from the layout existing users get.
        localStorage.setItem(`${STORAGE_PREFIX}ui.layout.v1`, JSON.stringify(LAYOUT_TODO));
        HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
        globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as never;
    });
    afterEach(cleanup);

    it('plays and stops with the button and the Space bar', async () => {
        render(<App />);
        const play = screen.getByTestId('play-toggle');
        await act(async () => { fireEvent.click(play); });
        expect(scheduler().playing).toBe(true);
        expect(play).toHaveTextContent('DETENER');

        await act(async () => { fireEvent.keyDown(document.body, { code: 'Space' }); });
        expect(scheduler().playing).toBe(false);
        expect(play).toHaveTextContent('INICIAR');
    });

    it('loads a preset with its recommended tempo when stopped', async () => {
        render(<App />);
        await choose('Ritmo Predefinido', 'Chacarera Trunca');
        expect(scheduler().pattern?.id).toBe('chacarera_trunca');
        expect(bpmInput().value).toBe('132');
        expect(screen.getByTestId('bpm-unit')).toHaveTextContent('♩.=88');
    });

    it('queues a preset while playing and follows the engine when it switches', async () => {
        render(<App />);
        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
        await choose('Ritmo Predefinido', 'Samba Brasilera');
        expect(scheduler().getQueuedPatternId()).toBe('samba');
        expect(screen.getByTestId('queued-pattern')).toHaveTextContent('SAMBA');

        const samba = scheduler().queued!;
        scheduler().pattern = samba;
        scheduler().queued = null;
        scheduler().patternGeneration++;
        act(() => scheduler().emit({ pattern: samba, patternGeneration: scheduler().patternGeneration, bpm: 115, totalBars: 3 }));
        expect(bpmInput().value).toBe('115');
        expect(screen.queryByTestId('queued-pattern')).toBeNull();
        openTab('Práctica y Estudio');
        expect(screen.getByTestId('bars-practiced')).toHaveTextContent('3');
    });

    it('re-selecting an edited active preset while playing queues the factory pattern on the engine', async () => {
        render(<App />);
        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });

        fireEvent.pointerDown(screen.getByTestId('cell-snare-2'), { button: 0 });
        expect(screen.getByTestId('cell-snare-2')).toHaveAttribute('aria-pressed', 'true');
        expect(scheduler().pattern?.steps.some(s => s.step === 2 && s.instrument === 'snare')).toBe(true);

        const callsBeforeRestore = scheduler().calls.setPattern.length;
        await choose('Ritmo Predefinido', 'Rock Estándar');

        expect(scheduler().calls.setPattern.length).toBeGreaterThan(callsBeforeRestore);
        expect(screen.getByTestId('cell-snare-2')).toHaveAttribute('aria-pressed', 'false');
        expect(scheduler().pattern?.steps.some(s => s.step === 2 && s.instrument === 'snare')).toBe(false);
    });

    it('commits typed BPM on Enter, clamps it and persists it', () => {
        const { unmount } = render(<App />);
        fireEvent.change(bpmInput(), { target: { value: '999' } });
        fireEvent.keyDown(bpmInput(), { key: 'Enter' });
        fireEvent.blur(bpmInput());
        expect(bpmInput().value).toBe('300');
        expect(localStorage.getItem(`${STORAGE_PREFIX}bpm`)).toBe('300');
        unmount();
        render(<App />);
        expect(bpmInput().value).toBe('300');
    });

    it('nudges the tempo with the arrow keys', () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'ArrowUp' });
        fireEvent.keyDown(document.body, { code: 'ArrowUp', shiftKey: true });
        expect(bpmInput().value).toBe('126');
    });

    it('opens the shortcut cheat sheet with ? and steps rhythms with . and ,', async () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'Period' });
        await act(async () => {});
        const next = scheduler().pattern?.id;
        fireEvent.keyDown(document.body, { code: 'Comma' });
        await act(async () => {});
        expect(scheduler().pattern?.id).not.toBe(next);
        fireEvent.keyDown(document.body, { code: 'Slash', key: '?', shiftKey: true });
        expect(await screen.findByRole('dialog', { name: 'Atajos de teclado' })).toBeInTheDocument();
    });

    it('opens the command palette with Ctrl+K and sets a typed tempo', async () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'KeyK', ctrlKey: true });
        const input = await screen.findByPlaceholderText(/Buscá un comando/);
        fireEvent.change(input, { target: { value: '88' } });
        fireEvent.click(screen.getByText('Poner tempo 88 BPM'));
        expect(bpmInput().value).toBe('88');
    });

    it('offers the view presets and panel switches in the command palette', async () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'KeyK', ctrlKey: true });
        const input = await screen.findByPlaceholderText(/Buscá un comando/);
        fireEvent.change(input, { target: { value: 'solo metr' } });
        fireEvent.click(await screen.findByText('Vista: Solo metrónomo'));
        expect(document.querySelectorAll('[data-panel]')).toHaveLength(1);
        fireEvent.keyDown(document.body, { code: 'KeyK', ctrlKey: true });
        fireEvent.change(await screen.findByPlaceholderText(/Buscá un comando/), { target: { value: 'panel: piano' } });
        fireEvent.click(await screen.findByText('Mostrar panel: Piano'));
        expect(document.querySelector('[data-panel="piano"]')).not.toBeNull();
    });

    it('Ctrl+K toggles the command palette closed again', async () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'KeyK', ctrlKey: true });
        const input = await screen.findByPlaceholderText(/Buscá un comando/);
        fireEvent.keyDown(input, { code: 'KeyK', ctrlKey: true });
        await waitForElementToBeRemoved(() => screen.queryByPlaceholderText(/Buscá un comando/));
    });

    it('sends pattern edits to the engine and persists them', () => {
        const { unmount } = render(<App />);
        const before = scheduler().calls.setPattern.length;
        fireEvent.pointerDown(screen.getByTestId('cell-snare-2'), { button: 0 });
        expect(scheduler().calls.setPattern.length).toBe(before + 1);
        expect(scheduler().pattern?.steps.some(s => s.step === 2 && s.instrument === 'snare')).toBe(true);
        unmount();

        render(<App />);
        expect(screen.getByTestId('cell-snare-2')).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'Restaurar ritmo original' }));
        expect(screen.getByTestId('cell-snare-2')).toHaveAttribute('aria-pressed', 'false');
    });

    it('enables the speed trainer and locks the tempo controls while it runs', async () => {
        render(<App />);
        openTab('Práctica y Estudio');
        fireEvent.click(screen.getByLabelText('Entrenador de velocidad'));
        const last = scheduler().calls.configureTrainer.at(-1)![0] as { active: boolean; startBpm: number };
        expect(last.active).toBe(true);
        expect(bpmInput().value).toBe(String(last.startBpm));

        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
        expect(bpmInput()).toBeDisabled();
        act(() => scheduler().emit({ trainerBar: 1, bpm: 65 }));
        expect(screen.getByTestId('trainer-status')).toHaveTextContent('Compás 2 de 4');
        expect(bpmInput().value).toBe('65');

        // Keyboard shortcuts can't fight the trainer for the tempo either.
        fireEvent.keyDown(document.body, { code: 'ArrowUp' });
        fireEvent.keyDown(document.body, { code: 'KeyT' });
        expect(bpmInput().value).toBe('65');
    });

    it('loads each song ramp from its base BPM, disables it for a song without a ramp, and restores free-practice settings on exit', async () => {
        const freeTrainer = { active: true, startBpm: 73, targetBpm: 103, barsPerStep: 3, bpmIncrement: 2, mode: 'linear' };
        const songs = [
            { id: 'ramp-song', title: 'Con rampa', chart: 'A | Am Dm E7 Am', rhythm: 'zamba', bpm: 60, shift: 0,
                tempoRamp: { targetBpm: 120, barsPerStep: 2, bpmIncrement: 10, mode: 'linear', active: false, startBpm: 38 } },
            { id: 'plain-song', title: 'Sin rampa', chart: 'A | Am Dm E7 Am', rhythm: 'bossa_nova', bpm: 92, shift: 0 },
        ];
        localStorage.setItem(`${STORAGE_PREFIX}trainer`, JSON.stringify(freeTrainer));
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(songs));
        render(<App />);

        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Con rampa · 60' }));
        expect(scheduler().calls.configureTrainer.at(-1)?.[0]).toEqual({
            active: true, startBpm: 60, targetBpm: 120, barsPerStep: 2, bpmIncrement: 10, mode: 'linear',
        });
        expect(bpmInput().value).toBe('60');

        await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
        openTab('Práctica y Estudio');
        fireEvent.click(screen.getByTestId('panel-toggle-practice'));
        fireEvent.change(screen.getByRole('spinbutton', { name: 'BPM objetivo' }), { target: { value: '125' } });
        expect(scheduler().calls.configureTrainer.at(-1)?.[0]).toEqual({
            active: true, startBpm: 60, targetBpm: 125, barsPerStep: 2, bpmIncrement: 10, mode: 'linear',
        });
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}trainer`)!)).toEqual(freeTrainer);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.v1`)!)[0].tempoRamp).toEqual({
            targetBpm: 120, barsPerStep: 2, bpmIncrement: 10, mode: 'linear', active: false, startBpm: 38,
        });

        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Sin rampa · 92' }));
        expect(scheduler().calls.configureTrainer.at(-1)?.[0]).toMatchObject({ active: false, startBpm: 92 });
        expect(bpmInput().value).toBe('92');

        await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
        openTab('Armonía y Piano');
        await choose('Estilo', 'Pad (Sostenido)');
        expect(scheduler().calls.configureTrainer.at(-1)?.[0]).toEqual(freeTrainer);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}trainer`)!)).toEqual(freeTrainer);
    });

    it('pauses and resumes a song rehearsal without resetting the trainer, and keeps stop separate', async () => {
        const songs = [{ id: 'ramp-song', title: 'Con rampa', chart: 'A | Am Dm E7 Am', rhythm: 'zamba', bpm: 60, shift: 0,
            tempoRamp: { targetBpm: 120, barsPerStep: 2, bpmIncrement: 10, mode: 'linear', active: false, startBpm: 60 } }];
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(songs));
        render(<App />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Con rampa · 60' }));
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
        act(() => scheduler().emit({ bpm: 80, trainerBar: 2, totalBars: 4 }));
        expect(bpmInput().value).toBe('80');

        fireEvent.click(screen.getByTestId('pause-button'));
        expect(scheduler().calls.pause).toHaveLength(1);
        expect(screen.getByTestId('pause-button')).toHaveTextContent('PAUSANDO');
        act(() => scheduler().confirmPause());
        expect(screen.getByTestId('resume-button')).toBeInTheDocument();
        expect(bpmInput().value).toBe('80');
        fireEvent.keyDown(document.body, { code: 'Space' });
        await act(async () => {});
        expect(scheduler().calls.resume).toHaveLength(1);
        expect(scheduler().calls.start).toHaveLength(1);
        expect(bpmInput().value).toBe('80');

        fireEvent.click(screen.getByTestId('pause-button'));
        act(() => scheduler().confirmPause());
        fireEvent.click(screen.getByTestId('stop-button'));
        expect(scheduler().calls.stop).toHaveLength(1);
        expect(screen.getByTestId('play-toggle')).toHaveTextContent('INICIAR');
        expect(bpmInput().value).toBe('60');
    });

    it('configures silence mode and folk forms, and shows the form progress', async () => {
        render(<App />);
        openTab('Práctica y Estudio');
        fireEvent.click(screen.getByTestId('panel-toggle-practice'));
        fireEvent.click(screen.getByLabelText('Compases en silencio'));
        expect(scheduler().calls.setSilenceMode.at(-1)).toEqual([true, 0.3]);

        fireEvent.click(screen.getByLabelText('Formas folclóricas'));
        await choose('Forma', 'Zamba');
        expect(scheduler().calls.configureFormas.at(-1)).toEqual([true, 'Zamba', 8]);

        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
        act(() => scheduler().emit({ formState: { sectionName: 'ESTROFA 1', sectionBar: 2, sectionTotalBars: 12, totalFormBars: 12, part: 1, isFinal: false } }));
        expect(screen.getByTestId('form-status')).toHaveTextContent('ESTROFA 1');
        expect(screen.getByTestId('form-status')).toHaveTextContent('Compás 3 / 12');

        act(() => scheduler().onStopped!());
        expect(screen.getByTestId('play-toggle')).toHaveTextContent('INICIAR');
    });

    it('builds a harmony progression and highlights the sounding chord', async () => {
        render(<App />);
        openTab('Armonía y Piano');
        fireEvent.click(screen.getByText('IV'));
        fireEvent.click(screen.getByText('V'));
        const sequence = scheduler().calls.setHarmonySequence.at(-1)![0] as HarmonyStep[];
        expect(sequence).toHaveLength(2);
        expect(sequence.map(step => step.degree)).toEqual(['IV', 'V']);
        expect(sequence.every(step => step.durationUnits === 2 && step.notes.length > 0)).toBe(true);

        await choose('Estilo', 'Base Zamba');
        expect(scheduler().calls.setAccompanimentStyle.at(-1)).toEqual(['zamba_base']);

        await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
        act(() => scheduler().emit({ chordIndex: 2 }));
        const steps = screen.getAllByTestId('harmony-step');
        expect(steps[1]).toHaveAttribute('data-active', 'true');

        fireEvent.click(screen.getByRole('button', { name: 'Quitar IV' }));
        expect(screen.getAllByTestId('harmony-step')).toHaveLength(1);
    });

    it('opens the rhythm library and selects a rhythm with the keyboard', async () => {
        render(<App />);
        fireEvent.click(screen.getByRole('button', { name: 'Biblioteca de Ritmos' }));
        const card = await screen.findByTestId('genre-card-zamba');
        fireEvent.click(card);
        expect(scheduler().pattern?.id).toBe('zamba');
    });

    it('previews instruments through the accessible buttons', () => {
        render(<App />);
        fireEvent.click(screen.getByRole('button', { name: 'Tocar bombo legüero (aro)' }));
        return Promise.resolve().then(() => {
            expect(scheduler().calls.playOneShot.at(-1)).toEqual(['rim', undefined]);
        });
    });

    it('adds and completes a study task', async () => {
        render(<App />);
        openTab('Práctica y Estudio');
        fireEvent.click(screen.getByRole('button', { name: 'Agregar tarea' }));
        fireEvent.change(await screen.findByLabelText('Título de la tarea'), { target: { value: 'Escalas' } });
        fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
        expect(screen.getByText('Escalas')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Completar Escalas' }));
        expect(screen.getByRole('button', { name: 'Reabrir Escalas' })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}study.tasks`)!)[0].isCompleted).toBe(true);
    });

    it('releases the engine when unmounted', () => {
        const { unmount } = render(<App />);
        const s = scheduler();
        unmount();
        expect(s.calls.dispose).toHaveLength(1);
    });

    describe('hiding or folding panels never changes the sound', () => {
        const put = (key: string, value: unknown) => localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
        const chord = { id: 'a', degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] };
        const take = { bars: 1, subdivision: 4, notes: [{ step: 0, midi: 60, velocity: 0.9, length: 1 }] };

        it('applies the stored mix, progression and melody with those panels hidden from the start', () => {
            put('ui.layout.v1', { panels: { mixer: 'hidden', harmony: 'hidden', piano: 'hidden' } });
            put('harmony.sequence', [chord]);
            put('harmony.style', 'zamba_base');
            put('piano.melody.v1', take);
            put('mixer', {
                clickRulePatternId: 'metronome',
                channels: [{ id: 'bombo', name: 'BOMBO', volume: 0.4, pan: 0, isMuted: true }],
            });
            render(<App />);
            expect(screen.queryByRole('region', { name: 'Mezclador' })).toBeNull();
            expect(screen.queryByRole('region', { name: 'Armonía' })).toBeNull();
            const calls = scheduler().calls;
            expect(calls.setChannelMute).toContainEqual(['bombo', true]);
            expect(calls.setChannelVolume).toContainEqual(['bombo', 0.4]);
            expect(calls.setHarmonySequence.at(-1)).toEqual([[chord]]);
            expect(calls.setAccompanimentStyle.at(-1)).toEqual(['zamba_base']);
            expect(calls.setMelody.at(-1)).toEqual([take]);
        });

        it('keeps the progression and the mutes when the panels are hidden and folded at run time', () => {
            render(<App />);
            openTab('Armonía y Piano');
            fireEvent.click(screen.getByText('IV'));
            openTab('Mezclador');
            fireEvent.click(screen.getByTestId('mute-kick'));
            const sequence = scheduler().calls.setHarmonySequence.at(-1)![0] as HarmonyStep[];
            expect(sequence).toHaveLength(1);
            expect(sequence[0].degree).toBe('IV');

            // Fold the mixer, hide the harmony card.
            fireEvent.click(screen.getByTestId('panel-toggle-mixer'));
            openTab('Armonía y Piano');
            fireEvent.click(screen.getByRole('button', { name: 'Opciones de Armonía' }));
            fireEvent.click(screen.getByRole('menuitem', { name: 'Ocultar panel' }));
            expect(screen.queryByTestId('harmony-step')).toBeNull();
            expect(scheduler().calls.setHarmonySequence.at(-1)![0]).toEqual(sequence);
            expect(scheduler().calls.setChannelMute.at(-1)).toEqual(['kick', true]);

            // Hide the mixer too, then change rhythm: the click rule still applies to the engine.
            openTab('Mezclador');
            fireEvent.click(screen.getByRole('button', { name: 'Opciones de Mezclador' }));
            fireEvent.click(screen.getByRole('menuitem', { name: 'Ocultar panel' }));
            expect(screen.queryByTestId('mute-click')).toBeNull();
            return choose('Ritmo Predefinido', 'Chacarera Trunca').then(() => {
                expect(scheduler().calls.setChannelMute).toContainEqual(['click', true]);
                expect(scheduler().calls.setChannelMute.filter(c => c[0] === 'kick').at(-1)).toEqual(['kick', true]);
            });
        });

        const openView = () => fireEvent.click(screen.getByTestId('view-menu-button'));

        it('restores a hidden panel from the Vista menu, with its state intact', () => {
            put('harmony.sequence', [chord]);
            put('ui.layout.v1', { panels: { harmony: 'hidden' } });
            render(<App />);
            expect(screen.queryByTestId('harmony-step')).toBeNull();
            openView();
            fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Armonía' }));
            expect(screen.getAllByTestId('harmony-step')).toHaveLength(1);
        });

        it('hides every panel leaving no cards at all', () => {
            put('ui.layout.v1', { panels: { pulse: 'hidden', instruments: 'hidden', sequencer: 'hidden', mixer: 'hidden', practice: 'hidden', harmony: 'hidden', study: 'hidden', piano: 'hidden' } });
            render(<App />);
            expect(document.querySelectorAll('[data-panel]')).toHaveLength(0);
        });
    });

    describe('view presets', () => {
        const openView = () => fireEvent.click(screen.getByTestId('view-menu-button'));
        const panels = () => [...document.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-panel], .area-study [data-panel]')]
            .map(r => r.getAttribute('aria-label'));

        it('gives a new user "Ritmos"', () => {
            localStorage.clear();
            render(<App />);
            expect(panels()).toEqual(['Pulso', 'Instrumentos', 'Secuenciador']);
            expect(screen.getByTestId('tab-ritmos')).toHaveAttribute('aria-selected', 'true');
            expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}ui.layout.v1`)!).preset).toBe('ritmos');
        });

        it('gives people who already have saved settings "Todo"', () => {
            localStorage.clear();
            localStorage.setItem(`${STORAGE_PREFIX}bpm`, '90');
            render(<App />);
            expect(panels()).toEqual(['Pulso', 'Instrumentos', 'Secuenciador']);
            openView();
            expect(screen.getByRole('menuitemradio', { name: 'Todo' })).toHaveAttribute('aria-checked', 'true');
        });

        it('switches presets and falls back to Personalizado when a panel is toggled by hand', () => {
            render(<App />);
            openView();
            fireEvent.click(screen.getByRole('menuitemradio', { name: 'Solo metrónomo' }));
            expect(panels()).toEqual(['Pulso']);
            openTab('Mezclador');
            openTab('Ritmos');
            expect(panels()).toEqual(['Pulso']);
            openView();
            fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Piano' }));
            expect(panels()).toEqual(['Piano']);
            openView();
            expect(screen.getByRole('menuitemradio', { name: 'Personalizado' })).toHaveAttribute('aria-checked', 'true');
            // Trying another preset does not lose the custom arrangement.
            fireEvent.click(screen.getByRole('menuitemradio', { name: 'Estudio' }));
            openView();
            fireEvent.click(screen.getByRole('menuitemradio', { name: 'Personalizado' }));
            openTab('Armonía y Piano');
            expect(panels()).toEqual(['Piano']);
        });

        it('restores the factory preset when re-selecting an edited preset from the header dropdown', async () => {
            render(<App />);
            // Modify a cell on Rock Estándar
            const cell = screen.getByTestId('cell-kick-2');
            fireEvent.pointerDown(cell, { button: 0 });
            expect(screen.getByTestId('cell-kick-2')).toHaveAttribute('aria-pressed', 'true');

            // Re-selecting Rock Estándar restores the factory steps
            fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Ritmo Predefinido' }));
            fireEvent.click(within(await screen.findByRole('listbox')).getByText('Rock Estándar'));
            expect(screen.getByTestId('cell-kick-2')).toHaveAttribute('aria-pressed', 'false');
        });

        it('keeps edits when switching to another rhythm and back', async () => {
            render(<App />);
            fireEvent.pointerDown(screen.getByTestId('cell-kick-2'), { button: 0 });
            await choose('Ritmo Predefinido', 'Metronome (4/4)');
            await choose('Ritmo Predefinido', 'Rock Estándar');
            expect(screen.getByTestId('cell-kick-2')).toHaveAttribute('aria-pressed', 'true');
        });

        it('keeps a connected MIDI keyboard playing when switching to the mixer', async () => {
            const access = new FakeMidiAccess();
            const keyboard = access.plug('keys', 'Test keyboard');
            stubRequestMidiAccess(access);
            try {
                render(<App />);
                openTab('Armonía y Piano');
                fireEvent.click(screen.getByTestId('midi-connect'));
                expect(await screen.findByTestId('midi-status')).toHaveTextContent('Test keyboard');
                openTab('Mezclador');
                expect(screen.queryByRole('region', { name: 'Piano' })).toBeNull();
                await act(async () => { keyboard.send(0x90, 60, 127); });
                expect(scheduler().calls.pianoNoteOn.at(-1)).toEqual([60, 1]);
            } finally {
                unstubRequestMidiAccess();
            }
        });

        it('navigates the current setlist with MIDI while the piano panel is hidden', async () => {
            const songs = [
                { id: 'midi-one', title: 'MIDI Uno', chart: 'A | Am Dm E7 Am', rhythm: 'zamba', bpm: 70, shift: 0 },
                { id: 'midi-two', title: 'MIDI Dos', chart: 'A | Am Dm E7 Am', rhythm: 'bossa_nova', bpm: 90, shift: 0 },
            ];
            const access = new FakeMidiAccess();
            const keyboard = access.plug('keys', 'Test keyboard');
            const request = stubRequestMidiAccess(access);
            localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(songs));
            localStorage.setItem(`${STORAGE_PREFIX}midi.navigation.bindings.v1`, JSON.stringify({
                previous: null, next: { kind: 'cc', number: 20, channel: 0 },
            }));
            try {
                render(<App />);
                fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
                fireEvent.click(screen.getByRole('button', { name: 'MIDI Uno · 70' }));
                await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
                openTab('Armonía y Piano');
                fireEvent.click(screen.getByTestId('midi-connect'));
                expect(await screen.findByTestId('midi-status')).toHaveTextContent('Test keyboard');
                fireEvent.click(screen.getByRole('button', { name: 'Opciones de Piano' }));
                fireEvent.click(await screen.findByRole('menuitem', { name: 'Ocultar panel' }));
                expect(screen.queryByRole('region', { name: 'Piano' })).toBeNull();
                openTab('Mezclador');
                const pianoCallsBefore = scheduler().calls.pianoNoteOn?.length ?? 0;
                await act(async () => {
                    keyboard.send(0x90, 60, 100);
                    keyboard.send(0xb0, 20, 127);
                    keyboard.send(0xb0, 20, 0);
                });
                await waitFor(() => expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`) ?? '{}').id).toBe('midi-two'));
                expect(scheduler().calls.pianoNoteOn?.length ?? 0).toBe(pianoCallsBefore);
                expect(request).toHaveBeenCalledTimes(1);
            } finally {
                unstubRequestMidiAccess();
            }
        });

        it('keeps playback running when the MIDI pedal advances to another song', async () => {
            const songs = [
                { id: 'midi-play-one', title: 'MIDI Play Uno', chart: 'A | Am Dm E7 Am', rhythm: 'zamba', bpm: 70, shift: 0 },
                { id: 'midi-play-two', title: 'MIDI Play Dos', chart: 'A | Am Dm E7 Am', rhythm: 'bossa_nova', bpm: 90, shift: 0 },
            ];
            const access = new FakeMidiAccess();
            const keyboard = access.plug('keys', 'Test keyboard');
            const request = stubRequestMidiAccess(access);
            localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(songs));
            localStorage.setItem(`${STORAGE_PREFIX}midi.navigation.bindings.v1`, JSON.stringify({
                previous: null, next: { kind: 'cc', number: 20, channel: 0 },
            }));
            try {
                render(<App />);
                fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
                fireEvent.click(screen.getByRole('button', { name: 'MIDI Play Uno · 70' }));
                await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
                openTab('Armonía y Piano');
                fireEvent.click(screen.getByTestId('midi-connect'));
                expect(await screen.findByTestId('midi-status')).toHaveTextContent('Test keyboard');
                await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
                expect(scheduler().playing).toBe(true);
                const startsBeforeNavigation = scheduler().calls.start.length;

                await act(async () => {
                    keyboard.send(0xb0, 20, 127);
                    keyboard.send(0xb0, 20, 0);
                });

                await waitFor(() => expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`) ?? '{}').id).toBe('midi-play-two'));
                await waitFor(() => expect(scheduler().playing).toBe(true));
                expect(scheduler().calls.start.length).toBe(startsBeforeNavigation + 1);
                expect(request).toHaveBeenCalledTimes(1);
            } finally {
                unstubRequestMidiAccess();
            }
        });

        it('does not restart playback when MIDI navigation has no destination', async () => {
            const songs = [
                { id: 'midi-solo', title: 'MIDI Solo', chart: 'A | Am Dm E7 Am', rhythm: 'zamba', bpm: 70, shift: 0 },
            ];
            const access = new FakeMidiAccess();
            const keyboard = access.plug('keys', 'Test keyboard');
            const request = stubRequestMidiAccess(access);
            localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(songs));
            localStorage.setItem(`${STORAGE_PREFIX}midi.navigation.bindings.v1`, JSON.stringify({
                previous: null, next: { kind: 'cc', number: 20, channel: 0 },
            }));
            try {
                render(<App />);
                fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
                fireEvent.click(screen.getByRole('button', { name: 'MIDI Solo · 70' }));
                await waitForElementToBeRemoved(() => screen.queryByRole('dialog'));
                openTab('Armonía y Piano');
                fireEvent.click(screen.getByTestId('midi-connect'));
                expect(await screen.findByTestId('midi-status')).toHaveTextContent('Test keyboard');
                await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
                expect(scheduler().playing).toBe(true);
                const startsBeforeNavigation = scheduler().calls.start.length;
                const selectionBeforeNavigation = localStorage.getItem(`${STORAGE_PREFIX}songs.selection`);

                await act(async () => {
                    keyboard.send(0xb0, 20, 127);
                    keyboard.send(0xb0, 20, 0);
                });

                expect(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)).toBe(selectionBeforeNavigation);
                expect(scheduler().playing).toBe(true);
                expect(scheduler().calls.start.length).toBe(startsBeforeNavigation);
                expect(request).toHaveBeenCalledTimes(1);
            } finally {
                unstubRequestMidiAccess();
            }
        });

        it('pins and unpins Study via the top-left trigger pop-up without losing timer state', async () => {
            render(<App />);
            expect(document.querySelector('[data-panel="study"]')).toBeNull();
            fireEvent.click(screen.getByTestId('study-trigger'));
            const dialog = await screen.findByRole('dialog', { name: 'Estudio y Pomodoro' });
            expect(dialog).toBeVisible();
            fireEvent.click(within(dialog).getByTestId('study-pin-toggle'));
            expect(document.querySelector('[data-panel="study"]')).not.toBeNull();

            const dock = document.querySelector('.area-study') as HTMLElement;
            fireEvent.click(within(dock).getByTestId('study-pin-toggle'));
            expect(document.querySelector('[data-panel="study"]')).toBeNull();
        });

        it('switches workspace tabs and skins with persistence', async () => {
            const { unmount } = render(<App />);
            openTab('Mezclador');
            expect(screen.getByRole('region', { name: 'Mezclador' })).toBeVisible();
            fireEvent.click(screen.getByTestId('skin-switcher'));
            fireEvent.click(await screen.findByTestId('skin-option-cosmos'));
            expect(document.documentElement.dataset.skin).toBe('cosmos');
            unmount();

            render(<App />);
            expect(screen.getByTestId('tab-mezcla')).toHaveAttribute('aria-selected', 'true');
            expect(document.documentElement.dataset.skin).toBe('cosmos');
        });

        it('keeps the sound of a hidden mixer and harmony when a preset hides them', () => {
            render(<App />);
            openTab('Armonía y Piano');
            fireEvent.click(screen.getByText('IV'));
            const sequence = scheduler().calls.setHarmonySequence.at(-1)![0] as HarmonyStep[];
            expect(sequence).toHaveLength(1);
            expect(sequence[0].degree).toBe('IV');
            openView();
            fireEvent.click(screen.getByRole('menuitemradio', { name: 'Solo metrónomo' }));
            expect(screen.queryByTestId('harmony-step')).toBeNull();
            expect(scheduler().calls.setHarmonySequence.at(-1)![0]).toEqual(sequence);
        });
    });

    describe('sticky transport and pocket mode', () => {
        const stubObserver = () => {
            let callback!: (entries: { isIntersecting: boolean }[]) => void;
            vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof callback) { callback = cb; } observe() {} disconnect() {} });
            return (visible: boolean) => act(() => callback([{ isIntersecting: visible }]));
        };
        afterEach(() => vi.unstubAllGlobals());

        it('shows the compact bar only while the header is scrolled away, and it drives the same transport', async () => {
            const setHeaderVisible = stubObserver();
            render(<App />);
            expect(screen.queryByTestId('compact-transport')).toBeNull();
            setHeaderVisible(false);
            const bar = screen.getByTestId('compact-transport');
            await act(async () => { fireEvent.click(within(bar).getByTestId('compact-play-toggle')); });
            expect(scheduler().playing).toBe(true);
            expect(screen.getByTestId('play-toggle')).toHaveTextContent('DETENER');
            fireEvent.pointerDown(within(bar).getByRole('button', { name: 'Subir tempo' }), { button: 0 });
            expect(bpmInput().value).toBe('121');
            expect(within(bar).getByTestId('compact-bpm')).toHaveTextContent('121');
            setHeaderVisible(true);
            expect(screen.queryByTestId('compact-transport')).toBeNull();
        });

        it('the pocket-mode − and + buttons step the tempo and are blocked by the speed trainer', async () => {
            render(<App />);
            fireEvent.pointerDown(screen.getByTestId('bpm-up'), { button: 0 });
            fireEvent.pointerDown(screen.getByTestId('bpm-down'), { button: 0 });
            fireEvent.pointerDown(screen.getByTestId('bpm-down'), { button: 0 });
            expect(bpmInput().value).toBe('119');

            openTab('Práctica y Estudio');
            fireEvent.click(screen.getByLabelText('Entrenador de velocidad'));
            await act(async () => { fireEvent.click(screen.getByTestId('play-toggle')); });
            expect(screen.getByTestId('bpm-up')).toBeDisabled();
        });
    });

    it('opens the stage mode from the Vista menu and closes it again', async () => {
        render(<App />);
        fireEvent.click(screen.getByTestId('view-menu-button'));
        fireEvent.click(screen.getByTestId('stage-menu-item'));
        const stage = await screen.findByRole('dialog', { name: 'Modo escenario' });
        expect(within(stage).getByTestId('stage-bpm')).toHaveTextContent('120');
        await act(async () => { fireEvent.click(within(stage).getByTestId('stage-play-toggle')); });
        expect(scheduler().playing).toBe(true);
        fireEvent.click(within(stage).getByTestId('stage-close'));
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog', { name: 'Modo escenario' }));
        expect(scheduler().playing).toBe(true); // closing the stage does not stop the metronome
    });

    it('toggles the stage mode with F, and lists it in the cheat sheet and the palette', async () => {
        render(<App />);
        fireEvent.keyDown(document.body, { code: 'KeyF', key: 'f' });
        expect(await screen.findByRole('dialog', { name: 'Modo escenario' })).toBeInTheDocument();
        fireEvent.keyDown(document.body, { code: 'KeyF', key: 'f' });
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog', { name: 'Modo escenario' }));

        fireEvent.keyDown(document.body, { code: 'Slash', key: '?', shiftKey: true });
        const sheet = await screen.findByRole('dialog', { name: 'Atajos de teclado' });
        expect(within(sheet).getByText('Modo escenario (atril)')).toBeInTheDocument();
        fireEvent.keyDown(sheet, { key: 'Escape' });
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog', { name: 'Atajos de teclado' }));

        fireEvent.keyDown(document.body, { code: 'KeyK', ctrlKey: true });
        fireEvent.change(await screen.findByPlaceholderText(/Buscá un comando/), { target: { value: 'escenario' } });
        fireEvent.click(await screen.findByText('Modo escenario (atril)'));
        expect(await screen.findByRole('dialog', { name: 'Modo escenario' })).toBeInTheDocument();
    });

    it('asks for fullscreen inside the click that opens the stage (before any animation) where it is supported', async () => {
        Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
        const request = vi.fn(async () => {});
        HTMLElement.prototype.requestFullscreen = request;
        render(<App />);
        fireEvent.click(screen.getByTestId('view-menu-button'));
        fireEvent.click(screen.getByTestId('stage-menu-item'));
        expect(request).toHaveBeenCalledTimes(1);
        await screen.findByRole('dialog', { name: 'Modo escenario' });
        Reflect.deleteProperty(document, 'fullscreenEnabled');
    });

    it('persists, applies and restores Interpretación settings from the shared tools bar (editor and sala)', async () => {
        const { unmount } = render(<App />);
        expect(scheduler().calls.setPerformance.at(-1)).toEqual([{
            seed: null, humanizeMs: 0, density: 'normal', articulation: 'normal', variation: 0,
        }]);

        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });
        fireEvent.change(screen.getByRole('slider', { name: 'Humanización en milisegundos' }), { target: { value: '14' } });
        fireEvent.change(screen.getByRole('slider', { name: 'Intensidad de variación' }), { target: { value: '50' } });
        fireEvent.click(screen.getByRole('button', { name: 'Completa' }));
        fireEvent.click(screen.getByRole('button', { name: 'Corta' }));
        fireEvent.change(screen.getByTestId('performance-seed-input'), { target: { value: '777' } });

        const expected = { seed: 777, humanizeMs: 14, density: 'full', articulation: 'short', variation: 50 };
        expect(scheduler().calls.setPerformance.at(-1)).toEqual([expected]);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}performance`)!)).toEqual(expected);

        unmount();
        window.location.hash = '#sala';
        render(<App />);
        expect(scheduler().calls.setPerformance.at(-1)).toEqual([expected]);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });
        expect((screen.getByTestId('performance-seed-input') as HTMLInputElement).value).toBe('777');
        fireEvent.click(screen.getByTestId('performance-reset'));
        expect(scheduler().calls.setPerformance.at(-1)).toEqual([{
            seed: null, humanizeMs: 0, density: 'normal', articulation: 'normal', variation: 0,
        }]);
        window.location.hash = '';
    });

    it('falls back to defaults when stored performance settings are invalid', () => {
        localStorage.setItem(`${STORAGE_PREFIX}performance`, JSON.stringify({
            seed: -1, humanizeMs: 50, density: 'dense', articulation: 'medium', variation: 200,
        }));
        render(<App />);
        expect(scheduler().calls.setPerformance.at(-1)).toEqual([{
            seed: null, humanizeMs: 0, density: 'normal', articulation: 'normal', variation: 0,
        }]);
    });
});
