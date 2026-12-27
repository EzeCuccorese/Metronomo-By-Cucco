import type { ExerciseLibrary } from './useExercises';
import { usePersistentState } from './usePersistentState';
import { isBoolean } from '../state/storage';
import { useState } from 'react';
import { usePomodoro } from '../hooks/usePomodoro';
import type { TimerMode } from '../hooks/usePomodoro';
import { useStudyTasks } from '../hooks/useStudyTasks';

export interface StudySessionState {
    exercises?: ExerciseLibrary;
    finishCycle: boolean;
    setFinishCycle: (enabled: boolean) => void;
    tasksHook: ReturnType<typeof useStudyTasks>;
    pomodoro: ReturnType<typeof usePomodoro>;
    notice: string | null;
    clearNotice: () => void;
}

/** Shared hook so Study / Pomodoro runs continuously whether pinned or popped over from top-left. */
export function useStudySession(onStopRequest?: () => void): StudySessionState {
    const [notice, setNotice] = useState<string | null>(null);
    const [finishCycle, setFinishCycle] = usePersistentState('study.finishCycle', true, isBoolean);
    const tasksHook = useStudyTasks();
    const pomodoro = usePomodoro((mode: TimerMode) => {
        if (mode === 'pomodoro') {
            tasksHook.recordPomodoro();
            if (finishCycle) onStopRequest?.();
            setNotice('¡Pomodoro completado! Tomate un descanso.');
        } else {
            setNotice('Descanso terminado. ¡A practicar!');
        }
    });
    return { finishCycle, setFinishCycle, tasksHook, pomodoro, notice, clearNotice: () => setNotice(null) };
}
