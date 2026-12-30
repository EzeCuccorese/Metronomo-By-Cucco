import { isExercise, migrateExercise, type Exercise } from './exercise';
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
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || !Array.isArray(parsed.exercises)) throw Error('Respaldo inválido');
    const exercises: unknown[] = [];
    for (const entry of parsed.exercises) {
        const migrated = migrateExercise(entry);
        if (!migrated) throw Error('Respaldo inválido');
        exercises.push(migrated);
    }
    const data: unknown = { ...parsed, exercises };
    if (!isArchive(data)) throw Error('Respaldo inválido');
    const cursor = data.cursor;
    if (cursor && !data.routines.find(plan => plan.id === cursor.id)?.blocks[cursor.index]) throw Error('Bloque inválido');
    return data;
}

function canonicalValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicalValue);
    if (!isPlainObject(value)) return value;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
        const entry = value[key];
        if (entry !== undefined) sorted[key] = canonicalValue(entry);
    }
    return sorted;
}

// Ignore generated version labels, object key order and time counters when identifying the same item on two devices.
function identity(item: Item) {
    const id = item.id.replace(/(~[0-9]+)+$/, '');
    const title = item.title?.replace(/( · versión [0-9]+)+$/, '');
    const normalized = isExercise(item) ? migrateExercise(item) ?? item : item;
    return JSON.stringify(canonicalValue({ ...normalized, id, title, elapsedMs: undefined, playingMs: undefined }));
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

function logContentKey(entry: LogEntry): string {
    const { id: _id, ...content } = entry;
    return JSON.stringify(canonicalValue(content));
}

function contentHash(serialized: string): string {
    let hash = 2166136261;
    for (let index = 0; index < serialized.length; index++) {
        hash = Math.imul(hash ^ serialized.charCodeAt(index), 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

function conflictId(entry: LogEntry, contentKey: string): string {
    return `${entry.id}~conflict-${contentHash(contentKey)}`;
}

function conflictBaseId(entry: LogEntry, contentKey: string): string | undefined {
    const suffix = `~conflict-${contentHash(contentKey)}`;
    if (entry.id.endsWith(suffix)) return entry.id.slice(0, -suffix.length);
    const collisionSuffix = suffix + '-';
    const marker = entry.id.lastIndexOf(collisionSuffix);
    if (marker < 0) return undefined;
    const collision = entry.id.slice(marker + collisionSuffix.length);
    return /^(?:[2-9]|[1-9][0-9]+)$/.test(collision) ? entry.id.slice(0, marker) : undefined;
}

function combineHistory(local: LogEntry[], incoming: LogEntry[]) {
    const entries: LogEntry[] = [];
    const byId = new Map<string, Map<string, LogEntry>>();
    const variantsByBaseId = new Map<string, Set<string>>();
    const add = (entry: LogEntry, key: string) => {
        let versions = byId.get(entry.id);
        if (!versions) {
            versions = new Map();
            byId.set(entry.id, versions);
        }
        versions.set(key, entry);
        entries.push(entry);
    };
    const hasConflictVariant = (entry: LogEntry, key: string) => {
        if (variantsByBaseId.get(conflictId(entry, key))?.has(key)) return true;
        const baseId = conflictBaseId(entry, key);
        return baseId !== undefined && byId.get(baseId)?.has(key);
    };
    let conflicts = 0;
    const addUniqueConflict = (entry: LogEntry, key: string) => {
        const baseId = conflictId(entry, key);
        let variantId = baseId;
        let suffix = 2;
        while (byId.get(variantId)?.size && !byId.get(variantId)?.has(key)) {
            variantId = `${baseId}-${suffix++}`;
        }
        if (!byId.get(variantId)?.has(key)) {
            add({ ...entry, id: variantId }, key);
            const variants = variantsByBaseId.get(baseId) ?? new Set<string>();
            variants.add(key);
            variantsByBaseId.set(baseId, variants);
            conflicts++;
        }
    };
    for (const entry of local) {
        const key = logContentKey(entry);
        if (byId.get(entry.id)?.has(key)) continue;
        if (byId.has(entry.id)) addUniqueConflict(entry, key);
        else add(entry, key);
    }
    for (const entry of incoming) {
        const key = logContentKey(entry);
        if (byId.get(entry.id)?.has(key) || hasConflictVariant(entry, key)) continue;
        if (byId.has(entry.id)) addUniqueConflict(entry, key);
        else add(entry, key);
    }
    const items = entries.sort((first, second) => second.date - first.date || (first.id < second.id ? -1 : first.id > second.id ? 1 : 0));
    return { items, conflicts };
}

export function mergeArchive(local: Archive, incoming: Archive) {
    const exercises = combine(local.exercises, incoming.exercises);
    const songs = combine(local.songs, incoming.songs);
    const routines = combine(local.routines, incoming.routines.map(plan => ({
        ...plan, blocks: plan.blocks.map(b => ({ ...b, exercise: b.exercise && exercises.resolve(b.exercise) })),
    })));
    const logs = combineHistory(local.history, incoming.history.map(log => ({ ...log, exercise: exercises.resolve(log.exercise) })));
    const resume = incoming.cursor && { ...incoming.cursor, id: routines.resolve(incoming.cursor.id) };
    const archive: Archive = {
        version: 1, exercises: exercises.items, songs: songs.items, routines: routines.items,
        history: logs.items, cursor: local.cursor ?? resume,
    };
    const songIds = Object.fromEntries(incoming.songs.map(song => [song.id, songs.resolve(song.id)]));
    return { archive, conflicts: exercises.conflicts + songs.conflicts + routines.conflicts + logs.conflicts, resume, songIds };
}
