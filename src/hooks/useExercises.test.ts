import { circle, type SessionSnapshot } from '../state/routine';
import { mergeArchive, parseArchive, type Archive } from '../state/backup';
import { useRoutines } from './useRoutines';
import { useSetlist } from './useSetlist';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBasePattern } from '../rhythms/patternLibrary';
import { DEFAULT_PERFORMANCE, type PerformanceSettings } from '../audio/performanceSettings';
import { DEFAULT_ARRANGEMENT_CUES } from '../audio/arrangementCues';
import { readExercises } from '../state/exercise';
import { STORAGE_PREFIX } from '../state/storage';
import { useExercises } from './useExercises';
import { useMixer } from './useMixer';
import { usePomodoro } from './usePomodoro';

const pattern = getBasePattern('zamba')!;
const details = { title: 'Zamba en La', minutes: 15, comfortable: 72, notes: 'Dos más uno' };
const restore = vi.fn();
function useExample(playing: boolean, performance?: PerformanceSettings, currentPattern = pattern) {
    const clock = usePomodoro();
    const mixer = useMixer(currentPattern, { onPanChange: vi.fn(), onMuteChange: vi.fn(), onVolumeChange: vi.fn() });
    return useExercises({
        pattern: currentPattern, bpm: 66, clock, mixer, restore, isPlaying: playing,
        trainer: { active: false, startBpm: 60, targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        silence: { active: false, chance: 0.3 },
        formas: { enabled: false, genre: 'Zamba', introBars: 8 },
        performance,
    });
}

describe('practice snapshots', () => {
    afterEach(() => { localStorage.clear(); vi.useRealTimers(); vi.clearAllMocks(); });

    it('isolates corrupt entries and restores rhythm, focus, harmony and notes across reloads', () => {
        const progression = [{ id: 'a', degree: 'i', notes: ['A3'], durationUnits: 2, pulses: 2 }];
        localStorage.setItem(STORAGE_PREFIX + 'harmony.sequence', JSON.stringify(progression));
        const first = renderHook(() => useExample(false));
        act(() => first.result.current.save(details));
        const saved = first.result.current.items[0];
        expect(readExercises([saved, { ...saved, minutes: 0 }, { ...saved, harmony: null }, { ...saved, channels: [] }])).toEqual([saved]);
        expect(readExercises(null)).toBeUndefined();
        first.unmount();
        localStorage.removeItem(STORAGE_PREFIX + 'harmony.sequence');
        const { result } = renderHook(() => useExample(false));
        act(() => result.current.load(result.current.items[0]));
        expect(result.current.clock.timeLeft).toBe(900);
        expect(restore).toHaveBeenCalledWith(expect.objectContaining({ pattern, bpm: 66, ...details }));
        expect(JSON.parse(localStorage.getItem(STORAGE_PREFIX + 'harmony.sequence')!)).toEqual(progression);
        act(() => result.current.save({ ...details, notes: 'Subir tempo' }, saved));
        expect(result.current.items).toHaveLength(1);
        expect(result.current.active?.notes).toBe('Subir tempo');
        act(() => result.current.remove(saved.id));
        expect(result.current.items).toEqual([]);
        expect(result.current.active).toBeUndefined();
    });

    it('counts simultaneous playback and focus once, including paused transport and page hide', () => {
        vi.useFakeTimers();
        const { result, rerender } = renderHook(useExample, { initialProps: false });
        act(() => result.current.save(details));
        act(() => result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(3000); });
        rerender(true);
        act(() => { vi.advanceTimersByTime(6000); });
        act(() => { window.dispatchEvent(new Event('pagehide')); });
        expect(result.current.active).toMatchObject({ elapsedMs: 9000, playingMs: 6000 });
        expect(result.current.session).toEqual({ title: details.title, focusMs: 9000, playingMs: 6000, elapsedMs: 9000 });
        let closed: SessionSnapshot | null = null;
        act(() => { closed = result.current.takeSession(); });
        expect(closed).toEqual({ title: details.title, focusMs: 9000, playingMs: 6000, elapsedMs: 9000 });
        expect(result.current.session).toEqual({ title: details.title, focusMs: 0, playingMs: 0, elapsedMs: 0 });
        let duplicate: SessionSnapshot | null = null;
        act(() => { duplicate = result.current.takeSession(); });
        expect(duplicate).toBeNull();
        act(() => result.current.finish());
        expect(result.current.active).toBeUndefined();
    });

    it('persists an active session for reload without counting time away', () => {
        vi.useFakeTimers();
        const first = renderHook(() => useExample(false));
        act(() => first.result.current.save(details));
        act(() => first.result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(4000); });
        act(() => { window.dispatchEvent(new Event('pagehide')); });
        first.unmount();
        act(() => { vi.advanceTimersByTime(12000); });

        const resumed = renderHook(() => useExample(false));
        expect(resumed.result.current.active?.title).toBe(details.title);
        expect(resumed.result.current.session).toEqual({ title: details.title, focusMs: 4000, playingMs: 0, elapsedMs: 4000 });
        act(() => resumed.result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(2000); });
        act(() => { expect(resumed.result.current.takeSession()?.elapsedMs).toBe(6000); });
    });

    it('does not restore or count a finished exercise after reload', () => {
        vi.useFakeTimers();
        const first = renderHook(() => useExample(false));
        act(() => first.result.current.save(details));
        act(() => first.result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(3000); });
        act(() => first.result.current.finish());
        expect(first.result.current.active).toBeUndefined();
        expect(first.result.current.items[0].elapsedMs).toBe(3000);
        act(() => { vi.advanceTimersByTime(12000); });
        first.unmount();

        const resumed = renderHook(() => useExample(false));
        expect(resumed.result.current.active).toBeUndefined();
        expect(resumed.result.current.session).toBeNull();
        expect(resumed.result.current.items[0].elapsedMs).toBe(3000);
    });

    it('does not restore a removed exercise or attach time to it', () => {
        vi.useFakeTimers();
        const first = renderHook(() => useExample(false));
        act(() => first.result.current.save(details));
        act(() => first.result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(3000); });
        const id = first.result.current.items[0].id;
        act(() => first.result.current.remove(id));
        expect(first.result.current.items).toEqual([]);
        act(() => { vi.advanceTimersByTime(12000); });
        first.unmount();

        const resumed = renderHook(() => useExample(false));
        expect(resumed.result.current.active).toBeUndefined();
        expect(resumed.result.current.session).toBeNull();
        expect(resumed.result.current.items).toEqual([]);
    });

    it('does not reactivate a session after switching A to B to A', () => {
        vi.useFakeTimers();
        const { result, rerender } = renderHook(
            ({ currentPattern }) => useExample(false, undefined, currentPattern),
            { initialProps: { currentPattern: pattern } },
        );
        act(() => result.current.save(details));
        act(() => result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(3000); });
        const elapsed = result.current.items[0].elapsedMs;

        rerender({ currentPattern: getBasePattern('rock_basic')! });
        expect(result.current.active).toBeUndefined();
        expect(result.current.session).toBeNull();
        const stoppedElapsed = result.current.items[0].elapsedMs;
        rerender({ currentPattern: pattern });
        expect(result.current.active).toBeUndefined();
        expect(result.current.session).toBeNull();
        act(() => { vi.advanceTimersByTime(12000); });
        expect(stoppedElapsed).toBeGreaterThanOrEqual(elapsed);
        expect(result.current.items[0].elapsedMs).toBe(stoppedElapsed);
        expect(localStorage.getItem(STORAGE_PREFIX + 'study.exercise-session.v1')).toBe('null');
    });

    it('starts a separate session when switching exercises', () => {
        vi.useFakeTimers();
        const { result } = renderHook(() => useExample(false));
        act(() => result.current.save(details));
        act(() => result.current.clock.toggle());
        act(() => { vi.advanceTimersByTime(2500); });
        act(() => result.current.save({ ...details, title: 'Huayno' }));

        expect(result.current.active?.title).toBe('Huayno');
        expect(result.current.session).toEqual({ title: 'Huayno', focusMs: 0, playingMs: 0, elapsedMs: 0 });
        expect(result.current.items.find(item => item.title === details.title)?.elapsedMs).toBe(2500);
        act(() => { result.current.takeSession(); });
        expect(result.current.session?.title).toBe('Huayno');
    });

    it('stores custom performance settings, omits defaults, and avoids conflicts with legacy exercises', () => {
        const custom: PerformanceSettings = { seed: 12345, humanizeMs: 10, density: 'full', articulation: 'short', variation: 40 };
        const { result, rerender } = renderHook(
            ({ perf }: { perf?: PerformanceSettings }) => useExample(false, perf),
            { initialProps: { perf: DEFAULT_PERFORMANCE } },
        );
        act(() => result.current.save(details));
        const savedDefault = result.current.items[0];
        expect(savedDefault.performance).toBeUndefined();

        const legacy = { ...savedDefault };
        delete legacy.performance;
        const withDefault = { ...savedDefault, performance: DEFAULT_PERFORMANCE };
        expect(readExercises([withDefault])).toEqual([legacy]);
        const archiveA: Archive = { version: 1, exercises: [legacy], history: [], routines: [], songs: [], cursor: null };
        const archiveB: Archive = { version: 1, exercises: [withDefault], history: [], routines: [], songs: [], cursor: null };
        expect(mergeArchive(archiveA, archiveB).conflicts).toBe(0);
        expect(mergeArchive(archiveA, archiveB).archive.exercises).toHaveLength(1);

        // Reject invalid performance payloads without crashing.
        expect(readExercises([{ ...savedDefault, performance: { ...custom, humanizeMs: 99 } }])).toEqual([]);

        rerender({ perf: custom });
        act(() => result.current.save(details, savedDefault));
        expect(result.current.items[0].performance).toEqual(custom);
        act(() => result.current.load(result.current.items[0]));
        expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ performance: custom }));

        // Updating back to defaults removes the custom performance field cleanly.
        rerender({ perf: DEFAULT_PERFORMANCE });
        act(() => result.current.save(details, result.current.items[0]));
        expect(result.current.items[0].performance).toBeUndefined();
    });

    it('validates, preserves active arrangement cues, omits default cues, and avoids backup conflicts', () => {
        const customNoCues: PerformanceSettings = { seed: 42, humanizeMs: 0, density: 'full', articulation: 'normal', variation: 0 };
        const customWithDefaultCues: PerformanceSettings = { ...customNoCues, cues: DEFAULT_ARRANGEMENT_CUES };
        const onlyCuesActive: PerformanceSettings = { ...DEFAULT_PERFORMANCE, cues: { intro: true, breakEvery: 4, ending: false } };
        const { result, rerender } = renderHook(
            ({ perf }: { perf?: PerformanceSettings }) => useExample(false, perf),
            { initialProps: { perf: { ...DEFAULT_PERFORMANCE, cues: DEFAULT_ARRANGEMENT_CUES } as PerformanceSettings } },
        );

        // Explicit default cues with default performance omit the performance field altogether.
        act(() => result.current.save(details));
        const savedDefault = result.current.items[0];
        expect(savedDefault.performance).toBeUndefined();

        const legacy = { ...savedDefault };
        const explicitDefaultCues = { ...savedDefault, performance: { ...DEFAULT_PERFORMANCE, cues: DEFAULT_ARRANGEMENT_CUES } };
        expect(readExercises([explicitDefaultCues])).toEqual([legacy]);
        const mergedDefault = mergeArchive(
            { version: 1, exercises: [legacy], history: [], routines: [], songs: [], cursor: null },
            { version: 1, exercises: [explicitDefaultCues], history: [], routines: [], songs: [], cursor: null },
        );
        expect(mergedDefault.conflicts).toBe(0);
        expect(mergedDefault.archive.exercises).toHaveLength(1);

        // Custom performance with explicit default cues deduplicates cleanly against custom without cues.
        const exCustomNoCues = { ...savedDefault, performance: customNoCues };
        const exCustomDefaultCues = { ...savedDefault, performance: customWithDefaultCues };
        expect(readExercises([exCustomDefaultCues])).toEqual([exCustomNoCues]);
        const mergedCustom = mergeArchive(
            { version: 1, exercises: [exCustomNoCues], history: [], routines: [], songs: [], cursor: null },
            { version: 1, exercises: [exCustomDefaultCues], history: [], routines: [], songs: [], cursor: null },
        );
        expect(mergedCustom.conflicts).toBe(0);
        expect(mergedCustom.archive.exercises).toHaveLength(1);

        // Invalid cues payloads are rejected cleanly.
        expect(readExercises([{ ...savedDefault, performance: { ...DEFAULT_PERFORMANCE, cues: { intro: true, breakEvery: 7, ending: false } } }])).toEqual([]);

        // Active cues alone are preserved across save and load.
        rerender({ perf: onlyCuesActive });
        act(() => result.current.save(details, savedDefault));
        expect(result.current.items[0].performance).toEqual(onlyCuesActive);
        act(() => result.current.load(result.current.items[0]));
        expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ performance: onlyCuesActive }));
    });
});

