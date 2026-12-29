import { Alert, Box, Button, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import PianoIcon from '@mui/icons-material/Piano';
import { ALL_DEVICES, MIDI_NOTICE } from '../../audio/midi/midiInput';
import type { MidiNavigationBinding } from '../../audio/midi/midiInput';
import type { MidiInputView } from '../../hooks/useMidiInput';

interface MidiControlsProps {
    midi: MidiInputView;
    /** The "unavailable" notice was dismissed (persisted by the parent). */
    noticeDismissed: boolean;
    onDismissNotice: () => void;
}

/**
 * Device selector where Web MIDI exists, a dismissible explanation where it does not.
 *
 * (ES) Selector de dispositivo MIDI o aviso descartable cuando el navegador no lo soporta.
 */
export default function MidiControls({ midi, noticeDismissed, onDismissNotice }: MidiControlsProps) {
    const [bindingWarning, setBindingWarning] = useState<string | null>(null);
    const { support, status, devices, selected } = midi;
    if (support.kind !== 'available') {
        if (noticeDismissed) return null;
        return (
            <Alert severity="info" onClose={onDismissNotice} data-testid="midi-notice" sx={{ mt: 1.5, alignItems: 'center' }}>
                {MIDI_NOTICE[support.kind]}
            </Alert>
        );
    }

    return (
        <Box data-testid="midi-controls" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
            {status === 'connected' ? (
                <>
                    <FormControl size="small" sx={{ minWidth: 200 }} disabled={devices.length === 0}>
                        <InputLabel id="piano-midi-label">Teclado MIDI</InputLabel>
                        <Select labelId="piano-midi-label" label="Teclado MIDI" value={selected} onChange={e => midi.select(e.target.value)} data-testid="midi-device-select">
                            <MenuItem value={ALL_DEVICES}>Todos los dispositivos</MenuItem>
                            {devices.map(d => <MenuItem key={d.id} value={d.id}>{d.name}</MenuItem>)}
                        </Select>
                    </FormControl>
                    <Typography variant="caption" role="status" aria-live="polite" sx={{ color: devices.length ? '#9fdcf7' : 'text.secondary' }} data-testid="midi-status">
                        {devices.length === 0 ? 'No hay teclados MIDI conectados: enchufá uno y se detecta solo.' : `MIDI activo · ${devices.length === 1 ? devices[0].name : `${devices.length} dispositivos`}`}
                    </Typography>
                </>
            ) : (
                <>
                    <Button size="small" variant="outlined" startIcon={<PianoIcon sx={{ fontSize: 16 }} />} disabled={status === 'connecting'} onClick={() => { void midi.connect(); }} data-testid="midi-connect">
                        Conectar teclado MIDI
                    </Button>
                    {status === 'denied' && (
                        <Typography variant="caption" role="alert" sx={{ color: 'var(--skin-accent)' }}>
                            No se pudo acceder a MIDI: habilitá el permiso del sitio en el navegador y probá de nuevo.
                        </Typography>
                    )}
                </>
            )}
            {bindingWarning && <Alert severity="warning" onClose={() => setBindingWarning(null)} data-testid="midi-binding-warning" sx={{ width: '100%', py: 0 }}>
                {bindingWarning}
            </Alert>}
            {status === 'connected' && <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, width: '100%' }}>
                {(['previous', 'next'] as const).map((direction) => {
                    const label = direction === 'previous' ? 'Anterior' : 'Siguiente';
                    const binding = midi.bindings[direction];
                    const otherDirection = direction === 'previous' ? 'next' : 'previous';
                    const other = midi.bindings[otherDirection];
                    const otherLabel = otherDirection === 'previous' ? 'anterior' : 'siguiente';
                    const overlaps = (candidate: MidiNavigationBinding) => Boolean(other &&
                        candidate.kind === other.kind && candidate.number === other.number &&
                        (candidate.channel === null || other.channel === null || candidate.channel === other.channel));
                    const rejectOverlap = () => setBindingWarning(`Esa entrada MIDI ya está asignada al tema ${otherLabel}. Elegí otra entrada.`);
                    const freeNumber = (kind: MidiNavigationBinding['kind'], channel: number | null) => {
                        const preferred = kind === 'cc' ? 1 : 60;
                        for (let offset = 0; offset < 128; offset += 1) {
                            const number = (preferred + offset) % 128;
                            if (kind === 'cc' && number === 64) continue;
                            if (!overlaps({ kind, number, channel })) return number;
                        }
                        return preferred;
                    };
                    const setKind = (kind: string) => {
                        if (kind === 'none') {
                            setBindingWarning(null);
                            return midi.setBinding(direction, null);
                        }
                        const bindingKind = kind as MidiNavigationBinding['kind'];
                        const channel = binding?.channel ?? null;
                        const next: MidiNavigationBinding = {
                            kind: bindingKind,
                            number: binding?.kind === kind ? binding.number : freeNumber(bindingKind, channel),
                            channel,
                        };
                        if (overlaps(next)) return rejectOverlap();
                        setBindingWarning(null);
                        midi.setBinding(direction, next);
                    };
                    const setNumber = (number: number) => {
                        if (!binding) return;
                        const next = { ...binding, number };
                        if (overlaps(next)) return rejectOverlap();
                        setBindingWarning(null);
                        midi.setBinding(direction, next);
                    };
                    const setChannel = (channel: string) => {
                        if (!binding) return;
                        const next = { ...binding, channel: channel === 'all' ? null : Number(channel) };
                        if (overlaps(next)) return rejectOverlap();
                        setBindingWarning(null);
                        midi.setBinding(direction, next);
                    };
                    return <Stack key={direction} direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                        <Typography variant="caption">Tema {label}</Typography>
                        <FormControl size="small" sx={{ minWidth: 105 }}>
                            <InputLabel id={`midi-${direction}-kind-label`}>Tipo</InputLabel>
                            <Select labelId={`midi-${direction}-kind-label`} label="Tipo" value={binding?.kind ?? 'none'} onChange={e => setKind(e.target.value)} data-testid={`midi-${direction}-kind`}>
                                <MenuItem value="none">Sin asignar</MenuItem>
                                <MenuItem value="cc">Control CC</MenuItem>
                                <MenuItem value="note">Nota</MenuItem>
                            </Select>
                        </FormControl>
                        {binding && <>
                            <FormControl size="small" sx={{ minWidth: 105 }}>
                                <InputLabel id={`midi-${direction}-number-label`}>{binding.kind === 'cc' ? 'CC' : 'Nota'}</InputLabel>
                                <Select labelId={`midi-${direction}-number-label`} label={binding.kind === 'cc' ? 'CC' : 'Nota'} value={binding.number} onChange={e => setNumber(Number(e.target.value))} data-testid={`midi-${direction}-number`}>
                                    {Array.from({ length: 128 }, (_, number) => number).filter(number => binding.kind !== 'cc' || number !== 64).map(number => <MenuItem key={number} value={number}>{number}</MenuItem>)}
                                </Select>
                            </FormControl>
                            <FormControl size="small" sx={{ minWidth: 105 }}>
                                <InputLabel id={`midi-${direction}-channel-label`}>Canal</InputLabel>
                                <Select labelId={`midi-${direction}-channel-label`} label="Canal" value={binding.channel === null ? 'all' : binding.channel} onChange={e => setChannel(String(e.target.value))} data-testid={`midi-${direction}-channel`}>
                                    <MenuItem value="all">Cualquier canal</MenuItem>
                                    {Array.from({ length: 16 }, (_, channel) => <MenuItem key={channel} value={channel}>{channel + 1}</MenuItem>)}
                                </Select>
                            </FormControl>
                        </>}
                    </Stack>;
                })}
            </Stack>}
        </Box>
    );
}
