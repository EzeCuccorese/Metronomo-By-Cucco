import { Alert, Stack, TextField } from '@mui/material';
import type { MidiImportDraft } from '../theory/midiImport';

export function ImportDraftFields({ draft, onChange }: { draft: MidiImportDraft; onChange: (changes: Partial<MidiImportDraft>) => void }) {
    const hasProposedStyleWarning = draft.warnings.some(warning => warning.code === 'style_proposed');
    return <>
        {!hasProposedStyleWarning && <Alert severity="info">El ritmo elegido es una propuesta de acompañamiento y puede diferir del original.</Alert>}
        {draft.warnings.length > 0 && <small>El número entre paréntesis indica cuántos elementos se omitieron o aproximaron.</small>}
        {draft.warnings.map((warning, index) => <Alert key={`${warning.code}-${index}`} severity={warning.severity === 'omitted' ? 'warning' : 'info'}>
            {warning.message}{warning.count > 1 ? ` (${warning.count})` : ''}
        </Alert>)}
        <TextField label="Título" value={draft.title} onChange={event => onChange({ title: event.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }}/>
        <Stack direction="row" spacing={1}>
            <TextField sx={{ flex: 1, minWidth: 0 }} label="BPM" type="number" slotProps={{ htmlInput: { min: 30, max: 300, step: 1 } }} value={draft.bpm} onChange={event => onChange({ bpm: Number(event.target.value) })}/>
            <select aria-label="Ritmo de acompañamiento" value={draft.rhythm} style={{ flex: 1, minWidth: 0 }} onChange={event => onChange({ rhythm: event.target.value as MidiImportDraft['rhythm'] })}>
                <option value="zamba">Zamba</option><option value="bossa_nova">Bossa nova</option>
            </select>
        </Stack>
        <TextField label="Cifrado" multiline minRows={3} value={draft.chart} onChange={event => onChange({ chart: event.target.value })}
            helperText={draft.chart.trim() ? 'Revisá el cifrado antes de agregar el tema.' : 'No se reconocieron compases: escribí el cifrado manualmente para continuar.'}/>
    </>;
}
