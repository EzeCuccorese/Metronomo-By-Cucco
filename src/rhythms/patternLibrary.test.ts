import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
    CUSTOM_PATTERN_ID, DEFAULT_CUSTOM_PATTERN, METRONOME_PATTERN_ID, getBasePattern, isMetronomePattern,
    isValidOverrides, isValidPattern, normalizePatternId, resolvePattern, sanitizeOverrides, withUsedInstruments
} from './patternLibrary';
import { PRESET_PATTERNS, type RhythmPattern } from './RhythmPatterns';
import { usePersistentState } from '../hooks/usePersistentState';
import { STORAGE_PREFIX } from '../state/storage';

describe('patternLibrary', () => {
    it('resolves aliases, presets, the custom pattern and unknown ids', () => {
        expect(normalizePatternId('metronome')).toBe(METRONOME_PATTERN_ID);
        expect(getBasePattern('metronome')?.id).toBe(METRONOME_PATTERN_ID);
        expect(getBasePattern(CUSTOM_PATTERN_ID)).toBe(DEFAULT_CUSTOM_PATTERN);
        expect(getBasePattern('nope')).toBeUndefined();
        expect(resolvePattern('nope', {})).toBe(PRESET_PATTERNS[0]);
    });

    it('prefers user overrides over the built-in preset', () => {
        const edited = { ...PRESET_PATTERNS[0], steps: [] };
        expect(resolvePattern(PRESET_PATTERNS[0].id, { [edited.id]: edited })).toBe(edited);
    });

    it('recognises the metronome preset (C1 regression: it used to be compared against a wrong id)', () => {
        const metronome = PRESET_PATTERNS.find(p => p.id === METRONOME_PATTERN_ID)!;
        expect(isMetronomePattern(metronome)).toBe(true);
        expect(isMetronomePattern(PRESET_PATTERNS.find(p => p.id === 'rock_basic')!)).toBe(false);
    });

    it('accepts every preset as a valid stored pattern', () => {
        PRESET_PATTERNS.forEach(p => expect(isValidPattern(p), p.id).toBe(true));
        expect(isValidPattern(DEFAULT_CUSTOM_PATTERN)).toBe(true);
    });

    it('rejects corrupted stored patterns', () => {
        const base = PRESET_PATTERNS[0];
        expect(isValidPattern(null)).toBe(false);
        expect(isValidPattern({ ...base, timeSignature: [4] })).toBe(false);
        expect(isValidPattern({ ...base, subdivision: 0 })).toBe(false);
        expect(isValidPattern({ ...base, instruments: ['theremin'] })).toBe(false);
        expect(isValidPattern({ ...base, steps: [{ step: 99, instrument: 'kick', velocity: 1 }] })).toBe(false);
        expect(isValidPattern({ ...base, steps: [{ step: 1, instrument: 'kick', velocity: 9 }] })).toBe(false);
        const seven = PRESET_PATTERNS.find(p => p.id === 'seven_223')!;
        expect(isValidPattern({ ...seven, grouping: '2+2+3' })).toBe(false);
        expect(isValidPattern({ ...seven, grouping: [] })).toBe(false);
        expect(isValidPattern({ ...seven, grouping: [2, 2, 2] })).toBe(false);
        expect(isValidPattern({ ...seven, grouping: [-1, 3, 5] })).toBe(false);
        expect(isValidPattern({ ...seven, grouping: [2.5, 2.5, 2] })).toBe(false);
        expect(isValidPattern({ ...seven, subdivision: 8 })).toBe(false);
        expect(isValidPattern({ ...seven, grouping: undefined, subdivision: 7 })).toBe(true);
        expect(isValidPattern({ ...seven, grouping: undefined, subdivision: 14 })).toBe(true);
        expect(isValidPattern({ ...seven, grouping: undefined, subdivision: 8 })).toBe(false);
        expect(isValidOverrides({ rock_basic: base })).toBe(true);
        expect(isValidOverrides({ wrong_key: base })).toBe(false);
        expect(isValidOverrides([])).toBe(false);
    });

    it('adds instruments used by steps to the instrument list', () => {
        const p = { ...DEFAULT_CUSTOM_PATTERN, steps: [{ step: 1, instrument: 'cajon' as const, velocity: 1 }] };
        expect(withUsedInstruments(p).instruments).toContain('cajon');
        expect(withUsedInstruments(DEFAULT_CUSTOM_PATTERN)).toBe(DEFAULT_CUSTOM_PATTERN);
    });

    it('validates optional fields that reach the audio engine', () => {
        const base = PRESET_PATTERNS[0];
        expect(isValidPattern({ ...base, recommendedTempo: 'fast' })).toBe(false);
        expect(isValidPattern({ ...base, recommendedTempo: 5000 })).toBe(false);
        expect(isValidPattern({ ...base, swingBase: 3 })).toBe(false);
        expect(isValidPattern({ ...base, grooveType: 'polka' })).toBe(false);
        expect(isValidPattern({ ...base, countingMode: 'abc' })).toBe(false);
        expect(isValidPattern({ ...base, recommendedTempo: undefined, grooveType: undefined })).toBe(true);
    });

    it('drops only the broken stored edits and keeps the rest', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const good = { ...PRESET_PATTERNS[0], steps: [] };
        const broken = { ...PRESET_PATTERNS[1], instruments: ['theremin'] };
        expect(sanitizeOverrides({ [good.id]: good, [broken.id]: broken })).toEqual({ [good.id]: good });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(sanitizeOverrides('nope')).toBeUndefined();
        warn.mockRestore();
    });

    it('starts with valid overrides when stored overrides contain corrupt groupings', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const valid = { ...PRESET_PATTERNS[0], steps: [] };
        const invalidGrouping = { ...PRESET_PATTERNS.find(p => p.id === 'seven_223')!, grouping: '2+2+3' };
        const invalidGrid = { ...DEFAULT_CUSTOM_PATTERN, timeSignature: [7, 8] as [number, number], subdivision: 8 };
        localStorage.setItem(STORAGE_PREFIX + 'patternOverrides', JSON.stringify({
            [valid.id]: valid,
            [invalidGrouping.id]: invalidGrouping,
            [invalidGrid.id]: invalidGrid,
        }));

        const { result, unmount } = renderHook(() =>
            usePersistentState<Record<string, RhythmPattern>>('patternOverrides', {}, { sanitize: sanitizeOverrides }),
        );

        expect(result.current[0]).toEqual({ [valid.id]: valid });
        expect(JSON.parse(localStorage.getItem(STORAGE_PREFIX + 'patternOverrides')!)).toEqual({
            [valid.id]: valid,
            [invalidGrouping.id]: invalidGrouping,
            [invalidGrid.id]: invalidGrid,
        });
        unmount();
        localStorage.removeItem(STORAGE_PREFIX + 'patternOverrides');
        warn.mockRestore();
    });
});
