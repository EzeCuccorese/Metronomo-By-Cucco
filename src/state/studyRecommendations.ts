import type { LogEntry } from './routine';

export interface StudyRecommendation {
    exerciseId: string;
    entryId: string;
    result: string;
    date: number;
    dueAt: number;
    intervalDays: number;
}

const REVIEW_INTERVAL_DAYS: Readonly<Record<string, number>> = {
    Difícil: 1,
    'En proceso': 3,
    Dominado: 7,
};

function addLocalDays(timestamp: number, days: number): number | undefined {
    const due = new Date(timestamp);
    if (!Number.isFinite(due.getTime())) return undefined;
    due.setDate(due.getDate() + days);
    return Number.isFinite(due.getTime()) ? due.getTime() : undefined;
}

function isReviewable(entry: LogEntry, available: ReadonlySet<string>, now: number): boolean {
    return available.has(entry.exercise) && Number.isFinite(new Date(entry.date).getTime()) && entry.date <= now &&
        Object.hasOwn(REVIEW_INTERVAL_DAYS, entry.result);
}

function compareStrings(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

function compareEvidence(left: LogEntry, right: LogEntry): number {
    return right.date - left.date || compareStrings(left.id, right.id);
}

function toRecommendation(entry: LogEntry): StudyRecommendation | undefined {
    const intervalDays = REVIEW_INTERVAL_DAYS[entry.result];
    const dueAt = addLocalDays(entry.date, intervalDays);
    if (intervalDays === undefined || dueAt === undefined) return undefined;
    return {
        exerciseId: entry.exercise,
        entryId: entry.id,
        result: entry.result,
        date: entry.date,
        dueAt,
        intervalDays,
    };
}

/** Suggests calendar-day review dates from each available exercise's latest valid self-rating. */
export function studyRecommendations(
    history: LogEntry[],
    availableIds: string[],
    now: number,
): StudyRecommendation[] {
    if (!Number.isFinite(now)) return [];

    const available = new Set(availableIds);
    const latestByExercise = new Map<string, LogEntry>();
    for (const entry of history) {
        if (!isReviewable(entry, available, now)) continue;
        const current = latestByExercise.get(entry.exercise);
        if (!current || compareEvidence(entry, current) < 0) latestByExercise.set(entry.exercise, entry);
    }

    return [...latestByExercise.values()]
        .map(toRecommendation)
        .filter((recommendation): recommendation is StudyRecommendation => recommendation !== undefined)
        .sort((left, right) => left.dueAt - right.dueAt ||
            compareStrings(left.exerciseId, right.exerciseId) || compareStrings(left.entryId, right.entryId));
}
