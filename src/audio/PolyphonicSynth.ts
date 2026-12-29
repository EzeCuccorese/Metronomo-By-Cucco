
import AudioContextManager from './AudioContextManager';
import { VoiceTracker } from './VoiceTracker';
import type { ChordVoicing } from '../theory/harmonicRhythm';
import { resolveChordNoteStrings } from './harmonyVoicing';
import { midiToFrequency, noteToMidi } from './piano/notes';
import type { PianoStyle } from './piano/pianoAccompaniment';

// Frequency of a note name with octave (e.g. "C4", "G3"), any Tonal spelling (E#, Cb...).
const getFrequency = (noteStr: string): number => {
    const midi = noteToMidi(noteStr.match(/[A-G](?:##|bb|#|b)?-?[0-8]/)?.[0] ?? '');
    return midi !== null ? midiToFrequency(midi) : 440;
};

/** Fade-out ramp applied at the end of a fallback piano note so short notes cut cleanly. */
const FALLBACK_NOTE_RELEASE = 0.022;
const CUTOFF_EPS = 1e-6;
/** Keeps 1–3 simultaneous voices untouched and caps 4+ voices at the 3-voice energy ceiling. */
const chordVoiceVelocity = (voiceCount: number): number | undefined =>
    voiceCount > 3 ? 3 / voiceCount : undefined;

/** Synth styles are played here; piano styles are routed by the Scheduler to the PianoSampler. */
export type AccompanimentStyle = 'pad' | 'quarters' | 'offbeats' | 'arpeggio_8' | 'zamba_base' | PianoStyle;

export class PolyphonicSynth {
    private context: AudioContext;
    private output: GainNode;
    // Separate fade stage so silence() never fights with the user's volume setting.
    private fade: GainNode;
    private voices = new VoiceTracker();

    constructor() {
        this.context = AudioContextManager.getInstance().getContext();
        this.output = this.context.createGain();
        this.fade = this.context.createGain();
        this.output.connect(this.fade);
        this.fade.connect(this.context.destination);
        this.output.gain.value = 0.3; // Master volume for harmony
    }

    public connect(node: AudioNode) {
        this.fade.disconnect();
        this.fade.connect(node);
    }

    /** Fades out and stops every sounding or pending chord voice. */
    public silence(fadeSeconds: number = 0.02) {
        const now = this.context.currentTime;
        this.fade.gain.cancelScheduledValues(now);
        this.fade.gain.setValueAtTime(1, now);
        this.fade.gain.linearRampToValueAtTime(0, now + fadeSeconds);
        this.fade.gain.setValueAtTime(1, now + fadeSeconds + 0.005);
        this.voices.stopAll(now + fadeSeconds);
    }

    /** Cancels pending chord voices starting at or after `fromTime` without touching earlier voices. */
    public cancelFrom(fromTime: number) {
        this.voices.cancelFrom(fromTime, this.context.currentTime);
    }

    /** Cuts voices crossing a transport boundary with a short gate fade and cancels later voices. */
    public truncateFrom(fromTime: number, fadeSeconds = 0.02) {
        this.voices.truncateFrom(fromTime, this.context.currentTime, fadeSeconds);
    }

    public dispose() {
        this.voices.stopAll(this.context.currentTime);
        this.output.disconnect();
        this.fade.disconnect();
    }

    /**
     * @param duration original length of the harmonic segment (seconds), used for attack spacing
     * @param beats counted beats inside the segment, so rhythmic styles land on the pulse in any meter
     * @param effectiveDuration optional cut length (seconds) to silence tails and drop later attacks without compressing the rhythm
     * @param voicing optional inversion and voice-leading metadata from `HarmonyStep.voicing`
     */
    public playChord(
        notes: string[],
        duration: number,
        time: number,
        style: AccompanimentStyle = 'pad',
        prevNotes: string[] = [],
        beats: number = 2,
        effectiveDuration?: number,
        voicing?: ChordVoicing,
    ) {
        // 1. VOICE LEADING: Respect exact notes when leading=false, or keep selected bass and lead upper voices when leading=true
        const optimizedNotes = this.applyVoiceLeading(notes, prevNotes, voicing);
        const cutoff = this.resolveCutoff(duration, effectiveDuration);
        if (cutoff <= CUTOFF_EPS || duration <= CUTOFF_EPS) return optimizedNotes;

        const beatCount = Math.max(1, Math.round(beats));
        const beat = duration / beatCount;
        const onBeats = Array.from({ length: beatCount }, (_, i) => i * beat);
        const isClipped = cutoff < duration - CUTOFF_EPS;
        this.scheduleStyle(style, optimizedNotes, { duration, cutoff, time, beatCount, beat, onBeats, isClipped });
        return optimizedNotes; // Return for next cycle state
    }

    private scheduleStyle(
        style: AccompanimentStyle,
        notes: string[],
        timing: { duration: number; cutoff: number; time: number; beatCount: number; beat: number; onBeats: number[]; isClipped: boolean },
    ) {
        const { duration, cutoff, time, beatCount, beat, onBeats, isClipped } = timing;
        switch (style) {
            case 'pad':
                this.playPad(notes, cutoff, time, isClipped);
                break;
            case 'quarters':
                this.playRhythmic(notes, cutoff, time, onBeats, Math.min(0.2, beat * 0.8));
                break;
            case 'offbeats':
                this.playRhythmic(notes, cutoff, time, onBeats.map(t => t + beat / 2), Math.min(0.2, beat * 0.4));
                break;
            case 'arpeggio_8':
                this.playArpeggio(notes, duration, cutoff, time, beatCount * 2);
                break;
            case 'zamba_base':
                this.playZambaBase(notes, time, onBeats, beat, cutoff);
                break;
            default:
                this.playPad(notes, cutoff, time, isClipped);
        }
    }

    private resolveCutoff(duration: number, effectiveDuration?: number): number {
        if (effectiveDuration === undefined || !Number.isFinite(effectiveDuration)) return duration;
        return Math.max(0, Math.min(duration, effectiveDuration));
    }

    private applyVoiceLeading(currentNotes: string[], prevNotes: string[], voicing?: ChordVoicing): string[] {
        return resolveChordNoteStrings(currentNotes, prevNotes, voicing);
    }

    private playPad(notes: string[], duration: number, time: number, isClipped: boolean) {
        const fadeOutSeconds = isClipped ? FALLBACK_NOTE_RELEASE : undefined;
        const velocity = chordVoiceVelocity(notes.length);
        notes.forEach(note => this.playVoice(note, { duration, time, type: 'long', velocity, fadeOutSeconds }));
    }

    private playClippedVoice(
        note: string,
        spec: { startTime: number; offset: number; noteLen: number; cutoff: number; type: 'long' | 'short' | 'pluck'; velocity?: number },
    ) {
        const remaining = spec.cutoff - spec.offset;
        if (remaining <= CUTOFF_EPS) return;
        const isClipped = spec.noteLen > remaining + CUTOFF_EPS;
        this.playVoice(note, {
            duration: isClipped ? remaining : spec.noteLen,
            time: spec.startTime + spec.offset,
            type: spec.type,
            velocity: spec.velocity,
            fadeOutSeconds: isClipped ? FALLBACK_NOTE_RELEASE : undefined,
        });
    }

    private playRhythmic(notes: string[], cutoff: number, startTime: number, offsets: number[], noteLen: number) {
        const velocity = chordVoiceVelocity(notes.length);
        offsets.forEach(offset => {
            if (offset < cutoff - CUTOFF_EPS) {
                notes.forEach(note => this.playClippedVoice(note, { startTime, offset, noteLen, cutoff, type: 'short', velocity }));
            }
        });
    }

    private playArpeggio(notes: string[], originalDuration: number, cutoff: number, time: number, steps: number) {
        const stepTime = originalDuration / steps;
        for (let i = 0; i < steps; i++) {
            const offset = i * stepTime;
            if (offset >= cutoff - CUTOFF_EPS) break;
            const note = notes[i % notes.length];
            this.playClippedVoice(note, { startTime: time, offset, noteLen: stepTime, cutoff, type: 'pluck' });
        }
    }

    /** Bass on the downbeat, chord on every other beat (zamba: bass on 1, chord on 2 and 3). */
    private playZambaBase(notes: string[], time: number, onBeats: number[], beat: number, cutoff: number) {
        const [root, ...upper] = notes;
        const bass = root.replace(/(\d)$/, d => String(Math.max(1, Number(d) - 1)));
        this.playClippedVoice(bass, { startTime: time, offset: 0, noteLen: beat * 0.9, cutoff, type: 'short' });
        const chordTimes = onBeats.length > 1 ? onBeats.slice(1) : [beat / 2];
        const upperVelocity = chordVoiceVelocity(upper.length);
        chordTimes.forEach(offset => {
            if (offset < cutoff - CUTOFF_EPS) {
                upper.forEach(n => this.playClippedVoice(n, { startTime: time, offset, noteLen: beat * 0.8, cutoff, type: 'short', velocity: upperVelocity }));
            }
        });
    }

    /**
     * One plucked note (used as the piano's fallback voice while its samples are missing).
     * Short notes get the pluck envelope, longer ones the sustained one.
     */
    public playNote(note: string, duration: number, time: number, velocity: number = 1.0) {
        const type = duration < 0.35 ? 'pluck' : 'long';
        this.playVoice(note, { duration, time, type, velocity, releaseTail: type === 'pluck' ? FALLBACK_NOTE_RELEASE : undefined });
    }

    private createHarmonicOscillators(freq: number, target: AudioNode): OscillatorNode[] {
        const specs: [number, number][] = [[1.0, 0.65], [2.0, 0.22], [3.0, 0.08]];
        return specs.map(([mult, gainVal]) => {
            const osc = this.context.createOscillator();
            const g = this.context.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq * mult;
            g.gain.value = gainVal;
            osc.connect(g);
            g.connect(target);
            return osc;
        });
    }

    private applyVoiceEnvelope(
        filter: BiquadFilterNode,
        env: GainNode,
        params: { t: number; duration: number; type: 'long' | 'short' | 'pluck'; vel: number }
    ) {
        const { t, duration, type, vel } = params;
        if (type === 'long') {
            const attackEnd = t + Math.min(0.08, duration * 0.3);
            const releaseStart = Math.max(attackEnd, t + duration - 0.2);
            const peak = 0.28 * vel;
            filter.frequency.setValueAtTime(450, t);
            filter.frequency.exponentialRampToValueAtTime(750, t + duration * 0.4);
            env.gain.setValueAtTime(0, t);
            env.gain.linearRampToValueAtTime(peak, attackEnd);
            env.gain.setValueAtTime(peak, releaseStart);
            env.gain.linearRampToValueAtTime(0, t + duration);
        } else if (type === 'short') {
            filter.frequency.value = 950;
            env.gain.setValueAtTime(0, t);
            env.gain.linearRampToValueAtTime(0.35 * vel, t + 0.01);
            env.gain.exponentialRampToValueAtTime(0.01, t + 0.15);
        } else {
            filter.frequency.setValueAtTime(2500, t);
            filter.frequency.exponentialRampToValueAtTime(150, t + 0.18);
            env.gain.setValueAtTime(0.35 * vel, t);
            env.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        }
    }

    private connectOutputGate(
        env: GainNode,
        t: number,
        safeDuration: number,
        opts: { releaseTail?: number; fadeOutSeconds?: number },
    ): { gate: GainNode; stopAt: number } {
        const end = t + safeDuration;
        const gate = this.context.createGain();
        gate.gain.setValueAtTime(1, t);
        if (opts.releaseTail !== undefined) {
            gate.gain.setValueAtTime(1, end);
            gate.gain.linearRampToValueAtTime(0, end + opts.releaseTail);
            env.connect(gate);
            gate.connect(this.output);
            return { gate, stopAt: end + opts.releaseTail + 0.005 };
        }
        if (opts.fadeOutSeconds !== undefined) {
            const fadeLen = Math.min(opts.fadeOutSeconds, safeDuration);
            const fadeStart = end - fadeLen;
            if (fadeStart > t) gate.gain.setValueAtTime(1, fadeStart);
            gate.gain.linearRampToValueAtTime(0, end);
            env.connect(gate);
            gate.connect(this.output);
            return { gate, stopAt: end + 0.005 };
        }
        env.connect(gate);
        gate.connect(this.output);
        return { gate, stopAt: end + 0.1 };
    }

    private playVoice(
        note: string,
        opts: { duration: number; time: number; type?: 'long' | 'short' | 'pluck'; velocity?: number; releaseTail?: number; fadeOutSeconds?: number },
    ) {
        const t = Math.max(opts.time, this.context.currentTime);
        const minDuration = opts.fadeOutSeconds !== undefined ? 0.005 : opts.releaseTail !== undefined ? 0.01 : 0.05;
        const safeDuration = Math.max(minDuration, opts.duration);
        const type = opts.type ?? 'long';
        const vel = Math.max(0.05, Math.min(1, opts.velocity ?? 1.0));
        const freq = getFrequency(note);

        const filter = this.context.createBiquadFilter();
        filter.type = 'lowpass';
        const tremoloGain = this.context.createGain();
        tremoloGain.gain.value = 1.0;
        const env = this.context.createGain();
        filter.connect(tremoloGain);
        tremoloGain.connect(env);

        const { gate, stopAt } = this.connectOutputGate(env, t, safeDuration, opts);
        const truncateGate = (when: number, fadeSeconds: number) => {
            const cutAt = Math.max(when, this.context.currentTime);
            gate.gain.cancelAndHoldAtTime(cutAt);
            gate.gain.linearRampToValueAtTime(0, cutAt + fadeSeconds);
        };

        const harmonics = this.createHarmonicOscillators(freq, filter);
        const tine = this.context.createOscillator();
        const tineGain = this.context.createGain();
        tine.type = 'triangle';
        tine.frequency.value = Math.max(3000, freq * 8);
        tineGain.gain.setValueAtTime(0.18 * vel, t);
        tineGain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
        tine.connect(tineGain);
        tineGain.connect(env);

        const lfo = this.context.createOscillator();
        const lfoGain = this.context.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = 5.0;
        lfoGain.gain.value = 0.15;
        lfo.connect(lfoGain);
        lfoGain.connect(tremoloGain.gain);

        this.applyVoiceEnvelope(filter, env, { t, duration: safeDuration, type, vel });

        for (const osc of [...harmonics, lfo]) {
            osc.start(t);
            this.voices.add(osc, t, stopAt, truncateGate);
            osc.stop(stopAt);
        }
        tine.start(t);
        const tineStopAt = Math.min(t + 0.05, stopAt);
        this.voices.add(tine, t, tineStopAt, truncateGate);
        tine.stop(tineStopAt);
    }

    public setVolume(vol: number) {
        this.output.gain.value = vol;
    }
}
