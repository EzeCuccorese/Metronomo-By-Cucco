import { describe, expect, it } from 'vitest';
import { STUDY_PATTERNS } from '../../rhythms/patterns/studyStyles';
import { getRhythmGroupIndexAtStep } from '../rhythmGroupIndex';

describe('getRhythmGroupIndexAtStep', () => {
    it('maps every 7/8 step to its unequal 2+2+3 or 3+2+2 group', () => {
        const twoTwoThree = STUDY_PATTERNS.find(({ id }) => id === 'seven_223');
        const threeTwoTwo = STUDY_PATTERNS.find(({ id }) => id === 'seven_322');
        if (!twoTwoThree || !threeTwoTwo) throw new Error('Faltan las variantes 7/8');

        expect(Array.from({ length: 7 }, (_, step) => getRhythmGroupIndexAtStep(twoTwoThree, step)))
            .toEqual([0, 0, 1, 1, 2, 2, 2]);
        expect(Array.from({ length: 7 }, (_, step) => getRhythmGroupIndexAtStep(threeTwoTwo, step)))
            .toEqual([0, 0, 0, 1, 1, 2, 2]);
    });
});
