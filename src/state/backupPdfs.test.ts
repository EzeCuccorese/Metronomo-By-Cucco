import { describe, expect, it } from 'vitest';
import { mergeArchive, type Archive } from './backup';
import { createBackup, MAX_BACKUP_PDF_BYTES, parseBackup } from './backupPdfs';
import type { SongPdf } from './songAttachments';
import type { Song } from '../theory/setlist';

const empty: Archive = { version: 1, exercises: [], routines: [], history: [], songs: [], cursor: null };
const song: Song = { id: 'song-1', title: 'Tema', chart: 'A | Am', rhythm: 'zamba', bpm: 72, shift: 0 };

function pdf(songId = song.id, bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])): SongPdf {
    return { songId, fileName: 'tema.pdf', byteSize: bytes.length, updatedAt: 1, blob: new Blob([bytes], { type: 'application/pdf' }) };
}

function inputFile(blob: Blob): File {
    return { size: blob.size, text: () => blob.text() } as File;
}

describe('PDF backups', () => {
    it('keeps exports without the explicit option in v1 format', async () => {
        const blob = await createBackup(empty, false, [pdf()]);
        const parsed = await parseBackup(inputFile(blob));
        expect(JSON.parse(await blob.text()).version).toBe(1);
        expect(parsed).toEqual({ archive: empty, pdfs: [] });
    });

    it('round-trips a versioned PDF backup with synthetic bytes', async () => {
        const archive = { ...empty, songs: [song] };
        const parsed = await parseBackup(inputFile(await createBackup(archive, true, [pdf()])));
        expect(parsed.archive).toEqual(archive);
        expect(parsed.pdfs[0]).toMatchObject({ songId: song.id, fileName: 'tema.pdf', byteSize: 8 });
        expect([...new Uint8Array(await parsed.pdfs[0].blob.arrayBuffer())]).toEqual([37, 80, 68, 70, 45, 49, 46, 55]);
    });

    it('rejects PDF payloads without a PDF signature before restore', async () => {
        const archive = { ...empty, songs: [song] };
        await expect(createBackup(archive, true, [pdf(song.id, new Uint8Array([1, 2, 3]))])).rejects.toThrow('PDF válido');
    });

    it('enforces the aggregate PDF limit before producing a backup', async () => {
        const archive = { ...empty, songs: [song, { ...song, id: 'song-2' }, { ...song, id: 'song-3' }, { ...song, id: 'song-4' }] };
        const large = new Uint8Array(10 * 1024 * 1024);
        large.set([37, 80, 68, 70, 45]);
        const files = archive.songs.map(item => pdf(item.id, large));
        expect(MAX_BACKUP_PDF_BYTES).toBe(30 * 1024 * 1024);
        await expect(createBackup(archive, true, files)).rejects.toThrow('30 MiB');
    });

    it('maps a conflicting imported song ID to the preserved duplicate ID', () => {
        const local = { ...empty, songs: [song] };
        const incoming = { ...empty, songs: [{ ...song, title: 'Tema editado' }] };
        const result = mergeArchive(local, incoming);
        expect(result.songIds['song-1']).toBe('song-1~2');
        expect(result.archive.songs.map(item => item.id)).toEqual(['song-1', 'song-1~2']);
    });
});
