import { describe, it, expect } from 'vitest';
import { createVoicedStep, symbolForStep } from './chordVoicing';
import { isHarmonyStep, type HarmonyStep } from './harmonicRhythm';
import { buildDiatonicChordModel, chordSymbol } from './harmony';

describe('chordVoicing', () => {
    it('creates a first-inversion Dm7/F step using the diatonic chord model', () => {
        const voiced = createVoicedStep('C', 'major', 1, 4, true, 1, false);
        const step: HarmonyStep = { ...voiced, durationUnits: 2, pulses: 4 };

        expect(step.degree).toBe('ii7');
        expect(step.notes).toEqual(['F4', 'A4', 'C5', 'D5']);
        expect(step.voicing).toEqual({
            root: 'D',
            inversion: 1,
            degreeIndex: 1,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: false,
        });
        expect(isHarmonyStep(step)).toBe(true);
        expect(symbolForStep(step)).toBe('Dm7/F');
    });

    it('supports triad and seventh inversions and clamps out-of-range inversions', () => {
        const triad1 = createVoicedStep('C', 'major', 0, 4, false, 1, true);
        expect(triad1.notes).toEqual(['E4', 'G4', 'C5']);
        expect(triad1.voicing?.inversion).toBe(1);
        expect(triad1.voicing?.leading).toBe(true);
        expect(symbolForStep({ ...triad1, durationUnits: 2 })).toBe('C/E');

        const triadClamped = createVoicedStep('C', 'major', 0, 4, false, 5, false);
        expect(triadClamped.voicing?.inversion).toBe(2);
        expect(triadClamped.notes).toEqual(['G4', 'C5', 'E5']);
        expect(symbolForStep({ ...triadClamped, durationUnits: 2 })).toBe('C/G');

        const seventh3 = createVoicedStep('C', 'major', 1, 4, true, 3, true);
        expect(seventh3.voicing?.inversion).toBe(3);
        expect(seventh3.notes).toEqual(['C5', 'D5', 'F5', 'A5']);
        expect(symbolForStep({ ...seventh3, durationUnits: 2 })).toBe('Dm7/C');

        const seventhClamped = createVoicedStep('C', 'major', 1, 4, true, 9, false);
        expect(seventhClamped.voicing?.inversion).toBe(3);

        const negativeClamped = createVoicedStep('C', 'major', 1, 4, true, -2, false);
        expect(negativeClamped.voicing?.inversion).toBe(0);
        expect(symbolForStep({ ...negativeClamped, durationUnits: 2 })).toBe('Dm7');
    });

    it('preserves theoretical root and bass spelling for double-accidental chords', () => {
        const model = buildDiatonicChordModel('G#', 'harmonic_minor', 6, 4, {
            sevenths: true,
            inversion: 1,
        });
        const voiced = createVoicedStep('G#', 'harmonic_minor', 6, 4, true, 1, false);
        const step: HarmonyStep = { ...voiced, durationUnits: 2 };

        expect(model.root).toBe('F##');
        expect(step.voicing?.root).toBe('F##');
        expect(symbolForStep(step)).toBe(model.symbol);
        expect(symbolForStep(step)).toContain(`${model.baseSymbol}/${model.bass}`);
    });

    it('falls back to pitch-based detection for legacy steps without voicing', () => {
        const legacy: HarmonyStep = {
            degree: 'ii7',
            notes: ['F4', 'A4', 'C5', 'D5'],
            durationUnits: 2,
        };
        expect(symbolForStep(legacy)).toBe(chordSymbol(legacy.notes));
    });

    it('uses the known root when voicing inversion drifts and avoids stale symbols when transposed', () => {
        const base = createVoicedStep('C', 'major', 1, 4, true, 0, false);
        const driftedInversion: HarmonyStep = {
            ...base,
            notes: ['F4', 'A4', 'C5', 'D5'],
            durationUnits: 2,
        };
        expect(symbolForStep(driftedInversion)).toBe('Dm7/F');

        const transposedWithoutVoicingUpdate: HarmonyStep = {
            ...base,
            notes: ['G4', 'B4', 'D5', 'E5'],
            durationUnits: 2,
        };
        expect(symbolForStep(transposedWithoutVoicingUpdate)).toBe(
            chordSymbol(['G4', 'B4', 'D5', 'E5'], 'D'),
        );
    });

    it('creates and formats voiced steps with optional diatonic extensions without adding empty arrays', () => {
        const withoutExt = createVoicedStep('C', 'major', 1, 4, true, 1, false);
        expect('extensions' in withoutExt.voicing!).toBe(false);

        const emptyExt = createVoicedStep('C', 'major', 1, 4, true, 1, false, []);
        expect('extensions' in emptyExt.voicing!).toBe(false);

        const dm9F = createVoicedStep('C', 'major', 1, 4, true, 1, true, [9]);
        const step: HarmonyStep = { ...dm9F, durationUnits: 2, pulses: 3 };
        expect(step.voicing?.extensions).toEqual([9]);
        expect(step.notes).toEqual(['F4', 'A4', 'C5', 'D5', 'E5']);
        expect(isHarmonyStep(step)).toBe(true);
        expect(symbolForStep(step)).toBe('Dm9/F');

        const fmaj7Sharp11 = createVoicedStep('C', 'major', 3, 4, true, 1, false, [11]);
        expect(symbolForStep({ ...fmaj7Sharp11, durationUnits: 2 })).toBe('Fmaj7(#11)/A');

        const em7b9 = createVoicedStep('C', 'major', 2, 4, true, 1, false, [9]);
        expect(symbolForStep({ ...em7b9, durationUnits: 2 })).toBe('Em7(b9)/G');

        const gapped = createVoicedStep('C', 'major', 1, 4, true, 1, false, [9, 13]);
        expect(symbolForStep({ ...gapped, durationUnits: 2 })).toBe('Dm7(9,13)/F');
    });

    it('creates and formats secondary dominants and tritone substitutions without polluting diatonic steps', () => {
        const diatonic = createVoicedStep('C', 'major', 1, 4, true, 0, false);
        expect('applied' in diatonic.voicing!).toBe(false);

        const vOfIi = createVoicedStep('C', 'major', 1, 4, true, 1, false, {
            applied: { kind: 'secondary', targetDegreeIndex: 1 },
        });
        expect(vOfIi.degree).toBe('V7/ii');
        expect(vOfIi.voicing?.root).toBe('A');
        expect(vOfIi.voicing?.applied).toEqual({ kind: 'secondary', targetDegreeIndex: 1 });
        expect(isHarmonyStep({ ...vOfIi, durationUnits: 2 })).toBe(true);
        expect(symbolForStep({ ...vOfIi, durationUnits: 2 })).toBe('A7/C#');

        const subVOfI = createVoicedStep('C', 'major', 0, 4, true, 1, true, {
            extensions: [11],
            applied: { kind: 'tritone', targetDegreeIndex: 0 },
        });
        expect(subVOfI.degree).toBe('subV7/I');
        expect(subVOfI.voicing?.root).toBe('Db');
        expect(isHarmonyStep({ ...subVOfI, durationUnits: 2 })).toBe(true);
        expect(symbolForStep({ ...subVOfI, durationUnits: 2 })).toBe('Db7(#11)/F');
    });

    it('creates and formats borrowed chords without adding borrowed metadata to diatonic steps', () => {
        const diatonic = createVoicedStep('C', 'major', 3, 4, false, 0, false);
        expect('borrowed' in diatonic.voicing!).toBe(false);

        const iv = createVoicedStep('C', 'major', 3, 4, false, 1, false, {
            borrowed: { sourceMode: 'minor' },
        });
        expect(iv.degree).toBe('iv');
        expect(iv.voicing?.borrowed).toEqual({ sourceMode: 'minor' });
        expect(isHarmonyStep({ ...iv, durationUnits: 2 })).toBe(true);
        expect(symbolForStep({ ...iv, durationUnits: 2 })).toBe('Fm/Ab');

        const bVImaj7 = createVoicedStep('C', 'major', 5, 4, true, 1, true, {
            extensions: [11],
            borrowed: { sourceMode: 'minor' },
        });
        expect(bVImaj7.degree).toBe('bVImaj7');
        expect(symbolForStep({ ...bVImaj7, durationUnits: 2 })).toBe('Abmaj7(#11)/C');
    });
});
