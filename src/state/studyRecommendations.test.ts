import { describe, expect, it } from 'vitest';
import { studyRecommendations } from './studyRecommendations';
import type { LogEntry } from './routine';

function entry(id: string, exercise: string, date: number, result: string): LogEntry {
    return { id, exercise, date, bpm: 80, notes: '', result };
}

describe('study recommendations', () => {
    it('uses the latest valid self-rating per available exercise and local calendar intervals', () => {
        const date = new Date(2026, 2, 7, 23, 30).getTime();
        const recommendations = studyRecommendations([
            entry('older', 'a', date - 86_400_000, 'Difícil'),
            entry('latest', 'a', date, 'En proceso'),
            entry('invalid-newer', 'a', date + 1, 'Sin dato'),
            entry('mastered', 'b', date, 'Dominado'),
        ], ['a', 'b'], date);

        expect(recommendations).toEqual([
            { exerciseId: 'a', entryId: 'latest', result: 'En proceso', date, dueAt: new Date(2026, 2, 10, 23, 30).getTime(), intervalDays: 3 },
            { exerciseId: 'b', entryId: 'mastered', result: 'Dominado', date, dueAt: new Date(2026, 2, 14, 23, 30).getTime(), intervalDays: 7 },
        ]);
        expect(recommendations[0]?.dueAt - date).toBe(new Date(2026, 2, 10, 23, 30).getTime() - date);
    });

    it('excludes future, invalid, and unavailable evidence, with stable ties and no mutation', () => {
        const history = [
            entry('future', 'a', 200, 'Difícil'),
            entry('unavailable', 'gone', 100, 'Difícil'),
            entry('z', 'b', 100, 'Difícil'),
            entry('a', 'a', 100, 'Difícil'),
            entry('invalid-date', 'c', Number.NaN, 'Dominado'),
        ];
        const original = structuredClone(history);

        expect(studyRecommendations(history, ['a', 'b', 'c'], 100).map(item => item.exerciseId)).toEqual(['a', 'b']);
        expect(history).toEqual(original);
    });

    it('returns no suggestions without usable evidence or a finite clock', () => {
        expect(studyRecommendations([], ['a'], 0)).toEqual([]);
        expect(studyRecommendations([entry('x', 'a', 0, '')], ['a'], 0)).toEqual([]);
        expect(studyRecommendations([entry('x', 'a', 0, 'Difícil')], ['a'], Number.NaN)).toEqual([]);
    });
    it('cites the remaining latest evidence after a history entry is removed', () => {
        const older = entry('older', 'a', 10, 'Difícil');
        const latest = entry('latest', 'a', 20, 'Dominado');

        expect(studyRecommendations([older, latest], ['a'], 20)[0]?.entryId).toBe('latest');
        expect(studyRecommendations([older], ['a'], 20)[0]?.entryId).toBe('older');
        expect(studyRecommendations([older], ['a'], 20)[0]?.intervalDays).toBe(1);
    });
});
