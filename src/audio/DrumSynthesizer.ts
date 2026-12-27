import AudioContextManager from './AudioContextManager';
import { CHANNEL_IDS, INSTRUMENT_CHANNEL } from './instrumentChannels';
import type { ChannelId } from './instrumentChannels';
import { meterFromPeak, peakLevel } from './channelLevel';
import { VoiceTracker } from './VoiceTracker';
import { loadSamples } from './sampleLibrary';
import { createOutputProtection, createSaturatorCurve } from './outputProtection';
import type { OutputProtection } from './outputProtection';
import {
    createSeededRandom, nextSeededValue, normalizeSeed, SHARED_NOISE_SEED,
    renderBomboAro, renderBomboParche,
    synthBomboAro, synthBomboParche, synthClave, synthClick, synthCrash, synthHiHat,
    synthHiHatFoot, synthKick, synthRide, synthShaker, synthSnare, synthSurdo, synthTom,
} from './voices';
import type { VoiceHost } from './voices';

const PERCUSSION_CUT_FADE_SECONDS = 0.012;
// Absorbs float64 rounding between bar-end and step-accumulated attack times (e.g. 7.1e-15s at
// 130 BPM) while staying ~20x smaller than a single 48 kHz sample so in-cut tails never reopen.
const CUT_END_EPSILON_SECONDS = 1e-6;
const PERCUSSION_CHANNELS: ReadonlySet<ChannelId> = new Set([
    'bombo', 'clave', 'shaker', 'kick', 'snare', 'hihat',
]);

function isBeforeCutEnd(time: number, endTime: number): boolean {
    return time < endTime - CUT_END_EPSILON_SECONDS;
}

interface VoiceRandomState {
    variationState: number;
    shakerState: boolean;
}

/**
 * Synthesizes drum sounds using oscillators and noise buffers.
 * Contains logic for Rock drums and Argentine Folklore "Bombo Legüero".
 *
 * (ES) Sintetiza sonidos de batería usando osciladores y buffers de ruido.
 * Contiene lógica para batería de Rock y Bombo Legüero.
 */
class DrumSynthesizer {
    private context: AudioContext;
    private noiseBuffer: AudioBuffer | null = null;
    private masterGain: GainNode;
    private ambienceFilter: BiquadFilterNode;
    private saturator: WaveShaperNode;
    private outputProtection: OutputProtection;
    // Transport gains sit between the mixer strips and the outputs so stop() can fade everything at once.
    private drumTransport: GainNode;
    // Dedicated cut bus for percussion channels only (leaves click, bass, synth and piano untouched).
    private percussionCutBus: GainNode;
    private clickTransport: GainNode;
    private voices = new VoiceTracker();
    private percussionVoices = new Set<{ node: AudioScheduledSourceNode; startTime: number; gates: GainNode[]; beforeState?: VoiceRandomState }>();
    private pendingGateGains: GainNode[] = [];
    private pendingBeforeState: VoiceRandomState | null = null;
    private scheduledCuts: Array<{ startTime: number; endTime: number; fadeEnd: number }> = [];
    private audioBuffers: Map<string, AudioBuffer> = new Map();
    public loadPromise: Promise<void> | null = null;

    // Multi-channel mixer strips
    private channels = {} as Record<ChannelId, { gain: GainNode; panner: StereoPannerNode; analyser: AnalyserNode; originalVolume: number; isMuted: boolean }>;

    private levelBuffer = new Float32Array(0);

    // Node Pools
    private gainPool: GainNode[] = [];
    private filterPool: BiquadFilterNode[] = [];

    // Pre-rendered buffers
    private bomboBuffer: AudioBuffer | null = null;
    private aroBuffer: AudioBuffer | null = null;

    // Shaker push/pull alternating state (scheduled vs. manual preview)
    private shakerState: boolean = false;
    private previewShakerState: boolean = false;

