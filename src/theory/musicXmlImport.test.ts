import { describe, expect, it } from 'vitest';
import { arrange } from './setlist';
import { convertMusicXml } from './musicXmlImport';
import type { MusicXmlPart, MusicXmlScore } from './musicXmlFile';

function part(id: string, measureXml: string, name = id): MusicXmlPart {
    const document = new DOMParser().parseFromString(`<part>${measureXml}</part>`, 'application/xml');
    return { id, name, measures: Array.from(document.documentElement.children) };
}

function score(...parts: MusicXmlPart[]): MusicXmlScore {
    return { title: 'Prueba', parts };
}

const harmony = (root: string, kind: string, alter = '') => `<harmony><root><root-step>${root}</root-step>${alter ? `<root-alter>${alter}</root-alter>` : ''}</root><kind>${kind}</kind></harmony>`;
const measure = (contents = '') => `<measure>${contents}</measure>`;

describe('convertMusicXml', () => {
    it('usa cifrados explícitos y deja un chart que arrange puede leer', () => {
        const result = convertMusicXml(score(part('P1', `${measure(harmony('C', 'major'))}${measure(harmony('A', 'minor'))}`)), 'tema.musicxml', 'P1');

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft).toMatchObject({ title: 'Prueba', bpm: 120, rhythm: 'bossa_nova', chart: 'A | C Am | 1' });
        expect(arrange(result.draft.chart).sequence).toHaveLength(2);
        expect(result.draft.warnings.map(item => item.code)).toContain('tempo_defaulted');
    });

    it('convierte alteraciones, conserva ??? y cuenta las armonías intra-compás omitidas', () => {
        const result = convertMusicXml(score(part('P1', `${measure(harmony('D', 'major', '-1') + harmony('G', 'major'))}${measure()}`)), 'prueba.xml', 'P1');

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.chart).toBe('A | Db ??? | 1');
        expect(result.draft.warnings).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: 'intra_bar_harmony_simplified', count: 1 }),
            expect.objectContaining({ code: 'bars_unrecognized', count: 1 }),
        ]));
    });

    it('deja como ??? un kind no mapeable y avisa si la armonía usa inversión', () => {
        const inverted = harmony('C', 'other').replace('</harmony>', '<bass><bass-step>E</bass-step></bass></harmony>');
        const result = convertMusicXml(score(part('P1', measure(inverted))), 'prueba.xml', 'P1');

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.chart).toBe('A | ??? | 1');
        expect(result.draft.warnings).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: 'harmony_unrecognized', count: 1 }),
            expect.objectContaining({ code: 'bars_unrecognized', count: 1 }),
            expect.objectContaining({ code: 'inversions_omitted', count: 1 }),
        ]));
    });

    it('exige elegir una parte y advierte partes y notas que no caben en el chart', () => {
        const first = part('P1', `${measure(harmony('C', 'major') + '<note><pitch><step>C</step></pitch></note>')}`, 'Voz');
        const second = part('P2', `${measure(harmony('G', 'major') + '<note><pitch><step>G</step></pitch></note>')}`, 'Guitarra');
        const result = convertMusicXml(score(first, second), 'partes.musicxml', 'P2');

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft.chart).toBe('A | G | 1');
        expect(result.draft.warnings).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: 'part_selection', count: 1 }),
            expect.objectContaining({ code: 'notes_omitted', count: 1 }),
        ]));
    });

    it('propone métrica y tempo iniciales editables y avisa cambios tardíos', () => {
        const result = convertMusicXml(score(part('P1', `<measure><attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>${harmony('D', 'minor')}${harmony('G', 'major')}<direction><sound tempo="92"/></direction></measure><measure><attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${harmony('G', 'major')}<direction><sound tempo="110"/></direction></measure>`)), 'metricas.xml', 'P1');

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.draft).toMatchObject({ bpm: 92, rhythm: 'zamba' });
        expect(result.draft.warnings).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: 'meter_simplified', count: 1 }),
            expect.objectContaining({ code: 'tempo_simplified', count: 1 }),
            expect.objectContaining({ code: 'intra_bar_harmony_simplified', count: 1 }),
        ]));
    });

    it('rechaza una parte inexistente', () => {
        const result = convertMusicXml(score(part('P1', measure())), 'x.xml', 'P2');

        expect(result).toEqual({ ok: false, error: 'Elegí una parte válida del archivo MusicXML.' });
    });
});
