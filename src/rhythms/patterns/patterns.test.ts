import { describe, it, expect } from 'vitest';
import { PRESET_PATTERNS } from '../RhythmPatterns';
import { PRESET_PATTERN_ORDER } from './index';
import { ROCK_PATTERNS } from './rock';
import { BRAZILIAN_PATTERNS } from './brazilian';
import { ARGENTINE_FOLKLORE_PATTERNS } from './argentineFolklore';
import { ANDEAN_PATTERNS } from './andean';
import { LATIN_CARIBBEAN_PATTERNS } from './latinCaribbean';
import { METRONOME_PATTERNS } from './metronome';
import { STUDY_PATTERNS } from './studyStyles';

const EXPECTED_IDS = [
    'rock_basic', 'blues_shuffle', 'samba', 'chacarera', 'chacarera_trunca', 'zamba', 'gato',
    'chamame', 'salsa_clave_3_2', 'cumbia', 'salsa_clave_2_3', 'milonga_pampeana', 'bossa_nova',
    'malambo', 'vidala', 'chaya', 'candombe', 'huayno', 'tresDosTres',
    'jazz_swing', 'pop_straight', 'funk_sixteenths', 'reggae_one_drop', 'tango_marcato',
    'seven_223', 'seven_322', 'metronome_4_4',
];

describe('preset pattern aggregation', () => {
    it('exposes the presets in the established UI order', () => {
        expect(PRESET_PATTERNS).toHaveLength(27);
        expect(PRESET_PATTERNS.map((p) => p.id)).toEqual(EXPECTED_IDS);
        expect([...PRESET_PATTERN_ORDER]).toEqual(EXPECTED_IDS);
    });

    it('is built from every genre file exactly once', () => {
        const genres = [
            ROCK_PATTERNS, BRAZILIAN_PATTERNS, ARGENTINE_FOLKLORE_PATTERNS,
            ANDEAN_PATTERNS, LATIN_CARIBBEAN_PATTERNS, STUDY_PATTERNS, METRONOME_PATTERNS,
        ];
        const ids = genres.flat().map((p) => p.id);
        expect(ids).toHaveLength(EXPECTED_IDS.length);
        expect([...ids].sort()).toEqual([...EXPECTED_IDS].sort());
    });

    it('validates velocity bounds, valid grooveType, and avoids phantom unused instrument rows', () => {
        const allowedGrooves = new Set([
            undefined, 'straight', 'swing_triplet', 'samba_carioca', 'chacarera_poliritmica',
            'chacarera_trunca', 'zamba_tradicional', 'chamame_saltadito', 'salsa_tumbao', 'cumbia_colombiana',
        ]);
        for (const pattern of PRESET_PATTERNS) {
            expect(allowedGrooves.has(pattern.grooveType)).toBe(true);
            for (const step of pattern.steps) {
                expect(step.velocity).toBeGreaterThanOrEqual(0);
                expect(step.velocity).toBeLessThanOrEqual(1);
                expect(step.step).toBeGreaterThanOrEqual(1);
                expect(step.step).toBeLessThanOrEqual(pattern.subdivision);
            }
            if (pattern.id !== 'metronome_4_4') {
                const used = new Set(pattern.steps.map(s => s.instrument));
                expect(pattern.instruments.every(inst => used.has(inst))).toBe(true);
            }
        }
    });
});