    // Deterministic per-hit variation state (isolated from Math.random / silent mode and rewindable via cancelFrom)
    private performanceSeed: number = 0;
    private variationState: number = normalizeSeed(0) | 0;
    // Separate stream for manual previews so auditioning never perturbs scheduled hits.
    private previewRandom: () => number = createSeededRandom(SHARED_NOISE_SEED);

    // Contexts handed to the synthesized voices in ./voices
    private readonly host: VoiceHost = this.createVoiceHost(false);
    private readonly previewHost: VoiceHost = this.createVoiceHost(true);

    constructor() {
        this.context = AudioContextManager.getInstance().getContext();
        this.createNoiseBuffer();
        // Rendering failures leave the buffers unset and the voices fall back to live synthesis.
        void this.initPreRenderedSounds().catch(() => {});
        this.loadPromise = this.loadAssets();

        // Initialize Master Bus
        this.masterGain = this.context.createGain();
        this.masterGain.gain.value = 0.85; // Headroom

        // Setup saturator (soft clipping warm analog emulation).
        // `oversample = 'none'` avoids the ~4 ms FIR delay that would misalign the band against the click.
        this.saturator = this.context.createWaveShaper();
        this.saturator.curve = createSaturatorCurve(1.2);
        this.saturator.oversample = 'none';

        // Ambience / Room Simulation (Warmth + High air dampening)
        this.ambienceFilter = this.context.createBiquadFilter();
        this.ambienceFilter.type = 'lowshelf';
        this.ambienceFilter.frequency.value = 150;
        this.ambienceFilter.gain.value = 3.0; // Boost bass/warmth

        // Final stereo output protection (zero-latency per-channel soft limiter, ceiling <= 0.98).
        // Both the band (post-saturator/EQ) and the clean click sum here so attacks stay aligned.
        this.outputProtection = createOutputProtection(this.context, this.context.destination);

        // Chain: Master -> Saturator -> Ambience -> Output Protection -> Destination
        this.masterGain.connect(this.saturator);
        this.saturator.connect(this.ambienceFilter);
        this.ambienceFilter.connect(this.outputProtection.input);

        this.drumTransport = this.context.createGain();
        this.drumTransport.connect(this.masterGain);

        this.percussionCutBus = this.context.createGain();
        this.percussionCutBus.gain.value = 1.0;
        this.percussionCutBus.connect(this.drumTransport);

        // The guide click bypasses saturation/EQ: it must stay a clean, precise transient.
        this.clickTransport = this.context.createGain();
        this.clickTransport.gain.value = 0.85;
        this.clickTransport.connect(this.outputProtection.input);

        // Initialize Mixer Channels
        CHANNEL_IDS.forEach(name => {
            const gainNode = this.context.createGain();
            gainNode.gain.value = 1.0;

            const pannerNode = this.context.createStereoPanner();
            pannerNode.pan.value = 0.0;

            // Route: gainNode -> pannerNode -> transport (percussion goes through percussionCutBus)
            gainNode.connect(pannerNode);
            if (name === 'click') {
                pannerNode.connect(this.clickTransport);
            } else if (PERCUSSION_CHANNELS.has(name)) {
                pannerNode.connect(this.percussionCutBus);
            } else {
                pannerNode.connect(this.drumTransport);
            }

            // Level tap (post gain/pan, no output): the mixer meters read it.
            const analyser = this.context.createAnalyser();
            analyser.fftSize = 256;
            pannerNode.connect(analyser);

            this.channels[name] = {
                gain: gainNode,
                panner: pannerNode,
                analyser,
                originalVolume: 1.0,
                isMuted: false
            };
        });

        // Pre-fill pools (optional but good for warmup)
        for (let i = 0; i < 20; i++) {
            this.gainPool.push(this.context.createGain());
            this.filterPool.push(this.context.createBiquadFilter());
        }
    }

