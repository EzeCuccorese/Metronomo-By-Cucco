/**
 * Keeps track of every scheduled source node so playback can be cut instantly.
 * Web Audio has no "cancel everything" call: notes scheduled ahead of time keep
 * playing after the transport stops unless each source is stopped explicitly.
 *
 * (ES) Lleva registro de cada fuente agendada para poder cortar la reproducción al instante.
 */
function stopNodeSafely(node: AudioScheduledSourceNode, when: number) {
    try {
        node.stop(when);
    } catch (error) {
        if (!(error instanceof Error && error.name === 'InvalidStateError')) throw error;
    }
}

type VoiceTruncator = (when: number, fadeSeconds: number) => void;

interface TrackedVoice {
    startTime?: number;
    stopTime?: number;
    truncate?: VoiceTruncator;
}

export class VoiceTracker {
    private voices = new Map<AudioScheduledSourceNode, TrackedVoice>();

    public add(node: AudioScheduledSourceNode, startTime?: number, stopTime?: number, truncate?: VoiceTruncator) {
        this.voices.set(node, { startTime, stopTime, truncate });
        node.addEventListener('ended', () => this.voices.delete(node), { once: true });
    }

    /** Stops every tracked voice at `when` (pending ones never sound). */
    public stopAll(when: number) {
        this.voices.forEach((_, node) => {
            try {
                node.stop(when);
            } catch {
                // Already stopped: nothing to do.
            }
        });
        this.voices.clear();
    }

    /**
     * Cancels tracked voices whose scheduled start is at or after `fromTime`.
     * Earlier voices are left untouched so their original stop times are never extended.
     */
    public cancelFrom(fromTime: number, now: number) {
        if (!Number.isFinite(fromTime)) return;
        for (const [node, voice] of Array.from(this.voices.entries())) {
            const { startTime } = voice;
            if (startTime === undefined || startTime < fromTime - 1e-6) continue;
            stopNodeSafely(node, startTime > now ? startTime : now);
            if (startTime > now) {
                node.disconnect();
            }
            this.voices.delete(node);
        }
    }

    private cancelScheduledVoice(node: AudioScheduledSourceNode, startTime: number, now: number) {
        stopNodeSafely(node, startTime > now ? startTime : now);
        if (startTime > now) node.disconnect();
        this.voices.delete(node);
    }

    private truncateStartedVoice(node: AudioScheduledSourceNode, voice: TrackedVoice, boundary: number, fade: number) {
        const { stopTime } = voice;
        if (stopTime !== undefined && stopTime <= boundary + 1e-6) return;
        const effectiveFade = stopTime === undefined ? fade : Math.min(fade, Math.max(0, stopTime - boundary));
        voice.truncate?.(boundary, effectiveFade);
        const stopAt = stopTime === undefined ? boundary + effectiveFade : Math.min(stopTime, boundary + effectiveFade);
        stopNodeSafely(node, stopAt);
        voice.stopTime = stopAt;
    }

    /** Stops voices crossing a boundary and cancels voices scheduled at or after it. */
    public truncateFrom(fromTime: number, now: number, fadeSeconds = 0.02) {
        if (!Number.isFinite(fromTime) || !Number.isFinite(now)) return;
        const boundary = Math.max(fromTime, now);
        const fade = Math.max(0, fadeSeconds);
        for (const [node, voice] of Array.from(this.voices.entries())) {
            const { startTime } = voice;
            if (startTime === undefined) continue;
            if (startTime >= fromTime - 1e-6) {
                this.cancelScheduledVoice(node, startTime, now);
                continue;
            }
            this.truncateStartedVoice(node, voice, boundary, fade);
        }
    }

    public get size(): number {
        return this.voices.size;
    }
}
