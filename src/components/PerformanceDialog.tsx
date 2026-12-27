import { useState } from 'react';
import {
    Button,
    Collapse,
    Dialog,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Slider,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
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
import {
    DEFAULT_ARRANGEMENT_CUES,
    type ArrangementBreakInterval,
    type ArrangementCues,
} from '../audio/arrangementCues';
import { isDefaultPerformance } from '../state/exercise';
import './performance.css';

type PerformanceValue = PerformanceSettings & { cues?: ArrangementCues };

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

const BREAK_OPTIONS: { value: ArrangementBreakInterval; label: string; ariaLabel: string }[] = [
    { value: 0, label: 'No', ariaLabel: 'No, sin cortes' },
    { value: 4, label: 'Cada 4', ariaLabel: 'Cada 4 compases' },
    { value: 8, label: 'Cada 8', ariaLabel: 'Cada 8 compases' },
];

function isDefaultCues(cues: ArrangementCues | undefined): boolean {
    return !cues || (
        cues.intro === DEFAULT_ARRANGEMENT_CUES.intro &&
        cues.breakEvery === DEFAULT_ARRANGEMENT_CUES.breakEvery &&
        cues.ending === DEFAULT_ARRANGEMENT_CUES.ending
    );
}

interface FraseoSectionProps {
    cues: ArrangementCues;
    active: boolean;
    onChange: (patch: Partial<ArrangementCues>) => void;
}

function FraseoSection({ cues, active, onChange }: FraseoSectionProps) {
    const [expanded, setExpanded] = useState(false);

    return (
        <section className="performance-cues" aria-label="Fraseo">
            <Button
                className="performance-cues-toggle"
                onClick={() => setExpanded(prev => !prev)}
                aria-expanded={expanded}
                aria-controls="performance-cues-panel"
                data-testid="performance-cues-toggle"
            >
                <span className="performance-cues-heading">
                    <span>Fraseo</span>
                    {active && <span className="performance-cues-badge">Activo</span>}
                </span>
                <ExpandMoreIcon
                    aria-hidden="true"
                    className={`performance-cues-chevron${expanded ? ' expanded' : ''}`}
                />
            </Button>
            <Collapse in={expanded} unmountOnExit>
                <div id="performance-cues-panel" className="performance-cues-panel" data-testid="performance-cues-panel">
                    <p className="performance-cues-note" data-testid="performance-cues-note">
                        Opcional. No afecta formas folclóricas ni el clic preciso.
                    </p>
                    <FormControlLabel
                        className="performance-cues-switch"
                        control={
                            <Switch
                                checked={cues.intro}
                                onChange={(_, checked) => onChange({ intro: checked })}
                                slotProps={{ input: { 'aria-label': 'Entrada de un compás solo percusión' } }}
                                data-testid="performance-cues-intro"
                            />
                        }
                        label="Entrada: 1 compás solo percusión"
                    />
                    <div className="performance-control">
                        <Typography variant="body2" sx={{ fontWeight: 600 }} id="performance-breaks-label">
                            Cortes (último pulso)
                        </Typography>
                        <ToggleButtonGroup
                            exclusive
                            value={cues.breakEvery}
                            onChange={(_, next: ArrangementBreakInterval | null) => {
                                if (next !== null) onChange({ breakEvery: next });
                            }}
                            aria-labelledby="performance-breaks-label"
                            className="performance-toggle-group"
                            data-testid="performance-cues-breaks"
                        >
                            {BREAK_OPTIONS.map(option => (
                                <ToggleButton key={option.value} value={option.value} aria-label={option.ariaLabel}>
                                    {option.label}
                                </ToggleButton>
                            ))}
                        </ToggleButtonGroup>
                    </div>
                    <FormControlLabel
                        className="performance-cues-switch"
                        control={
                            <Switch
                                checked={cues.ending}
                                onChange={(_, checked) => onChange({ ending: checked })}
                                slotProps={{ input: { 'aria-label': 'Final solo primer pulso del último compás' } }}
                                data-testid="performance-cues-ending"
                            />
                        }
                        label="Final: solo primer pulso del último compás al terminar vuelta (si se conoce a tiempo)"
                    />
                </div>
            </Collapse>
        </section>
    );
}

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

interface SeedControlProps {
    seed: number | null;
    draft: string | null;
    error: string;
    onChange: (raw: string) => void;
}

function SeedControl({ seed, draft, error, onChange }: SeedControlProps) {
    const displayed = draft ?? formatSeed(seed);
    return (
        <div className="performance-control">
            <div className="performance-seed-row">
                <TextField
                    id="performance-seed-input"
                    label="Semilla reproducible (opcional)"
                    placeholder="Aleatoria"
                    size="small"
                    value={displayed}
                    error={Boolean(error)}
                    helperText={error || 'Vacía elige una nueva al iniciar. Usá 0 a 999999 para repetir la misma banda.'}
                    onChange={e => onChange(e.target.value)}
                    slotProps={{
                        htmlInput: {
                            inputMode: 'numeric',
                            pattern: '[0-9]*',
                            'data-testid': 'performance-seed-input',
                        },
                    }}
                />
                {(seed !== null || draft !== null) && (
                    <Button
                        variant="outlined"
                        onClick={() => onChange('')}
                        data-testid="performance-seed-clear"
                    >
                        Aleatoria
                    </Button>
                )}
            </div>
        </div>
    );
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

    const rawCues = (value as PerformanceValue).cues;
    const cues: ArrangementCues = rawCues ?? DEFAULT_ARRANGEMENT_CUES;
    const hasCustomCues = !isDefaultCues(rawCues);
    const isDefault = isDefaultPerformance(value) && !hasCustomCues;

    const updateCues = (patch: Partial<ArrangementCues>) => {
        const nextCues: ArrangementCues = { ...cues, ...patch };
        if (isDefaultCues(nextCues)) {
            const next = { ...value } as PerformanceValue;
            delete next.cues;
            onChange(next);
            return;
        }
        onChange({ ...value, cues: nextCues });
    };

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

                    <SeedControl
                        seed={value.seed}
                        draft={seedDraft}
                        error={seedError}
                        onChange={handleSeedChange}
                    />

                    <FraseoSection cues={cues} active={hasCustomCues} onChange={updateCues} />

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
