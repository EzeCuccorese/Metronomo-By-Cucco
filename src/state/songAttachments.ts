export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export type SongPdf = {
  songId: string;
  blob: Blob;
  fileName: string;
  byteSize: number;
  updatedAt: number;
};

export type SongPdfErrorCode = 'invalid' | 'too-large' | 'unavailable' | 'quota' | 'write-failed';

export class SongPdfError extends Error {
  readonly code: SongPdfErrorCode;

  constructor(code: SongPdfErrorCode, message: string) {
    super(message);
    this.name = 'SongPdfError';
    this.code = code;
  }
}

const DATABASE_NAME = 'cucco-local';
const DATABASE_VERSION = 1;
const STORE_NAME = 'songPdfs';
const CHANGE_EVENT = 'cucco-song-pdfs-changed';
let databasePromise: Promise<IDBDatabase> | undefined;

export async function getSongPdf(songId: string): Promise<SongPdf | undefined> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const completed = transactionCompletion(transaction);
  try {
    const result = await requestResult<SongPdf | undefined>(transaction.objectStore(STORE_NAME).get(songId));
    await completed;
    return result;
  } catch (error) {
    await completed.catch(() => undefined);
    throw mapStorageError(error);
  }
}

export async function putSongPdf(songId: string, file: File): Promise<SongPdf> {
  const record = await createRecord(songId, file, file.name);
  await writeRecords([record], false);
  emitChanged();
  return record;
}

export async function removeSongPdf(songId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const completed = transactionCompletion(transaction);
  const store = transaction.objectStore(STORE_NAME);
  try {
    const existing = await requestResult<SongPdf | undefined>(store.get(songId));
    if (existing) store.delete(songId);
    await completed;
    if (existing) emitChanged();
  } catch (error) {
    await completed.catch(() => undefined);
    throw mapStorageError(error);
  }
}

export async function restoreSongPdfs(files: SongPdf[]): Promise<number> {
  if (files.length === 0) return 0;
  const records = await Promise.all(files.map(async (entry) => {
    const validated = await createRecord(entry.songId, entry.blob, entry.fileName);
    return { ...validated, updatedAt: Number.isFinite(entry.updatedAt) && entry.updatedAt > 0 ? entry.updatedAt : validated.updatedAt };
  }));
  const seen = new Set<string>();
  for (const record of records) {
    if (seen.has(record.songId)) throw invalidPdf('La restauración contiene canciones duplicadas.');
    seen.add(record.songId);
  }
  const added = await writeRecords(records, true);
  if (added > 0) emitChanged();
  return added;
}

async function createRecord(songId: string, blob: Blob, fileName: string): Promise<SongPdf> {
  if (!songId.trim() || !fileName.trim() || !isBlobLike(blob)) {
    throw invalidPdf('El PDF o la canción no son válidos.');
  }
  if (blob.size === 0) throw invalidPdf('El PDF está vacío.');
  if (blob.size > MAX_PDF_BYTES) {
    throw new SongPdfError('too-large', 'El PDF supera el límite de 10 MiB.');
  }
  if (blob.type.toLowerCase() !== 'application/pdf') {
    throw invalidPdf('El archivo debe tener tipo PDF.');
  }
  const signature = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  if (new TextDecoder().decode(signature) !== '%PDF-') {
    throw invalidPdf('El archivo no tiene una firma PDF válida.');
  }
  return { songId, blob, fileName, byteSize: blob.size, updatedAt: Date.now() };
}

function isBlobLike(value: Blob): boolean {
  return typeof value?.size === 'number' && typeof value?.type === 'string' && typeof value?.slice === 'function';
}

async function writeRecords(records: SongPdf[], onlyMissing: boolean): Promise<number> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const completed = transactionCompletion(transaction);
  const store = transaction.objectStore(STORE_NAME);
  let changed = 0;
  try {
    for (const record of records) {
      if (onlyMissing && await requestResult(store.getKey(record.songId)) !== undefined) continue;
      store.put(record);
      changed += 1;
    }
    await completed;
    return changed;
  } catch (error) {
    abortTransaction(transaction);
    await completed.catch(() => undefined);
    throw mapStorageError(error);
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new SongPdfError('unavailable', 'El almacenamiento local no está disponible.'));
  }
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: 'songId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(mapStorageError(request.error));
    request.onblocked = () => reject(new SongPdfError('unavailable', 'El almacenamiento está bloqueado por otra pestaña.'));
  }).catch((error): never => {
    databasePromise = undefined;
    throw error;
  });
  databasePromise = opening;
  return opening;
}

function requestResult<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

function transactionCompletion(transaction: IDBTransaction): Promise<void> {
  const completed = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(mapStorageError(transaction.error));
    transaction.onerror = () => reject(mapStorageError(transaction.error));
  });
  void completed.catch(() => undefined);
  return completed;
}

function abortTransaction(transaction: IDBTransaction): void {
  try {
    transaction.abort();
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
  }
}

function mapStorageError(error: unknown): SongPdfError {
  if (error instanceof SongPdfError) return error;
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'QuotaExceededError') {
    return new SongPdfError('quota', 'No hay espacio suficiente. Liberá espacio en el dispositivo e intentá de nuevo.');
  }
  if (name === 'InvalidStateError' || name === 'SecurityError') {
    return new SongPdfError('unavailable', 'El almacenamiento local está bloqueado o no disponible.');
  }
  return new SongPdfError('write-failed', 'No se pudo guardar el PDF. El archivo anterior se conserva.');
}

function invalidPdf(message: string): SongPdfError {
  return new SongPdfError('invalid', message);
}

function emitChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_EVENT));
}
