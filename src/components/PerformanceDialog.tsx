import { useState } from 'react';
import {
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
    Slider,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import {
    DEFAULT_PERFORMANCE,
    PERFORMANCE_HUMANIZE_MAX_MS,
    PERFORMANCE_SEED_MAX,
    PERFORMANCE_SEED_MIN,
    PERFORMANCE_VARIATION_MAX,
    type PerformanceArticulation,
    type PerformanceDensity,
    type PerformanceSettings,
} from '../audio/performanceSettings';
import { isDefaultPerformance } from '../state/exercise';
import './performance.css';

interface PerformanceDialogProps {
    value: PerformanceSettings;
    onChange: (next: PerformanceSettings) => void;
}

const DENSITY_OPTIONS: { value: PerformanceDensity; label: string }[] = [
    { value: 'light', label: 'Liviana' },
    { value: 'normal', label: 'Normal' },
    { value: 'full', label: 'Completa' },
];

const ARTICULATION_OPTIONS: { value: PerformanceArticulation; label: string }[] = [
    { value: 'short', label: 'Corta' },
    { value: 'normal', label: 'Normal' },
    { value: 'long', label: 'Larga' },
];

const SEED_ERROR = `Ingresá un entero entre ${PERFORMANCE_SEED_MIN} y ${PERFORMANCE_SEED_MAX} o dejalo vacío.`;

function formatSeed(seed: number | null): string {
    return seed === null ? '' : String(seed);
}

/** Formats the total humanization window as the ±half offset actually applied by the engine. */
function formatHumanizeOffset(windowMs: number): string {
    if (windowMs === 0) return '0 ms';
    const half = windowMs / 2;
    const formatted = Number.isInteger(half) ? String(half) : half.toFixed(1).replace('.', ',');
    return `±${formatted} ms`;
}

/**
 * Accessible dialog for reproducible band performance settings (humanization,
 * variation, density, articulation and optional seed). The metronome click
 * always keeps its exact timing.
 *
 * (ES) Diálogo accesible para la interpretación reproducible de la banda.
 */
export function PerformanceDialog({ value, onChange }: PerformanceDialogProps) {
    const [open, setOpen] = useState(false);
    const [seedDraft, setSeedDraft] = useState<string | null>(null);
    const [seedError, setSeedError] = useState('');

    const displayedSeed = seedDraft ?? formatSeed(value.seed);
    const isDefault = isDefaultPerformance(value);

    const handleOpen = () => {
        setSeedDraft(null);
        setSeedError('');
        setOpen(true);
    };

    const handleClose = () => {
        setSeedDraft(null);
        setSeedError('');
        setOpen(false);
    };

    const handleSeedChange = (raw: string) => {
        const trimmed = raw.trim();
        if (trimmed === '') {
            setSeedDraft(null);
            setSeedError('');
            onChange({ ...value, seed: null });
            return;
        }
        if (!/^\d+$/.test(trimmed)) {
            setSeedDraft(raw);
            setSeedError(SEED_ERROR);
            return;
        }
        const parsed = Number(trimmed);
        if (!Number.isInteger(parsed) || parsed < PERFORMANCE_SEED_MIN || parsed > PERFORMANCE_SEED_MAX) {
            setSeedDraft(raw);
            setSeedError(SEED_ERROR);
            return;
        }
        setSeedDraft(null);
        setSeedError('');
        onChange({ ...value, seed: parsed });
    };

    const handleReset = () => {
        setSeedDraft(null);
        setSeedError('');
        onChange({ ...DEFAULT_PERFORMANCE });
    };

    return (
        <>
            <Button
                onClick={handleOpen}
                aria-haspopup="dialog"
                data-testid="performance-trigger"
            >
                Interpretación
            </Button>
            <Dialog
                open={open}
                onClose={handleClose}
                className="practice-dialog performance-dialog"
                fullWidth
                maxWidth="xs"
                aria-labelledby="performance-dialog-heading"
                data-testid="performance-dialog"
            >
                <div className="desk-row performance-header">
                    <DialogTitle id="performance-dialog-heading">Interpretación</DialogTitle>
                    <Button onClick={handleClose}>Cerrar</Button>
                </div>
                <DialogContent>
                    <p className="performance-note" data-testid="performance-click-note">
                        El clic preciso del metrónomo mantiene siempre su instante exacto. Estos ajustes se aplican solo a la banda (percusión y acompañamientos).
                    </p>

                    <div className="performance-grid">
                        <div className="performance-control">
                            <div className="performance-label-row">
                                <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
                                    Humanización
                                </Typography>
                                <span className="performance-value" data-testid="performance-humanize-value">
                                    {formatHumanizeOffset(value.humanizeMs)}
                                </span>
                            </div>
                            <Slider
                                value={value.humanizeMs}
                                min={0}
                                max={PERFORMANCE_HUMANIZE_MAX_MS}
                                step={1}
                                valueLabelDisplay="auto"
                                valueLabelFormat={formatHumanizeOffset}
                                getAriaValueText={formatHumanizeOffset}
                                aria-label="Humanización en milisegundos"
                                data-testid="performance-humanize-slider"
                                onChange={(_, next) => {
                                    if (typeof next === 'number' && Number.isFinite(next)) {
                                        onChange({ ...value, humanizeMs: next });
                                    }
                                }}
                            />
                        </div>

                        <div className="performance-control">
                            <div className="performance-label-row">
                                <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
                                    Intensidad de variación
                                </Typography>
                                <span className="performance-value" data-testid="performance-variation-value">
                                    {value.variation} %
                                </span>
                            </div>
                            <Slider
                                value={value.variation}
                                min={0}
                                max={PERFORMANCE_VARIATION_MAX}
                                step={5}
                                valueLabelDisplay="auto"
                                valueLabelFormat={(v) => `${v} %`}
                                aria-label="Intensidad de variación"
                                data-testid="performance-variation-slider"
                                onChange={(_, next) => {
                                    if (typeof next === 'number' && Number.isFinite(next)) {
                                        onChange({ ...value, variation: next });
                                    }
                                }}
                            />
                        </div>

                        <div className="performance-control">
                            <Typography variant="body2" sx={{ fontWeight: 600 }} id="performance-density-label">
                                Densidad de acompañamiento
                            </Typography>
                            <ToggleButtonGroup
                                exclusive
                                value={value.density}
                                onChange={(_, next: PerformanceDensity | null) => {
                                    if (next !== null) onChange({ ...value, density: next });
                                }}
                                aria-labelledby="performance-density-label"
                                className="performance-toggle-group"
                                data-testid="performance-density"
                            >
                                {DENSITY_OPTIONS.map(option => (
                                    <ToggleButton key={option.value} value={option.value} aria-label={option.label}>
                                        {option.label}
                                    </ToggleButton>
                                ))}
                            </ToggleButtonGroup>
                        </div>

                        <div className="performance-control">
                            <Typography variant="body2" sx={{ fontWeight: 600 }} id="performance-articulation-label">
                                Articulación de acompañamiento
                            </Typography>
                            <ToggleButtonGroup
                                exclusive
                                value={value.articulation}
                                onChange={(_, next: PerformanceArticulation | null) => {
                                    if (next !== null) onChange({ ...value, articulation: next });
                                }}
                                aria-labelledby="performance-articulation-label"
                                className="performance-toggle-group"
                                data-testid="performance-articulation"
                            >
                                {ARTICULATION_OPTIONS.map(option => (
                                    <ToggleButton key={option.value} value={option.value} aria-label={option.label}>
                                        {option.label}
                                    </ToggleButton>
                                ))}
                            </ToggleButtonGroup>
                        </div>
                    </div>

                    <div className="performance-control">
                        <div className="performance-seed-row">
                            <TextField
                                id="performance-seed-input"
                                label="Semilla reproducible (opcional)"
                                placeholder="Aleatoria"
                                size="small"
                                value={displayedSeed}
                                error={Boolean(seedError)}
                                helperText={seedError || 'Vacía elige una nueva al iniciar. Usá 0 a 999999 para repetir la misma banda.'}
                                onChange={e => handleSeedChange(e.target.value)}
                                slotProps={{
                                    htmlInput: {
                                        inputMode: 'numeric',
                                        pattern: '[0-9]*',
                                        'data-testid': 'performance-seed-input',
                                    },
                                }}
                            />
                            {(value.seed !== null || seedDraft !== null) && (
                                <Button
                                    variant="outlined"
                                    onClick={() => handleSeedChange('')}
                                    data-testid="performance-seed-clear"
                                >
                                    Aleatoria
                                </Button>
                            )}
                        </div>
                    </div>

                    <div className="performance-actions">
                        <Button
                            variant="outlined"
                            onClick={handleReset}
                            disabled={isDefault && !seedError && seedDraft === null}
                            data-testid="performance-reset"
                        >
                            Restaurar valores
                        </Button>
                        <Button variant="contained" onClick={handleClose}>
                            Listo
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