    public getChannelNode(name: string): AudioNode {
        const chan = this.channels[name as ChannelId];
        if (chan) {
            return chan.gain;
        }
        return this.masterGain;
    }

    /** Current peak level (0..1) of a mixer strip's actual output; 0 for unknown channels. */
    public getChannelLevel(name: string): number {
        const chan = this.channels[name as ChannelId];
        if (!chan) return 0;
        if (this.levelBuffer.length !== chan.analyser.fftSize) this.levelBuffer = new Float32Array(chan.analyser.fftSize);
        chan.analyser.getFloatTimeDomainData(this.levelBuffer);
        return meterFromPeak(peakLevel(this.levelBuffer));
    }

    public setChannelVolume(name: string, volume: number) {
        const chan = this.channels[name as ChannelId];
        if (chan) {
            chan.originalVolume = volume;
            if (!chan.isMuted) {
                chan.gain.gain.setValueAtTime(volume, this.context.currentTime);
            }
        }
    }

    public setChannelPan(name: string, pan: number) {
        const chan = this.channels[name as ChannelId];
        if (chan) {
            chan.panner.pan.setValueAtTime(pan, this.context.currentTime);
        }
    }

    public setChannelMute(name: string, isMuted: boolean) {
        const chan = this.channels[name as ChannelId];
        if (chan) {
            chan.isMuted = isMuted;
            chan.gain.gain.setValueAtTime(isMuted ? 0 : chan.originalVolume, this.context.currentTime);
        }
    }

    /**
     * Fades percussion tails to silence over [startTime, endTime) (absolute AudioContext seconds),
     * gates overlapping scheduled percussion voices (including voices scheduled after this call)
     * so they do not reopen on the next bar, and restores the cut bus cleanly at endTime.
     * When lookahead allows, the short fade completes right at startTime. Leaves click, melodic
     * channels, mutes, mixer volumes and natural source stop times untouched.
     *
     * (ES) Silencia colas de percusión durante un corte (terminando la rampa en startTime si hay
     * anticipación) y bloquea cada voz afectada para que no reabra en el siguiente compás.
     */
    public schedulePercussionCut(startTime: number, endTime: number): void {
        if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
            return;
        }
        const now = this.context.currentTime;
        this.scheduledCuts = this.scheduledCuts.filter(cut => cut.endTime > now);

        const duration = endTime - startTime;
        const fade = Math.min(PERCUSSION_CUT_FADE_SECONDS, duration * 0.25);
        const fadeStart = Math.max(now, startTime - fade);
        const fadeEnd = fadeStart < startTime ? startTime : Math.min(endTime, fadeStart + fade);

        const cut = { startTime, endTime, fadeEnd };
        this.scheduledCuts.push(cut);

        const gain = this.percussionCutBus.gain;
        gain.setValueAtTime(1.0, fadeStart);
        gain.linearRampToValueAtTime(0, fadeEnd);
        gain.setValueAtTime(1.0, endTime);

