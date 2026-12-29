import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { STORAGE_PREFIX } from '../state/storage';
import { createVoicedStep } from '../theory/chordVoicing';
import {
    isHarmonySettings,
    isSequence,
    useHarmonySettings,
    type ChordStep,
    type HarmonySettings,
} from './useHarmonySettings';

const voicedDm7F = (): ChordStep => ({
    id: 'step-dm7-f',
    ...createVoicedStep('C', 'major', 1, 4, true, 1, true),
    durationUnits: 2,
    pulses: 3,
});

const legacyStep = (): ChordStep => ({
    id: 'step-legacy',
    degree: 'I',
    notes: ['C4', 'E4', 'G4'],
    durationUnits: 2,
});

const makeSettings = (sequence: ChordStep[]): HarmonySettings => ({
    rootKey: 'C',
    mode: 'major',
    octave: 4,
    volume: 0.4,
    style: 'piano',
    sevenths: true,
    sequence,
});

describe('useHarmonySettings voicing persistence', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('accepts voiced and legacy steps on import and rejects inconsistent voicing', () => {
        const voiced = voicedDm7F();
        const legacy = legacyStep();
        const baseSettings = makeSettings([voiced, legacy]);

        expect(isSequence([voiced, legacy])).toBe(true);
        expect(isHarmonySettings(baseSettings)).toBe(true);

        const triadWithThirdInversion = {
            ...voiced,
            voicing: { ...voiced.voicing!, sevenths: false, inversion: 3 },
        };
        expect(isSequence([triadWithThirdInversion])).toBe(false);
        expect(isHarmonySettings({ ...baseSettings, sequence: [triadWithThirdInversion] })).toBe(false);

        const badMode = {
            ...voiced,
            voicing: { ...voiced.voicing!, mode: 'unknown_mode' },
        };
        expect(isSequence([badMode])).toBe(false);
        expect(isHarmonySettings({ ...baseSettings, sequence: [badMode] })).toBe(false);

        const contradictoryRoot = {
            ...voiced,
            voicing: { ...voiced.voicing!, root: 'G' },
        };
        expect(isSequence([contradictoryRoot])).toBe(false);
        expect(isHarmonySettings({ ...baseSettings, sequence: [contradictoryRoot] })).toBe(false);
    });

    it('restores and persists voicing and duration metadata intact', () => {
        const saved = makeSettings([voicedDm7F(), legacyStep()]);
        const { result } = renderHook(() => useHarmonySettings());

        act(() => {
            result.current.restore(saved);
        });

        expect(result.current.settings).toEqual(saved);
        const storedSequence = JSON.parse(
            window.localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)!,
        ) as ChordStep[];
        expect(storedSequence).toEqual(saved.sequence);
        expect(storedSequence[0].voicing).toEqual(saved.sequence[0].voicing);
        expect(storedSequence[0].pulses).toBe(3);
        expect(storedSequence[1].voicing).toBeUndefined();
    });

    it('falls back to an empty sequence when stored voicing metadata is invalid', () => {
        const corrupted = {
            ...voicedDm7F(),
            voicing: { ...voicedDm7F().voicing!, degreeIndex: 7 },
        };
        window.localStorage.setItem(
            `${STORAGE_PREFIX}harmony.sequence`,
            JSON.stringify([corrupted]),
        );

        const { result } = renderHook(() => useHarmonySettings());
        expect(result.current.settings.sequence).toEqual([]);
    });

    it('restores, imports, and rejects invalid diatonic extensions metadata', () => {
        const extended: ChordStep = {
            id: 'step-dm9-f',
            ...createVoicedStep('C', 'major', 1, 4, true, 1, true, [9, 13]),
            durationUnits: 2,
            pulses: 3,
        };
        const saved = makeSettings([extended, legacyStep()]);
        expect(isSequence([extended, legacyStep()])).toBe(true);
        expect(isHarmonySettings(saved)).toBe(true);

        const { result } = renderHook(() => useHarmonySettings());
        act(() => {
            result.current.restore(saved);
        });
        const stored = JSON.parse(
            window.localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)!,
        ) as ChordStep[];
        expect(stored[0].voicing?.extensions).toEqual([9, 13]);
        expect(stored[1].voicing).toBeUndefined();

        const baseSettings = makeSettings([extended]);
        const invalidCases = [
            { ...extended, voicing: { ...extended.voicing!, extensions: [] } },
            { ...extended, voicing: { ...extended.voicing!, extensions: [11, 9] } },
            { ...extended, voicing: { ...extended.voicing!, extensions: [9, 9] } },
            { ...extended, voicing: { ...extended.voicing!, sevenths: false, extensions: [9] } },
        ];
        for (const badStep of invalidCases) {
            expect(isSequence([badStep])).toBe(false);
            expect(isHarmonySettings({ ...baseSettings, sequence: [badStep] })).toBe(false);
        }
    });

    it('restores, imports, and rejects invalid applied dominant metadata while keeping legacy sequences', () => {
        const applied: ChordStep = {
            id: 'step-v7-ii',
            ...createVoicedStep('C', 'major', 1, 4, true, 1, false, {
                extensions: [9],
                applied: { kind: 'secondary', targetDegreeIndex: 1 },
            }),
            durationUnits: 2,
            pulses: 4,
        };
        const saved = makeSettings([applied, legacyStep()]);
        expect(isSequence([applied, legacyStep()])).toBe(true);
        expect(isHarmonySettings(saved)).toBe(true);

        const { result } = renderHook(() => useHarmonySettings());
        act(() => {
            result.current.restore(saved);
        });
        const stored = JSON.parse(
            window.localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)!,
        ) as ChordStep[];
        expect(stored[0].voicing?.applied).toEqual({ kind: 'secondary', targetDegreeIndex: 1 });
        expect(stored[1].voicing).toBeUndefined();

        // Functional enharmonic roots in sharp keys survive import and restore.
        const vOfIiiInE: ChordStep = {
            id: 'step-e-v7-iii',
            ...createVoicedStep('E', 'major', 2, 4, true, 0, false, {
                applied: { kind: 'secondary', targetDegreeIndex: 2 },
            }),
            durationUnits: 2,
        };
        expect(isSequence([vOfIiiInE])).toBe(true);
        expect(vOfIiiInE.voicing?.root).toBe('D#');

        const baseSettings = makeSettings([applied]);
        const invalidCases = [
            { ...applied, voicing: { ...applied.voicing!, sevenths: false } },
            { ...applied, voicing: { ...applied.voicing!, applied: { kind: 'other', targetDegreeIndex: 1 } } },
            { ...applied, voicing: { ...applied.voicing!, applied: { kind: 'secondary', targetDegreeIndex: 2 } } },
            { ...applied, voicing: { ...applied.voicing!, root: 'D' } },
        ];
        for (const badStep of invalidCases) {
            expect(isSequence([badStep])).toBe(false);
            expect(isHarmonySettings({ ...baseSettings, sequence: [badStep] })).toBe(false);
        }
    });

    it('restores, imports, and rejects invalid borrowed chord metadata', () => {
        const bVI: ChordStep = {
            id: 'step-bvi',
            ...createVoicedStep('C', 'major', 5, 4, true, 1, false, {
                extensions: [11],
                borrowed: { sourceMode: 'minor' },
            }),
            durationUnits: 2,
            pulses: 3,
        };
        const saved = makeSettings([bVI, legacyStep()]);
        expect(isSequence([bVI, legacyStep()])).toBe(true);
        expect(isHarmonySettings(saved)).toBe(true);

        const { result } = renderHook(() => useHarmonySettings());
        act(() => {
            result.current.restore(saved);
        });
        const stored = JSON.parse(
            window.localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)!,
        ) as ChordStep[];
        expect(stored[0].voicing?.borrowed).toEqual({ sourceMode: 'minor' });
        expect(stored[1].voicing).toBeUndefined();

        const baseSettings = makeSettings([bVI]);
        const invalidCases = [
            { ...bVI, voicing: { ...bVI.voicing!, applied: { kind: 'secondary', targetDegreeIndex: 5 } } },
            { ...bVI, voicing: { ...bVI.voicing!, borrowed: { sourceMode: 'major' } } },
            { ...bVI, voicing: { ...bVI.voicing!, borrowed: { sourceMode: 'locrian' } } },
            { ...bVI, voicing: { ...bVI.voicing!, root: 'A' } },
        ];
        for (const badStep of invalidCases) {
            expect(isSequence([badStep])).toBe(false);
            expect(isHarmonySettings({ ...baseSettings, sequence: [badStep] })).toBe(false);
        }
    });
});
