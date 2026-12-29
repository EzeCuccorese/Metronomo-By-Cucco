import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Chip, Divider, FormControl, FormControlLabel, Switch, IconButton, InputLabel, MenuItem, Select, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import KeyboardIcon from '@mui/icons-material/Keyboard';
import { shadowNote, shortcutById } from '../shortcuts/registry';
import { setPianoLayout } from '../shortcuts/pianoLayout';
import { useKeyLabels } from '../hooks/useKeyLabels';
import type { MetronomeEngine } from '../hooks/useMetronomeEngine';
import { usePersistentState } from '../hooks/usePersistentState';
import { MAX_OCTAVE, MIN_OCTAVE, SCALES, type usePianoSession } from '../hooks/usePianoSession';
import { DEFAULT_VELOCITY_LEVEL, VELOCITY_LEVELS, usePianoComputerKeyboard } from '../hooks/usePianoComputerKeyboard';
import { usePlayback } from '../state/PlaybackContext';
import { isBoolean } from '../state/storage';
import { chordPitchClasses, noteToMidi, pitchClass, scalePitchClasses, spanishNoteName } from '../audio/piano/notes';
import { COMPUTER_LAYOUTS } from '../audio/piano/notes';
import type { PianoLayout, ScaleMode } from '../audio/piano/notes';
import { chordSymbol } from '../theory/harmony';
import { symbolForStep } from '../theory/chordVoicing';
import { harmonyGrid, isHarmonySequence, type HarmonyStep } from '../theory/harmonicRhythm';
import type { TimeSignature } from '../rhythms/meter';
import type { PianoStatus } from '../audio/piano/PianoSampler';
import PianoKeyboard from './piano/PianoKeyboard';
import Fretboard from './piano/Fretboard';
import MelodyControls from './piano/MelodyControls';
import MidiControls from './piano/MidiControls';
import type { MidiInputView, PianoMidiRoute } from '../hooks/useMidiInput';

type PianoEngine = Pick<MetronomeEngine,
    'harmonyProgression' | 'pianoStatus' | 'pianoNoteOn' | 'pianoNoteOff' | 'setPianoSustain' | 'releaseAllPianoKeys' | 'preloadPiano' |
    'recordMelody' | 'cancelMelodyRecording'>;

interface PianoPanelProps {
    engine: PianoEngine;
    isPlaying: boolean;
    session: ReturnType<typeof usePianoSession>;
    meter?: TimeSignature;
    grouping?: readonly number[];
    midiInput: MidiInputView;
    registerPianoMidiRoute: (route: PianoMidiRoute | null) => void;
}

const STATUS_LABEL: Record<PianoStatus, string> = {
    idle: 'Piano',
    loading: 'Cargando piano…',
    ready: 'Piano de cola',
    failed: 'Sonido sintetizado',
};

/**
 * Playable piano: on-screen and computer keyboard, the sounding chord highlighted, an
 * optional scale guide and a melody looper recorded in time with the metronome.
 *
 * (ES) Piano tocable con resaltado del acorde, guía de escala y grabación de melodías en loop.
 */
