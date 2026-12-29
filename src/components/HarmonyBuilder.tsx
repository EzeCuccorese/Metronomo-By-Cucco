import { useCallback, useMemo, useState } from 'react';
import { Box, Typography, Select, MenuItem, Stack, Slider, FormControl, FormControlLabel, InputLabel, Button, Divider, Chip, Switch } from '@mui/material';
import ReplayIcon from '@mui/icons-material/Replay';
import type { AccompanimentStyle } from '../audio/PolyphonicSynth';
import { useHarmonySettings, STYLES, OCTAVES, type ChordStep } from '../hooks/useHarmonySettings';
import { usePlayback } from '../state/PlaybackContext';
import { canApplyDominant, KEYS, MODES } from '../theory/harmony';
import { createVoicedStep, symbolForStep } from '../theory/chordVoicing';
import { getGroupCount, isCompoundMeter, type TimeSignature } from '../rhythms/meter';
import {
    harmonyGrid,
    pulseCount,
    type AppliedDominant,
    type AppliedDominantKind,
    type DiatonicExtension,
} from '../theory/harmonicRhythm';
import HarmonyStepRow from './HarmonyStepRow';
import HarmonyExtensionsPicker from './HarmonyExtensionsPicker';

type HarmonicFunctionChoice = 'diatonic' | AppliedDominantKind;

const INVERSION_LABELS = ['Fundamental', '1ª inv.', '2ª inv.', '3ª inv.'] as const;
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

interface HarmonyBuilderProps {
    meter?: TimeSignature;
    grouping?: readonly number[];
    isPlaying?: boolean;
}

