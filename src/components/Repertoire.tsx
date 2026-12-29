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
    const editorContext = JSON.stringify([
        list.active?.id,
        list.active?.chart,
        list.loop,
        list.range?.start,
        list.range?.end,
    ]);
    return <StandControlsContent key={editorContext} list={list} />;
}

function StandControlsContent({ list }: { list: Setlist }) {
    const { active, songs, loop, range } = list;
    const [rangeOpen, setRangeOpen] = useState(false);
    const [rangeStart, setRangeStart] = useState('1');
    const [rangeEnd, setRangeEnd] = useState('1');
    const [rangeError, setRangeError] = useState('');
    const resetRangeEditor = () => {
        setRangeOpen(false);
        setRangeStart('1');
        setRangeEnd('1');
        setRangeError('');
    };
    if (!active) return null;
    const totalBars = arrange(active.chart).sequence.length;
    const syncRangeFields = () => {
        setRangeStart(String(range?.start ?? 1));
        setRangeEnd(String(range?.end ?? totalBars));
        setRangeError('');
    };
    const applyRange = () => {
        const start = Number(rangeStart);
        const end = Number(rangeEnd);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > totalBars) {
            setRangeError(`Ingresá compases entre 1 y ${totalBars}, con A menor o igual que B.`);
            return;
        }
        setRangeError('');
        list.load(active, -1, { start, end });
        resetRangeEditor();
    };
    const clearRange = () => {
        resetRangeEditor();
        list.load(active, -1, undefined);
    };
    const next = (offset: number) => {
        resetRangeEditor();
        list.load(songs[(songs.indexOf(active) + offset + songs.length) % songs.length]);
    };
    const shift = (delta: number) => list.save({ ...active, shift: (active.shift + delta) % 12 }, range ? -1 : loop, range);
    const repeatValue = range ? 'range' : String(loop);
    const selectRepeat = (value: string) => {
        if (value === 'range') return;
        resetRangeEditor();
        list.load(active, Number(value));
    };
    return <div className="stand-controls">
        <Button aria-label="Tema anterior" onClick={() => next(-1)}>‹</Button>
        <b>{active.title}</b>
        <Button aria-label="Tema siguiente" onClick={() => next(1)}>›</Button>
        <select aria-label="Repetir sección" value={repeatValue} onChange={e => selectRepeat(e.target.value)}>
            <option value={-1}>Todo</option>
            {range && <option value="range">Rango {range.start}–{range.end}</option>}
            {arrange(active.chart).parts.map((part, i) => <option key={i} value={i}>↻ {part.name}</option>)}
        </select>
        <Button aria-expanded={rangeOpen} aria-controls="stand-bar-range" onClick={() => { if (rangeOpen) resetRangeEditor(); else { syncRangeFields(); setRangeOpen(true); } }}>
            Rango{range ? ` ${range.start}–${range.end}` : ''}
        </Button>
        {rangeOpen && <div id="stand-bar-range" className="stand-range">
            <label htmlFor="stand-range-start">A</label>
            <input id="stand-range-start" type="number" min={1} max={totalBars} value={rangeStart} onChange={e => setRangeStart(e.target.value)} aria-describedby={rangeError ? 'stand-range-error' : undefined} />
            <label htmlFor="stand-range-end">B</label>
            <input id="stand-range-end" type="number" min={1} max={totalBars} value={rangeEnd} onChange={e => setRangeEnd(e.target.value)} aria-describedby={rangeError ? 'stand-range-error' : undefined} />
            <span>de {totalBars}</span>
            <Button onClick={applyRange}>Aplicar rango</Button>
            {range && <Button onClick={clearRange}>Quitar rango</Button>}
            {rangeError && <span id="stand-range-error" role="alert">{rangeError}</span>}
        </div>}
        <Button aria-label="Bajar semitono" onClick={() => shift(-1)}>−</Button>{active.shift}
        <Button aria-label="Subir semitono" onClick={() => shift(1)}>+</Button>
    </div>;
}
