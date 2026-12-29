import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogTitle, DialogContent, Menu, MenuItem, Stack, TextField } from '@mui/material';
import { arrange, isSong, isTempoRamp, type Song } from '../theory/setlist';
import { getSongNavigation } from '../theory/setlistNavigation';
import type { Setlist } from '../hooks/useSetlist';
import { TempoRampFields } from './TempoRampFields';
import { SongFormFields } from './SongFormFields';
import { MidiImportDialog } from './MidiImportDialog';
import { MusicXmlImportDialog } from './MusicXmlImportDialog';
import type { MidiImportDraft } from '../theory/midiImport';
import { SongPdfAccess } from './SongPdfAccess';

const empty: Song = { id: '', title: '', rhythm: 'zamba', bpm: 90, chart: '', shift: 0 };

function validateMidiDraftBasics(draft: MidiImportDraft) {
    if (!draft.title.trim()) return 'Ingresá un título para el tema.';
    if (!Number.isInteger(draft.bpm) || draft.bpm < 30 || draft.bpm > 300) return 'El BPM debe ser un número entero entre 30 y 300.';
    return undefined;
}

function createMidiSong(draft: MidiImportDraft, songs: Song[]): Song | string {
    const basicsError = validateMidiDraftBasics(draft);
    if (basicsError) return basicsError;
    try {
        const arrangement = arrange(draft.chart, draft.shift);
        if (!arrangement.sequence.length || arrangement.sequence.length > 512) return 'El cifrado debe producir entre 1 y 512 compases.';
        const imported: Song = { id: crypto.randomUUID(), title: draft.title.trim(), rhythm: draft.rhythm, bpm: draft.bpm, chart: draft.chart, shift: draft.shift };
        if (songs.some(existing => existing.id === imported.id)) return 'No se pudo crear un ID nuevo. Intentá confirmar otra vez.';
        return isSong(imported) ? imported : 'El tema importado no pasó la validación.';
    } catch (cause) {
        return cause instanceof Error ? `Revisá el cifrado: ${cause.message}` : 'No se pudo validar el cifrado.';
    }
}

