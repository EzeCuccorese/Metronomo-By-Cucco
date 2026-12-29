import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSetlist } from './useSetlist';
import { STORAGE_PREFIX } from '../state/storage';
import type { Song, arrange } from '../theory/setlist';

const songPdfMock = vi.hoisted(() => ({
    get: vi.fn(async () => undefined),
    remove: vi.fn(async () => {}),
    restore: vi.fn(async () => 0),
}));
vi.mock('../state/songAttachments', () => ({
    getSongPdf: songPdfMock.get,
    removeSongPdf: songPdfMock.remove,
    restoreSongPdfs: songPdfMock.restore,
}));

const song: Song = { id: 'one', title: 'Tema uno', chart: 'A | Am Dm | 2\nB | C G | 1', rhythm: 'zamba', bpm: 88, shift: 0 };
const second: Song = { ...song, id: 'two', title: 'Tema dos', bpm: 104 };
const arrangedSong: Song = {
    id: 'arranged',
    title: 'Tema arreglado',
    chart: 'Intro | C | 1 | intro\nA | Dm | 2\nFinal1 | G | 1 | primera\nFinal2 | Am | 1 | segunda\nCoda | C | 1 | coda',
    rhythm: 'zamba',
    bpm: 88,
    shift: 0,
};

function setup(playing = false, activeMarker?: string) {
    const transport = { isPlaying: playing, stop: vi.fn(() => { transport.isPlaying = false; }), start: vi.fn(async () => {}) };
    const harmony = { settings: { style: 'band_zamba', sequence: (activeMarker ? [{ id: activeMarker }] : []) as (ReturnType<typeof arrange>['sequence'][number] & { id?: string })[], rootKey: 'C' }, restore: vi.fn((next: typeof harmony.settings) => { harmony.settings = next; }) };
    const library = { active: null, bpm: 92, finish: vi.fn(), harmony };
    const prepare = vi.fn();
    const hook = renderHook(() => useSetlist(library as never, transport as never, prepare));
    return { ...hook, transport, library, prepare };
}

afterEach(() => {
    localStorage.clear();
    songPdfMock.get.mockReset().mockResolvedValue(undefined);
    songPdfMock.remove.mockReset().mockResolvedValue(undefined);
    songPdfMock.restore.mockReset().mockResolvedValue(0);
});

