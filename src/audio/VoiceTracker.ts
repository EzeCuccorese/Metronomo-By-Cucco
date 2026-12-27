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

export class VoiceTracker {
    private voices = new Map<AudioScheduledSourceNode, number | undefined>();

    public add(node: AudioScheduledSourceNode, startTime?: number) {
        this.voices.set(node, startTime);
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
        for (const [node, startTime] of Array.from(this.voices.entries())) {
            if (startTime === undefined || startTime < fromTime - 1e-6) continue;
            stopNodeSafely(node, startTime > now ? startTime : now);
            if (startTime > now) {
                node.disconnect();
            }
            this.voices.delete(node);
        }
    }

    public get size(): number {
        return this.voices.size;
    }
}
