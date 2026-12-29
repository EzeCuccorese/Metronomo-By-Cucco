import { describe, expect, it } from 'vitest';
import { arrange } from './setlist';
import { buildMusicXmlChart } from './musicXmlForm';
import type { MidiImportWarning } from './midiFile';

function measure(barlines = '') {
    const document = new DOMParser().parseFromString(`<measure>${barlines}</measure>`, 'application/xml');
    return document.documentElement;
}

const barline = (location: string, content: string) => `<barline location="${location}">${content}</barline>`;
const repeat = (direction: string, times?: string) => `<repeat direction="${direction}"${times === undefined ? '' : ` times="${times}"`}/>`;
const ending = (type: string, number: string) => `<ending type="${type}" number="${number}"/>`;
const warningList = (): MidiImportWarning[] => [];

describe('buildMusicXmlChart', () => {
    it('keeps a linear score in source order without adding form warnings', () => {
        const warnings = warningList();
        const chart = buildMusicXmlChart([measure(), measure(), measure()], ['C', 'Dm', 'G7'], warnings);
        expect(chart).toBe('A | C Dm G7 | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2, 3]);
        expect(warnings).toEqual([]);
    });

    it('repeats a single simple region and then continues with the remaining bars', () => {
        const measures = [
            measure(barline('left', repeat('forward'))),
            measure(barline('right', repeat('backward'))),
            measure(),
        ];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F', 'G'], warnings);
        expect(chart).toBe('A | C F | 2\nB | G | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2, 1, 2, 3]);
        expect(warnings).toEqual([]);
    });

    it.each([2, 3, 5, 8])('keeps a simple repeat times=%i in the chart count', times => {
        const measures = [
            measure(barline('left', repeat('forward'))),
            measure(barline('right', repeat('backward', String(times)))),
        ];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F'], warnings);
        expect(chart).toBe(`A | C F | ${times}`);
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual(Array.from({ length: times }, () => [1, 2]).flat());
        expect(warnings).toEqual([]);
    });

    it('expands a simple repeat with first and second endings through setlist roles', () => {
        const measures = [
            measure(barline('left', repeat('forward'))),
            measure(),
            measure(barline('left', ending('start', '1'))),
            measure(barline('right', ending('stop', '1') + repeat('backward'))),
            measure(barline('left', ending('start', '2'))),
            measure(barline('right', ending('discontinue', '2'))),
        ];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F', 'G', 'Am', 'Dm', 'E7'], warnings);
        expect(chart).toBe('A | C F | 2\nB | G Am | 1 | primera\nC | Dm E7 | 1 | segunda');
        const arrangement = arrange(chart);
        expect(arrangement.visits.map(visit => [visit.sourceBar, visit.pass])).toEqual([
            [1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [2, 2], [5, 2], [6, 2],
        ]);
        expect(warnings).toEqual([]);
    });

    it('turns an unsupported or ambiguous structure into an explicit linear chart and warning', () => {
        const measures = [
            measure(barline('left', repeat('forward'))),
            measure(barline('right', ending('start', '1'))),
            measure(barline('right', ending('stop', '1') + repeat('backward'))),
        ];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F', 'G'], warnings);
        expect(chart).toBe('A | C F G | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2, 3]);
        expect(warnings).toEqual([expect.objectContaining({
            code: 'structure_omitted', severity: 'omitted', count: 4,
            message: expect.stringMatching(/se linealizan los compases en orden, sin saltos/),
        })]);
    });

    it.each(['1', '9', '2.5', '0'])('linealizes unsupported repeat times=%s with a warning', times => {
        const measures = [measure(barline('left', repeat('forward'))), measure(barline('right', repeat('backward', times)))];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F'], warnings);
        expect(chart).toBe('A | C F | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2]);
        expect(warnings).toEqual([expect.objectContaining({ code: 'structure_omitted', severity: 'omitted' })]);
    });

    it('linealizes a repeated pair of endings when its repeat count is not two', () => {
        const measures = [
            measure(barline('left', repeat('forward'))), measure(),
            measure(barline('left', ending('start', '1'))),
            measure(barline('right', ending('stop', '1') + repeat('backward', '3'))),
            measure(barline('left', ending('start', '2'))),
            measure(barline('right', ending('stop', '2'))),
        ];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'F', 'G', 'Am', 'Dm', 'E7'], warnings);
        expect(chart).toBe('A | C F G Am Dm E7 | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(warnings).toEqual([expect.objectContaining({ code: 'structure_omitted', severity: 'omitted' })]);
    });

    it.each([
        '<direction><direction-type><words>D.C. al Fine</words></direction-type></direction>',
        '<direction><direction-type><words>D.S. al Coda</words></direction-type></direction>',
        '<direction><direction-type><segno/></direction-type></direction>',
        '<direction><direction-type><coda/></direction-type></direction>',
        '<sound dacapo="yes"/>',
    ])('warns and linearizes an explicit navigation mark: %s', xml => {
        const measures = [measure(xml), measure()];
        const warnings = warningList();
        const chart = buildMusicXmlChart(measures, ['C', 'G'], warnings);
        expect(chart).toBe('A | C G | 1');
        expect(arrange(chart).visits.map(visit => visit.sourceBar)).toEqual([1, 2]);
        expect(warnings).toEqual([expect.objectContaining({
            code: 'structure_omitted', severity: 'omitted',
            message: expect.stringMatching(/saltos explícitos D\.C\.\/D\.S\., segno o coda/),
        })]);
    });

    it('rejects a symbol list that would silently lose measures', () => {
        expect(() => buildMusicXmlChart([measure(), measure()], ['C'], warningList())).toThrow(/debe coincidir/);
    });
});
