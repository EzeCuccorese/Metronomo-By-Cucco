/** @vitest-environment node */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PDF_BYTES, getSongPdf, putSongPdf, removeSongPdf, restoreSongPdfs, SongPdfError, type SongPdf } from './songAttachments';

const signature = '%PDF-1.7\nsynthetic';
const pdfFile = (name = 'score.pdf', contents = signature, type = 'application/pdf') =>
  new File([contents], name, { type });
const restoreEntry = (songId: string, blob: Blob, fileName = 'restored.pdf'): SongPdf => ({
  songId, blob, fileName, byteSize: blob.size, updatedAt: 1
});

describe('song PDF attachments', () => {
  const ids: string[] = [];

  beforeEach(() => vi.stubGlobal('window', new EventTarget()));

  afterEach(async () => {
    while (ids.length) await removeSongPdf(ids.pop()!);
    vi.unstubAllGlobals();
  });

  it('persists a valid PDF and returns its metadata and bytes', async () => {
    const id = track('persist');
    const saved = await putSongPdf(id, pdfFile());
    const loaded = await getSongPdf(id);

    expect(loaded).toMatchObject({ songId: id, fileName: 'score.pdf', byteSize: signature.length });
    expect(loaded?.blob.type).toBe('application/pdf');
    expect(await loaded?.blob.text()).toBe(signature);
    expect(saved.updatedAt).toBeGreaterThan(0);
  });

  it('replaces atomically and signals successful mutations', async () => {
    const id = track('replace');
    const listener = vi.fn();
    window.addEventListener('cucco-song-pdfs-changed', listener);
    try {
      await putSongPdf(id, pdfFile('old.pdf'));
      await putSongPdf(id, pdfFile('new.pdf', '%PDF-2.0\nnew'));
      expect(listener).toHaveBeenCalledTimes(2);
      expect((await getSongPdf(id))?.fileName).toBe('new.pdf');
    } finally {
      window.removeEventListener('cucco-song-pdfs-changed', listener);
    }
  });

  it.each([
    ['empty', pdfFile('empty.pdf', '')],
    ['wrong MIME', pdfFile('html.pdf', signature, 'text/html')],
    ['wrong signature', pdfFile('fake.pdf', '<html>no</html>')],
    ['too large', pdfFile('large.pdf', `${signature}${'x'.repeat(MAX_PDF_BYTES)}`)]
  ])('rejects %s without changing the current attachment', async (_case, invalid) => {
    const id = track(`invalid-${_case}`);
    await putSongPdf(id, pdfFile('kept.pdf'));

    await expect(putSongPdf(id, invalid)).rejects.toBeInstanceOf(SongPdfError);
    expect((await getSongPdf(id))?.fileName).toBe('kept.pdf');
  });

  it('restores only missing PDFs in one transaction without overwriting existing data', async () => {
    const presentId = track('present');
    const missingId = track('missing');
    await putSongPdf(presentId, pdfFile('local.pdf'));

    const added = await restoreSongPdfs([
      restoreEntry(presentId, new Blob([signature], { type: 'application/pdf' }), 'backup.pdf'),
      restoreEntry(missingId, new Blob([signature], { type: 'application/pdf' }))
    ]);

    expect(added).toBe(1);
    expect((await getSongPdf(presentId))?.fileName).toBe('local.pdf');
    expect((await getSongPdf(missingId))?.fileName).toBe('restored.pdf');
  });

  it('validates every restored PDF before writing any of them', async () => {
    const firstId = track('restore-first');
    const badId = track('restore-invalid');
    const goodBlob = new Blob([signature], { type: 'application/pdf' });
    const badBlob = new Blob(['not a pdf'], { type: 'application/pdf' });

    await expect(restoreSongPdfs([
      restoreEntry(firstId, goodBlob), restoreEntry(badId, badBlob)
    ])).rejects.toBeInstanceOf(SongPdfError);
    expect(await getSongPdf(firstId)).toBeUndefined();
  });

  it('removes idempotently and emits only when a record changed', async () => {
    const id = track('remove');
    const listener = vi.fn();
    window.addEventListener('cucco-song-pdfs-changed', listener);
    try {
      await removeSongPdf(id);
      await putSongPdf(id, pdfFile());
      await removeSongPdf(id);
      await removeSongPdf(id);
      expect(await getSongPdf(id)).toBeUndefined();
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('cucco-song-pdfs-changed', listener);
    }
  });

  it('returns zero for an empty restore without requiring IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await restoreSongPdfs([])).toBe(0);
  });

  function track(label: string): string {
    const id = `${label}-${crypto.randomUUID()}`;
    ids.push(id);
    return id;
  }
});
