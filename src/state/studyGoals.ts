import type { LogEntry } from './routine';

export type StudyGoal = { metric: 'focus' | 'playing' | 'sessions'; target: number };

export interface WeeklyProgress {
    current: number;
    previous: number;
    byExercise: { id: string; title: string; value: number }[];
    entryIds: string[];
}

type Metric = StudyGoal['metric'];
const MAX_MINUTES = 10080;
const MAX_SESSIONS = 1000;
const MILLISECONDS_PER_MINUTE = 60000;

export function isStudyGoal(value: unknown): value is StudyGoal {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const goal = value as Record<string, unknown>;
    if (typeof goal.target !== 'number' || !Number.isInteger(goal.target)) return false;
    if (goal.metric === 'sessions') return isTargetInRange(goal.target, MAX_SESSIONS);
    if (goal.metric === 'focus' || goal.metric === 'playing') return isTargetInRange(goal.target, MAX_MINUTES);
    return false;
}

function isTargetInRange(target: number, maximum: number): boolean {
    return target >= 1 && target <= maximum;
}

function localMonday(date: Date): Date {
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    return monday;
}

function measure(entry: LogEntry, metric: Metric): number | undefined {
    if (!entry.session) return undefined;
    if (metric === 'sessions') return 1;
    const milliseconds = metric === 'focus' ? entry.session.focusMs : entry.session.playingMs;
    return Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds / MILLISECONDS_PER_MINUTE : undefined;
}

function addCurrentEntry(
    progress: WeeklyProgress,
    byExercise: Map<string, { id: string; title: string; value: number }>,
    entry: LogEntry,
    value: number,
): void {
    progress.current += value;
    progress.entryIds.push(entry.id);
    const exercise = byExercise.get(entry.exercise);
    if (exercise) exercise.value += value;
    else byExercise.set(entry.exercise, { id: entry.exercise, title: entry.session?.title ?? entry.exercise, value });
}

function addMeasuredEntry(
    entry: LogEntry,
    value: number,
    now: number,
    currentStart: Date,
    currentEnd: Date,
    previousStart: Date,
    progress: WeeklyProgress,
    byExercise: Map<string, { id: string; title: string; value: number }>,
): void {
    if (entry.date > now) return;
    const date = new Date(entry.date);
    if (date >= currentStart && date < currentEnd) addCurrentEntry(progress, byExercise, entry, value);
    else if (date >= previousStart && date < currentStart) progress.previous += value;
}

/** Counts unique, measured closed sessions in the current and previous local Monday-based weeks. */
export function weeklyProgress(history: LogEntry[], goal: StudyGoal, now: number): WeeklyProgress {
    if (!Number.isFinite(now)) return { current: 0, previous: 0, byExercise: [], entryIds: [] };
    const currentStart = localMonday(new Date(now));
    const previousStart = new Date(currentStart);
    previousStart.setDate(previousStart.getDate() - 7);
    const currentEnd = new Date(currentStart);
    currentEnd.setDate(currentEnd.getDate() + 7);
    const seen = new Set<string>();
    const byExercise = new Map<string, { id: string; title: string; value: number }>();
    const progress: WeeklyProgress = { current: 0, previous: 0, byExercise: [], entryIds: [] };

    for (const entry of history) {
        if (seen.has(entry.id) || !Number.isFinite(entry.date)) continue;
        const value = measure(entry, goal.metric);
        if (value === undefined) continue;
        seen.add(entry.id);
        addMeasuredEntry(entry, value, now, currentStart, currentEnd, previousStart, progress, byExercise);
    }
    progress.byExercise = [...byExercise.values()];
    return progress;
}
