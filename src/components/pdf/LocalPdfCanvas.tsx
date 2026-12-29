import { useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getCanvasScale } from './pdfViewerSizing';

export function LocalPdfCanvas({ document, pageNumber, fitWidth, zoom, loading, onError }: {
  document: PDFDocumentProxy | null;
  pageNumber: number;
  fitWidth: boolean;
  zoom: number;
  loading: boolean;
  onError: (error: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setViewportWidth(node.clientWidth));
    observer.observe(node);
    setViewportWidth(node.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!document || !canvas || !viewportWidth) return;
    let renderTask: { cancel: () => void; promise: Promise<void> } | undefined;
    void (async () => {
      try {
        const page = await document.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const widthScale = Math.min(1.5, Math.max(0.5, (viewportWidth - 24) / baseViewport.width));
        const requestedScale = (fitWidth ? widthScale : 1) * zoom;
        const scale = getCanvasScale(baseViewport.width, baseViewport.height, requestedScale, 1);
        const viewport = page.getViewport({ scale });
        const outputScale = getCanvasScale(viewport.width, viewport.height, 1, window.devicePixelRatio);
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        renderTask = page.render({ canvas, viewport, transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0] });
        await renderTask.promise;
      } catch (cause) {
        if (!cancelled && !(cause instanceof Error && cause.name === 'RenderingCancelledException')) onError(cause instanceof Error ? cause.message : 'No se pudo mostrar este PDF.');
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [document, pageNumber, fitWidth, zoom, viewportWidth, loading, onError]);

  return <Box ref={viewportRef} sx={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto', overscrollBehavior: 'contain', textAlign: 'center', touchAction: 'pan-x pan-y' }}>
    <canvas ref={canvasRef} aria-label={document ? `Página ${pageNumber} de ${document.numPages}` : `Página ${pageNumber} del PDF`} style={{ display: loading ? 'none' : 'inline-block', maxWidth: 'none', background: 'white' }} />
  </Box>;
}
