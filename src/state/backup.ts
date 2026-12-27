import { isExercise, type Exercise } from './exercise';
import { isCursor, isLogEntry, isRoutine, type Cursor, type LogEntry, type Routine } from './routine';
import { isPlainObject } from './storage';
import { isSong, type Song } from '../theory/setlist';

export interface Archive {
    version: 1;
    exercises: Exercise[];
    routines: Routine[];
    history: LogEntry[];
    songs: Song[];
    cursor: Cursor | null;
}

type Item = { id: string; title?: string };

function valid<T extends Item>(items: unknown, check: (item: unknown) => item is T): items is T[] {
    return Array.isArray(items) && items.every(check) && items.every(item => item.id) &&
        new Set(items.map(item => item.id)).size === items.length;
}

function isArchive(v: unknown): v is Archive {
    return isPlainObject(v) && v.version === 1 && valid(v.exercises, isExercise) && valid(v.routines, isRoutine) &&
        valid(v.history, isLogEntry) && valid(v.songs, isSong) && isCursor(v.cursor);
}

export function parseArchive(raw: string): Archive {
    const data: unknown = JSON.parse(raw);
    if (!isArchive(data)) throw Error('Respaldo inválido');
    const cursor = data.cursor;
    if (cursor && !data.routines.find(plan => plan.id === cursor.id)?.blocks[cursor.index]) throw Error('Bloque inválido');
    return data;
}

// Ignore generated version labels and time counters when identifying the same exercise on two devices.
function identity(item: Item) {
    const id = item.id.replace(/(~[0-9]+)+$/, '');
    const title = item.title?.replace(/( · versión [0-9]+)+$/, '');
    return JSON.stringify({ ...item, id, title, elapsedMs: undefined, playingMs: undefined });
}

function reconcile<T extends Item>(a: T, b: T): T {
    if (!('elapsedMs' in a)) return a;
    const first = a as unknown as Exercise;
    const second = b as unknown as Exercise;
    return { ...a, elapsedMs: Math.max(first.elapsedMs, second.elapsedMs), playingMs: Math.max(first.playingMs, second.playingMs) };
}

function combine<T extends Item>(local: T[], incoming: T[]) {
    const items = new Map(local.map(item => [item.id, item]));
    const ids = new Map<string, string>();
    const known = new Map(local.map(item => [identity(item), item.id]));
    let conflicts = 0;
    for (const item of incoming) {
        const key = identity(item);
        const match = items.get(known.get(key) ?? '');
        let copy = match ? reconcile(match, item) : item;
        if (!match && items.has(item.id)) {
            conflicts++;
            let n = 2;
            while (items.has(item.id + '~' + n)) n++;
            copy = { ...item, id: item.id + '~' + n };
            if (item.title) copy.title = item.title + ' · versión ' + n;
        }
        ids.set(item.id, copy.id);
        known.set(key, copy.id);
        items.set(copy.id, copy);
    }
    return { items: [...items.values()], resolve: (id: string) => ids.get(id) ?? id, conflicts };
}

export function mergeArchive(local: Archive, incoming: Archive) {
    const exercises = combine(local.exercises, incoming.exercises);
    const songs = combine(local.songs, incoming.songs);
    const routines = combine(local.routines, incoming.routines.map(plan => ({
        ...plan, blocks: plan.blocks.map(b => ({ ...b, exercise: b.exercise && exercises.resolve(b.exercise) })),
    })));
    const logs = combine(local.history, incoming.history.map(log => ({ ...log, exercise: exercises.resolve(log.exercise) })));
    const resume = incoming.cursor && { ...incoming.cursor, id: routines.resolve(incoming.cursor.id) };
    const archive: Archive = {
        version: 1, exercises: exercises.items, songs: songs.items, routines: routines.items,
        history: logs.items.sort((a,b) => b.date - a.date), cursor: local.cursor ?? resume,
    };
    return { archive, conflicts: exercises.conflicts + songs.conflicts + routines.conflicts + logs.conflicts, resume };
}
