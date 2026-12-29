import { useEffect, useSyncExternalStore } from 'react';
import { Button, Stack } from '@mui/material';
import type { LogEntry } from '../state/routine';
import { studyRecommendations } from '../state/studyRecommendations';

interface StudyReviewProps {
    history: LogEntry[];
    exercises: Array<{ id: string; title: string }>;
    routineActive: boolean;
    onOpenRecord: (id: string) => void;
    onLoadExercise: (id: string) => void;
}

let currentTime = 0;
const clockSubscribers = new Set<() => void>();

function refreshCurrentTime() {
    const nextTime = Date.now();
    if (nextTime === currentTime) return;
    currentTime = nextTime;
    clockSubscribers.forEach(subscriber => subscriber());
}

function subscribeToClock(subscriber: () => void) {
    clockSubscribers.add(subscriber);
    refreshCurrentTime();
    if (clockSubscribers.size === 1) document.addEventListener('visibilitychange', refreshCurrentTime);
    return () => {
        clockSubscribers.delete(subscriber);
        if (!clockSubscribers.size) document.removeEventListener('visibilitychange', refreshCurrentTime);
    };
}

function getCurrentTime() {
    return currentTime;
}

function localDay(timestamp: number) {
    const date = new Date(timestamp);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dueLabel(dueAt: number, today: number) {
    const difference = Math.round((localDay(dueAt) - localDay(today)) / 86_400_000);
    if (difference < 0) return 'Vencida';
    if (difference === 0) return 'Hoy';
    return 'Próxima';
}

export function StudyReview({ history, exercises, routineActive, onOpenRecord, onLoadExercise }: StudyReviewProps) {
    const now = useSyncExternalStore(subscribeToClock, getCurrentTime, getCurrentTime);
    useEffect(refreshCurrentTime, [history]);
    const recommendations = studyRecommendations(history, exercises.map(exercise => exercise.id), now).slice(0, 3);
    const titles = new Map(exercises.map(exercise => [exercise.id, exercise.title]));

    return <details>
        <summary style={{ cursor: 'pointer' }}>Repasos sugeridos ({recommendations.length})</summary>
        <Stack spacing={1} sx={{ pt: 1 }}>
            {!recommendations.length && <small>Cuando registres una autoevaluación válida, aparecerá aquí una sugerencia de repaso.</small>}
            {recommendations.map(recommendation => <article key={recommendation.exerciseId}>
                <b>{titles.get(recommendation.exerciseId)} · {dueLabel(recommendation.dueAt, now)}</b>
                <div>Sugerido para {new Date(recommendation.dueAt).toLocaleDateString('es-AR')} ({recommendation.intervalDays} {recommendation.intervalDays === 1 ? 'día' : 'días'} después de la autoevaluación “{recommendation.result}” del {new Date(recommendation.date).toLocaleDateString('es-AR')}).</div>
                <div className="desk-actions">
                    <Button size="small" onClick={() => onOpenRecord(recommendation.entryId)}>Abrir registro</Button>
                    <Button size="small" disabled={routineActive} onClick={() => onLoadExercise(recommendation.exerciseId)}>
                        {routineActive ? 'Rutina activa' : 'Cargar ejercicio'}
                    </Button>
                </div>
            </article>)}
        </Stack>
    </details>;
}
