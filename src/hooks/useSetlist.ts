import { useEffect, useState } from 'react';
import { arrange, isBarRange, isSong, isTempoRamp, type BarRange, type Song } from '../theory/setlist';
import { isNumber, isPlainObject, isString } from '../state/storage';
import { usePersistentState } from './usePersistentState';
import type { ExerciseLibrary } from './useExercises';
import type { Transport } from './useRoutines';

function sanitizeSongs(value: unknown): Song[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const songs: Song[] = [];
    for (const song of value) {
        if (isSong(song)) songs.push(song);
        else if (isPlainObject(song) && 'tempoRamp' in song && !isValidSongRamp(song)) {
            const { tempoRamp: _invalidRamp, ...withoutRamp } = song;
            if (isSong(withoutRamp)) songs.push(withoutRamp);
        }
    }
    return songs;
}

function isValidSongRamp(song: Record<string, unknown>) {
    if (!isTempoRamp(song.tempoRamp)) return false;
    return song.tempoRamp.mode !== 'resistance_loop' ||
        (isNumber(song.bpm) && song.tempoRamp.targetBpm > song.bpm);
}

export function useSetlist(library: ExerciseLibrary, transport: Transport, prepare: (song: Song) => void) {
    const [songs, setSongs] = usePersistentState<Song[]>('songs.v1', [], { sanitize: sanitizeSongs });
    const [selection, select] = usePersistentState('songs.selection', { id: '', loop: -1, range: undefined as BarRange | undefined },
        (v): v is { id: string; loop: number; range?: BarRange } => isPlainObject(v) && isString(v.id) &&
            isNumber(v.loop) && Number.isInteger(v.loop) &&
            (v.range === undefined || (v.loop === -1 && isBarRange(v.range))));
    const [restart, cue] = useState(0);
    const { start } = transport;
    useEffect(() => { if (restart) void start(); }, [restart, start]);
    const firstBar = selection.range ? selection.range.start - 1 : 0;
    const active = songs.find(song => song.id === selection.id && !library.active &&
        library.harmony.settings.style.startsWith('band_') && library.harmony.settings.sequence[0]?.id === `${song.id}-${firstBar}`);

    function load(song: Song, loop = -1, range?: BarRange) {
        const { rootKey, sequence } = arrange(song.chart, song.shift, loop, range);
        const wasPlaying = transport.isPlaying;
        transport.stop();
        library.finish();
        const keepTempo = !song.tempoRamp && active?.id === song.id && active.bpm === song.bpm;
        prepare(keepTempo ? { ...song, bpm: library.bpm } : song);
        library.harmony.restore({ ...library.harmony.settings, rootKey,
            sequence: sequence.map((step, i) => ({ ...step, id: `${song.id}-${(range ? range.start - 1 : 0) + i}` })),
            style: song.rhythm === 'zamba' ? 'band_zamba' : 'band_bossa' });
        select({ id: song.id, loop, range });
        if (wasPlaying) cue(n => n + 1);
    }

    function save(song: Song, loop?: number, range?: BarRange) {
        const selectedSong = songs.find(item => item.id === selection.id);
        const sameChart = selectedSong?.id === song.id && selectedSong.chart === song.chart;
        const nextLoop = loop ?? (sameChart ? selection.loop : -1);
        let nextRange = range ?? (loop === undefined && sameChart ? selection.range : undefined);
        try {
            arrange(song.chart, song.shift, nextLoop, nextRange);
        } catch (error) {
            if (range !== undefined || nextRange === undefined) throw error;
            nextRange = undefined;
            arrange(song.chart, song.shift, nextLoop);
        }
        setSongs(list => list.some(item => item.id === song.id)
            ? list.map(item => item.id === song.id ? song : item) : [...list, song]);
        load(song, nextLoop, nextRange);
    }

    function moveSong(id: string, offset: -1 | 1) {
        setSongs(current => {
            const matches = current.reduce<number[]>((indices, song, index) => {
                if (song.id === id) indices.push(index);
                return indices;
            }, []);
            if (matches.length !== 1) return current;
            const index = matches[0];
            const destination = index + offset;
            if (destination < 0 || destination >= current.length) return current;
            const reordered = [...current];
            [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
            return reordered;
        });
    }

    return { songs, setSongs, active, loop: selection.loop, range: selection.range, load, save, moveSong };
}
export type Setlist = ReturnType<typeof useSetlist>;
