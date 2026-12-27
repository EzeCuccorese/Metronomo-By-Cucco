import { CHANNEL_IDS, type ChannelId } from '../audio/instrumentChannels';
import { isBoolean, isNumber, isPlainObject, isString } from './storage';

export interface ChannelState {
    id: ChannelId;
    name: string;
    volume: number;
    pan: number;
    isMuted: boolean;
}

export const LEGACY_CHANNEL_IDS = [
    'bombo',
    'clave',
    'shaker',
    'kick',
    'snare',
    'hihat',
    'click',
    'synth',
    'piano',
] as const;

export const DEFAULT_BASS_CHANNEL: ChannelState = {
    id: 'bass',
    name: 'BAJO',
    volume: 0.85,
    pan: 0.0,
    isMuted: false,
};

export const isBandStyle = (style: unknown): boolean =>
    isString(style) && style.startsWith('band_');

const isValidVolume = (v: unknown): v is number => isNumber(v) && v >= 0 && v <= 1.5;
const isValidPan = (v: unknown): v is number => isNumber(v) && v >= -1 && v <= 1;
const isChannelId = (v: unknown): v is ChannelId =>
    isString(v) && (CHANNEL_IDS as readonly string[]).includes(v);
const isLegacyChannelId = (v: unknown): v is ChannelId =>
    isString(v) && (LEGACY_CHANNEL_IDS as readonly string[]).includes(v);

export const isChannelState = (v: unknown): v is ChannelState =>
    isPlainObject(v) &&
    isChannelId(v.id) &&
    isString(v.name) &&
    isValidVolume(v.volume) &&
    isValidPan(v.pan) &&
    isBoolean(v.isMuted);

export const canonicalizeChannel = (ch: ChannelState): ChannelState => ({
    id: ch.id,
    name: ch.name,
    volume: ch.volume,
    pan: ch.pan,
    isMuted: ch.isMuted,
});

export function canonicalizeSolo(solo: readonly ChannelId[]): ChannelId[] {
    const selected = new Set(solo);
    return CHANNEL_IDS.filter(id => selected.has(id));
}

export function bassFromSynth(synth: ChannelState): ChannelState {
    return {
        id: 'bass',
        name: 'BAJO',
        volume: synth.volume,
        pan: synth.pan,
        isMuted: synth.isMuted,
    };
}

function indexUniqueChannels(rawChannels: unknown): Map<ChannelId, ChannelState> | undefined {
    if (!Array.isArray(rawChannels) || !rawChannels.every(isChannelState)) return undefined;
    const byId = new Map<ChannelId, ChannelState>();
    for (const ch of rawChannels) {
        if (byId.has(ch.id)) return undefined;
        byId.set(ch.id, ch);
    }
    return byId;
}

function isLegacyChannelMap(byId: Map<ChannelId, ChannelState>): boolean {
    return byId.size === LEGACY_CHANNEL_IDS.length &&
        !byId.has('bass') &&
        LEGACY_CHANNEL_IDS.every(id => byId.has(id));
}

function canonicalizeMix(byId: Map<ChannelId, ChannelState>, solo: readonly ChannelId[]) {
    return {
        channels: CHANNEL_IDS.map(id => canonicalizeChannel(byId.get(id)!)),
        solo: canonicalizeSolo(solo),
    };
}

function migrateLegacy9Mix(
    byId: Map<ChannelId, ChannelState>,
    rawSolo: unknown[],
    style: unknown,
): { channels: ChannelState[]; solo: ChannelId[] } | undefined {
    if (!rawSolo.every(isLegacyChannelId)) return undefined;
    const band = isBandStyle(style);
    const synth = byId.get('synth')!;
    byId.set('bass', band ? bassFromSynth(synth) : { ...DEFAULT_BASS_CHANNEL });
    const mappedSolo = rawSolo.map(id => (band && id === 'synth' ? 'bass' : id));
    return canonicalizeMix(byId, mappedSolo);
}

/**
 * Migrates a strict 9-channel legacy mix (or canonicalizes a 10-channel mix)
 * without mutating the input arrays or channel objects.
 *
 * Returns undefined for damaged, duplicate, unknown or incomplete channel lists.
 */
export function migrateChannelsAndSolo(
    rawChannels: unknown,
    rawSolo: unknown,
    style: unknown,
): { channels: ChannelState[]; solo: ChannelId[] } | undefined {
    if (!Array.isArray(rawSolo)) return undefined;
    const byId = indexUniqueChannels(rawChannels);
    if (!byId) return undefined;
    if (byId.size === CHANNEL_IDS.length) {
        return rawSolo.every(isChannelId) ? canonicalizeMix(byId, rawSolo) : undefined;
    }
    return isLegacyChannelMap(byId) ? migrateLegacy9Mix(byId, rawSolo, style) : undefined;
}
