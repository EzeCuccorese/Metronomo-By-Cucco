import { useRef, useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import { mergeArchive, type Archive } from '../state/backup';
import { createBackup, parseBackup, type ParsedBackup } from '../state/backupPdfs';
import { getSongPdf, restoreSongPdfs, type SongPdf } from '../state/songAttachments';
import type { DeskProps } from './PracticeDesk';
import type { Setlist } from '../hooks/useSetlist';

function download(file: Blob) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Cucco-' + new Date().toISOString().slice(0,10) + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

interface Props extends DeskProps { list: Setlist; playing: boolean }

export function Backup({ library, routine, list, playing }: Props) {
    const [open, show] = useState(false);
    const [incoming, preview] = useState<ParsedBackup>();
    const [message, notify] = useState('');
    const [includePdfs, setIncludePdfs] = useState(false);
    const [applying, setApplying] = useState(false);
    const readGeneration = useRef(0);
    const busy = playing || routine.engaged || library.clock.isActive;
    const current: Archive = { version: 1, exercises: library.items, songs: list.songs,
        history: routine.history, routines: routine.plans, cursor: routine.cursor };
    const merged = open && incoming && mergeArchive(current, incoming.archive);

    function read(file: File) {
        const generation = ++readGeneration.current;
        preview(undefined);
        notify('');
        void readBackup(file, () => generation === readGeneration.current, preview, notify);
    }

    async function exportCopy() {
        try {
            const pdfs = includePdfs ? (await Promise.all(current.songs.map(song => getSongPdf(song.id)))).filter((pdf): pdf is SongPdf => Boolean(pdf)) : [];
            download(await createBackup(current, includePdfs, pdfs));
            notify(includePdfs ? 'Copia con PDFs exportada.' : 'Copia exportada.');
        } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo exportar el respaldo.'); }
    }

    async function apply(useIncomingCursor = false) {
        if (!merged || applying || routine.historyBlocked) return;
        setApplying(true);
        try {
            const data = useIncomingCursor && merged.resume ? { ...merged.archive, cursor: merged.resume } : merged.archive;
            const pdfs = remapPdfs(incoming?.pdfs ?? [], merged.songIds);
            const restored = await restoreSongPdfs(pdfs);
            library.setItems(data.exercises);
            list.setSongs(data.songs);
            routine.setPlans(data.routines);
            routine.setHistory(data.history);
            routine.checkpoint(data.cursor);
            preview(undefined);
            notify(`Bibliotecas combinadas. Se agregaron ${restored} PDFs; los existentes se conservaron. Exportá la copia actualizada para llevarla al otro dispositivo.`);
        } catch (error) { notify(error instanceof Error ? error.message : 'No se pudo combinar el respaldo. Tus datos siguen intactos.'); }
        finally { setApplying(false); }
    }

    function cancel() {
        if (applying) return;
        readGeneration.current++;
        show(false);
        preview(undefined);
        notify('');
        setIncludePdfs(false);
    }

    return <>
        <Button onClick={() => show(true)}>Respaldo</Button>
        <Dialog open={open} onClose={cancel} className="practice-dialog" fullWidth>
            <DialogTitle className="desk-row">Respaldo<Button disabled={applying} onClick={cancel}>Cerrar</Button></DialogTitle>
            <DialogContent><Stack spacing={2}>
                <p>Sincronización manual, sin cuenta. Llevá el archivo al otro dispositivo y combiná las bibliotecas. Se guardan ejercicios, rutinas, historial, repertorio y el bloque en pausa.</p>
                {routine.historyBlocked && <p role="alert">No se pudo respaldar el historial dañado. La combinación está deshabilitada para proteger los datos.</p>}
                <label><input type="checkbox" checked={includePdfs} onChange={event => setIncludePdfs(event.target.checked)} /> Incluir PDFs adjuntos (máximo total 30 MiB)</label>
                <Button variant="outlined" onClick={() => void exportCopy()}>Exportar copia</Button>
                {busy ? <p>Pausá la rutina, el reloj y la reproducción antes de importar.</p> :
                    <label>Importar copia<input disabled={applying} style={{ display: 'block', width: '100%', paddingBlock: 12 }} type="file" accept=".json,application/json"
                        onChange={e => { const file = e.target.files?.[0]; if (file) read(file); e.target.value = ''; }}/></label>}
                <BackupPreview busy={busy} historyBlocked={routine.historyBlocked} merged={merged || undefined} cursor={current.cursor} pdfCount={incoming?.pdfs.length ?? 0} applying={applying} apply={apply} />
                <div role="status">{message}</div>
            </Stack></DialogContent>
        </Dialog>
    </>;
}

type MergedBackup = ReturnType<typeof mergeArchive>;

function BackupPreview({ busy, historyBlocked, merged, cursor, pdfCount, applying, apply }: {
    busy: boolean;
    historyBlocked: boolean;
    merged?: MergedBackup;
    cursor: Archive['cursor'];
    pdfCount: number;
    applying: boolean;
    apply: (useIncomingCursor?: boolean) => Promise<void>;
}) {
    if (busy || !merged) return null;
    return <article>
        <p>Ejercicios · {merged.archive.exercises.length}　Rutinas · {merged.archive.routines.length}　Temas · {merged.archive.songs.length}</p>
        <p>PDFs para agregar · {pdfCount}. Los adjuntos que ya existen en este dispositivo se conservan.</p>
        <p>{merged.conflicts} diferencias. Conservamos ambas versiones. Podés comparar y eliminar copias después.</p>
        <Button variant="contained" disabled={applying || historyBlocked} onClick={() => void apply()}>Combinar y mantener mi posición</Button>
        {merged.resume && cursor && <Button disabled={applying || historyBlocked} onClick={() => void apply(true)}>Combinar y usar la posición del archivo</Button>}
    </article>;
}

function remapPdfs(pdfs: SongPdf[], songIds: Record<string, string>): SongPdf[] {
    const targets = new Set<string>();
    return pdfs.flatMap(pdf => {
        const songId = songIds[pdf.songId] ?? pdf.songId;
        if (targets.has(songId)) return [];
        targets.add(songId);
        return [{ ...pdf, songId }];
    });
}

async function readBackup(file: File, isCurrent: () => boolean, onPreview: (backup: ParsedBackup) => void, onError: (message: string) => void) {
    try {
        const result = await parseBackup(file);
        if (isCurrent()) onPreview(result);
    } catch (error) {
        if (isCurrent()) onError(error instanceof Error ? error.message : 'No se pudo leer el respaldo. Tus datos siguen intactos.');
    }
}
