/**
 * Native Web MIDI input (progressive enhancement: Chrome/Edge/Android; Safari and every iOS
 * browser do not implement it). Messages are parsed here and routed to callbacks; the piano
 * panel feeds them into its normal noteOn / noteOff / pedal, so the looper records MIDI too.
 *
 * (ES) Entrada MIDI nativa.
 */

export type MidiEvent =
    | { type: 'noteOn'; midi: number; velocity: number }
    | { type: 'noteOff'; midi: number }
    | { type: 'sustain'; down: boolean };

const SUSTAIN_CC = 64;

/** Parses a raw MIDI message. Note On with velocity 0 is a Note Off; CC64 >= 64 is pedal down. */
export function parseMidiMessage(data: ArrayLike<number> | null | undefined): MidiEvent | null {
    if (!data || data.length < 3) return null;
    const status = data[0] & 0xf0;
    const a = data[1] & 0x7f;
    const b = data[2] & 0x7f;
    if (status === 0x90 && b > 0) return { type: 'noteOn', midi: a, velocity: b / 127 };
    if (status === 0x80 || status === 0x90) return { type: 'noteOff', midi: a };
    if (status === 0xb0 && a === SUSTAIN_CC) return { type: 'sustain', down: b >= 64 };
    return null;
}

export interface MidiDevice {
    id: string;
    name: string;
}

export interface MidiCallbacks {
    onNoteOn: (midi: number, velocity: number) => void;
    onNoteOff: (midi: number) => void;
    /** Pedal state of the MIDI source (shared with the Shift / on-screen pedal by the panel). */
    onSustain: (down: boolean) => void;
    onDevicesChange: (devices: MidiDevice[]) => void;
    onNavigatePrevious?: () => void;
    onNavigateNext?: () => void;
}

export interface MidiNavigationBinding {
    kind: 'cc' | 'note';
    number: number;
    channel: number | null;
}

export interface MidiNavigationBindings {
    previous: MidiNavigationBinding | null;
    next: MidiNavigationBinding | null;
}

export const ALL_DEVICES = 'all';

/** Listens to the connected inputs, tracks what each one holds and releases it on hot-unplug. */
export class MidiInputController {
    private held = new Map<string, Set<number>>();
    private pedal = new Set<string>();
    private selected = ALL_DEVICES;
    private disposed = false;
    private lastDevices = '';
    private navigationBindings: MidiNavigationBindings = { previous: null, next: null };
    private navigationHeld = { previous: new Set<string>(), next: new Set<string>() };
    private navigationLastFired = new Map<string, number>();

    private access: MIDIAccess;
    private cb: MidiCallbacks;

    constructor(access: MIDIAccess, cb: MidiCallbacks) {
        this.access = access;
        this.cb = cb;
        access.addEventListener('statechange', this.handleStateChange);
        this.refresh();
    }

    public get devices(): MidiDevice[] {
        const list: MidiDevice[] = [];
        this.access.inputs.forEach(input => {
            if (input.state === 'connected') list.push({ id: input.id, name: input.name || 'Teclado MIDI' });
        });
        return list;
    }

    /** Listen to one device, or to all of them. */
    public select(id: string) {
        if (id === this.selected) return;
        this.selected = id;
        this.releaseAll();
        this.resetNavigationState();
    }

    /** Replaces the navigation mappings. Invalid or overlapping mappings are ignored. */
    public setNavigationBindings(bindings: MidiNavigationBindings) {
        if (!isValidNavigationBinding(bindings.previous) || !isValidNavigationBinding(bindings.next) ||
            bindings.previous && bindings.next && bindingsOverlap(bindings.previous, bindings.next)) return;
        this.navigationBindings = {
            previous: bindings.previous ? { ...bindings.previous } : null,
            next: bindings.next ? { ...bindings.next } : null,
        };
        this.resetNavigationState();
    }

    private accepts(id: string) {
        return this.selected === ALL_DEVICES || this.selected === id;
    }

