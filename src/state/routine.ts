import { isNumber, isPlainObject, isString } from './storage';

export interface Block { exercise: string | null; minutes: number; shift: number }
export interface Routine { id: string; title: string; days: number[]; blocks: Block[] }
export interface Cursor { id: string; index: number; remaining: number }
export interface LogEntry { id: string; exercise: string; date: number; bpm: number; notes: string; result: string }

const integer = (value: unknown, max: number) =>
    isNumber(value) && Number.isInteger(value) && value >= 0 && value <= max;
const isBlock = (v: unknown): v is Block => isPlainObject(v) && (v.exercise === null || isString(v.exercise)) &&
    integer(v.minutes, 120) && v.minutes !== 0 && integer(v.shift, 11);
export const isRoutine = (v: unknown): v is Routine =>
    isPlainObject(v) && isString(v.id) && isString(v.title) && Array.isArray(v.days) &&
    v.days.every(day => integer(day, 6)) && Array.isArray(v.blocks) &&
    v.blocks.length > 0 && v.blocks.every(isBlock);
export const isCursor = (v: unknown): v is Cursor | null => v === null ||
    (isPlainObject(v) && isString(v.id) && integer(v.index, 10000) && integer(v.remaining, 7200));
export const isLogEntry = (v: unknown): v is LogEntry =>
    isPlainObject(v) && isString(v.id) && isString(v.exercise) && integer(v.date, 8640000000000000) &&
    integer(v.bpm, 300) && isString(v.notes) && isString(v.result);

export function circle(exercise: string, minutes: number): Block[] {
    return Array.from({ length: 12 }, (_, i) => ({ exercise, minutes, shift: i * 5 % 12 }));
}
