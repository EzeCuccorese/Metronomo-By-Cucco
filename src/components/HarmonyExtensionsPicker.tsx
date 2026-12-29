import { useId, useState } from 'react';
import { Box, Button, Chip, Collapse, Stack } from '@mui/material';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import type { DiatonicExtension } from '../theory/harmonicRhythm';

const ALL_EXTENSIONS: readonly DiatonicExtension[] = [9, 11, 13];
const TOUCH_TARGET_SX = { '@media (pointer: coarse)': { minHeight: 44, minWidth: 44 } };

function toggleExtension(current: readonly DiatonicExtension[], ext: DiatonicExtension): DiatonicExtension[] {
    const next = current.includes(ext) ? current.filter(item => item !== ext) : [...current, ext];
    return ALL_EXTENSIONS.filter(item => next.includes(item));
}

function formatSummary(selected: readonly DiatonicExtension[]): string {
    return selected.length > 0 ? `Tensiones (${selected.join(', ')})` : 'Tensiones';
}

interface HarmonyExtensionsPickerProps {
    selected: readonly DiatonicExtension[];
    onChange: (next: DiatonicExtension[]) => void;
    /** Context name used in aria-labels (e.g. "nuevo acorde" or "ii7"). */
    ariaContext: string;
    /** Optional full-width slot alignment when nested inside a flex-wrap row. */
    inline?: boolean;
}

export default function HarmonyExtensionsPicker({
    selected,
    onChange,
    ariaContext,
    inline = false,
}: HarmonyExtensionsPickerProps) {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const label = formatSummary(selected);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, width: inline ? 'auto' : '100%' }}>
            <Button
                size="small"
                variant={selected.length > 0 ? 'outlined' : 'text'}
                color={selected.length > 0 ? 'primary' : 'inherit'}
                onClick={() => setOpen(prev => !prev)}
                aria-expanded={open}
                aria-controls={panelId}
                aria-label={`${label} de ${ariaContext}`}
                endIcon={open ? <ExpandLessIcon sx={{ fontSize: 16 }} /> : <ExpandMoreIcon sx={{ fontSize: 16 }} />}
                sx={{
                    alignSelf: 'flex-start',
                    textTransform: 'none',
                    px: 1,
                    py: 0.25,
                    fontSize: '0.78rem',
                    color: selected.length > 0 ? 'var(--skin-accent)' : 'text.secondary',
                    borderColor: selected.length > 0 ? 'var(--skin-accent)' : 'divider',
                    ...TOUCH_TARGET_SX,
                }}
            >
                {label}
            </Button>

            <Collapse in={open} unmountOnExit>
                <Stack
                    id={panelId}
                    direction="row"
                    role="group"
                    aria-label={`Opciones de tensiones de ${ariaContext}`}
                    sx={{ flexWrap: 'wrap', gap: 0.75, pt: 0.25 }}
                >
                    {ALL_EXTENSIONS.map(ext => {
                        const active = selected.includes(ext);
                        return (
                            <Chip
                                key={ext}
                                label={`${ext}ª`}
                                size="small"
                                clickable
                                aria-pressed={active}
                                aria-label={`${ext}ª tensión de ${ariaContext}`}
                                color={active ? 'primary' : 'default'}
                                variant={active ? 'filled' : 'outlined'}
                                onClick={() => onChange(toggleExtension(selected, ext))}
                                sx={{
                                    minWidth: 42,
                                    fontWeight: active ? 'bold' : 'normal',
                                    ...TOUCH_TARGET_SX,
                                }}
                            />
                        );
                    })}
                </Stack>
            </Collapse>
        </Box>
    );
}
