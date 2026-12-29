import { describe, it, expect, vi } from 'vitest';
import { MidiInputController, ALL_DEVICES, detectMidiSupport, MIDI_NOTICE, parseMidiMessage, type MidiCallbacks } from './midiInput';
import { FakeMidiAccess } from '../../test/fakeMidi';

describe('parseMidiMessage', () => {
    it('reads note on/off with velocity, any channel', () => {
        expect(parseMidiMessage([0x90, 60, 127])).toEqual({ type: 'noteOn', midi: 60, velocity: 1 });
        expect(parseMidiMessage([0x93, 61, 64])).toEqual({ type: 'noteOn', midi: 61, velocity: 64 / 127 });
        expect(parseMidiMessage([0x80, 60, 0])).toEqual({ type: 'noteOff', midi: 60 });
        expect(parseMidiMessage([0x90, 60, 0])).toEqual({ type: 'noteOff', midi: 60 }); // Note On, velocity 0
    });

    it('reads the sustain pedal (CC64: >= 64 down) and ignores everything else', () => {
        expect(parseMidiMessage([0xb0, 64, 127])).toEqual({ type: 'sustain', down: true });
        expect(parseMidiMessage([0xb0, 64, 63])).toEqual({ type: 'sustain', down: false });
        expect(parseMidiMessage([0xb0, 7, 100])).toBeNull(); // volume
        expect(parseMidiMessage([0xe0, 0, 64])).toBeNull(); // pitch bend
        expect(parseMidiMessage([0xf8])).toBeNull(); // clock
        expect(parseMidiMessage(null)).toBeNull();
    });
});

