import { useEffect, useState } from 'react';
import { arrange, isSong, type Song } from '../theory/setlist';
import { isNumber, isPlainObject, isString } from '../state/storage';
import { usePersistentState } from './usePersistentState';
import type { ExerciseLibrary } from './useExercises';
import type { Transport } from './useRoutines';

export function useSetlist(library: ExerciseLibrary, transport: Transport, prepare: (song: Song) => void) {
    const [songs, setSongs] = usePersistentState<Song[]>('songs.v1', [], (v): v is Song[] => Array.isArray(v) && v.every(isSong));
    const [selection, select] = usePersistentState('songs.selection', { id: '', loop: -1 },
        (v): v is { id: string; loop: number } => isPlainObject(v) && isString(v.id) && isNumber(v.loop) && Number.isInteger(v.loop));
    const [restart, cue] = useState(0);
    const { start } = transport;
    useEffect(() => { if (restart) void start(); }, [restart, start]);
    const active = songs.find(song => song.id === selection.id && !library.active &&
        library.harmony.settings.style.startsWith('band_') && library.harmony.settings.sequence[0]?.id === song.id + '-0');

    function load(song: Song, loop = -1) {
        const { rootKey, sequence } = arrange(song.chart, song.shift, loop);
        transport.stop();
        library.finish();
        const keepTempo = active?.id === song.id && active.bpm === song.bpm;
        prepare(keepTempo ? { ...song, bpm: library.bpm } : song);
        library.harmony.restore({ ...library.harmony.settings, rootKey,
            sequence: sequence.map((step, i) => ({ ...step, id: song.id + '-' + i })),
            style: song.rhythm === 'zamba' ? 'band_zamba' : 'band_bossa' });
        select({ id: song.id, loop });
        if (transport.isPlaying) cue(n => n + 1);
    }

    function save(song: Song, loop = -1) {
        setSongs(list => list.some(item => item.id === song.id)
            ? list.map(item => item.id === song.id ? song : item) : [...list, song]);
        load(song, loop);
    }

    return { songs, setSongs, active, loop: selection.loop, load, save };
}
export type Setlist = ReturnType<typeof useSetlist>;
