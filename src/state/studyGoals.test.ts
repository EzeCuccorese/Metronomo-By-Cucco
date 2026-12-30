import { describe, expect, it } from 'vitest';
import { isStudyGoal, weeklyProgress } from './studyGoals';
import type { LogEntry } from './routine';

function entry(id: string, date: number, changes: Partial<LogEntry> = {}): LogEntry {
    return {
        id, date, exercise: 'scale-a', bpm: 80, notes: '', result: '',
        session: { title: 'Escala A', focusMs: 90000, playingMs: 30000, elapsedMs: 90000 },
        ...changes,
    };
}

describe('study goals', () => {
    it('validates integer targets within the metric-specific limits', () => {
        expect(isStudyGoal({ metric: 'focus', target: 1 })).toBe(true);
        expect(isStudyGoal({ metric: 'playing', target: 10080 })).toBe(true);
        expect(isStudyGoal({ metric: 'sessions', target: 1000 })).toBe(true);
        for (const invalid of [
            { metric: 'focus', target: 0 }, { metric: 'focus', target: 10081 },
            { metric: 'sessions', target: 1001 }, { metric: 'sessions', target: 1.5 },
            { metric: 'other', target: 2 }, { metric: 'focus', target: Number.NaN },
        ]) expect(isStudyGoal(invalid)).toBe(false);
    });

    it('uses local Monday weeks across Sunday, Monday, year changes, and DST', () => {
        const now = new Date(2025, 2, 10, 12).getTime(); // Monday after the North American DST change.
        const sunday = new Date(2025, 2, 9, 23, 59).getTime();
        const monday = new Date(2025, 2, 10, 0, 1).getTime();
        const progress = weeklyProgress([entry('sun', sunday), entry('mon', monday)], { metric: 'sessions', target: 2 }, now);
        expect(progress).toMatchObject({ current: 1, previous: 1, entryIds: ['mon'] });

        const yearNow = new Date(2021, 0, 4, 12).getTime(); // ISO week 1, after Dec 31.
        const yearProgress = weeklyProgress([
            entry('last-year', new Date(2021, 0, 3, 23, 0).getTime()),
            entry('this-year', new Date(2021, 0, 4, 1, 0).getTime()),
        ], { metric: 'sessions', target: 1 }, yearNow);
        expect(yearProgress).toMatchObject({ current: 1, previous: 1 });
    });

    it('counts only measured unique sessions, excludes future events, and keeps minute precision', () => {
        const now = new Date(2026, 11, 29, 12).getTime();
        const first = entry('same', new Date(2026, 11, 28, 8).getTime());
        const progress = weeklyProgress([
            first,
            { ...first, exercise: 'duplicate' },
            entry('legacy', new Date(2026, 11, 28, 9).getTime(), { session: undefined }),
            entry('future', now + 1),
            entry('second', new Date(2026, 11, 29, 10).getTime(), {
                exercise: 'scale-b', session: { title: 'Escala B', focusMs: 30000, playingMs: 10000, elapsedMs: 30000 },
            }),
        ], { metric: 'focus', target: 5 }, now);
        expect(progress.current).toBe(2);
        expect(progress.byExercise).toEqual([
            { id: 'scale-a', title: 'Escala A', value: 1.5 },
            { id: 'scale-b', title: 'Escala B', value: 0.5 },
        ]);
        expect(progress.entryIds).toEqual(['same', 'second']);
        expect(weeklyProgress([first], { metric: 'playing', target: 1 }, now).current).toBe(0.5);
    });
});
