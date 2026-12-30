import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_PREFIX } from '../state/storage';
import { useStudyGoals } from './useStudyGoals';

describe('useStudyGoals', () => {
    afterEach(() => localStorage.clear());

    it('starts empty and persists the selected goal across mounts', () => {
        const first = renderHook(() => useStudyGoals());
        expect(first.result.current.goal).toBeNull();
        act(() => first.result.current.setGoal({ metric: 'focus', target: 45 }));
        expect(localStorage.getItem(STORAGE_PREFIX + 'studyGoal.v1')).toBe(JSON.stringify({ metric: 'focus', target: 45 }));
        first.unmount();
        const restored = renderHook(() => useStudyGoals());
        expect(restored.result.current.goal).toEqual({ metric: 'focus', target: 45 });
        act(() => restored.result.current.setGoal(null));
        expect(restored.result.current.goal).toBeNull();
    });

    it('ignores an invalid stored goal', () => {
        localStorage.setItem(STORAGE_PREFIX + 'studyGoal.v1', JSON.stringify({ metric: 'sessions', target: 1001 }));
        const { result } = renderHook(() => useStudyGoals());
        expect(result.current.goal).toBeNull();
    });
});
