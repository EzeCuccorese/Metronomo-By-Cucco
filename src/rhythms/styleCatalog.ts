import { PRESET_PATTERN_ORDER, PRESET_PATTERNS } from './patterns';
import { getMeterGrouping } from './meter';
import type { RhythmPattern } from './types';

export interface StyleEntry {
    pattern: RhythmPattern;
    family: string;
    grouping: string;
    instruments: string[];
    aliases: string[];
    variantIds: string[];
    kind: 'Base rítmica' | 'Metrónomo';
    arrangementAvailable: boolean;
    edition?: 'saved' | 'restore';
}

interface StyleMetadata {
    family: string;
    grouping: string;
    aliases: string[];
    variantIds: string[];
    arrangementAvailable?: boolean;
}

type PresetId = (typeof PRESET_PATTERN_ORDER)[number];

const STYLE_METADATA: Record<PresetId, StyleMetadata> = {
    rock_basic: { family: 'Rock', grouping: '1+1+1+1', aliases: ['rock estándar', 'rock'], variantIds: [] },
    blues_shuffle: { family: 'Blues', grouping: '1+1+1+1', aliases: ['shuffle', 'blues'], variantIds: [] },
    samba: { family: 'Música brasileña', grouping: '1+1', aliases: ['samba', 'batucada'], variantIds: [] },
    chacarera: { family: 'Folclore argentino', grouping: '3+3', aliases: ['chacarera común'], variantIds: ['chacarera_trunca'] },
    chacarera_trunca: { family: 'Folclore argentino', grouping: '3+3', aliases: ['chacarera trunca', 'trunca'], variantIds: ['chacarera'] },
    zamba: { family: 'Folclore argentino', grouping: '1+1+1', aliases: ['zamba argentina'], variantIds: [], arrangementAvailable: true },
    gato: { family: 'Folclore argentino', grouping: '3+3', aliases: ['gato norteño', 'gato'], variantIds: [] },
    chamame: { family: 'Folclore argentino', grouping: '3+3', aliases: ['chamamé', 'chamamé litoraleño'], variantIds: [] },
    salsa_clave_3_2: { family: 'Música latina', grouping: '1+1+1+1', aliases: ['clave 3-2', 'salsa 3-2', 'son 3-2'], variantIds: ['salsa_clave_2_3'] },
    cumbia: { family: 'Música latina', grouping: '1+1+1+1', aliases: ['cumbia'], variantIds: [] },
    salsa_clave_2_3: { family: 'Música latina', grouping: '1+1+1+1', aliases: ['clave 2-3', 'salsa 2-3', 'son 2-3'], variantIds: ['salsa_clave_3_2'] },
    milonga_pampeana: { family: 'Folclore argentino', grouping: '1+1', aliases: ['milonga', 'milonga pampeana'], variantIds: [] },
    bossa_nova: { family: 'Música brasileña', grouping: '1+1+1+1', aliases: ['bossa', 'bossa nova'], variantIds: [], arrangementAvailable: true },
    malambo: { family: 'Folclore argentino', grouping: '3+3', aliases: ['malambo'], variantIds: [] },
    vidala: { family: 'Folclore argentino', grouping: '1+1+1', aliases: ['vidala'], variantIds: [] },
    chaya: { family: 'Folclore argentino', grouping: '1+1+1', aliases: ['chaya'], variantIds: [] },
    candombe: { family: 'Música rioplatense', grouping: '1+1+1+1', aliases: ['candombe', 'tamboril'], variantIds: [] },
    huayno: { family: 'Música andina', grouping: '1+1', aliases: ['huayno', 'wayno'], variantIds: [] },
    tresDosTres: { family: 'Música andina', grouping: '1+1+1+1', aliases: ['3-3-2', '3+3+2', 'tres tres dos'], variantIds: [] },
    jazz_swing: { family: 'Jazz', grouping: '1+1+1+1', aliases: ['jazz swing', 'swing', 'jazz'], variantIds: [] },
    pop_straight: { family: 'Pop', grouping: '1+1+1+1', aliases: ['pop', 'pop recto'], variantIds: [] },
    funk_sixteenths: { family: 'Funk', grouping: '1+1+1+1', aliases: ['funk', 'funk semicorcheas'], variantIds: [] },
    reggae_one_drop: { family: 'Reggae', grouping: '1+1+1+1', aliases: ['reggae one drop', 'one drop', 'reggae'], variantIds: [] },
    tango_marcato: { family: 'Música rioplatense', grouping: '1+1+1+1', aliases: ['tango marcato', 'marcato', 'tango'], variantIds: [] },
    seven_223: { family: 'Ejercicios de acentos', grouping: '2+2+3', aliases: ['7/8', 'siete ocho', 'dos dos tres'], variantIds: ['seven_322'] },
    seven_322: { family: 'Ejercicios de acentos', grouping: '3+2+2', aliases: ['7/8', 'siete ocho', 'tres dos dos'], variantIds: ['seven_223'] },
    metronome_4_4: { family: 'Metrónomo', grouping: '1+1+1+1', aliases: ['metrónomo', 'click', '4/4'], variantIds: [] },
};