export default function HarmonyBuilder({ isPlaying = false, meter = [4, 4], grouping }: HarmonyBuilderProps) {
    const { settings, setRootKey, setMode, setOctave, setVolume, setStyle, setSevenths, setSequence } = useHarmonySettings();
    const { rootKey, mode, octave, volume, style, sevenths, sequence } = settings;
    const [inversion, setInversion] = useState(0);
    const [leading, setLeading] = useState(false);
    const [extensions, setExtensions] = useState<readonly DiatonicExtension[]>([]);
    const [dominantMode, setDominantMode] = useState<HarmonicFunctionChoice>('diatonic');
    const chordIndex = usePlayback(s => s.chordIndex);
    const activeSlot = isPlaying ? chordIndex : -1;
    const maxInversion = sevenths ? 3 : 2;
    const effectiveInversion = Math.min(inversion, maxInversion);
    const effectiveExtensions = sevenths && extensions.length > 0 ? extensions : undefined;
    const effectiveDominantMode: HarmonicFunctionChoice = sevenths ? dominantMode : 'diatonic';

    // The progression, style and volume reach the audio engine through `useHarmonySync` (in App),
    // so the sound does not depend on this card being on screen.

    const availableDegrees = useMemo(
        () => [0, 1, 2, 3, 4, 5, 6]
            .filter(index => effectiveDominantMode === 'diatonic' || canApplyDominant(rootKey, mode, index))
            .map(index => {
                const applied: AppliedDominant | undefined = effectiveDominantMode === 'diatonic'
                    ? undefined
                    : { kind: effectiveDominantMode, targetDegreeIndex: index };
                const voiced = createVoicedStep(
                    rootKey,
                    mode,
                    index,
                    octave,
                    sevenths,
                    effectiveInversion,
                    leading,
                    { extensions: effectiveExtensions, applied },
                );
                return {
                    index,
                    voiced,
                    symbol: symbolForStep({ ...voiced, durationUnits: 2 }),
                };
            }),
        [rootKey, mode, octave, sevenths, effectiveInversion, leading, effectiveExtensions, effectiveDominantMode],
    );

    const addChord = useCallback((degreeIndex: number) => {
        const entry = availableDegrees.find(d => d.index === degreeIndex);
        if (!entry) return;
        const { degree, notes, voicing } = entry.voiced;
        const newChord: ChordStep = {
            id: Math.random().toString(36).slice(2, 11),
            degree,
            durationUnits: 2, // Default to 1 Bar (2 half-bars)
            notes,
            voicing,
        };
        setSequence(prev => [...prev, newChord]);
    }, [availableDegrees, setSequence]);

    const changeInversion = useCallback((id: string, nextInversion: number) => {
        setSequence(prev => prev.map(c => {
            if (c.id !== id || !c.voicing) return c;
            const updated = createVoicedStep(
                c.voicing.rootKey,
                c.voicing.mode,
                c.voicing.degreeIndex,
                c.voicing.octave,
                c.voicing.sevenths,
                nextInversion,
                c.voicing.leading,
                { extensions: c.voicing.extensions, applied: c.voicing.applied },
            );
            return {
                ...c,
                degree: updated.degree,
                notes: updated.notes,
                voicing: updated.voicing,
            };
        }));
    }, [setSequence]);

    const changeExtensions = useCallback((id: string, nextExtensions: readonly DiatonicExtension[]) => {
        setSequence(prev => prev.map(c => {
            if (c.id !== id || !c.voicing || !c.voicing.sevenths) return c;
            const updated = createVoicedStep(
                c.voicing.rootKey,
                c.voicing.mode,
                c.voicing.degreeIndex,
                c.voicing.octave,
                c.voicing.sevenths,
                c.voicing.inversion,
                c.voicing.leading,
                {
                    extensions: nextExtensions.length > 0 ? nextExtensions : undefined,
                    applied: c.voicing.applied,
                },
            );
            return {
                ...c,
                degree: updated.degree,
                notes: updated.notes,
                voicing: updated.voicing,
            };
        }));
    }, [setSequence]);

    const changeDuration = useCallback((id: string, units: number) => {
        setSequence(prev => prev.map(c => c.id === id ? { ...c, durationUnits: units < 0 ? 2 : units, pulses: units < 0 ? -units : undefined } : c));
    }, [setSequence]);

    const removeChord = useCallback((id: string) => {
        setSequence(prev => prev.filter(c => c.id !== id));
    }, [setSequence]);

    const handleSeventhsChange = (checked: boolean) => {
        setSevenths(checked);
        if (!checked) {
            if (inversion > 2) setInversion(2);
            setExtensions([]);
            setDominantMode('diatonic');
        }
    };

    const handleVolume = (_: Event, val: number | number[]) => {
        setVolume(val as number);
    };

    const handleStyleChange = (val: AccompanimentStyle) => {
        setStyle(val);
    };

    const beats = getGroupCount(meter, grouping);
    const activeSequenceIdx = harmonyGrid(sequence, meter, grouping).indices[activeSlot] ?? -1;
    const pulses = sequence.reduce((sum, chord) => sum + pulseCount(chord, beats), 0);
    const bars = Math.floor(pulses / beats);
    const extra = pulses % beats;
    const pulseSummary = grouping
        ? `${beats} grupos de ${meter[1] === 8 ? 'corcheas' : 'unidades'} (${grouping.join('+')})`
        : `${beats} pulsos de ${isCompoundMeter(meter) ? 'negra con puntillo' : 'negra'}`;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            {/* Global Settings */}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.7fr) minmax(0, 1.3fr)', gap: 1, mb: 1 }}>
                <FormControl size="small">
                    <InputLabel id="harmony-key-label">Tono</InputLabel>
                    <Select value={rootKey} labelId="harmony-key-label" label="Tono" onChange={(e) => setRootKey(e.target.value)}>
                        {KEYS.map(k => <MenuItem key={k} value={k}>{k}</MenuItem>)}
                    </Select>
                </FormControl>

                <FormControl size="small">
                    <InputLabel id="harmony-mode-label">Modo</InputLabel>
                    <Select value={mode} labelId="harmony-mode-label" label="Modo" onChange={(e) => setMode(e.target.value)}>
                        {MODES.map(m => <MenuItem key={m.id} value={m.id}>{m.label}</MenuItem>)}
                    </Select>
                </FormControl>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 76px', gap: 1, mb: 2 }}>
                <FormControl size="small">
                    <InputLabel id="harmony-style-label">Estilo</InputLabel>
                    <Select value={style} labelId="harmony-style-label" label="Estilo" onChange={(e) => handleStyleChange(e.target.value)}>
                        {STYLES.map(st => <MenuItem key={st.id} value={st.id}>{st.label}</MenuItem>)}
                    </Select>
                </FormControl>

                <FormControl size="small">
                    <InputLabel id="harmony-octave-label">Oct</InputLabel>
                    <Select value={octave} labelId="harmony-octave-label" label="Oct" onChange={(e) => setOctave(Number(e.target.value))}>
                        {OCTAVES.map(o => <MenuItem key={o} value={o}>{o}</MenuItem>)}
                    </Select>
                </FormControl>
            </Box>

            <Stack
                direction="row"
                sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 1, mb: 1.5 }}
            >
                <FormControlLabel
                    sx={{ m: 0, '@media (pointer: coarse)': { minHeight: 44, minWidth: 44, pr: 0.5 } }}
                    control={<Switch size="small" checked={sevenths} onChange={(e) => handleSeventhsChange(e.target.checked)} />}
                    label={<Typography variant="body2">Séptimas</Typography>}
                />

                <FormControl size="small" sx={{ minWidth: 126, ...TOUCH_SELECT_SX }}>
                    <InputLabel id="harmony-inversion-label">Inversión</InputLabel>
                    <Select
                        value={effectiveInversion}
                        labelId="harmony-inversion-label"
                        label="Inversión"
                        onChange={(e) => setInversion(Number(e.target.value))}
                    >
                        {INVERSION_LABELS.slice(0, maxInversion + 1).map((label, inv) => (
                            <MenuItem key={inv} value={inv}>{label}</MenuItem>
                        ))}
                    </Select>
                </FormControl>

                <FormControlLabel
                    sx={{ m: 0, '@media (pointer: coarse)': { minHeight: 44, minWidth: 44, pr: 0.5 } }}
                    control={<Switch size="small" checked={leading} onChange={(e) => setLeading(e.target.checked)} />}
                    label={<Typography variant="body2">Conducción de voces</Typography>}
                />

                {sevenths && (
                    <FormControl size="small" sx={{ minWidth: 148, ...TOUCH_SELECT_SX }}>
                        <InputLabel id="harmony-dominant-mode-label">Función</InputLabel>
                        <Select
                            value={dominantMode}
                            labelId="harmony-dominant-mode-label"
                            label="Función"
                            onChange={(e) => setDominantMode(e.target.value)}
                        >
                            <MenuItem value="diatonic">Diatónico</MenuItem>
                            <MenuItem value="secondary">Dominante</MenuItem>
                            <MenuItem value="tritone">Sustituto tritonal</MenuItem>
                        </Select>
                    </FormControl>
                )}

                {sevenths && (
                    <HarmonyExtensionsPicker
                        selected={extensions}
                        onChange={setExtensions}
                        ariaContext="nuevo acorde"
                        inline
                    />
                )}
            </Stack>

            <Divider sx={{ mb: 2, borderColor: '#333' }} />

            {/* Chord Palette */}
            <Typography
                variant="caption"
                sx={{
                    color: "text.secondary",
                    mb: 1,
                    display: "block"
                }}>
                AGREGAR ACORDE (GRADO)
            </Typography>
            <Stack
                direction="row"
                sx={{
                    flexWrap: "wrap",
                    gap: 1,
                    mb: 3
                }}>
                {availableDegrees.map(d => (
                    <Chip
                        key={d.index}
                        label={(
                            <Box component="span" sx={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.15 }}>
                                <span>{d.voiced.degree}</span>
                                <Box component="span" sx={{ fontSize: '0.65rem', opacity: 0.7, fontWeight: 'normal' }}>{d.symbol}</Box>
                            </Box>
                        )}
                        sx={{ minWidth: 44, height: 'auto', py: 0.5, fontWeight: 'bold', '@media (pointer: coarse)': { minHeight: 44, minWidth: 44 } }}
                        onClick={() => addChord(d.index)}
                        clickable
                        color="primary"
                        variant="outlined"
                    />
                ))}
            </Stack>

            {/* Sequencer List */}
            <Typography
                variant="caption"
                sx={{
                    color: "text.secondary",
                    mb: 1,
                    display: "block"
                }}>
                SECUENCIA (LOOP) · {meter.join('/')} · {pulseSummary} por compás
            </Typography>
            {pulses > 0 && <Typography variant="caption" component="p" sx={{ mb: 1 }}>
                Vuelta · {bars > 0 && `${bars} ${bars === 1 ? 'compás' : 'compases'}`}
                {extra > 0 && `${bars ? ' + ' : ''}${extra} ${extra === 1 ? 'pulso' : 'pulsos'}`}
            </Typography>}
            <Stack spacing={1} sx={{ mb: 3 }}>
                {sequence.map((step, idx) => (
                    <HarmonyStepRow
                        key={step.id}
                        step={step}
                        index={idx}
                        beats={beats}
                        active={idx === activeSequenceIdx}
                        onInversionChange={changeInversion}
                        onExtensionsChange={changeExtensions}
                        onDurationChange={changeDuration}
                        onRemove={removeChord}
                    />
                ))}

                {sequence.length === 0 && (
                    <Typography
                        variant="caption"
                        sx={{
                            color: "text.disabled",
                            fontStyle: 'italic',
                            textAlign: 'center',
                            p: 2
                        }}>
                        No hay acordes. Agrega uno arriba.
                    </Typography>
                )}
            </Stack>

            <Box sx={{ mt: 'auto' }}>
                <Stack direction="row" spacing={2} sx={{
                    alignItems: "center"
                }}>
                    <Typography variant="caption">Volumen</Typography>
                    <Slider
                        value={volume}
                        min={0} max={1} step={0.01}
                        onChange={handleVolume}
                        aria-label="Volumen de la armonía"
                        size="small"
                        sx={{ flex: 1 }}
                    />
                </Stack>
            </Box>

            <Button
                startIcon={<ReplayIcon sx={{ fontSize: 16 }} />}
                fullWidth variant="outlined"
                size="small" sx={{ mt: 2, ...TOUCH_TARGET_SX }}
                onClick={() => setSequence([])}
            >
                Limpiar Secuencia
            </Button>
        </Box>
    );
}
