import { afterEach, describe, expect, it, vi } from 'vitest';
import Scheduler from './Scheduler';
import type { HarmonyStep } from '../theory/harmonicRhythm';
import { harmonyGrid } from '../theory/harmonicRhythm';
import { createVoicedStep } from '../theory/chordVoicing';
import { resolveBassPitchForChord } from './harmonyVoicing';
import { noteToMidi } from './piano/notes';
import { PRESET_PATTERNS } from '../rhythms/RhythmPatterns';
import { getBarDurationSeconds } from '../rhythms/meter';
import { createOfflineContext, render, restoreAudioContext } from '../test/browser/audioHarness';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';

vi.mock('./clock.worker?worker', () => ({ default: class { onmessage: ((event: MessageEvent) => void) | null = null; postMessage() {} terminate() {} } }));

const meters: { meter: [number, number]; grouping?: readonly number[] }[] = [
    { meter: [4, 4] },
    { meter: [6, 8] },
    { meter: [7, 8], grouping: [2, 2, 3] },
    { meter: [7, 8], grouping: [3, 2, 2] },
];
const makeSequence = (): HarmonyStep[] => [
    { ...createVoicedStep('C', 'major', 0, 4, true, 1, false), durationUnits: 2 },
    { ...createVoicedStep('C', 'major', 4, 4, true, 2, false), durationUnits: 2 },
];
const makePattern = ({ meter, grouping }: (typeof meters)[number]): RhythmPattern => {
    const source = PRESET_PATTERNS.find(pattern => pattern.timeSignature.join('/') === meter.join('/') &&
        (pattern.grouping?.join('/') ?? '') === (grouping?.join('/') ?? ''));
    if (!source) throw new Error(`Missing real preset pattern for ${meter.join('/')} ${grouping?.join('+') ?? ''}`);
    return { ...source, id: `harmony-integration-${source.id}`, timeSignature: meter, grouping };
};
const closeTime = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThan(0.003);

afterEach(restoreAudioContext);

describe('Scheduler and PolyphonicSynth offline harmony integration', () => {
    it.each(meters)('renders attacks, durations, inversions and loop positions in $meter $grouping', async ({ meter, grouping }) => {
        const sequence = makeSequence();
        const barSeconds = getBarDurationSeconds(120, meter);
        const ctx = createOfflineContext(barSeconds * 4 + 0.3);
        const scheduler = new Scheduler();
        await scheduler.whenReady();
        const calls: { notes: string[]; duration: number; time: number; voicing?: { inversion: number } }[] = [];
        const synth = (scheduler as unknown as { polySynth: { playChord: (...args: unknown[]) => string[] } }).polySynth;
        const playChord = synth.playChord.bind(synth);
        synth.playChord = (...args) => {
            calls.push({ notes: [...args[0] as string[]], duration: args[1] as number, time: args[2] as number, voicing: args[7] as { inversion: number } });
            return playChord(...args);
        };
        scheduler.setPattern(makePattern({ meter, grouping }));
        scheduler.setHarmonySequence(sequence, grouping);
        scheduler.setAccompanimentStyle('pad');
        scheduler.setTempo(120);
        scheduler.start();
        const audio = await render(ctx, () => (scheduler as unknown as { scheduler(): void }).scheduler());
        scheduler.dispose();

        const grid = harmonyGrid(sequence, meter, grouping);
        expect(grid.indices).toContain(0);
        expect(grid.indices).toContain(1);
        expect(calls.length).toBeGreaterThanOrEqual(4);
        calls.slice(0, 4).forEach((call, index) => {
            closeTime(call.time, 0.05 + index * barSeconds);
            closeTime(call.duration, barSeconds);
            expect(call.notes).toEqual(sequence[index % 2].notes);
            expect(call.voicing?.inversion).toBe(sequence[index % 2].voicing?.inversion);
            expect(audio.peak(call.time, call.time + 0.08)).toBeGreaterThan(0.001);
        });
    });

    it.each(meters)('schedules the inversion-aware bass pitches in $meter $grouping', async ({ meter, grouping }) => {
        const sequence = makeSequence();
        const ctx = createOfflineContext(getBarDurationSeconds(120, meter) * 2 + 0.3);
        const scheduler = new Scheduler();
        await scheduler.whenReady();
        const bassCalls: number[] = [];
        const bass = (scheduler as unknown as { bassVoice: { playNote: (...args: unknown[]) => void } }).bassVoice;
        const playBass = bass.playNote.bind(bass);
        bass.playNote = (...args) => { bassCalls.push(args[0] as number); playBass(...args); };
        scheduler.setPattern(makePattern({ meter, grouping }));
        scheduler.setHarmonySequence(sequence, grouping);
        scheduler.setAccompanimentStyle('band_bossa');
        scheduler.setTempo(120);
        scheduler.start();
        await render(ctx, () => (scheduler as unknown as { scheduler(): void }).scheduler());
        scheduler.dispose();

        for (const chord of sequence) {
            const notes = chord.notes.map(note => noteToMidi(note)).filter((note): note is number => note !== null);
            expect(bassCalls).toContain(resolveBassPitchForChord(notes, chord.voicing).bass);
        }
    });
});
