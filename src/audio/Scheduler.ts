import { attackLength, harmonyGrid, type ChordVoicing, type HarmonyGrid, type HarmonyStep } from '../theory/harmonicRhythm';
import { harmonySlotTimingsInStep } from './harmonyTiming';
import { readHarmonyVoicing } from './harmonyVoicing';
import AudioContextManager from './AudioContextManager';
import DrumSynthesizer from './DrumSynthesizer';
import type { RhythmPattern, RhythmStep } from '../rhythms/RhythmPatterns';
import { PolyphonicSynth } from './PolyphonicSynth';
import type { AccompanimentStyle } from './PolyphonicSynth';
import { BassVoice } from './BassVoice';
import { clampBpm, getBarDurationSeconds, getClickVelocity, getGroupCount, isCompoundMeter } from '../rhythms/meter';
import { PianoSampler } from './piano/PianoSampler';
import type { PianoStatus } from './piano/PianoSampler';
import { buildPianoSegment, isPianoStyle } from './piano/pianoAccompaniment';
import { melodyNotesForStep } from './piano/melody';
import type { Melody } from './piano/melody';
import { MelodyRecorder } from './piano/MelodyRecorder';
import { midiToNoteName } from './piano/notes';
import {
    DEFAULT_PERFORMANCE,
    clampPerformanceSettings,
    createPerformanceSeed,
    randomAt,
} from './performanceSettings';
import type { PerformanceSettings } from './performanceSettings';
import {
    evaluateArrangementCue,
    getBarGroupBounds,
} from './arrangementCues';
import {
    clipAccompanimentDuration,
    filterNotesForCues,
    getPercussionCutWindow,
    hasActiveCues,
} from './cueScheduling';
import type { SlotCueContext } from './cueScheduling';
import ClockWorker from './clock.worker?worker'; // Vite Worker Import

export const FORM_GENRES = ['Chacarera Simple', 'Chacarera Doble', 'Zamba', 'Cueca Norteña', 'Gato Norteño'] as const;
export type FormGenre = typeof FORM_GENRES[number];

export interface FormSection {
    name: string;
    audioId: 'Intro' | 'Estrofa' | 'Interludio' | 'Estribillo' | 'Zapateo' | 'Precuenta' | 'Silencio';
    bars: number;
    part: 1 | 2;
    isFinal?: boolean;
}

export interface FormState {
    sectionName: string;
    sectionBar: number;
    sectionTotalBars: number;
    totalFormBars: number;
    part: number;
    isFinal: boolean;
    finished?: boolean;
}

export type TrainerMode = 'linear' | 'resistance_loop';

/** Melody recorder state: waiting for its bar line (count-in), recording, or neither. */
export type MelodyRecordState = 'idle' | 'armed' | 'recording';

export interface TrainerConfig {
    active: boolean;
    startBpm: number;
    targetBpm: number;
    barsPerStep: number;
    bpmIncrement: number;
    mode: TrainerMode;
}

/** Snapshot delivered to the UI exactly when the corresponding step is heard. */
export interface PlaybackEvent {
    step: number;
    /** Monotonic pattern activation boundary captured when this visual step is scheduled. */
    patternGeneration: number;
    bpm: number;
    /** Bars elapsed in the current speed-trainer interval. */
    trainerBar: number;
    totalBars: number;
    pattern: RhythmPattern;
    formState: FormState | null;
    chordIndex: number;
    queuedPatternId: string | null;
    melodyState: MelodyRecordState;
    /** 0-based bar of the take being recorded (only meaningful while recording). */
    recordingBar: number;
}

interface VisualQueueEvent extends PlaybackEvent {
    time: number;
}

interface FutureBarStartState {
    harmonyPosition: number;
    chordIndex: number;
    lastChord: string[];
    lastPianoVoicing: number[];
}

export function buildFormSections(genre: FormGenre, introBars: number): FormSection[] {
    const list: FormSection[] = [];

    const addPart = (part: 1 | 2) => {
        const suffix = part === 1 ? '1ra' : '2da';
        const push = (s: Omit<FormSection, 'part'>) => list.push({ ...s, part });
        push({ name: `PRECUENTA (${suffix})`, audioId: 'Precuenta', bars: 2 });
        push({ name: `INTRODUCCIÓN (${suffix})`, audioId: 'Intro', bars: introBars });

        if (genre === 'Chacarera Simple' || genre === 'Chacarera Doble') {
            const bars = genre === 'Chacarera Simple' ? 8 : 12;
            push({ name: 'ESTROFA 1', audioId: 'Estrofa', bars });
            push({ name: 'INTERLUDIO 1', audioId: 'Interludio', bars: introBars });
            push({ name: 'ESTROFA 2', audioId: 'Estrofa', bars });
            push({ name: 'INTERLUDIO 2', audioId: 'Interludio', bars: introBars });
            push({ name: 'ESTROFA 3', audioId: 'Estrofa', bars });
            push({ name: 'ESTRIBILLO (¡Se acaba!)', audioId: 'Estribillo', bars, isFinal: true });
        } else if (genre === 'Zamba' || genre === 'Cueca Norteña') {
            push({ name: 'ESTROFA 1', audioId: 'Estrofa', bars: 12 });
            push({ name: 'ESTROFA 2', audioId: 'Estrofa', bars: 12 });
            push({ name: 'ESTRIBILLO (¡Se acaba!)', audioId: 'Estribillo', bars: 12, isFinal: true });
        } else if (genre === 'Gato Norteño') {
            push({ name: 'ESTROFA 1 (A-A-B)', audioId: 'Estrofa', bars: 12 });
            push({ name: 'ZAPATEO 1', audioId: 'Zapateo', bars: 8 });
            push({ name: 'ZARANDEO / GIRO (A)', audioId: 'Estrofa', bars: 4 });
            push({ name: 'ZAPATEO 2', audioId: 'Zapateo', bars: 8 });
            push({ name: '¡AHURA! (B Final)', audioId: 'Estribillo', bars: 4, isFinal: true });
        }
    };

    addPart(1);
    list.push({ name: 'ENTRE TIEMPO (Silencio)', audioId: 'Silencio', bars: 1, part: 1 });
    addPart(2);

    return list;
}

const buildStepCache = (pattern: RhythmPattern): Map<number, RhythmStep[]> => {
    const cache = new Map<number, RhythmStep[]>();
    pattern.steps.forEach(step => {
        const list = cache.get(step.step);
        if (list) list.push(step);
        else cache.set(step.step, [step]);
    });
    return cache;
};

const sameTimeSignature = (a: RhythmPattern, b: RhythmPattern) =>
    a.timeSignature[0] === b.timeSignature[0] && a.timeSignature[1] === b.timeSignature[1];

const sameMeter = (a: RhythmPattern, b: RhythmPattern) =>
    a.subdivision === b.subdivision && sameTimeSignature(a, b) &&
    JSON.stringify(a.grouping ?? null) === JSON.stringify(b.grouping ?? null);

const patternContinuityChange = (previous: RhythmPattern | null, next: RhythmPattern) => {
    const sameSignature = previous !== null && sameTimeSignature(previous, next);
    const groupingChanged = JSON.stringify(previous?.grouping ?? null) !== JSON.stringify(next.grouping ?? null);
    return {
        interruptPad: previous !== null && (previous.id !== next.id || !sameSignature || groupingChanged),
        rebuildHarmony: !sameSignature || groupingChanged,
        preserveGridPosition: sameSignature && groupingChanged,
    };
};

const harmonyMeterKey = (meter: [number, number], grouping?: readonly number[]) =>
    `${meter[0]}/${meter[1]}:${JSON.stringify(grouping ?? null)}`;

/**
 * Handles the precise scheduling of audio events.
 * Uses the "Lookahead" technique: a Web Worker clock wakes the scheduler, which
 * pushes events slightly ahead into the Web Audio timeline. A requestAnimationFrame
 * loop releases UI updates exactly when each step becomes audible.
 *
 * (ES) Agenda los eventos de audio con precisión usando la técnica "lookahead".
 */
class Scheduler {
    private audioContext: AudioContext;
    private synthesizer: DrumSynthesizer;

