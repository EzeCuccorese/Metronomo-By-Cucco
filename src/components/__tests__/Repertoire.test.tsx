import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Repertoire, StandControls } from '../Repertoire';
import type { Setlist } from '../../hooks/useSetlist';
import type { Song } from '../../theory/setlist';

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
