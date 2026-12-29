import { useMemo, useState } from 'react';
import { Box, Button, Collapse, FormControl, MenuItem, Select, Stack, Typography } from '@mui/material';
import { arrange } from '../theory/setlist';

type SongFormRole = 'intro' | 'primera' | 'segunda' | 'coda';

const roleLabels: Record<SongFormRole, string> = {
    intro: 'Intro',
    primera: 'Primera',
    segunda: 'Segunda',
    coda: 'Coda',
};

type ChartSection = { name: string; role: SongFormRole | ''; lineIndex: number };

function chartSections(chart: string): ChartSection[] {
    return chart.split(/\n+/).flatMap((line, lineIndex) => {
        const fields = line.split('|').map(field => field.trim());
        const name = fields[0] ?? '';
        const role = fields[3] as SongFormRole | undefined;
        if (!name || fields.length > 4 || (role && !(role in roleLabels))) return [];
        return [{ name, role: role ?? '', lineIndex }];
    });
}

export function SongFormFields({ chart, shift, onChange }: {
    chart: string;
    shift: number;
    onChange: (chart: string) => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const sections = useMemo(() => chartSections(chart), [chart]);
    let preview: string[] = [];
    let previewError = '';
    if (chart.trim()) {
        try {
            const { parts, visits } = arrange(chart, shift);
            const groups: Array<{ partIndex: number; name: string; pass: number; count: number }> = [];
            visits.forEach(visit => {
                const name = parts[visit.partIndex]?.name ?? `Compás ${visit.sourceBar}`;
                const last = groups[groups.length - 1];
                if (last && last.partIndex === visit.partIndex && last.pass === visit.pass) last.count += 1;
                else groups.push({ partIndex: visit.partIndex, name, pass: visit.pass, count: 1 });
            });
            preview = groups.map(group => `${group.name} · pasada ${group.pass}${group.count > 1 ? ` × ${group.count}` : ''}`);
        } catch (error) {
            previewError = error instanceof Error ? error.message : 'No se pudo previsualizar la forma.';
        }
    }

    const setRole = (section: ChartSection, nextRole: string) => {
        const lines = chart.split(/\n+/);
        const fields = (lines[section.lineIndex] ?? '').split('|').map(field => field.trim());
        while (fields.length < 3) fields.push('1');
        if (nextRole) fields[3] = nextRole;
        else fields.length = Math.min(fields.length, 3);
        lines[section.lineIndex] = fields.join(' | ');
        onChange(lines.join('\n'));
    };

    return <Box component="section" aria-label="Forma del tema" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 1, minWidth: 0 }}>
        <Button fullWidth aria-expanded={expanded} onClick={() => setExpanded(value => !value)} sx={{ minHeight: 48, justifyContent: 'flex-start', px: 0, textTransform: 'none' }}>
            <Typography sx={{ fontWeight: 700 }}>Forma del tema (opcional)</Typography>
        </Button>
        <Collapse in={expanded} unmountOnExit>
            <Stack spacing={1.5} sx={{ pb: 1.5, minWidth: 0 }}>
                <Typography variant="body2">
                    Cuando una sección normal de 2 vueltas va seguida por Primera y Segunda, se toca: cuerpo (vuelta 1), primera casilla, cuerpo (vuelta 2), segunda casilla. Intro va al inicio y coda al final; cada sección con rol se toca una vez.
                </Typography>
                {sections.length === 0
                    ? <Typography variant="body2">Escribí primero las secciones en el cifrado.</Typography>
                    : <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, minWidth: 0 }}>
                        {sections.map(section => <Box key={`${section.lineIndex}-${section.name}`} sx={{ minWidth: 0 }}>
                            <Typography component="label" variant="body2" sx={{ display: 'block', mb: 0.5 }}>{section.name}</Typography>
                            <FormControl fullWidth size="small" sx={{ minWidth: 0 }}>
                                <Select aria-label={`Rol de ${section.name}`} value={section.role} displayEmpty onChange={event => setRole(section, event.target.value)} sx={{ minHeight: 48, minWidth: 0 }}>
                                    <MenuItem value="" sx={{ minHeight: 44 }}>Sin rol</MenuItem>
                                    <MenuItem value="intro" sx={{ minHeight: 44 }}>Intro</MenuItem>
                                    <MenuItem value="primera" sx={{ minHeight: 44 }}>Primera casilla</MenuItem>
                                    <MenuItem value="segunda" sx={{ minHeight: 44 }}>Segunda casilla</MenuItem>
                                    <MenuItem value="coda" sx={{ minHeight: 44 }}>Coda</MenuItem>
                                </Select>
                            </FormControl>
                        </Box>)}
                    </Box>}
                <Box component="section" role="region" aria-label="Vista previa del recorrido" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Typography variant="subtitle2">Recorrido</Typography>
                    {previewError
                        ? <Typography role="alert" color="error">{previewError} Corregí el cifrado o las vueltas para actualizar la vista previa.</Typography>
                        : preview.length > 0
                            ? <Typography aria-live="polite" variant="body2">{preview.join(' → ')}</Typography>
                            : <Typography aria-live="polite" variant="body2">La vista previa aparece cuando el cifrado esté completo.</Typography>}
                </Box>
            </Stack>
        </Collapse>
    </Box>;
}
