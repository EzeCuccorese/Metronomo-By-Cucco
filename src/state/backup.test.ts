import { describe, expect, it } from 'vitest';
import { mergeArchive, parseArchive, type Archive } from './backup';
import type { LogEntry } from './routine';
import type { Exercise } from './exercise';
import { CHANNEL_IDS } from '../audio/instrumentChannels';
import { getBasePattern } from '../rhythms/patternLibrary';

const empty: Archive = { version: 1, exercises: [], routines: [], history: [], songs: [], cursor: null };

function log(id: string, changes: Partial<LogEntry> = {}): LogEntry {
    return { id, exercise: 'exercise-1', date: 100, bpm: 80, notes: 'nota', result: 'bien', ...changes };
}

function exercise(id: string, title: string): Exercise {
    return {
        id, title, notes: '', comfortable: 80, minutes: 15,
        pattern: getBasePattern('zamba')!, bpm: 80,
        trainer: { active: false, startBpm: 60, targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        silence: { active: false, chance: 0.3 },
        formas: { enabled: false, genre: 'Zamba', introBars: 8 },
        harmony: { rootKey: 'C', mode: 'major', octave: 4, volume: 0.3, style: 'pad', sevenths: false, sequence: [] },
        channels: CHANNEL_IDS.map(channelId => ({ id: channelId, name: channelId, volume: 0.8, pan: 0, isMuted: false })),
        solo: [], elapsedMs: 0, playingMs: 0,
    };
}

describe('history backup merge', () => {
    it('keeps different IDs with identical content and sorts newest first then by ID', () => {
        const result = mergeArchive(empty, { ...empty, history: [log('z', { date: 100 }), log('a', { date: 100 }), log('old', { date: 1 })] });
        expect(result.archive.history.map(entry => entry.id)).toEqual(['a', 'z', 'old']);
    });

    it('imports the same ID idempotently and preserves legacy fields', () => {
        const legacy = log('legacy', { notes: 'texto histórico' });
        const one = mergeArchive(empty, { ...empty, history: [legacy] }).archive;
        const two = mergeArchive(one, { ...empty, history: [legacy] }).archive;
        expect(two.history).toEqual([legacy]);
    });

    it('preserves both conflicting contents in either repeated merge direction', () => {
        const original = { ...empty, history: [log('session', { notes: 'A' })] };
        const other = { ...empty, history: [log('session', { notes: 'B' })] };
        const b = mergeArchive(original, other);
        expect(b.conflicts).toBe(1);
        expect(b.archive.history).toHaveLength(2);
        const otherAfterB = mergeArchive(other, b.archive);
        expect(otherAfterB.archive.history).toHaveLength(2);
        expect(otherAfterB.archive.history.map(entry => entry.notes).sort()).toEqual(['A', 'B']);
        const originalAfterOther = mergeArchive(original, otherAfterB.archive);
        expect(originalAfterOther.archive.history).toHaveLength(2);
        expect(originalAfterOther.archive.history.map(entry => entry.notes).sort()).toEqual(['A', 'B']);
        const repeated = mergeArchive(otherAfterB.archive, b.archive);
        expect(repeated.archive.history).toHaveLength(2);
        expect(repeated.archive.history.map(entry => entry.notes).sort()).toEqual(['A', 'B']);
    });

    it('keeps conflicting local entries when the incoming archive is empty', () => {
        const local = { ...empty, history: [log('same', { notes: 'A' }), log('same', { notes: 'B' })] };
        const result = mergeArchive(local, empty);
        expect(result.archive.history).toHaveLength(2);
        expect(result.archive.history.map(entry => entry.notes).sort()).toEqual(['A', 'B']);
        expect(new Set(result.archive.history.map(entry => entry.id)).size).toBe(2);
    });

    it('handles a large batch of independent IDs without scanning the full history per entry', () => {
        const history = Array.from({ length: 10_000 }, (_, index) => log(`session-${index}`, { date: index }));
        const result = mergeArchive(empty, { ...empty, history });
        expect(result.archive.history).toHaveLength(history.length);
        expect(new Set(result.archive.history.map(entry => entry.id)).size).toBe(history.length);
    });

    it('does not treat a legitimate suffix ID as a generated conflict', () => {
        const incoming = { ...empty, history: [log('session'), log('session~2', { notes: 'otro evento' })] };
        const result = mergeArchive(empty, incoming);
        expect(result.archive.history.map(entry => entry.id)).toEqual(['session', 'session~2']);
        expect(result.conflicts).toBe(0);
    });

    it('remaps exercise references while retaining a deleted exercise title and session metrics', () => {
        const snapshot = { title: 'Título histórico', focusMs: 100, playingMs: 80, elapsedMs: 120 };
        const local = { ...empty, exercises: [exercise('exercise-1', 'Local')], history: [log('local', { exercise: 'exercise-1' })] };
        const incoming = { ...empty, exercises: [exercise('exercise-1', 'Importado')], history: [log('imported', { exercise: 'exercise-1', session: snapshot })] };
        const result = mergeArchive(local, incoming);
        expect(result.archive.history.find(entry => entry.id === 'imported')).toMatchObject({
            exercise: 'exercise-1~2', session: snapshot,
        });
        const deleted = mergeArchive(empty, { ...empty, history: [log('deleted', { exercise: 'missing', session: snapshot })] });
        expect(deleted.archive.history[0]).toMatchObject({ exercise: 'missing', session: snapshot });
    });

    it('round-trips legacy v1 and rejects invalid session metrics before merge', () => {
        const legacy = log('legacy');
        expect(parseArchive(JSON.stringify({ ...empty, history: [legacy] })).history).toEqual([legacy]);
        const invalid = { ...empty, history: [log('bad', { session: { title: 'x', focusMs: 100, playingMs: 100, elapsedMs: 10 } })] };
        expect(() => parseArchive(JSON.stringify(invalid))).toThrow('Respaldo inválido');
    });
});
