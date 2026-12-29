import React, { useState } from 'react';
import {
  Box,
  Button,
  Typography,
  Slider,
  Paper,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Tooltip
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import PauseIcon from '@mui/icons-material/Pause';
import SpeedIcon from '@mui/icons-material/Speed';
import LibraryMusicIcon from '@mui/icons-material/LibraryMusic';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { CUSTOM_PATTERN_ID } from '../rhythms/patternLibrary';
import { getMeterGrouping, MAX_BPM, MIN_BPM, clampBpm, isCompoundMeter } from '../rhythms/meter';
import type { TimeSignature } from '../rhythms/meter';
import { usePlayback } from '../state/PlaybackContext';
import { BeatLeds, BpmStepButton } from './TransportControls';
import { shortcutById, withShortcut } from '../shortcuts/registry';
import { usePianoGlobalMode } from '../shortcuts/dispatcher';

export interface HeaderToolbarProps {
  isPlaying: boolean;
  isPaused?: boolean;
  pausePending?: boolean;
  rehearsalActive?: boolean;
  bpm: number;
  timeSignature: TimeSignature;
  onBpmChange: (newBpm: number) => void;
  onTogglePlay: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onStop?: () => void;
  onTapTempo: () => void;
  onOpenLibrary: () => void;
  selectedPatternId: string;
  availablePresets: RhythmPattern[];
  onSelectPreset: (patternId: string) => void;
  /** The speed trainer owns the tempo while it runs. */
  tempoLocked?: boolean;
  /** Extra control after the rhythm picker (the "Vista" menu). */
  viewControl?: React.ReactNode;
  /** Compact Study/Pomodoro pill placed in the top-left header area. */
  studyControl?: React.ReactNode;
  /** Pattern being played: lets the phone bar show the beat LEDs. */
  pattern?: RhythmPattern;
  /** Relative tempo change (the − / + buttons). Defaults to onBpmChange(bpm + delta). */
  onNudgeBpm?: (delta: number) => void;
  /** Ref to the header element (the page watches it to know when to show the slim bar). */
  headerRef?: React.Ref<HTMLElement>;
}

/** Text field that only commits a BPM on blur/Enter, so typing "1" on the way to "120" is harmless. */
const BpmInput: React.FC<{ bpm: number; disabled?: boolean; onCommit: (bpm: number) => void }> = ({ bpm, disabled, onCommit }) => {
  const [draft, setDraft] = useState(String(bpm));
  const [shownBpm, setShownBpm] = useState(bpm);
  if (shownBpm !== bpm) {
    // External tempo change (slider, tap, trainer): reflect it in the field.
    setShownBpm(bpm);
    setDraft(String(bpm));
  }

  const commit = () => {
    const value = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(value)) {
      onCommit(value);
      setDraft(String(clampBpm(value)));
    } else {
      setDraft(String(bpm));
    }
  };

  return (
    <TextField
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      variant="standard"
      slotProps={{
        htmlInput: {
          inputMode: 'numeric',
          'aria-label': 'Tempo en BPM',
          'data-testid': 'bpm-input',
          style: { textAlign: 'center', width: '3.2ch' }
        }
      }}
      sx={{
        '& input': { fontWeight: 900, fontFamily: '"Share Tech Mono", monospace', color: 'var(--skin-accent)', fontSize: '1.5rem', lineHeight: 1, p: 0 },
        '& .MuiInput-underline:before': { borderBottomColor: 'transparent' },
      }}
    />
  );
};

