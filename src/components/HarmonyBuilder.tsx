import { useCallback, useMemo } from 'react';
import { Box, Typography, Select, MenuItem, Stack, Slider, FormControl, FormControlLabel, InputLabel, Button, Divider, Chip, Switch } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import ReplayIcon from '@mui/icons-material/Replay';
import type { AccompanimentStyle } from '../audio/PolyphonicSynth';
import { useHarmonySettings, STYLES, OCTAVES, type ChordStep } from '../hooks/useHarmonySettings';
import { usePlayback } from '../state/PlaybackContext';
import { buildDiatonicChord, chordSymbol, KEYS, MODES } from '../theory/harmony';

import { getGroupCount, isCompoundMeter, type TimeSignature } from '../rhythms/meter';
import { harmonyGrid, pulseCount } from '../theory/harmonicRhythm';

interface HarmonyBuilderProps {
    meter?: TimeSignature;
    grouping?: readonly number[];
    isPlaying?: boolean;
}

export default function HarmonyBuilder({ isPlaying = false, meter = [4, 4], grouping }: HarmonyBuilderProps) {
    const { settings, setRootKey, setMode, setOctave, setVolume, setStyle, setSevenths, setSequence } = useHarmonySettings();
    const { rootKey, mode, octave, volume, style, sevenths, sequence } = settings;
    const chordIndex = usePlayback(s => s.chordIndex);
    const activeSlot = isPlaying ? chordIndex : -1;

    // The progression, style and volume reach the audio engine through `useHarmonySync` (in App),
    // so the sound does not depend on this card being on screen.

    const availableDegrees = useMemo(
        () => [0, 1, 2, 3, 4, 5, 6].map(index => ({ index, chord: buildDiatonicChord(rootKey, mode, index, octave, sevenths) })),
        [rootKey, mode, octave, sevenths],
    );

    const addChord = useCallback((degreeIndex: number) => {
        const { degree, notes } = availableDegrees[degreeIndex].chord;
        const newChord: ChordStep = {
            id: Math.random().toString(36).slice(2, 11),
            degree,
            durationUnits: 2, // Default to 1 Bar (2 half-bars)
            notes,
        };
        setSequence(prev => [...prev, newChord]);
    }, [availableDegrees, setSequence]);

    const removeChord = useCallback((id: string) => {
        setSequence(prev => prev.filter(c => c.id !== id));
    }, [setSequence]);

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

            <FormControlLabel
                sx={{ mb: 1, ml: 0 }}
                control={<Switch size="small" checked={sevenths} onChange={(e) => setSevenths(e.target.checked)} />}
                label={<Typography variant="body2">Séptimas</Typography>}
            />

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
                                <span>{d.chord.degree}</span>
                                <Box component="span" sx={{ fontSize: '0.65rem', opacity: 0.7, fontWeight: 'normal' }}>{d.chord.symbol}</Box>
                            </Box>
                        )}
                        sx={{ minWidth: 40, height: 'auto', py: 0.5, fontWeight: 'bold' }}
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
                    <Box key={step.id} data-testid="harmony-step" data-active={idx === activeSequenceIdx} sx={{
                        p: 1, borderRadius: 1,
                        bgcolor: idx === activeSequenceIdx ? 'rgba(var(--skin-accent-rgb), 0.15)' : 'background.paper',
                        border: idx === activeSequenceIdx ? '1px solid var(--skin-accent)' : '1px solid transparent',
                        boxShadow: idx === activeSequenceIdx ? '0 0 10px rgba(var(--skin-accent-rgb), 0.2)' : 'none',
                        transition: 'all 0.2s ease-in-out',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                    }}>
                        <Stack direction="row" spacing={2} sx={{
                            alignItems: "center"
                        }}>
                            <Box sx={{
                                width: 24, height: 24, borderRadius: '50%',
                                bgcolor: 'secondary.main', color: 'white',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: '0.8rem', fontWeight: 'bold'
                            }}>
                                {idx + 1}
                            </Box>
                            <Typography variant="body1" sx={{
                                fontWeight: "bold"
                            }}>{step.degree}</Typography>
                            <Typography variant="body2" data-testid="harmony-symbol" sx={{ color: 'var(--skin-accent)' }}>
                                {chordSymbol(step.notes)}
                            </Typography>
                            <Typography variant="caption" sx={{
                                color: "text.secondary"
                            }}>
                                {step.notes.join(', ')}
                            </Typography>
                        </Stack>

                        <Stack direction="row" spacing={1} sx={{
                            alignItems: "center"
                        }}>
                            <Select
                                size="small" variant="standard"
                                value={step.pulses || step.durationUnits === 1 ? -pulseCount(step, beats) : step.durationUnits}
                                onChange={(e) => {
                                    const units = Number(e.target.value);
                                    setSequence(prev => prev.map(c => c.id === step.id ? { ...c, durationUnits: units < 0 ? 2 : units, pulses: units < 0 ? -units : undefined } : c));
                                }}
                                slotProps={{ input: { 'aria-label': `Duración de ${step.degree}` } }}
                                sx={{ width: 100 }}
                            >
                                {Array.from({ length: Math.max(beats - 1, step.pulses ?? 0) }, (_, index) =>
                                    <MenuItem key={index} value={-(index + 1)}>{index + 1} {index ? 'pulsos' : 'pulso'}</MenuItem>)}
                                <MenuItem value={2}>1 Compás</MenuItem>
                                <MenuItem value={4}>2 Compases</MenuItem>
                                <MenuItem value={8}>4 Compases</MenuItem>
                            </Select>

                            <Button
                                size="small" sx={{ minWidth: 30, p: 0.5, color: 'error.main' }}
                                onClick={() => removeChord(step.id)}
                                aria-label={`Quitar ${step.degree}`}
                            >
                                <DeleteIcon sx={{ fontSize: 16 }} />
                            </Button>
                        </Stack>
                    </Box>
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
                size="small" sx={{ mt: 2 }}
                onClick={() => setSequence([])}
            >
                Limpiar Secuencia
            </Button>
        </Box>
    );
}
