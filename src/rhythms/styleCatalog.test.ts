import { describe, expect, it } from 'vitest';
import { getGroupCount, isCompoundMeter } from './meter';
import { PRESET_PATTERN_ORDER, PRESET_PATTERNS } from './patterns';
import { filterStyles, STYLE_CATALOG } from './styleCatalog';
import type { RhythmPattern } from './types';

const EXPECTED_IDS = [
    'rock_basic', 'blues_shuffle', 'samba', 'chacarera', 'chacarera_trunca', 'zamba', 'gato',
    'chamame', 'salsa_clave_3_2', 'cumbia', 'salsa_clave_2_3', 'milonga_pampeana', 'bossa_nova',
    'malambo', 'vidala', 'chaya', 'candombe', 'huayno', 'tresDosTres',
    'jazz_swing', 'pop_straight', 'funk_sixteenths', 'reggae_one_drop', 'tango_marcato',
    'seven_223', 'seven_322', 'metronome_4_4',
];

describe('style catalog', () => {
    it('keeps the 25 existing presets and adds two 7/8 variants with local cover routes', () => {
        expect(STYLE_CATALOG).toHaveLength(27);
        expect(STYLE_CATALOG.map(({ pattern }) => pattern.id)).toEqual(EXPECTED_IDS);
        expect(STYLE_CATALOG.map(({ pattern }) => pattern.id)).toEqual([...PRESET_PATTERN_ORDER]);

        for (const { pattern } of STYLE_CATALOG) {
            expect(pattern.coverImage, `${pattern.id} cover route`).toBeTruthy();
            expect(pattern.coverImage).toMatch(/^\/(genres|instruments)\/[a-z0-9_-]+\.webp$/);
        }
    });

    it('records a denominator-unit grouping compatible with each meter and rhythm grid', () => {
        const expectedGrouping = (numerator: number, denominator: number): string => {
            const meter: [number, number] = [numerator, denominator];
            const groupSize = isCompoundMeter(meter) ? 3 : 1;
            return Array.from({ length: getGroupCount(meter) }, () => groupSize).join('+');
        };

        for (const { pattern, grouping } of STYLE_CATALOG) {
            expect(grouping).toBe(pattern.grouping?.join('+') ?? expectedGrouping(...pattern.timeSignature));
            expect(pattern.subdivision % pattern.timeSignature[0]).toBe(0);
            expect(pattern.steps.every(({ step }) => step <= pattern.subdivision)).toBe(true);
        }
        expect(STYLE_CATALOG.find(({ pattern }) => pattern.id === 'tresDosTres')?.grouping).toBe('1+1+1+1');
    });

    it('exposes readable instruments, base kinds, and only confirmed style arrangements', () => {
        for (const entry of STYLE_CATALOG) {
            expect(entry.instruments).toHaveLength(entry.pattern.instruments.length);
            expect(entry.instruments.every((instrument) => !instrument.includes('_'))).toBe(true);
            expect(entry.kind).toBe(entry.pattern.id === 'metronome_4_4' ? 'Metrónomo' : 'Base rítmica');
        }
        expect(STYLE_CATALOG.filter(({ arrangementAvailable }) => arrangementAvailable)
            .map(({ pattern }) => pattern.id).sort()).toEqual(['bossa_nova', 'zamba']);
        expect(STYLE_CATALOG.find(({ pattern }) => pattern.id === 'zamba')?.kind).toBe('Base rítmica');
        expect(STYLE_CATALOG.find(({ pattern }) => pattern.id === 'bossa_nova')?.kind).toBe('Base rítmica');
    });

    it('links both chacarera and clave variants in both directions', () => {
        for (const [leftId, rightId] of [
            ['chacarera', 'chacarera_trunca'],
            ['salsa_clave_3_2', 'salsa_clave_2_3'],
            ['seven_223', 'seven_322'],
        ]) {
            const left = STYLE_CATALOG.find(({ pattern }) => pattern.id === leftId);
            const right = STYLE_CATALOG.find(({ pattern }) => pattern.id === rightId);
            expect(left?.variantIds).toContain(rightId);
            expect(right?.variantIds).toContain(leftId);
        }
    });

    it('searches accent-insensitively by words, aliases, meter, grouping, instruments, and family', () => {
        expect(filterStyles('chamame').map(({ pattern }) => pattern.id)).toContain('chamame');
        expect(filterStyles('salsa clave 2-3').map(({ pattern }) => pattern.id)).toEqual(['salsa_clave_2_3']);
        expect(filterStyles('6/8').map(({ pattern }) => pattern.id)).toEqual([
            'chacarera', 'chacarera_trunca', 'gato', 'chamame', 'malambo',
        ]);
        expect(filterStyles('3+3').map(({ pattern }) => pattern.id)).toEqual([
            'chacarera', 'chacarera_trunca', 'gato', 'chamame', 'malambo',
        ]);
        expect(filterStyles('3+3+2').map(({ pattern }) => pattern.id)).toEqual(['tresDosTres']);
        expect(filterStyles('3-3-2').map(({ pattern }) => pattern.id)).toEqual(['tresDosTres']);
        expect(filterStyles('3–3–2').map(({ pattern }) => pattern.id)).toEqual(['tresDosTres']);
        expect(filterStyles('3—3—2').map(({ pattern }) => pattern.id)).toEqual(['tresDosTres']);
        expect(filterStyles('2+2+3').map(({ pattern }) => pattern.id)).toEqual(['seven_223']);
        expect(filterStyles('3+2+2').map(({ pattern }) => pattern.id)).toEqual(['seven_322']);
        expect(filterStyles('7/8').map(({ pattern }) => pattern.id)).toEqual(['seven_223', 'seven_322']);
        expect(filterStyles('13-3-2')).toEqual([]);
        expect(filterStyles('bombo leguero').map(({ pattern }) => pattern.id)).toContain('zamba');
        expect(filterStyles('jazz swing').map(({ pattern }) => pattern.id)).toEqual(['jazz_swing']);
        expect(filterStyles('pop').map(({ pattern }) => pattern.id)).toEqual(['pop_straight']);
        expect(filterStyles('funk').map(({ pattern }) => pattern.id)).toEqual(['funk_sixteenths']);
        expect(filterStyles('reggae one drop').map(({ pattern }) => pattern.id)).toEqual(['reggae_one_drop']);
        expect(filterStyles('tango marcato').map(({ pattern }) => pattern.id)).toEqual(['tango_marcato']);
        expect(filterStyles('', 'Música rioplatense').map(({ pattern }) => pattern.id)).toEqual(['candombe', 'tango_marcato']);
        const folklore = filterStyles('', 'folclore argentino');
        expect(folklore.map(({ pattern }) => pattern.id)).toEqual([
            'chacarera', 'chacarera_trunca', 'zamba', 'gato', 'chamame',
            'milonga_pampeana', 'malambo', 'vidala', 'chaya',
        ]);
        expect(filterStyles('', '   ')).toHaveLength(27);
        expect(filterStyles('rock', '')).toEqual(filterStyles('rock'));
    });

    it('searches hi-hat by the editor spelling and common alternatives', () => {
        const editorLabelResults = filterStyles('Hi-hat');
        expect(editorLabelResults.length).toBeGreaterThan(0);
        expect(filterStyles('hi hat')).toEqual(editorLabelResults);
        expect(filterStyles('hihat')).toEqual(editorLabelResults);
        expect(filterStyles('charles')).toEqual(editorLabelResults);
    });

    it('shows saved overrides as the effective destination, including meter, grouping, instruments, tempo, and arrangement compatibility', () => {
        const baseZamba = PRESET_PATTERNS.find(({ id }) => id === 'zamba');
        if (!baseZamba) throw new Error('Zamba preset missing');
        const editedZamba: RhythmPattern = {
            ...baseZamba,
            timeSignature: [4, 4],
            subdivision: 16,
            instruments: ['kick'],
            steps: [{ step: 1, instrument: 'kick', velocity: 0.8 }],
            recommendedTempo: 123,
        };
        const overrides = { zamba: editedZamba };
        const zamba = filterStyles('', undefined, overrides, 'rock_basic')
            .find(({ pattern }) => pattern.id === 'zamba');

        expect(zamba).toMatchObject({
            pattern: editedZamba,
            grouping: '1+1+1+1',
            instruments: ['Bombo'],
            arrangementAvailable: false,
            edition: 'saved',
        });
        expect(filterStyles('4/4', undefined, overrides, 'rock_basic').map(({ pattern }) => pattern.id))
            .toContain('zamba');
        expect(filterStyles('kick', undefined, overrides, 'rock_basic').map(({ pattern }) => pattern.id))
            .toContain('zamba');
        expect(filterStyles('123', undefined, overrides, 'rock_basic').map(({ pattern }) => pattern.id))
            .toContain('zamba');
    });

    it('shows the factory pattern with a restore edition when the selected preset has an override', () => {
        const baseZamba = PRESET_PATTERNS.find(({ id }) => id === 'zamba');
        if (!baseZamba) throw new Error('Zamba preset missing');
        const editedZamba: RhythmPattern = {
            ...baseZamba,
            timeSignature: [4, 4],
            subdivision: 16,
            instruments: ['kick'],
        };

        const zamba = filterStyles('', undefined, { zamba: editedZamba }, 'zamba')
            .find(({ pattern }) => pattern.id === 'zamba');

        expect(zamba).toMatchObject({
            pattern: baseZamba,
            grouping: '1+1+1',
            instruments: ['Bombo legüero'],
            arrangementAvailable: true,
            edition: 'restore',
        });
    });
});
