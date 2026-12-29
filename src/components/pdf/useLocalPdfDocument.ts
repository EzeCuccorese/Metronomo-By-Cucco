import { useEffect, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export function useLocalPdfDocument(blob: Blob) {
  const [state, setState] = useState<{ blob: Blob; document: PDFDocumentProxy | null; pageCount: number; loading: boolean; error: string }>({ blob, document: null, pageCount: 0, loading: true, error: '' });
  const isCurrent = state.blob === blob;

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    void (async () => {
      try {
        const [{ getDocument, GlobalWorkerOptions }, data] = await Promise.all([import('pdfjs-dist'), blob.arrayBuffer()]);
        if (cancelled) return;
        GlobalWorkerOptions.workerSrc = workerUrl;
        loadingTask = getDocument({ data: new Uint8Array(data), isEvalSupported: false });
        const document = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        setState({ blob, document, pageCount: document.numPages, loading: false, error: '' });
      } catch (cause) {
        if (!cancelled) setState({ blob, document: null, pageCount: 0, loading: false, error: cause instanceof Error ? cause.message : 'No se pudo mostrar este PDF.' });
      }
    })();
    return () => {
      cancelled = true;
      if (loadingTask) void loadingTask.destroy();
    };
  }, [blob]);

  return {
    document: isCurrent ? state.document : null,
    pageCount: isCurrent ? state.pageCount : 0,
    loading: !isCurrent || state.loading,
    error: isCurrent ? state.error : ''
  };
}
