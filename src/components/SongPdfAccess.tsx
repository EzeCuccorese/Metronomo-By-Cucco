import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { getSongPdf, putSongPdf, removeSongPdf, type SongPdf } from '../state/songAttachments';
import { LocalPdfViewer } from './LocalPdfViewer';

function formatSize(byteSize: number) {
    return `${Math.max(1, Math.round(byteSize / 1024))} KB`;
}

function readableError(cause: unknown, fallback: string) {
    return cause instanceof Error ? cause.message : fallback;
}

export function SongPdfAccess({ songId, songTitle }: { songId: string; songTitle: string }) {
    const [open, setOpen] = useState(false);
    const [attachment, setAttachment] = useState<SongPdf>();
    const [confirmReplace, setConfirmReplace] = useState(false);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const readGeneration = useRef(0);

    useEffect(() => {
        let mounted = true;
        const refresh = async () => {
            const generation = ++readGeneration.current;
            try {
                const next = await getSongPdf(songId);
                if (mounted && generation === readGeneration.current) setAttachment(next);
            } catch (cause) {
                if (mounted) setError(readableError(cause, 'No se pudo leer el PDF local.'));
            }
        };
        const onChanged = () => { void refresh(); };
        void refresh();
        window.addEventListener('cucco-song-pdfs-changed', onChanged);
        return () => {
            mounted = false;
            window.removeEventListener('cucco-song-pdfs-changed', onChanged);
        };
    }, [songId]);

    const close = () => {
        setOpen(false);
        setConfirmReplace(false);
        setConfirmRemove(false);
        setError('');
    };

    const refreshAttachment = async () => {
        try {
            const next = await getSongPdf(songId);
            setAttachment(next);
            return next;
        } catch (cause) {
            setError(readableError(cause, 'No se pudo leer el PDF local.'));
            return undefined;
        }
    };

    const openAccess = async () => {
        setBusy(true);
        setError('');
        await refreshAttachment();
        setOpen(true);
        setBusy(false);
    };

    const chooseFile = () => {
        setError('');
        if (attachment) setConfirmReplace(true);
        else inputRef.current?.click();
    };

    const saveSelectedFile = async (file?: File) => {
        if (!file) return;
        setBusy(true);
        setError('');
        try {
            setAttachment(await putSongPdf(songId, file));
            setConfirmReplace(false);
        } catch (cause) {
            setError(readableError(cause, 'No se pudo guardar el PDF. El adjunto actual se conserva.'));
        } finally {
            setBusy(false);
            if (inputRef.current) inputRef.current.value = '';
        }
    };

    const downloadAttachment = async () => {
        try {
            const latest = await getSongPdf(songId);
            if (!latest) throw new Error('El PDF ya no está disponible.');
            const url = URL.createObjectURL(latest.blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = latest.fileName;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (cause) {
            setError(readableError(cause, 'No se pudo descargar el PDF.'));
        }
    };

    const removeAttachment = async () => {
        setBusy(true);
        setError('');
        try {
            await removeSongPdf(songId);
            setAttachment(undefined);
            setConfirmRemove(false);
        } catch (cause) {
            setError(readableError(cause, 'No se pudo quitar el PDF. Se conserva el adjunto.'));
            setConfirmRemove(false);
        } finally {
            setBusy(false);
        }
    };

    return <>
        <Button size="small" aria-label={`${attachment ? 'Ver PDF' : 'Adjuntar PDF'} de ${songTitle}`} onClick={() => { void openAccess(); }} sx={{ minHeight: 44, px: 1 }}>
            {attachment ? 'PDF' : '+ PDF'}
        </Button>
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden aria-label={`Seleccionar PDF de ${songTitle}`} onChange={event => { void saveSelectedFile(event.target.files?.[0]); }} />
        <Dialog open={open} onClose={close} fullScreen sx={{ '& .MuiDialog-paper': { maxHeight: '100dvh', display: 'flex', flexDirection: 'column' } }}>
            <DialogTitle sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 0,
                py: 1,
                '@media (min-width: 700px) and (max-height: 500px)': {
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    gap: 1.5,
                    py: 0.5,
                    '& > :first-of-type': { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    '& > :last-child': { flex: '0 1 38%', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
            }}>
                <Typography component="span" variant="h6" sx={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{`PDF · ${songTitle}`}</Typography>
                {attachment ? <Typography component="span" variant="body2">{attachment.fileName} · {formatSize(attachment.byteSize)}</Typography> : <Typography component="span" variant="body2">No hay un PDF guardado para este tema.</Typography>}
            </DialogTitle>
            <DialogContent sx={{
                display: 'flex',
                flex: '1 1 auto',
                flexDirection: 'column',
                minHeight: 0,
                gap: 1,
                py: 1,
                '& .MuiButton-root': { minHeight: 44 },
                '@media (min-width: 700px) and (max-height: 500px)': { gap: 0.5, py: 0.5 },
            }}>
                {error && <Alert severity="error" role="alert">{error}</Alert>}
                {attachment && <LocalPdfViewer key={`${songId}:${attachment.updatedAt}`} blob={attachment.blob} />}
            </DialogContent>
            <DialogActions sx={{
                flexWrap: 'wrap',
                justifyContent: 'flex-start',
                pb: 2,
                '& .MuiButton-root': { minHeight: 44 },
                '@media (min-width: 700px) and (max-height: 500px)': { flexWrap: 'nowrap', pb: 0.5, pt: 0.5 },
            }}>
                {attachment && <>
                    <Button disabled={busy} onClick={() => { void downloadAttachment(); }}>Descargar PDF</Button>
                    <Button color="error" disabled={busy} onClick={() => setConfirmRemove(true)}>Quitar PDF</Button>
                </>}
                <Button disabled={busy} onClick={chooseFile}>{attachment ? 'Reemplazar PDF' : 'Adjuntar PDF'}</Button>
                <Button onClick={close}>Volver al ensayo</Button>
            </DialogActions>
        </Dialog>
        <Dialog open={confirmReplace} onClose={() => setConfirmReplace(false)}>
            <DialogTitle>Reemplazar PDF</DialogTitle>
            <DialogContent>El PDF actual se conserva si no se puede guardar el nuevo.</DialogContent>
            <DialogActions sx={{ '& .MuiButton-root': { minHeight: 44 } }}><Button onClick={() => setConfirmReplace(false)}>Cancelar</Button><Button onClick={() => { setConfirmReplace(false); inputRef.current?.click(); }}>Elegir reemplazo</Button></DialogActions>
        </Dialog>
        <Dialog open={confirmRemove} onClose={() => setConfirmRemove(false)}>
            <DialogTitle>Quitar PDF</DialogTitle>
            <DialogContent>Se eliminará el PDF local de {songTitle}.</DialogContent>
            <DialogActions sx={{ '& .MuiButton-root': { minHeight: 44 } }}><Button onClick={() => setConfirmRemove(false)}>Cancelar</Button><Button color="error" disabled={busy} onClick={() => { void removeAttachment(); }}>Quitar PDF</Button></DialogActions>
        </Dialog>
    </>;
}