    private refresh() {
        this.access.inputs.forEach(input => {
            input.onmidimessage = input.state === 'connected' ? this.handleMessage : null;
        });
        const devices = this.devices;
        const key = devices.map(d => `${d.id}:${d.name}`).join('|');
        if (key !== this.lastDevices) {
            this.lastDevices = key;
            this.cb.onDevicesChange(devices);
        }
        // The selected device vanished: fall back to listening to all of them.
        if (this.selected !== ALL_DEVICES && !devices.some(d => d.id === this.selected)) this.selected = ALL_DEVICES;
    }

    private handleStateChange = (e: Event) => {
        if (this.disposed) return;
        const port = (e as MIDIConnectionEvent).port;
        if (port && port.type === 'input' && port.state !== 'connected') this.releaseDevice(port.id);
        this.refresh();
    };

    private handleMessage = (e: MIDIMessageEvent) => {
        const id = ((e.currentTarget ?? e.target) as MIDIInput | null)?.id;
        if (this.disposed || id === undefined || !this.accepts(id)) return;
        this.routeMessage(id, e.data);
    };

    private routeMessage(id: string, data: ArrayLike<number> | null | undefined) {
        const event = parseMidiMessage(data);
        if (this.handleNavigationMessage(id, data)) return;
        if (!event) return;
        const held = this.held.get(id) ?? new Set<number>();
        this.held.set(id, held);
        if (event.type === 'noteOn') {
            if (held.has(event.midi)) this.cb.onNoteOff(event.midi); // retrigger without a Note Off
            held.add(event.midi);
            this.cb.onNoteOn(event.midi, event.velocity);
        } else if (event.type === 'noteOff') {
            if (held.delete(event.midi)) this.cb.onNoteOff(event.midi);
        } else {
            this.setPedal(id, event.down);
        }
    }

    private setPedal(id: string, down: boolean) {
        const before = this.pedal.size > 0;
        if (down) this.pedal.add(id); else this.pedal.delete(id);
        const after = this.pedal.size > 0;
        if (before !== after) this.cb.onSustain(after);
    }

    private handleNavigationMessage(id: string, data: ArrayLike<number> | null | undefined): boolean {
        if (!data || data.length < 3) return false;
        const status = data[0] & 0xff;
        const command = status & 0xf0;
        const channel = status & 0x0f;
        const number = data[1] & 0x7f;
        const value = data[2] & 0x7f;
        return this.handleNavigationBinding('previous', id, channel, command, number, value) ||
            this.handleNavigationBinding('next', id, channel, command, number, value);
    }

    private handleNavigationBinding(direction: 'previous' | 'next', id: string, channel: number, command: number, number: number, value: number): boolean {
        const binding = this.navigationBindings[direction];
        if (!binding || (binding.channel !== null && binding.channel !== channel)) return false;
        const source = `${id}:${channel}:${direction}`;
        if (isMatchingCc(binding, command, number)) {
            this.updateNavigationHold(direction, id, source, value >= 64);
            return false;
        }
        if (isMatchingNote(binding, command, number)) {
            this.updateNavigationHold(direction, id, source, command === 0x90 && value > 0);
            return true;
        }
        return false;
    }

    private updateNavigationHold(direction: 'previous' | 'next', id: string, source: string, down: boolean) {
        if (!down) {
            this.navigationHeld[direction].delete(source);
            return;
        }
        if (this.navigationHeld[direction].has(source)) return;
        this.navigationHeld[direction].add(source);
        if (this.navigationHeld[direction].size === 1) this.fireNavigation(direction, id);
    }

    private fireNavigation(direction: 'previous' | 'next', id: string) {
        const key = `${direction}:${id}`;
        const now = Date.now();
        if (now - (this.navigationLastFired.get(key) ?? -Infinity) < 250) return;
        this.navigationLastFired.set(key, now);
        (direction === 'previous' ? this.cb.onNavigatePrevious : this.cb.onNavigateNext)?.();
    }

    private resetNavigationState() {
        this.navigationHeld.previous.clear();
        this.navigationHeld.next.clear();
        this.navigationLastFired.clear();
    }