describe('MidiInputController', () => {
    const setup = () => {
        const access = new FakeMidiAccess();
        const cb = { onNoteOn: vi.fn(), onNoteOff: vi.fn(), onSustain: vi.fn(), onDevicesChange: vi.fn() } as MidiCallbacks & {
            onNoteOn: ReturnType<typeof vi.fn>;
            onNoteOff: ReturnType<typeof vi.fn>;
            onSustain: ReturnType<typeof vi.fn>;
            onDevicesChange: ReturnType<typeof vi.fn>;
        };
        const piano = access.plug('a', 'Piano A');
        const controller = new MidiInputController(access as unknown as MIDIAccess, cb);
        return { access, cb, piano, controller };
    };

    it('lists the connected devices and routes notes with their velocity', () => {
        const { cb, piano, controller } = setup();
        expect(controller.devices).toEqual([{ id: 'a', name: 'Piano A' }]);
        expect(cb.onDevicesChange).toHaveBeenLastCalledWith([{ id: 'a', name: 'Piano A' }]);
        piano.send(0x90, 60, 100);
        piano.send(0x80, 60, 0);
        expect(cb.onNoteOn).toHaveBeenCalledWith(60, 100 / 127);
        expect(cb.onNoteOff).toHaveBeenCalledWith(60);
    });

    it('ignores a Note Off for a note it never started, and releases before a retrigger', () => {
        const { cb, piano } = setup();
        piano.send(0x80, 62, 0);
        expect(cb.onNoteOff).not.toHaveBeenCalled();
        piano.send(0x90, 62, 90);
        piano.send(0x90, 62, 90);
        expect(cb.onNoteOff).toHaveBeenCalledTimes(1);
        expect(cb.onNoteOn).toHaveBeenCalledTimes(2);
    });

    it('reports the sustain pedal once per change', () => {
        const { cb, piano } = setup();
        piano.send(0xb0, 64, 127);
        piano.send(0xb0, 64, 100);
        piano.send(0xb0, 64, 0);
        expect(cb.onSustain.mock.calls).toEqual([[true], [false]]);
    });

    it('hot-unplug releases the held notes and the pedal of that device', () => {
        const { access, cb, piano } = setup();
        piano.send(0x90, 60, 100);
        piano.send(0x90, 64, 100);
        piano.send(0xb0, 64, 127);
        access.unplug('a');
        expect(cb.onNoteOff.mock.calls.map(c => c[0]).sort((a, b) => a - b)).toEqual([60, 64]);
        expect(cb.onSustain).toHaveBeenLastCalledWith(false);
        expect(cb.onDevicesChange).toHaveBeenLastCalledWith([]);
        piano.send(0x90, 67, 100); // a stale message from an unplugged port is not routed
        expect(cb.onNoteOn).toHaveBeenCalledTimes(2);
    });

    it('picks up a device plugged in later', () => {
        const { access, cb } = setup();
        const second = access.plug('b', 'Piano B');
        expect(cb.onDevicesChange).toHaveBeenLastCalledWith([{ id: 'a', name: 'Piano A' }, { id: 'b', name: 'Piano B' }]);
        second.send(0x90, 72, 80);
        expect(cb.onNoteOn).toHaveBeenCalledWith(72, 80 / 127);
    });

    it('listens to the selected device only, releasing what the others held', () => {
        const { access, cb, piano, controller } = setup();
        const second = access.plug('b', 'Piano B');
        piano.send(0x90, 60, 100);
        controller.select('b');
        expect(cb.onNoteOff).toHaveBeenCalledWith(60);
        piano.send(0x90, 61, 100);
        expect(cb.onNoteOn).toHaveBeenCalledTimes(1);
        second.send(0x90, 62, 100);
        expect(cb.onNoteOn).toHaveBeenCalledTimes(2);
        controller.select(ALL_DEVICES);
        piano.send(0x90, 63, 100);
        expect(cb.onNoteOn).toHaveBeenCalledTimes(3);
    });

    it('dispose releases everything and stops listening', () => {
        const { access, cb, piano, controller } = setup();
        piano.send(0x90, 60, 100);
        controller.dispose();
        expect(cb.onNoteOff).toHaveBeenCalledWith(60);
        piano.send(0x90, 61, 100);
        access.plug('c', 'Late');
        expect(cb.onNoteOn).toHaveBeenCalledTimes(1);
    });

    it('routes configurable CC edges, keeps CC64 exclusive to sustain, and rejects CC64 mappings', () => {
        const { cb, piano, controller } = setup();
        const navigatePrevious = vi.fn();
        const navigateNext = vi.fn();
        cb.onNavigatePrevious = navigatePrevious;
        cb.onNavigateNext = navigateNext;
        controller.setNavigationBindings({ previous: { kind: 'cc', number: 20, channel: null }, next: null });
        piano.send(0xb0, 64, 127);
        piano.send(0xb0, 20, 80);
        piano.send(0xb0, 20, 127);
        expect(cb.onSustain.mock.calls).toEqual([[true]]);
        expect(navigatePrevious).toHaveBeenCalledTimes(1);
        expect(navigateNext).not.toHaveBeenCalled();
        controller.setNavigationBindings({ previous: { kind: 'cc', number: 64, channel: null }, next: null });
        piano.send(0xb0, 64, 0);
        piano.send(0xb0, 64, 127);
        expect(navigatePrevious).toHaveBeenCalledTimes(1);
        expect(cb.onSustain.mock.calls).toEqual([[true], [false], [true]]);
    });

    it('routes note bindings on activation, consumes their note events, and rearms after release', () => {
        const { cb, piano, controller } = setup();
        let nextCount = 0;
        cb.onNavigateNext = () => { nextCount += 1; };
        controller.setNavigationBindings({ previous: null, next: { kind: 'note', number: 36, channel: 2 } });
        piano.send(0x92, 36, 90);
        piano.send(0x92, 36, 0);
        piano.send(0x82, 36, 0);
        expect(nextCount).toBe(1);
        expect(cb.onNoteOn).not.toHaveBeenCalled();
        expect(cb.onNoteOff).not.toHaveBeenCalled();
        piano.send(0x91, 36, 90);
        expect(nextCount).toBe(1);
        vi.useFakeTimers();
        vi.advanceTimersByTime(250);
        piano.send(0x92, 36, 90);
        expect(nextCount).toBe(2);
        vi.useRealTimers();
    });

    it('debounces edges per direction and device, rejects overlaps, and resets on device selection', () => {
        vi.useFakeTimers();
        try {
            const { access, cb, piano, controller } = setup();
            let nextCount = 0;
            cb.onNavigateNext = () => { nextCount += 1; };
            const binding = { kind: 'cc', number: 21, channel: null } as const;
            controller.setNavigationBindings({ previous: binding, next: binding });
            piano.send(0xb0, 21, 127);
            piano.send(0xb0, 21, 0);
            piano.send(0xb0, 21, 127);
            expect(nextCount).toBe(0);
            controller.setNavigationBindings({ previous: null, next: binding });
            piano.send(0xb0, 21, 0);
            piano.send(0xb0, 21, 127);
            expect(nextCount).toBe(1);
            piano.send(0xb0, 21, 0);
            vi.advanceTimersByTime(250);
            piano.send(0xb0, 21, 127);
            expect(nextCount).toBe(2);
            const second = access.plug('b', 'Piano B');
            second.send(0xb0, 21, 127);
            expect(nextCount).toBe(2);
            controller.select('b');
            second.send(0xb0, 21, 0);
            second.send(0xb0, 21, 127);
            expect(nextCount).toBe(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not rearm an aggregate binding while another device still holds it and clears it on unplug', () => {
        vi.useFakeTimers();
        try {
            const { access, cb, piano, controller } = setup();
            let previousCount = 0;
            cb.onNavigatePrevious = () => { previousCount += 1; };
            controller.setNavigationBindings({ previous: { kind: 'cc', number: 22, channel: null }, next: null });
            const second = access.plug('b', 'Piano B');
            piano.send(0xb0, 22, 127);
            second.send(0xb0, 22, 127);
            piano.send(0xb0, 22, 0);
            piano.send(0xb0, 22, 127);
            expect(previousCount).toBe(1);
            access.unplug('b');
            piano.send(0xb0, 22, 0);
            piano.send(0xb0, 22, 127);
            expect(previousCount).toBe(1);
            vi.advanceTimersByTime(250);
            piano.send(0xb0, 22, 0);
            piano.send(0xb0, 22, 127);
            expect(previousCount).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('aggregates held bindings across channels of the same device', () => {
        vi.useFakeTimers();
        try {
            const { cb, piano, controller } = setup();
            let previousCount = 0;
            cb.onNavigatePrevious = () => { previousCount += 1; };
            controller.setNavigationBindings({ previous: { kind: 'cc', number: 23, channel: null }, next: null });
            piano.send(0xb0, 23, 127);
            piano.send(0xb1, 23, 127);
            piano.send(0xb0, 23, 0);
            piano.send(0xb0, 23, 127);
            expect(previousCount).toBe(1);
            piano.send(0xb1, 23, 0);
            vi.advanceTimersByTime(250);
            piano.send(0xb0, 23, 0);
            piano.send(0xb0, 23, 127);
            expect(previousCount).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('releases piano notes and sustain without clearing a held navigation binding', () => {
        vi.useFakeTimers();
        try {
        const { cb, piano, controller } = setup();
        let navigations = 0;
        cb.onNavigatePrevious = () => { navigations += 1; };
        controller.setNavigationBindings({ previous: { kind: 'cc', number: 24, channel: null }, next: null });
        piano.send(0x90, 60, 100);
        piano.send(0xb0, 64, 127);
        piano.send(0xb0, 24, 127);
        controller.releasePianoInput();
        piano.send(0x80, 60, 0);
        piano.send(0xb0, 64, 0);
        piano.send(0xb0, 24, 127);
        expect(cb.onNoteOn).toHaveBeenCalledTimes(1);
        expect(cb.onNoteOff).toHaveBeenCalledTimes(1);
        expect(cb.onSustain.mock.calls).toEqual([[true], [false]]);
        expect(navigations).toBe(1);
        vi.advanceTimersByTime(251);
        piano.send(0xb0, 24, 127);
        expect(navigations).toBe(1);
        piano.send(0xb0, 24, 0);
        piano.send(0xb0, 24, 127);
        expect(navigations).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('clears a navigation hold when its device disconnects', () => {
        vi.useFakeTimers();
        try {
        const { access, cb, controller } = setup();
        let navigations = 0;
        cb.onNavigateNext = () => { navigations += 1; };
        controller.setNavigationBindings({ previous: null, next: { kind: 'cc', number: 25, channel: null } });
        const external = access.plug('b', 'Pedal');
        external.send(0xb0, 25, 127);
        expect(navigations).toBe(1);
        access.unplug('b');
        vi.advanceTimersByTime(250);
        const reconnected = access.plug('b', 'Pedal');
        reconnected.send(0xb0, 25, 0);
        reconnected.send(0xb0, 25, 127);
        expect(navigations).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('detectMidiSupport', () => {
    const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
    const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1';
    const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
    const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

    it('is available whenever requestMIDIAccess exists', () => {
        expect(detectMidiSupport({ userAgent: MAC_CHROME, requestMIDIAccess: () => {} })).toEqual({ kind: 'available' });
    });

    it('explains iPhone/iPad (every iOS browser, and iPadOS posing as a Mac)', () => {
        expect(detectMidiSupport({ userAgent: IPHONE })).toEqual({ kind: 'ios' });
        expect(detectMidiSupport({ userAgent: IPHONE_CHROME })).toEqual({ kind: 'ios' });
        expect(detectMidiSupport({ userAgent: MAC_SAFARI, maxTouchPoints: 5 })).toEqual({ kind: 'ios' });
        expect(MIDI_NOTICE.ios).toBe('MIDI no está disponible en iPhone/iPad (ningún navegador de iOS lo soporta). Usá el teclado en pantalla o abrí la app en Chrome en una computadora o Android.');
    });

    it('explains desktop Safari', () => {
        expect(detectMidiSupport({ userAgent: MAC_SAFARI, maxTouchPoints: 0 })).toEqual({ kind: 'safari-desktop' });
        expect(MIDI_NOTICE['safari-desktop']).toBe('Para conectar un teclado MIDI, abrí la app en Chrome.');
    });

    it('falls back to a generic message elsewhere', () => {
        expect(detectMidiSupport({ userAgent: MAC_CHROME })).toEqual({ kind: 'unsupported' });
    });
});
