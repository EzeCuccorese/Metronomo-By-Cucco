import { useCallback, useState } from 'react';
import { Alert, Box, Button, ButtonGroup, CircularProgress, Typography } from '@mui/material';
import { clampZoom } from './pdf/pdfViewerSizing';
import { LocalPdfCanvas } from './pdf/LocalPdfCanvas';
import { useLocalPdfDocument } from './pdf/useLocalPdfDocument';

export function LocalPdfViewer({ blob }: { blob: Blob }) {
  const { document, pageCount, loading, error: documentError } = useLocalPdfDocument(blob);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(true);
  const [renderError, setRenderError] = useState({ blob, message: '' });
  const onRenderError = useCallback((message: string) => setRenderError({ blob, message }), [blob]);
  const error = documentError || (renderError.blob === blob ? renderError.message : '');
  const visiblePage = pageCount ? Math.min(pageNumber, pageCount) : 1;

  return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, height: '100%', minHeight: 0 }}>
    <Box sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 0.5,
      '@media (min-width: 700px) and (max-height: 500px)': {
        flexDirection: 'row',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
      },
    }}>
      <ButtonGroup size="small" aria-label="Controles de página del PDF">
        <Button sx={{ minHeight: 44 }} disabled={loading || visiblePage <= 1} onClick={() => setPageNumber(value => Math.max(1, Math.min(value, pageCount) - 1))}>Anterior</Button>
        <Button sx={{ minHeight: 44 }} disabled aria-live="polite">{pageCount ? `${visiblePage} / ${pageCount}` : '— / —'}</Button>
        <Button sx={{ minHeight: 44 }} disabled={loading || visiblePage >= pageCount} onClick={() => setPageNumber(value => Math.min(pageCount, Math.max(value, 1) + 1))}>Siguiente</Button>
      </ButtonGroup>
      <Box sx={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}>
        <Button size="small" sx={{ minHeight: 44 }} onClick={() => { setFitWidth(true); setZoom(1); }}>Ajustar ancho</Button>
        <Button size="small" aria-label="Reducir zoom" sx={{ minWidth: 44, minHeight: 44 }} disabled={zoom <= 0.5} onClick={() => setZoom(value => clampZoom(value - 0.25))}>−</Button>
        <Typography variant="caption" aria-live="polite" sx={{ minWidth: '3ch', textAlign: 'center' }}>{Math.round(zoom * 100)}%</Typography>
        <Button size="small" aria-label="Aumentar zoom" sx={{ minWidth: 44, minHeight: 44 }} disabled={zoom >= 2} onClick={() => setZoom(value => clampZoom(value + 0.25))}>+</Button>
      </Box>
    </Box>
    {loading && <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, py: 2 }}><CircularProgress size={20} /><Typography>Cargando PDF…</Typography></Box>}
    {error && <Alert severity="error" role="alert">{error}</Alert>}
    <LocalPdfCanvas document={document} pageNumber={visiblePage} fitWidth={fitWidth} zoom={zoom} loading={loading || Boolean(error)} onError={onRenderError} />
  </Box>;
}
