/**
 * Original synthesized bass voice built with Web Audio nodes.
 * Provides a defined plucked/fingered attack, warm body, natural decay,
 * velocity-sensitive level and filter brightness, safe clamping for all
 * parameters, instant cutoff of sounding/pending notes, and leak-free cleanup.
 *
 * Connects ONLY to the destination AudioNode passed to the constructor.
 */
import { midiToFrequency } from './piano/notes';

const DEFAULT_VOLUME = 0.7;
const MIN_MIDI = 0;
const MAX_MIDI = 127;
const MIN_FREQ_HZ = 20;
const MIN_DURATION_SEC = 0.04;
const MAX_DURATION_SEC = 10;
const DEFAULT_FADE_SEC = 0.015;
const MIN_FADE_SEC = 0.002;
const MAX_FADE_SEC = 0.2;
const ATTACK_SEC = 0.004;
const SUB_GAIN = 0.65;
const BODY_GAIN = 0.35;
const MAX_NOTE_PEAK = 0.85;
const STOP_TAIL_SEC = 0.01;
const MIN_EXP_GAIN = 0.0001;

const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

interface NormalizedNote {
    freq: number;
    nyquistGuard: number;
    start: number;
    duration: number;
    velocity: number;
}

function normalizeNoteParams(
    midi: number,
    duration: number,
    time: number,
    velocity: number,
    sampleRate: number,
    currentTime: number,
): NormalizedNote | null {
    if (!Number.isFinite(midi) || !Number.isFinite(duration) || !Number.isFinite(time) || !Number.isFinite(velocity)) {
        return null;
    }
    if (duration <= 0) return null;

    const vel = clamp(velocity, 0, 1);
    if (vel === 0) return null;

    const safeMidi = clamp(midi, MIN_MIDI, MAX_MIDI);
    const nyquistGuard = Math.max(MIN_FREQ_HZ, sampleRate * 0.45);
    const rawFreq = midiToFrequency(safeMidi);
    if (!Number.isFinite(rawFreq)) return null;

    return {
        freq: clamp(rawFreq, MIN_FREQ_HZ, nyquistGuard),
        nyquistGuard,
        start: Math.max(time, currentTime),
        duration: clamp(duration, MIN_DURATION_SEC, MAX_DURATION_SEC),
        velocity: vel,
    };
}

function applyBassEnvelope(filter: BiquadFilterNode, env: GainNode, note: NormalizedNote): number {
    const end = note.start + note.duration;
    const peakCutoff = clamp(note.freq * (3.2 + 5.8 * note.velocity), 260, Math.min(3200, note.nyquistGuard));
    const sustainCutoff = clamp(note.freq * (1.8 + 1.4 * note.velocity), 140, Math.min(1200, peakCutoff));
    const filterDecayEnd = note.start + Math.min(0.14, note.duration * 0.55);
    filter.frequency.setValueAtTime(peakCutoff, note.start);
    filter.frequency.exponentialRampToValueAtTime(sustainCutoff, filterDecayEnd);

    const peakGain = MAX_NOTE_PEAK * Math.pow(note.velocity, 1.35);
    const attackEnd = note.start + Math.min(ATTACK_SEC, note.duration * 0.25);
    const releaseTime = Math.min(0.06, note.duration * 0.35);
    const decayTarget = Math.max(attackEnd + 0.01, end - releaseTime);
    const sustainLevel = Math.max(MIN_EXP_GAIN, peakGain * 0.52);

    env.gain.setValueAtTime(0, note.start);
    env.gain.linearRampToValueAtTime(peakGain, attackEnd);
    if (decayTarget > attackEnd) {
        env.gain.exponentialRampToValueAtTime(sustainLevel, decayTarget);
    }
    env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, end);
    env.gain.setValueAtTime(0, end + 0.002);

    return end;
}

function isAlreadyStoppedError(error: unknown): boolean {
    return error instanceof Error && error.name === 'InvalidStateError';
}

function stopSourceSafely(source: OscillatorNode, when: number): void {
    try {
        source.stop(when);
    } catch (error) {
        if (!isAlreadyStoppedError(error)) throw error;
    }
}

interface ActiveBassVoice {
    sources: OscillatorNode[];
    start: number;
    stopAt: number;
    cleanup: () => void;
}

export class BassVoice {
    private readonly context: AudioContext;
    private readonly output: GainNode;
    // Separate fade stage so silence() never overwrites the user's volume setting.
    private readonly fade: GainNode;
    private readonly voices = new Set<ActiveBassVoice>();
    private disposed = false;

