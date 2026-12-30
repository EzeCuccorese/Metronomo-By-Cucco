import { useRef, useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, Stack, TextField } from '@mui/material';
import { circle, type Block, type Routine, type SessionSnapshot } from '../state/routine';
import type { ExerciseLibrary } from '../hooks/useExercises';
import type { RoutineControls } from '../hooks/useRoutines';
import { formatTime } from '../hooks/usePomodoro';
import { transpose } from '../theory/transpose';
import { StudyProgress } from './StudyProgress';
import { StudyReview } from './StudyReview';
import './practice.css';

export interface DeskProps {
    library: ExerciseLibrary;
    routine: RoutineControls;
}

const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function formatDuration(milliseconds: number) {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor(totalSeconds % 3600 / 60);
    const seconds = totalSeconds % 60;
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
        : `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function SessionMeasures({ session }: { session: SessionSnapshot }) {
    return <div aria-label="Medidas de sesión">
        <div>Foco activo: {formatDuration(session.focusMs)}</div>
        <div>Reproducción de la app: {formatDuration(session.playingMs)}</div>
        <div>Tiempo total observado: {formatDuration(session.elapsedMs)}</div>
        <small>El total cuenta el solapamiento una sola vez.</small>
    </div>;
}

function describe(block: Block, library: ExerciseLibrary) {
    if (!block.exercise) return 'Descanso';
    const saved = library.items.find(item => item.id === block.exercise);
    if (!saved) return 'Ejercicio no disponible';
    return saved.title + ' · ' + transpose(saved.harmony, block.shift).rootKey;
}

function PlanBuilder({ library, save }: { library: ExerciseLibrary; save: (plan: Routine) => void }) {
    const [title, name] = useState('Mi rutina');
    const [selected, schedule] = useState<number[]>(() => [new Date().getDay()]);
    const [blocks, change] = useState<Block[]>([]);
    const [id, pick] = useState(library.items[0]?.id ?? '');
    const [time, duration] = useState(String(library.items[0]?.minutes ?? 5));
    const minutes = Number(time);
    const valid = Number.isInteger(minutes) && minutes > 0 && minutes <= 120;
    return <Stack spacing={2}>
        <TextField label="Nombre de la rutina" value={title} onChange={e => name(e.target.value)} />
        <div className="desk-actions">{[1,2,3,4,5,6,0].map(i =>
            <Button key={i} aria-pressed={selected.includes(i)} onClick={() =>
                schedule(selected.includes(i) ? selected.filter(d => d !== i) : [...selected, i])}>{days[i]}</Button>)}</div>
        <div className="desk-actions">
            <select aria-label="Bloque" value={id} onChange={e => {
                pick(e.target.value);
                duration(String(library.items.find(item => item.id === e.target.value)?.minutes ?? 5));
            }}>
                <option value="">Descanso</option>
                {library.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            <TextField label="Minutos" type="number" sx={{ width: 110 }} value={time} onChange={e => duration(e.target.value)} />
        </div>
        <div className="desk-actions">
            <Button disabled={!valid} onClick={() => change([...blocks, { exercise: id || null, minutes, shift: 0 }])}>Agregar bloque</Button>
            <Button disabled={!id || !valid} onClick={() => change([...blocks, ...circle(id, minutes)])}>12 tonos por cuartas</Button>
        </div>
        {blocks.map((block, i) => <div key={i} className="desk-row">
            <span>{i + 1}. {describe(block, library)} · {block.minutes} min</span>
            <Button aria-label={`Quitar bloque ${i+1}`} onClick={() => change(blocks.filter((_, j) => i !== j))}>Quitar</Button>
        </div>)}
        <Button variant="contained" disabled={!title.trim() || !blocks.length} onClick={() =>
            save({ title: title.trim(), days: selected, blocks, id: crypto.randomUUID() })}>Guardar rutina</Button>
    </Stack>;
}

function Logbook({ library, routine }: DeskProps) {
    const [notes, write] = useState('');
    const [result, rate] = useState('En proceso');
    const [filter, choose] = useState('');
    const [pendingRecord, openRecord] = useState<{ id: string; request: number } | null>(null);
    const nextRecordRequest = useRef(0);
    const scrolledRequest = useRef(0);
    const lastSubmission = useRef<{ exercise: string; result: string; notes: string; at: number } | null>(null);
    return <Stack spacing={1.5}>
        <StudyReview history={routine.history} exercises={library.items} routineActive={!!routine.current}
            onLoadExercise={id => {
                const exercise = library.items.find(item => item.id === id);
                if (exercise && !routine.current) library.load(exercise);
            }} onOpenRecord={id => {
                nextRecordRequest.current += 1;
                openRecord({ id, request: nextRecordRequest.current });
                choose('');
            }} />
        <StudyProgress history={routine.history} onOpenRecord={id => {
            nextRecordRequest.current += 1;
            openRecord({ id, request: nextRecordRequest.current });
            choose('');
        }} />
        {library.active && <>
            <b>{library.active.title} · {library.bpm} BPM</b>
            <TextField label="Notas personales" multiline value={notes} onChange={e => write(e.target.value)} />
            <div className="desk-actions">
                <label>Autoevaluación personal
                    <select aria-label="Autoevaluación personal" value={result} onChange={e => rate(e.target.value)}>
                    {['Difícil','En proceso','Dominado'].map(label => <option key={label}>{label}</option>)}
                    </select>
                </label>
                <Button disabled={routine.historyBlocked} onClick={() => {
                    if (routine.historyBlocked) return;
                    if (!library.active) return;
                    const now = Date.now();
                    const previous = lastSubmission.current;
                    if (previous && previous.exercise === library.active.id && now - previous.at < 1000 &&
                        previous.result === result && (previous.notes === notes || notes === '')) return;
                    lastSubmission.current = { exercise: library.active.id, result, notes, at: now };
                    routine.log(library.active.id, result, notes);
                    write('');
                }}>Registrar avance</Button>
            </div>
            {routine.historyBlocked && <p role="alert">No se pudo respaldar el historial dañado. Registrar avance está deshabilitado para proteger los datos.</p>}
            {library.session && <SessionMeasures session={library.session} />}
        </>}
        {!library.active && routine.historyBlocked && <p role="alert">No se pudo respaldar el historial dañado. El historial se puede leer, pero registrar avances está deshabilitado.</p>}
        <select aria-label="Filtrar historial" value={filter} onChange={e => choose(e.target.value)}>
            <option value="">Todos los ejercicios</option>
            {library.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        {!routine.history.length && <p>Cargá un ejercicio y registrá cómo te salió al terminar.</p>}
        {routine.history.filter(entry => !filter || filter === entry.exercise).map(entry => <article key={entry.id} id={`study-log-${encodeURIComponent(entry.id)}`} tabIndex={-1}
            ref={element => {
                if (!element || pendingRecord?.id !== entry.id || scrolledRequest.current === pendingRecord.request) return;
                element.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                element.focus({ preventScroll: true });
                scrolledRequest.current = pendingRecord.request;
            }}>
            <b>{entry.session?.title ?? library.items.find(item => item.id === entry.exercise)?.title ?? 'Ejercicio archivado'} · {entry.bpm} BPM</b>
            <div>{new Date(entry.date).toLocaleDateString('es-AR')} · {entry.result || 'Sin autoevaluación'}</div>
            {entry.session && <SessionMeasures session={entry.session} />}
            <div>{entry.notes}</div>
        </article>)}
    </Stack>;
}

function Controls({ library, routine: r }: DeskProps) {
    const { current, block, cursor } = r;
    if (!current || !block || !cursor) return null;
    return <article>
        <b>{current.title} · {r.index+1}/{current.blocks.length}</b>
        <p>{describe(block, library)} · {formatTime(r.engaged ? library.clock.timeLeft : cursor.remaining)}</p>
        <div className="desk-actions">
            {r.engaged ? <>
                <Button onClick={r.pause}>Pausar rutina</Button>
                <Button onClick={() => r.enter(current, r.index)}>Repetir</Button>
                <Button onClick={r.extend}>+5 min</Button>
                <Button onClick={() => r.enter(current, r.index + 1)}>Saltar</Button>
            </> : <Button onClick={() => r.enter(current, r.index, cursor.remaining)}>Reanudar</Button>}
            <Button onClick={r.stop}>Finalizar rutina</Button>
        </div>
    </article>;
}

export function PracticeDesk(props: DeskProps) {
    const { routine: r, library } = props;
    const [screen, show] = useState('');
    const [today] = useState(() => new Date().getDay());
    return <>
        <Button onClick={() => show('Rutinas')}>Rutinas{r.current && ' · ' + formatTime(r.engaged ? library.clock.timeLeft : r.cursor?.remaining ?? 0)}</Button>
        <Button onClick={() => show('Historial')}>Historial</Button>
        <Dialog open={!!screen} onClose={() => show('')} fullWidth maxWidth="sm" className="practice-dialog">
            <DialogTitle className="desk-row">{screen}<Button onClick={() => show('')}>Cerrar</Button></DialogTitle>
            <DialogContent>
                {screen === 'Historial' && <Logbook {...props} />}
                {screen === 'Nueva rutina' && <PlanBuilder library={library} save={plan => { r.setPlans(prev => [...prev, plan]); show('Rutinas'); }} />}
                {screen === 'Rutinas' && <Stack spacing={2}>
                    <Controls {...props} />
                    {r.message && <div role="status">{r.message}</div>}
                    {!library.items.length && <p>Primero abrí el reloj de estudio y guardá un ejercicio con tu configuración actual.</p>}
                    {r.plans.map(plan => <article key={plan.id}>
                        <b>{plan.title} {plan.days.includes(today) && '· Hoy'}</b>
                        <p>{plan.days.map(day => days[day]).join(' · ')} · {plan.blocks.reduce((sum, block) => sum + block.minutes, 0)} min</p>
                        <details><summary>{plan.blocks.length} bloques · Ver secuencia</summary>
                            <ol>{plan.blocks.map((block, i) => <li key={i}>{describe(block, library)} · {block.minutes} min</li>)}</ol>
                        </details>
                        <Button disabled={!!r.current} onClick={() => r.enter(plan, 0)}>Comenzar</Button>
                        <Button disabled={r.current?.id === plan.id} onClick={() => r.setPlans(prev => prev.filter(item => item.id !== plan.id))}>Eliminar</Button>
                    </article>)}
                    <Button variant="contained" onClick={() => show('Nueva rutina')}>Nueva rutina</Button>
                </Stack>}
            </DialogContent>
        </Dialog>
    </>;
}