describe('study continuity', () => {
    afterEach(() => { localStorage.clear(); vi.useRealTimers(); });
    const transport = { start: vi.fn(async () => {}), stop: vi.fn(), isPlaying: false };
    function setup() {
        const hook = renderHook(() => {
            const library = useExample(false);
            return { library, routine: useRoutines(library, transport, false), list: useSetlist(library, transport, vi.fn()) };
        });
        act(() => hook.result.current.library.save(details));
        return hook.result;
    }
    it('checks points, extends, resumes and automatically advances to a silent break', () => {
        vi.useFakeTimers();
        const result = setup();
        const item = result.current.library.items[0];
        const plan = { id: 'week', title: 'Semanal', days: [6], blocks: [circle(item.id, 1)[1], { exercise: null, minutes: 1, shift: 0 }] };
        act(() => result.current.routine.setPlans([plan]));
        act(() => result.current.routine.enter(plan, 0));
        expect(result.current.library.harmony.settings.rootKey).toBe('F');
        act(() => result.current.routine.extend());
        act(() => { vi.advanceTimersByTime(10); });
        expect(result.current.routine.cursor?.remaining).toBe(360);
        act(() => result.current.routine.pause());
        act(() => result.current.routine.enter(plan, 0, 1));
        act(() => { vi.advanceTimersByTime(1100); });
        act(() => { vi.advanceTimersByTime(10); });
        expect(result.current.library.clock.mode).toBe('break');
        expect(result.current.routine.index).toBe(1);
        act(() => result.current.routine.log(item.id, 'Listo', 'Volver'));
        act(() => { vi.advanceTimersByTime(61000); });
        act(() => { vi.advanceTimersByTime(10); });
        expect(result.current.routine.message).toBe('Rutina completada');
        act(() => result.current.library.remove(item.id));
        act(() => result.current.routine.enter(plan, 0));
        expect(result.current.routine.message).toMatch(/Falta/);
    });

    it('merges practice counters and keeps edited versions with linked plans and notes on both peers', () => {
        const result = setup();
        const exercise = result.current.library.items[0];
        const id = exercise.id;
        const data: Archive = { version: 1, exercises: [exercise], history: [{ id: 'l', exercise: id, notes: '', date: 12, bpm: 80, result: 'ok' }],
            routines: [{ id: 'r', title: 'R', days: [6], blocks: circle(id, 1) }], cursor: { id: 'r', index: 1, remaining: 60 }, songs: [] };
        expect(parseArchive(JSON.stringify(data))).toEqual(data);
        expect(() => parseArchive('{}')).toThrow();
        expect(() => parseArchive(JSON.stringify({ ...data, routines: [] }))).toThrow();
        const phone = { ...data, exercises: [{ ...exercise, elapsedMs: 1000, playingMs: 900 }] };
        expect(mergeArchive(data, phone).archive.exercises).toEqual(phone.exercises);
        const tablet = { ...data, exercises: [{ ...exercise, notes: 'left' }] };
        const merged = mergeArchive(tablet, phone);
        expect(merged.conflicts).toBe(3);
        expect(merged.archive.routines[1].blocks[0].exercise).toBe(id + '~2');
        expect(merged.archive.history[1].exercise).toBe(id + '~2');
        expect(mergeArchive(merged.archive, phone).archive).toEqual(merged.archive);
        expect(mergeArchive(phone, merged.archive).archive.exercises).toHaveLength(2);
    });

    it('imports compatible 7/8 grids and preserves persisted edits after a corrupt backup', () => {
        const result = setup();
        const existing = result.current.library.items[0];
        const makeArchive = (subdivision: number) => ({
            version: 1,
            exercises: [{
                ...existing,
                id: 'incoming-7-8',
                title: 'Acentos 7/8',
                pattern: { ...getBasePattern('seven_223')!, grouping: undefined, subdivision },
            }],
            history: [], routines: [], songs: [], cursor: null,
        });
        const local: Archive = {
            version: 1, exercises: [existing], history: [], routines: [], songs: [], cursor: null,
        };
        const imported7 = parseArchive(JSON.stringify(makeArchive(7)));
        const imported14 = parseArchive(JSON.stringify(makeArchive(14)));
        expect(imported7.exercises[0].pattern.grouping).toBeUndefined();
        expect(imported14.exercises[0].pattern.subdivision).toBe(14);

        const merged = mergeArchive(local, imported7).archive;
        act(() => result.current.library.setItems(merged.exercises));
        expect(result.current.library.items).toHaveLength(2);
        const storedBeforeCorruptImport = localStorage.getItem(STORAGE_PREFIX + 'study.exercises.v1');
        const invalidBackup = {
            version: 1,
            exercises: [{
                ...existing,
                id: 'incoming-7-8-corrupt',
                title: 'Acentos 7/8 corrupto',
                pattern: { ...getBasePattern('seven_223')!, grouping: undefined, subdivision: 8 },
            }],
            history: [], routines: [], songs: [], cursor: null,
        };

        expect(() => mergeArchive(local, parseArchive(JSON.stringify(invalidBackup)))).toThrow('Respaldo inválido');
        expect(localStorage.getItem(STORAGE_PREFIX + 'study.exercises.v1')).toBe(storedBeforeCorruptImport);
        expect(result.current.library.items).toEqual(merged.exercises);
    });

    it('rejects an explicitly corrupt grouping import before it can change the existing exercise library', () => {
        const result = setup();
        const existing = result.current.library.items[0];
        const incomingExercise = {
            ...existing,
            id: 'incoming-7-8',
            title: 'Acentos 7/8',
            pattern: {
                ...getBasePattern('seven_223')!,
                grouping: '2+2+3',
            },
        };
        const archive = {
            version: 1, exercises: [incomingExercise], history: [], routines: [], songs: [], cursor: null,
        };

        expect(() => parseArchive(JSON.stringify(archive))).toThrow('Respaldo inválido');
        expect(result.current.library.items).toEqual([existing]);
    });

    it('loads, loops and replaces a chart without changing the exercise', () => {
        const result = setup();
        const song = { id: 's', title: 'A', bpm: 90, shift: 0, rhythm: 'zamba' as const, chart: 'A | Am Dm | 2\nB | G7 C' };
        act(() => result.current.list.save(song));
        expect(result.current.list.active).toEqual(song);
        act(() => result.current.list.save({ ...song, rhythm: 'bossa_nova', shift: 1 }, 1));
        expect(result.current.library.harmony.settings.sequence).toHaveLength(2);
        expect(result.current.library.items[0].harmony.sequence).toHaveLength(0);
        expect(result.current.list.songs).toHaveLength(1);
    });
});
