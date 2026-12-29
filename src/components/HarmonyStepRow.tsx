import { Box, Button, MenuItem, Select, Stack, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import type { ChordStep } from '../hooks/useHarmonySettings';
import { symbolForStep } from '../theory/chordVoicing';
import { pulseCount, type DiatonicExtension } from '../theory/harmonicRhythm';
import HarmonyExtensionsPicker from './HarmonyExtensionsPicker';

const COMPACT_INVERSION_LABELS = ['Fund.', '1ª inv.', '2ª inv.', '3ª inv.'] as const;
const STEP_TOUCH_SELECT_SX = {
    '@media (pointer: coarse)': {
        '& .MuiSelect-select.MuiInputBase-input': {
            minHeight: 44,
            display: 'flex',
            alignItems: 'center',
            boxSizing: 'border-box',
            py: 0,
        },
    },
};

const stepDurationValue = (step: ChordStep, beats: number): number =>
    step.pulses || step.durationUnits === 1 ? -pulseCount(step, beats) : step.durationUnits;

const stepRowSx = (active: boolean) => ({
    p: 1,
    borderRadius: 1,
    bgcolor: active ? 'rgba(var(--skin-accent-rgb), 0.15)' : 'background.paper',
    border: active ? '1px solid var(--skin-accent)' : '1px solid transparent',
    boxShadow: active ? '0 0 10px rgba(var(--skin-accent-rgb), 0.2)' : 'none',
    transition: 'all 0.2s ease-in-out',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 1,
});

interface HarmonyStepRowProps {
    step: ChordStep;
    index: number;
    beats: number;
    active: boolean;
    onInversionChange: (id: string, inversion: number) => void;
    onExtensionsChange: (id: string, extensions: readonly DiatonicExtension[]) => void;
    onDurationChange: (id: string, units: number) => void;
    onRemove: (id: string) => void;
}

export default function HarmonyStepRow({
    step,
    index,
    beats,
    active,
    onInversionChange,
    onExtensionsChange,
    onDurationChange,
    onRemove,
}: HarmonyStepRowProps) {
    const voicing = step.voicing;
    const maxInversion = voicing?.sevenths ? 3 : 2;
    const durationValue = stepDurationValue(step, beats);

    return (
        <Box
            data-testid="harmony-step"
            data-active={active}
            sx={stepRowSx(active)}
        >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0, flex: '1 1 160px' }}>
                <Box
                    sx={{
                        width: 24,
                        height: 24,
                        flexShrink: 0,
                        borderRadius: '50%',
                        bgcolor: 'secondary.main',
                        color: 'white',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.8rem',
                        fontWeight: 'bold',
                    }}
                >
                    {index + 1}
                </Box>
                <Typography variant="body1" sx={{ fontWeight: 'bold', flexShrink: 0 }}>
                    {step.degree}
                </Typography>
                <Typography variant="body2" data-testid="harmony-symbol" sx={{ color: 'var(--skin-accent)', flexShrink: 0 }}>
                    {symbolForStep(step)}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {step.notes.join(', ')}
                </Typography>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                {voicing && (
                    <Select
                        size="small"
                        variant="standard"
                        value={Math.min(voicing.inversion, maxInversion)}
                        onChange={(e) => onInversionChange(step.id, Number(e.target.value))}
                        slotProps={{ input: { 'aria-label': `Inversión de ${step.degree}` } }}
                        sx={{ minWidth: 78, ...STEP_TOUCH_SELECT_SX }}
                    >
                        {COMPACT_INVERSION_LABELS.slice(0, maxInversion + 1).map((label, inv) => (
                            <MenuItem key={inv} value={inv}>{label}</MenuItem>
                        ))}
                    </Select>
                )}

                <Select
                    size="small"
                    variant="standard"
                    value={durationValue}
                    onChange={(e) => onDurationChange(step.id, Number(e.target.value))}
                    slotProps={{ input: { 'aria-label': `Duración de ${step.degree}` } }}
                    sx={{
                        minWidth: 126,
                        '& .MuiSelect-select': { textOverflow: 'clip' },
                        ...STEP_TOUCH_SELECT_SX,
                    }}
                >
                    {Array.from({ length: Math.max(beats - 1, step.pulses ?? 0) }, (_, idx) => (
                        <MenuItem key={idx} value={-(idx + 1)}>{idx + 1} {idx ? 'pulsos' : 'pulso'}</MenuItem>
                    ))}
                    <MenuItem value={2}>1 Compás</MenuItem>
                    <MenuItem value={4}>2 Compases</MenuItem>
                    <MenuItem value={8}>4 Compases</MenuItem>
                </Select>

                <Button
                    size="small"
                    sx={{
                        minWidth: 30,
                        p: 0.5,
                        color: 'error.main',
                        '@media (pointer: coarse)': { minWidth: 44, minHeight: 44 },
                    }}
                    onClick={() => onRemove(step.id)}
                    aria-label={`Quitar ${step.degree}`}
                >
                    <DeleteIcon sx={{ fontSize: 16 }} />
                </Button>
            </Stack>

            {voicing?.sevenths && (
                <Box sx={{ flexBasis: '100%', minWidth: 0 }}>
                    <HarmonyExtensionsPicker
                        selected={voicing.extensions ?? []}
                        onChange={(next) => onExtensionsChange(step.id, next)}
                        ariaContext={step.degree}
                    />
                </Box>
            )}
        </Box>
    );
}
