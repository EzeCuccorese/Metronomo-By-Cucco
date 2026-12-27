import { test, expect, openApp } from './fixtures';

const LEGACY_CHANNELS = [
    'bombo', 'clave', 'shaker', 'kick', 'snare', 'hihat', 'click', 'synth', 'piano',
].map(id => ({
    id,
    name: id.toUpperCase(),
    volume: id === 'synth' ? 0.4 : 0.8,
    pan: id === 'synth' ? -0.25 : 0,
    isMuted: id === 'synth',
}));

function reverseObjectKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(reverseObjectKeys);
    if (typeof value !== 'object' || value === null) return value;
    const entries = Object.entries(value as Record<string, unknown>).reverse();
    return Object.fromEntries(entries.map(([key, entry]) => [key, reverseObjectKeys(entry)]));
}

function syntheticLegacyExercise(overrides: Record<string, unknown> = {}) {
    return {
        id: 'ex-legacy-9ch',
        title: 'Zamba 9 canales',
        notes: 'Original',
        comfortable: 72,
        minutes: 15,
        pattern: {
            id: 'zamba',
            name: 'Zamba',
            description: 'Patrón sintético de prueba',
            coverImage: '/genres/genre_zamba.webp',
            timeSignature: [3, 4],
            subdivision: 12,
            instruments: ['bombo_leguero'],
            grooveType: 'zamba_tradicional',
            countingMode: 'numbers',
            recommendedTempo: 90,
            steps: [
                { step: 1, instrument: 'bombo_leguero', velocity: 0.72, modifier: 'aro' },
                { step: 5, instrument: 'bombo_leguero', velocity: 0.9, modifier: 'parche' },
            ],
        },
        bpm: 66,
        trainer: { active: false, startBpm: 60, targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        silence: { active: false, chance: 0.3 },
        formas: { enabled: false, genre: 'Zamba', introBars: 8 },
        harmony: {
            rootKey: 'A',
            mode: 'minor',
            octave: 4,
            volume: 0.3,
            style: 'band_zamba',
            sevenths: false,
            sequence: [
                { id: 'c1', degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 2 },
                { id: 'c2', degree: 'V', notes: ['G3', 'B3', 'D4'], durationUnits: 2 },
            ],
        },
        channels: LEGACY_CHANNELS,
        solo: ['synth'],
        elapsedMs: 10000,
        playingMs: 6000,
        ...overrides,
    };
}

function archiveJson(exercise: unknown) {
    return JSON.stringify({
        version: 1,
        exercises: [exercise],
        routines: [],
        history: [],
        songs: [],
        cursor: null,
    });
}

test('re-imports a 9-channel backup with reordered JSON keys without duplicating, and keeps genuine differences', async ({ page }) => {
    await openApp(page);
    await page.goto('/#sala');
    const room = page.getByTestId('room');
    await room.getByText('Respaldo').click();

    const dialog = page.getByRole('dialog');
    const fileInput = dialog.locator('input[type="file"]');

    const baseExercise = syntheticLegacyExercise();
    await fileInput.setInputFiles({
        name: 'legacy-9ch.json',
        mimeType: 'application/json',
        buffer: Buffer.from(archiveJson(baseExercise)),
    });
    await expect(dialog).toContainText('Ejercicios · 1');
    await expect(dialog).toContainText('0 diferencias');
    await dialog.getByRole('button', { name: 'Combinar y mantener mi posición' }).click();
    await expect(dialog.getByRole('status')).toContainText('Bibliotecas combinadas');

    // Re-import equivalent 9-channel archive with reversed property order at every depth.
    await fileInput.setInputFiles({
        name: 'legacy-9ch-reordered.json',
        mimeType: 'application/json',
        buffer: Buffer.from(archiveJson(reverseObjectKeys(baseExercise))),
    });
    await expect(dialog).toContainText('Ejercicios · 1');
    await expect(dialog).toContainText('0 diferencias');
    await dialog.getByRole('button', { name: 'Combinar y mantener mi posición' }).click();
    await expect(dialog.getByRole('status')).toContainText('Bibliotecas combinadas');

    // Positive control: a legitimate content difference must keep both versions.
    await fileInput.setInputFiles({
        name: 'legacy-9ch-edited.json',
        mimeType: 'application/json',
        buffer: Buffer.from(archiveJson(syntheticLegacyExercise({ notes: 'Editado en otro equipo' }))),
    });
    await expect(dialog).toContainText('Ejercicios · 2');
    await expect(dialog).toContainText('1 diferencias');
    await dialog.getByRole('button', { name: 'Combinar y mantener mi posición' }).click();
    await expect(dialog.getByRole('status')).toContainText('Bibliotecas combinadas');

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('metronomo:v1:study.exercises.v1') || '[]'));
    expect(stored).toHaveLength(2);
    expect(stored.map((item: { id: string }) => item.id)).toEqual(['ex-legacy-9ch', 'ex-legacy-9ch~2']);
});