const INSTRUMENT_NAMES: Record<RhythmPattern['instruments'][number], string> = {
    kick: 'Bombo',
    snare: 'Redoblante',
    hihat: 'Charles',
    ride: 'Platillo ride',
    tom_high: 'Tom agudo',
    tom_low: 'Tom grave',
    tom_floor: 'Tom de piso',
    crash: 'Platillo crash',
    bombo_leguero: 'Bombo legüero',
    click: 'Clic',
    shaker: 'Shaker',
    clave: 'Clave',
    rim: 'Aro',
    surdo: 'Surdo',
    hihat_foot: 'Charles con pedal',
    caja: 'Caja',
    cajon: 'Cajón',
    palmas: 'Palmas',
    candombe_chico: 'Tambor chico',
    candombe_repique: 'Tambor repique',
    candombe_piano: 'Tambor piano',
};

export const STYLE_CATALOG: StyleEntry[] = PRESET_PATTERNS.map((pattern) => {
    const metadata = STYLE_METADATA[pattern.id as PresetId];
    if (!metadata) throw new Error(`Missing style metadata for preset "${pattern.id}"`);

    return {
        pattern,
        family: metadata.family,
        grouping: metadata.grouping,
        instruments: pattern.instruments.map((instrument) => INSTRUMENT_NAMES[instrument]),
        aliases: metadata.aliases,
        variantIds: metadata.variantIds,
        kind: pattern.id === 'metronome_4_4' ? 'Metrónomo' : 'Base rítmica',
        arrangementAvailable: metadata.arrangementAvailable ?? false,
    };
});

const normalize = (value: string): string =>
    value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‐‑‒–—―−]/g, '-')
        .toLocaleLowerCase('es');

const getGrouping = (pattern: RhythmPattern): string => {
    return getMeterGrouping(pattern.timeSignature, pattern.grouping).join('+');
};

const hasCompatibleArrangementMeter = (pattern: RhythmPattern): boolean => {
    if (pattern.id === 'zamba') return pattern.timeSignature[0] === 3 && pattern.timeSignature[1] === 4;
    if (pattern.id === 'bossa_nova') return pattern.timeSignature[0] === 4 && pattern.timeSignature[1] === 4;
    return false;
};

const getEffectiveEntry = (
    baseEntry: StyleEntry,
    overrides: Record<string, RhythmPattern>,
    selectedPatternId?: string,
): StyleEntry => {
    const baseId = baseEntry.pattern.id;
    const override = overrides[baseId];
    if (!override) return baseEntry;
    if (selectedPatternId === baseId) return { ...baseEntry, edition: 'restore' };

    return {
        ...baseEntry,
        pattern: override,
        grouping: getGrouping(override),
        instruments: override.instruments.map((instrument) => INSTRUMENT_NAMES[instrument]),
        arrangementAvailable: baseEntry.arrangementAvailable && hasCompatibleArrangementMeter(override),
        edition: 'saved',
    };
};

const containsRhythmSequence = (value: string, sequence: string): boolean => {
    const index = value.indexOf(sequence);
    if (index < 0) return false;
    const before = value[index - 1] ?? '';
    const after = value[index + sequence.length] ?? '';
    return !/[\d+-]/.test(before) && !/[\d+-]/.test(after);
};

export function filterStyles(
    query: string,
    family?: string,
    overrides: Record<string, RhythmPattern> = {},
    selectedPatternId?: string,
): StyleEntry[] {
    const selectedFamily = family?.trim();
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);

    return STYLE_CATALOG.map((entry) => getEffectiveEntry(entry, overrides, selectedPatternId)).filter((entry) => {
        if (selectedFamily && normalize(entry.family) !== normalize(selectedFamily)) return false;
        if (words.length === 0) return true;

        const searchable = normalize([
            entry.pattern.name,
            entry.pattern.timeSignature.join('/'),
            entry.family,
            ...entry.aliases,
            ...entry.instruments,
            ...entry.pattern.instruments,
            ...entry.pattern.instruments.flatMap((instrument) => instrument === 'hihat' || instrument === 'hihat_foot'
                ? ['Hi-hat', 'hi hat', 'hihat']
                : []),
            entry.pattern.recommendedTempo?.toString() ?? '',
        ].join(' '));

        return words.every((word) => {
            if (/^\d+(?:[+-]\d+)+$/.test(word)) {
                return entry.grouping === word || entry.aliases.some((alias) =>
                    containsRhythmSequence(normalize(alias), word));
            }
            return searchable.includes(word);
        });
    });
}
