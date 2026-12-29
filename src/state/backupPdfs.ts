import { parseArchive, type Archive } from './backup';
import { MAX_PDF_BYTES, type SongPdf } from './songAttachments';

export const MAX_BACKUP_V1_BYTES = 5_000_000;
export const MAX_BACKUP_PDF_BYTES = 30 * 1024 * 1024;
export const MAX_BACKUP_V2_BYTES = 48 * 1024 * 1024;

type PdfEntry = { songId: string; fileName: string; byteSize: number; updatedAt: number; data: string };
type PdfEnvelope = { version: 2; archive: Archive; pdfs: PdfEntry[] };
export type ParsedBackup = { archive: Archive; pdfs: SongPdf[] };

export async function createBackup(archive: Archive, includePdfs: boolean, files: SongPdf[] = []): Promise<Blob> {
    if (!includePdfs) return limitedBlob(JSON.stringify(archive), MAX_BACKUP_V1_BYTES);
    const pdfs = await encodePdfs(archive, files);
    const envelope: PdfEnvelope = { version: 2, archive, pdfs };
    return limitedBlob(JSON.stringify(envelope), MAX_BACKUP_V2_BYTES);
}

export async function parseBackup(file: File): Promise<ParsedBackup> {
    if (file.size > MAX_BACKUP_V2_BYTES) throw Error('El respaldo supera el límite de 48 MiB.');
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (isPdfEnvelope(parsed)) return parsePdfEnvelope(parsed, raw);
    if (file.size > MAX_BACKUP_V1_BYTES) throw Error('El respaldo supera el límite de 5 MB.');
    return { archive: parseArchive(raw), pdfs: [] };
}

async function encodePdfs(archive: Archive, files: SongPdf[]): Promise<PdfEntry[]> {
    let total = 0;
    const songIds = new Set(archive.songs.map(song => song.id));
    const pdfs: PdfEntry[] = [];
    for (const file of files) {
        if (!songIds.has(file.songId)) continue;
        total += file.blob.size;
        if (total > MAX_BACKUP_PDF_BYTES) throw Error('Los PDFs superan el límite total de 30 MiB.');
        if (!isNonEmpty(file.fileName) || !isTimestamp(file.updatedAt) || file.blob.type.toLowerCase() !== 'application/pdf') throw Error('Los datos del PDF no son válidos.');
        const bytes = new Uint8Array(await file.blob.arrayBuffer());
        validatePdf(bytes, file.byteSize);
        pdfs.push({ songId: file.songId, fileName: file.fileName, byteSize: bytes.length, updatedAt: file.updatedAt, data: toBase64(bytes) });
    }
    return pdfs;
}

async function parsePdfEnvelope(envelope: PdfEnvelope, raw: string): Promise<ParsedBackup> {
    if (byteLength(raw) > MAX_BACKUP_V2_BYTES) throw Error('El respaldo supera el límite de 48 MiB.');
    const archive = parseArchive(JSON.stringify(envelope.archive));
    if (!Array.isArray(envelope.pdfs)) throw Error('Respaldo inválido');
    const songIds = new Set(archive.songs.map(song => song.id));
    let total = 0;
    const pdfs: SongPdf[] = [];
    const seen = new Set<string>();
    for (const item of envelope.pdfs) {
        if (!isPdfEntry(item) || !songIds.has(item.songId) || seen.has(item.songId)) throw Error('PDF inválido en el respaldo');
        const bytes = fromBase64(item.data);
        total += bytes.length;
        if (bytes.length !== item.byteSize || bytes.length > MAX_PDF_BYTES || total > MAX_BACKUP_PDF_BYTES) throw Error('Tamaño de PDF inválido en el respaldo');
        validatePdf(bytes, item.byteSize);
        seen.add(item.songId);
        pdfs.push({ songId: item.songId, fileName: item.fileName, byteSize: item.byteSize, updatedAt: item.updatedAt, blob: pdfBlob(bytes) });
    }
    return { archive, pdfs };
}

function validatePdf(bytes: Uint8Array, expectedSize: number): void {
    if (bytes.length === 0 || bytes.length > MAX_PDF_BYTES || bytes.length !== expectedSize || new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') {
        throw Error('El archivo no es un PDF válido o supera el límite de 10 MiB.');
    }
}

function isPdfEnvelope(value: unknown): value is PdfEnvelope {
    return typeof value === 'object' && value !== null && 'version' in value && value.version === 2 && 'archive' in value && 'pdfs' in value;
}

function isPdfEntry(value: unknown): value is PdfEntry {
    if (!isRecord(value)) return false;
    return isNonEmpty(value.songId) && isNonEmpty(value.fileName) && Number.isSafeInteger(value.byteSize) && isTimestamp(value.updatedAt) && isBase64(value.data);
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }
function isNonEmpty(value: unknown): value is string { return typeof value === 'string' && value.length > 0 && value.length <= 255; }
function isTimestamp(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
function isBase64(value: unknown): value is string { return typeof value === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(value); }

function pdfBlob(bytes: Uint8Array): Blob {
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    return new Blob([copy], { type: 'application/pdf' });
}

function limitedBlob(json: string, limit: number): Blob {
    if (byteLength(json) > limit) throw Error('El respaldo supera el límite permitido.');
    return new Blob([json], { type: 'application/json' });
}

function byteLength(value: string): number { return new TextEncoder().encode(value).length; }

function toBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
    const binary = atob(value);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
}
