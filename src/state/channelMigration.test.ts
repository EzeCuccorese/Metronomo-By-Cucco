import { describe, expect, it } from 'vitest';
import { CHANNEL_IDS } from '../audio/instrumentChannels';
import { getBasePattern } from '../rhythms/patternLibrary';
import { mergeArchive, parseArchive, type Archive } from './backup';
import {
    DEFAULT_BASS_CHANNEL,
    LEGACY_CHANNEL_IDS,
    migrateChannelsAndSolo,
    type ChannelState,
} from './channelMigration';
import { isExercise, migrateExercise, readExercises, type Exercise } from './exercise';
import { circle } from './routine';

const zamba = getBasePattern('zamba')!;

function legacyChannels(synthOverrides: Partial<ChannelState> = {}): ChannelState[] {
    return LEGACY_CHANNEL_IDS.map(id => {
        if (id === 'synth') {
            return { id: 'synth', name: 'TECLADO', volume: 0.45, pan: -0.25, isMuted: true, ...synthOverrides };
        }
        return { id, name: id.toUpperCase(), volume: 0.8, pan: 0, isMuted: false };
    });
}

function makeLegacyExercise(
    style: 'band_zamba' | 'band_bossa' | 'pad' | 'piano',
    solo: string[] = [],
    synthOverrides: Partial<ChannelState> = {},
    overrides: Record<string, unknown> = {},
): Record<string, unknown> {
    return {
        id: 'ex-1',
        title: 'Zamba de prueba',
        notes: 'Notas originales',
        comfortable: 72,
        minutes: 15,
        pattern: zamba,
        bpm: 66,
        trainer: { active: false, startBpm: 60, targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        silence: { active: false, chance: 0.3 },
        formas: { enabled: false, genre: 'Zamba', introBars: 8 },
        harmony: {
            rootKey: 'A',
            mode: 'minor',
            octave: 4,
            volume: 0.3,
            style,
            sevenths: false,
            sequence: [],
        },
        channels: legacyChannels(synthOverrides),
        solo,
        elapsedMs: 10000,
        playingMs: 6000,
        ...overrides,
    };
}

function makeArchive(exercises: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        version: 1,
        exercises,
        routines: [],
        history: [],
        songs: [],
        cursor: null,
        ...extra,
    };
}

