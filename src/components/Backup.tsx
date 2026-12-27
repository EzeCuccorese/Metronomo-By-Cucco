import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import { mergeArchive, parseArchive, type Archive } from '../state/backup';
import type { DeskProps } from './PracticeDesk';
import type { Setlist } from '../hooks/useSetlist';

function download(data: Archive) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Cucco-' + new Date().toISOString().slice(0,10) + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

interface Props extends DeskProps { list: Setlist; playing: boolean }

export function Backup({ library, routine, list, playing }: Props) {
    const [open, show] = useState(false);
    const [incoming, preview] = useState<Archive>();
    const [message, notify] = useState('');
    const busy = playing || routine.engaged || library.clock.isActive;
    const current: Archive = { version: 1, exercises: library.items, songs: list.songs,
        history: routine.history, routines: routine.plans, cursor: routine.cursor };
    const merged = open && incoming && mergeArchive(current, incoming);

    async function read(file: File) {
        preview(undefined);
        notify('');
        try {
            if (file.size > 5_000_000) throw Error();
            preview(parseArchive(await file.text()));
        } catch { notify('Archivo inválido o mayor a 5 MB. Tus datos siguen intactos.'); }
    }

    function apply(data: Archive) {
        library.setItems(data.exercises);
        list.setSongs(data.songs);
        routine.setPlans(data.routines);
        routine.setHistory(data.history);
        routine.checkpoint(data.cursor);
        preview(undefined);
        notify('Bibliotecas combinadas. Exportá la copia actualizada para llevarla al otro dispositivo.');
    }

    return <>
        <Button onClick={() => show(true)}>Respaldo</Button>
        <Dialog open={open} onClose={() => show(false)} className="practice-dialog" fullWidth>
            <DialogTitle className="desk-row">Respaldo<Button onClick={() => show(false)}>Cerrar</Button></DialogTitle>
            <DialogContent><Stack spacing={2}>
                <p>Sincronización manual, sin cuenta. Llevá el archivo al otro dispositivo y combiná las bibliotecas. Se guardan ejercicios, rutinas, historial, repertorio y el bloque en pausa.</p>
                <Button variant="outlined" onClick={() => download(current)}>Exportar copia</Button>
                {busy ? <p>Pausá la rutina, el reloj y la reproducción antes de importar.</p> :
                    <label>Importar copia<input style={{ display: 'block', width: '100%', paddingBlock: 12 }} type="file" accept=".json,application/json"
                        onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ''; }}/></label>}
                {!busy && merged && <article>
                    <p>Ejercicios · {merged.archive.exercises.length}　Rutinas · {merged.archive.routines.length}　Temas · {merged.archive.songs.length}</p>
                    <p>{merged.conflicts} diferencias. Conservamos ambas versiones. Podés comparar y eliminar copias después.</p>
                    <Button variant="contained" onClick={() => apply(merged.archive)}>Combinar y mantener mi posición</Button>
                    {merged.resume && current.cursor && <Button onClick={() => apply({ ...merged.archive, cursor: merged.resume })}>Combinar y usar la posición del archivo</Button>}
                </article>}
                <div role="status">{message}</div>
            </Stack></DialogContent>
        </Dialog>
    </>;
}
