import type { MidiImportWarning } from './midiFile';

type EndingMark = { type: string; number: string; boundary: number };
type RepeatMark = { direction: string; boundary: number; times?: string };
type EndingRange = { start: number; end: number };
const navigationAttributes = ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];

function addStructureWarning(warnings: MidiImportWarning[], count: number, navigationCount = 0) {
    const navigationNote = navigationCount ? ' También se omiten los saltos explícitos D.C./D.S., segno o coda.' : '';
    const message = 'La forma MusicXML no se puede representar con los roles del setlist; se linealizan los compases en orden, sin saltos.' + navigationNote;
    const found = warnings.find(warning => warning.code === 'structure_omitted');
    if (found) found.count += count;
    else warnings.push({ code: 'structure_omitted', severity: 'omitted', message, count });
}

function boundaryFor(barline: Element, measureIndex: number) {
    return barline.getAttribute('location') === 'left' ? measureIndex : measureIndex + 1;
}

function soundHasNavigation(sound: Element) {
    return navigationAttributes.some(attribute => sound.hasAttribute(attribute));
}

function isSegnoOrCoda(item: Element) {
    return item.localName === 'segno' || item.localName === 'coda';
}

function directionHasNavigation(direction: Element) {
    const children = Array.from(direction.children);
    if (children.some(isSegnoOrCoda)) return true;
    const words = children.filter(item => item.localName === 'words').map(item => item.textContent ?? '').join(' ');
    return /\bD\s*\.?\s*[CS]\s*\.?(?=\s|$)|\b(segno|coda)\b/i.test(words);
}

function hasNavigationMarks(measure: Element) {
    const elements = Array.from(measure.getElementsByTagName('*'));
    const sounds = elements.filter(item => item.localName === 'sound');
    if (sounds.some(soundHasNavigation)) return true;
    return elements.filter(item => item.localName === 'direction-type').some(directionHasNavigation);
}

function readBarlineItem(item: Element, boundary: number, repeats: RepeatMark[], endings: EndingMark[]) {
    if (item.localName === 'repeat') {
        repeats.push({
            direction: item.getAttribute('direction') ?? '',
            boundary,
            ...(item.hasAttribute('times') ? { times: item.getAttribute('times') ?? '' } : {}),
        });
        return;
    }
    if (item.localName !== 'ending') return;
    endings.push({
        type: item.getAttribute('type') ?? '',
        number: (item.getAttribute('number') ?? '').trim(),
        boundary,
    });
}

function readMeasureBarlines(measure: Element, index: number, repeats: RepeatMark[], endings: EndingMark[]) {
    for (const barline of Array.from(measure.children)) {
        if (barline.localName !== 'barline') continue;
        const boundary = boundaryFor(barline, index);
        for (const item of Array.from(barline.children)) readBarlineItem(item, boundary, repeats, endings);
    }
}

function readMarks(measures: Element[]) {
    const repeats: RepeatMark[] = [];
    const endings: EndingMark[] = [];
    let navigationCount = 0;
    for (const [index, measure] of measures.entries()) {
        if (hasNavigationMarks(measure)) navigationCount++;
        readMeasureBarlines(measure, index, repeats, endings);
    }
    return { repeats, endings, navigationCount };
}

function endingPair(endings: EndingMark[]): { first: EndingRange; second: EndingRange } | undefined {
    if (endings.some(mark => !['start', 'stop', 'discontinue'].includes(mark.type) || !['1', '2'].includes(mark.number))) return undefined;
    const firstStart = endings.filter(mark => mark.type === 'start' && mark.number === '1');
    const firstStop = endings.filter(mark => mark.type === 'stop' && mark.number === '1');
    const secondStart = endings.filter(mark => mark.type === 'start' && mark.number === '2');
    const secondStop = endings.filter(mark => ['stop', 'discontinue'].includes(mark.type) && mark.number === '2');
    if ([firstStart, firstStop, secondStart, secondStop].some(group => group.length !== 1)) return undefined;
    const first = { start: firstStart[0].boundary, end: firstStop[0].boundary };
    const second = { start: secondStart[0].boundary, end: secondStop[0].boundary };
    if (first.start >= first.end || first.end !== second.start || second.start >= second.end) return undefined;
    return { first, second };
}

