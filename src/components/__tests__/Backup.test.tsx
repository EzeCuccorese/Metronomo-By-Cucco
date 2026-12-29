import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Backup } from '../Backup';
import type { Archive } from '../../state/backup';
import type { ParsedBackup } from '../../state/backupPdfs';

const { parseBackup, restoreSongPdfs } = vi.hoisted(() => ({ parseBackup: vi.fn(), restoreSongPdfs: vi.fn() }));
vi.mock('../../state/backupPdfs', () => ({ createBackup: vi.fn(), parseBackup }));
vi.mock('../../state/songAttachments', () => ({ getSongPdf: vi.fn(), restoreSongPdfs }));

const archive: Archive = { version: 1, exercises: [], routines: [], history: [], songs: [], cursor: null };
const pdf = { songId: 'song', fileName: 'sintetico.pdf', byteSize: 5, updatedAt: 1, blob: new Blob(['%PDF-'], { type: 'application/pdf' }) };

function backup(count: number): ParsedBackup {
    return { archive, pdfs: Array.from({ length: count }, (_, index) => ({ ...pdf, songId: `song-${index}` })) };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(accept => { resolve = accept; });
    return { promise, resolve };
}

function renderBackup(historyBlocked = false) {
    const library = { items: [], clock: { isActive: false }, setItems: vi.fn() };
    const routine = { engaged: false, historyBlocked, history: [], plans: [], cursor: null, setPlans: vi.fn(), setHistory: vi.fn(), checkpoint: vi.fn() };
    const list = { songs: [], setSongs: vi.fn() };
    const props = { library, routine, list, playing: false } as unknown as Parameters<typeof Backup>[0];
    render(<Backup {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Respaldo' }));
}

describe('Backup import lifecycle', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it('does not restore or reopen a preview when a pending import is cancelled', async () => {
        const pending = deferred<ParsedBackup>();
        parseBackup.mockReturnValueOnce(pending.promise);
        renderBackup();
        fireEvent.change(screen.getByLabelText('Importar copia'), { target: { files: [new File(['json'], 'pending.json')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
        await act(async () => { pending.resolve(backup(1)); await pending.promise; });
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'Respaldo' }));
        expect(screen.queryByText(/PDFs para agregar/)).not.toBeInTheDocument();
        expect(restoreSongPdfs).not.toHaveBeenCalled();
    });

    it('keeps the newest file preview when an older read finishes later', async () => {
        const older = deferred<ParsedBackup>();
        const newer = deferred<ParsedBackup>();
        parseBackup.mockImplementation((file: File) => file.name === 'older.json' ? older.promise : newer.promise);
        renderBackup();
        const input = screen.getByLabelText('Importar copia');
        fireEvent.change(input, { target: { files: [new File(['old'], 'older.json')] } });
        fireEvent.change(input, { target: { files: [new File(['new'], 'newer.json')] } });
        await act(async () => { newer.resolve(backup(2)); await newer.promise; });
        expect(screen.getByText(/PDFs para agregar · 2/)).toBeInTheDocument();
        await act(async () => { older.resolve(backup(1)); await older.promise; });
        expect(screen.getByText(/PDFs para agregar · 2/)).toBeInTheDocument();
    });

    it('keeps the dialog open while restoring an accepted import', async () => {
        const restoring = deferred<number>();
        parseBackup.mockResolvedValueOnce(backup(0));
        restoreSongPdfs.mockReturnValueOnce(restoring.promise);
        renderBackup();
        fireEvent.change(screen.getByLabelText('Importar copia'), { target: { files: [new File(['json'], 'ready.json')] } });
        await screen.findByText(/PDFs para agregar · 0/);
        fireEvent.click(screen.getByRole('button', { name: 'Combinar y mantener mi posición' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        await act(async () => { restoring.resolve(0); await restoring.promise; });
    });

    it('keeps export available but blocks combining and PDF restoration when history recovery failed', async () => {
        parseBackup.mockResolvedValueOnce(backup(1));
        renderBackup(true);
        fireEvent.change(screen.getByLabelText('Importar copia'), { target: { files: [new File(['json'], 'ready.json')] } });
        await screen.findByText(/PDFs para agregar · 1/);

        expect(screen.getByRole('alert')).toHaveTextContent(/No se pudo respaldar el historial dañado/);
        expect(screen.getByRole('button', { name: 'Combinar y mantener mi posición' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Combinar y mantener mi posición' }));
        expect(restoreSongPdfs).not.toHaveBeenCalled();

        expect(screen.getByRole('button', { name: 'Exportar copia' })).toBeEnabled();
    });
});