export function Repertoire({ list }: { list: Setlist }) {
    const [open, show] = useState(false);
    const [song, edit] = useState(empty);
    const [error, warn] = useState('');
    const [midiOpen, setMidiOpen] = useState(false);
    const [musicXmlOpen, setMusicXmlOpen] = useState(false);
    const [importMenuAnchor, setImportMenuAnchor] = useState<HTMLElement | null>(null);
    const [pendingRemoval, setPendingRemoval] = useState<Song | undefined>();
    const [removeError, setRemoveError] = useState('');
    const [removing, setRemoving] = useState(false);
    function addMidiDraft(draft: MidiImportDraft): string | undefined {
        const imported = createMidiSong(draft, list.songs);
        if (typeof imported === 'string') return imported;
        try {
            list.save(imported);
            return undefined;
        } catch (cause) {
            return cause instanceof Error ? `No se pudo guardar el tema: ${cause.message}` : 'No se pudo guardar el tema.';
        }
    }
    function save() {
        try {
            arrange(song.chart, song.shift);
            if (song.tempoRamp && !isTempoRamp(song.tempoRamp)) {
                warn('Revisá los valores de la rampa: destino 30–300 BPM, cada 1–64 compases e incremento 1–50 BPM.');
                return;
            }
            if (song.tempoRamp?.mode === 'resistance_loop' && song.tempoRamp.targetBpm <= song.bpm) {
                warn('En modo Resistencia, el destino debe ser mayor que el BPM inicial.');
                return;
            }
            list.save({ ...song, id: song.id || crypto.randomUUID(), title: song.title.trim() });
            edit(empty);
            warn('');
            show(false);
        } catch (e) { warn(String(e)); }
    }
    return <>
        <Button onClick={() => show(true)}>Repertorio</Button>
        <Dialog open={open} onClose={() => show(false)} className="practice-dialog" fullWidth sx={{ '& .MuiDialog-paper': { maxHeight: 'calc(100dvh - 20px)' } }}>
            <DialogTitle className="desk-row">Repertorio<Button onClick={() => show(false)}>Cerrar</Button></DialogTitle>
            <DialogContent data-testid="repertoire-content" sx={{ minHeight: 0, overflowY: 'auto', overscrollBehaviorY: 'contain' }}><Stack spacing={2}>
                {list.songs.map((item, index) => {
                    const uniqueId = list.songs.filter(song => song.id === item.id).length === 1;
                    return <article key={item.id} className="desk-row">
                        <div className="desk-row" style={{ flex: '1 1 100%' }}>
                            <Button onClick={() => { list.load(item); show(false); }}>{item.title} · {item.bpm}</Button>
                            <Button size="small" sx={{ minWidth: 40, minHeight: 40, px: 1 }} aria-label={`Subir ${item.title}`}
                                disabled={!uniqueId || index === 0} onClick={() => list.moveSong(item.id, -1)}>↑</Button>
                            <Button size="small" sx={{ minWidth: 40, minHeight: 40, px: 1 }} aria-label={`Bajar ${item.title}`}
                                disabled={!uniqueId || index === list.songs.length - 1} onClick={() => list.moveSong(item.id, 1)}>↓</Button>
                            <Button onClick={() => edit(item)}>Editar</Button>
                            <Button disabled={!uniqueId || removing} onClick={() => { setPendingRemoval(item); setRemoveError(''); }}>Quitar</Button>
                        </div>
                        <SongPdfAccess songId={item.id} songTitle={item.title} />
                </article>;
                })}
                <Button variant="outlined" aria-haspopup="menu" aria-expanded={Boolean(importMenuAnchor)} onClick={event => setImportMenuAnchor(event.currentTarget)} sx={{ minHeight: 44, alignSelf: 'flex-start' }}>Importar…</Button>
                <Menu anchorEl={importMenuAnchor} open={Boolean(importMenuAnchor)} onClose={() => setImportMenuAnchor(null)}>
                    <MenuItem onClick={() => { setImportMenuAnchor(null); setMidiOpen(true); }}>MIDI</MenuItem>
                    <MenuItem onClick={() => { setImportMenuAnchor(null); setMusicXmlOpen(true); }}>MusicXML</MenuItem>
                </Menu>
                <TextField label="Nombre del tema" value={song.title} onChange={e => edit({ ...song, title: e.target.value })}/>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ minWidth: 0 }}>
                    <select aria-label="Arreglo" value={song.rhythm} style={{ width: '100%', minWidth: 0, flex: '1 1 0' }} onChange={e => edit({ ...song, rhythm: e.target.value as Song['rhythm'] })}>
                        <option value="zamba">Zamba</option><option value="bossa_nova">Bossa nova</option>
                    </select>
                    <TextField sx={{ flex: '1 1 0', minWidth: 0, width: '100%' }} label="Tempo" type="number" value={song.bpm} onChange={e => { edit({ ...song, bpm: Number(e.target.value) }); warn(''); }}/>
                </Stack>
                <TempoRampFields
                    startBpm={song.bpm}
                    value={song.tempoRamp}
                    error={error && song.tempoRamp ? error : undefined}
                    onChange={tempoRamp => { edit({ ...song, tempoRamp }); warn(''); }}
                />
                <TextField label="Cifrado" multiline minRows={3} value={song.chart} placeholder={'A | Am Dm E7 Am | 2\nB | C F G7 C | 1'}
                    helperText={error || 'Una línea por sección. Nombre | un acorde por compás | vueltas (1–8)'} error={!!error}
                    onChange={e => { edit({ ...song, chart: e.target.value }); warn(''); }}/>
                <SongFormFields chart={song.chart} shift={song.shift} onChange={chart => { edit({ ...song, chart }); warn(''); }}/>
                <Button variant="contained" disabled={!song.title.trim() || !Number.isInteger(song.bpm) || song.bpm < 30 || song.bpm > 300} onClick={save}>Guardar y cargar</Button>
                {song.id && <Button onClick={() => edit(empty)}>Nuevo tema</Button>}
            </Stack></DialogContent>
        </Dialog>
        <MidiImportDialog open={midiOpen} onClose={() => setMidiOpen(false)} onConfirm={addMidiDraft}/>
        <MusicXmlImportDialog open={musicXmlOpen} onClose={() => setMusicXmlOpen(false)} onConfirm={addMidiDraft}/>
        <Dialog open={Boolean(pendingRemoval)} onClose={() => { if (!removing) setPendingRemoval(undefined); }}>
            <DialogTitle>Quitar tema</DialogTitle>
            <DialogContent>
                {pendingRemoval && <>Se quitará “{pendingRemoval.title}” y también su PDF local, si tiene uno.</>}
                {removeError && <Alert severity="error" role="alert" sx={{ mt: 1 }}>{removeError}</Alert>}
            </DialogContent>
            <DialogActions>
                <Button disabled={removing} onClick={() => setPendingRemoval(undefined)}>Cancelar</Button>
                <Button color="error" disabled={removing} onClick={() => {
                    if (!pendingRemoval) return;
                    setRemoving(true);
                    void list.removeSong(pendingRemoval.id).then(() => setPendingRemoval(undefined))
                        .catch(cause => setRemoveError(cause instanceof Error ? cause.message : 'No se pudo quitar el tema.'))
                        .finally(() => setRemoving(false));
                }}>Quitar tema</Button>
            </DialogActions>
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
    const navigation = getSongNavigation(songs, active.id);
    const navigate = (song?: Song) => {
        if (!song) return;
        resetRangeEditor();
        list.load(song);
    };
    const shift = (delta: number) => list.save({ ...active, shift: (active.shift + delta) % 12 }, range ? -1 : loop, range);
    const repeatValue = range ? 'range' : String(loop);
    const selectRepeat = (value: string) => {
        if (value === 'range') return;
        resetRangeEditor();
        list.load(active, Number(value));
    };
    return <div className="stand-controls">
        <Button aria-label="Tema anterior" disabled={!navigation} onClick={() => navigate(navigation?.previous)}>‹</Button>
        <b>{active.title}</b>
        <Button aria-label="Tema siguiente" disabled={!navigation} onClick={() => navigate(navigation?.next)}>›</Button>
        <SongPdfAccess key={active.id} songId={active.id} songTitle={active.title} />
        <select aria-label="Repetir sección" value={repeatValue} onChange={e => selectRepeat(e.target.value)}>
            <option value={-1}>Todo</option>
            {range && <option value="range">A–B</option>}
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
