import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBasePattern } from '../rhythms/patternLibrary';
import { getHihatChannelLabel, useMixer } from './useMixer';

const engine = { onPanChange: vi.fn(), onMuteChange: vi.fn(), onVolumeChange: vi.fn() };

describe('useMixer linked style variants', () => {
    afterEach(() => {
        localStorage.clear();
        vi.clearAllMocks();
    });

    it.each([
        ['chacarera', 'chacarera_trunca'],
        ['salsa_clave_3_2', 'salsa_clave_2_3'],
    ])('preserves a manual click setting in either direction for %s and %s', async (firstId, secondId) => {
        for (const initialMuted of [false, true]) {
            localStorage.clear();
            const { result, rerender, unmount } = renderHook(
                ({ id }) => useMixer(getBasePattern(id)!, engine),
                { initialProps: { id: firstId } },
            );
            await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted)
                .toBe(true)); // A rhythm starts with automatic click mute.
            act(() => result.current.toggleMute('click'));
            await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted)
                .toBe(false));
            if (initialMuted) act(() => result.current.toggleMute('click'));
            await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted)
                .toBe(initialMuted));

            rerender({ id: secondId });
            await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted)
                .toBe(initialMuted));
            rerender({ id: firstId });
            await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted)
                .toBe(initialMuted));
            unmount();
        }
    });

    it('keeps automatic click defaults for unrelated rhythms, metronome, and custom patterns', async () => {
        const { result, rerender } = renderHook(
            ({ id }) => useMixer(getBasePattern(id)!, engine),
            { initialProps: { id: 'chacarera' } },
        );
        await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted).toBe(true));

        rerender({ id: 'rock_basic' });
        await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted).toBe(true));
        rerender({ id: 'metronome_4_4' });
        await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted).toBe(false));
        rerender({ id: 'custom' });
        await waitFor(() => expect(result.current.channels.find(channel => channel.id === 'click')?.isMuted).toBe(false));
    });
});

describe('useMixer channel labels', () => {
    afterEach(() => {
        localStorage.clear();
        vi.clearAllMocks();
    });

    it('labels the shared ride/hi-hat channel from effective steps as patterns change', () => {
        const { result, rerender } = renderHook(
            ({ id }) => useMixer(getBasePattern(id)!, engine),
            { initialProps: { id: 'jazz_swing' } },
        );

        expect(result.current.channelLabels.hihat).toBe('Ride');
        expect(result.current.visibleChannels.map(channel => channel.id)).toContain('hihat');

        rerender({ id: 'pop_straight' });
        expect(result.current.channelLabels.hihat).toBe('Hi-hat');
        expect(result.current.visibleChannels.map(channel => channel.id)).toContain('hihat');

        rerender({ id: 'blues_shuffle' });
        expect(result.current.channelLabels.hihat).toBe('Ride / Hi-hat');
        expect(result.current.visibleChannels.map(channel => channel.id)).toContain('hihat');
    });

    it('computes independent labels from each pattern without shared state', () => {
        expect(getHihatChannelLabel(getBasePattern('jazz_swing')!)).toBe('Ride');
        expect(getHihatChannelLabel(getBasePattern('pop_straight')!)).toBe('Hi-hat');
        expect(getHihatChannelLabel(getBasePattern('blues_shuffle')!)).toBe('Ride / Hi-hat');
    });
});
