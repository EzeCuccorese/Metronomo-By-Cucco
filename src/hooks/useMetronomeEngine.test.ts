import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import type { PlaybackEvent } from '../audio/Scheduler';

const instances: MockScheduler[] = [];

class MockScheduler {
    onUpdate: ((e: PlaybackEvent) => void) | null = null;
    onStopped: (() => void) | null = null;
    pauseListener: ((state: 'pending' | 'paused' | 'idle') => void) | null = null;
    queued: RhythmPattern | null = null;
    setPattern = vi.fn((p: RhythmPattern) => {
        if (this.current === p) {
            this.queued = null;
        } else if (!this.playing || !this.current) {
            this.current = p;
            this.queued = null;
            this.patternGeneration++;
        } else if (p.id === this.current.id) {
            this.current = p;
        } else {
            this.queued = p;
        }
    });
    current: RhythmPattern | null = null;
    patternGeneration = 0;
    playing = false;
    setTempo = vi.fn((bpm: number) => { this.requestedTempo = bpm; });
    requestedTempo = 120;
    getRequestedTempo = vi.fn(() => this.requestedTempo);
    start = vi.fn(() => { this.playing = true; });
    stop = vi.fn(() => { this.playing = false; this.queued = null; });
    pause = vi.fn(() => { this.pauseListener?.('pending'); });
    resume = vi.fn(() => { this.playing = true; });
    setPauseListener = vi.fn((listener: ((state: 'pending' | 'paused' | 'idle') => void) | null) => { this.pauseListener = listener; });
    dispose = vi.fn();
    resetPracticeStats = vi.fn();
    getQueuedPatternId = () => this.queued?.id ?? null;
    getPatternGeneration = () => this.patternGeneration;
    activateQueued = (p: RhythmPattern) => {
        if (this.queued !== p) return;
        this.current = p;
        this.queued = null;
        this.patternGeneration++;
    };
    setOnPlaybackUpdate = (cb: (e: PlaybackEvent) => void) => { this.onUpdate = cb; };
    emitPlayback = (playbackEvent: PlaybackEvent) => { this.onUpdate?.(playbackEvent); };
    setOnStopped = (cb: () => void) => { this.onStopped = cb; };
    setChannelVolume = vi.fn();
    setChannelPan = vi.fn();
    setChannelMute = vi.fn();
    getChannelLevel = vi.fn(() => 0);
    setHarmonyProgression = vi.fn();
    setHarmonySequence = vi.fn();
    setHarmonyVolume = vi.fn();
    setAccompanimentStyle = vi.fn();
    configureTrainer = vi.fn();
    setSilenceMode = vi.fn();
    configureFormas = vi.fn();
    setPerformance = vi.fn();
    playOneShot = vi.fn();
    setMelody = vi.fn();
    melodyCallback: ((m: unknown, late: boolean) => void) | null = null;
    setOnMelodyRecorded = (cb: (m: unknown, late: boolean) => void) => { this.melodyCallback = cb; };
    pianoStatusListener: ((s: string) => void) | null = null;
    getPianoStatus = () => 'idle';
    onPianoStatusChange = (cb: (s: string) => void) => { this.pianoStatusListener = cb; return () => { this.pianoStatusListener = null; }; };
    preloadPiano = vi.fn(async () => true);
    pianoNoteOn = vi.fn();
    pianoNoteOff = vi.fn();
    releaseAllPianoKeys = vi.fn();
    armMelodyRecording = vi.fn();
    cancelMelodyRecording = vi.fn();
    ready: Promise<void> = Promise.resolve();
    whenReady = () => this.ready;
    constructor() { instances.push(this); }
}

vi.mock('../audio/Scheduler', () => ({ default: class { constructor() { return new MockScheduler(); } } }));
const resume = vi.fn(async () => {});
let replaceContext: (() => void) | null = null;
const onContextReplaced = vi.fn((listener: () => void) => { replaceContext = listener; return () => { replaceContext = null; }; });
vi.mock('../audio/AudioContextManager', () => ({ default: { getInstance: () => ({ resume, onContextReplaced }) } }));