export const HeaderToolbar: React.FC<HeaderToolbarProps> = ({
  isPlaying,
  isPaused = false,
  pausePending = false,
  rehearsalActive = false,
  bpm,
  timeSignature,
  onBpmChange,
  onTogglePlay,
  onPause,
  onResume,
  onStop,
  onTapTempo,
  onOpenLibrary,
  selectedPatternId,
  availablePresets,
  onSelectPreset,
  tempoLocked = false,
  viewControl,
  studyControl,
  pattern,
  onNudgeBpm,
  headerRef
}) => {
  const nudge = onNudgeBpm ?? ((delta: number) => onBpmChange(bpm + delta));
  const queuedPatternId = usePlayback(s => s.queuedPatternId);
  const compound = isCompoundMeter(timeSignature);
  const pianoKeysOwnT = usePianoGlobalMode();
  const tapLabel = pianoKeysOwnT ? `Tap tempo (${shortcutById('transport.tap').display} no disponible con Teclado PC)` : withShortcut('Tap tempo', 'transport.tap');

  return (
    <Paper
      component="header"
      ref={headerRef}
      className="brass-trim app-header"
      elevation={6}
      sx={{
        p: { xs: 1.5, md: 2 },
        borderRadius: 4,
        display: 'grid',
        alignItems: 'center',
        columnGap: 2,
        rowGap: 1.5,
        // xs/sm: brand + play on top, tempo and library below; md/lg: tempo joins the first row; xl: one row.
        gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 1fr) auto auto', xl: 'minmax(0, 1fr) auto auto auto' },
        gridTemplateAreas: {
          xs: '"brand play" "tempo tempo" "lib lib"',
          md: '"brand tempo play" "lib lib lib"',
          xl: '"brand lib tempo play"',
        },
        bgcolor: 'var(--skin-surface)',
        boxShadow: '0 6px 16px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.03)'
      }}
    >
      {/* Title & Queue indicator */}
      <Box className="app-brand" sx={{ gridArea: 'brand', display: 'flex', flexDirection: 'column', gap: 0.2, minWidth: 0 }}>
        <Stack
          direction="row"
          spacing={1.5}
          useFlexGap
          sx={{
            alignItems: "center",
            flexWrap: "wrap"
          }}>
          <Typography
            variant="h6"
            component="h1"
            sx={{
              fontWeight: "900",
              background: 'linear-gradient(135deg, var(--skin-accent-strong) 0%, var(--skin-accent) 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              letterSpacing: '0.05em',
              textShadow: '0 2px 10px rgba(var(--skin-accent-rgb), 0.15)',
              fontFamily: '"Outfit", sans-serif',
              fontSize: { xs: '1.05rem', sm: '1.2rem' }
            }}>
            METRÓNOMO PRO
          </Typography>
          {studyControl}

          {queuedPatternId && (
            <Box
              role="status"
              data-testid="queued-pattern"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.6,
                px: 1.2,
                py: 0.2,
                borderRadius: 10,
                backgroundColor: 'rgba(255, 109, 0, 0.12)',
                border: '1.5px solid rgba(255, 109, 0, 0.4)',
                '@keyframes blinkQueue': {
                  '0%, 100%': { opacity: 0.55, transform: 'scale(0.97)' },
                  '50%': { opacity: 1.0, transform: 'scale(1.02)', boxShadow: '0 0 10px rgba(255, 109, 0, 0.4)' }
                },
                animation: 'blinkQueue 0.8s infinite ease-in-out',
                '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
              }}
            >
              <Box sx={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: '#ff6d00' }} />
              <Typography variant="caption" sx={{ fontSize: '0.62rem', fontWeight: 800, color: '#ff6d00', letterSpacing: '0.06em' }}>
                PRÓXIMO: {availablePresets.find(p => p.id === queuedPatternId)?.name.toUpperCase() || queuedPatternId}
              </Typography>
            </Box>
          )}
        </Stack>

        <Typography
          variant="caption"
          className="app-tagline"
          sx={{
            color: "text.secondary",
            fontSize: '0.68rem',
            letterSpacing: '0.08em',
            fontWeight: 600
          }}>
          ESTUDIO RÍTMICO & ENTRENADOR | BY CUCCO
        </Typography>
      </Box>

      {/* Preset Selector Dropdown & Visual Library Button */}
      <Stack
        className="library-row"
        direction={{ xs: "column", sm: "row" }}
        spacing={1}
        useFlexGap
        sx={{
          gridArea: 'lib',
          alignItems: "center",
          minWidth: 0,
        }}>
        <Button
          variant="outlined"
          color="primary"
          startIcon={<LibraryMusicIcon />}
          onClick={onOpenLibrary}
          sx={{
            borderRadius: 2,
            borderColor: 'rgba(var(--skin-accent-rgb), 0.4)',
            color: 'var(--skin-accent)',
            textTransform: 'none',
            fontWeight: 'bold',
            px: 2,
            flexShrink: 0,
            width: { xs: '100%', sm: 'auto' },
            whiteSpace: 'nowrap',
            '&:hover': {
              borderColor: 'var(--skin-accent)',
              bgcolor: 'rgba(var(--skin-accent-rgb), 0.1)'
            }
          }}
        >
          Biblioteca de Ritmos
        </Button>

        <FormControl size="small" sx={{ minWidth: 0, flex: { sm: 1, xl: 'none' }, width: { xs: '100%', xl: 210 } }}>
          <InputLabel id="preset-select-label" sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>Ritmo Predefinido</InputLabel>
          <Select
            labelId="preset-select-label"
            value={selectedPatternId}
            label="Ritmo Predefinido"
            onChange={(e) => onSelectPreset(e.target.value)}
            data-testid="preset-select"
            sx={{
              bgcolor: 'rgba(0,0,0,0.4)',
              borderRadius: 2,
              fontSize: '0.85rem',
              fontWeight: 700,
              color: 'primary.main',
              '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(var(--skin-accent-rgb), 0.25)' }
            }}
          >
            <MenuItem value={CUSTOM_PATTERN_ID}><em>Patrón Personalizado (Editor)</em></MenuItem>
            {availablePresets.map((p) => (
              <MenuItem
                key={p.id}
                value={p.id}
                onClick={() => {
                  if (p.id === selectedPatternId) onSelectPreset(p.id);
                }}
              >
                {p.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {viewControl}
      </Stack>

      {/*
        Tempo + play. Transparent wrapper (display: contents) on wide screens so both keep their own
        grid cell; on a portrait phone adaptive.css turns it into a thumb-reach bar fixed to the bottom.
      */}
      <Box className="transport-bar">
      {/* Phone pocket mode only (adaptive.css): the pulse stays visible next to the thumb. */}
      {pattern && <BeatLeds pattern={pattern} isPlaying={isPlaying} className="transport-leds" />}
      {/* BPM Controls & Tap Tempo */}
      <Stack
        className="tempo-panel"
        direction="row"
        spacing={{ xs: 1.5, sm: 2 }}
        sx={{
          gridArea: 'tempo',
          alignItems: "center",
          bgcolor: 'rgba(0,0,0,0.3)',
          px: 2,
          py: 0.8,
          borderRadius: 3,
          border: '1px solid rgba(255,255,255,0.05)',
          minWidth: 0,
        }}>
        {/* Fixed width: "♩ BPM" grows to "♩ BPM · ♩.=67" in compound meters and must not push the slider. */}
        <BpmStepButton direction={-1} onStep={nudge} disabled={tempoLocked} className="tempo-step" size={56} testId="bpm-down" />
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: { xs: 84, sm: 104 }, flexShrink: 0 }}>
          <BpmInput bpm={bpm} disabled={tempoLocked} onCommit={onBpmChange} />
          <Tooltip title={compound ? `En ${timeSignature[0]}/${timeSignature[1]} el pulso con puntillo (♩.) va a ${Math.round(bpm * 2 / 3)}` : 'Pulsos de negra por minuto'}>
            <Typography variant="caption" data-testid="bpm-unit" sx={{ fontSize: '0.6rem', color: 'text.secondary', fontWeight: 700, letterSpacing: '0.06em', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              ♩ BPM{compound ? ` · ♩.=${Math.round(bpm * 2 / 3)}` : ''}
            </Typography>
          </Tooltip>
          {timeSignature[0] === 7 && timeSignature[1] === 8 && (
            <Typography variant="caption" data-testid="meter-grouping-label" sx={{ fontSize: '0.55rem', color: 'text.secondary', lineHeight: 1 }}>
              {pattern ? getMeterGrouping(pattern.timeSignature, pattern.grouping).join('+') : '2+2+3'}
            </Typography>
          )}
        </Box>

        <BpmStepButton direction={1} onStep={nudge} disabled={tempoLocked} className="tempo-step" size={56} testId="bpm-up" />

        <Slider
          value={bpm}
          min={MIN_BPM}
          max={MAX_BPM}
          disabled={tempoLocked}
          onChange={(_, val) => onBpmChange(val)}
          aria-label="Tempo"
          sx={{
            minWidth: 80,
            width: { lg: 150 },
            flex: { xs: 1, lg: 'none' },
            color: 'var(--skin-accent)',
            '& .MuiSlider-thumb': {
              width: 14,
              height: 14,
              boxShadow: '0 0 8px rgba(var(--skin-accent-rgb), 0.6)'
            }
          }}
        />

        <Tooltip title={tapLabel}>
          <span style={{ display: 'inline-flex' }}>
            <Button
              variant="contained"
              size="small"
              onClick={onTapTempo}
              disabled={tempoLocked}
              startIcon={<SpeedIcon />}
              aria-label={tapLabel}
              sx={{
                bgcolor: 'rgba(var(--skin-accent-rgb), 0.15)',
                color: 'var(--skin-accent)',
                border: '1px solid rgba(var(--skin-accent-rgb), 0.3)',
                fontWeight: 800,
                fontSize: '0.75rem',
                px: 1.5,
                minWidth: { xs: 64, sm: 75 },
                boxShadow: 'none',
                '&:hover': {
                  bgcolor: 'rgba(var(--skin-accent-rgb), 0.3)',
                  boxShadow: '0 0 10px rgba(var(--skin-accent-rgb), 0.3)'
                }
              }}
            >
              TAP
            </Button>
          </span>
        </Tooltip>
      </Stack>

      {/* Main Play / Stop Button */}
      {rehearsalActive ? <Stack className="header-rehearsal-actions" direction="row" spacing={0.75} sx={{ gridArea: 'play', alignItems: 'center', justifyContent: 'flex-end', minWidth: 0 }}>
        {isPaused ? <Button className="header-rehearsal-action" variant="contained" onClick={onResume} disabled={pausePending} aria-label="Reanudar ensayo" data-testid="resume-button" startIcon={<PlayArrowIcon />} sx={{ height: 52, minWidth: 0, px: { xs: 1, sm: 2 }, fontWeight: 900, whiteSpace: 'nowrap' }}><span className="transport-action-label">REANUDAR</span></Button>
          : isPlaying ? <Button className="header-rehearsal-action" variant="contained" onClick={onPause} disabled={pausePending} aria-label={pausePending ? 'Pausa al final del compás' : 'Pausar ensayo'} data-testid="pause-button" startIcon={<PauseIcon />} sx={{ height: 52, minWidth: 0, px: { xs: 1, sm: 2 }, fontWeight: 900, whiteSpace: 'nowrap', bgcolor: 'var(--skin-accent-strong)' }}><span className="transport-action-label">{pausePending ? 'PAUSANDO' : 'PAUSAR'}</span></Button>
            : <Button className="header-rehearsal-action" variant="contained" onClick={onTogglePlay} aria-label="Iniciar ensayo" data-testid="play-toggle" startIcon={<PlayArrowIcon />} sx={{ height: 52, minWidth: 0, px: { xs: 1, sm: 2 }, fontWeight: 900, whiteSpace: 'nowrap' }}><span className="transport-action-label">INICIAR</span></Button>}
        <Button variant="outlined" onClick={onStop} disabled={!isPlaying && !isPaused && !pausePending} aria-label="Detener ensayo" data-testid="stop-button" sx={{ height: 52, minWidth: 48, px: 1, color: '#ff7777', borderColor: 'rgba(255,100,100,.5)' }}><StopIcon /></Button>
      </Stack> : <Button
        variant="contained"
        onClick={onTogglePlay}
        aria-pressed={isPlaying}
        aria-label={withShortcut(isPlaying ? 'Detener' : 'Iniciar', 'transport.play')}
        data-testid="play-toggle"
        className="play-button"
        startIcon={isPlaying ? <StopIcon sx={{ fontSize: 28 }} /> : <PlayArrowIcon sx={{ fontSize: 28 }} />}
        sx={{
          gridArea: 'play',
          height: 52,
          width: { xs: 132, sm: 148, md: 164 },
          px: 2,
          whiteSpace: 'nowrap',
          borderRadius: 3,
          fontWeight: 900,
          fontSize: '0.95rem',
          letterSpacing: '0.08em',
          background: isPlaying
            ? 'linear-gradient(135deg, #d32f2f 0%, #b71c1c 100%)'
            : 'linear-gradient(135deg, var(--skin-accent-strong) 0%, var(--skin-accent) 100%)',
          color: isPlaying ? '#ffffff' : 'var(--skin-accent-text)',
          boxShadow: isPlaying
            ? '0 0 20px rgba(211, 47, 47, 0.5)'
            : '0 0 20px rgba(var(--skin-accent-rgb), 0.4)',
          transition: 'all 0.15s ease-in-out',
          '&:hover': {
            transform: 'scale(1.03)',
            background: isPlaying
              ? 'linear-gradient(135deg, #f44336 0%, #c62828 100%)'
              : 'linear-gradient(135deg, var(--skin-accent-strong) 0%, var(--skin-accent) 100%)',
          }
        }}
      >
        {isPlaying ? 'DETENER' : 'INICIAR'}
      </Button>}
      </Box>
    </Paper>
  );
};
