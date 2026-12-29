import { useId, useMemo, useState } from 'react';
import { Box, Button, Collapse, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { createVoicedStep, symbolForStep } from '../theory/chordVoicing';
import type { ModeId } from '../theory/harmony';
import { cycleKeys, type CycleDirection, type CycleInterval } from '../theory/harmonyCycles';
import type { DiatonicExtension, HarmonyStep } from '../theory/harmonicRhythm';

const TOUCH_TARGET_SX = { '@media (pointer: coarse)': { minHeight: 44, minWidth: 44 } };
const TOUCH_SELECT_SX = {
    '@media (pointer: coarse)': {
        '& .MuiSelect-select': {
            minHeight: 44,
            display: 'flex',
            alignItems: 'center',
            boxSizing: 'border-box',
            py: 0,
        },
    },
};

const INTERVAL_OPTIONS: readonly { value: CycleInterval; label: string }[] = [
    { value: 7, label: 'Quintas' },
    { value: 4, label: 'Terceras mayores' },
    { value: 3, label: 'Terceras menores' },
];

const DIRECTION_OPTIONS: readonly { value: CycleDirection; label: string }[] = [
    { value: 1, label: 'Ascendente' },
    { value: -1, label: 'Descendente' },
];

export type VoicedCycleStep = Pick<HarmonyStep, 'degree' | 'notes' | 'voicing'>;

interface HarmonyCyclePickerProps {
    rootKey: string;
    mode: ModeId;
    octave: number;
    sevenths: boolean;
    inversion: number;
    leading: boolean;
    extensions: readonly DiatonicExtension[] | undefined;
    onAddCycle: (steps: readonly VoicedCycleStep[]) => void;
}

export default function HarmonyCyclePicker({
    rootKey,
    mode,
    octave,
    sevenths,
    inversion,
    leading,
    extensions,
    onAddCycle,
}: HarmonyCyclePickerProps) {
    const [open, setOpen] = useState(false);
    const [interval, setInterval] = useState<CycleInterval>(7);
    const [direction, setDirection] = useState<CycleDirection>(1);
    const panelId = useId();
    const intervalLabelId = useId();
    const directionLabelId = useId();

    const preview = useMemo(
        () => cycleKeys(rootKey, interval, direction).map(key => {
            const voiced = createVoicedStep(
                key,
                mode,
                0,
                octave,
                sevenths,
                inversion,
                leading,
                { extensions },
            );
            return {
                key,
                voiced,
                symbol: symbolForStep({ ...voiced, durationUnits: 2 }),
            };
        }),
        [rootKey, interval, direction, mode, octave, sevenths, inversion, leading, extensions],
    );

    const handleAdd = () => {
        onAddCycle(preview.map(item => item.voiced));
    };

    return (
        <Box sx={{ mb: 2 }}>
            <Button
                size="small"
                variant="text"
                color="inherit"
                onClick={() => setOpen(prev => !prev)}
                aria-expanded={open}
                aria-controls={panelId}
                aria-label="Ciclos de tonalidades"
                endIcon={open ? <ExpandLessIcon sx={{ fontSize: 16 }} /> : <ExpandMoreIcon sx={{ fontSize: 16 }} />}
                sx={{
                    textTransform: 'none',
                    px: 1,
                    py: 0.25,
                    fontSize: '0.78rem',
                    color: 'text.secondary',
                    ...TOUCH_TARGET_SX,
                }}
            >
                Ciclos de tonalidades
            </Button>

            <Collapse in={open} unmountOnExit>
                <Box
                    id={panelId}
                    role="region"
                    aria-label="Configurar ciclo de tonalidades"
                    sx={{
                        mt: 1,
                        p: 1.25,
                        borderRadius: 1,
                        bgcolor: 'background.paper',
                        border: '1px solid',
                        borderColor: 'divider',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1.25,
                    }}
                >
                    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                        <FormControl size="small" sx={{ minWidth: 152, flex: '1 1 140px', ...TOUCH_SELECT_SX }}>
                            <InputLabel id={intervalLabelId}>Intervalo</InputLabel>
                            <Select
                                labelId={intervalLabelId}
                                label="Intervalo"
                                value={interval}
                                onChange={(e) => setInterval(Number(e.target.value) as CycleInterval)}
                            >
                                {INTERVAL_OPTIONS.map(opt => (
                                    <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                                ))}
                            </Select>
                        </FormControl>

                        <FormControl size="small" sx={{ minWidth: 132, flex: '1 1 120px', ...TOUCH_SELECT_SX }}>
                            <InputLabel id={directionLabelId}>Dirección</InputLabel>
                            <Select
                                labelId={directionLabelId}
                                label="Dirección"
                                value={direction}
                                onChange={(e) => setDirection(Number(e.target.value) as CycleDirection)}
                            >
                                {DIRECTION_OPTIONS.map(opt => (
                                    <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Stack>

                    <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.35 }}>
                        Tónicas de cada tonalidad (1 compás por paso). Independiente de Función.
                    </Typography>

                    <Typography
                        variant="caption"
                        data-testid="harmony-cycle-preview"
                        sx={{
                            color: 'var(--skin-accent)',
                            fontFamily: '"Share Tech Mono", monospace',
                            wordBreak: 'break-word',
                            lineHeight: 1.4,
                        }}
                    >
                        {preview.map(item => item.symbol).join(' → ')}
                    </Typography>

                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon sx={{ fontSize: 16 }} />}
                        onClick={handleAdd}
                        disabled={preview.length === 0}
                        aria-label={`Agregar ciclo de ${preview.length} acordes`}
                        sx={{ alignSelf: 'flex-start', textTransform: 'none', ...TOUCH_TARGET_SX }}
                    >
                        Agregar ciclo ({preview.length})
                    </Button>
                </Box>
            </Collapse>
        </Box>
    );
}
