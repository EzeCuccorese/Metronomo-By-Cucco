import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SongPdfAccess } from '../SongPdfAccess';
import type { SongPdf } from '../../state/songAttachments';

const store = vi.hoisted(() => ({
    current: undefined as SongPdf | undefined,
    get: vi.fn(async () => store.current),
    put: vi.fn(async (songId: string, file: File) => {
        const next = { songId, blob: file, fileName: file.name, byteSize: file.size, updatedAt: 2 };
        store.current = next;
        return next;
    }),
    remove: vi.fn(async () => { store.current = undefined; }),
}));
vi.mock('../../state/songAttachments', () => ({
    getSongPdf: store.get,
    putSongPdf: store.put,
    removeSongPdf: store.remove,
}));
vi.mock('../LocalPdfViewer', async () => {
    const { createElement } = await import('react');
    return {
        LocalPdfViewer: ({ blob }: { blob: Blob }) => createElement('output', { 'data-testid': 'viewer-blob-size' }, String(blob.size)),
    };
});

const existingPdf = (): SongPdf => ({
    songId: 'song-a', blob: new Blob(['%PDF-1.4 synthetic'], { type: 'application/pdf' }),
    fileName: 'original.pdf', byteSize: 18, updatedAt: 1,
});

beforeEach(() => {
    store.current = undefined;
    store.get.mockClear();
    store.put.mockClear();
    store.remove.mockClear();
});

afterEach(cleanup);

describe('SongPdfAccess', () => {
    it('opens the local viewer directly without an empty intermediate dialog', async () => {
        store.current = existingPdf();
        render(<SongPdfAccess songId="song-a" songTitle="Tema A" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF de Tema A' }));

        expect(await screen.findByTestId('viewer-blob-size')).toHaveTextContent('18');
        expect(screen.getByRole('button', { name: 'Volver al ensayo' })).toBeVisible();
        expect(screen.queryByText('Ver PDF')).not.toBeInTheDocument();
    });

    it('keeps the previous PDF visible when replacing it fails', async () => {
        store.current = existingPdf();
        store.put.mockRejectedValueOnce(new Error('No hay espacio suficiente. El archivo anterior se conserva.'));
        render(<SongPdfAccess songId="song-a" songTitle="Tema A" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF de Tema A' }));
        expect(await screen.findByTestId('viewer-blob-size')).toHaveTextContent('18');
        fireEvent.click(await screen.findByRole('button', { name: 'Reemplazar PDF' }));
        fireEvent.click(screen.getByRole('button', { name: 'Elegir reemplazo' }));
        const replacement = new File(['%PDF-1.7 replacement'], 'nuevo.pdf', { type: 'application/pdf' });
        fireEvent.change(screen.getByLabelText('Seleccionar PDF de Tema A'), { target: { files: [replacement] } });

        expect(await screen.findByRole('alert')).toHaveTextContent('El archivo anterior se conserva');
        expect(screen.getByText('original.pdf · 1 KB')).toBeInTheDocument();
        expect(screen.getByTestId('viewer-blob-size')).toHaveTextContent('18');
        expect(store.current?.fileName).toBe('original.pdf');
    });

    it('updates the visible viewer to the replacement blob immediately', async () => {
        store.current = existingPdf();
        render(<SongPdfAccess songId="song-a" songTitle="Tema A" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF de Tema A' }));
        expect(await screen.findByTestId('viewer-blob-size')).toHaveTextContent('18');
        fireEvent.click(await screen.findByRole('button', { name: 'Reemplazar PDF' }));
        fireEvent.click(screen.getByRole('button', { name: 'Elegir reemplazo' }));
        const replacement = new File(['%PDF-1.7 a larger synthetic file'], 'nuevo.pdf', { type: 'application/pdf' });
        fireEvent.change(screen.getByLabelText('Seleccionar PDF de Tema A'), { target: { files: [replacement] } });

        expect(await screen.findByText('nuevo.pdf · 1 KB')).toBeInTheDocument();
        expect(await screen.findByTestId('viewer-blob-size')).toHaveTextContent(String(replacement.size));
        expect(screen.getByTestId('viewer-blob-size')).not.toHaveTextContent('18');
    });

    it('shows deletion failure and keeps the attachment available', async () => {
        store.current = existingPdf();
        store.remove.mockRejectedValueOnce(new Error('No se pudo quitar el PDF.'));
        render(<SongPdfAccess songId="song-a" songTitle="Tema A" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF de Tema A' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Quitar PDF' }));
        await screen.findByText('Se eliminará el PDF local de Tema A.');
        const confirmDialog = await screen.findByRole('dialog', { name: 'Quitar PDF' });
        fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Quitar PDF' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo quitar el PDF.');
        expect(screen.getByText('original.pdf · 1 KB')).toBeInTheDocument();
        expect(store.current?.fileName).toBe('original.pdf');
    });
});
