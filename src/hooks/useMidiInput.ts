import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ALL_DEVICES, MidiInputController, detectMidiSupport } from '../audio/midi/midiInput';
import type { MidiDevice, MidiNavigationBinding, MidiNavigationBindings, MidiSupport } from '../audio/midi/midiInput';
import { isPlainObject } from '../state/storage';
import { usePersistentState } from './usePersistentState';

export type MidiStatus = 'idle' | 'connecting' | 'connected' | 'denied';

export interface PianoMidiRoute {
    onNoteOn(midi: number, velocity: number): void;
    onNoteOff(midi: number): void;
    onSustain(down: boolean): void;
}

export interface UseMidiInputOptions {
    pianoEnabled: boolean;
    pianoRoute: PianoMidiRoute | null;
    onNavigatePrevious(): void;
    onNavigateNext(): void;
}

export interface MidiInputView {
    support: MidiSupport;
    status: MidiStatus;
    devices: MidiDevice[];
    selected: string;
    bindings: MidiNavigationBindings;
    select(id: string): void;
    connect(): Promise<void>;
    setBinding(direction: 'previous' | 'next', binding: MidiNavigationBinding | null): void;
}

const DEFAULT_BINDINGS: MidiNavigationBindings = { previous: null, next: null };
const BINDINGS_KEY = 'midi.navigation.bindings.v1';

function isBinding(value: unknown): value is MidiNavigationBinding {
    if (!isPlainObject(value)) return false;
    return isBindingKind(value.kind) && isBindingNumber(value.number) &&
        (value.kind !== 'cc' || value.number !== 64) && isBindingChannel(value.channel);
}

function isBindingKind(value: unknown): value is MidiNavigationBinding['kind'] {
    return value === 'cc' || value === 'note';
}

function isBindingNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 127;
}

function isBindingChannel(value: unknown): value is number | null {
    return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 15);
}

function readBinding(value: unknown): MidiNavigationBinding | null {
    return value === null ? null : isBinding(value) ? value : null;
}

function sanitizeBindings(value: unknown): MidiNavigationBindings | undefined {
    if (!isPlainObject(value)) return undefined;
    const previous = readBinding(value.previous);
    const next = readBinding(value.next);
    if (previous && next && sameBinding(previous, next)) return { previous, next: null };
    return { previous, next };
}

function sameBinding(a: MidiNavigationBinding, b: MidiNavigationBinding) {
    return a.kind === b.kind && a.number === b.number && (a.channel === b.channel || a.channel === null || b.channel === null);
}

export function useMidiInput(options: UseMidiInputOptions): MidiInputView {
    const ref = useRef(options);

    const [support] = useState<MidiSupport>(() => detectMidiSupport());
    const [status, setStatus] = useState<MidiStatus>('idle');
    const [devices, setDevices] = useState<MidiDevice[]>([]);
    const [selected, setSelected] = useState(ALL_DEVICES);
    const [bindings, setBindings] = usePersistentState<MidiNavigationBindings>(BINDINGS_KEY, DEFAULT_BINDINGS, { sanitize: sanitizeBindings });
    const bindingsRef = useRef(bindings);
    const controller = useRef<MidiInputController | null>(null);
    const mounted = useRef(true);
    const connecting = useRef(false);
    const pianoEnabled = useRef(options.pianoEnabled);

    useLayoutEffect(() => {
        if (pianoEnabled.current && !options.pianoEnabled) controller.current?.releasePianoInput();
        pianoEnabled.current = options.pianoEnabled;
        ref.current = options;
    }, [options]);

    useLayoutEffect(() => { bindingsRef.current = bindings; }, [bindings]);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            controller.current?.dispose();
            controller.current = null;
        };
    }, []);

    useEffect(() => { controller.current?.setNavigationBindings(bindings); }, [bindings]);

    const connect = useCallback(async () => {
        if (controller.current || connecting.current || typeof navigator.requestMIDIAccess !== 'function') return;
        connecting.current = true;
        setStatus('connecting');
        try {
            const access = await navigator.requestMIDIAccess({ sysex: false });
            if (!mounted.current) return;
            controller.current = new MidiInputController(access, {
                onNoteOn: (m, v) => { if (ref.current.pianoEnabled) ref.current.pianoRoute?.onNoteOn(m, v); },
                onNoteOff: m => { if (ref.current.pianoEnabled) ref.current.pianoRoute?.onNoteOff(m); },
                onSustain: d => { if (ref.current.pianoEnabled) ref.current.pianoRoute?.onSustain(d); },
                onNavigatePrevious: () => ref.current.onNavigatePrevious(),
                onNavigateNext: () => ref.current.onNavigateNext(),
                onDevicesChange: list => {
                    setDevices(list);
                    setSelected(prev => (prev !== ALL_DEVICES && !list.some(d => d.id === prev) ? ALL_DEVICES : prev));
                },
            });
            controller.current.setNavigationBindings(bindingsRef.current);
            setStatus('connected');
        } catch {
            if (mounted.current) setStatus('denied');
        } finally {
            connecting.current = false;
        }
    }, []);

    useEffect(() => {
        if (support.kind !== 'available') return;
        let cancelled = false;
        navigator.permissions?.query({ name: 'midi' }).then(result => {
            if (!cancelled && result.state === 'granted') void connect();
        }).catch(() => undefined);
        return () => { cancelled = true; };
    }, [support.kind, connect]);

    const select = useCallback((id: string) => {
        setSelected(id);
        controller.current?.select(id);
    }, []);

    const setBinding = useCallback((direction: 'previous' | 'next', binding: MidiNavigationBinding | null) => {
        if (binding && !isBinding(binding)) return;
        setBindings(current => {
            const other = current[direction === 'previous' ? 'next' : 'previous'];
            if (binding && other && sameBinding(binding, other)) return current;
            return { ...current, [direction]: binding };
        });
    }, [setBindings]);

    return { support, status, devices, selected, bindings, select, connect, setBinding };
}