export default function PianoPanel({ engine, isPlaying, session, meter = [4, 4], grouping, midiInput, registerPianoMidiRoute }: PianoPanelProps) {
    const { pianoNoteOn, pianoNoteOff, setPianoSustain, releaseAllPianoKeys, preloadPiano, recordMelody, cancelMelodyRecording } = engine;
    const { settings, setSettings, melody, canUndo, replaceMelody, undo } = session;
    const [pressed, setPressed] = useState<ReadonlySet<number>>(() => new Set());
    const [fretboardOpen, setFretboardOpen] = useState(false);
    const holdCounts = useRef(new Map<number, number>());
    const panelRef = useRef<HTMLElement | null>(null);

    const update = useCallback((patch: Partial<typeof settings>) => setSettings(prev => ({ ...prev, ...patch })), [setSettings]);

    // --- Notes (several sources can hold the same key: count them) ---
    const noteOn = useCallback((midi: number, velocity: number) => {
        const count = holdCounts.current.get(midi) ?? 0;
        holdCounts.current.set(midi, count + 1);
        pianoNoteOn(midi, velocity);
        if (count === 0) setPressed(prev => new Set(prev).add(midi));
    }, [pianoNoteOn]);

    const noteOff = useCallback((midi: number) => {
        const count = holdCounts.current.get(midi) ?? 0;
        if (count <= 0) return;
        if (count > 1) {
            holdCounts.current.set(midi, count - 1);
            return;
        }
        holdCounts.current.delete(midi);
        pianoNoteOff(midi);
        setPressed(prev => {
            const next = new Set(prev);
            next.delete(midi);
            return next;
        });
    }, [pianoNoteOff]);

    useEffect(() => () => releaseAllPianoKeys(), [releaseAllPianoKeys]);

    const shiftOctave = useCallback((delta: number) => {
        setSettings(prev => ({ ...prev, octave: Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, prev.octave + delta)) }));
    }, [setSettings]);

    const startMidi = (settings.octave + 1) * 12;

    // --- Sustain pedal: Shift (held) and the on-screen button (toggle) share one pedal ---
    const [shiftPedal, setShiftPedal] = useState(false);
    const [buttonPedal, setButtonPedal] = useState(false);
    const [midiPedal, setMidiPedal] = useState(false);
    const pedalDown = shiftPedal || buttonPedal || midiPedal;
    useEffect(() => { setPianoSustain(pedalDown); }, [pedalDown, setPianoSustain]);
    useEffect(() => () => setPianoSustain(false), [setPianoSustain]);

    const velocityLevel = settings.velocityLevel ?? DEFAULT_VELOCITY_LEVEL;
    const shiftVelocity = useCallback((delta: number) => {
        setSettings(prev => ({ ...prev, velocityLevel: Math.min(VELOCITY_LEVELS.length - 1, Math.max(0, (prev.velocityLevel ?? DEFAULT_VELOCITY_LEVEL) + delta)) }));
    }, [setSettings]);

    const [focusInside, setFocusInside] = useState(false);

    // --- Layout of the computer keyboard (the shortcut registry follows it) and real key labels ---
    const layout: PianoLayout = settings.layout ?? 'ableton';
    const layoutDef = COMPUTER_LAYOUTS[layout];
    const labelOf = useKeyLabels();
    const tapNote = shadowNote(shortcutById('transport.tap'), layout);
    const tapConflict = tapNote ? `${labelOf('KeyT')} = ${tapNote}` : 'T sigue siendo tap';
    useEffect(() => { setPianoLayout(layout); }, [layout]);
    useEffect(() => () => setPianoLayout('ableton'), []);

    // --- MIDI keyboard (Chrome/Android): same noteOn / noteOff / pedal as the other sources ---
    const [midiNoticeDismissed, setMidiNoticeDismissed] = usePersistentState('piano.midiNoticeDismissed', false, isBoolean);
    const pianoMidiRoute = useMemo<PianoMidiRoute>(() => ({
        onNoteOn: noteOn,
        onNoteOff: noteOff,
        onSustain: setMidiPedal,
    }), [noteOn, noteOff]);
    useEffect(() => {
        registerPianoMidiRoute(pianoMidiRoute);
        return () => registerPianoMidiRoute(null);
    }, [pianoMidiRoute, registerPianoMidiRoute]);

    usePianoComputerKeyboard({
        globalEnabled: settings.computerKeys,
        velocity: VELOCITY_LEVELS[velocityLevel],
        onVelocityShift: shiftVelocity,
        onSustain: setShiftPedal,
        onExit: () => { if (settings.computerKeys) update({ computerKeys: false }); },
        containerRef: panelRef,
        baseMidi: startMidi,
        onNoteOn: noteOn,
        onNoteOff: noteOff,
        onOctaveShift: shiftOctave,
    });

    // --- Samples are downloaded on first interest, not on page load ---
    const preloaded = useRef(false);
    const preload = useCallback(() => {
        if (preloaded.current && engine.pianoStatus !== 'failed') return;
        preloaded.current = true;
        preloadPiano();
    }, [engine.pianoStatus, preloadPiano]);

    // --- Sounding chord and scale ---
    const [sequence] = usePersistentState<HarmonyStep[]>('harmony.sequence', [], isHarmonySequence);
    const chordIndex = usePlayback(s => s.chordIndex);
    const recordState = usePlayback(s => s.melodyState);
    const recordingBar = usePlayback(s => s.recordingBar);
    const chord = isPlaying && chordIndex >= 0 ? engine.harmonyProgression[chordIndex] : undefined;
    const chordKey = chord?.join(',') ?? '';
    const grid = useMemo(
        () => (sequence.length > 0 ? harmonyGrid(sequence, meter, grouping) : null),
        [sequence, meter, grouping],
    );
    const activeStep = useMemo(() => {
        if (!chord || !grid || chordIndex < 0) return undefined;
        const stepIndex = grid.indices[chordIndex];
        const candidate = stepIndex === undefined ? undefined : sequence[stepIndex];
        if (!candidate) return undefined;
        const matches = candidate.notes.length === chord.length && candidate.notes.every((n, i) => n === chord[i]);
        return matches ? candidate : undefined;
    }, [chord, grid, chordIndex, sequence]);
    const chordLabel = chord ? (activeStep ? symbolForStep(activeStep) : chordSymbol(chord)) : '';
    const chordPcs = useMemo(() => chordPitchClasses(chordKey ? chordKey.split(',') : []), [chordKey]);
    const voicingRootMidi = activeStep?.voicing ? noteToMidi(`${activeStep.voicing.root}4`) : null;
    const rootMidi = voicingRootMidi ?? (chord?.[0] ? noteToMidi(chord[0]) : null);
    const chordRootPc = rootMidi !== null ? pitchClass(rootMidi) : null;
    const scalePcs = useMemo(() => {
        if (settings.scale === 'none') return null;
        const [pc, mode] = settings.scale.split('-');
        return scalePitchClasses(Number(pc), mode as ScaleMode);
    }, [settings.scale]);

    return (
        <Box
            ref={panelRef}
            data-testid="piano-panel"
            onPointerEnter={preload}
            onFocusCapture={preload}
            onTouchStart={preload}
            onFocus={() => setFocusInside(true)}
            onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocusInside(false); }}
            data-pc-keys={settings.computerKeys ? 'global' : focusInside ? 'focus' : 'off'}
            sx={{ border: '1px solid', borderRadius: 3, p: 0.5, borderColor: settings.computerKeys || focusInside ? '#4fc3f7' : 'transparent', boxShadow: settings.computerKeys || focusInside ? '0 0 0 1px rgba(79,195,247,0.45)' : 'none', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }}
        >
            <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5, minHeight: 24 }}>
                {/* Only when it tells something: loading, or the synthesised fallback. The row keeps its height so nothing jumps when the badge goes. */}
                <span className="visually-hidden" role="status" data-testid="piano-status" data-status={engine.pianoStatus}>{STATUS_LABEL[engine.pianoStatus]}</span>
                {(engine.pianoStatus === 'loading' || engine.pianoStatus === 'failed') && <Chip
                    size="small"
                    label={STATUS_LABEL[engine.pianoStatus]}
                    data-testid="piano-status-badge"
                    color={engine.pianoStatus === 'failed' ? 'warning' : 'default'}
                    variant="outlined"
                />}
                {chord && (
                    <Typography variant="caption" sx={{ color: 'var(--skin-accent)' }} data-testid="piano-chord">
                        Acorde: {chordLabel} ({chord.map(n => { const m = noteToMidi(n); return m === null ? n : spanishNoteName(m); }).join(' · ')})
                    </Typography>
                )}
            </Stack>

            <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
                <Stack direction="row" sx={{ alignItems: 'center' }}>
                    <Tooltip title={`Bajar octava (${labelOf(layoutDef.octave.down)})`}>
                        <span>
                            <IconButton size="small" aria-label="Bajar octava" disabled={settings.octave <= MIN_OCTAVE} onClick={() => shiftOctave(-1)}>
                                <ChevronLeftIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Box sx={{ minWidth: 76, textAlign: 'center', lineHeight: 1.1 }}>
                        <Typography variant="caption" sx={{ display: 'block', fontFamily: '"Share Tech Mono", monospace' }} data-testid="piano-range">
                            Do{settings.octave}–Do{settings.octave + 2}
                        </Typography>
                        <Typography variant="caption" sx={{ display: 'block', fontSize: 10, color: 'text.secondary' }} data-testid="piano-octave">
                            Octava {settings.octave}
                        </Typography>
                    </Box>
                    <Tooltip title={`Subir octava (${labelOf(layoutDef.octave.up)})`}>
                        <span>
                            <IconButton size="small" aria-label="Subir octava" disabled={settings.octave >= MAX_OCTAVE} onClick={() => shiftOctave(1)}>
                                <ChevronRightIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </span>
                    </Tooltip>
                </Stack>

                <Button
                    size="small"
                    variant={settings.computerKeys ? 'contained' : 'outlined'}
                    startIcon={<KeyboardIcon sx={{ fontSize: 16 }} />}
                    aria-pressed={settings.computerKeys}
                    onClick={() => update({ computerKeys: !settings.computerKeys })}
                    title="Tocá con las letras de tu teclado (Z / X cambian de octava). Apagado: solo con el foco en el piano"
                >
                    Teclado PC
                </Button>

                <Tooltip title={`Velocidad del Teclado PC (${labelOf(layoutDef.velocity.down)} / ${labelOf(layoutDef.velocity.up)})`}>
                    <Box role="img" aria-label={`Velocidad del teclado PC: nivel ${velocityLevel + 1} de ${VELOCITY_LEVELS.length}`} data-testid="piano-velocity" data-level={velocityLevel}
                        sx={{ display: 'inline-flex', alignItems: 'flex-end', gap: '2px', height: 20, px: 0.5 }}>
                        {VELOCITY_LEVELS.map((_, i) => (
                            <Box key={i} sx={{ width: 4, height: 6 + i * 3, borderRadius: '1px', bgcolor: i <= velocityLevel ? 'var(--skin-accent)' : '#334155' }} />
                        ))}
                    </Box>
                </Tooltip>

                <Tooltip title={`Pedal de sustain: mantené ${shortcutById('piano.sustain').display} o tocá el botón`}>
                    <Button
                        size="small"
                        variant={pedalDown ? 'contained' : 'outlined'}
                        aria-pressed={pedalDown}
                        onClick={() => setButtonPedal(p => !p)}
                        aria-label="Pedal de sustain"
                        data-testid="piano-pedal"
                    >
                        Pedal
                    </Button>
                </Tooltip>

                <FormControl size="small" sx={{ minWidth: 150 }}>
                    <InputLabel id="piano-layout-label">Distribución</InputLabel>
                    <Select labelId="piano-layout-label" label="Distribución" value={layout} onChange={e => update({ layout: e.target.value })} data-testid="piano-layout">
                        <MenuItem value="ableton">Ableton (1 fila)</MenuItem>
                        <MenuItem value="tracker">Tracker (2 filas)</MenuItem>
                    </Select>
                </FormControl>

                <FormControlLabel
                    sx={{ m: 0, '@media (pointer: coarse)': { display: 'none' }, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                    control={<Switch size="small" checked={settings.showLetters !== false} onChange={e => update({ showLetters: e.target.checked })} />}
                    label="Mostrar letras"
                />

                <FormControl size="small" sx={{ minWidth: 140 }}>
                    <InputLabel id="piano-scale-label">Escala</InputLabel>
                    <Select labelId="piano-scale-label" label="Escala" value={settings.scale} onChange={e => update({ scale: e.target.value })}>
                        {SCALES.map(s => <MenuItem key={s.id} value={s.id}>{s.label}</MenuItem>)}
                    </Select>
                </FormControl>
            </Stack>

            <Button
                size="small"
                variant="outlined"
                aria-expanded={fretboardOpen}
                aria-controls="piano-fretboard-panel"
                onClick={() => setFretboardOpen(open => !open)}
                sx={{ mt: 1 }}
            >
                {fretboardOpen ? 'Ocultar diapasón' : 'Mostrar diapasón'}
            </Button>
            {fretboardOpen && (
                <Box id="piano-fretboard-panel" sx={{ mt: 1, minWidth: 0, maxWidth: '100%' }}>
                    <Typography variant="caption" sx={{ display: 'block', mb: 0.5, color: 'text.secondary' }}>
                        Guitarra · afinación estándar · trastes 0–12
                    </Typography>
                    <Fretboard
                        pressed={pressed}
                        chordPcs={chordPcs}
                        chordRootPc={chordRootPc}
                        scalePcs={scalePcs}
                        onNoteOn={noteOn}
                        onNoteOff={noteOff}
                    />
                </Box>
            )}

            <PianoKeyboard
                startMidi={startMidi}
                pressed={pressed}
                chordPcs={chordPcs}
                chordRootPc={chordRootPc}
                scalePcs={scalePcs}
                showKeyHints={settings.showLetters !== false}
                layout={layout}
                labelOf={labelOf}
                onNoteOn={noteOn}
                onNoteOff={noteOff}
            />

            <Box role="status" aria-live="polite" data-testid="piano-pc-status"
                sx={{ mt: 0.5, minHeight: 20, color: settings.computerKeys || focusInside ? '#9fdcf7' : 'text.secondary', fontSize: 12, '@media (pointer: coarse)': { display: 'none' } }}>
                {settings.computerKeys
                    ? `⌨ Teclado PC activo · las letras tocan notas · ${tapConflict} (tap: botón TAP) · ${shortcutById('piano.exit').display} para salir`
                    : focusInside
                        ? 'Tocando con el teclado de la PC (el foco está en el piano)'
                        : 'Enfocá el piano o activá "Teclado PC" para tocar con las letras'}
            </Box>

            <MidiControls
                midi={midiInput}
                noticeDismissed={midiNoticeDismissed}
                onDismissNotice={() => setMidiNoticeDismissed(true)}
            />

            <Divider sx={{ my: 1.5, borderColor: '#333' }} />

            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
                MELODÍA (LOOP CUANTIZADO A LA SUBDIVISIÓN)
            </Typography>
            <MelodyControls
                melody={melody}
                bars={settings.bars}
                onBarsChange={bars => update({ bars })}
                loopOn={settings.loop}
                onLoopChange={loop => update({ loop })}
                recordState={recordState}
                recordingBar={recordingBar}
                recordingBars={settings.bars}
                isPlaying={isPlaying}
                canUndo={canUndo}
                onRecord={() => { preload(); void recordMelody(settings.bars); }}
                onCancel={cancelMelodyRecording}
                onUndo={undo}
                onClear={() => replaceMelody(null)}
            />
        </Box>
    );
}