import { useMetronomeEngine } from './useMetronomeEngine';

const pattern = (id: string, extra: Partial<RhythmPattern> = {}): RhythmPattern => ({
    id, name: id, description: '', timeSignature: [4, 4], subdivision: 4, instruments: ['kick'], countingMode: 'numbers', steps: [], ...extra
});

const event = (p: RhythmPattern, extra: Partial<PlaybackEvent> = {}): PlaybackEvent => ({
    step: 0, patternGeneration: 1, bpm: 120, trainerBar: 0, totalBars: 0, pattern: p, formState: null, chordIndex: -1, queuedPatternId: null, melodyState: 'idle', recordingBar: 0, ...extra
});

describe('useMetronomeEngine', () => {
    beforeEach(() => {
        instances.length = 0;
        vi.clearAllMocks();
    });

    const setup = (initial = pattern('a')) => {
        const onBpmChange = vi.fn();
        const onPatternChange = vi.fn();
        const hook = renderHook((props: { pattern: RhythmPattern; bpm: number }) =>
            useMetronomeEngine({ ...props, onBpmChange, onPatternChange }), { initialProps: { pattern: initial, bpm: 120 } });
        return { ...hook, onBpmChange, onPatternChange, scheduler: () => instances.at(-1)! };
    };

    const setupStateful = (initial = pattern('a'), initialBpm = 120) => {
        const hook = renderHook(() => {
            const [bpm, setBpm] = useState(initialBpm);
            const [currentPattern, setCurrentPattern] = useState(initial);
            const engine = useMetronomeEngine({
                pattern: currentPattern,
                bpm,
                onBpmChange: setBpm,
                onPatternChange: setCurrentPattern,
            });
            return { bpm, setBpm, currentPattern, setCurrentPattern, engine };
        });
        return { ...hook, scheduler: () => instances.at(-1)! };
    };

    it('replays settings made before the scheduler existed and disposes it on unmount', () => {
        const { result, unmount, scheduler } = setup();
        act(() => {
            result.current.setChannelMute('click', true);
            result.current.setHarmonyProgression([['C4']]);
        });
        expect(scheduler().setChannelMute).toHaveBeenCalledWith('click', true);
        unmount();
        expect(scheduler().dispose).toHaveBeenCalled();
    });

    it('starts after resuming the audio context and stops', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        expect(resume).toHaveBeenCalled();
        expect(scheduler().start).toHaveBeenCalledTimes(1);
        expect(result.current.isPlaying).toBe(true);

        await act(async () => { await result.current.start(); });
        expect(scheduler().start).toHaveBeenCalledTimes(1); // no double start

        act(() => result.current.stop());
        expect(result.current.isPlaying).toBe(false);
    });

    it('keeps playing while pause is pending, becomes paused on confirmation, and resumes the same scheduler', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });

        act(() => result.current.pause());
        expect(scheduler().pause).toHaveBeenCalledTimes(1);
        expect(result.current.pausePending).toBe(true);
        expect(result.current.isPlaying).toBe(true);
        expect(result.current.isPaused).toBe(false);

        act(() => scheduler().pauseListener?.('paused'));
        expect(result.current.pausePending).toBe(false);
        expect(result.current.isPlaying).toBe(false);
        expect(result.current.isPaused).toBe(true);

        await act(async () => { await result.current.resume(); });
        expect(resume).toHaveBeenCalled();
        expect(scheduler().resume).toHaveBeenCalledTimes(1);
        expect(result.current.isPlaying).toBe(true);
        expect(result.current.isPaused).toBe(false);
    });

    it('stops and resets a confirmed pause', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        act(() => result.current.pause());
        act(() => scheduler().pauseListener?.('paused'));

        act(() => result.current.stop());
        expect(scheduler().stop).toHaveBeenCalledTimes(1);
        expect(result.current.isPaused).toBe(false);
        expect(result.current.isPlaying).toBe(false);
    });

    it('does not resume after stop wins the async context-resume race', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        act(() => result.current.pause());
        act(() => scheduler().pauseListener?.('paused'));

        let finishResume!: () => void;
        resume.mockImplementationOnce(() => new Promise<void>(resolve => { finishResume = resolve; }));
        let pendingResume!: Promise<void>;
        act(() => { pendingResume = result.current.resume(); });
        act(() => result.current.stop());
        await act(async () => { finishResume(); await pendingResume; });

        expect(scheduler().resume).not.toHaveBeenCalled();
        expect(result.current.isPlaying).toBe(false);
        expect(result.current.isPaused).toBe(false);
    });

    it('coalesces simultaneous resume requests', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        act(() => result.current.pause());
        act(() => scheduler().pauseListener?.('paused'));

        let finishResume!: () => void;
        resume.mockImplementationOnce(() => new Promise<void>(resolve => { finishResume = resolve; }));
        let firstResume!: Promise<void>;
        let secondResume!: Promise<void>;
        act(() => {
            firstResume = result.current.resume();
            secondResume = result.current.resume();
        });
        await act(async () => { finishResume(); await Promise.all([firstResume, secondResume]); });

        expect(scheduler().resume).toHaveBeenCalledTimes(1);
        expect(result.current.isPlaying).toBe(true);
    });

    it('resets a paused transport when its AudioContext is replaced', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        act(() => result.current.pause());
        act(() => scheduler().pauseListener?.('paused'));

        act(() => replaceContext?.());
        expect(result.current.isPaused).toBe(false);
        expect(result.current.isPlaying).toBe(false);
        expect(instances).toHaveLength(2);
    });

    it('publishes step data to the store and reports pattern switches by id only', async () => {
        const a = pattern('a');
        const { result, scheduler, onPatternChange } = setup(a);
        await act(async () => { await result.current.start(); });

        act(() => scheduler().onUpdate!(event({ ...a, steps: [] }, { step: 2 })));
        expect(result.current.store.getSnapshot().step).toBe(2);
        expect(onPatternChange).not.toHaveBeenCalled(); // stale copy of the same pattern: no revert (C3)

        const b = pattern('b');
        act(() => result.current.queuePattern(b));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('b');
        act(() => scheduler().onUpdate!(event(b, { patternGeneration: 2 })));
        expect(onPatternChange).toHaveBeenCalledWith(b);

        const freshA = pattern('a');
        scheduler().current = b;
        scheduler().patternGeneration = 2;
        scheduler().queued = null;
        act(() => result.current.queuePattern(freshA));
        act(() => scheduler().onUpdate!(event(freshA, { patternGeneration: 3 })));
        expect(onPatternChange).toHaveBeenCalledWith(freshA);
    });

    it('keeps the latest queued selection through stale visual events until it activates', async () => {
        const active = pattern('active');
        const { result, scheduler, onPatternChange } = setup(active);
        await act(async () => { await result.current.start(); });
        const firstRequest = pattern('first');
        const latestRequest = pattern('latest');
        const beforeSelection = event(active, { queuedPatternId: null });

        act(() => result.current.queuePattern(firstRequest));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('first');
        act(() => scheduler().onUpdate!(beforeSelection));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('first');
        act(() => scheduler().onUpdate!(event(active, {
            formState: { sectionName: 'ESTROFA', sectionBar: 1, sectionTotalBars: 4, totalFormBars: 3, part: 1, isFinal: false },
        })));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('first');

        act(() => result.current.queuePattern(latestRequest));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('latest');
        act(() => scheduler().onUpdate!(event(active, { queuedPatternId: 'first' })));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('latest');

        act(() => scheduler().onUpdate!(event(latestRequest, { patternGeneration: 2 })));
        expect(result.current.store.getSnapshot().queuedPatternId).toBeNull();
        expect(onPatternChange).toHaveBeenCalledWith(latestRequest);
        act(() => scheduler().onUpdate!(event(active, { queuedPatternId: 'latest' })));
        expect(result.current.store.getSnapshot().queuedPatternId).toBeNull();
    });

    it('syncs an activated pattern without canceling a newer pattern already queued in the scheduler', async () => {
        const active = pattern('chacarera');
        const { result, scheduler } = setupStateful(active);
        await act(async () => { await result.current.engine.start(); });
        const trunca = pattern('trunca');
        const samba = pattern('samba');

        act(() => result.current.engine.queuePattern(trunca));
        scheduler().activateQueued(trunca); // the audio bar line has scheduled Trunca before its visual event.
        act(() => result.current.engine.queuePattern(samba));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('samba');
        const syncCallsBeforeVisualActivation = scheduler().setPattern.mock.calls.length;

        act(() => scheduler().emitPlayback(event(trunca, { patternGeneration: 2 })));
        expect(result.current.currentPattern).toBe(trunca);
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('samba');
        expect(scheduler().queued).toBe(samba);
        expect(scheduler().setPattern).toHaveBeenCalledTimes(syncCallsBeforeVisualActivation);

        scheduler().activateQueued(samba);
        act(() => scheduler().emitPlayback(event(samba, { patternGeneration: 3 })));
        expect(result.current.currentPattern).toBe(samba);
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBeNull();
        expect(scheduler().queued).toBeNull();

        act(() => result.current.engine.queuePattern(pattern('later')));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('later');
        act(() => result.current.engine.queuePattern(samba));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBeNull();
        act(() => scheduler().emitPlayback(event(samba, { patternGeneration: 3, queuedPatternId: 'later' })));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBeNull();
    });

    it('waits for a later activation when an old event shares the late return pattern object', async () => {
        const chacarera = pattern('chacarera');
        const { result, scheduler } = setupStateful(chacarera);
        await act(async () => { await result.current.engine.start(); });
        const trunca = pattern('trunca');

        act(() => result.current.engine.queuePattern(trunca));
        scheduler().activateQueued(trunca);
        act(() => result.current.engine.queuePattern(chacarera));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('chacarera');

        act(() => scheduler().emitPlayback(event(chacarera, { patternGeneration: 1 })));
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('chacarera');
        expect(result.current.currentPattern).toBe(chacarera);

        const callsBeforeTruncaVisualEvent = scheduler().setPattern.mock.calls.length;
        act(() => scheduler().emitPlayback(event(trunca, { patternGeneration: 2 })));
        expect(result.current.currentPattern).toBe(trunca);
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('chacarera');
        expect(scheduler().queued).toBe(chacarera);
        expect(scheduler().setPattern).toHaveBeenCalledTimes(callsBeforeTruncaVisualEvent);

        const editedTrunca = pattern('trunca', { steps: [{ step: 2, instrument: 'kick', velocity: 0.9 }] });
        act(() => result.current.setCurrentPattern(editedTrunca));
        expect(scheduler().current).toBe(editedTrunca);
        expect(scheduler().queued).toBe(chacarera);
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBe('chacarera');

        scheduler().activateQueued(chacarera);
        act(() => scheduler().emitPlayback(event(chacarera, { patternGeneration: 3 })));
        expect(result.current.currentPattern).toBe(chacarera);
        expect(result.current.engine.store.getSnapshot().queuedPatternId).toBeNull();
        expect(scheduler().queued).toBeNull();
    });

    it('cancels a queued selection when the active pattern is chosen and ignores stale queue snapshots', async () => {
        const active = pattern('active');
        const { result, scheduler } = setup(active);
        await act(async () => { await result.current.start(); });
        act(() => result.current.queuePattern(pattern('next')));
        expect(result.current.store.getSnapshot().queuedPatternId).toBe('next');

        act(() => result.current.queuePattern(active));
        expect(result.current.store.getSnapshot().queuedPatternId).toBeNull();
        act(() => scheduler().onUpdate!(event(active, { queuedPatternId: 'next' })));
        expect(result.current.store.getSnapshot().queuedPatternId).toBeNull();
    });

    it('clears queued selections on stop or completed forms without stale events restoring them', async () => {
        const active = pattern('active');
        const stopped = setup(active);
        await act(async () => { await stopped.result.current.start(); });
        const next = pattern('next', { recommendedTempo: 90 });
        act(() => stopped.result.current.queuePattern(next));
        act(() => stopped.result.current.stop());
        expect(stopped.result.current.store.getSnapshot().queuedPatternId).toBeNull();
        expect(stopped.onPatternChange).toHaveBeenCalledWith(next);
        act(() => stopped.scheduler().onUpdate!(event(active, { queuedPatternId: 'next' })));
        expect(stopped.result.current.store.getSnapshot().queuedPatternId).toBeNull();

        const completed = setup(active);
        await act(async () => { await completed.result.current.start(); });
        act(() => completed.result.current.queuePattern(next));
        act(() => completed.scheduler().onUpdate!(event(next, {
            formState: { sectionName: '¡TERMINÓ!', sectionBar: 0, sectionTotalBars: 0, totalFormBars: 1, part: 2, isFinal: true, finished: true },
        })));
        act(() => completed.scheduler().onStopped!());
        expect(completed.result.current.store.getSnapshot().queuedPatternId).toBeNull();
        act(() => completed.scheduler().onUpdate!(event(active, { queuedPatternId: 'next' })));
        expect(completed.result.current.store.getSnapshot().queuedPatternId).toBeNull();
    });

    it('reports tempo changes made by the engine', async () => {
        const { result, scheduler } = setupStateful();
        await act(async () => { await result.current.engine.start(); });
        scheduler().requestedTempo = 125;
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 125 })));
        expect(result.current.bpm).toBe(125);
    });

    it('keeps a deferred user tempo when obsolete playback events still report the previous BPM', () => {
        const { result, scheduler } = setupStateful();
        act(() => result.current.setBpm(180));
        expect(result.current.bpm).toBe(180);
        expect(scheduler().requestedTempo).toBe(180);

        // Simulate a protected cut bar: Scheduler holds pendingTempo=180 while still emitting event.bpm=120.
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 120 })));
        expect(result.current.bpm).toBe(180);
        expect(scheduler().requestedTempo).toBe(180);

        // A second tempo change while still deferred keeps the latest requested value.
        act(() => result.current.setBpm(200));
        expect(result.current.bpm).toBe(200);
        expect(scheduler().requestedTempo).toBe(200);
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 120 })));
        expect(result.current.bpm).toBe(200);
        expect(scheduler().requestedTempo).toBe(200);

        // Confirmation at the next bar line keeps the deferred BPM consistent.
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 200 })));
        expect(result.current.bpm).toBe(200);
        expect(scheduler().requestedTempo).toBe(200);

        // Once the engine changes tempo on its own (e.g. trainer or pattern switch), UI follows it.
        scheduler().requestedTempo = 130;
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 130 })));
        expect(result.current.bpm).toBe(130);
    });

    it('falls back to event.bpm when a scheduler mock omits getRequestedTempo', async () => {
        const { result, scheduler } = setupStateful();
        await act(async () => { await result.current.engine.start(); });
        Reflect.deleteProperty(scheduler(), 'getRequestedTempo');
        act(() => scheduler().onUpdate!(event(pattern('a'), { bpm: 135 })));
        expect(result.current.bpm).toBe(135);
    });

    it('applies a still-queued pattern when stopped before the bar line', async () => {
        const { result, onPatternChange, onBpmChange } = setup();
        await act(async () => { await result.current.start(); });
        const b = pattern('b', { recommendedTempo: 90 });
        act(() => result.current.queuePattern(b));
        act(() => result.current.stop());
        expect(onPatternChange).toHaveBeenCalledWith(b);
        expect(onBpmChange).toHaveBeenCalledWith(90);
    });

    it('marks playback as stopped when the scheduler ends a form by itself', async () => {
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        act(() => scheduler().onStopped!());
        expect(result.current.isPlaying).toBe(false);
    });

    it('syncs pattern and tempo props into the scheduler', () => {
        const { rerender, scheduler } = setup();
        const next = pattern('c');
        rerender({ pattern: next, bpm: 140 });
        expect(scheduler().setPattern).toHaveBeenLastCalledWith(next);
        expect(scheduler().setTempo).toHaveBeenLastCalledWith(140);
    });

    it('passes active irregular grouping through the harmony sequence sync', () => {
        const initial = pattern('7-8', { timeSignature: [7, 8], grouping: [2, 2, 3], subdivision: 7 });
        const { result, rerender, scheduler } = setup(initial);
        const sequence = [
            { degree: 'A', notes: ['C4'], durationUnits: 1, pulses: 1 },
            { degree: 'B', notes: ['G4'], durationUnits: 1, pulses: 1 },
        ];

        act(() => result.current.setHarmonySequence(sequence));
        expect(scheduler().setHarmonySequence).toHaveBeenLastCalledWith(sequence, [2, 2, 3]);
        expect(result.current.harmonyProgression.slice(0, 7).map(chord => chord[0]))
            .toEqual(['C4', 'C4', 'G4', 'G4', 'C4', 'C4', 'C4']);

        const next = pattern('7-8', { timeSignature: [7, 8], grouping: [3, 2, 2], subdivision: 7 });
        rerender({ pattern: next, bpm: 120 });
        act(() => result.current.setHarmonySequence(sequence));
        expect(scheduler().setHarmonySequence).toHaveBeenLastCalledWith(sequence, [3, 2, 2]);
        expect(result.current.harmonyProgression.slice(0, 7).map(chord => chord[0]))
            .toEqual(['C4', 'C4', 'C4', 'G4', 'G4', 'C4', 'C4']);
    });

    it('waits for the samples, and a stop pressed meanwhile cancels the start', async () => {
        const { result, scheduler } = setup();
        let release!: () => void;
        scheduler().ready = new Promise<void>(r => { release = r; });

        let starting!: Promise<void>;
        act(() => { starting = result.current.start(); });
        await act(async () => { await Promise.resolve(); });
        expect(scheduler().start).not.toHaveBeenCalled(); // still waiting for samples

        act(() => result.current.toggle()); // user changes their mind
        await act(async () => { release(); await starting; });
        expect(scheduler().start).not.toHaveBeenCalled();
        expect(result.current.isPlaying).toBe(false);
    });

    it('stays stopped and reports the error when the audio context cannot resume', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        resume.mockRejectedValueOnce(new Error('interrupted'));
        const { result, scheduler } = setup();
        await act(async () => { await result.current.start(); });
        expect(scheduler().start).not.toHaveBeenCalled();
        expect(result.current.isPlaying).toBe(false);
        expect(error).toHaveBeenCalled();
        error.mockRestore();

        await act(async () => { await result.current.start(); }); // next attempt works
        expect(scheduler().start).toHaveBeenCalledTimes(1);
    });

    describe('AudioContext replacement', () => {
        it('rebuilds the scheduler with every setting and keeps playing', async () => {
            const { result, scheduler } = setup();
            act(() => {
                result.current.setChannelVolume('kick', 0.4);
                result.current.setChannelMute('click', true);
                result.current.setHarmonyProgression([['C4']]);
                result.current.setPerformance({ seed: 42, humanizeMs: 8, density: 'full', articulation: 'short', variation: 35 });
            });
            await act(async () => { await result.current.start(); });
            const b = pattern('b');
            act(() => result.current.queuePattern(b));
            const old = scheduler();

            act(() => replaceContext!());

            const rebuilt = scheduler();
            expect(rebuilt).not.toBe(old);
            expect(old.dispose).toHaveBeenCalled();
            expect(rebuilt.setChannelVolume).toHaveBeenCalledWith('kick', 0.4);
            expect(rebuilt.setChannelMute).toHaveBeenCalledWith('click', true);
            expect(rebuilt.setHarmonyProgression).toHaveBeenCalledWith([['C4']]);
            expect(rebuilt.setPerformance).toHaveBeenCalledWith({ seed: 42, humanizeMs: 8, density: 'full', articulation: 'short', variation: 35 });
            expect(rebuilt.setTempo).toHaveBeenCalledWith(120);
            expect(rebuilt.current?.id).toBe('a');
            expect(rebuilt.start).toHaveBeenCalledTimes(1);
            expect(rebuilt.queued?.id).toBe('b'); // the queued switch survives
            expect(result.current.isPlaying).toBe(true);

            act(() => result.current.stop());
            expect(rebuilt.stop).toHaveBeenCalled();
            expect(result.current.isPlaying).toBe(false);
        });

        it('rebuilds without starting when stopped', () => {
            const { result, scheduler } = setup();
            const old = scheduler();
            act(() => replaceContext!());
            expect(scheduler()).not.toBe(old);
            expect(scheduler().start).not.toHaveBeenCalled();
            expect(result.current.isPlaying).toBe(false);
        });

        it('a replacement during the start finishes the start on the new scheduler', async () => {
            const { result, scheduler } = setup();
            let release!: () => void;
            scheduler().ready = new Promise<void>(r => { release = r; });
            const old = scheduler();

            let starting!: Promise<void>;
            act(() => { starting = result.current.start(); });
            await act(async () => { await Promise.resolve(); });
            act(() => replaceContext!());
            await act(async () => { release(); await starting; });

            expect(old.start).not.toHaveBeenCalled();
            expect(scheduler()).not.toBe(old);
            expect(scheduler().start).toHaveBeenCalledTimes(1);
            expect(result.current.isPlaying).toBe(true);
        });

        it('a replacement while the start awaits resume never starts the old scheduler', async () => {
            const { result, scheduler } = setup();
            const old = scheduler();
            resume.mockImplementationOnce(async () => { replaceContext!(); }); // recreated by the resume timeout
            await act(async () => { await result.current.start(); });
            expect(old.start).not.toHaveBeenCalled();
            expect(scheduler()).not.toBe(old);
            expect(scheduler().start).toHaveBeenCalledTimes(1);
            expect(result.current.isPlaying).toBe(true);
        });

        it('a stop pressed during the start wins over the rebuild', async () => {
            const { result, scheduler } = setup();
            let release!: () => void;
            scheduler().ready = new Promise<void>(r => { release = r; });

            let starting!: Promise<void>;
            act(() => { starting = result.current.start(); });
            await act(async () => { await Promise.resolve(); });
            act(() => result.current.stop());
            act(() => replaceContext!());
            await act(async () => { release(); await starting; });

            expect(scheduler().start).not.toHaveBeenCalled();
            expect(result.current.isPlaying).toBe(false);
        });

        it('unsubscribes on unmount', () => {
            const { unmount } = setup();
            expect(replaceContext).not.toBeNull();
            unmount();
            expect(replaceContext).toBeNull();
        });
    });

    describe('piano', () => {
        const melody = { bars: 1, subdivision: 4, notes: [{ step: 0, midi: 60, velocity: 1, length: 1 }] };

        it('plays live notes after resuming the context, and releases them', () => {
            const { result, scheduler } = setup();
            act(() => result.current.pianoNoteOn(60, 0.8));
            expect(resume).toHaveBeenCalled();
            expect(scheduler().pianoNoteOn).toHaveBeenCalledWith(60, 0.8);
            act(() => result.current.pianoNoteOff(60));
            expect(scheduler().pianoNoteOff).toHaveBeenCalledWith(60);
            act(() => result.current.releaseAllPianoKeys());
            expect(scheduler().releaseAllPianoKeys).toHaveBeenCalled();
            act(() => result.current.preloadPiano());
            expect(scheduler().preloadPiano).toHaveBeenCalled();
        });

        it('a failed resume never breaks a key press', async () => {
            resume.mockRejectedValueOnce(new Error('blocked'));
            const { result, scheduler } = setup();
            act(() => result.current.pianoNoteOn(62, 1));
            await act(async () => { await Promise.resolve(); });
            expect(scheduler().pianoNoteOn).toHaveBeenCalledWith(62, 1);
        });

        it('mirrors the sample status of the scheduler', () => {
            const { result, scheduler } = setup();
            expect(result.current.pianoStatus).toBe('idle');
            act(() => scheduler().pianoStatusListener!('ready'));
            expect(result.current.pianoStatus).toBe('ready');
        });

        it('exposes the progression as state (unchanged arrays keep their identity)', () => {
            const { result } = setup();
            act(() => result.current.setHarmonyProgression([['C4', 'E4', 'G4']]));
            const first = result.current.harmonyProgression;
            expect(first).toEqual([['C4', 'E4', 'G4']]);
            act(() => result.current.setHarmonyProgression([['C4', 'E4', 'G4']]));
            expect(result.current.harmonyProgression).toBe(first);
        });

        it('replays the melody on a new scheduler and forwards finished takes', () => {
            const { result, scheduler } = setup();
            act(() => result.current.setMelody(melody));
            expect(scheduler().setMelody).toHaveBeenLastCalledWith(melody);

            const listener = vi.fn();
            let unsubscribe!: () => void;
            act(() => { unsubscribe = result.current.subscribeMelodyRecorded(listener); });
            act(() => scheduler().melodyCallback!(melody, false));
            expect(listener).toHaveBeenCalledWith(melody, false);
            unsubscribe();
            act(() => scheduler().melodyCallback!(melody, true));
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('recording while stopped starts the transport with one bar of count-in', async () => {
            const { result, scheduler } = setup();
            await act(async () => { await result.current.recordMelody(2); });
            expect(scheduler().start).toHaveBeenCalled();
            expect(scheduler().armMelodyRecording).toHaveBeenCalledWith(2, 1);
            expect(result.current.store.getSnapshot().melodyState).toBe('armed');

            act(() => result.current.cancelMelodyRecording());
            expect(scheduler().cancelMelodyRecording).toHaveBeenCalled();
            expect(result.current.store.getSnapshot().melodyState).toBe('idle');
        });

        it('recording while playing waits only for the next bar line', async () => {
            const { result, scheduler } = setup();
            await act(async () => { await result.current.start(); });
            await act(async () => { await result.current.recordMelody(4); });
            expect(scheduler().armMelodyRecording).toHaveBeenCalledWith(4, 0);
            act(() => scheduler().onUpdate!(event(pattern('a'), { melodyState: 'recording', recordingBar: 1 })));
            expect(result.current.store.getSnapshot()).toMatchObject({ melodyState: 'recording', recordingBar: 1 });
            act(() => result.current.stop());
            expect(result.current.store.getSnapshot().melodyState).toBe('idle');
        });

        it('does not crash when a scheduler mock omits setPerformance', () => {
            const { result, scheduler } = setup();
            Reflect.deleteProperty(scheduler(), 'setPerformance');
            expect(() => {
                act(() => result.current.setPerformance({ seed: 7, humanizeMs: 5, density: 'light', articulation: 'long', variation: 20 }));
            }).not.toThrow();
        });

        it('does not arm when the start was refused', async () => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});
            resume.mockRejectedValueOnce(new Error('interrupted'));
            const { result, scheduler } = setup();
            await act(async () => { await result.current.recordMelody(1); });
            expect(scheduler().armMelodyRecording).not.toHaveBeenCalled();
            error.mockRestore();
        });
    });
});
