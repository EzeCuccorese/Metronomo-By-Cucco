import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material';
import { MAX_MUSIC_XML_BYTES, readMusicXmlFile, type MusicXmlScore } from '../theory/musicXmlFile';
import { convertMusicXml } from '../theory/musicXmlImport';
import type { MidiImportDraft } from '../theory/midiImport';
import { ImportDraftFields } from './ImportDraftFields';

interface MusicXmlImportDialogProps {
    open: boolean;
    onClose: () => void;
    onConfirm: (draft: MidiImportDraft) => string | undefined;
}

const SIZE_LIMIT = '2 MiB';
const formatBytes = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

async function loadBytes(file: File): Promise<Uint8Array> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > MAX_MUSIC_XML_BYTES) throw Error(`El archivo leído supera el máximo de ${SIZE_LIMIT}.`);
    return bytes;
}

function PartPicker({ score, selectedPart, onChoose }: { score: MusicXmlScore; selectedPart: string; onChoose: (partId: string) => void }) {
    if (score.parts.length < 2) return null;
    return <>
        <label>Parte
            <select aria-label="Parte de la partitura" value={selectedPart} onChange={event => onChoose(event.target.value)}>
                <option value="">Elegí una parte</option>
                {score.parts.map(part => <option key={part.id} value={part.id}>{part.name}</option>)}
            </select>
        </label>
        {!selectedPart && <Alert severity="info">Elegí una parte para preparar el borrador.</Alert>}
    </>;
}

function ReadStatus({ fileName, busy, error }: { fileName: string; busy: boolean; error: string }) {
    return <>
        {fileName && <div aria-live="polite">{fileName}</div>}
        {busy && <div role="status">Leyendo archivo…</div>}
        {error && <Alert severity="error" role="alert">{error}</Alert>}
    </>;
}

function DraftPreview({ draft, onChange }: { draft?: MidiImportDraft; onChange: (changes: Partial<MidiImportDraft>) => void }) {
    return draft ? <ImportDraftFields draft={draft} onChange={onChange}/> : null;
}

export function MusicXmlImportDialog({ open, onClose, onConfirm }: MusicXmlImportDialogProps) {
    const [score, setScore] = useState<MusicXmlScore>();
    const [selectedPart, setSelectedPart] = useState('');
    const [draft, setDraft] = useState<MidiImportDraft>();
    const [fileName, setFileName] = useState('');
    const [sourceName, setSourceName] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const requestId = useRef(0);
    const input = useRef<HTMLInputElement>(null);
    const confirming = useRef(false);

    function reset() {
        requestId.current += 1;
        confirming.current = false;
        setScore(undefined);
        setSelectedPart('');
        setDraft(undefined);
        setFileName('');
        setSourceName('');
        setError('');
        setBusy(false);
        if (input.current) input.current.value = '';
    }

    function close() { reset(); onClose(); }
    useEffect(() => () => { requestId.current += 1; }, []);

    async function readFile(file: File) {
        const request = ++requestId.current;
        setScore(undefined);
        setSelectedPart('');
        setDraft(undefined);
        setError('');
        setBusy(false);
        setFileName(`${file.name} · ${formatBytes(file.size)}`);
        setSourceName(file.name);
        if (file.size > MAX_MUSIC_XML_BYTES) {
            setError(`El archivo supera el máximo de ${SIZE_LIMIT}.`);
            return;
        }
        setBusy(true);
        try {
            const bytes = await loadBytes(file);
            if (request !== requestId.current) return;
            const parsed = readMusicXmlFile(bytes);
            const firstPart = parsed.parts.length === 1 ? parsed.parts[0] : undefined;
            setScore(parsed);
            if (firstPart) {
                setSelectedPart(firstPart.id);
                convertPart(parsed, file.name, firstPart.id);
            }
        } catch (cause) {
            if (request === requestId.current) setError(cause instanceof Error ? cause.message : 'No se pudo leer el archivo MusicXML.');
        } finally {
            if (request === requestId.current) setBusy(false);
        }
    }

    function convertPart(parsed: MusicXmlScore, sourceName: string, partId: string) {
        setDraft(undefined);
        setError('');
        const result = convertMusicXml(parsed, sourceName, partId);
        if (result.ok) setDraft(result.draft);
        else setError(result.error);
    }

    function choosePart(partId: string) {
        setSelectedPart(partId);
        setDraft(undefined);
        if (score && partId) convertPart(score, sourceName, partId);
    }

    function updateDraft(changes: Partial<MidiImportDraft>) {
        setDraft(current => current ? { ...current, ...changes } : current);
        setError('');
    }

    function confirm() {
        if (!draft || confirming.current) return;
        confirming.current = true;
        try {
            const message = onConfirm(draft);
            if (message) { confirming.current = false; setError(message); }
            else close();
        } catch (cause) {
            confirming.current = false;
            setError(cause instanceof Error ? cause.message : 'No se pudo agregar el tema.');
        }
    }

    return <Dialog open={open} onClose={close} fullWidth className="practice-dialog" sx={{ '& .MuiDialog-paper': { maxHeight: 'calc(100dvh - 20px)' } }}>
        <DialogTitle className="desk-row">Importar MusicXML<Button onClick={close}>Cerrar</Button></DialogTitle>
        <DialogContent sx={{ minHeight: 0, overflowY: 'auto', overscrollBehaviorY: 'contain' }}>
            <Stack spacing={1.5} sx={{ py: 1 }}>
                <p>Archivo MusicXML local sin comprimir, hasta {SIZE_LIMIT}. El borrador se puede editar antes de agregarlo.</p>
                <Button component="label" variant="outlined" sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
                    Elegir archivo MusicXML
                    <input ref={input} hidden data-testid="musicxml-file-input" type="file" accept=".musicxml,.xml,application/vnd.recordare.musicxml+xml,application/xml,text/xml" onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void readFile(file);
                    }}/>
                </Button>
                {score && <PartPicker score={score} selectedPart={selectedPart} onChoose={choosePart}/>}
                <ReadStatus fileName={fileName} busy={busy} error={error}/>
                <DraftPreview draft={draft} onChange={updateDraft}/>
            </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={close}>Cancelar</Button>
            <Button variant="contained" disabled={!draft || busy || !draft.chart.trim()} onClick={confirm}>Confirmar y agregar</Button>
        </DialogActions>
    </Dialog>;
}
