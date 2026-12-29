import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material';
import { MAX_MIDI_BYTES } from '../theory/midiFile';
import { parseMidiFile, type MidiImportDraft } from '../theory/midiImport';
import { ImportDraftFields } from './ImportDraftFields';

interface MidiImportDialogProps {
    open: boolean;
    onClose: () => void;
    onConfirm: (draft: MidiImportDraft) => string | undefined;
}

const ACCEPTED_MIDI = '.mid,.midi,audio/midi,audio/x-midi';
const MIDI_SIZE_LIMIT = '2 MiB';

function formatBytes(bytes: number) {
    return `${(bytes / 1024).toFixed(1)} KB`;
}

export function MidiImportDialog({ open, onClose, onConfirm }: MidiImportDialogProps) {
    const [draft, setDraft] = useState<MidiImportDraft>();
    const [fileLabel, setFileLabel] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const requestId = useRef(0);
    const input = useRef<HTMLInputElement>(null);
    const confirming = useRef(false);

    function reset() {
        requestId.current += 1;
        confirming.current = false;
        setDraft(undefined);
        setFileLabel('');
        setError('');
        setBusy(false);
        if (input.current) input.current.value = '';
    }

    function close() {
        reset();
        onClose();
    }

    useEffect(() => () => { requestId.current += 1; }, []);

    async function readFile(file: File) {
        const request = ++requestId.current;
        setDraft(undefined);
        setError('');
        setFileLabel(`${file.name} · ${formatBytes(file.size)}`);
        if (file.size > MAX_MIDI_BYTES) {
            setError(`El archivo supera el máximo de ${MIDI_SIZE_LIMIT}.`);
            return;
        }
        setBusy(true);
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (request !== requestId.current) return;
            if (bytes.byteLength > MAX_MIDI_BYTES) {
                setError(`El archivo leído supera el máximo de ${MIDI_SIZE_LIMIT}.`);
                return;
            }
            const result = parseMidiFile(bytes, file.name);
            if (result.ok) setDraft(result.draft);
            else setError(result.error);
        } catch (cause) {
            if (request === requestId.current) setError(cause instanceof Error ? `No se pudo leer el archivo: ${cause.message}` : 'No se pudo leer el archivo MIDI.');
        } finally {
            if (request === requestId.current) setBusy(false);
        }
    }

    function confirm() {
        if (!draft || confirming.current) return;
        confirming.current = true;
        try {
            const message = onConfirm(draft);
            if (message) {
                confirming.current = false;
                setError(message);
            }
            else close();
        } catch (cause) {
            confirming.current = false;
            setError(cause instanceof Error ? cause.message : 'No se pudo agregar el tema.');
        }
    }

    function updateDraft(changes: Partial<MidiImportDraft>) {
        setDraft(current => current ? { ...current, ...changes } : current);
        setError('');
    }

    return <Dialog open={open} onClose={close} fullWidth className="practice-dialog" sx={{ '& .MuiDialog-paper': { maxHeight: 'calc(100dvh - 20px)' } }}>
        <DialogTitle className="desk-row">Importar MIDI<Button onClick={close}>Cerrar</Button></DialogTitle>
        <DialogContent sx={{ minHeight: 0, overflowY: 'auto', overscrollBehaviorY: 'contain' }}>
            <Stack spacing={1.5} sx={{ py: 1 }}>
                <p>Archivo MIDI estándar SMF 0 o 1, hasta {MIDI_SIZE_LIMIT}. Se procesa en este dispositivo. El borrador se puede editar antes de agregarlo.</p>
                <Button component="label" variant="outlined" sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
                    Elegir archivo MIDI
                    <input ref={input} hidden data-testid="midi-file-input" type="file" accept={ACCEPTED_MIDI} onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void readFile(file);
                    }}/>
                </Button>
                {fileLabel && <div aria-live="polite">{fileLabel}</div>}
                {busy && <div role="status">Leyendo archivo…</div>}
                {error && <Alert severity="error" role="alert">{error}</Alert>}
                {draft && <ImportDraftFields draft={draft} onChange={updateDraft}/>}
            </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={close}>Cancelar</Button>
            <Button variant="contained" disabled={!draft || busy || !draft.chart.trim()} onClick={confirm}>Confirmar y agregar</Button>
        </DialogActions>
    </Dialog>;
}