    private releaseDevice(id: string) {
        this.releasePianoDevice(id);
        this.navigationHeld.previous.forEach(source => { if (source.startsWith(`${id}:`)) this.navigationHeld.previous.delete(source); });
        this.navigationHeld.next.forEach(source => { if (source.startsWith(`${id}:`)) this.navigationHeld.next.delete(source); });
    }

    private releasePianoDevice(id: string) {
        this.held.get(id)?.forEach(midi => this.cb.onNoteOff(midi));
        this.held.delete(id);
        this.setPedal(id, false);
    }

    /** Lets go of every note (and the pedal) a device is holding. */
    public releaseAll() {
        Array.from(this.held.keys()).forEach(id => this.releaseDevice(id));
        Array.from(this.pedal).forEach(id => this.setPedal(id, false));
    }

    /** Releases only piano notes and sustain while preserving navigation pedal state. */
    public releasePianoInput() {
        Array.from(this.held.keys()).forEach(id => this.releasePianoDevice(id));
        Array.from(this.pedal).forEach(id => this.setPedal(id, false));
    }

    public dispose() {
        if (this.disposed) return;
        this.releaseAll();
        this.disposed = true;
        this.access.removeEventListener('statechange', this.handleStateChange);
        this.access.inputs.forEach(input => { input.onmidimessage = null; });
    }
}

function isValidNavigationBinding(binding: MidiNavigationBinding | null): boolean {
    return binding === null || (isValidBindingNumber(binding.number) && isValidBindingKind(binding) && isValidBindingChannel(binding.channel));
}

function isValidBindingNumber(number: number): boolean {
    return Number.isInteger(number) && number >= 0 && number <= 127;
}

function isValidBindingKind(binding: MidiNavigationBinding): boolean {
    return binding.kind === 'note' || (binding.kind === 'cc' && binding.number !== SUSTAIN_CC);
}

function isValidBindingChannel(channel: number | null): boolean {
    return channel === null || (Number.isInteger(channel) && channel >= 0 && channel <= 15);
}

function isMatchingCc(binding: MidiNavigationBinding, command: number, number: number): boolean {
    return binding.kind === 'cc' && command === 0xb0 && number === binding.number;
}

function isMatchingNote(binding: MidiNavigationBinding, command: number, number: number): boolean {
    return binding.kind === 'note' && number === binding.number && (command === 0x90 || command === 0x80);
}

function bindingsOverlap(a: MidiNavigationBinding, b: MidiNavigationBinding): boolean {
    return a.kind === b.kind && a.number === b.number && (a.channel === null || b.channel === null || a.channel === b.channel);
}

// --- Platform support ---

export type MidiSupport =
    | { kind: 'available' }
    | { kind: 'ios' }
    | { kind: 'safari-desktop' }
    | { kind: 'unsupported' };

interface NavigatorLike {
    userAgent: string;
    maxTouchPoints?: number;
    requestMIDIAccess?: unknown;
}

/** Which message to show: iOS browsers all use WebKit (no Web MIDI), desktop Safari has none either. */
export function detectMidiSupport(nav: NavigatorLike = navigator): MidiSupport {
    if (typeof nav.requestMIDIAccess === 'function') return { kind: 'available' };
    const ua = nav.userAgent;
    // iPadOS reports itself as a Mac with a touch screen.
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
    if (ios) return { kind: 'ios' };
    if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Firefox\//.test(ua)) return { kind: 'safari-desktop' };
    return { kind: 'unsupported' };
}

export const MIDI_NOTICE: Record<'ios' | 'safari-desktop' | 'unsupported', string> = {
    ios: 'MIDI no está disponible en iPhone/iPad (ningún navegador de iOS lo soporta). Usá el teclado en pantalla o abrí la app en Chrome en una computadora o Android.',
    'safari-desktop': 'Para conectar un teclado MIDI, abrí la app en Chrome.',
    unsupported: 'Este navegador no permite conectar teclados MIDI. Probá con Chrome en una computadora o Android.',
};
