import { describe, expect, it } from 'vitest';
import {
    DEFAULT_ARRANGEMENT_CUES,
    evaluateArrangementCue,
    getBarGroupBounds,
    isArrangementCues,
    resolveBarGrouping,
    stepToBarPosition,
} from './arrangementCues';
import type { ArrangementCues } from './arrangementCues';
import type { TimeSignature } from '../rhythms/meter';

const evaluateBarSteps = (
    cues: ArrangementCues,
    barIndex: number,
    timeSignature: TimeSignature,
    subdivision: number,
    grouping?: readonly number[],
    isFinalBar = false,
) => Array.from({ length: subdivision }, (_, step) =>
    evaluateArrangementCue(cues, {
        barIndex,
        timeSignature,
        grouping,
        positionInBar: stepToBarPosition(step, subdivision, timeSignature, grouping),
        isFinalBar,
    }),
);

describe('arrangementCues', () => {
    it('exports disabled defaults and validates strictly', () => {
        expect(DEFAULT_ARRANGEMENT_CUES).toEqual({
            intro: false,
            breakEvery: 0,
            ending: false,
        });
        expect(isArrangementCues(DEFAULT_ARRANGEMENT_CUES)).toBe(true);
        expect(isArrangementCues({ intro: true, breakEvery: 4, ending: false })).toBe(true);
        expect(isArrangementCues({ intro: false, breakEvery: 8, ending: true })).toBe(true);

        expect(isArrangementCues(null)).toBe(false);
        expect(isArrangementCues([])).toBe(false);
        expect(isArrangementCues({ intro: 'true', breakEvery: 0, ending: false })).toBe(false);
        expect(isArrangementCues({ intro: false, breakEvery: 2, ending: false })).toBe(false);
        expect(isArrangementCues({ intro: false, breakEvery: 16, ending: false })).toBe(false);
        expect(isArrangementCues({ intro: false, breakEvery: 4 })).toBe(false);
    });

    it('resolves simple, compound and explicit irregular groupings', () => {
        expect(resolveBarGrouping([4, 4])).toEqual([1, 1, 1, 1]);
        expect(resolveBarGrouping([6, 8])).toEqual([3, 3]);
        expect(resolveBarGrouping([7, 8], [2, 2, 3])).toEqual([2, 2, 3]);
        expect(resolveBarGrouping([7, 8], [3, 2, 2])).toEqual([3, 2, 2]);
        // Invalid grouping falls back safely to meter defaults.
        expect(resolveBarGrouping([4, 4], [0, 2])).toEqual([1, 1, 1, 1]);

        expect(getBarGroupBounds([4, 4])).toEqual({ totalUnits: 4, firstGroupEnd: 1, lastGroupStart: 3 });
        expect(getBarGroupBounds([6, 8])).toEqual({ totalUnits: 6, firstGroupEnd: 3, lastGroupStart: 3 });
        expect(getBarGroupBounds([7, 8], [2, 2, 3])).toEqual({ totalUnits: 7, firstGroupEnd: 2, lastGroupStart: 4 });
        expect(getBarGroupBounds([7, 8], [3, 2, 2])).toEqual({ totalUnits: 7, firstGroupEnd: 3, lastGroupStart: 5 });
    });

    it('plays full band when all cues are disabled', () => {
        const steps = evaluateBarSteps(DEFAULT_ARRANGEMENT_CUES, 0, [4, 4], 8, undefined, true);
        expect(steps.every(s => s.click && s.percussion && s.accompaniment && s.cue === 'normal')).toBe(true);
    });

    it('handles intro bar as percussion only with click intact and accompaniment muted', () => {
        const cues: ArrangementCues = { intro: true, breakEvery: 0, ending: false };
        const bar0 = evaluateBarSteps(cues, 0, [4, 4], 8);
        const bar1 = evaluateBarSteps(cues, 1, [4, 4], 8);

        expect(bar0.every(s => s.click && s.percussion && !s.accompaniment && s.cue === 'intro')).toBe(true);
        expect(bar1.every(s => s.click && s.percussion && s.accompaniment && s.cue === 'normal')).toBe(true);
    });

    it('mutes only the last musical group on break bars in 4/4 (every 4 and 8 bars)', () => {
        const every4: ArrangementCues = { intro: false, breakEvery: 4, ending: false };
        const every8: ArrangementCues = { intro: false, breakEvery: 8, ending: false };

        // Bar index 3 is the 4th musical bar. Steps 0..5 = beats 1..3, steps 6..7 = beat 4.
        const bar3 = evaluateBarSteps(every4, 3, [4, 4], 8);
        expect(bar3.map(s => s.cue)).toEqual([
            'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'break', 'break',
        ]);
        expect(bar3.slice(0, 6).every(s => s.click && s.percussion && s.accompaniment)).toBe(true);
        expect(bar3.slice(6).every(s => s.click && !s.percussion && !s.accompaniment)).toBe(true);

        // With breakEvery: 8, bar 3 stays normal and bar 7 breaks on beat 4.
        expect(evaluateBarSteps(every8, 3, [4, 4], 8).every(s => s.cue === 'normal')).toBe(true);
        expect(evaluateBarSteps(every8, 7, [4, 4], 8).map(s => s.cue)).toEqual([
            'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'break', 'break',
        ]);
    });

    it('respects compound 6/8 grouping (3+3) for break and ending cues', () => {
        const breakCues: ArrangementCues = { intro: false, breakEvery: 4, ending: false };
        const endingCues: ArrangementCues = { intro: false, breakEvery: 0, ending: true };

        // 6/8 with subdivision 6: steps 0..2 = first dotted quarter, steps 3..5 = second dotted quarter.
        const breakBar = evaluateBarSteps(breakCues, 3, [6, 8], 6);
        expect(breakBar.map(s => s.cue)).toEqual(['normal', 'normal', 'normal', 'break', 'break', 'break']);
        expect(breakBar.every(s => s.click)).toBe(true);

        const finalBar = evaluateBarSteps(endingCues, 3, [6, 8], 6, undefined, true);
        expect(finalBar.map(s => s.cue)).toEqual(['ending', 'ending', 'ending', 'ending_tail', 'ending_tail', 'ending_tail']);
        expect(finalBar.slice(0, 3).every(s => s.percussion && s.accompaniment)).toBe(true);
        expect(finalBar.slice(3).every(s => s.click && !s.percussion && !s.accompaniment)).toBe(true);
    });

    it('respects irregular 7/8 groupings 2+2+3 and 3+2+2 for break and ending cues', () => {
        const breakCues: ArrangementCues = { intro: false, breakEvery: 4, ending: false };
        const endingCues: ArrangementCues = { intro: false, breakEvery: 0, ending: true };

        // 2+2+3: first group is steps 0..1, last group is steps 4..6.
        const break223 = evaluateBarSteps(breakCues, 3, [7, 8], 7, [2, 2, 3]);
        expect(break223.map(s => s.cue)).toEqual([
            'normal', 'normal', 'normal', 'normal', 'break', 'break', 'break',
        ]);
        const end223 = evaluateBarSteps(endingCues, 3, [7, 8], 7, [2, 2, 3], true);
        expect(end223.map(s => s.cue)).toEqual([
            'ending', 'ending', 'ending_tail', 'ending_tail', 'ending_tail', 'ending_tail', 'ending_tail',
        ]);

        // 3+2+2: first group is steps 0..2, last group is steps 5..6.
        const break322 = evaluateBarSteps(breakCues, 3, [7, 8], 7, [3, 2, 2]);
        expect(break322.map(s => s.cue)).toEqual([
            'normal', 'normal', 'normal', 'normal', 'normal', 'break', 'break',
        ]);
        const end322 = evaluateBarSteps(endingCues, 3, [7, 8], 7, [3, 2, 2], true);
        expect(end322.map(s => s.cue)).toEqual([
            'ending', 'ending', 'ending', 'ending_tail', 'ending_tail', 'ending_tail', 'ending_tail',
        ]);
    });

    it('prioritizes ending over intro and break when the final bar is known', () => {
        const cues: ArrangementCues = { intro: true, breakEvery: 4, ending: true };
        const bar0Final = evaluateBarSteps(cues, 0, [4, 4], 4, undefined, true);
        expect(bar0Final.map(s => s.cue)).toEqual(['ending', 'ending_tail', 'ending_tail', 'ending_tail']);
        expect(bar0Final[0]).toEqual({ click: true, percussion: true, accompaniment: true, cue: 'ending' });
        expect(bar0Final[1]).toEqual({ click: true, percussion: false, accompaniment: false, cue: 'ending_tail' });
    });
});
