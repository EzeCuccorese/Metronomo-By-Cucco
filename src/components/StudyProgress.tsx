import { useEffect, useState } from 'react';
import { Button, Stack, TextField } from '@mui/material';
import type { LogEntry } from '../state/routine';
import { weeklyProgress, type StudyGoal, type WeeklyProgress } from '../state/studyGoals';
import { useStudyGoals } from '../hooks/useStudyGoals';

interface StudyProgressProps {
    history: LogEntry[];
    onOpenRecord: (id: string) => void;
}

interface GoalEditorProps {
    goal: StudyGoal | null;
    onSave: (goal: StudyGoal) => void;
    onCancel: () => void;
}

interface GoalSummaryProps {
    goal: StudyGoal;
    progress: WeeklyProgress;
    history: LogEntry[];
    onEdit: () => void;
    onDelete: () => void;
    onOpenRecord: (id: string) => void;
}

const labels: Record<StudyGoal['metric'], string> = {
    focus: 'Foco',
    playing: 'Reproducción de la app',
    sessions: 'Sesiones medidas',
};

function amount(value: number, metric: StudyGoal['metric']) {
    return metric === 'sessions' ? `${value} ${value === 1 ? 'sesión' : 'sesiones'}` : `${value} min`;
}

function maxTarget(metric: StudyGoal['metric']) {
    return metric === 'sessions' ? 1000 : 10080;
}

function GoalEditor({ goal, onSave, onCancel }: GoalEditorProps) {
    const [metric, setMetric] = useState<StudyGoal['metric']>(goal?.metric ?? 'focus');
    const [target, setTarget] = useState(String(goal?.target ?? 30));
    const maximum = maxTarget(metric);
    const parsedTarget = Number(target);
    const valid = Number.isInteger(parsedTarget) && parsedTarget >= 1 && parsedTarget <= maximum;

    return <Stack spacing={1} sx={{ p: 1, border: '1px solid var(--skin-border-strong)', borderRadius: 2 }}>
        <b>{goal ? 'Editar meta semanal' : 'Nueva meta semanal'}</b>
        <div className="desk-actions">
            <label>Medida
                <select aria-label="Medida de la meta" value={metric} onChange={event => {
                    const value = event.target.value;
                    if (value === 'focus' || value === 'playing' || value === 'sessions') setMetric(value);
                }}>
                    <option value="focus">Minutos de foco</option>
                    <option value="playing">Minutos de reproducción de la app</option>
                    <option value="sessions">Sesiones medidas</option>
                </select>
            </label>
            <TextField label={metric === 'sessions' ? 'Sesiones por semana' : 'Minutos por semana'} type="number"
                value={target} onChange={event => setTarget(event.target.value)}
                slotProps={{ htmlInput: { min: 1, max: maximum, step: 1 } }} />
        </div>
        <small>Límite: 1–{maximum} {metric === 'sessions' ? 'sesiones' : 'minutos'}.</small>
        <div className="desk-actions">
            <Button variant="contained" disabled={!valid} onClick={() => {
                if (valid) onSave({ metric, target: parsedTarget });
            }}>{goal ? 'Guardar cambios' : 'Guardar meta'}</Button>
            <Button onClick={onCancel}>Cancelar</Button>
        </div>
    </Stack>;
}

function measuredIdsByExercise(history: LogEntry[], entryIds: string[]) {
    const measured = new Set(entryIds);
    const idsByExercise = new Map<string, string[]>();
    for (const entry of history) {
        if (!measured.has(entry.id)) continue;
        const ids = idsByExercise.get(entry.exercise) ?? [];
        ids.push(entry.id);
        idsByExercise.set(entry.exercise, ids);
    }
    return idsByExercise;
}

function ExerciseBreakdown({ goal, progress, history, onOpenRecord }: Pick<GoalSummaryProps,
    'goal' | 'progress' | 'history' | 'onOpenRecord'>) {
    if (!progress.byExercise.length) return <small>Aún no hay sesiones medidas esta semana.</small>;
    const idsByExercise = measuredIdsByExercise(history, progress.entryIds);

    return <>
        <b>Por ejercicio</b>
        {progress.byExercise.map(item => <div key={item.id} className="desk-row" style={{ alignItems: 'flex-start' }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{item.title}: {amount(item.value, goal.metric)}</span>
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {(idsByExercise.get(item.id) ?? []).map((id, index) => <Button key={id} size="small"
                    aria-label={`Abrir registro ${index + 1} de ${item.title}`} onClick={() => onOpenRecord(id)}>
                    Registro {index + 1}
                </Button>)}
            </span>
        </div>)}
    </>;
}

function GoalSummary({ goal, progress, history, onEdit, onDelete, onOpenRecord }: GoalSummaryProps) {
    return <details>
        <summary style={{ cursor: 'pointer' }}>
            Meta semanal: {labels[goal.metric]} · {amount(progress.current, goal.metric)} / {amount(goal.target, goal.metric)}
        </summary>
        <Stack spacing={1} sx={{ pt: 1 }}>
            <div className="desk-row"><span>Semana local (lunes a domingo)</span>
                <Button size="small" onClick={onEdit}>Editar meta</Button></div>
            <div>Esta semana: <b>{amount(progress.current, goal.metric)}</b> de {amount(goal.target, goal.metric)}</div>
            <div>Semana anterior: {amount(progress.previous, goal.metric)}</div>
            <ExerciseBreakdown goal={goal} progress={progress} history={history} onOpenRecord={onOpenRecord} />
            <Button size="small" color="error" onClick={onDelete}>Quitar meta</Button>
        </Stack>
    </details>;
}

function StudyProgressContent({ history, onOpenRecord }: StudyProgressProps) {
    const { goal, setGoal } = useStudyGoals();
    const [now, setNow] = useState(() => Date.now());
    const [editing, setEditing] = useState(false);
    const progress = goal ? weeklyProgress(history, goal, now) : null;

    useEffect(() => {
        function refreshWhenVisible() {
            if (document.visibilityState === 'visible') setNow(Date.now());
        }

        document.addEventListener('visibilitychange', refreshWhenVisible);
        return () => document.removeEventListener('visibilitychange', refreshWhenVisible);
    }, []);

    function saveGoal(nextGoal: StudyGoal) {
        setGoal(nextGoal);
        setEditing(false);
    }

    function openEditor() {
        setEditing(true);
    }

    function content() {
        if (editing) return <GoalEditor goal={goal} onSave={saveGoal} onCancel={() => setEditing(false)} />;
        if (goal && progress) return <GoalSummary goal={goal} progress={progress} history={history}
            onEdit={openEditor} onDelete={() => setGoal(null)} onOpenRecord={onOpenRecord} />;
        return <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
            <small>Meta semanal sin definir.</small>
            <Button size="small" onClick={openEditor}>Añadir meta</Button>
        </div>;
    }

    return <section aria-label="Progreso semanal" style={{ marginBlock: 4, minWidth: 0 }}>{content()}</section>;
}

export function StudyProgress(props: StudyProgressProps) {
    const historyVersion = props.history.map(entry => `${entry.id}:${entry.date}`).join('|');
    return <StudyProgressContent key={historyVersion} {...props} />;
}