    // Harmony State
    private polySynth: PolyphonicSynth;
    private bassVoice: BassVoice;
    private harmonyProgression: string[][] = [];
    private harmonyVoicings: (ChordVoicing | undefined)[] = [];
    private harmonyGrid?: HarmonyGrid;
    private harmonySequence: HarmonyStep[] | null = null;
    private harmonyMeterKey: string | null = null;
    private endingCycle = false;
    private cycleEndTime: number | null = null;
    private harmonyPosition: number = 0;
    private lastChord: string[] = [];
    private currentChordIndex: number = -1;
    private accompanimentStyle: AccompanimentStyle = 'pad';

    // Piano: accompaniment, live keyboard and recorded melody
    private piano: PianoSampler;
    private pianoFallback: PolyphonicSynth;
    private melodyFallback: PolyphonicSynth;
    private harmonyFallback: PolyphonicSynth;
    private lastPianoVoicing: number[] = [];
    private liveVoices = new Map<number, number | null>();
    private melody: Melody | null = null;
    private melodyBar = 0;
    private melodyBarPlayed = false;
    private pendingTake: { bars: number; countIn: number } | null = null;
    private take: MelodyRecorder | null = null;
    private onMelodyRecorded: ((melody: Melody, isLateUpdate: boolean) => void) | null = null;

    // Timing variables
    private isPlaying: boolean = false;
    private isPaused: boolean = false;
    private pauseAtTime: number | null = null;
    private pauseListener: ((state: 'pending' | 'paused' | 'idle') => void) | null = null;
    private nextNoteTime: number = 0.0;
    private tempo: number = 120.0;
    private readonly lookahead: number = 25.0; // ms
    private readonly scheduleAheadTime: number = 0.1; // seconds
    // A note this late still sounds (immediately); later ones were missed during a stall.
    private readonly lateToleranceSeconds: number = 0.03;
    // Stalls up to this long skip the missed steps and stay in phase; longer ones restart the grid.
    private readonly maxCatchUpSeconds: number = 1.0;
    // Until the first note is out there is no phase to keep (the clock may jump while resuming).
    private gridAnchored = false;
    private humanizeSeconds: number = 0;
    private performance: PerformanceSettings = { ...DEFAULT_PERFORMANCE };
    private activePerformanceSeed: number = 0;
    private barIndex: number = 0;
    private currentBarStartTime: number = 0;
    private currentBarIsFinal: boolean = false;
    private currentBarHasScheduledCut: boolean = false;
    private pendingTempo: number | null = null;
    private futureBarStartState: FutureBarStartState | null = null;
    private lastRecorderBarIndex: number = -1;
    private clockWorker: Worker | null = null;
    private rafId: number | null = null;
    private disposed = false;

    // Pattern state
    private currentPattern: RhythmPattern | null = null;
    private queuedPattern: RhythmPattern | null = null;
    private currentStepIndex: number = 0;
    private stepCache: Map<number, RhythmStep[]> = new Map();

    // Precise Visual Synchronization Queue
    private visualQueue: VisualQueueEvent[] = [];
    private pendingVisualChordEvents: Array<{ time: number; chordIndex: number; silent: boolean }> = [];

