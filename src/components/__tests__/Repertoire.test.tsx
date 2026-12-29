import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Repertoire, StandControls } from '../Repertoire';
import type { Setlist } from '../../hooks/useSetlist';
import type { Song } from '../../theory/setlist';

vi.mock('../SongPdfAccess', () => ({ SongPdfAccess: () => null }));

afterEach(cleanup);

function setup(range?: { start: number; end: number }) {
    const active: Song = { id: 'song-a', title: 'Prueba', chart: 'A | C G | 2\nB | F | 1', rhythm: 'zamba', bpm: 90, shift: 0 };
    const list = {
        active,
        songs: [active, { ...active, id: 'song-b', title: 'Tema B' }],
        loop: -1,
        range,
        load: vi.fn(),
        save: vi.fn(),
        setSongs: vi.fn(),
        moveSong: vi.fn(),
        removeSong: vi.fn(async () => {}),
    } as unknown as Setlist;
    const view = render(<StandControls list={list} />);
    return { list, active, view };
}

describe('StandControls bar range', () => {
    it('applies an inclusive A–B range within the expanded chart bounds', () => {
        const { list, active } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Rango' }));
        expect(screen.getByText('de 5')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('A'), { target: { value: '2' } });
        fireEvent.change(screen.getByLabelText('B'), { target: { value: '4' } });
        fireEvent.click(screen.getByRole('button', { name: 'Aplicar rango' }));
        expect(list.load).toHaveBeenCalledWith(active, -1, { start: 2, end: 4 });
    });

    it('announces invalid bounds and does not load until the range is valid', () => {
        const { list } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Rango' }));
        fireEvent.change(screen.getByLabelText('A'), { target: { value: '4' } });
        fireEvent.change(screen.getByLabelText('B'), { target: { value: '2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Aplicar rango' }));
        expect(screen.getByRole('alert')).toHaveTextContent('A menor o igual que B');
        expect(list.load).not.toHaveBeenCalled();
    });

    it('clears the range, preserves it when transposing, and switches sections without range', () => {
        const { list, active } = setup({ start: 2, end: 4 });
        fireEvent.click(screen.getByRole('button', { name: 'Rango 2–4' }));
        fireEvent.click(screen.getByRole('button', { name: 'Quitar rango' }));
        expect(list.load).toHaveBeenCalledWith(active, -1, undefined);

        fireEvent.click(screen.getByRole('button', { name: 'Subir semitono' }));
        expect(list.save).toHaveBeenCalledWith({ ...active, shift: 1 }, -1, { start: 2, end: 4 });

        fireEvent.click(screen.getByRole('button', { name: 'Tema siguiente' }));
        expect(list.load).toHaveBeenLastCalledWith(list.songs[1]);
        fireEvent.change(screen.getByRole('combobox', { name: 'Repetir sección' }), { target: { value: '1' } });
        expect(list.load).toHaveBeenLastCalledWith(active, 1);
    });

    it('shows the active range instead of Todo and lets the user return to Todo', () => {
        const { list, active } = setup({ start: 2, end: 4 });
        const repeat = screen.getByRole('combobox', { name: 'Repetir sección' });
        expect(repeat).toHaveValue('range');
        expect(screen.getByRole('option', { name: 'A–B' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Todo' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Rango 2–4' })).toBeInTheDocument();
        fireEvent.change(repeat, { target: { value: '-1' } });
        expect(list.load).toHaveBeenCalledWith(active, -1);
        expect(screen.queryByLabelText('A')).not.toBeInTheDocument();
    });

    it('resets the open range form and validation when a shorter song becomes active', () => {
        const { list, active, view } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Rango' }));
        fireEvent.change(screen.getByLabelText('A'), { target: { value: '4' } });
        fireEvent.change(screen.getByLabelText('B'), { target: { value: '2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Aplicar rango' }));
        expect(screen.getByRole('alert')).toBeInTheDocument();

        const shorter: Song = { ...active, id: 'short', title: 'Corto', chart: 'A | D | 1' };
        Object.assign(list, { active: shorter, songs: [shorter], loop: -1, range: undefined });
        view.rerender(<StandControls list={list} />);
        expect(screen.queryByLabelText('A')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Rango' }));
        expect(screen.getByLabelText('A')).toHaveValue(1);
        expect(screen.getByLabelText('B')).toHaveValue(1);
        expect(screen.getByText('de 1')).toBeInTheDocument();
    });

    it('closes and resets the range editor when selecting a section', () => {
        const { list, active } = setup({ start: 2, end: 4 });
        fireEvent.click(screen.getByRole('button', { name: 'Rango 2–4' }));
        fireEvent.change(screen.getByLabelText('A'), { target: { value: '3' } });
        fireEvent.change(screen.getByLabelText('B'), { target: { value: '2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Aplicar rango' }));
        fireEvent.change(screen.getByRole('combobox', { name: 'Repetir sección' }), { target: { value: '1' } });
        expect(list.load).toHaveBeenLastCalledWith(active, 1);
        expect(screen.queryByLabelText('A')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('offers named, keyboard-focusable move buttons and disables list boundaries', () => {
        const { list, view: standView } = setup();
        standView.unmount();
        const view = render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        const upFirst = screen.getByRole('button', { name: 'Subir Prueba' });
        const downFirst = screen.getByRole('button', { name: 'Bajar Prueba' });
        const upSecond = screen.getByRole('button', { name: 'Subir Tema B' });
        const downSecond = screen.getByRole('button', { name: 'Bajar Tema B' });
        expect(upFirst).toBeDisabled();
        expect(downFirst).toBeEnabled();
        expect(upSecond).toBeEnabled();
        expect(downSecond).toBeDisabled();

        list.moveSong = vi.fn((id, offset) => {
            const index = list.songs.findIndex(item => item.id === id);
            const reordered = [...list.songs];
            [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
            Object.assign(list, { songs: reordered });
        });
        upSecond.focus();
        fireEvent.click(upSecond);
        view.rerender(<Repertoire list={list} />);
        expect(document.activeElement).toBe(upSecond);
        expect(list.moveSong).toHaveBeenCalledWith('song-b', -1);
        expect(list.songs.map(item => item.id)).toEqual(['song-b', 'song-a']);
        view.unmount();
    });

    it('navigates the reordered list by active ID and disables navigation for a missing ID', () => {
        const { list, active, view } = setup();
        const following = list.songs[1];
        Object.assign(list, { songs: [following, active] });
        view.rerender(<StandControls list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Tema siguiente' }));
        expect(list.load).toHaveBeenLastCalledWith(following);

        Object.assign(list, { active: { ...active, id: 'missing' } });
        view.rerender(<StandControls list={list} />);
        expect(screen.getByRole('button', { name: 'Tema anterior' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Tema siguiente' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Tema siguiente' }));
        expect(list.load).toHaveBeenCalledTimes(1);
    });
});

describe('Repertoire tempo ramp', () => {
    it('confirms theme removal and keeps the dialog open with an error when the store fails', async () => {
        const { list, view } = setup();
        view.unmount();
        list.removeSong = vi.fn(async () => { throw new Error('No se pudo quitar el PDF.'); });
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getAllByRole('button', { name: 'Quitar' })[0]!);

        expect(screen.getByText(/Se quitará “Prueba” y también su PDF local/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Quitar tema' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo quitar el PDF.');
        expect(list.removeSong).toHaveBeenCalledWith('song-a');
        expect(screen.getByText(/Se quitará “Prueba”/)).toBeInTheDocument();
    });

    it('keeps every ramp control legible and the dialog content scrollable on short screens', () => {
        const song: Song = { id: 'song-a', title: 'Prueba', chart: 'A | C | 1', rhythm: 'zamba', bpm: 90, shift: 0 };
        const list = { songs: [song], save: vi.fn(), setSongs: vi.fn(), load: vi.fn(), moveSong: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('switch', { name: 'Rampa de tempo' }));

        expect(screen.getByLabelText('Destino (BPM)')).toBeInTheDocument();
        expect(screen.getByLabelText('Cada (compases)')).toBeInTheDocument();
        expect(screen.getByLabelText('Incremento (BPM)')).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: 'Modo de rampa' })).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: 'Arreglo' })).toHaveStyle({ width: '100%' });
        expect(screen.getByTestId('repertoire-content')).toHaveStyle({ overflowY: 'auto' });
        expect(screen.getByRole('button', { name: 'Cerrar' })).toBeVisible();
    });

    it('stores the selected ramp and displays the topic BPM as its start', () => {
        const active: Song = { id: 'song-a', title: 'Prueba', chart: 'A | C G | 2', rhythm: 'zamba', bpm: 90, shift: 0 };
        const list = { songs: [active], save: vi.fn(), setSongs: vi.fn(), load: vi.fn(), moveSong: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.change(screen.getByLabelText('Nombre del tema'), { target: { value: 'Nuevo' } });
        fireEvent.change(screen.getByLabelText('Cifrado'), { target: { value: 'A | C G | 2' } });
        fireEvent.click(screen.getByRole('switch', { name: 'Rampa de tempo' }));
        expect(screen.getByText('Inicio: 90 BPM')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Destino (BPM)'), { target: { value: '150' } });
        fireEvent.change(screen.getByLabelText('Cada (compases)'), { target: { value: '2' } });
        fireEvent.change(screen.getByLabelText('Incremento (BPM)'), { target: { value: '10' } });
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Modo de rampa' }));
        fireEvent.click(screen.getByRole('option', { name: 'Resistencia' }));
        fireEvent.click(screen.getByRole('button', { name: 'Guardar y cargar' }));
        expect(list.save).toHaveBeenCalledWith(expect.objectContaining({
            tempoRamp: { targetBpm: 150, barsPerStep: 2, bpmIncrement: 10, mode: 'resistance_loop' },
        }));
    });

    it('keeps the saved ramp while editing and reports invalid resistance targets', () => {
        const song: Song = {
            id: 'song-a', title: 'Prueba', chart: 'A | C G | 2', rhythm: 'zamba', bpm: 90, shift: 0,
            tempoRamp: { targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        };
        const list = { songs: [song], save: vi.fn(), setSongs: vi.fn(), load: vi.fn(), moveSong: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
        expect(screen.getByRole('switch', { name: 'Rampa de tempo' })).toBeChecked();
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Modo de rampa' }));
        fireEvent.click(screen.getByRole('option', { name: 'Resistencia' }));
        fireEvent.change(screen.getByLabelText('Destino (BPM)'), { target: { value: '90' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar y cargar' }));
        expect(screen.getByRole('alert')).toHaveTextContent('destino debe ser mayor');
        expect(list.save).not.toHaveBeenCalled();
    });

    it('removes ramp settings when starting a new topic', () => {
        const song: Song = {
            id: 'song-a', title: 'Prueba', chart: 'A | C G | 2', rhythm: 'zamba', bpm: 90, shift: 0,
            tempoRamp: { targetBpm: 120, barsPerStep: 4, bpmIncrement: 5, mode: 'linear' },
        };
        const list = { songs: [song], save: vi.fn(), setSongs: vi.fn(), load: vi.fn(), moveSong: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
        fireEvent.click(screen.getByRole('button', { name: 'Nuevo tema' }));
        expect(screen.getByRole('switch', { name: 'Rampa de tempo' })).not.toBeChecked();
    });
});

describe('Repertoire song form', () => {
    function openEditor(chart = 'A | C G | 2\nB | F | 1') {
        const song: Song = { id: 'song-a', title: 'Prueba', chart, rhythm: 'zamba', bpm: 90, shift: 0 };
        const list = { songs: [song], save: vi.fn(), setSongs: vi.fn(), load: vi.fn(), moveSong: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list} />);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
        return { list, song };
    }

    it('keeps the chart untouched until a section role is chosen and shows a compact arrange preview', () => {
        const { list, song } = openEditor();
        fireEvent.click(screen.getByRole('button', { name: 'Forma del tema (opcional)' }));
        expect(screen.getByRole('combobox', { name: 'Rol de A' })).toHaveTextContent('Sin rol');
        expect(screen.getByLabelText('Cifrado')).toHaveValue(song.chart);
        expect(screen.getByLabelText('Vista previa del recorrido')).toHaveTextContent('A · pasada 1 × 2');
        expect(screen.getByLabelText('Vista previa del recorrido')).toHaveTextContent('A · pasada 2 × 2');
        expect(screen.getByText(/cuerpo \(vuelta 1\), primera casilla, cuerpo \(vuelta 2\), segunda casilla/i)).toBeInTheDocument();

        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Rol de B' }));
        fireEvent.click(screen.getByRole('option', { name: 'Coda' }));
        expect(screen.getByLabelText('Cifrado')).toHaveValue('A | C G | 2\nB | F | 1 | coda');
        expect(list.save).not.toHaveBeenCalled();
    });

    it('keeps the default one vuelta when adding and clearing a role from a two-column line', () => {
        openEditor('Intro | C');
        fireEvent.click(screen.getByRole('button', { name: 'Forma del tema (opcional)' }));
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Rol de Intro' }));
        fireEvent.click(screen.getByRole('option', { name: 'Intro' }));
        expect(screen.getByLabelText('Cifrado')).toHaveValue('Intro | C | 1 | intro');

        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Rol de Intro' }));
        fireEvent.click(screen.getByRole('option', { name: 'Sin rol' }));
        expect(screen.getByLabelText('Cifrado')).toHaveValue('Intro | C | 1');
    });

    it('shows a readable, recoverable preview error for incomplete chart text', () => {
        openEditor('A | C | 9');
        fireEvent.click(screen.getByRole('button', { name: 'Forma del tema (opcional)' }));
        expect(screen.getByRole('region', { name: 'Vista previa del recorrido' })).toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent('Usá sección | acordes | vueltas');
        expect(screen.getByRole('alert')).toHaveTextContent('Corregí el cifrado o las vueltas');
        expect(screen.getByRole('alert')).not.toHaveAttribute('aria-live');
        fireEvent.change(screen.getByLabelText('Cifrado'), { target: { value: 'A | C | 1' } });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        const preview = screen.getByRole('region', { name: 'Vista previa del recorrido' });
        expect(preview).toHaveTextContent('A · pasada 1');
        expect(preview.querySelector('[aria-live="polite"]')).toHaveTextContent('A · pasada 1');
    });
});
