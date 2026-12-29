import type { MidiImportResult } from './midiImport';
import type { MidiImportWarning } from './midiFile';
import type { MusicXmlScore } from './musicXmlFile';
import { buildMusicXmlChart } from './musicXmlForm';
import { arrange } from './setlist';

function addWarning(
    warnings: MidiImportWarning[],
    code: string,
    severity: MidiImportWarning['severity'],
    message: string,
    count: number,
) {
    const existing = warnings.find(warning => warning.code === code);
    if (existing) existing.count += count;
    else warnings.push({ code, severity, message, count });
}

function child(element: Element, name: string) {
    return Array.from(element.children).find(item => item.localName === name);
}

function childText(element: Element, name: string) {
    return child(element, name)?.textContent?.trim() ?? '';
}

function meterOf(measure: Element) {
    const time = Array.from(measure.getElementsByTagName('*')).find(item => item.localName === 'time');
    const beats = Number(time && childText(time, 'beats'));
    const beatType = Number(time && childText(time, 'beat-type'));
    return Number.isInteger(beats) && Number.isInteger(beatType) ? `${beats}/${beatType}` : undefined;
}

const kindSuffix: Record<string, string> = {
    major: '', minor: 'm', augmented: 'aug', diminished: 'dim',
    dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7',
    'diminished-seventh': 'dim7', 'half-diminished': 'm7b5',
    'augmented-seventh': 'aug7', 'major-sixth': '6', 'minor-sixth': 'm6',
    'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9',
    'dominant-11th': '11', 'major-11th': 'maj11', 'minor-11th': 'm11',
    'dominant-13th': '13', 'major-13th': 'maj13', 'minor-13th': 'm13',
    'suspended-second': 'sus2', 'suspended-fourth': 'sus4',
    'power': '5', 'minor-major': 'mMaj7',
};

function pitchName(parent: Element, stepName: string, alterName: string) {
    const step = childText(parent, stepName);
    const alterText = childText(parent, alterName);
    const alter = alterText ? Number(alterText) : 0;
    if (!/^[A-G]$/.test(step) || !Number.isInteger(alter) || alter < -1 || alter > 1) return undefined;
    return step + (alter === -1 ? 'b' : alter === 1 ? '#' : '');
}

function symbolForHarmony(harmony: Element) {
    const root = child(harmony, 'root');
    const kind = child(harmony, 'kind');
    if (!root || !kind) return undefined;
    const name = pitchName(root, 'root-step', 'root-alter');
    const suffix = kindSuffix[kind.textContent?.trim() ?? ''];
    if (name === undefined || suffix === undefined) return undefined;
    return name + suffix;
}

function harmoniesIn(measure: Element) {
    return Array.from(measure.getElementsByTagName('*')).filter(item => item.localName === 'harmony');
}

function countNotes(measures: Element[]) {
    return measures.reduce((sum, measure) => sum + Array.from(measure.getElementsByTagName('*')).filter(item => item.localName === 'note').length, 0);
}

function inversionsIn(harmonies: Element[]) {
    return harmonies.filter(harmony => {
        const root = child(harmony, 'root');
        const bass = child(harmony, 'bass');
        if (!root || !bass) return false;
        const rootName = pitchName(root, 'root-step', 'root-alter');
        const bassName = pitchName(bass, 'bass-step', 'bass-alter');
        return rootName === undefined || bassName === undefined || rootName !== bassName;
    }).length;
}

function tempoOf(measures: Element[]) {
    for (const measure of measures) {
        for (const element of Array.from(measure.getElementsByTagName('*'))) {
            if (element.localName === 'sound' && element.hasAttribute('tempo')) return Number(element.getAttribute('tempo'));
            if (element.localName === 'per-minute') return Number(element.textContent?.trim());
        }
    }
    return undefined;
}

function fileTitle(score: MusicXmlScore, fileName: string) {
    const title = score.title.trim();
    const fallback = fileName.replace(/\.(musicxml|xml)$/i, '').trim();
    return (title || fallback || 'MusicXML importado').slice(0, 120);
}

function selectedPart(score: MusicXmlScore, partId: string) {
    if (!score.parts.length) throw Error('El archivo MusicXML no contiene partes para convertir.');
    const part = score.parts.find(item => item.id === partId);
    if (!part) throw Error('Elegí una parte válida del archivo MusicXML.');
    if (!part.measures.length) throw Error('La parte elegida no contiene compases.');
    if (part.measures.length > 512) throw Error('El archivo MusicXML supera el límite de 512 compases.');
    return part;
}

function addPartWarning(score: MusicXmlScore, warnings: MidiImportWarning[]) {
    if (score.parts.length > 1) addWarning(warnings, 'part_selection', 'omitted', 'Se convierte solo la parte elegida; las demás partes no se incluyen.', score.parts.length - 1);
}

