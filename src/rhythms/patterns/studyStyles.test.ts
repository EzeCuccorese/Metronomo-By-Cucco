import { describe, expect, it } from 'vitest';
import { isValidPattern } from '../patternLibrary';
import { STUDY_PATTERNS } from './studyStyles';

const EXPECTED_IDS = [
    'jazz_swing', 'pop_straight', 'funk_sixteenths', 'reggae_one_drop', 'tango_marcato',
    'seven_223', 'seven_322',
];

const stepsAt = (patternId: string, instrument: string) => {
    const pattern = STUDY_PATTERNS.find(({ id }) => id === patternId);
    if (!pattern) throw new Error(`Falta el patrón ${patternId}`);
    return pattern.steps.filter((step) => step.instrument === instrument);
};

describe('study percussion patterns', () => {
    it('exports the seven study patterns in the agreed order', () => {
        expect(STUDY_PATTERNS.map(({ id }) => id)).toEqual(EXPECTED_IDS);
        expect(new Set(EXPECTED_IDS).size).toBe(EXPECTED_IDS.length);
    });

    it('uses valid patterns, bounded grids, unique instrument attacks, and only local instrument covers', () => {
        for (const pattern of STUDY_PATTERNS) {
            expect(isValidPattern(pattern), pattern.id).toBe(true);
            expect(pattern.steps.length).toBeGreaterThan(0);
            expect(pattern.coverImage).toMatch(/^\/(genres|instruments)\/[\w-]+\.webp$/);

            const usedInstruments = new Set(pattern.steps.map(({ instrument }) => instrument));
            expect(new Set(pattern.instruments)).toEqual(usedInstruments);
            const attacks = pattern.steps.map(({ step, instrument }) => `${step}:${instrument}`);
            expect(new Set(attacks).size, pattern.id).toBe(attacks.length);
            for (const step of pattern.steps) {
                expect(step.step).toBeGreaterThanOrEqual(1);
                expect(step.step).toBeLessThanOrEqual(pattern.subdivision);
                expect(step.velocity).toBeGreaterThanOrEqual(0);
                expect(step.velocity).toBeLessThanOrEqual(1);
            }
        }
    });

    it('uses swing timing once on an eighth-note grid', () => {
        const swing = STUDY_PATTERNS[0];
        expect(swing.id).toBe('jazz_swing');
        expect(swing.timeSignature).toEqual([4, 4]);
        expect(swing.subdivision).toBe(8);
        expect(swing.subdivision / swing.timeSignature[0]).toBe(2);
        expect(swing.grooveType).toBe('swing_triplet');
        expect(swing.swingBase).toBe(0.15);
        expect(swing.steps.filter(({ instrument }) => instrument === 'ride').map(({ step }) => step))
            .toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        const rideVelocities = stepsAt('jazz_swing', 'ride').map(({ velocity }) => velocity);
        expect(rideVelocities).toEqual([0.82, 0.56, 0.68, 0.56, 0.78, 0.56, 0.68, 0.56]);
        expect(rideVelocities.filter((_, index) => index % 2 === 0).every((v) => v > 0.56)).toBe(true);
    });

    it('keeps pop straight and gives its backbeat stronger accents than the offbeat hi-hat', () => {
        const pop = STUDY_PATTERNS[1];
        expect(pop.grooveType).toBe('straight');
        expect(pop.swingBase).toBeUndefined();
        expect(stepsAt('pop_straight', 'snare').map(({ step }) => step)).toEqual([3, 7]);
        expect(stepsAt('pop_straight', 'snare').every(({ velocity }) => velocity > 0.8)).toBe(true);
        expect(stepsAt('pop_straight', 'hihat').filter(({ step }) => step % 2 === 0)
            .every(({ velocity }) => velocity < 0.5)).toBe(true);
    });

    it('places funk ghost notes below its main snare accents on a sixteenth grid', () => {
        const funk = STUDY_PATTERNS[2];
        expect(funk.subdivision).toBe(16);
        expect(funk.countingMode).toBe('1e&a');
        expect(stepsAt('funk_sixteenths', 'snare')).toEqual([
            expect.objectContaining({ step: 5, velocity: 0.88 }),
            expect.objectContaining({ step: 8, velocity: 0.34 }),
            expect.objectContaining({ step: 13, velocity: 0.92 }),
        ]);
    });

    it('drops kick and snare together on beat three for the reggae exercise', () => {
        expect(stepsAt('reggae_one_drop', 'kick').map(({ step }) => step)).toEqual([5]);
        expect(stepsAt('reggae_one_drop', 'snare').map(({ step }) => step)).toEqual([5]);
        expect(stepsAt('reggae_one_drop', 'hihat').map(({ step }) => step)).toEqual([2, 4, 6, 8]);
    });

    it('marks four tango supports with accents on beats one and three', () => {
        expect(stepsAt('tango_marcato', 'cajon').map(({ step }) => step)).toEqual([1, 3, 5, 7]);
        expect(stepsAt('tango_marcato', 'cajon').map(({ velocity }) => velocity)).toEqual([0.9, 0.58, 0.82, 0.58]);
        expect(stepsAt('tango_marcato', 'cajon').map(({ modifier }) => modifier))
            .toEqual(['parche', 'aro', 'parche', 'aro']);
    });

    it('keeps the two seven-step 7/8 accent groupings as tempo and instrument variants', () => {
        const twoTwoThree = STUDY_PATTERNS.find(({ id }) => id === 'seven_223');
        const threeTwoTwo = STUDY_PATTERNS.find(({ id }) => id === 'seven_322');
        if (!twoTwoThree || !threeTwoTwo) throw new Error('Faltan las variantes 7/8');

        expect(twoTwoThree.timeSignature).toEqual([7, 8]);
        expect(threeTwoTwo.timeSignature).toEqual([7, 8]);
        expect(twoTwoThree.subdivision).toBe(7);
        expect(threeTwoTwo.subdivision).toBe(7);
        expect(twoTwoThree.grouping).toEqual([2, 2, 3]);
        expect(threeTwoTwo.grouping).toEqual([3, 2, 2]);
        expect(twoTwoThree.recommendedTempo).toBe(threeTwoTwo.recommendedTempo);
        expect(twoTwoThree.instruments).toEqual(threeTwoTwo.instruments);
        expect(stepsAt('seven_223', 'kick').map(({ step }) => step)).toEqual([1, 3, 5]);
        expect(stepsAt('seven_322', 'kick').map(({ step }) => step)).toEqual([1, 4, 6]);
        expect(stepsAt('seven_223', 'hihat').map(({ step }) => step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(stepsAt('seven_322', 'hihat').map(({ step }) => step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('uses the requested provisional cover art and concise exercise descriptions', () => {
        expect(STUDY_PATTERNS.map(({ name }) => name)).toEqual([
            'Jazz swing', 'Pulso pop recto', 'Subdivisión funk', 'Reggae one drop', 'Tango marcato',
            'Acentos 7/8 · 2+2+3', 'Acentos 7/8 · 3+2+2',
        ]);
        expect(STUDY_PATTERNS.map(({ coverImage }) => coverImage)).toEqual([
            '/instruments/kick.webp', '/instruments/kick.webp', '/instruments/snare.webp',
            '/instruments/hihat.webp', '/genres/genre_milonga.webp',
            '/instruments/hihat.webp', '/instruments/hihat.webp',
        ]);
        expect(STUDY_PATTERNS.every(({ description }) => !description.includes(';'))).toBe(true);
    });
});
