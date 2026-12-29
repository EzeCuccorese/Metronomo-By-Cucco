import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeMidiAccess, stubRequestMidiAccess, unstubRequestMidiAccess } from '../test/fakeMidi';
import { useMidiInput } from './useMidiInput';

afterEach(() => {
    unstubRequestMidiAccess();
    window.localStorage.clear();
});

describe('useMidiInput', () => {
    it('owns one connection, releases piano input when hidden, and keeps navigation active', async () => {
        const access = new FakeMidiAccess();
        const keyboard = access.plug('keys', 'Test keyboard');
        const request = stubRequestMidiAccess(access);
        const noteOn = vi.fn();
        const noteOff = vi.fn();
        const sustain = vi.fn();
        const previous = vi.fn();
        const next = vi.fn();
        const pianoRoute = { onNoteOn: noteOn, onNoteOff: noteOff, onSustain: sustain };
        const { result, rerender } = renderHook(({ pianoEnabled }) => useMidiInput({
            pianoEnabled, pianoRoute, onNavigatePrevious: previous, onNavigateNext: next,
        }), { initialProps: { pianoEnabled: true } });

        await act(async () => { await result.current.connect(); });
        expect(request).toHaveBeenCalledTimes(1);
        await act(async () => {
            keyboard.send(0x90, 60, 100);
            keyboard.send(0xb0, 64, 127);
        });
        expect(noteOn).toHaveBeenCalledTimes(1);
        expect(sustain).toHaveBeenCalledWith(true);

        act(() => result.current.setBinding('next', { kind: 'cc', number: 20, channel: 0 }));
        await waitFor(() => expect(result.current.bindings.next).toEqual({ kind: 'cc', number: 20, channel: 0 }));
        act(() => result.current.setBinding('previous', { kind: 'cc', number: 20, channel: null }));
        expect(result.current.bindings.previous).toBeNull();

        rerender({ pianoEnabled: false });
        await act(async () => {
            keyboard.send(0xb0, 64, 0);
            keyboard.send(0xb0, 20, 127);
            keyboard.send(0x80, 60, 0);
            keyboard.send(0x90, 61, 100);
        });
        expect(noteOff).toHaveBeenCalledTimes(1); // held note is released on hide
        expect(noteOn).toHaveBeenCalledTimes(1);
        expect(sustain.mock.calls.map(([down]) => down)).toEqual([true, false]); // pedal release on hide
        expect(next).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('does not call piano callbacks when no route is registered', async () => {
        const access = new FakeMidiAccess();
        const keyboard = access.plug('keys', 'Test keyboard');
        stubRequestMidiAccess(access);
        const previous = vi.fn();
        const next = vi.fn();
        const { result } = renderHook(() => useMidiInput({
            pianoEnabled: true, pianoRoute: null, onNavigatePrevious: previous, onNavigateNext: next,
        }));
        await act(async () => { await result.current.connect(); });
        expect(result.current).toMatchObject({ status: 'connected', devices: [{ id: 'keys', name: 'Test keyboard' }] });
        await act(async () => keyboard.send(0x90, 60, 100));
        expect(previous).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    it('uses the current piano route and navigation callbacks without reconnecting', async () => {
        const access = new FakeMidiAccess();
        const keyboard = access.plug('keys', 'Test keyboard');
        const request = stubRequestMidiAccess(access);
        const oldNoteOn = vi.fn();
        const newNoteOn = vi.fn();
        const oldNext = vi.fn();
        const newNext = vi.fn();
        const { result, rerender } = renderHook(({ pianoRoute, onNavigateNext }) => useMidiInput({
            pianoEnabled: true, pianoRoute, onNavigatePrevious: vi.fn(), onNavigateNext,
        }), {
            initialProps: {
                pianoRoute: { onNoteOn: oldNoteOn, onNoteOff: vi.fn(), onSustain: vi.fn() },
                onNavigateNext: oldNext,
            },
        });
        act(() => result.current.setBinding('next', { kind: 'cc', number: 20, channel: 0 }));
        await act(async () => { await result.current.connect(); });

        rerender({
            pianoRoute: { onNoteOn: newNoteOn, onNoteOff: vi.fn(), onSustain: vi.fn() },
            onNavigateNext: newNext,
        });
        await act(async () => {
            keyboard.send(0x90, 62, 100);
            keyboard.send(0xb0, 20, 127);
        });
        expect(result.current).toMatchObject({
            status: 'connected',
            bindings: { next: { kind: 'cc', number: 20, channel: 0 } },
        });
        expect(oldNoteOn).not.toHaveBeenCalled();
        expect(newNoteOn).toHaveBeenCalledTimes(1);
        expect(oldNext).not.toHaveBeenCalled();
        expect(newNext).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledTimes(1);
    });
});
