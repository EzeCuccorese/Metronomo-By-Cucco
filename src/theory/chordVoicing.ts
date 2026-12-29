import * as Note from '@tonaljs/note';
import type { AppliedDominant, BorrowedChord, ChordVoicing, DiatonicExtension, HarmonyStep } from './harmonicRhythm';
import { buildDiatonicChordModel, chordSymbol, type ModeId } from './harmony';

function pitchClassSignature(notes: readonly string[]): { bass: number; chromas: number[] } | null {
    const seen = new Set<number>();
    let bass: number | null = null;
    for (const note of notes) {
        const chroma = Note.chroma(note);
        if (!Number.isFinite(chroma)) return null;
        if (bass === null) bass = chroma;
        seen.add(chroma);
    }
    if (bass === null) return null;
    return { bass, chromas: [...seen].sort((a, b) => a - b) };
}

function samePitchClassSignature(left: readonly string[], right: readonly string[]): boolean {
    const a = pitchClassSignature(left);
    const b = pitchClassSignature(right);
    if (!a || !b || a.bass !== b.bass || a.chromas.length !== b.chromas.length) return false;
    return a.chromas.every((chroma, index) => chroma === b.chromas[index]);
}

export interface CreateVoicedStepOptions {
    extensions?: readonly DiatonicExtension[];
    applied?: AppliedDominant;
    borrowed?: BorrowedChord;
}

const isExtensionList = (
    value: readonly DiatonicExtension[] | CreateVoicedStepOptions | undefined,
): value is readonly DiatonicExtension[] => Array.isArray(value);

/**
 * Builds the chord degree, engine notes, and theoretical voicing metadata for a step
 * using the diatonic chord model.
 * Accepts either a legacy `extensions` array or `{ extensions, applied, borrowed }` as the 8th argument.
 */
export function createVoicedStep(
    rootKey: string,
    mode: ModeId,
    degreeIndex: number,
    octave: number,
    sevenths: boolean,
    inversion: number,
    leading: boolean,
    extensionsOrOptions?: readonly DiatonicExtension[] | CreateVoicedStepOptions,
): Pick<HarmonyStep, 'degree' | 'notes' | 'voicing'> {
    const options: CreateVoicedStepOptions = isExtensionList(extensionsOrOptions)
        ? { extensions: extensionsOrOptions }
        : (extensionsOrOptions ?? {});
    const model = buildDiatonicChordModel(rootKey, mode, degreeIndex, octave, {
        sevenths,
        inversion,
        extensions: options.extensions,
        applied: options.applied,
        borrowed: options.borrowed,
    });
    const voicing: ChordVoicing = {
        root: model.root,
        inversion: model.inversion,
        degreeIndex: model.degreeIndex,
        sevenths: model.sevenths,
        rootKey: model.rootKey,
        mode: model.mode,
        octave: model.octave,
        leading,
        ...(model.extensions && model.extensions.length > 0 ? { extensions: model.extensions } : {}),
        ...(model.applied ? { applied: model.applied } : {}),
        ...(model.borrowed ? { borrowed: model.borrowed } : {}),
    };
    return {
        degree: model.degree,
        notes: [...model.notes],
        voicing,
    };
}

/**
 * Returns the chord symbol for a harmony step. When voicing metadata is present and
 * matches the step's pitches, it uses the theoretical root and bass (e.g. `Dm7/F`).
 * If the notes drifted from the metadata (e.g. after legacy transposition), it anchors
 * to the known root when compatible or falls back to pitch-based detection.
 */
export function symbolForStep(step: HarmonyStep): string {
    const { voicing } = step;
    if (!voicing) return chordSymbol(step.notes);

    const model = buildDiatonicChordModel(
        voicing.rootKey,
        voicing.mode,
        voicing.degreeIndex,
        voicing.octave,
        {
            sevenths: voicing.sevenths,
            inversion: voicing.inversion,
            extensions: voicing.extensions,
            applied: voicing.applied,
            borrowed: voicing.borrowed,
        },
    );
    if (samePitchClassSignature(step.notes, model.notes)) {
        return model.symbol;
    }
    return chordSymbol(step.notes, voicing.root);
}
