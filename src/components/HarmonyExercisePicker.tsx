import { useId, useMemo, useState } from 'react';
import {
    Box,
    Button,
    Chip,
    Collapse,
    FormControlLabel,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CasinoIcon from '@mui/icons-material/Casino';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { createVoicedStep, symbolForStep } from '../theory/chordVoicing';
import { buildDiatonicChordModel, type ModeId } from '../theory/harmony';
import { generateHarmonyExercise } from '../theory/harmonyExercise';
import type { DiatonicExtension } from '../theory/harmonicRhythm';
import type { VoicedCycleStep } from './HarmonyCyclePicker';

const ALL_DEGREES = [0, 1, 2, 3, 4, 5, 6] as const;
const TOUCH_TARGET_SX = { '@media (pointer: coarse)': { minHeight: 44, minWidth: 44 } };
const DEFAULT_SEED = 42;
const DEFAULT_LENGTH = 4;

function toggleDegree(current: readonly number[], deg: number): number[] {
    const next = current.includes(deg)
        ? current.filter(item => item !== deg)
        : [...current, deg];
    return ALL_DEGREES.filter(item => next.includes(item));
}

function parseIntOrNaN(raw: string): number {
    const trimmed = raw.trim();
    if (!trimmed) return Number.NaN;
    return Number(trimmed);
}

interface ExerciseControlsProps {
    seedInput: string;
    onSeedChange: (val: string) => void;
    onReroll: () => void;
    lengthInput: string;
    onLengthChange: (val: string) => void;
    avoidRepeats: boolean;
    onAvoidRepeatsChange: (val: boolean) => void;
}

function ExerciseControlsRow({
    seedInput,
    onSeedChange,
    onReroll,
    lengthInput,
    onLengthChange,
    avoidRepeats,
    onAvoidRepeatsChange,
}: ExerciseControlsProps) {
    return (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <TextField
                size="small"
                label="Semilla"
                type="number"
                value={seedInput}
                onChange={(e) => onSeedChange(e.target.value)}
                sx={{ width: 112, '& input': { minHeight: 20 } }}
            />
            <Button
                size="small"
                variant="outlined"
                startIcon={<CasinoIcon sx={{ fontSize: 16 }} />}
                onClick={onReroll}
                aria-label="Nueva semilla"
                sx={{ textTransform: 'none', ...TOUCH_TARGET_SX }}
            >
                Nueva semilla
            </Button>
            <TextField
                size="small"
                label="Longitud"
                type="number"
                slotProps={{ htmlInput: { min: 1, max: 16 } }}
                value={lengthInput}
                onChange={(e) => onLengthChange(e.target.value)}
                sx={{ width: 92, '& input': { minHeight: 20 } }}
            />
            <FormControlLabel
                sx={{ m: 0, '@media (pointer: coarse)': { minHeight: 44, minWidth: 44, pr: 0.5 } }}
                control={(
                    <Switch
                        size="small"
                        checked={avoidRepeats}
                        onChange={(e) => onAvoidRepeatsChange(e.target.checked)}
                    />
                )}
                label={<Typography variant="body2">Evitar repetidos</Typography>}
            />
        </Stack>
    );
}

interface HarmonyExercisePickerProps {
    rootKey: string;
    mode: ModeId;
    octave: number;
    sevenths: boolean;
    inversion: number;
    leading: boolean;
    extensions: readonly DiatonicExtension[] | undefined;
    onAddSteps: (steps: readonly VoicedCycleStep[]) => void;
}

export default function HarmonyExercisePicker({
    rootKey,
    mode,
    octave,
    sevenths,
    inversion,
    leading,
    extensions,
    onAddSteps,
}: HarmonyExercisePickerProps) {
    const [open, setOpen] = useState(false);
    const [seedInput, setSeedInput] = useState(String(DEFAULT_SEED));
    const [lengthInput, setLengthInput] = useState(String(DEFAULT_LENGTH));
    const [allowedDegrees, setAllowedDegrees] = useState<readonly number[]>(ALL_DEGREES);
    const [avoidRepeats, setAvoidRepeats] = useState(true);
    const panelId = useId();

    const degreeLabels = useMemo(
        () => ALL_DEGREES.map(deg =>
            buildDiatonicChordModel(rootKey, mode, deg, octave, { sevenths }).degree),
        [rootKey, mode, octave, sevenths],
    );

    const seed = parseIntOrNaN(seedInput);
    const length = parseIntOrNaN(lengthInput);

    const result = useMemo(
        () => generateHarmonyExercise({
            seed: Number.isFinite(seed) ? seed : 0,
            length,
            allowedDegrees,
            avoidRepeats,
        }),
        [seed, length, allowedDegrees, avoidRepeats],
    );

    const preview = useMemo(() => {
        if (!result.ok) return [];
        return result.degrees.map(deg => {
            const voiced = createVoicedStep(
                rootKey,
                mode,
                deg,
                octave,
                sevenths,
                inversion,
                leading,
                { extensions },
            );
            return {
                degree: voiced.degree,
                voiced,
                symbol: symbolForStep({ ...voiced, durationUnits: 2 }),
            };
        });
    }, [result, rootKey, mode, octave, sevenths, inversion, leading, extensions]);

    const handleReroll = () => {
        const nextSeed = Math.floor(Math.random() * 1_000_000);
        setSeedInput(String(nextSeed));
    };

    const handleAdd = () => {
        if (!result.ok || preview.length === 0) return;
        onAddSteps(preview.map(item => item.voiced));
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
                aria-label="Ejercicio aleatorio"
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
                Ejercicio aleatorio
            </Button>

            <Collapse in={open} unmountOnExit>
                <Box
                    id={panelId}
                    role="region"
                    aria-label="Configurar ejercicio aleatorio"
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
                    <ExerciseControlsRow
                        seedInput={seedInput}
                        onSeedChange={setSeedInput}
                        onReroll={handleReroll}
                        lengthInput={lengthInput}
                        onLengthChange={setLengthInput}
                        avoidRepeats={avoidRepeats}
                        onAvoidRepeatsChange={setAvoidRepeats}
                    />

                    <Stack
                        direction="row"
                        role="group"
                        aria-label="Grados permitidos"
                        sx={{ flexWrap: 'wrap', gap: 0.75 }}
                    >
                        {ALL_DEGREES.map(deg => {
                            const active = allowedDegrees.includes(deg);
                            const label = degreeLabels[deg];
                            return (
                                <Chip
                                    key={deg}
                                    label={label}
                                    size="small"
                                    clickable
                                    aria-pressed={active}
                                    aria-label={`Permitir grado ${label}`}
                                    color={active ? 'primary' : 'default'}
                                    variant={active ? 'filled' : 'outlined'}
                                    onClick={() => setAllowedDegrees(prev => toggleDegree(prev, deg))}
                                    sx={{
                                        minWidth: 42,
                                        fontWeight: active ? 'bold' : 'normal',
                                        ...TOUCH_TARGET_SX,
                                    }}
                                />
                            );
                        })}
                    </Stack>

                    <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.35 }}>
                        Grados diatónicos del modo actual (1 compás por paso). Independiente de Función.
                    </Typography>

                    {!result.ok ? (
                        <Typography
                            variant="caption"
                            role="alert"
                            data-testid="harmony-exercise-error"
                            sx={{ color: 'error.main', lineHeight: 1.35 }}
                        >
                            {result.message}
                        </Typography>
                    ) : (
                        <Typography
                            variant="caption"
                            data-testid="harmony-exercise-preview"
                            sx={{
                                color: 'var(--skin-accent)',
                                fontFamily: '"Share Tech Mono", monospace',
                                wordBreak: 'break-word',
                                lineHeight: 1.4,
                            }}
                        >
                            {preview.map(item => `${item.degree} (${item.symbol})`).join(' → ')}
                        </Typography>
                    )}

                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon sx={{ fontSize: 16 }} />}
                        onClick={handleAdd}
                        disabled={!result.ok || preview.length === 0}
                        aria-label={`Agregar ejercicio de ${preview.length} acordes`}
                        sx={{ alignSelf: 'flex-start', textTransform: 'none', ...TOUCH_TARGET_SX }}
                    >
                        Agregar ejercicio ({preview.length})
                    </Button>
                </Box>
            </Collapse>
        </Box>
    );
}