    constructor(context: AudioContext, destination: AudioNode) {
        this.context = context;
        this.output = context.createGain();
        this.fade = context.createGain();
        this.output.gain.value = DEFAULT_VOLUME;
        this.fade.gain.value = 1;
        this.output.connect(this.fade);
        this.fade.connect(destination);
    }

    /**
     * Schedules a single bass note at `time` (seconds on `context.currentTime`).
     * Invalid non-finite values or non-positive duration/velocity are safely ignored.
     */
    public playNote(midi: number, duration: number, time: number, velocity: number = 0.8): void {
        if (this.disposed) return;
        const note = normalizeNoteParams(midi, duration, time, velocity, this.context.sampleRate, this.context.currentTime);
        if (!note) return;

        // Per-note graph: (sub sine + body sawtooth) -> lowpass filter -> amp env -> output
        const sub = this.context.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(note.freq, note.start);

        const body = this.context.createOscillator();
        body.type = 'sawtooth';
        body.frequency.setValueAtTime(note.freq, note.start);

        const subGain = this.context.createGain();
        subGain.gain.value = SUB_GAIN;

        const bodyGain = this.context.createGain();
        bodyGain.gain.value = BODY_GAIN;

        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 1.8;

        const env = this.context.createGain();
        const end = applyBassEnvelope(filter, env, note);

        sub.connect(subGain);
        body.connect(bodyGain);
        subGain.connect(filter);
        bodyGain.connect(filter);
        filter.connect(env);
        env.connect(this.output);

        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            this.voices.delete(handle);
            sub.disconnect();
            body.disconnect();
            subGain.disconnect();
            bodyGain.disconnect();
            filter.disconnect();
            env.disconnect();
        };

        const stopAt = end + STOP_TAIL_SEC;
        const handle: ActiveBassVoice = {
            sources: [sub, body],
            start: note.start,
            stopAt,
            cleanup,
        };
        this.voices.add(handle);

        sub.addEventListener('ended', cleanup, { once: true });
        sub.start(note.start);
        body.start(note.start);
        sub.stop(stopAt);
        body.stop(stopAt);
    }

    /** Sets the channel volume safely in [0, 1]. Non-finite values are ignored. */
    public setVolume(vol: number): void {
        if (this.disposed || !Number.isFinite(vol)) return;
        const safeVol = clamp(vol, 0, 1);
        const now = this.context.currentTime;
        this.output.gain.cancelScheduledValues(now);
        this.output.gain.setValueAtTime(safeVol, now);
    }

    /** Fades out sounding notes and cancels all pending scheduled notes. */
    public silence(fadeSeconds: number = DEFAULT_FADE_SEC): void {
        if (this.disposed) return;
        const safeFade = Number.isFinite(fadeSeconds)
            ? clamp(fadeSeconds, MIN_FADE_SEC, MAX_FADE_SEC)
            : DEFAULT_FADE_SEC;
        const now = this.context.currentTime;
        const currentFade = Number.isFinite(this.fade.gain.value) ? clamp(this.fade.gain.value, 0, 1) : 1;

        this.fade.gain.cancelScheduledValues(now);
        this.fade.gain.setValueAtTime(currentFade, now);
        this.fade.gain.linearRampToValueAtTime(0, now + safeFade);
        this.fade.gain.setValueAtTime(1, now + safeFade + 0.005);

        const stopAt = now + safeFade;
        for (const voice of Array.from(this.voices)) {
            for (const source of voice.sources) {
                stopSourceSafely(source, stopAt);
            }
        }
    }

    /**
     * Cancels scheduled voices whose attack is at or after `fromTime`, leaving
     * earlier voices untouched and never extending any voice's original stop time.
     */
    public cancelFrom(fromTime: number): void {
        if (this.disposed || !Number.isFinite(fromTime)) return;
        const now = this.context.currentTime;
        const cutoff = Math.max(now, fromTime);
        for (const voice of Array.from(this.voices)) {
            if (voice.start < fromTime - 1e-6) continue;
            if (voice.start > now) {
                for (const source of voice.sources) {
                    stopSourceSafely(source, voice.start);
                }
                voice.cleanup();
                continue;
            }
            const stopAt = Math.min(voice.stopAt, cutoff);
            for (const source of voice.sources) {
                stopSourceSafely(source, stopAt);
            }
        }
    }

    /** Stops every active or pending note immediately and disconnects all nodes. */
    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const now = this.context.currentTime;

        for (const voice of Array.from(this.voices)) {
            for (const source of voice.sources) {
                stopSourceSafely(source, now);
            }
            voice.cleanup();
        }
        this.voices.clear();

        this.output.disconnect();
        this.fade.disconnect();
    }
}
