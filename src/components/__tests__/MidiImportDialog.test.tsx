import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MidiImportDialog } from '../MidiImportDialog';
import { Repertoire } from '../Repertoire';
import type { Setlist } from '../../hooks/useSetlist';
import type { MidiImportDraft } from '../../theory/midiImport';
import { isSong } from '../../theory/setlist';

const parseMidiFile = vi.hoisted(() => vi.fn());
vi.mock('../../theory/midiImport', () => ({ parseMidiFile }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const draft: MidiImportDraft = {
    title: 'MIDI sintético', bpm: 96, rhythm: 'zamba', chart: 'A | Am Dm E7 Am | 1', shift: 0,
    sourceName: 'demo.mid', warnings: [{ code: 'approx', severity: 'approximate', message: 'Acordes aproximados', count: 2 }],
};

function fileWithRead(read: () => Promise<ArrayBuffer>, name = 'demo.mid', size = 4) {
    const file = new File([], name, { type: 'audio/midi' });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'arrayBuffer', { value: read });
    return file;
}

function successfulRead() {
    return fileWithRead(async () => new Uint8Array([1, 2, 3, 4]).buffer);
}

describe('MidiImportDialog', () => {
    it('checks size before reading and reports a clear error', async () => {
        const read = vi.fn(async () => new ArrayBuffer(0));
        render(<MidiImportDialog open onClose={vi.fn()} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [fileWithRead(read, 'huge.mid', 2_097_153)] } });
        expect(read).not.toHaveBeenCalled();
        expect(await screen.findByRole('alert')).toHaveTextContent('supera el máximo');
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
    });

    it('reports local file read failures without offering confirmation', async () => {
        const brokenFile = fileWithRead(async () => { throw new Error('lectura rechazada'); });
        render(<MidiImportDialog open onClose={vi.fn()} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [brokenFile] } });
        expect(await screen.findByText(/No se pudo leer el archivo: lectura rechazada/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
    });

    it('shows warnings, allows draft edits and confirms once', async () => {
        parseMidiFile.mockReturnValue({ ok: true, draft });
        const onConfirm = vi.fn();
        render(<MidiImportDialog open onClose={vi.fn()} onConfirm={onConfirm}/>);
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [successfulRead()] } });
        expect(await screen.findByText(/Acordes aproximados/)).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Editado' } });
        fireEvent.change(screen.getByLabelText('BPM'), { target: { value: '108' } });
        fireEvent.change(screen.getByLabelText('Cifrado'), { target: { value: 'A | C G | 1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar y agregar' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(onConfirm.mock.calls[0][0]).toMatchObject({ title: 'Editado', bpm: 108, chart: 'A | C G | 1' });
    });

    it('ignores a read that completes after cancellation and starts clean on reopen', async () => {
        let finishRead: ((buffer: ArrayBuffer) => void) | undefined;
        const file = fileWithRead(() => new Promise(resolve => { finishRead = resolve; }));
        parseMidiFile.mockReturnValue({ ok: true, draft });
        const onClose = vi.fn();
        const view = render(<MidiImportDialog open onClose={onClose} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [file] } });
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
        view.rerender(<MidiImportDialog open={false} onClose={onClose} onConfirm={vi.fn()}/>);
        await act(async () => finishRead?.(new Uint8Array([1, 2]).buffer));
        expect(parseMidiFile).not.toHaveBeenCalled();
        view.rerender(<MidiImportDialog open onClose={onClose} onConfirm={vi.fn()}/>);
        expect(screen.queryByText('MIDI sintético')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
    });

    it('keeps the dialog open when parsing or final validation fails', async () => {
        parseMidiFile.mockReturnValue({ ok: true, draft });
        const onConfirm = vi.fn(() => 'BPM inválido');
        render(<MidiImportDialog open onClose={vi.fn()} onConfirm={onConfirm}/>);
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [successfulRead()] } });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar y agregar' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(await screen.findByText('BPM inválido')).toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
});

describe('Repertoire MIDI import', () => {
    it('adds exactly one valid new song and leaves the existing song intact', async () => {
        parseMidiFile.mockReturnValue({ ok: true, draft });
        const existing = { id: 'old', title: 'Tema conservado', rhythm: 'zamba', bpm: 90, chart: 'A | C | 1', shift: 0 };
        const list = { songs: [existing], save: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list}/>);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Importar…' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'MIDI' }));
        fireEvent.change(screen.getByTestId('midi-file-input'), { target: { files: [successfulRead()] } });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar y agregar' }));
        await waitFor(() => expect(list.save).toHaveBeenCalledTimes(1));
        const song = vi.mocked(list.save).mock.calls[0][0];
        expect(song.id).not.toBe('old');
        expect(isSong(song)).toBe(true);
        expect(song.title).toBe(draft.title);
        expect(list.songs).toEqual([existing]);
    });
});
