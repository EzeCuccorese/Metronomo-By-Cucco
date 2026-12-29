import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { STORAGE_PREFIX } from '../state/storage';
import { SHOW_UPCOMING_CHORD_KEY, useShowUpcomingChord } from './useHarmonyPresentation';

const storageKey = `${STORAGE_PREFIX}${SHOW_UPCOMING_CHORD_KEY}`;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('upcoming chord presentation preference', () => {
    it('defaults to visible and synchronizes persistent updates across consumers', () => {
        const { result } = renderHook(() => [useShowUpcomingChord(), useShowUpcomingChord()] as const);
        expect(result.current[0][0]).toBe(true);
        expect(result.current[1][0]).toBe(true);

        act(() => result.current[0][1](false));

        expect(result.current[1][0]).toBe(false);
        expect(localStorage.getItem(storageKey)).toBe('false');
    });

    it('restores the persisted choice after remounting', () => {
        const first = renderHook(() => useShowUpcomingChord());
        act(() => first.result.current[1](false));
        first.unmount();

        const restored = renderHook(() => useShowUpcomingChord());
        expect(restored.result.current[0]).toBe(false);
    });

    it('falls back to visible for an invalid stored value without rewriting it on read', () => {
        localStorage.setItem(storageKey, '"hidden"');
        const { result } = renderHook(() => useShowUpcomingChord());

        expect(result.current[0]).toBe(true);
        expect(localStorage.getItem(storageKey)).toBe('"hidden"');
    });
});
