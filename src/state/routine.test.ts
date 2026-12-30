import { describe, expect, it } from 'vitest';
import { isLogEntry, isSessionSnapshot, sanitizeLogHistory, type LogEntry } from './routine';

const legacy: LogEntry = {
    id: 'entry-1', exercise: 'exercise-1', date: 1, bpm: 80, notes: 'nota anterior', result: 'bien',
};

describe('session history validation', () => {
    it('keeps legacy log entries valid without session data', () => {
        expect(isLogEntry(legacy)).toBe(true);
    });

    it('accepts measured sessions whose elapsed time is a valid interval union', () => {
        const session = { title: 'Arpegios', focusMs: 1200, playingMs: 900, elapsedMs: 1500 };
        expect(isSessionSnapshot(session)).toBe(true);
        expect(isLogEntry({ ...legacy, session })).toBe(true);
    });

    it.each([
        { title: 'x', focusMs: -1, playingMs: 0, elapsedMs: 0 },
        { title: 'x', focusMs: Number.NaN, playingMs: 0, elapsedMs: 0 },
        { title: 'x', focusMs: Number.POSITIVE_INFINITY, playingMs: 0, elapsedMs: 0 },
        { title: 'x', focusMs: 0, playingMs: 0, elapsedMs: -0.0005 },
        { title: 'x', focusMs: 10, playingMs: 8, elapsedMs: 9 },
        { title: 'x', focusMs: 10, playingMs: 8, elapsedMs: 19 },
    ])('rejects invalid session data: %o', session => {
        expect(isSessionSnapshot(session)).toBe(false);
        expect(isLogEntry({ ...legacy, session })).toBe(false);
    });
});

describe('log history repair', () => {
    it('keeps valid entries when an adjacent stored entry is invalid', () => {
        const valid = { ...legacy, id: 'kept' };
        expect(sanitizeLogHistory([valid, { ...legacy, session: { title: 'bad', focusMs: -1, playingMs: 0, elapsedMs: 0 } }]))
            .toEqual([valid]);
    });

    it('does not interpret a non-array history as an empty repair', () => {
        expect(sanitizeLogHistory({ entry: legacy })).toBeUndefined();
    });
});
