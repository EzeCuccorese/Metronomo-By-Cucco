import { useState } from 'react';
import { Button, Dialog, DialogTitle, DialogContent, Stack, TextField } from '@mui/material';
import { arrange, type Song } from '../theory/setlist';
import type { Setlist } from '../hooks/useSetlist';

const empty: Song = { id: '', title: '', rhythm: 'zamba', bpm: 90, chart: '', shift: 0 };

export function Repertoire({ list }: { list: Setlist }) {
    const [open, show] = useState(false);
    const [song, edit] = useState(empty);
    const [error, warn] = useState('');
    function save() {
        try {
            arrange(song.chart, song.shift);
            list.save({ ...song, id: song.id || crypto.randomUUID(), title: song.title.trim() });
            edit(empty);
            warn('');
            show(false);
        } catch (e) { warn(String(e)); }
    }
    return <>
        <Button onClick={() => show(true)}>Repertorio</Button>
        <Dialog open={open} onClose={() => show(false)} className="practice-dialog" fullWidth>
            <DialogTitle className="desk-row">Repertorio<Button onClick={() => show(false)}>Cerrar</Button></DialogTitle>
            <DialogContent><Stack spacing={2}>
                {list.songs.map(item => <article key={item.id} className="desk-row">
                    <Button onClick={() => { list.load(item); show(false); }}>{item.title} · {item.bpm}</Button>
                    <Button onClick={() => edit(item)}>Editar</Button>
                    <Button onClick={() => list.setSongs(all => all.filter(s => s.id !== item.id))}>Quitar</Button>
                </article>)}
                <TextField label="Nombre del tema" value={song.title} onChange={e => edit({ ...song, title: e.target.value })}/>
                <div className="desk-actions">
                    <select aria-label="Arreglo" value={song.rhythm} onChange={e => edit({ ...song, rhythm: e.target.value as Song['rhythm'] })}>
                        <option value="zamba">Zamba</option><option value="bossa_nova">Bossa nova</option>
                    </select>
                    <TextField label="Tempo" type="number" value={song.bpm} onChange={e => edit({ ...song, bpm: Number(e.target.value) })}/>
                </div>
                <TextField label="Cifrado" multiline minRows={3} value={song.chart} placeholder={'A | Am Dm E7 Am | 2\nB | C F G7 C | 1'}
                    helperText={error || 'Una línea por sección. Nombre | un acorde por compás | vueltas (1–8)'} error={!!error}
                    onChange={e => { edit({ ...song, chart: e.target.value }); warn(''); }}/>
                <Button variant="contained" disabled={!song.title.trim() || !Number.isInteger(song.bpm) || song.bpm < 30 || song.bpm > 300} onClick={save}>Guardar y cargar</Button>
                {song.id && <Button onClick={() => edit(empty)}>Nuevo tema</Button>}
            </Stack></DialogContent>
        </Dialog>
    </>;
}

export function StandControls({ list }: { list: Setlist }) {
    const { active, songs, loop } = list;
    if (!active) return null;
    const next = (offset: number) => list.load(songs[(songs.indexOf(active) + offset + songs.length) % songs.length]);
    const shift = (delta: number) => list.save({ ...active, shift: (active.shift + delta) % 12 }, loop);
    return <div className="stand-controls">
        <Button aria-label="Tema anterior" onClick={() => next(-1)}>‹</Button>
        <b>{active.title}</b>
        <Button aria-label="Tema siguiente" onClick={() => next(1)}>›</Button>
        <select aria-label="Repetir sección" value={loop} onChange={e => list.load(active, Number(e.target.value))}>
            <option value={-1}>Todo</option>
            {arrange(active.chart).parts.map((part, i) => <option key={i} value={i}>↻ {part.name}</option>)}
        </select>
        <Button aria-label="Bajar semitono" onClick={() => shift(-1)}>−</Button>{active.shift}
        <Button aria-label="Subir semitono" onClick={() => shift(1)}>+</Button>
    </div>;
}