describe('useSetlist bar range', () => {
    it('removes a unique theme and clears its selected ID after the PDF store succeeds', async () => {
        const { result } = setup();
        act(() => result.current.save(song));

        await act(async () => result.current.removeSong(song.id));

        expect(songPdfMock.get).toHaveBeenCalledWith(song.id);
        expect(songPdfMock.remove).toHaveBeenCalledWith(song.id);
        expect(result.current.songs).toEqual([]);
        expect(result.current.active).toBeUndefined();
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)!)).toMatchObject({ id: '', loop: -1 });
    });

    it('keeps the theme and selection when PDF removal fails', async () => {
        const { result } = setup();
        act(() => result.current.save(song));
        songPdfMock.remove.mockRejectedValueOnce(new Error('No se pudo quitar el PDF.'));

        await expect(act(async () => result.current.removeSong(song.id))).rejects.toThrow('No se pudo quitar el PDF.');

        expect(result.current.songs).toEqual([song]);
        expect(result.current.active?.id).toBe(song.id);
    });

    it('preserves a different selection made while attachment removal is pending', async () => {
        const { result } = setup();
        act(() => {
            result.current.setSongs([song, second]);
            result.current.load(song);
        });
        let finishRemoval!: () => void;
        songPdfMock.remove.mockImplementationOnce(() => new Promise<void>(resolve => { finishRemoval = resolve; }));
        let pendingRemoval!: Promise<void>;
        act(() => { pendingRemoval = result.current.removeSong(song.id); });
        await vi.waitFor(() => expect(songPdfMock.remove).toHaveBeenCalledWith(song.id));
        act(() => result.current.load(second));

        await act(async () => {
            finishRemoval();
            await pendingRemoval;
        });

        expect(result.current.active?.id).toBe(second.id);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)!)).toMatchObject({ id: second.id });
    });

    it('refuses an ambiguous ID without deleting its attachment', async () => {
        const { result } = setup();
        act(() => result.current.setSongs([song, { ...second, id: song.id }]));

        await expect(act(async () => result.current.removeSong(song.id))).rejects.toThrow('ID no es único');

        expect(songPdfMock.remove).not.toHaveBeenCalled();
        expect(result.current.songs).toHaveLength(2);
    });

    it('applies an inclusive range, preserves it and tempo on transposition, and restarts a playing transport', () => {
        const { result, library, transport, prepare } = setup(true);
        act(() => result.current.save(song));
        act(() => result.current.load(song, -1, { start: 2, end: 5 }));
        expect(result.current.range).toEqual({ start: 2, end: 5 });
        expect(result.current.loop).toBe(-1);
        expect(library.harmony.settings.sequence.map(s => s.id)).toEqual(['one-1', 'one-2', 'one-3', 'one-4']);
        expect(transport.stop).toHaveBeenCalled();
        expect(transport.start).toHaveBeenCalled();

        act(() => result.current.save({ ...song, shift: 1 }));
        expect(result.current.range).toEqual({ start: 2, end: 5 });
        expect(library.harmony.settings.sequence).toHaveLength(4);
        expect(prepare).toHaveBeenLastCalledWith({ ...song, shift: 1, bpm: 92 });
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)!)).toMatchObject({ id: 'one', loop: -1, range: { start: 2, end: 5 } });
    });

    it('restarts a ramped song from its saved BPM when loading a range or saving a transposition', () => {
        const ramped = { ...song, tempoRamp: { targetBpm: 120, barsPerStep: 2, bpmIncrement: 5, mode: 'linear' as const } };
        const { result, library, prepare } = setup();
        act(() => result.current.save(ramped));
        act(() => result.current.load(ramped, -1, { start: 2, end: 4 }));
        expect(result.current.range).toEqual({ start: 2, end: 4 });
        expect(prepare).toHaveBeenLastCalledWith(ramped);

        library.bpm = 113;
        act(() => result.current.save({ ...ramped, shift: 1 }));
        expect(result.current.range).toEqual({ start: 2, end: 4 });
        expect(prepare).toHaveBeenLastCalledWith({ ...ramped, shift: 1 });
        expect(result.current.songs[0].bpm).toBe(song.bpm);
    });

    it('clears the range when loading a different section or theme', () => {
        const { result } = setup();
        act(() => result.current.save(song));
        act(() => result.current.load(song, -1, { start: 2, end: 3 }));
        act(() => result.current.load(song, 0));
        expect(result.current.range).toBeUndefined();
        expect(result.current.loop).toBe(0);
        act(() => result.current.load(second));
        expect(result.current.range).toBeUndefined();
        expect(result.current.loop).toBe(-1);
    });

    it('reads legacy selection records without a range', () => {
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify([song]));
        localStorage.setItem(`${STORAGE_PREFIX}songs.selection`, JSON.stringify({ id: 'one', loop: -1 }));
        const { result } = setup();
        expect(result.current.loop).toBe(-1);
        expect(result.current.range).toBeUndefined();
    });

    it('recovers valid songs from mixed storage while dropping only malformed ramp metadata', () => {
        const malformed = { ...second, tempoRamp: { targetBpm: 500, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' } };
        const nonIncreasingResistance = { ...second, id: 'resistance', tempoRamp: { targetBpm: 90, barsPerStep: 4, bpmIncrement: 5, mode: 'resistance_loop' } };
        const unrelated = { ...song, id: 'three', title: 'Tema tres', shift: 2 };
        const stored = [song, malformed, nonIncreasingResistance, unrelated];
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify(stored));

        const { result } = setup();

        expect(result.current.songs).toEqual([song, { ...second }, { ...second, id: 'resistance' }, unrelated]);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.v1`)!)).toEqual(stored);
    });

    it('rejects an impossible range before changing the loaded song', () => {
        const { result, library, transport } = setup();
        act(() => result.current.save(song));
        const previousSequence = library.harmony.settings.sequence;
        expect(() => result.current.load(song, -1, { start: 1, end: 7 })).toThrow();
        expect(library.harmony.settings.sequence).toBe(previousSequence);
        expect(transport.stop).toHaveBeenCalledTimes(1);
    });

    it('returns to all bars when the active chart is shortened', () => {
        const { result, library } = setup();
        act(() => result.current.save(song));
        act(() => result.current.load(song, -1, { start: 2, end: 5 }));
        const shortened = { ...song, chart: 'A | Am Dm | 1\nB | C G | 1' };

        act(() => result.current.save(shortened));

        expect(result.current.range).toBeUndefined();
        expect(result.current.loop).toBe(-1);
        expect(result.current.songs[0]).toEqual(shortened);
        expect(library.harmony.settings.sequence).toHaveLength(4);
    });

    it('clears a persisted range that no longer fits its saved chart', () => {
        const shortened = { ...song, chart: 'A | Am Dm | 1\nB | C G | 1' };
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify([shortened]));
        localStorage.setItem(`${STORAGE_PREFIX}songs.selection`, JSON.stringify({
            id: 'one', loop: -1, range: { start: 2, end: 5 }
        }));
        const { result, library } = setup();

        act(() => result.current.save(shortened));

        expect(result.current.range).toBeUndefined();
        expect(result.current.loop).toBe(-1);
        expect(library.harmony.settings.sequence).toHaveLength(4);
    });

    it('does not inherit a range when saving an explicit section', () => {
        const { result, library } = setup();
        act(() => result.current.save(song));
        act(() => result.current.load(song, -1, { start: 2, end: 5 }));

        act(() => result.current.save(song, 1));

        expect(result.current.range).toBeUndefined();
        expect(result.current.loop).toBe(1);
        expect(library.harmony.settings.sequence).toHaveLength(2);
    });

    it('does not persist a song when its explicit range is invalid', () => {
        const { result, library, transport } = setup();
        act(() => result.current.save(song));
        const previousSongs = result.current.songs;
        const previousSequence = library.harmony.settings.sequence;
        const changed = { ...song, title: 'Título que no debe guardarse' };

        expect(() => act(() => result.current.save(changed, -1, { start: 1, end: 7 }))).toThrow();

        expect(result.current.songs).toBe(previousSongs);
        expect(library.harmony.settings.sequence).toBe(previousSequence);
        expect(transport.stop).toHaveBeenCalledTimes(1);
    });

    it('reorders by ID without reloading or changing active selection, range, or tempo', () => {
        const { result, library, prepare, transport } = setup();
        act(() => result.current.save(song));
        act(() => result.current.save(second));
        act(() => result.current.load(second, -1, { start: 2, end: 3 }));
        const selectionBefore = localStorage.getItem(`${STORAGE_PREFIX}songs.selection`);
        const stopsBefore = transport.stop.mock.calls.length;
        const preparesBefore = prepare.mock.calls.length;

        act(() => result.current.moveSong('two', -1));

        expect(result.current.songs.map(item => item.id)).toEqual(['two', 'one']);
        expect(result.current.active?.id).toBe('two');
        expect(result.current.range).toEqual({ start: 2, end: 3 });
        expect(result.current.loop).toBe(-1);
        expect(library.bpm).toBe(92);
        expect(transport.stop).toHaveBeenCalledTimes(stopsBefore);
        expect(prepare).toHaveBeenCalledTimes(preparesBefore);
        expect(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)).toBe(selectionBefore);
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.v1`)!).map((item: Song) => item.id))
            .toEqual(['two', 'one']);
    });

    it('keeps order unchanged for boundary moves and ambiguous IDs', () => {
        const { result } = setup();
        act(() => result.current.setSongs([song, second]));
        const original = result.current.songs;

        act(() => result.current.moveSong('one', -1));

        expect(result.current.songs).toBe(original);
        act(() => result.current.setSongs([song, { ...second, id: song.id }]));
        const ambiguous = result.current.songs;
        act(() => result.current.moveSong('one', 1));
        expect(result.current.songs).toBe(ambiguous);
    });

    it('restores reordered order and selected song from storage', () => {
        localStorage.setItem(`${STORAGE_PREFIX}songs.v1`, JSON.stringify([second, song]));
        localStorage.setItem(`${STORAGE_PREFIX}songs.selection`, JSON.stringify({ id: 'two', loop: -1 }));
        const { result } = setup(false, 'two-0');

        expect(result.current.songs.map(item => item.id)).toEqual(['two', 'one']);
        expect(result.current.active?.id).toBe('two');
    });

    it('saves and restores the arranged song by ID, keeps its range through transposition, and clears it for another song', () => {
        const first = setup();
        act(() => first.result.current.save(arrangedSong));
        act(() => first.result.current.setSongs(current => [...current, second]));
        act(() => first.result.current.load(arrangedSong));

        expect(first.result.current.songs.map(item => item.id)).toEqual(['arranged', 'two']);
        expect(first.library.harmony.settings.sequence.map(step => step.degree)).toEqual([
            'Intro', 'A', 'Final1', 'A', 'Final2', 'Coda',
        ]);

        act(() => first.result.current.load(arrangedSong, -1, { start: 3, end: 5 }));
        act(() => first.result.current.save({ ...arrangedSong, shift: 1 }));

        expect(first.result.current.range).toEqual({ start: 3, end: 5 });
        expect(first.prepare).toHaveBeenLastCalledWith({ ...arrangedSong, shift: 1, bpm: 92 });
        expect(JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}songs.selection`)!)).toMatchObject({
            id: 'arranged', loop: -1, range: { start: 3, end: 5 },
        });

        first.unmount();
        const restored = setup(false, 'arranged-2');
        expect(restored.result.current.active?.id).toBe('arranged');
        expect(restored.result.current.range).toEqual({ start: 3, end: 5 });
        act(() => restored.result.current.load(
            restored.result.current.active!, restored.result.current.loop, restored.result.current.range,
        ));

        expect(restored.library.harmony.settings.sequence.map(step => step.degree)).toEqual(['Final1', 'A', 'Final2']);
        act(() => restored.result.current.load(restored.result.current.active!));
        expect(restored.library.harmony.settings.sequence.map(step => step.degree)).toEqual([
            'Intro', 'A', 'Final1', 'A', 'Final2', 'Coda',
        ]);
        act(() => restored.result.current.load(restored.result.current.active!, -1, { start: 3, end: 5 }));
        act(() => restored.result.current.load(second));
        expect(restored.result.current.active?.id).toBe('two');
        expect(restored.result.current.range).toBeUndefined();
        expect(restored.result.current.loop).toBe(-1);
    });
});
