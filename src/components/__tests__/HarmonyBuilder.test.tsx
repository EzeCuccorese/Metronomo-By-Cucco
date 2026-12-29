import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import HarmonyBuilder from '../HarmonyBuilder';
import { useHarmonySync } from '../../hooks/useEngineSync';
import { STORAGE_PREFIX } from '../../state/storage';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';

/** What App does: the card edits the saved harmony, `useHarmonySync` sends it to the engine. */
function Synced({
    engine,
    meter,
    grouping,
    isPlaying = false,
}: {
    engine: { setHarmonyProgression: (p: string[][]) => void; setHarmonyVolume: (v: number) => void; setAccompanimentStyle: (s: never) => void };
    meter?: [number, number];
    grouping?: readonly number[];
    isPlaying?: boolean;
}) {
    useHarmonySync(engine as never);
    return <HarmonyBuilder meter={meter} grouping={grouping} isPlaying={isPlaying} />;
}

const renderBuilder = (meter?: [number, number], grouping?: readonly number[], isPlaying = false) => {
    const store = createPlaybackStore();
    const onUpdateProgression = vi.fn();
    render(
        <PlaybackContext.Provider value={store}>
            <Synced
                engine={{ setHarmonyProgression: onUpdateProgression, setHarmonyVolume: vi.fn(), setAccompanimentStyle: vi.fn() }}
                meter={meter}
                grouping={grouping}
                isPlaying={isPlaying}
            />
        </PlaybackContext.Provider>,
    );
    return { onUpdateProgression, store };
};

const choose = async (name: string, option: string | RegExp) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByText(option));
};

