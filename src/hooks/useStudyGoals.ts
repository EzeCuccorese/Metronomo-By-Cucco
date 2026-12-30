import { useCallback } from 'react';
import { isStudyGoal, type StudyGoal } from '../state/studyGoals';
import { usePersistentState } from './usePersistentState';

const STUDY_GOAL_KEY = 'studyGoal.v1';

export function useStudyGoals(): {
    goal: StudyGoal | null;
    setGoal: (goal: StudyGoal | null) => void;
} {
    const [goal, setStoredGoal] = usePersistentState<StudyGoal | null>(
        STUDY_GOAL_KEY,
        null,
        (value): value is StudyGoal | null => value === null || isStudyGoal(value),
    );
    const setGoal = useCallback((nextGoal: StudyGoal | null) => {
        setStoredGoal(nextGoal);
    }, [setStoredGoal]);
    return { goal, setGoal };
}