    // Speed Trainer State
    private trainer: TrainerConfig = { active: false, startBpm: 60, targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' };
    private trainerCurrentBarCount: number = 0;
    private trainerHoldBars: number = 0;
    private readonly trainerCoolDownFactor: number = 0.95;

    // Study Features
    private silenceModeActive: boolean = false;
    private silenceChance: number = 0.5;
    private isMutedBar: boolean = false;
    private totalBarsPracticed: number = 0;

    // Formas (Folk Structures) State
    private formasMode: boolean = false;
    private formasGenre: FormGenre = 'Chacarera Simple';
    private formasIntroBars: number = 8;
    private formSections: FormSection[] = [];
    private currentSectionIdx: number = 0;
    private currentFormBar: number = 0;
    private currentFormTotalBars: number = 0;
    /** Audio time at which a finished form must stop the transport (set once the last bar is scheduled). */
    private formEndTime: number | null = null;

    private onPlaybackUpdate: ((event: PlaybackEvent) => void) | null = null;
    private onStopped: ((reason: 'form_finished' | 'cycle_finished') => void) | null = null;
    private patternGeneration = 0;

    constructor() {
        this.audioContext = AudioContextManager.getInstance().getContext();
        this.synthesizer = new DrumSynthesizer();
        this.polySynth = new PolyphonicSynth();

        // Connect Polyphonic Synth to the multi-channel mixer strip
        this.polySynth.connect(this.synthesizer.getChannelNode('synth'));
        this.bassVoice = new BassVoice(this.audioContext, this.synthesizer.getChannelNode('bass'));

        // The piano has its own strip; while its samples load it falls back to synth voices.
        // Fallback voices are separate so tempo rewinds can replace melody without cutting live keys.
        this.pianoFallback = new PolyphonicSynth();
        this.melodyFallback = new PolyphonicSynth();
        this.harmonyFallback = new PolyphonicSynth();
        this.piano = new PianoSampler(this.audioContext, (midi, time, velocity, duration, bus) => {
            const target = bus === 'harmony'
                ? this.harmonyFallback
                : bus === 'melody' ? this.melodyFallback : this.pianoFallback;
            target.playNote(midiToNoteName(midi), duration, time, velocity);
        });
        const pianoChannel = this.synthesizer.getChannelNode('piano');
        this.piano.connect(pianoChannel);
        this.pianoFallback.connect(pianoChannel);
        this.melodyFallback.connect(pianoChannel);
        this.harmonyFallback.connect(pianoChannel);


        this.clockWorker = new ClockWorker();
        this.clockWorker.onmessage = (e) => {
            if (e.data === 'tick') {
                this.scheduler();
            }
        };
    }

    // --- Mixer passthrough ---
    public setChannelVolume(name: string, volume: number) {
        this.synthesizer.setChannelVolume(name, volume);
    }

    public setChannelPan(name: string, pan: number) {
        this.synthesizer.setChannelPan(name, pan);
    }

    public setChannelMute(name: string, isMuted: boolean) {
        this.synthesizer.setChannelMute(name, isMuted);
        if (name === 'synth' && isMuted) this.interruptGroupedPad(this.audioContext.currentTime);
    }

    /** Real output level (0..1) of a mixer channel, for the meters. */
    public getChannelLevel(name: string): number {
        return this.synthesizer.getChannelLevel(name);
    }

    // --- Harmony ---
    public setAccompanimentStyle(style: AccompanimentStyle) {
        const previous = this.accompanimentStyle;
        this.accompanimentStyle = style;
        this.setHarmonyVolume(this.harmonyLevel);
        if (isPianoStyle(style)) void this.piano.load();
        if (previous !== style && this.isPlaying) {
            // Cancel only accompaniment voices from the previous style; keep live keys and melody intact.
            if (previous.startsWith('band_')) this.bassVoice.silence();
            if (isPianoStyle(previous)) {
                this.piano.silence(['harmony']);
                this.harmonyFallback.silence();
            } else {
                this.polySynth.silence();
            }
            if (!isPianoStyle(style)) this.lastPianoVoicing = [];
        }
    }

    /**
     * Stores the original harmonic sequence so meter changes rebuild the grid synchronously
     * inside the scheduler (before the new bar's first attack) without waiting for React.
     *
     * Continuity policy on meter change: preserve the next chord's index in `harmonySequence`
     * by jumping `harmonyPosition` to the first slot of that chord in the new meter's grid.
     */
    public setHarmonySequence(sequence: HarmonyStep[], grouping = this.currentPattern?.grouping) {
        const changed = JSON.stringify(this.harmonySequence) !== JSON.stringify(sequence);
        if (changed && this.isPlaying) this.interruptGroupedPad(this.audioContext.currentTime);
        this.harmonySequence = sequence;
        const meter = this.currentPattern?.timeSignature ?? [4, 4];
        const meterKey = harmonyMeterKey(meter, grouping);
        if (!changed && this.harmonyMeterKey === meterKey) return;
        const sameMeter = this.harmonyMeterKey?.startsWith(`${meter[0]}/${meter[1]}:`) ?? false;
        this.rebuildHarmonyFromSequence(meter, !changed, grouping, !changed && sameMeter);
    }

    private readHarmonyContinuation(preserveChord: boolean): {
        completedCycle: boolean;
        targetSequenceIndex: number | null;
        oldSlot: number | null;
    } {
        const indices = this.harmonyGrid?.indices;
        if (!preserveChord || !indices || indices.length === 0) {
            return { completedCycle: false, targetSequenceIndex: null, oldSlot: null };
        }
        const completedCycle = this.endingCycle && this.harmonyPosition > 0 && this.harmonyPosition % indices.length === 0;
        const oldSlot = this.harmonyPosition % indices.length;
        return { completedCycle, targetSequenceIndex: indices[oldSlot] ?? null, oldSlot };
    }

    private rebuildHarmonyFromSequence(
        meter: [number, number],
        preserveChord: boolean,
        grouping?: readonly number[],
        preserveGridPosition = false,
    ) {
        if (!this.harmonySequence) return;
        const { completedCycle, targetSequenceIndex, oldSlot } = this.readHarmonyContinuation(preserveChord);

        const grid = harmonyGrid(this.harmonySequence, meter, grouping);
        this.harmonyGrid = grid;
        this.harmonyProgression = grid.indices.map(i => this.harmonySequence![i].notes);
        this.harmonyVoicings = grid.indices.map(i => readHarmonyVoicing(this.harmonySequence![i]));
        this.harmonyMeterKey = harmonyMeterKey(meter, grouping);

        if (completedCycle) {
            // Preserve the completed-cycle boundary across the meter switch so finishCycle() still closes here.
            this.harmonyPosition = grid.indices.length;
            return;
        }
        if (preserveGridPosition && oldSlot !== null) {
            this.harmonyPosition = oldSlot % grid.indices.length;
            return;
        }
        if (targetSequenceIndex !== null) {
            const nextSlot = grid.indices.indexOf(targetSequenceIndex);
            this.harmonyPosition = nextSlot >= 0 ? nextSlot : 0;
            return;
        }
        this.harmonyPosition = 0;
        this.lastChord = [];
        this.lastPianoVoicing = [];
    }

    public setHarmonyProgression(chords: string[][], grid?: HarmonyGrid) {
        const isDifferent = JSON.stringify(this.harmonyProgression) !== JSON.stringify(chords);
        if (isDifferent && this.isPlaying) this.interruptGroupedPad(this.audioContext.currentTime);
        this.harmonySequence = null;
        this.harmonyMeterKey = null;
        if (isDifferent || JSON.stringify(this.harmonyGrid) !== JSON.stringify(grid)) {
            this.harmonyGrid = grid;
            this.harmonyProgression = chords;
            this.harmonyVoicings = [];
            this.harmonyPosition = 0;
            this.lastChord = [];
        }
    }

    private harmonyLevel = 0.3;
    public setHarmonyVolume(vol: number) {
        this.harmonyLevel = vol;
        if (this.accompanimentStyle.startsWith('band_')) vol = Math.pow(Math.max(0, vol), 0.35);
        this.polySynth.setVolume(vol);
        this.piano.setHarmonyVolume(vol);
        this.harmonyFallback.setVolume(vol);
        this.bassVoice.setVolume(vol);
    }

    // --- Piano ---
    /** Starts downloading the piano samples (idempotent). */
    public preloadPiano(): Promise<boolean> {
        return this.piano.load();
    }

    public getPianoStatus(): PianoStatus {
        return this.piano.status;
    }

    public onPianoStatusChange(listener: (status: PianoStatus) => void): () => void {
        return this.piano.onStatusChange(listener);
    }

    /** Output latency, so a key pressed "with the click the musician heard" is recorded on that click. */
    private inputLatency(): number {
        const c = this.audioContext as AudioContext & { outputLatency?: number; baseLatency?: number };
        const latency = c.outputLatency || c.baseLatency || 0;
        return Number.isFinite(latency) ? Math.min(0.15, Math.max(0, latency)) : 0;
    }

    /** A key of the on-screen / computer keyboard went down. Recorded when a take is running. */
    public pianoNoteOn(midi: number, velocity: number) {
        const now = this.audioContext.currentTime;
        this.pianoNoteOff(midi); // retrigger: lift the same key first
        this.liveVoices.set(midi, this.piano.noteOn(midi, now, velocity, 'live'));

        const take = this.take;
        if (take && this.isPlaying) {
            const heardAt = now - this.inputLatency();
            if (take.acceptsLateNotesAt(heardAt) && take.noteOn(midi, velocity, heardAt) && take.isFinished) {
                // A note just before the downbeat that closed the take still belongs to it.
                this.melody = take.toMelody();
                this.onMelodyRecorded?.(this.melody, true);
            }
        }
    }

    public pianoNoteOff(midi: number) {
        if (!this.liveVoices.has(midi)) return;
        const now = this.audioContext.currentTime;
        this.piano.noteOff(this.liveVoices.get(midi) ?? null, now);
        this.liveVoices.delete(midi);
        this.take?.noteOff(midi, now - this.inputLatency());
    }

    /** Sustain pedal of the live keyboard (computer pedal button / Shift, MIDI CC64). */
    public setPianoSustain(down: boolean) {
        this.piano.setSustain(down);
    }

    /** Lifts every key held on the live keyboard (focus lost, panel unmounted...). */
    public releaseAllPianoKeys() {
        Array.from(this.liveVoices.keys()).forEach(midi => this.pianoNoteOff(midi));
    }

    /** Melody looped in sync with the bar (null = none). */
    public setMelody(melody: Melody | null) {
        this.melody = melody;
        if (melody && melody.notes.length > 0) void this.piano.load();
    }

    public setOnMelodyRecorded(callback: (melody: Melody, isLateUpdate: boolean) => void) {
        this.onMelodyRecorded = callback;
    }

    /**
     * Arms the recorder: after `countInBars` bar lines (and never during a form's count-in
     * or silence), the next `bars` bars are recorded, then the take loops at once.
     */
    public armMelodyRecording(bars: number, countInBars: number = 0) {
        this.take = null;
        this.pendingTake = { bars: Math.max(1, Math.round(bars)), countIn: Math.max(0, Math.round(countInBars)) };
        void this.piano.load();
    }

    /** Drops an armed or running take (a finished one is kept). */
    public cancelMelodyRecording() {
        this.pendingTake = null;
        if (this.take && !this.take.isFinished) this.take = null;
    }

    public getMelodyState(): MelodyRecordState {
        if (this.take && !this.take.isFinished) return 'recording';
        return this.pendingTake ? 'armed' : 'idle';
    }

    // --- Transport ---
    public getTempo(): number {
        return this.tempo;
    }

    /** Last tempo requested by the user, including a deferred change awaiting the next bar line. */
    public getRequestedTempo(): number {
        return this.pendingTempo ?? this.tempo;
    }

    /** Resolves when the instrument samples are decoded (or failed and will use synthesis). */
    public whenReady(): Promise<void> {
        return this.synthesizer.loadPromise ?? Promise.resolve();
    }

    public getIsPlaying(): boolean {
        return this.isPlaying;
    }

    public getIsPaused(): boolean {
        return this.isPaused;
    }

    public getPausePending(): boolean {
        return this.pauseAtTime !== null;
    }

    public setPauseListener(listener: ((state: 'pending' | 'paused' | 'idle') => void) | null): void {
        this.pauseListener = listener;
    }

    /** Requests a pause at the next bar line without discarding the current session. */
    public pause(): void {
        if (!this.isPlaying || this.pauseAtTime !== null || this.disposed || !this.currentPattern) return;

        const pattern = this.currentPattern;
        const barDuration = getBarDurationSeconds(this.tempo, pattern.timeSignature);
        // Scheduling runs ahead of audible playback, so pin the pause to the
        // bar currently heard instead of interpreting queued steps as position.
        const now = this.audioContext.currentTime;
        const boundary = !this.gridAnchored
            ? this.currentBarStartTime + barDuration
            : this.currentBarStartTime + (now < this.currentBarStartTime ? 0 : barDuration);
        this.pauseAtTime = boundary;
        // A step at the upcoming bar may already be inside the lookahead window.
        // Remove those future attacks now so none can leak before pause confirmation.
        this.cancelScheduledVoicesFrom(boundary);
        this.pauseListener?.('pending');
        this.scheduler();
    }

    /** Continues a paused session from its saved bar, harmony and trainer state. */
    public resume(): void {
        if (!this.isPaused || this.disposed) return;
        this.isPaused = false;
        this.isPlaying = true;
        this.pauseAtTime = null;
        this.nextNoteTime = this.audioContext.currentTime + 0.05;
        this.currentBarStartTime = this.nextNoteTime;
        this.currentBarHasScheduledCut = false;
        this.futureBarStartState = null;
        this.gridAnchored = false;
        this.clockWorker?.postMessage({ action: 'start', interval: this.lookahead });
        this.startVisualLoop();
        this.pauseListener?.('idle');
    }

    public setTempo(bpm: number) {
        if (!(bpm > 0)) return;

        if (this.isPlaying && (this.currentBarHasScheduledCut || this.pauseAtTime !== null)) {
            // Defer tempo changes until step 0 of the next bar so the scheduled cut/ending
            // window and pre-scheduled harmony attacks stay aligned with this bar's tempo.
            this.pendingTempo = bpm === this.tempo ? null : bpm;
            return;
        }

        this.pendingTempo = null;
        if (this.tempo === bpm) return;

        const now = this.audioContext.currentTime;
        this.interruptGroupedPad(now);
        const ratio = this.tempo / bpm;
        this.tempo = bpm;

        const anchoredToFutureBar = this.isPlaying && this.currentStepIndex > 0 && now < this.currentBarStartTime;

        // Keep pending visual events consistent with the new tempo without mutating prior-bar events.
        this.updateVisualQueueTempo(bpm, anchoredToFutureBar);

        if (this.isPlaying) {
            if (anchoredToFutureBar) {
                this.rewindFutureBarForTempoChange();
                this.scheduler();
            } else {
                this.rescaleNextNoteTime(ratio, now, false);
            }
        }
    }

    private rewindFutureBarForTempoChange() {
        const fromTime = this.currentBarStartTime;
        this.synthesizer.cancelFrom(fromTime);
        this.bassVoice.cancelFrom(fromTime);
        this.piano.cancelFrom(fromTime, this.melody ? ['harmony', 'melody'] : ['harmony']);
        if (this.melody) this.melodyFallback.cancelFrom(fromTime);
        this.harmonyFallback.cancelFrom(fromTime);
        this.polySynth.cancelFrom(fromTime);
        this.visualQueue = this.visualQueue.filter(event => event.time < fromTime);

        if (this.futureBarStartState) {
            this.harmonyPosition = this.futureBarStartState.harmonyPosition;
            this.currentChordIndex = this.futureBarStartState.chordIndex;
            this.lastChord = [...this.futureBarStartState.lastChord];
            this.lastPianoVoicing = [...this.futureBarStartState.lastPianoVoicing];
        }
        this.currentStepIndex = 0;
        this.nextNoteTime = fromTime;
    }

    private updateVisualQueueTempo(bpm: number, anchoredToFutureBar: boolean) {
        this.visualQueue.forEach(event => {
            if (!anchoredToFutureBar || event.time >= this.currentBarStartTime) {
                event.bpm = bpm;
            }
        });
    }

    private rescaleNextNoteTime(ratio: number, now: number, anchoredToFutureBar: boolean) {
        // Anchor to the upcoming bar line when step zero is already queued so phase stays intact.
        const anchor = anchoredToFutureBar ? this.currentBarStartTime : now;
        const timeToNext = this.nextNoteTime - anchor;
        if (timeToNext > 0 && (anchoredToFutureBar || timeToNext < 1.0)) {
            this.nextNoteTime = anchor + (timeToNext * ratio);
        }
    }

    private applyPendingTempo() {
        if (this.pendingTempo === null) return;
        if (this.pendingTempo !== this.tempo) this.interruptGroupedPad(this.nextNoteTime);
        this.tempo = this.pendingTempo;
        this.pendingTempo = null;
    }

    /** Random timing deviation applied to instruments (never to the guide click). */
    public setHumanize(milliseconds: number) {
        const clamped = Number.isFinite(milliseconds) ? Math.min(30, Math.max(0, milliseconds)) : 0;
        this.humanizeSeconds = clamped / 1000;
        this.performance = { ...this.performance, humanizeMs: clamped };
    }

    /** Configures reproducible performance variation settings (click stays exact). */
    public setPerformance(settings: PerformanceSettings) {
        const clamped = clampPerformanceSettings(settings);
        const cuesChanged = JSON.stringify(this.performance.cues) !== JSON.stringify(clamped.cues);
        const previousSettingSeed = this.performance.seed;
        const previousActiveSeed = this.activePerformanceSeed;
        this.performance = clamped;
        if (cuesChanged && hasActiveCues(clamped.cues)) this.interruptGroupedPad(this.audioContext.currentTime);
        this.humanizeSeconds = clamped.humanizeMs / 1000;

        if (clamped.seed !== null) {
            this.activePerformanceSeed = clamped.seed;
        } else if (previousSettingSeed !== null) {
            this.activePerformanceSeed = createPerformanceSeed();
        }

        if (this.activePerformanceSeed !== previousActiveSeed) {
            this.notifySynthesizerSeed(this.activePerformanceSeed);
        }
    }

    private notifySynthesizerSeed(seed: number) {
        this.synthesizer.setPerformanceSeed(seed);
    }

    private randomFor(lane: string, bar: number, index: number): number {
        return randomAt(this.activePerformanceSeed, lane, bar, index);
    }

    private varyVelocity(baseVelocity: number, instrument: string, bar: number, index: number): number {
        if (this.performance.variation <= 0 || baseVelocity <= 0) return baseVelocity;
        const spread = (this.performance.variation / 100) * 0.25;
        const rand = this.randomFor(`drum-velocity:${instrument}`, bar, index);
        const scaled = baseVelocity * (1 + (rand - 0.5) * 2 * spread);
        return Math.min(1.5, Math.max(0, scaled));
    }

    /**
     * Loads a pattern.
     * - Stopped: applied immediately.
     * - Playing, same pattern edited with the same meter: hot-swapped, heard from the next step.
     * - Playing, different pattern or meter: queued for the next bar line.
     */
    public setPattern(pattern: RhythmPattern) {
        if (this.currentPattern === pattern) {
            this.queuedPattern = null; // Re-selecting the active pattern cancels a pending switch.
            return;
        }
        if (this.queuedPattern === pattern) return;

        if (!this.isPlaying || !this.currentPattern) {
            this.applyPattern(pattern);
            this.currentStepIndex = 0;
            this.trainerCurrentBarCount = 0;
            this.visualQueue = [];
            return;
        }

        if (pattern.id === this.currentPattern.id && sameMeter(pattern, this.currentPattern)) {
            // Live edit: swap the steps in place without touching a pending switch.
            this.currentPattern = pattern;
            this.stepCache = buildStepCache(pattern);
            return;
        }

        this.queuedPattern = pattern;
    }

    private applyPattern(pattern: RhythmPattern) {
        const previousPattern = this.currentPattern;
        const continuity = patternContinuityChange(previousPattern, pattern);
        if (this.isPlaying && continuity.interruptPad) this.interruptGroupedPad(this.nextNoteTime);
        this.currentPattern = pattern;
        this.patternGeneration++;
        this.queuedPattern = null;
        this.stepCache = buildStepCache(pattern);
        if (this.harmonySequence && continuity.rebuildHarmony) {
            this.rebuildHarmonyFromSequence(pattern.timeSignature, this.isPlaying, pattern.grouping, continuity.preserveGridPosition);
        }
    }

    public getQueuedPatternId(): string | null {
        return this.queuedPattern ? this.queuedPattern.id : null;
    }

    public getPatternGeneration(): number {
        return this.patternGeneration;
    }

    public configureTrainer(config: TrainerConfig) {
        const wasActive = this.trainer.active;
        this.trainer = { ...config };

        if (config.active && (!wasActive || !this.isPlaying)) {
            this.setTempo(config.startBpm);
            this.trainerCurrentBarCount = 0;
            this.trainerHoldBars = 0;
        }
    }

    public setSilenceMode(active: boolean, chance: number = 0.2) {
        this.silenceModeActive = active;
        this.silenceChance = Math.min(1, Math.max(0, chance));
        if (active) this.interruptGroupedPad(this.audioContext.currentTime);
        if (!active) this.isMutedBar = false;
    }

    public resetPracticeStats() {
        this.totalBarsPracticed = 0;
    }

    public getPracticeStats() {
        return { totalBars: this.totalBarsPracticed };
    }

    public setOnPlaybackUpdate(callback: (event: PlaybackEvent) => void) {
        this.onPlaybackUpdate = callback;
    }

    public setOnStopped(callback: (reason: 'form_finished' | 'cycle_finished') => void) {
        this.onStopped = callback;
    }

    public configureFormas(enabled: boolean, genre: FormGenre, introBars: number) {
        this.formasMode = enabled;
        this.formasGenre = genre;
        this.formasIntroBars = introBars;
    }

    public start() {
        if (this.isPlaying || this.isPaused || this.disposed) return;

        this.isPlaying = true;
        this.currentStepIndex = 0;
        this.harmonyPosition = 0;
        this.lastChord = [];
        this.lastPianoVoicing = [];
        this.currentChordIndex = -1;
        this.melodyBar = 0;
        this.melodyBarPlayed = false;
        this.visualQueue = [];
        this.pendingVisualChordEvents = [];
        this.formEndTime = null;
        this.isMutedBar = false;
        this.trainerCurrentBarCount = 0;
        this.trainerHoldBars = 0;
        if (this.trainer.active) {
            this.tempo = this.trainer.startBpm;
        }
        this.nextNoteTime = this.audioContext.currentTime + 0.05; // Slight buffer
        this.currentBarStartTime = this.nextNoteTime;
        this.barIndex = 0;
        this.currentBarIsFinal = false;
        this.currentBarHasScheduledCut = false;
        this.pendingTempo = null;
        this.futureBarStartState = null;
        this.lastRecorderBarIndex = -1;
        this.activePerformanceSeed = this.performance.seed ?? createPerformanceSeed();
        this.notifySynthesizerSeed(this.activePerformanceSeed);
        this.gridAnchored = false;

        if (this.formasMode) {
            this.formSections = buildFormSections(this.formasGenre, this.formasIntroBars);
            this.currentSectionIdx = 0;
            this.currentFormBar = 0;
            this.currentFormTotalBars = 0;
        }

        this.clockWorker?.postMessage({ action: 'start', interval: this.lookahead });
        this.startVisualLoop();
    }

    /** Freeze scheduling at the next complete progression, bar or natural form ending. */
    public finishCycle() {
        if (!this.isPlaying) return;
        this.endingCycle = true;
    }

    public stop() {
        const shouldNotifyIdle = this.isPaused || this.pauseAtTime !== null;
        this.pauseAtTime = null;
        this.isPaused = false;
        this.endingCycle = false;
        this.cycleEndTime = null;
        this.currentBarIsFinal = false;
        this.currentBarHasScheduledCut = false;
        this.futureBarStartState = null;
        this.lastRecorderBarIndex = -1;
        if (this.trainer.active) {
            this.pendingTempo = null;
            this.tempo = this.trainer.startBpm;
        } else {
            this.applyPendingTempo();
        }
        this.trainerCurrentBarCount = 0;
        this.trainerHoldBars = 0;
        if (this.isPlaying || shouldNotifyIdle) {
            this.synthesizer.silence();
            this.polySynth.silence();
            this.bassVoice.silence();
            this.harmonyFallback.silence();
            this.pianoFallback.silence();
            this.melodyFallback.silence();
            // Keys still held by the musician keep sounding; scheduled piano notes are cut.
            this.piano.silence(['harmony', 'melody']);
        }
        this.cancelMelodyRecording();
        this.take = null;
        this.isPlaying = false;
        this.clockWorker?.postMessage({ action: 'stop' });
        this.stopVisualLoop();
        this.visualQueue = [];
        this.pendingVisualChordEvents = [];
        this.formEndTime = null;
        this.currentStepIndex = 0;
        this.nextNoteTime = 0;
        this.currentBarStartTime = 0;
        this.barIndex = 0;
        if (this.queuedPattern) {
            // A queued switch that never reached its bar line becomes the active pattern.
            this.applyPattern(this.queuedPattern);
        }
        this.harmonyPosition = 0;
        this.lastChord = [];
        this.lastPianoVoicing = [];
        this.currentChordIndex = -1;
        if (shouldNotifyIdle) this.pauseListener?.('idle');
    }

    /** Releases the worker, the animation loop and every audio node. The instance is unusable afterwards. */
    public dispose() {
        if (this.disposed) return;
        this.stop();
        this.disposed = true;
        this.clockWorker?.terminate();
        this.clockWorker = null;
        this.onPlaybackUpdate = null;
        this.onStopped = null;
        this.onMelodyRecorded = null;
        this.pauseListener = null;
        this.liveVoices.clear();
        this.synthesizer.dispose();
        this.polySynth.dispose();
        this.bassVoice.dispose();
        this.harmonyFallback.dispose();
        this.piano.dispose();
        this.pianoFallback.dispose();
        this.melodyFallback.dispose();
    }

    public playOneShot(instrument: string, modifier?: string) {
        const time = this.audioContext.currentTime;
        this.synthesizer.playPreview(instrument, time, 1.0, modifier); // Full velocity for preview
    }

    private cycleComplete() {
        if (!this.endingCycle || this.formasMode || !this.currentPattern) return false;
        if (!this.harmonyProgression.length) return this.currentStepIndex === 0 && this.gridAnchored;
        return false; // Harmony cycles end at the exact theoretical slot boundary inside scheduleNote.
    }

    private segmentCount() {
        if (this.harmonyGrid) return this.harmonyGrid.segments;
        const pattern = this.currentPattern;
        return pattern && getGroupCount(pattern.timeSignature, pattern.grouping) % 2 === 0 && pattern.subdivision % 2 === 0 ? 2 : 1;
    }

    private canSustainGroupedPad(): boolean {
        return this.accompanimentStyle === 'pad' &&
            this.currentPattern?.grouping !== undefined &&
            !hasActiveCues(this.performance.cues) &&
            !this.silenceModeActive;
    }

    private interruptGroupedPad(fromTime: number) {
        if (this.accompanimentStyle === 'pad' && this.currentPattern?.grouping !== undefined) {
            this.polySynth.truncateFrom(fromTime);
        }
    }

    private harmonySpan(chordIndex: number, slotInBar: number): number {
        const grid = this.harmonyGrid;
        if (!grid) return 1;
        const cappedSpan = attackLength(grid, chordIndex, slotInBar);
        const attackSlots = grid.attackSlots;
        if (!this.canSustainGroupedPad() || !attackSlots) return cappedSpan;
        if (!attackSlots.includes(chordIndex)) return 0;
        const nextAttack = attackSlots.find(slot => slot > chordIndex);
        const cycleEnd = nextAttack ?? grid.indices.length + (attackSlots[0] ?? 0);
        return Math.max(0, cycleEnd - chordIndex);
    }

    private scheduler() {
        if (!this.isPlaying) return;

        const now = this.audioContext.currentTime;

        if (this.formEndTime !== null && now >= this.formEndTime) {
            this.completeForm();
            return;
        }
        if (this.cycleEndTime !== null) {
            if (now >= this.cycleEndTime) {
                this.stop();
                this.onStopped?.('cycle_finished');
            }
            return;
        }

        // Before the first note (start/resume) or after a long stall (e.g. a throttled background
        // tab) restart the grid from now instead of skipping or fast-forwarding through bars.
        const behind = now - this.nextNoteTime;
        if ((!this.gridAnchored && behind > 0) || behind > this.maxCatchUpSeconds) {
            this.nextNoteTime = now;
        }

        // A finished take stops accepting late notes half a step after its last bar line.
        if (this.take?.isFinished && !this.take.acceptsLateNotesAt(now - this.inputLatency())) {
            this.take = null;
        }

        while (this.isPlaying && this.formEndTime === null && this.cycleEndTime === null && this.nextNoteTime < now + this.scheduleAheadTime) {
            if (this.pauseAtTime !== null && this.nextNoteTime >= this.pauseAtTime - 1e-9) {
                if (now >= this.pauseAtTime) this.confirmPause();
                return;
            }
            if (this.cycleComplete()) {
                this.cycleEndTime = this.nextNoteTime;
                return;
            }
            const time = this.nextNoteTime;
            // Steps missed during a short stall advance silently so the grid stays in phase
            // (playing them would fire a burst of notes at once).
            const missed = time < now - this.lateToleranceSeconds;
            this.scheduleNote(time, missed);
            this.nextStep(time, missed);
            if (this.pauseAtTime !== null) this.cancelScheduledVoicesFrom(this.pauseAtTime);
            this.gridAnchored = true;
        }
        if (this.pauseAtTime !== null && now >= this.pauseAtTime) this.confirmPause();
    }

    private confirmPause(): void {
        if (!this.isPlaying || this.pauseAtTime === null) return;
        const boundary = this.pauseAtTime;
        this.pauseAtTime = null;

        // The lookahead may already have queued step zero at the pause boundary.
        // Restore its pre-step harmony snapshot so resume plays that chord once.
        if (this.currentStepIndex > 0 && this.currentBarStartTime >= boundary - 1e-9 && this.futureBarStartState) {
            this.harmonyPosition = this.futureBarStartState.harmonyPosition;
            this.currentChordIndex = this.futureBarStartState.chordIndex;
            this.lastChord = [...this.futureBarStartState.lastChord];
            this.lastPianoVoicing = [...this.futureBarStartState.lastPianoVoicing];
            this.currentStepIndex = 0;
            this.nextNoteTime = boundary;
        }

        // Cancel attacks queued beyond the bar, then fade every sounding voice and held key.
        this.cancelScheduledVoicesFrom(boundary);
        this.synthesizer.silence();
        this.polySynth.silence();
        this.bassVoice.silence();
        this.harmonyFallback.silence();
        this.pianoFallback.silence();
        this.melodyFallback.silence();
        this.piano.silence(['harmony', 'melody', 'live']);
        this.cancelMelodyRecording();
        this.take = null;
        this.isPlaying = false;
        this.isPaused = true;
        this.clockWorker?.postMessage({ action: 'stop' });
        this.stopVisualLoop();
        this.visualQueue = [];
        this.pendingVisualChordEvents = [];
        this.pauseListener?.('paused');
    }

    private cancelScheduledVoicesFrom(boundary: number): void {
        this.synthesizer.cancelFrom(boundary);
        this.bassVoice.cancelFrom(boundary);
        this.piano.cancelFrom(boundary, ['harmony', 'melody', 'live']);
        this.pianoFallback.cancelFrom(boundary);
        this.melodyFallback.cancelFrom(boundary);
        this.harmonyFallback.cancelFrom(boundary);
        this.polySynth.cancelFrom(boundary);
    }

    private currentSection(): FormSection | null {
        return this.formasMode ? this.formSections[this.currentSectionIdx] ?? null : null;
    }

    private grooveOffset(idx: number, stepDuration: number, activeSteps: RhythmStep[]): number {
        const pattern = this.currentPattern!;
        switch (pattern.grooveType) {
            case 'swing_triplet':
                return idx % 2 !== 0 ? stepDuration * (pattern.swingBase || 0.15) : 0;
            case 'samba_carioca': {
                const pos = idx % 4;
                if (pos === 1) return stepDuration * 0.18;
                if (pos === 3) return -stepDuration * 0.05;
                return 0;
            }
            case 'chacarera_poliritmica':
                // Urgency on beat 3 of the 3/4 feel (step 9)
                return activeSteps.some(s => s.step === 9) ? -0.003 : 0;
            case 'chacarera_trunca':
                // Trunca push lands on the characteristic step-11 resolution
                return activeSteps.some(s => s.step === 11) ? -0.003 : 0;
            case 'zamba_tradicional':
                // Drag on the main "Pám" (step 9)
                return activeSteps.some(s => s.step === 9) ? stepDuration * 0.12 : 0;
            case 'chamame_saltadito':
                if (idx === 4) return -0.006;
                if (idx === 10) return -0.004;
                return 0;
            case 'salsa_tumbao':
                return idx === 7 || idx === 15 ? -0.004 : 0;
            case 'cumbia_colombiana': {
                const pos = idx % 4;
                if (pos === 1) return stepDuration * 0.08;
                if (pos === 3) return -stepDuration * 0.04;
                return 0;
            }
            default:
                return 0;
        }
    }

    private scheduleNote(time: number, silent = false) {
        if (!this.currentPattern) return;

        const sub = this.currentPattern.subdivision;
        const ts = this.currentPattern.timeSignature;
        const idx = this.currentStepIndex;
        const section = this.currentSection();
        if (idx === 0) {
            this.applyPendingTempo();
            this.currentBarHasScheduledCut = false;
            this.currentBarStartTime = Math.max(this.audioContext.currentTime, time);
            this.currentBarIsFinal = this.computeIsFinalBar(0);
            this.futureBarStartState = {
                harmonyPosition: this.harmonyPosition,
                chordIndex: this.currentChordIndex,
                lastChord: [...this.lastChord],
                lastPianoVoicing: [...this.lastPianoVoicing],
            };
        }
        const barDuration = getBarDurationSeconds(this.tempo, ts);
        if (idx === 0) {
            this.scheduleBarPercussionCut(ts, barDuration, silent);
        }

        // --- HARMONY TRIGGER ---
        this.pendingVisualChordEvents = [];
        const harmonyAllowed = !section || (section.audioId !== 'Precuenta' && section.audioId !== 'Silencio');
        const groups = getGroupCount(ts, this.currentPattern.grouping);
        const segments = this.segmentCount();
        const slotTimings = harmonySlotTimingsInStep(idx, sub, segments, time, barDuration);

        if (slotTimings.length > 0) {
            if (this.harmonyProgression.length > 0 && harmonyAllowed) {
                for (const { slot: slotInBar, time: slotTime } of slotTimings) {
                    if (
                        this.endingCycle &&
                        !this.formasMode &&
                        this.harmonyPosition > 0 &&
                        this.harmonyPosition % this.harmonyProgression.length === 0
                    ) {
                        this.cycleEndTime = Math.max(slotTime, this.audioContext.currentTime);
                        break;
                    }
                    const now = this.audioContext.currentTime;
                    const slotMissed = slotTime < now - this.lateToleranceSeconds;
                    const chordIndex = this.harmonyPosition % this.harmonyProgression.length;
                    if (slotTime <= time + 1e-9) {
                        this.currentChordIndex = chordIndex;
                    } else {
                        this.pendingVisualChordEvents.push({ time: slotTime, chordIndex, silent: slotMissed });
                    }
                    const chord = this.harmonyProgression[chordIndex];
                    const voicing = this.harmonyVoicings[chordIndex];
                    const span = this.harmonySpan(chordIndex, slotInBar);
                    const segmentDuration = barDuration * span / segments;
                    const usesDenominatorUnits = this.currentPattern.grouping !== undefined && this.harmonyGrid !== undefined;
                    const accompanimentBarBeats = usesDenominatorUnits ? segments : groups;
                    const beats = usesDenominatorUnits ? span : groups * span / segments;
                    const barBeatOffset = usesDenominatorUnits ? slotInBar : groups * slotInBar / segments;

                    if (slotMissed) {
                        // Missed during a stall: keep voice leading anchored to the progression.
                        if (chord && chord.length > 0) this.lastChord = chord;
                    } else if (span > 0 && chord && chord.length > 0 && !(this.silenceModeActive && this.isMutedBar)) {
                        // A slightly late chord starts now: envelope ramps can't be scheduled in the past.
                        const chordTime = Math.max(slotTime, now);
                        const slotContext = this.buildSlotCueContext(ts, barDuration, slotInBar, segments);
                        const playedChord = this.scheduleHarmonySegment(chord, segmentDuration, chordTime, beats, accompanimentBarBeats, barBeatOffset, ts, slotContext, voicing);
                        this.lastChord = playedChord;
                    }
                    this.harmonyPosition += this.harmonyGrid ? 1 : 2 / segments;
                }
            } else {
                this.currentChordIndex = -1;
            }
        }

        if (this.cycleEndTime !== null && this.cycleEndTime <= time + 1e-9) {
            return; // Cycle finished right on this step boundary: do not sound the next cycle.
        }

        this.scheduleMelody(time, idx, sub, ts, harmonyAllowed, silent);

        if (silent) {
            return; // Missed step: harmony counters advanced above, nothing sounds.
        }
        if (this.silenceModeActive && this.isMutedBar) {
            return; // Silent bar: the musician keeps time alone.
        }
        if (section?.audioId === 'Silencio') {
            return;
        }

        const activeSteps = this.stepCache.get(idx + 1) || [];
        const stepDuration = getBarDurationSeconds(this.tempo, ts) / sub;
        const now = this.audioContext.currentTime;

        const groove = this.grooveOffset(idx, stepDuration, activeSteps);
        const jitter = this.humanizeSeconds > 0
            ? (this.randomFor('drum-timing', this.barIndex, idx) - 0.5) * this.humanizeSeconds
            : 0;
        // Keep every hit inside its own bar: never before the downbeat and strictly before the next bar line.
        const barEndTime = time + (sub - idx) * stepDuration;
        const upperMargin = Math.min(1e-4, stepDuration * 0.5);
        const maxPlayTime = Math.max(this.currentBarStartTime, barEndTime - upperMargin);
        const boundedTime = Math.min(maxPlayTime, Math.max(this.currentBarStartTime, time + groove + jitter));
        const playTime = Math.max(now, boundedTime);
        const barExpired = now >= barEndTime;
        const barDurationSeconds = sub * stepDuration;
        const drumCueMuted = !this.isPercussionAllowedByCue(ts, barDurationSeconds, playTime, barEndTime);

        activeSteps.forEach(step => {
            if (this.isStepSuppressedBySection(step, section)) return;
            const isClick = step.instrument === 'click';
            if (!isClick && (barExpired || drumCueMuted)) return; // Discard overdue or cue-muted percussion.
            const stepTime = isClick ? Math.max(now, time) : playTime;
            const velocity = isClick
                ? step.velocity
                : this.varyVelocity(step.velocity, step.instrument, this.barIndex, idx);
            this.synthesizer.play(step.instrument, stepTime, velocity, step.modifier);
        });

        // Guide click on every pulse, exactly on the grid (no groove, no humanize).
        const clickVelocity = getClickVelocity(idx, sub, ts, this.currentPattern.grouping);
        if (clickVelocity !== null && !activeSteps.some(s => s.instrument === 'click')) {
            this.synthesizer.play('click', Math.max(now, time), clickVelocity);
        }
    }

    private computeIsFinalBar(fromStepIndex: number): boolean {
        if (!this.endingCycle || this.formasMode || !this.currentPattern) return false;
        const len = this.harmonyProgression.length;
        if (len === 0) return true;
        const rem = this.harmonyPosition % len;
        if (this.harmonyPosition > 0 && rem === 0) return false;
        const sub = this.currentPattern.subdivision;
        const segments = this.segmentCount();
        const barDuration = getBarDurationSeconds(this.tempo, this.currentPattern.timeSignature);
        let remainingSlots = 0;
        for (let step = fromStepIndex; step < sub; step++) {
            remainingSlots += harmonySlotTimingsInStep(step, sub, segments, 0, barDuration).length;
        }
        const positionAdvance = remainingSlots * (this.harmonyGrid ? 1 : 2 / segments);
        return (len - rem) <= positionAdvance + 1e-9;
    }

    private buildSlotCueContext(
        ts: [number, number],
        barDurationSeconds: number,
        slotInBar: number,
        segments: number,
    ): SlotCueContext {
        return {
            barIndex: this.barIndex,
            timeSignature: ts,
            grouping: this.currentPattern?.grouping,
            slotStartSeconds: (slotInBar / segments) * barDurationSeconds,
            barDurationSeconds,
            isFinalBar: this.currentBarIsFinal,
        };
    }

    private scheduleBarPercussionCut(ts: [number, number], barDuration: number, silent: boolean) {
        if (silent || this.formasMode || (this.silenceModeActive && this.isMutedBar)) return;
        const cut = getPercussionCutWindow(this.performance.cues, {
            barIndex: this.barIndex,
            timeSignature: ts,
            grouping: this.currentPattern?.grouping,
            barDurationSeconds: barDuration,
            isFinalBar: this.currentBarIsFinal,
        });
        if (!cut) return;
        this.synthesizer.schedulePercussionCut(
            this.currentBarStartTime + cut.startOffsetSeconds,
            this.currentBarStartTime + cut.endOffsetSeconds,
        );
        this.currentBarHasScheduledCut = true;
    }

    private isPercussionAllowedByCue(
        ts: [number, number],
        barDurationSeconds: number,
        playTime: number,
        barEndTime: number,
    ): boolean {
        const cues = this.performance.cues;
        if (this.formasMode || !hasActiveCues(cues) || barDurationSeconds <= 0) return true;
        const barStart = barEndTime - barDurationSeconds;
        const barOffset = Math.max(0, playTime - barStart);
        const grouping = this.currentPattern?.grouping;
        const { totalUnits } = getBarGroupBounds(ts, grouping);
        const decision = evaluateArrangementCue(cues, {
            barIndex: this.barIndex,
            timeSignature: ts,
            grouping,
            positionInBar: (barOffset / barDurationSeconds) * totalUnits,
            isFinalBar: this.currentBarIsFinal,
        });
        return decision.percussion;
    }

    private scheduleHarmonySegment(
        chord: string[],
        segmentDuration: number,
        chordTime: number,
        beats: number,
        groups: number,
        barBeatOffset: number,
        ts: [number, number],
        slotContext: SlotCueContext,
        harmonyVoicing?: ChordVoicing,
    ): string[] {
        const cues = this.formasMode ? undefined : this.performance.cues;
        if (isPianoStyle(this.accompanimentStyle)) {
            const { notes, voicing, bassLine } = buildPianoSegment(this.accompanimentStyle, {
                chord,
                previous: this.lastPianoVoicing,
                duration: segmentDuration,
                beats,
                barBeats: groups,
                barBeatOffset,
                timeSignature: ts,
                pulsesPerBeat: isCompoundMeter(ts) ? 3 : 2,
                performance: this.performance,
                barIndex: this.barIndex,
                performanceSeed: this.activePerformanceSeed,
                voicing: harmonyVoicing,
            });
            const filteredBass = filterNotesForCues(bassLine ?? [], cues, slotContext);
            const filteredNotes = filterNotesForCues(notes, cues, slotContext);
            filteredBass.forEach(n => this.bassVoice.playNote(n.midi, n.duration, chordTime + n.offset, n.velocity));
            filteredNotes.forEach(n => this.piano.play(n.midi, chordTime + n.offset, n.velocity, n.duration, 'harmony'));
            this.lastPianoVoicing = voicing;
            return chord;
        }
        const effectiveDuration = hasActiveCues(cues)
            ? clipAccompanimentDuration(cues, slotContext, slotContext.slotStartSeconds, segmentDuration)
            : segmentDuration;
        if (effectiveDuration <= 0) return chord;
        const isClipped = effectiveDuration < segmentDuration - 1e-9;
        const played = harmonyVoicing !== undefined
            ? this.polySynth.playChord(chord, segmentDuration, chordTime, this.accompanimentStyle, this.lastChord, beats, isClipped ? effectiveDuration : undefined, harmonyVoicing)
            : isClipped
                ? this.polySynth.playChord(chord, segmentDuration, chordTime, this.accompanimentStyle, this.lastChord, beats, effectiveDuration)
                : this.polySynth.playChord(chord, segmentDuration, chordTime, this.accompanimentStyle, this.lastChord, beats);
        return Array.isArray(played) ? played : chord;
    }

    private isStepSuppressedBySection(step: RhythmStep, section: FormSection | null): boolean {
        if (!section) return false;
        if (section.audioId === 'Precuenta') return step.instrument !== 'click'; // Count-in: click only
        const isIntro = section.audioId === 'Intro' || section.audioId === 'Interludio';
        return isIntro && step.instrument === 'bombo_leguero' && step.modifier !== 'aro';
    }

    private syncRecorderAtBarStart(time: number, sub: number, stepDuration: number, allowed: boolean) {
        if (this.lastRecorderBarIndex !== this.barIndex) {
            this.lastRecorderBarIndex = this.barIndex;
            this.advanceRecorder(time, sub, stepDuration, allowed);
            this.melodyBarPlayed = allowed;
            return;
        }
        if (this.take && !this.take.isFinished) {
            this.take.updateLastBarStepDuration(time, stepDuration);
        }
    }

    /** Bar lines drive the recorder; every step plays the melody notes that fall inside it. */
    private scheduleMelody(time: number, idx: number, sub: number, ts: [number, number], allowed: boolean, silent = false) {
        const barDuration = getBarDurationSeconds(this.tempo, ts);
        if (idx === 0) {
            this.syncRecorderAtBarStart(time, sub, barDuration / sub, allowed);
        }

        // An armed take (count-in) also silences the old loop: it is about to be replaced.
        const recording = (this.take !== null && !this.take.isFinished) || this.pendingTake !== null;
        // Missed steps (stall) still move the recorder and the loop position, but nothing sounds.
        if (silent || !this.melody || recording || !allowed || (this.silenceModeActive && this.isMutedBar)) return;
        const loopBar = this.melodyBar % this.melody.bars;
        melodyNotesForStep(this.melody, loopBar, idx, sub, barDuration).forEach(n =>
            this.piano.play(n.midi, Math.max(this.audioContext.currentTime, time + n.offset), n.velocity, n.duration, 'melody'));
    }

    private advanceRecorder(time: number, sub: number, stepDuration: number, allowed: boolean) {
        const take = this.take;
        if (take && !take.isFinished) {
            if (take.subdivision !== sub) {
                this.take = null; // the meter changed under the take: drop it
                return;
            }
            if (take.markBar(time, stepDuration)) {
                this.melody = take.finish(time);
                this.melodyBar = 0;
                this.onMelodyRecorded?.(this.melody, false);
            }
            return;
        }
        const pending = this.pendingTake;
        if (!pending) return;
        if (pending.countIn > 0) {
            pending.countIn--;
            return;
        }
        if (!allowed) return; // wait for the form's count-in / silence to end
        this.take = new MelodyRecorder(pending.bars, sub);
        this.take.markBar(time, stepDuration);
        this.pendingTake = null;
    }

    private buildFormState(): FormState | null {
        const section = this.currentSection();
        if (!section) return null;
        return {
            sectionName: section.name,
            sectionBar: this.currentFormBar,
            sectionTotalBars: section.bars,
            totalFormBars: this.currentFormTotalBars,
            part: section.part,
            isFinal: !!section.isFinal
        };
    }

    private nextStep(time: number, silent = false) {
        if (!this.currentPattern) return;

        const sub = this.currentPattern.subdivision;
        const timePerStep = getBarDurationSeconds(this.tempo, this.currentPattern.timeSignature) / sub;
        const pendingChords = this.pendingVisualChordEvents;
        this.pendingVisualChordEvents = [];

        if (this.cycleEndTime !== null && this.cycleEndTime <= time + 1e-9) {
            return;
        }

        const baseEvent = {
            step: this.currentStepIndex,
            patternGeneration: this.patternGeneration,
            bpm: Math.round(this.tempo),
            trainerBar: this.trainerCurrentBarCount,
            totalBars: this.totalBarsPracticed,
            pattern: this.currentPattern,
            formState: this.buildFormState(),
            queuedPatternId: this.getQueuedPatternId(),
            melodyState: this.getMelodyState(),
            recordingBar: this.take && !this.take.isFinished ? this.take.barsStarted - 1 : 0,
        };

        if (!silent) this.visualQueue.push({
            ...baseEvent,
            time,
            chordIndex: this.currentChordIndex,
        });

        for (const pending of pendingChords) {
            this.currentChordIndex = pending.chordIndex;
            if (!pending.silent) {
                this.visualQueue.push({
                    ...baseEvent,
                    time: pending.time,
                    chordIndex: pending.chordIndex,
                });
            }
        }

        this.nextNoteTime += timePerStep;
        this.currentStepIndex++;

        if (this.currentStepIndex < sub) return;

        // --- Bar line ---
        this.currentStepIndex = 0;
        this.barIndex++;
        this.totalBarsPracticed++;
        if (this.melodyBarPlayed) this.melodyBar++;

        if (this.formasMode && this.formSections.length > 0) {
            this.currentFormBar++;
            this.currentFormTotalBars++;

            const section = this.formSections[this.currentSectionIdx];
            if (section && this.currentFormBar >= section.bars) {
                this.currentSectionIdx++;
                this.currentFormBar = 0;

                if (this.currentSectionIdx >= this.formSections.length) {
                    // Stop when the last bar has actually been heard, not when it was scheduled.
                    this.formEndTime = this.nextNoteTime;
                    return;
                }
            }
        }

        // Apply queued pattern switch precisely at the bar boundary
        if (this.queuedPattern) {
            const switchedId = this.queuedPattern.id !== this.currentPattern?.id;
            this.applyPattern(this.queuedPattern);
            if (switchedId && this.currentPattern.recommendedTempo && !this.trainer.active && this.pendingTempo === null) {
                this.tempo = this.currentPattern.recommendedTempo;
            }
        }

        this.isMutedBar = this.silenceModeActive && this.randomFor('practice-silence', this.barIndex, 0) < this.silenceChance;

        if (this.trainer.active && this.pendingTempo === null) {
            this.advanceTrainer();
        }
    }

    private advanceTrainer() {
        this.trainerCurrentBarCount++;
        if (this.trainerCurrentBarCount < this.trainer.barsPerStep) return;
        this.trainerCurrentBarCount = 0;

        const previousTempo = this.tempo;
        const { startBpm, targetBpm, bpmIncrement, mode } = this.trainer;
        if (mode === 'linear') {
            if (startBpm < targetBpm) {
                this.tempo = Math.min(this.tempo + bpmIncrement, targetBpm);
            } else if (startBpm > targetBpm) {
                this.tempo = Math.max(this.tempo - bpmIncrement, targetBpm);
            }
        } else if (this.tempo >= targetBpm) {
            this.trainerHoldBars++;
            if (this.trainerHoldBars > 4) {
                this.tempo = clampBpm(Math.round(this.tempo * this.trainerCoolDownFactor));
                this.trainerHoldBars = 0;
            }
        } else {
            this.tempo = Math.min(this.tempo + bpmIncrement, targetBpm);
        }
        if (this.tempo !== previousTempo) this.interruptGroupedPad(this.nextNoteTime);
    }

    private completeForm() {
        const finishedState: FormState = {
            sectionName: '¡TERMINÓ!',
            sectionBar: 0,
            sectionTotalBars: 0,
            totalFormBars: this.currentFormTotalBars,
            part: 2,
            isFinal: true,
            finished: true
        };
        const pattern = this.currentPattern!;
        this.stop();
        this.onPlaybackUpdate?.({
            step: 0,
            patternGeneration: this.patternGeneration,
            bpm: Math.round(this.tempo),
            trainerBar: 0,
            totalBars: this.totalBarsPracticed,
            pattern,
            formState: finishedState,
            chordIndex: -1,
            queuedPatternId: null,
            melodyState: 'idle',
            recordingBar: 0,
        });
        this.onStopped?.('form_finished');
    }

    private startVisualLoop() {
        if (this.rafId === null && typeof requestAnimationFrame !== 'undefined') {
            this.rafId = requestAnimationFrame(this.runVisualUpdateLoop);
        }
    }

    private stopVisualLoop() {
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    /**
     * requestAnimationFrame loop: releases each queued step to the UI when the
     * audio clock reaches it, and ends finished forms on time.
     */
    private runVisualUpdateLoop = () => {
        this.rafId = null;
        if (!this.isPlaying) return;

        const now = this.audioContext.currentTime;
        let latestUpdate: VisualQueueEvent | null = null;

        while (this.visualQueue.length > 0 && this.visualQueue[0].time <= now) {
            latestUpdate = this.visualQueue.shift()!;
        }

        if (latestUpdate) {
            this.onPlaybackUpdate?.(latestUpdate);
        }

        if (this.formEndTime !== null && now >= this.formEndTime && this.visualQueue.length === 0) {
            this.completeForm();
            return;
        }

        this.startVisualLoop();
    };
}

export default Scheduler;