        this.percussionVoices.forEach(entry => {
            if (!isBeforeCutEnd(entry.startTime, endTime)) return;
            this.gateVoiceAt(entry.gates, Math.max(fadeEnd, entry.startTime));
        });
    }

    private gateVoiceAt(gates: GainNode[], stopAt: number): void {
        gates.forEach(gate => {
            gate.gain.setValueAtTime(0, stopAt);
        });
    }

    /**
     * Cancels scheduled drum/click voices starting at or after `fromTime` and rewinds
     * the scheduled variation/shaker state to the earliest discarded scheduled voice.
     * Earlier sounding voices and preview voices are untouched.
     */
    public cancelFrom(fromTime: number): void {
        if (!Number.isFinite(fromTime)) return;
        const now = this.context.currentTime;
        this.voices.cancelFrom(fromTime, now);
        let firstCancelledBeforeState: VoiceRandomState | null = null;
        for (const entry of Array.from(this.percussionVoices)) {
            if (entry.startTime < fromTime - 1e-6) continue;
            // Set iteration follows voice insertion/programming order, which is also
            // the order in which the scheduled random state was consumed.
            if (!firstCancelledBeforeState && entry.beforeState) firstCancelledBeforeState = entry.beforeState;
            this.percussionVoices.delete(entry);
            entry.gates.forEach(gate => this.releaseGain(gate));
        }
        if (firstCancelledBeforeState) {
            this.variationState = firstCancelledBeforeState.variationState;
            this.shakerState = firstCancelledBeforeState.shakerState;
        }
    }

    /**
     * Cuts every scheduled or ringing voice with a short fade (no clicks), then restores the transport.
     * (ES) Corta todas las voces agendadas o sonando con un fade corto.
     */
    public silence(fadeSeconds: number = 0.012) {
        const now = this.context.currentTime;
        [this.drumTransport, this.clickTransport].forEach(t => {
            const level = t === this.clickTransport ? 0.85 : 1.0;
            t.gain.cancelScheduledValues(now);
            t.gain.setValueAtTime(level, now);
            t.gain.linearRampToValueAtTime(0, now + fadeSeconds);
            t.gain.setValueAtTime(level, now + fadeSeconds + 0.005);
        });
        this.percussionCutBus.gain.cancelScheduledValues(now);
        this.percussionCutBus.gain.setValueAtTime(1.0, now);
        this.scheduledCuts = [];
        this.percussionVoices.clear();
        this.pendingGateGains = [];
        this.pendingBeforeState = null;
        this.voices.stopAll(now + fadeSeconds);
    }

    public get activeVoiceCount(): number {
        return this.voices.size;
    }

    public dispose() {
        this.voices.stopAll(this.context.currentTime);
        this.scheduledCuts = [];
        this.percussionVoices.clear();
        this.pendingGateGains.forEach(gate => this.releaseGain(gate));
        this.pendingGateGains = [];
        Object.values(this.channels).forEach(ch => {
            ch.gain.disconnect();
            ch.panner.disconnect();
            ch.analyser.disconnect();
        });
        this.percussionCutBus.disconnect();
        this.drumTransport.disconnect();
        this.clickTransport.disconnect();
        this.masterGain.disconnect();
        this.saturator.disconnect();
        this.ambienceFilter.disconnect();
        this.outputProtection.dispose();
    }

    private startVoice(node: AudioScheduledSourceNode, time: number, isPercussion: boolean = true) {
        node.start(time);
        this.voices.add(node, time);
        if (!isPercussion) return;

        const gates = this.pendingGateGains;
        this.pendingGateGains = [];
        const beforeState = this.pendingBeforeState ?? undefined;
        const entry = { node, startTime: time, gates, beforeState };
        this.percussionVoices.add(entry);

        const now = this.context.currentTime;
        this.scheduledCuts = this.scheduledCuts.filter(cut => cut.endTime > now);
        this.scheduledCuts.forEach(cut => {
            if (isBeforeCutEnd(time, cut.endTime)) {
                this.gateVoiceAt(gates, Math.max(cut.fadeEnd, time));
            }
        });

        node.addEventListener('ended', () => {
            if (!this.percussionVoices.delete(entry)) return;
            gates.forEach(gate => this.releaseGain(gate));
        }, { once: true });
    }

    private connectVoiceToChannel(voiceNode: AudioNode, channelName: ChannelId) {
        const chanNode = this.getChannelNode(channelName);
        if (PERCUSSION_CHANNELS.has(channelName)) {
            const gate = this.getGain();
            voiceNode.connect(gate);
            gate.connect(chanNode);
            this.pendingGateGains.push(gate);
            return;
        }
        voiceNode.connect(chanNode);
    }

    // --- POOLING SYSTEM ---
    private getGain(): GainNode {
        const node = this.gainPool.pop() || this.context.createGain();
        node.gain.cancelScheduledValues(this.context.currentTime);
        node.gain.value = 1.0;
        return node;
    }

    private getFilter(): BiquadFilterNode {
        const node = this.filterPool.pop() || this.context.createBiquadFilter();
        node.frequency.cancelScheduledValues(this.context.currentTime);
        node.gain.cancelScheduledValues(this.context.currentTime);
        node.Q.cancelScheduledValues(this.context.currentTime);
        node.detune.cancelScheduledValues(this.context.currentTime);
        return node;
    }

    private releaseGain(node: GainNode) {
        node.disconnect();
        if (this.gainPool.length < 64) this.gainPool.push(node);
    }

    private releaseFilter(node: BiquadFilterNode) {
        node.disconnect();
        if (this.filterPool.length < 64) this.filterPool.push(node);
    }

    private async loadAssets() {
        const shared = await loadSamples(this.context);
        shared.forEach((buffer, name) => this.audioBuffers.set(name, buffer));
    }

    private playBuffer(bufferName: string, channelName: ChannelId, time: number, velocity: number, pitchRate: number = 1.0): boolean {
        const buffer = this.audioBuffers.get(bufferName);
        if (!buffer) {
            return false;
        }

        const channel = this.channels[channelName];
        if (channel.isMuted) return true;

        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.setValueAtTime(pitchRate, time);

        const gainNode = this.getGain();
        const gainVal = Math.pow(velocity, 1.5); // Fixed: do not scale by channel.originalVolume twice!
        gainNode.gain.setValueAtTime(gainVal, time);

        source.connect(gainNode);
        this.connectVoiceToChannel(gainNode, channelName);
        source.onended = () => {
            this.releaseGain(gainNode);
        };

        this.startVoice(source, time, channelName !== 'click');
        return true;
    }

    /**
     * Resets the performance PRNG and alternating shaker state so the same seed
     * reproduces the exact sequence of percussion nuances without regenerating
     * shared buffers or affecting the metronome click.
     *
     * (ES) Reinicia la semilla de interpretación para repetir matices de percusión
     * y el estado del shaker sin regenerar buffers ni alterar el clic.
     */
    public setPerformanceSeed(seed: number): void {
        this.performanceSeed = normalizeSeed(seed);
        this.variationState = this.performanceSeed | 0;
        this.shakerState = false;
    }

    /**
     * Creates a shared deterministic white noise buffer for Snare and texture.
     * Uses a fixed internal seed so synthesis noise is reproducible regardless of load order.
     * (ES) Crea un buffer de ruido blanco determinista para el Redoblante y texturas.
     */
    private createNoiseBuffer() {
        const bufferSize = this.context.sampleRate * 2; // 2 seconds
        const buffer = this.context.createBuffer(1, bufferSize, this.context.sampleRate);
        const data = buffer.getChannelData(0);
        const nextRandom = createSeededRandom(SHARED_NOISE_SEED);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = nextRandom() * 2 - 1;
        }
        this.noiseBuffer = buffer;
    }

    /**
     * Pre-renders complex sounds using OfflineAudioContext to save CPU.
     */
    private async initPreRenderedSounds() {
        const sr = this.context.sampleRate || 44100;
        [this.bomboBuffer, this.aroBuffer] = await Promise.all([renderBomboParche(sr), renderBomboAro(sr)]);
    }

    /** Adapter handed to the synthesized voices (see ./voices). */
    private createVoiceHost(isPreview: boolean): VoiceHost {
        // oxlint-disable-next-line typescript/no-this-alias -- the getters below need the engine instance
        const self = this;
        return {
            get context() { return self.context; },
            get noiseBuffer() { return self.noiseBuffer; },
            get bomboBuffer() { return self.bomboBuffer; },
            get aroBuffer() { return self.aroBuffer; },
            getGain: () => self.getGain(),
            getFilter: () => self.getFilter(),
            releaseGain: (node) => self.releaseGain(node),
            releaseFilter: (node) => self.releaseFilter(node),
            startVoice: (node, time) => self.startVoice(node, time),
            connectVoiceToChannel: (node, channel) => self.connectVoiceToChannel(node, channel),
            nextShakerPush: () => {
                if (isPreview) {
                    const isPush = self.previewShakerState;
                    self.previewShakerState = !self.previewShakerState;
                    return isPush;
                }
                const isPush = self.shakerState;
                self.shakerState = !self.shakerState;
                return isPush;
            },
            nextVariationRandom: () => {
                if (isPreview) return self.previewRandom();
                const next = nextSeededValue(self.variationState);
                self.variationState = next.state;
                return next.value;
            },
        };
    }

    public play(instrument: string, time: number, velocity: number, modifier?: string) {
        this.playWithHost(instrument, time, velocity, modifier, this.host);
    }

    /**
     * Plays an instrument for manual preview without consuming the scheduled
     * performance PRNG or alternating shaker state. Preserves mixer routing,
     * channel mutes, voice tracking, and silence().
     *
     * (ES) Dispara una vista previa manual sin consumir el azar ni el estado
     * del shaker de la secuencia programada.
     */
    public playPreview(instrument: string, time: number, velocity: number, modifier?: string) {
        this.playWithHost(instrument, time, velocity, modifier, this.previewHost);
    }

    private readonly instrumentPlayers = new Map<string, (time: number, velocity: number, modifier: string | undefined, host: VoiceHost) => void>([
        ['bombo_leguero', (time, velocity, modifier, host) => {
            if (modifier === 'aro') this.playBomboAroWithHost(time, velocity, host);
            else this.playBomboParcheWithHost(time, velocity, host);
        }],
        ['kick', (time, velocity) => this.playRockKick(time, velocity)],
        ['snare', (time, velocity, modifier) => this.playRockSnare(time, velocity, modifier !== 'snares_off')],
        ['hihat', (time, velocity, modifier) => this.playHiHat(time, velocity, modifier === 'open')],
        ['tom_high', (time, velocity) => this.playTom(time, velocity, 200)],
        ['tom_low', (time, velocity) => this.playTom(time, velocity, 150)],
        ['tom_floor', (time, velocity) => this.playTom(time, velocity, 100)],
        ['crash', (time, velocity) => this.playCrash(time, velocity)],
        ['ride', (time, velocity) => this.playRide(time, velocity)],
        ['click', (time, velocity) => this.playClick(time, velocity)],
        ['shaker', (time, velocity, _modifier, host) => this.playShakerWithHost(time, velocity, host)],
        ['clave', (time, velocity) => this.playClave(time, velocity)],
        ['surdo', (time, velocity) => this.playSurdo(time, velocity)],
        ['hihat_foot', (time, velocity) => this.playHiHatFoot(time, velocity)],
        ['rim', (time, velocity, _modifier, host) => this.playBomboAroWithHost(time, velocity, host)],
        ['caja', (time, velocity, modifier) => this.playCaja(time, velocity, modifier)],
        ['cajon', (time, velocity, modifier) => this.playCajon(time, velocity, modifier)],
        ['palmas', (time, velocity) => this.playPalmas(time, velocity)],
        ['candombe_chico', (time, velocity) => this.playCandombeChico(time, velocity)],
        ['candombe_repique', (time, velocity) => this.playCandombeRepique(time, velocity)],
        ['candombe_piano', (time, velocity) => this.playCandombePiano(time, velocity)],
    ]);

    private runWithScheduledSnapshot(host: VoiceHost, fn: () => void): void {
        if (host !== this.host || this.pendingBeforeState !== null) {
            fn();
            return;
        }
        this.pendingBeforeState = { variationState: this.variationState, shakerState: this.shakerState };
        try {
            fn();
        } finally {
            this.pendingBeforeState = null;
        }
    }

    private playWithHost(instrument: string, time: number, velocity: number, modifier: string | undefined, host: VoiceHost) {
        const handler = this.instrumentPlayers.get(instrument);
        if (!handler) return;
        this.runWithScheduledSnapshot(host, () => handler(time, velocity, modifier, host));
    }

    // Each public play* method tries the recorded sample first and falls back to the synthesized voice.

    /** Plays a Rock Kick Drum (Tight, punchy). */
    public playRockKick(time: number, velocity: number = 1.0, channel: ChannelId = INSTRUMENT_CHANNEL.kick) {
        if (this.playBuffer('kick', channel, time, velocity)) return;
        synthKick(this.host, time, velocity, channel);
    }

    /** Plays a Tom (High, Low, Floor). */
    public playTom(time: number, velocity: number, pitch: number, channel?: ChannelId) {
        let bufName = 'tom_low';
        if (pitch > 180) bufName = 'tom_high';
        else if (pitch < 120) bufName = 'tom_floor';
        const channelName = channel ?? (pitch > 180 ? INSTRUMENT_CHANNEL.tom_high : (pitch < 120 ? INSTRUMENT_CHANNEL.tom_floor : INSTRUMENT_CHANNEL.tom_low));
        if (this.playBuffer(bufName, channelName, time, velocity)) return;
        synthTom(this.host, time, velocity, pitch, channelName);
    }

    /** Plays a Surdo (Deep samba drum). */
    public playSurdo(time: number, velocity: number) {
        if (this.playBuffer('surdo', INSTRUMENT_CHANNEL.surdo, time, velocity)) return;
        synthSurdo(this.host, time, velocity);
    }

    /** Plays a Shaker & Guache. */
    public playShaker(time: number, velocity: number) {
        this.playShakerWithHost(time, velocity, this.host);
    }

    private playShakerWithHost(time: number, velocity: number, host: VoiceHost) {
        if (this.playBuffer('shaker_real', INSTRUMENT_CHANNEL.shaker, time, velocity)) return;
        this.runWithScheduledSnapshot(host, () => synthShaker(host, time, velocity));
    }

    public playCrash(time: number, velocity: number) {
        if (this.playBuffer('ride', INSTRUMENT_CHANNEL.ride, time, velocity, 1.35)) return;
        synthCrash(this.host, time, velocity);
    }

    /** Plays a Ride Cymbal. */
    public playRide(time: number, velocity: number) {
        if (this.playBuffer('ride', INSTRUMENT_CHANNEL.ride, time, velocity, 1.0)) return;
        synthRide(this.host, time, velocity);
    }

    /**
     * Plays a Rock Snare Drum.
     * @param snaresOn If true (default), plays noise. If false, timbal-like tone.
     */
    public playRockSnare(time: number, velocity: number = 1.0, snaresOn: boolean = true) {
        if (snaresOn && this.playBuffer('snare', INSTRUMENT_CHANNEL.snare, time, velocity)) return;
        synthSnare(this.host, time, velocity, snaresOn);
    }

    /** Plays a Hi-Hat (open or closed). */
    public playHiHat(time: number, velocity: number = 1.0, open: boolean = false) {
        const bufName = open ? 'hihat-open' : 'hihat';
        if (this.playBuffer(bufName, 'hihat', time, velocity)) return;
        synthHiHat(this.host, time, velocity, open);
    }

    /** Plays a Hi-Hat Foot (Pedal "Chick"). */
    public playHiHatFoot(time: number, velocity: number = 1.0) {
        if (this.playBuffer('hihat', INSTRUMENT_CHANNEL.hihat_foot, time, velocity * 0.7)) return;
        synthHiHatFoot(this.host, time, velocity);
    }

    /** Plays the "Parche" (Head) sound of a Bombo Legüero. */
    public playBomboLegueroParche(time: number, velocity: number = 1.0) {
        this.playBomboParcheWithHost(time, velocity, this.host);
    }

    private playBomboParcheWithHost(time: number, velocity: number, host: VoiceHost) {
        if (this.playBuffer('bombo_parche', INSTRUMENT_CHANNEL.bombo_leguero, time, velocity)) return;
        this.runWithScheduledSnapshot(host, () => synthBomboParche(host, time, velocity));
    }

    public playBomboLegueroAro(time: number, velocity: number = 1.0) {
        this.playBomboAroWithHost(time, velocity, this.host);
    }

    private playBomboAroWithHost(time: number, velocity: number, host: VoiceHost) {
        if (this.playBuffer('bombo_aro', INSTRUMENT_CHANNEL.rim, time, velocity)) return;
        this.runWithScheduledSnapshot(host, () => synthBomboAro(host, time, velocity));
    }

    /** Plays a Clave sound. */
    public playClave(time: number, velocity: number = 1.0) {
        if (this.playBuffer('clave', INSTRUMENT_CHANNEL.clave, time, velocity)) return;
        synthClave(this.host, time, velocity);
    }

    /** Plays a standard Metronome Click. */
    public playClick(time: number, velocity: number = 1.0) {
        synthClick({
            context: this.context,
            noiseBuffer: this.noiseBuffer,
            bomboBuffer: this.bomboBuffer,
            aroBuffer: this.aroBuffer,
            getGain: () => this.getGain(),
            getFilter: () => this.getFilter(),
            releaseGain: (node) => this.releaseGain(node),
            releaseFilter: (node) => this.releaseFilter(node),
            startVoice: (node, t) => this.startVoice(node, t, false),
            connectVoiceToChannel: (node, channel) => this.connectVoiceToChannel(node, channel),
            nextShakerPush: () => this.shakerState,
        }, time, velocity);
    }

    public playCaja(time: number, velocity: number = 1.0, modifier?: string) {
        const isAro = modifier === 'aro' || modifier === 'open';
        const pitch = isAro ? 1.45 : 1.0;
        if (this.playBuffer('caja', INSTRUMENT_CHANNEL.caja, time, velocity, pitch)) return;
        this.playRockSnare(time, velocity * (isAro ? 0.75 : 1.0), false);
    }

    public playCajon(time: number, velocity: number = 1.0, modifier?: string) {
        const isAro = modifier === 'aro' || modifier === 'open';
        const pitch = isAro ? 1.55 : 1.0;
        if (this.playBuffer('cajon', INSTRUMENT_CHANNEL.cajon, time, velocity, pitch)) return;
        this.playRockKick(time, velocity * (isAro ? 0.65 : 1.0), INSTRUMENT_CHANNEL.cajon);
    }

    public playPalmas(time: number, velocity: number = 1.0) {
        if (this.playBuffer('palmas', INSTRUMENT_CHANNEL.palmas, time, velocity)) return;
        this.playRockSnare(time, velocity * 0.5, false);
    }

    public playCandombeChico(time: number, velocity: number = 1.0) {
        if (this.playBuffer('candombe_chico', INSTRUMENT_CHANNEL.candombe_chico, time, velocity)) return;
        this.playTom(time, velocity, 200, INSTRUMENT_CHANNEL.candombe_chico);
    }

    public playCandombeRepique(time: number, velocity: number = 1.0) {
        if (this.playBuffer('candombe_repique', INSTRUMENT_CHANNEL.candombe_repique, time, velocity)) return;
        this.playTom(time, velocity, 150, INSTRUMENT_CHANNEL.candombe_repique);
    }

    public playCandombePiano(time: number, velocity: number = 1.0) {
        if (this.playBuffer('candombe_piano', INSTRUMENT_CHANNEL.candombe_piano, time, velocity)) return;
        this.playTom(time, velocity, 100, INSTRUMENT_CHANNEL.candombe_piano);
    }
}

export default DrumSynthesizer;