function repeatBoundaries(measures: Element[], repeats: RepeatMark[]) {
    if (repeats.some(mark => !['forward', 'backward'].includes(mark.direction))) return undefined;
    const forwards = repeats.filter(mark => mark.direction === 'forward');
    const backwards = repeats.filter(mark => mark.direction === 'backward');
    if (forwards.length > 1 || backwards.length !== 1) return undefined;
    const start = forwards[0]?.boundary ?? 0;
    const end = backwards[0].boundary;
    if (start >= end || end > measures.length) return undefined;
    return { start, end, backward: backwards[0] };
}

function repeatCount(mark: RepeatMark) {
    const timesText = mark.times;
    const count = timesText === undefined ? 2 : Number(timesText);
    if (!Number.isInteger(count) || count < 2 || count > 8 || (timesText !== undefined && !/^\d+$/.test(timesText))) return undefined;
    return count;
}

function repeatRange(measures: Element[], repeats: RepeatMark[]) {
    const boundaries = repeatBoundaries(measures, repeats);
    if (!boundaries) return undefined;
    const count = repeatCount(boundaries.backward);
    return count === undefined ? undefined : { start: boundaries.start, end: boundaries.end, count };
}

function repeatedEndingForm(measures: Element[], range: { start: number; end: number; count: number }, endings: EndingMark[]) {
    const pair = endingPair(endings);
    if (!pair || range.count !== 2 || range.end !== pair.first.end) return undefined;
    const { first, second } = pair;
    if (range.start >= first.start || second.end > measures.length) return undefined;
    return { start: range.start, end: first.start, count: range.count, first, second };
}

function simpleForm(measures: Element[], repeats: RepeatMark[], endings: EndingMark[]) {
    const range = repeatRange(measures, repeats);
    if (!range) return undefined;
    if (!endings.length) return { ...range, first: undefined, second: undefined };
    return repeatedEndingForm(measures, range, endings);
}

type ChartBlock = { start: number; end: number; count: number; role?: 'primera' | 'segunda' };

function chartBlocks(measures: Element[], warnings: MidiImportWarning[]): ChartBlock[] {
    const { repeats, endings, navigationCount } = readMarks(measures);
    const form = navigationCount ? undefined : simpleForm(measures, repeats, endings);
    const blocks: ChartBlock[] = [];
    if (form) {
        if (form.start > 0) blocks.push({ start: 0, end: form.start, count: 1 });
        blocks.push({ start: form.start, end: form.end, count: form.count });
        if (form.first && form.second) {
            blocks.push({ start: form.first.start, end: form.first.end, count: 1, role: 'primera' });
            blocks.push({ start: form.second.start, end: form.second.end, count: 1, role: 'segunda' });
        }
        const tail = form.second?.end ?? form.end;
        if (tail < measures.length) blocks.push({ start: tail, end: measures.length, count: 1 });
    } else {
        blocks.push({ start: 0, end: measures.length, count: 1 });
        const marksCount = repeats.length + endings.length + navigationCount;
        if (marksCount) addStructureWarning(warnings, marksCount, navigationCount);
    }
    return blocks;
}

export function buildMusicXmlChart(measures: Element[], symbols: string[], warnings: MidiImportWarning[]): string {
    if (measures.length !== symbols.length) throw Error('La cantidad de símbolos debe coincidir con los compases MusicXML.');
    if (!measures.length) throw Error('El MusicXML no contiene compases para armar el cifrado.');
    const blocks = chartBlocks(measures, warnings);
    return blocks.map((block, index) => {
        const name = String.fromCharCode(65 + index % 26) + (index >= 26 ? String(Math.floor(index / 26) + 1) : '');
        const chords = symbols.slice(block.start, block.end).map(symbol => symbol.trim() || '???').join(' ');
        return `${name} | ${chords} | ${block.count}${block.role ? ` | ${block.role}` : ''}`;
    }).join('\n');
}
