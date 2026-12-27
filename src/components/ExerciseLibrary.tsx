import { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import type { ExerciseLibrary as Library } from '../hooks/useExercises';
import { isBpm, type Exercise } from '../state/exercise';
import { formatTime } from '../hooks/usePomodoro';

function validMinutes(minutes: number) {
    return Number.isInteger(minutes) && minutes >= 1 && minutes <= 120;
}

function ExerciseForm({ library, existing, close }: { library: Library; existing?: Exercise; close: () => void }) {
    const [title, setTitle] = useState(existing?.title ?? library.rhythm);
    const [notes, setNotes] = useState(existing?.notes ?? '');
    const [tempo, setTempo] = useState(String(existing?.comfortable ?? library.bpm));
    const [minutes, setMinutes] = useState(String(library.clock.focusMinutes));
    const valid = title.trim() && isBpm(Number(tempo)) && validMinutes(Number(minutes));
    return <>
        <DialogTitle>{existing ? 'Actualizar ejercicio' : 'Guardar ejercicio'}</DialogTitle>
        <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
                <Typography>{library.rhythm} · {library.bpm} BPM · Configuración actual</Typography>
                <TextField label="Nombre del ejercicio" value={title} onChange={e => setTitle(e.target.value)} />
                <TextField label="Notas de estudio" value={notes} multiline minRows={2} onChange={e => setNotes(e.target.value)} />
                <Stack direction="row" spacing={1}>
                    <TextField label="BPM cómodo" type="number" value={tempo} onChange={e => setTempo(e.target.value)}
                        slotProps={{ htmlInput: { min: 30, max: 300 } }} />
                    <TextField label="Foco (min)" type="number" value={minutes} onChange={e => setMinutes(e.target.value)}
                        slotProps={{ htmlInput: { min: 1, max: 120 } }} />
                </Stack>
                {library.clock.isActive && Number(minutes) !== library.clock.focusMinutes &&
                    <Typography variant="body2">Cambiar la duración reinicia el temporizador.</Typography>}
            </Stack>
        </DialogContent>
        <DialogActions>
            <Button onClick={close}>Cancelar</Button>
            <Button variant="contained" disabled={!valid} onClick={() => {
                library.save({ title: title.trim(), notes, comfortable: Number(tempo), minutes: Number(minutes) }, existing);
                close();
            }}>Guardar</Button>
        </DialogActions>
    </>;
}

function Summary({ item }: { item: Exercise }) {
    return <Box sx={{ overflowWrap: 'anywhere' }}>
        <Typography sx={{ fontWeight: 700 }}>{item.title}</Typography>
        <Typography variant="body2">{item.pattern.name} · {item.pattern.timeSignature.join('/')} · {item.bpm} BPM · {item.minutes} min</Typography>
        <Typography variant="body2">Cómodo {item.comfortable} BPM · Tiempo {formatTime(item.elapsedMs / 1000)} · Tocando {formatTime(item.playingMs / 1000)}</Typography>
        {item.notes && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{item.notes}</Typography>}
    </Box>;
}

export function ExerciseLibrary({ library }: { library: Library }) {
    const [open, setOpen] = useState(false);
    const [edit, setEdit] = useState<Exercise | 'new'>();
    const [deleting, setDeleting] = useState<string>();
    const close = () => { setOpen(false); setEdit(undefined); setDeleting(undefined); };
    return <Box sx={{ p: 1, mb: 1, borderBottom: '1px solid var(--skin-border-strong)' }}>
        <Button onClick={() => setOpen(true)} sx={{ minHeight: 44, textTransform: 'none' }}>Mis ejercicios ({library.items.length})</Button>
        <Button onClick={() => { setEdit('new'); setOpen(true); }} sx={{ minHeight: 44, textTransform: 'none' }}>Guardar ejercicio</Button>
        {library.active && <Summary item={library.active} />}
        <Dialog className="practice-dialog" open={open} onClose={close} fullWidth maxWidth="sm">
            {open && (edit ? <ExerciseForm library={library} existing={edit === 'new' ? undefined : edit} close={close} /> : <>
                <DialogTitle>Mis ejercicios</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" color="text.secondary">Cargar detiene la música, recupera los ajustes guardados y deja el foco en pausa.</Typography>
                    {library.items.map(item => <Box key={item.id} sx={{ py: 2, borderBottom: '1px solid var(--skin-border-strong)' }}>
                        <Summary item={item} />
                        <Button onClick={() => { library.load(item); close(); }}>Cargar</Button>
                        {library.active?.id === item.id && <>
                            <Button onClick={() => setEdit(item)}>Actualizar</Button>
                            <Button onClick={library.finish}>Finalizar</Button>
                        </>}
                        {deleting === item.id ? <>
                            <Button color="error" onClick={() => { library.remove(item.id); setDeleting(undefined); }}>Confirmar borrado</Button>
                            <Button onClick={() => setDeleting(undefined)}>Cancelar</Button>
                        </> : <Button onClick={() => setDeleting(item.id)}>Eliminar</Button>}
                    </Box>)}
                </DialogContent>
                <DialogActions><Button onClick={close}>Cerrar</Button><Button onClick={() => setEdit('new')}>Guardar actual</Button></DialogActions>
            </>)}
        </Dialog>
    </Box>;
}
