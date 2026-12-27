import { describe, expect, it } from 'vitest';
import { DEFAULT_ARRANGEMENT_CUES } from './arrangementCues';
import {
    clipAccompanimentDuration,
    filterNotesForCues,
    getPercussionCutWindow,
    hasActiveCues,
} from './cueScheduling';
import type { ScheduledNote } from './piano/melody';

describe('cueScheduling', () => {
    it('detects active vs disabled arrangement cues', () => {
        expect(hasActiveCues(undefined)).toBe(false);
        expect(hasActiveCues(DEFAULT_ARRANGEMENT_CUES)).toBe(false);
        expect(hasActiveCues({ ...DEFAULT_ARRANGEMENT_CUES, intro: true })).toBe(true);
        expect(hasActiveCues({ ...DEFAULT_ARRANGEMENT_CUES, breakEvery: 4 })).toBe(true);
        expect(hasActiveCues({ ...DEFAULT_ARRANGEMENT_CUES, ending: true })).toBe(true);
    });

    it('drops notes starting in a break and clips notes crossing the boundary in 4/4', () => {
        const cues = { intro: false, breakEvery: 4 as const, ending: false };
        const context = {
            barIndex: 3,
            timeSignature: [4, 4] as [number, number],
            slotStartSeconds: 0,
            barDurationSeconds: 2.0,
            isFinalBar: false,
        };
        const notes: ScheduledNote[] = [
            { midi: 48, offset: 0.0, duration: 0.4, velocity: 0.7 },
            { midi: 52, offset: 1.0, duration: 0.9, velocity: 0.7 }, // crosses 1.5 s break start
            { midi: 55, offset: 1.5, duration: 0.4, velocity: 0.7 }, // starts inside break
        ];

        const filtered = filterNotesForCues(notes, cues, context);
        expect(filtered).toEqual([
            { midi: 48, offset: 0.0, duration: 0.4, velocity: 0.7 },
            { midi: 52, offset: 1.0, duration: 0.5, velocity: 0.7 },
        ]);
    });

    it('handles ending hit window and mutes tail in compound 6/8', () => {
        const cues = { intro: false, breakEvery: 0 as const, ending: true };
        const context = {
            barIndex: 1,
            timeSignature: [6, 8] as [number, number],
            slotStartSeconds: 0,
            barDurationSeconds: 1.5,
            isFinalBar: true,
        };

        expect(clipAccompanimentDuration(cues, context, 0.0, 1.5)).toBeCloseTo(0.75, 9);
        expect(clipAccompanimentDuration(cues, context, 0.5, 0.5)).toBeCloseTo(0.25, 9);
        expect(clipAccompanimentDuration(cues, context, 0.75, 0.5)).toBe(0);
    });

    it('returns original array untouched when cues are undefined or default', () => {
        const notes: ScheduledNote[] = [{ midi: 60, offset: 0, duration: 0.5, velocity: 0.8 }];
        const context = {
            barIndex: 0,
            timeSignature: [4, 4] as [number, number],
            slotStartSeconds: 0,
            barDurationSeconds: 2.0,
            isFinalBar: false,
        };

        expect(filterNotesForCues(notes, undefined, context)).toBe(notes);
        expect(filterNotesForCues(notes, DEFAULT_ARRANGEMENT_CUES, context)).toBe(notes);
    });

    it('computes percussion cut windows for breaks and known final bars', () => {
        expect(getPercussionCutWindow(undefined, {
            barIndex: 3,
            timeSignature: [4, 4],
            barDurationSeconds: 2.0,
            isFinalBar: false,
        })).toBeNull();

        expect(getPercussionCutWindow({ intro: false, breakEvery: 4, ending: false }, {
            barIndex: 2,
            timeSignature: [4, 4],
            barDurationSeconds: 2.0,
            isFinalBar: false,
        })).toBeNull();

        expect(getPercussionCutWindow({ intro: false, breakEvery: 4, ending: false }, {
            barIndex: 3,
            timeSignature: [4, 4],
            barDurationSeconds: 2.0,
            isFinalBar: false,
        })).toEqual({ startOffsetSeconds: 1.5, endOffsetSeconds: 2.0 });

        expect(getPercussionCutWindow({ intro: false, breakEvery: 0, ending: true }, {
            barIndex: 1,
            timeSignature: [6, 8],
            barDurationSeconds: 1.5,
            isFinalBar: true,
        })).toEqual({ startOffsetSeconds: 0.75, endOffsetSeconds: 1.5 });
    });
});
