import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MusicXmlImportDialog } from '../MusicXmlImportDialog';
import { Repertoire } from '../Repertoire';
import type { Setlist } from '../../hooks/useSetlist';
import type { MusicXmlScore } from '../../theory/musicXmlFile';
import type { MidiImportDraft } from '../../theory/midiImport';
import { isSong } from '../../theory/setlist';

const readMusicXmlFile = vi.hoisted(() => vi.fn());
const convertMusicXml = vi.hoisted(() => vi.fn());
vi.mock('../../theory/musicXmlFile', () => ({ MAX_MUSIC_XML_BYTES: 2_097_152, readMusicXmlFile }));
vi.mock('../../theory/musicXmlImport', () => ({ convertMusicXml }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const draft: MidiImportDraft = {
    title: 'Partitura sintética', bpm: 96, rhythm: 'zamba', chart: 'A | Am Dm E7 Am | 1', shift: 0,
    sourceName: 'demo.musicxml', warnings: [{ code: 'style_proposed', severity: 'approximate', message: 'Ritmo propuesto', count: 1 }],
};
const score = {
    title: 'Partitura sintética',
    parts: [{ id: 'P1', name: 'Piano', measures: [] }, { id: 'P2', name: 'Voz', measures: [] }],
} as MusicXmlScore;

function fileWithRead(read: () => Promise<ArrayBuffer>, name = 'demo.musicxml', size = 4) {
    const file = new File([], name, { type: 'application/xml' });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'arrayBuffer', { value: read });
    return file;
}

function successfulRead(name?: string) {
    return fileWithRead(async () => new Uint8Array([1, 2, 3, 4]).buffer, name);
}

describe('MusicXmlImportDialog', () => {
    it('checks the file size before reading', async () => {
        const read = vi.fn(async () => new ArrayBuffer(0));
        render(<MusicXmlImportDialog open onClose={vi.fn()} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [fileWithRead(read, 'huge.xml', 2_097_153)] } });
        expect(read).not.toHaveBeenCalled();
        expect(await screen.findByRole('alert')).toHaveTextContent('supera el máximo');
    });

    it('requires an explicit part choice and regenerates only the draft when the part changes', async () => {
        readMusicXmlFile.mockReturnValue(score);
        convertMusicXml.mockReturnValue({ ok: true, draft });
        const onConfirm = vi.fn();
        render(<MusicXmlImportDialog open onClose={vi.fn()} onConfirm={onConfirm}/>);
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [successfulRead()] } });
        await waitFor(() => expect(screen.getByLabelText('Parte de la partitura')).toBeInTheDocument());
        expect(convertMusicXml).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
        fireEvent.change(screen.getByLabelText('Parte de la partitura'), { target: { value: 'P1' } });
        expect(convertMusicXml).toHaveBeenLastCalledWith(score, 'demo.musicxml', 'P1');
        fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Tema editado' } });
        fireEvent.change(screen.getByLabelText('Parte de la partitura'), { target: { value: 'P2' } });
        expect(convertMusicXml).toHaveBeenLastCalledWith(score, 'demo.musicxml', 'P2');
        expect(screen.getByLabelText('Título')).toHaveValue(draft.title);
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar y agregar' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('ignores a file read that completes after cancellation', async () => {
        let finishRead: ((buffer: ArrayBuffer) => void) | undefined;
        readMusicXmlFile.mockReturnValue(score);
        const file = fileWithRead(() => new Promise(resolve => { finishRead = resolve; }));
        const onClose = vi.fn();
        const view = render(<MusicXmlImportDialog open onClose={onClose} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [file] } });
        fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
        view.rerender(<MusicXmlImportDialog open={false} onClose={onClose} onConfirm={vi.fn()}/>);
        await act(async () => finishRead?.(new Uint8Array([1]).buffer));
        expect(readMusicXmlFile).not.toHaveBeenCalled();
    });

    it('ignores a stale read after a newer file is selected', async () => {
        const pending: Array<(buffer: ArrayBuffer) => void> = [];
        readMusicXmlFile.mockReturnValue(score);
        convertMusicXml.mockReturnValue({ ok: true, draft });
        render(<MusicXmlImportDialog open onClose={vi.fn()} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [fileWithRead(() => new Promise(resolve => pending.push(resolve)), 'first.xml')] } });
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [fileWithRead(() => new Promise(resolve => pending.push(resolve)), 'second.xml')] } });
        await act(async () => pending[1]?.(new Uint8Array([2]).buffer));
        await waitFor(() => expect(screen.getByText(/second.xml/)).toBeInTheDocument());
        await act(async () => pending[0]?.(new Uint8Array([1]).buffer));
        expect(screen.getByText(/second.xml/)).toBeInTheDocument();
        expect(screen.queryByText(/first.xml/)).not.toBeInTheDocument();
    });

    it('keeps the dialog open on a conversion error', async () => {
        readMusicXmlFile.mockReturnValue({ ...score, parts: [score.parts[0]] });
        convertMusicXml.mockReturnValue({ ok: false, error: 'Compás no admitido' });
        render(<MusicXmlImportDialog open onClose={vi.fn()} onConfirm={vi.fn()}/>);
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [successfulRead()] } });
        expect(await screen.findByRole('alert')).toHaveTextContent('Compás no admitido');
        expect(screen.getByRole('button', { name: 'Confirmar y agregar' })).toBeDisabled();
    });
});

describe('Repertoire MusicXML import', () => {
    it('adds a new validated song once without changing the saved list', async () => {
        readMusicXmlFile.mockReturnValue({ ...score, parts: [score.parts[0]] });
        convertMusicXml.mockReturnValue({ ok: true, draft });
        const existing = { id: 'old', title: 'Tema conservado', rhythm: 'zamba', bpm: 90, chart: 'A | C | 1', shift: 0 };
        const list = { songs: [existing], save: vi.fn() } as unknown as Setlist;
        render(<Repertoire list={list}/>);
        fireEvent.click(screen.getByRole('button', { name: 'Repertorio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Importar…' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'MusicXML' }));
        fireEvent.change(screen.getByTestId('musicxml-file-input'), { target: { files: [successfulRead()] } });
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