function proposeMeter(measures: Element[], warnings: MidiImportWarning[]) {
    const initialMeter = meterOf(measures[0]);
    if (!initialMeter) addWarning(warnings, 'meter_defaulted', 'approximate', 'El primer compás no declara métrica; se propone 4/4.', 1);
    else if (initialMeter !== '4/4' && initialMeter !== '6/8') {
        addWarning(warnings, 'meter_simplified', 'approximate', `La métrica inicial ${initialMeter} se aproxima con 4/4.`, 1);
    }
    const changes = measures.slice(1).filter(measure => {
        const value = meterOf(measure);
        return value !== undefined && value !== initialMeter;
    }).length;
    if (changes) addWarning(warnings, 'meter_simplified', 'approximate', 'Los cambios de métrica se omiten; el ritmo propuesto usa la métrica inicial.', changes);
    return initialMeter === '6/8' ? '6/8' : '4/4';
}

function proposeTempo(measures: Element[], warnings: MidiImportWarning[]) {
    const tempo = tempoOf(measures.slice(0, 1));
    const valid = tempo !== undefined && Number.isFinite(tempo) && tempo >= 30 && tempo <= 300;
    const bpm = valid ? Math.round(tempo) : 120;
    if (!valid) addWarning(warnings, 'tempo_defaulted', 'approximate', 'No hay un tempo inicial utilizable; se proponen 120 BPM.', 1);
    const allEvents = measures.flatMap(measure => Array.from(measure.getElementsByTagName('*')).filter(item => item.localName === 'sound' && item.hasAttribute('tempo'))).length;
    const firstEvents = Array.from(measures[0].getElementsByTagName('*')).filter(item => item.localName === 'sound' && item.hasAttribute('tempo')).length;
    if (allEvents > firstEvents) addWarning(warnings, 'tempo_simplified', 'approximate', 'Se conserva solo el tempo inicial; los cambios posteriores se omiten.', allEvents - firstEvents);
    return bpm;
}

function proposeSymbols(measures: Element[], warnings: MidiImportWarning[]) {
    const harmonies = measures.flatMap(harmoniesIn);
    const symbols = measures.map(measure => {
        const items = harmoniesIn(measure);
        if (items.length > 1) addWarning(warnings, 'intra_bar_harmony_simplified', 'approximate', 'Se conserva solo el primer cifrado de cada compás.', items.length - 1);
        const symbol = items[0] && symbolForHarmony(items[0]);
        if (items.length && !symbol) addWarning(warnings, 'harmony_unrecognized', 'omitted', 'Hay cifrados MusicXML cuyo tipo o alteración no se puede representar.', 1);
        return symbol ?? '';
    });
    const inversions = inversionsIn(harmonies);
    if (inversions) addWarning(warnings, 'inversions_omitted', 'omitted', 'Las inversiones no se conservan en el cifrado resultante.', inversions);
    return symbols;
}

function addContentWarnings(measures: Element[], symbols: string[], warnings: MidiImportWarning[]) {
    const notes = countNotes(measures);
    if (notes) addWarning(warnings, 'notes_omitted', 'omitted', 'Las notas, duraciones y voces no se conservan; el cifrado resultante es una propuesta editable.', notes);
    if (notes) addWarning(warnings, 'performance_omitted', 'omitted', 'El formato de cifrado no conserva articulación, dinámica ni detalles de interpretación.', 1);
    const unknownBars = symbols.filter(symbol => !symbol).length;
    if (unknownBars) addWarning(warnings, 'bars_unrecognized', 'omitted', 'Los compases sin armonía reconocida quedan como ??? y se pueden editar.', unknownBars);
    addWarning(warnings, 'style_proposed', 'approximate', 'El acompañamiento es una propuesta editable según la métrica inicial.', 1);
    return unknownBars;
}

export function convertMusicXml(score: MusicXmlScore, fileName: string, partId: string): MidiImportResult {
    try {
        const part = selectedPart(score, partId);
        const warnings: MidiImportWarning[] = [];
        addPartWarning(score, warnings);
        const meter = proposeMeter(part.measures, warnings);
        const bpm = proposeTempo(part.measures, warnings);
        const symbols = proposeSymbols(part.measures, warnings);
        const chart = buildMusicXmlChart(part.measures, symbols, warnings);
        const unknownBars = addContentWarnings(part.measures, symbols, warnings);
        if (!unknownBars) arrange(chart);
        return {
            ok: true,
            draft: {
                title: fileTitle(score, fileName),
                bpm,
                rhythm: meter === '6/8' ? 'zamba' : 'bossa_nova',
                chart,
                shift: 0,
                sourceName: fileName,
                warnings,
            },
        };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'No se pudo convertir el archivo MusicXML.' };
    }
}