const stored = (key: string) => JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${key}`) ?? 'null');

describe('HarmonyBuilder (Tonal.js)', () => {
    beforeEach(() => localStorage.clear());
    afterEach(cleanup);

    it('keeps a progression saved by the previous version (settings and sequence)', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.key`, JSON.stringify('Eb'));
        localStorage.setItem(`${STORAGE_PREFIX}harmony.mode`, JSON.stringify('mixolydian'));
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { id: 'a', degree: 'I', durationUnits: 2, notes: ['Eb4', 'G4', 'Bb4'] },
            { id: 'b', degree: 'v', durationUnits: 4, notes: ['Bb4', 'D5', 'F5'] },
        ]));
        const { onUpdateProgression } = renderBuilder();
        expect(screen.getAllByTestId('harmony-step')).toHaveLength(2);
        // Old steps carry no symbol: it is derived from their notes.
        expect(screen.getAllByTestId('harmony-symbol').map(e => e.textContent)).toEqual(['Eb', 'Bb']);
        expect(onUpdateProgression.mock.calls.at(-1)![0]).toHaveLength(6);
        expect(screen.getByRole('combobox', { name: 'Modo' })).toHaveTextContent('Mixolidio');
        expect(screen.getByRole('switch', { name: 'Séptimas' })).not.toBeChecked();
    });

    it('toggles the shared next-chord display preference without changing harmony or playback state', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { id: 'first', degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { id: 'second', degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { onUpdateProgression, store } = renderBuilder(undefined, undefined, true);
        act(() => store.update({ step: 3, chordIndex: 1 }));
        const playbackBefore = store.getSnapshot();
        const sequenceBefore = localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`);
        const syncCallsBefore = onUpdateProgression.mock.calls.length;
        const toggle = screen.getByRole('switch', { name: 'Mostrar próximo acorde' });

        expect(toggle).toBeChecked();
        fireEvent.click(toggle);

        expect(toggle).not.toBeChecked();
        expect(stored('ui.showUpcomingChord.v1')).toBe(false);
        expect(screen.getAllByTestId('harmony-step')).toHaveLength(2);
        expect(store.getSnapshot()).toEqual(playbackBefore);
        expect(localStorage.getItem(`${STORAGE_PREFIX}harmony.sequence`)).toBe(sequenceBefore);
        expect(onUpdateProgression).toHaveBeenCalledTimes(syncCallsBefore);
    });

    it('falls back to defaults when a stored mode is unknown', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.mode`, JSON.stringify('bebop'));
        renderBuilder();
        expect(screen.getByRole('combobox', { name: 'Modo' })).toHaveTextContent('Mayor');
    });

    it('offers every mode and shows chord symbols under the degrees', async () => {
        renderBuilder();
        expect(screen.getByText('Dm')).toBeInTheDocument();
        await choose('Modo', 'Frigio (Flamenco)');
        expect(screen.getByText('II')).toBeInTheDocument(); // Frigio: the Neapolitan-flavoured II (Reb)
        expect(screen.getByText('Db')).toBeInTheDocument();
        await choose('Modo', 'Menor armónica');
        expect(screen.getByText('V')).toBeInTheDocument();
        expect(screen.getByText('G')).toBeInTheDocument();
        expect(stored('harmony.mode')).toBe('harmonic_minor');
    });

    it('adds seventh chords with the Séptimas toggle and persists it', () => {
        const { onUpdateProgression } = renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(stored('harmony.sevenths')).toBe(true);
        fireEvent.click(screen.getByText('V7'));
        const [step] = screen.getAllByTestId('harmony-step');
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('G7');
        expect(onUpdateProgression.mock.calls.at(-1)![0][0]).toEqual(['G4', 'B4', 'D5', 'F5']);
    });

    it('keeps the active chord and shows explicit group durations in 7/8', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            { id: 'a', degree: 'I', durationUnits: 2, notes: ['C4', 'E4', 'G4'] },
            { id: 'b', degree: 'V', durationUnits: 2, notes: ['G3', 'B3', 'D4'] },
        ]));
        const { store } = renderBuilder([7, 8], [2, 2, 3], true);
        act(() => store.update({ chordIndex: 7 }));

        expect(screen.getByText(/7\/8 · 3 grupos de corcheas \(2\+2\+3\) por compás/)).toBeInTheDocument();
        const steps = screen.getAllByTestId('harmony-step');
        expect(steps[0]).toHaveAttribute('data-active', 'false');
        expect(steps[1]).toHaveAttribute('data-active', 'true');
    });

    it('offers valid inversions for triads and sevenths and clamps 3ª inv. when disabling Séptimas', async () => {
        renderBuilder();
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Inversión' }));
        const triadList = await screen.findByRole('listbox');
        expect(within(triadList).getByRole('option', { name: 'Fundamental' })).toBeInTheDocument();
        expect(within(triadList).getByRole('option', { name: '1ª inv.' })).toBeInTheDocument();
        expect(within(triadList).getByRole('option', { name: '2ª inv.' })).toBeInTheDocument();
        expect(within(triadList).queryByRole('option', { name: '3ª inv.' })).toBeNull();
        fireEvent.keyDown(triadList, { key: 'Escape' });

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Inversión', '3ª inv.');
        expect(screen.getByRole('combobox', { name: 'Inversión' })).toHaveTextContent('3ª inv.');

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(screen.getByRole('combobox', { name: 'Inversión' })).toHaveTextContent('2ª inv.');
    });

    it('adds a voiced chord with inversion and voice leading, persists metadata, and shows bass symbol', async () => {
        const { onUpdateProgression } = renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Inversión', '3ª inv.');
        fireEvent.click(screen.getByRole('switch', { name: 'Conducción de voces' }));

        expect(screen.getByText('G7/F')).toBeInTheDocument();
        fireEvent.click(screen.getByText('V7'));

        const [step] = screen.getAllByTestId('harmony-step');
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('G7/F');
        expect(onUpdateProgression.mock.calls.at(-1)![0][0]).toEqual(['F5', 'G5', 'B5', 'D6']);

        const saved = stored('harmony.sequence');
        expect(saved).toHaveLength(1);
        expect(saved[0].voicing).toEqual({
            root: 'G',
            inversion: 3,
            degreeIndex: 4,
            sevenths: true,
            rootKey: 'C',
            mode: 'major',
            octave: 4,
            leading: true,
        });
    });

    it('changes inversion of an added voiced chord without losing id, duration, or other steps', async () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            {
                id: 'first',
                degree: 'I',
                durationUnits: 4,
                pulses: 3,
                notes: ['C4', 'E4', 'G4'],
                voicing: {
                    root: 'C',
                    inversion: 0,
                    degreeIndex: 0,
                    sevenths: false,
                    rootKey: 'C',
                    mode: 'major',
                    octave: 4,
                    leading: false,
                },
            },
            {
                id: 'legacy',
                degree: 'V',
                durationUnits: 2,
                notes: ['G3', 'B3', 'D4'],
            },
        ]));
        renderBuilder();

        const steps = screen.getAllByTestId('harmony-step');
        expect(within(steps[0]).getByRole('combobox', { name: 'Inversión de I' })).toBeInTheDocument();
        expect(within(steps[1]).queryByRole('combobox', { name: /Inversión de/ })).toBeNull();

        fireEvent.mouseDown(within(steps[0]).getByRole('combobox', { name: 'Inversión de I' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '1ª inv.' }));

        expect(within(steps[0]).getByTestId('harmony-symbol')).toHaveTextContent('C/E');
        const saved = stored('harmony.sequence');
        expect(saved[0]).toMatchObject({
            id: 'first',
            degree: 'I',
            durationUnits: 4,
            pulses: 3,
            notes: ['E4', 'G4', 'C5'],
            voicing: {
                root: 'C',
                inversion: 1,
                degreeIndex: 0,
                sevenths: false,
                rootKey: 'C',
                mode: 'major',
                octave: 4,
                leading: false,
            },
        });
        expect(saved[1]).toEqual({
            id: 'legacy',
            degree: 'V',
            durationUnits: 2,
            notes: ['G3', 'B3', 'D4'],
        });
    });

    it('shows a collapsible tensions selector only when Séptimas is active and clears tensions when disabled', () => {
        renderBuilder();
        expect(screen.queryByRole('button', { name: /Tensiones de nuevo acorde/ })).toBeNull();

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        const toggle = screen.getByRole('button', { name: 'Tensiones de nuevo acorde' });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('button', { name: '9ª tensión de nuevo acorde' })).toBeNull();

        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        fireEvent.click(screen.getByRole('button', { name: '13ª tensión de nuevo acorde' }));
        fireEvent.click(screen.getByRole('button', { name: '9ª tensión de nuevo acorde' }));
        expect(screen.getByRole('button', { name: 'Tensiones (9, 13) de nuevo acorde' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(screen.queryByRole('button', { name: /Tensiones/ })).toBeNull();

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(screen.getByRole('button', { name: 'Tensiones de nuevo acorde' })).toBeInTheDocument();
    });

    it('adds a seventh chord with sorted unique extensions, preserves them on inversion change, and lets users edit them on the step', async () => {
        renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        fireEvent.click(screen.getByRole('button', { name: 'Tensiones de nuevo acorde' }));
        fireEvent.click(screen.getByRole('button', { name: '13ª tensión de nuevo acorde' }));
        fireEvent.click(screen.getByRole('button', { name: '9ª tensión de nuevo acorde' }));

        fireEvent.click(screen.getByText('ii7'));
        const [step] = screen.getAllByTestId('harmony-step');
        const initialSaved = stored('harmony.sequence');
        expect(initialSaved[0].voicing.extensions).toEqual([9, 13]);

        // Change duration so we confirm inversion/extension edits preserve id and duration.
        fireEvent.mouseDown(within(step).getByRole('combobox', { name: 'Duración de ii7' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2 Compases' }));

        // Change inversion and confirm extensions are preserved.
        fireEvent.mouseDown(within(step).getByRole('combobox', { name: 'Inversión de ii7' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '1ª inv.' }));
        const afterInv = stored('harmony.sequence');
        expect(afterInv[0].id).toBe(initialSaved[0].id);
        expect(afterInv[0].durationUnits).toBe(4);
        expect(afterInv[0].voicing.inversion).toBe(1);
        expect(afterInv[0].voicing.extensions).toEqual([9, 13]);

        // Edit extensions on the added step: remove 9 and 13 -> voicing.extensions is omitted.
        fireEvent.click(within(step).getByRole('button', { name: 'Tensiones (9, 13) de ii7' }));
        fireEvent.click(within(step).getByRole('button', { name: '9ª tensión de ii7' }));
        expect(stored('harmony.sequence')[0].voicing.extensions).toEqual([13]);

        fireEvent.click(within(step).getByRole('button', { name: '13ª tensión de ii7' }));
        expect('extensions' in stored('harmony.sequence')[0].voicing).toBe(false);
    });

    it('hides the step tensions selector for triads and legacy chords', () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            {
                id: 'triad',
                degree: 'I',
                durationUnits: 2,
                notes: ['C4', 'E4', 'G4'],
                voicing: {
                    root: 'C',
                    inversion: 0,
                    degreeIndex: 0,
                    sevenths: false,
                    rootKey: 'C',
                    mode: 'major',
                    octave: 4,
                    leading: false,
                },
            },
            {
                id: 'legacy',
                degree: 'V',
                durationUnits: 2,
                notes: ['G3', 'B3', 'D4'],
            },
        ]));
        renderBuilder();
        expect(screen.queryByRole('button', { name: /Tensiones de/ })).toBeNull();
    });

    it('hides applied dominant options without Séptimas, resets them on disable, and keeps Intercambio modal', async () => {
        renderBuilder();
        expect(screen.getByRole('combobox', { name: 'Función' })).toHaveTextContent('Diatónico');
        expect(screen.queryByRole('combobox', { name: 'Modo prestado' })).toBeNull();

        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Función' }));
        const triadList = await screen.findByRole('listbox');
        expect(within(triadList).getByRole('option', { name: 'Diatónico' })).toBeInTheDocument();
        expect(within(triadList).getByRole('option', { name: 'Intercambio modal' })).toBeInTheDocument();
        expect(within(triadList).queryByRole('option', { name: 'Dominante' })).toBeNull();
        expect(within(triadList).queryByRole('option', { name: 'Sustituto tritonal' })).toBeNull();
        fireEvent.keyDown(triadList, { key: 'Escape' });

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Función', 'Dominante');
        expect(screen.getByRole('combobox', { name: 'Función' })).toHaveTextContent('Dominante');

        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(screen.getByRole('combobox', { name: 'Función' })).toHaveTextContent('Diatónico');

        await choose('Función', 'Intercambio modal');
        expect(screen.getByRole('combobox', { name: 'Modo prestado' })).toHaveTextContent('Menor (Natural)');
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        expect(screen.getByRole('combobox', { name: 'Función' })).toHaveTextContent('Intercambio modal');
    });

    it('filters invalid targets in Dominante and Sustituto tritonal modes and shows real symbols', async () => {
        renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));

        await choose('Función', 'Dominante');
        expect(screen.getByText('V7/ii')).toBeInTheDocument();
        expect(screen.getByText('A7')).toBeInTheDocument();
        expect(screen.getByText('V7/V')).toBeInTheDocument();
        expect(screen.getByText('D7')).toBeInTheDocument();
        expect(screen.queryByText(/vii°/)).toBeNull();

        await choose('Modo', 'Menor (Natural)');
        expect(screen.queryByText(/ii°/)).toBeNull();
        expect(screen.getByText('V7/iv')).toBeInTheDocument();

        await choose('Modo', 'Mayor (Natural)');
        await choose('Función', 'Sustituto tritonal');
        expect(screen.getByText('subV7/I')).toBeInTheDocument();
        expect(screen.getByText('Db7')).toBeInTheDocument();
        expect(screen.getByText('subV7/V')).toBeInTheDocument();
        expect(screen.getByText('Ab7')).toBeInTheDocument();
        expect(screen.queryByText(/vii°/)).toBeNull();
    });

    it('adds a secondary dominant and preserves applied when editing inversion and extensions', async () => {
        renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Función', 'Dominante');

        fireEvent.click(screen.getByText('V7/ii'));
        const [step] = screen.getAllByTestId('harmony-step');
        expect(within(step).getByText('V7/ii')).toBeInTheDocument();
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('A7');
        expect(stored('harmony.sequence')[0].voicing.applied).toEqual({
            kind: 'secondary',
            targetDegreeIndex: 1,
        });

        fireEvent.mouseDown(within(step).getByRole('combobox', { name: 'Inversión de V7/ii' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '1ª inv.' }));
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('A7/C#');
        expect(stored('harmony.sequence')[0].voicing.applied).toEqual({
            kind: 'secondary',
            targetDegreeIndex: 1,
        });

        fireEvent.click(within(step).getByRole('button', { name: 'Tensiones de V7/ii' }));
        fireEvent.click(within(step).getByRole('button', { name: '9ª tensión de V7/ii' }));
        const saved = stored('harmony.sequence')[0];
        expect(saved.voicing.applied).toEqual({
            kind: 'secondary',
            targetDegreeIndex: 1,
        });
        expect(saved.voicing.extensions).toEqual([9]);
        expect(saved.voicing.inversion).toBe(1);
    });

    it('adds a borrowed triad and preserves borrowed when changing inversion', async () => {
        renderBuilder();
        await choose('Función', 'Intercambio modal');
        expect(screen.getByRole('combobox', { name: 'Modo prestado' })).toHaveTextContent('Menor (Natural)');
        expect(screen.getByText('iv')).toBeInTheDocument();
        expect(screen.getByText('Fm')).toBeInTheDocument();
        expect(screen.getByText('bVI')).toBeInTheDocument();
        expect(screen.getByText('Ab')).toBeInTheDocument();

        fireEvent.click(screen.getByText('iv'));
        const [step] = screen.getAllByTestId('harmony-step');
        expect(within(step).getByText('iv')).toBeInTheDocument();
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('Fm');
        expect(stored('harmony.sequence')[0].voicing.borrowed).toEqual({ sourceMode: 'minor' });

        fireEvent.mouseDown(within(step).getByRole('combobox', { name: 'Inversión de iv' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '1ª inv.' }));
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('Fm/Ab');
        expect(stored('harmony.sequence')[0].voicing.borrowed).toEqual({ sourceMode: 'minor' });
    });

    it('preserves borrowed on seventh chord extension edits and switches parallel mode cleanly on home mode change', async () => {
        renderBuilder();
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Función', 'Intercambio modal');
        expect(screen.getByRole('combobox', { name: 'Modo prestado' })).toHaveTextContent('Menor (Natural)');

        fireEvent.click(screen.getByText('bVImaj7'));
        const [step] = screen.getAllByTestId('harmony-step');
        expect(within(step).getByTestId('harmony-symbol')).toHaveTextContent('Abmaj7');
        expect(stored('harmony.sequence')[0].voicing.borrowed).toEqual({ sourceMode: 'minor' });

        fireEvent.click(within(step).getByRole('button', { name: 'Tensiones de bVImaj7' }));
        fireEvent.click(within(step).getByRole('button', { name: '9ª tensión de bVImaj7' }));
        const saved = stored('harmony.sequence')[0];
        expect(saved.voicing.borrowed).toEqual({ sourceMode: 'minor' });
        expect(saved.voicing.extensions).toEqual([9]);

        await choose('Modo', 'Menor (Natural)');
        expect(screen.getByRole('combobox', { name: 'Modo prestado' })).toHaveTextContent('Mayor (Natural)');
        expect(screen.getByText('Imaj7')).toBeInTheDocument();
        expect(screen.getByText('Cmaj7')).toBeInTheDocument();
    });

    it('previews and appends key cycles with unique ids, preserving existing sequence and 7/8 meter', async () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            {
                id: 'existing-1',
                degree: 'I',
                durationUnits: 2,
                notes: ['C4', 'E4', 'G4'],
            },
        ]));
        renderBuilder([7, 8], [2, 2, 3]);

        const toggle = screen.getByRole('button', { name: 'Ciclos de tonalidades' });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText(/Tónicas de cada tonalidad/)).toBeInTheDocument();
        expect(screen.getByText(/Independiente de Función/)).toBeInTheDocument();

        // Default: Quintas ascending -> 12 keys
        const preview = screen.getByTestId('harmony-cycle-preview');
        expect(preview.textContent?.split(' → ')).toHaveLength(12);
        expect(screen.getByRole('button', { name: 'Agregar ciclo de 12 acordes' })).toBeInTheDocument();

        // Switch to Terceras mayores -> 3 keys
        await choose('Intervalo', 'Terceras mayores');
        const majorThirds = preview.textContent?.split(' → ') ?? [];
        expect(majorThirds).toHaveLength(3);
        expect(majorThirds[0]).toBe('C');

        // Enable Séptimas and keep Intercambio modal active: cycle must remain independent of Función
        fireEvent.click(screen.getByRole('switch', { name: 'Séptimas' }));
        await choose('Función', 'Intercambio modal');
        await choose('Inversión', '1ª inv.');
        await choose('Dirección', 'Descendente');
        const previewDesc = preview.textContent?.split(' → ') ?? [];
        expect(previewDesc).toHaveLength(3);
        expect(previewDesc[0]).toBe('Cmaj7/E');

        fireEvent.click(screen.getByRole('button', { name: 'Agregar ciclo de 3 acordes' }));
        const saved = stored('harmony.sequence');
        expect(saved).toHaveLength(4);
        expect(saved[0].id).toBe('existing-1');
        expect(saved.slice(1).every((s: { durationUnits: number }) => s.durationUnits === 2)).toBe(true);
        expect(saved.slice(1).every((s: { voicing?: { borrowed?: unknown; applied?: unknown; degreeIndex: number } }) =>
            s.voicing?.degreeIndex === 0 && !s.voicing.borrowed && !s.voicing.applied)).toBe(true);
        expect(new Set(saved.map((s: { id: string }) => s.id)).size).toBe(4);
        expect(screen.getByText(/Vuelta · 4 compases/)).toBeInTheDocument();
    });

    it('generates reproducible random exercises, shows real mode degrees, handles impossible constraints and appends without overwriting', async () => {
        localStorage.setItem(`${STORAGE_PREFIX}harmony.sequence`, JSON.stringify([
            {
                id: 'keep-me',
                degree: 'I',
                durationUnits: 2,
                notes: ['C4', 'E4', 'G4'],
            },
        ]));
        renderBuilder();

        const toggle = screen.getByRole('button', { name: 'Ejercicio aleatorio' });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');

        // Degrees match active mode (C major -> A minor)
        expect(screen.getByRole('button', { name: 'Permitir grado I' })).toBeInTheDocument();
        await choose('Modo', 'Menor (Natural)');
        expect(screen.getByRole('button', { name: 'Permitir grado i' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Permitir grado ii°' })).toBeInTheDocument();

        // Same seed produces the exact same preview
        const seedInput = screen.getByLabelText('Semilla') as HTMLInputElement;
        fireEvent.change(seedInput, { target: { value: '123' } });
        const firstPreview = screen.getByTestId('harmony-exercise-preview').textContent;
        fireEvent.change(seedInput, { target: { value: '456' } });
        fireEvent.change(seedInput, { target: { value: '123' } });
        expect(screen.getByTestId('harmony-exercise-preview').textContent).toBe(firstPreview);

        // Leave only 2 degrees (i and ii°) with odd length 3 + avoidRepeats -> impossible due to loop wrap
        for (const degLabel of ['III', 'iv', 'v', 'VI', 'VII']) {
            fireEvent.click(screen.getByRole('button', { name: `Permitir grado ${degLabel}` }));
        }
        const lengthInput = screen.getByLabelText('Longitud') as HTMLInputElement;
        fireEvent.change(lengthInput, { target: { value: '3' } });
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Agregar ejercicio/ })).toBeDisabled();

        // Length 4 with 2 degrees works cleanly
        fireEvent.change(lengthInput, { target: { value: '4' } });
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByRole('button', { name: 'Agregar ejercicio de 4 acordes' })).toBeEnabled();

        // Append without overwriting existing step and with unique IDs
        const expectedPreview = screen.getByTestId('harmony-exercise-preview').textContent ?? '';
        fireEvent.click(screen.getByRole('button', { name: 'Agregar ejercicio de 4 acordes' }));
        const saved = stored('harmony.sequence');
        expect(saved).toHaveLength(5);
        expect(saved[0].id).toBe('keep-me');
        expect(saved.slice(1).every((s: { durationUnits: number }) => s.durationUnits === 2)).toBe(true);
        expect(new Set(saved.map((s: { id: string }) => s.id)).size).toBe(5);
        expect(expectedPreview.split(' → ')).toHaveLength(4);
    });
});