describe('channelMigration', () => {
    it.each(['band_zamba', 'band_bossa'] as const)(
        'migrates a 9-channel %s exercise so bass inherits synth volume/pan/mute/solo without mutating input',
        (style) => {
            const raw = makeLegacyExercise(style, ['synth', 'piano'], { volume: 0.35, pan: -0.4, isMuted: true });
            const snapshot = JSON.stringify(raw);

            const migrated = migrateExercise(raw);
            expect(JSON.stringify(raw)).toBe(snapshot);
            expect(migrated).toBeDefined();
            expect(isExercise(migrated)).toBe(true);
            expect(migrated!.channels.map(c => c.id)).toEqual([...CHANNEL_IDS]);

            const bass = migrated!.channels.find(c => c.id === 'bass')!;
            const synth = migrated!.channels.find(c => c.id === 'synth')!;
            expect(bass).toEqual({ id: 'bass', name: 'BAJO', volume: 0.35, pan: -0.4, isMuted: true });
            expect(synth).toEqual({ id: 'synth', name: 'TECLADO', volume: 0.35, pan: -0.4, isMuted: true });
            expect(migrated!.solo).toEqual(['bass', 'piano']);
        },
    );

    it.each(['pad', 'piano'] as const)(
        'migrates a 9-channel non-band (%s) exercise with default bass while keeping synth and solo',
        (style) => {
            const raw = makeLegacyExercise(style, ['synth', 'piano'], { volume: 0.35, pan: -0.4, isMuted: true });
            const migrated = migrateExercise(raw);

            expect(migrated).toBeDefined();
            expect(isExercise(migrated)).toBe(true);
            expect(migrated!.channels.find(c => c.id === 'bass')).toEqual(DEFAULT_BASS_CHANNEL);
            expect(migrated!.channels.find(c => c.id === 'synth')).toEqual({
                id: 'synth', name: 'TECLADO', volume: 0.35, pan: -0.4, isMuted: true,
            });
            expect(migrated!.solo).toEqual(['synth', 'piano']);
        },
    );

    it('canonicalizes an already-10-channel exercise without overwriting bass from synth', () => {
        const base = migrateExercise(makeLegacyExercise('band_zamba', ['piano', 'synth']))!;
        const reversed: Exercise = {
            ...base,
            channels: [...base.channels].reverse().map(c =>
                c.id === 'bass' ? { ...c, volume: 0.6, pan: 0.1, isMuted: false } :
                c.id === 'synth' ? { ...c, volume: 0.2, pan: -0.5, isMuted: true } : c,
            ),
            solo: ['piano', 'bass'],
        };

        const canonical = migrateExercise(reversed)!;
        expect(canonical.channels.map(c => c.id)).toEqual([...CHANNEL_IDS]);
        expect(canonical.channels.find(c => c.id === 'bass')).toMatchObject({ volume: 0.6, pan: 0.1, isMuted: false });
        expect(canonical.channels.find(c => c.id === 'synth')).toMatchObject({ volume: 0.2, pan: -0.5, isMuted: true });
        expect(canonical.solo).toEqual(['bass', 'piano']);
    });

    it('rejects damaged, duplicate, unknown or incomplete channel lists and invalid solo', () => {
        const valid9 = legacyChannels();
        expect(migrateChannelsAndSolo(valid9.slice(0, 8), [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo([...valid9.slice(0, 8), { ...DEFAULT_BASS_CHANNEL }], [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo([...valid9, valid9[0]], [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo([...valid9.slice(0, 8), { id: 'ghost', name: 'G', volume: 1, pan: 0, isMuted: false }], [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo([...valid9, DEFAULT_BASS_CHANNEL, { id: 'extra', name: 'X', volume: 1, pan: 0, isMuted: false }], [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9.map((c, i) => i === 0 ? { ...c, volume: NaN } : c), [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9.map((c, i) => i === 0 ? { ...c, volume: 2 } : c), [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9.map((c, i) => i === 0 ? { ...c, pan: -1.5 } : c), [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9.map((c, i) => i === 0 ? { ...c, isMuted: 'no' } : c), [], 'pad')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9, ['bass'], 'band_zamba')).toBeUndefined();
        expect(migrateChannelsAndSolo(valid9, ['ghost'], 'band_zamba')).toBeUndefined();
    });

    it('readExercises migrates legacy 9-channel entries and isolates corrupt ones without losing valid ones', () => {
        const band = makeLegacyExercise('band_zamba', ['synth'], { volume: 0.5, isMuted: true }, { id: 'band-1' });
        const pad = makeLegacyExercise('pad', [], { volume: 0.7, isMuted: false }, { id: 'pad-1' });
        const corrupt = makeLegacyExercise('pad', [], {}, { id: 'bad-1', channels: legacyChannels().slice(0, 8) });

        const list = readExercises([band, corrupt, pad]);
        expect(list).toHaveLength(2);
        expect(list!.map(e => e.id)).toEqual(['band-1', 'pad-1']);
        expect(list![0].channels.find(c => c.id === 'bass')).toMatchObject({ volume: 0.5, isMuted: true });
        expect(list![0].solo).toEqual(['bass']);
        expect(list![1].channels.find(c => c.id === 'bass')).toEqual(DEFAULT_BASS_CHANNEL);
    });
});

describe('backup 9-to-10 channel compatibility', () => {
    it('round-trips ramped songs and continues to accept old songs without ramp metadata', () => {
        const oldSong = { id: 'old-song', title: 'Tema anterior', chart: 'A | Am', rhythm: 'zamba', bpm: 72, shift: 0 };
        const rampedSong = { ...oldSong, id: 'ramped-song', tempoRamp: {
            targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'resistance_loop',
        } };
        const archive = parseArchive(JSON.stringify(makeArchive([], { songs: [oldSong, rampedSong] })));
        expect(archive.songs).toEqual([oldSong, rampedSong]);
        expect(mergeArchive(archive, archive).archive.songs).toEqual([oldSong, rampedSong]);
    });

    it('parses a 9-channel backup, reconciles counters on re-import, and keeps zero duplicates', () => {
        const rawExercise = makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true });
        const legacyJson = JSON.stringify(makeArchive([rawExercise]));

        const firstImport = parseArchive(legacyJson);
        expect(firstImport.exercises).toHaveLength(1);
        expect(firstImport.exercises[0].channels).toHaveLength(CHANNEL_IDS.length);
        expect(firstImport.exercises[0].solo).toEqual(['bass']);

        const empty: Archive = { version: 1, exercises: [], routines: [], history: [], songs: [], cursor: null };
        const afterFirst = mergeArchive(empty, firstImport);
        expect(afterFirst.conflicts).toBe(0);
        expect(afterFirst.archive.exercises).toHaveLength(1);

        // Re-importing the exact same 9-channel backup produces no duplicates or conflicts.
        const secondImport = parseArchive(legacyJson);
        const afterSecond = mergeArchive(afterFirst.archive, secondImport);
        expect(afterSecond.conflicts).toBe(0);
        expect(afterSecond.archive.exercises).toHaveLength(1);

        // Re-importing with higher counters merges counters cleanly without creating a conflict.
        const laterJson = JSON.stringify(makeArchive([
            makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true }, { elapsedMs: 25000, playingMs: 18000 }),
        ]));
        const afterLater = mergeArchive(afterSecond.archive, parseArchive(laterJson));
        expect(afterLater.conflicts).toBe(0);
        expect(afterLater.archive.exercises).toHaveLength(1);
        expect(afterLater.archive.exercises[0]).toMatchObject({ elapsedMs: 25000, playingMs: 18000 });
    });

    it('keeps both versions and remaps routines/history when a 9-channel backup conflicts with local edits', () => {
        const localEx = migrateExercise(makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true }))!;
        const local: Archive = {
            version: 1,
            exercises: [{ ...localEx, notes: 'Editado local' }],
            routines: [{ id: 'r-1', title: 'R', days: [1], blocks: circle(localEx.id, 1) }],
            history: [{ id: 'h-1', exercise: localEx.id, notes: 'local', date: 10, bpm: 70, result: 'ok' }],
            songs: [],
            cursor: null,
        };
        const incomingRaw = JSON.stringify(makeArchive(
            [makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true }, { notes: 'Remoto 9ch' })],
            {
                routines: [{ id: 'r-1', title: 'R', days: [1], blocks: circle('ex-1', 1) }],
                history: [{ id: 'h-1', exercise: 'ex-1', notes: 'remote', date: 20, bpm: 72, result: 'ok' }],
            },
        ));

        const merged = mergeArchive(local, parseArchive(incomingRaw));
        expect(merged.conflicts).toBe(3);
        expect(merged.archive.exercises).toHaveLength(2);
        expect(merged.archive.exercises[1].id).toBe('ex-1~2');
        expect(merged.archive.exercises[1].channels.find(c => c.id === 'bass')).toMatchObject({ volume: 0.4, pan: -0.2, isMuted: true });
        expect(merged.archive.routines[1].blocks[0].exercise).toBe('ex-1~2');
        expect(merged.archive.history[0].exercise).toBe('ex-1~2');
    });

    it('rejects corrupted 9-channel or 10-channel backups', () => {
        const bad8 = makeArchive([makeLegacyExercise('pad', [], {}, { channels: legacyChannels().slice(0, 8) })]);
        expect(() => parseArchive(JSON.stringify(bad8))).toThrow();

        const badSolo = makeArchive([makeLegacyExercise('band_zamba', ['bass'])]);
        expect(() => parseArchive(JSON.stringify(badSolo))).toThrow();

        const badVol = makeArchive([makeLegacyExercise('pad', [], { volume: 5 })]);
        expect(() => parseArchive(JSON.stringify(badVol))).toThrow();
    });

    it('ignores top-level and nested object key order while preserving array order and content differences', () => {
        const reverseKeys = (v: unknown): unknown => {
            if (Array.isArray(v)) return v.map(reverseKeys);
            if (typeof v !== 'object' || v === null) return v;
            const entries = Object.entries(v as Record<string, unknown>).reverse();
            return Object.fromEntries(entries.map(([k, val]) => [k, reverseKeys(val)]));
        };
        const sequence = [
            { id: 'c1', degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 },
            { id: 'c2', degree: 'V', notes: ['G3', 'B3', 'D4'], durationUnits: 2 },
        ];
        const rawExercise = makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true });
        (rawExercise.harmony as Record<string, unknown>).sequence = sequence;

        const first = parseArchive(JSON.stringify(makeArchive([rawExercise])));
        const reordered = parseArchive(JSON.stringify(makeArchive([reverseKeys(rawExercise)])));
        const mergedSame = mergeArchive(first, reordered);
        expect(mergedSame.conflicts).toBe(0);
        expect(mergedSame.archive.exercises).toHaveLength(1);

        // Positive control: swapping array order in harmony.sequence must still detect a conflict.
        const swappedSequence = makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true });
        (swappedSequence.harmony as Record<string, unknown>).sequence = [sequence[1], sequence[0]];
        const mergedSwapped = mergeArchive(first, parseArchive(JSON.stringify(makeArchive([swappedSequence]))));
        expect(mergedSwapped.conflicts).toBe(1);
        expect(mergedSwapped.archive.exercises).toHaveLength(2);

        // Positive control: legitimate content change must still detect a conflict.
        const changedNotes = makeLegacyExercise('band_zamba', ['synth'], { volume: 0.4, pan: -0.2, isMuted: true }, { notes: 'Cambio real' });
        (changedNotes.harmony as Record<string, unknown>).sequence = sequence;
        const mergedChanged = mergeArchive(first, parseArchive(JSON.stringify(makeArchive([changedNotes]))));
        expect(mergedChanged.conflicts).toBe(1);
        expect(mergedChanged.archive.exercises).toHaveLength(2);
    });
});
