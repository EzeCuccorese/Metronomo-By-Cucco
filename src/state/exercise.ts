import { FORM_GENRES, type FormGenre, type TrainerConfig } from '../audio/Scheduler';
import {
    DEFAULT_PERFORMANCE,
    isDefaultArrangementCues,
    isPerformanceSettings,
    type PerformanceSettings,
} from '../audio/performanceSettings';
import type { FormasSettings, SilenceSettings } from '../components/PracticeModes';
import { getBasePattern, isValidPattern } from '../rhythms/patternLibrary';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { clampBpm } from '../rhythms/meter';
import { isBoolean, isNumber, isPlainObject, isString } from './storage';
import { isHarmonySettings, type HarmonySettings } from '../hooks/useHarmonySettings';
import { isChannelState, migrateChannelsAndSolo, type ChannelState } from './channelMigration';
import { CHANNEL_IDS, type ChannelId } from '../audio/instrumentChannels';

export const isBpm = (v: unknown): v is number => isNumber(v) && clampBpm(v) === v;
export const isPatternId = (v: unknown): v is string => isString(v) && getBasePattern(v) !== undefined;
export const isTrainer = (v: unknown): v is TrainerConfig =>
  isPlainObject(v) && isBoolean(v.active) && isBpm(v.startBpm) && isBpm(v.targetBpm) &&
  isNumber(v.barsPerStep) && v.barsPerStep >= 1 && isNumber(v.bpmIncrement) && v.bpmIncrement >= 1 &&
  (v.mode === 'linear' || v.mode === 'resistance_loop');
export const isSilence = (v: unknown): v is SilenceSettings =>
  isPlainObject(v) && isBoolean(v.active) && isNumber(v.chance) && v.chance >= 0 && v.chance <= 1;
export const isFormas = (v: unknown): v is FormasSettings =>
  isPlainObject(v) && isBoolean(v.enabled) && FORM_GENRES.includes(v.genre as FormGenre) &&
  isNumber(v.introBars) && v.introBars >= 1;

export function isDefaultPerformance(p: PerformanceSettings): boolean {
    return p.seed === DEFAULT_PERFORMANCE.seed &&
        p.humanizeMs === DEFAULT_PERFORMANCE.humanizeMs &&
        p.density === DEFAULT_PERFORMANCE.density &&
        p.articulation === DEFAULT_PERFORMANCE.articulation &&
        p.variation === DEFAULT_PERFORMANCE.variation &&
        (p.cues === undefined || isDefaultArrangementCues(p.cues));
}

function normalizePerformance(p: PerformanceSettings | undefined): PerformanceSettings | undefined {
    if (p === undefined || isDefaultPerformance(p)) return undefined;
    const { cues, ...rest } = p;
    if (cues === undefined || isDefaultArrangementCues(cues)) {
        return rest;
    }
    return { ...rest, cues: { ...cues } };
}

export interface PracticeSettings {
    pattern: RhythmPattern;
    bpm: number;
    trainer: TrainerConfig;
    silence: SilenceSettings;
    formas: FormasSettings;
    performance?: PerformanceSettings;
}

export interface Exercise extends PracticeSettings {
    id: string;
    title: string;
    notes: string;
    comfortable: number;
    minutes: number;
    harmony: HarmonySettings;
    channels: ChannelState[];
    solo: ChannelId[];
    elapsedMs: number;
    playingMs: number;
}

const validCover = (url: unknown) => url === undefined || (isString(url) && /^\/(?:genres|instruments)\/[a-z0-9_-]+\.webp$/i.test(url));

function validMusic(v: Record<string, unknown>) {
    return isValidPattern(v.pattern) && validCover(v.pattern.coverImage) && isPatternId(v.pattern.id) && isBpm(v.bpm) &&
        isTrainer(v.trainer) && isSilence(v.silence) && isFormas(v.formas) && isHarmonySettings(v.harmony) &&
        (v.performance === undefined || isPerformanceSettings(v.performance));
}

function validMix(v: Record<string, unknown>) {
    return Array.isArray(v.channels) && v.channels.every(isChannelState) &&
        new Set(v.channels.map(channel => channel.id)).size === CHANNEL_IDS.length &&
        v.channels.length === CHANNEL_IDS.length &&
        Array.isArray(v.solo) && v.solo.every(id => CHANNEL_IDS.includes(id));
}

function validLog(v: Record<string, unknown>) {
    return isNumber(v.elapsedMs) && v.elapsedMs >= 0 && isNumber(v.playingMs) && v.playingMs >= 0 &&
        v.playingMs <= v.elapsedMs && isNumber(v.minutes) && Number.isInteger(v.minutes) &&
        v.minutes > 0 && v.minutes <= 120 && isBpm(v.comfortable);
}

/**
 * Migrates a legacy 9-channel exercise to the canonical 10-channel shape (or canonicalizes
 * an already-10-channel exercise) before validation or deduplication, without mutating input.
 */
export function migrateExercise(v: unknown): Exercise | undefined {
    if (!isPlainObject(v) || !isString(v.id) || !isString(v.title) || !isString(v.notes)) return undefined;
    if (!validMusic(v) || !validLog(v)) return undefined;
    const style = (v.harmony as HarmonySettings).style;
    const migrated = migrateChannelsAndSolo(v.channels, v.solo, style);
    if (!migrated) return undefined;
    const { performance, ...rest } = v as unknown as Exercise;
    const base: Exercise = {
        ...rest,
        channels: migrated.channels,
        solo: migrated.solo,
    };
    const normalizedPerformance = normalizePerformance(performance);
    if (normalizedPerformance !== undefined) {
        base.performance = normalizedPerformance;
    }
    return base;
}

export function isExercise(v: unknown): v is Exercise {
    return isPlainObject(v) && isString(v.id) && isString(v.title) && isString(v.notes) &&
        validMusic(v) && validMix(v) && validLog(v);
}

export const readExercises = (v: unknown): Exercise[] | undefined => {
    if (!Array.isArray(v)) return undefined;
    const result: Exercise[] = [];
    for (const item of v) {
        const migrated = migrateExercise(item);
        if (migrated) result.push(migrated);
    }
    return result;
};
