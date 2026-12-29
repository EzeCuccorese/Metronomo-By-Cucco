import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import PauseIcon from '@mui/icons-material/Pause';
import SpeedIcon from '@mui/icons-material/Speed';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { BeatLeds, BpmStepButton } from './TransportControls';

interface CompactTransportProps {
  pattern: RhythmPattern;
  bpm: number;
  isPlaying: boolean;
  isPaused?: boolean;
  pausePending?: boolean;
  rehearsalActive?: boolean;
  tempoLocked?: boolean;
  onTogglePlay: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onStop?: () => void;
  onNudgeBpm: (delta: number) => void;
  onTapTempo: () => void;
  /** The "Vista" control, so layouts stay one tap away while scrolled. */
  viewControl?: React.ReactNode;
}

/**
 * Slim transport bar fixed to the top while the full header is scrolled out of view
 * (desktop, tablet and phones on their side). On a portrait phone the bottom bar already plays that role.
 *
 * (ES) Barra compacta fija: detener, tempo, tap y pulso siempre a mano al bajar por la página.
 */
export const CompactTransport: React.FC<CompactTransportProps> = ({ pattern, bpm, isPlaying, isPaused = false, pausePending = false, rehearsalActive = false, tempoLocked, onTogglePlay, onPause, onResume, onStop, onNudgeBpm, onTapTempo, viewControl }) => (
  <Box
    role="toolbar"
    aria-label="Transporte"
    className="compact-transport"
    data-testid="compact-transport"
    sx={{
      position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1100, boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', gap: 1.5,
      px: 'calc(12px + var(--safe-right, 0px))', pl: 'calc(12px + var(--safe-left, 0px))',
      pt: 'calc(5px + var(--safe-top, 0px))', pb: '5px',
      background: 'linear-gradient(180deg, var(--skin-strip-top) 0%, var(--skin-chassis) 100%)',
      borderBottom: '1px solid var(--skin-border-strong)', boxShadow: '0 8px 24px rgba(0, 0, 0, 0.6)',
      '@keyframes compactIn': { from: { transform: 'translateY(-100%)' }, to: { transform: 'none' } },
      animation: 'compactIn 0.18s ease-out',
      '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
    }}
  >
    {rehearsalActive ? <Box className="compact-transport__rehearsal" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
      {isPaused ? <Button variant="contained" className="compact-transport__resume compact-transport__rehearsal-action" onClick={onResume} disabled={pausePending} aria-label="Reanudar ensayo" data-testid="compact-resume" startIcon={<PlayArrowIcon />} sx={{ height: 44, minWidth: 0, px: { xs: 1, sm: 1.5 }, fontWeight: 900 }}><span className="transport-action-label">REANUDAR</span></Button>
        : isPlaying ? <Button variant="contained" className="compact-transport__pause compact-transport__rehearsal-action" onClick={onPause} disabled={pausePending} aria-label={pausePending ? 'Pausa al final del compás' : 'Pausar ensayo'} data-testid="compact-pause" startIcon={<PauseIcon />} sx={{ height: 44, minWidth: 0, px: { xs: 1, sm: 1.5 }, fontWeight: 900, bgcolor: 'var(--skin-accent-strong)' }}><span className="transport-action-label">{pausePending ? 'PAUSANDO' : 'PAUSAR'}</span></Button>
          : <Button variant="contained" className="compact-transport__play compact-transport__rehearsal-action" onClick={onTogglePlay} aria-label="Iniciar ensayo" data-testid="compact-play-toggle" startIcon={<PlayArrowIcon />} sx={{ height: 44, minWidth: 0, px: { xs: 1, sm: 1.5 }, fontWeight: 900 }}><span className="transport-action-label">INICIAR</span></Button>}
      <Button variant="outlined" className="compact-transport__stop" onClick={onStop} disabled={!isPlaying && !isPaused && !pausePending} aria-label="Detener ensayo" data-testid="compact-stop" sx={{ height: 44, minWidth: 44, px: 1, color: '#ff7777', borderColor: 'rgba(255,100,100,.5)' }}><StopIcon /></Button>
    </Box> : <Button
      variant="contained"
      className="compact-transport__play"
      onClick={onTogglePlay}
      aria-pressed={isPlaying}
      aria-label={isPlaying ? 'Detener (Espacio)' : 'Iniciar (Espacio)'}
      data-testid="compact-play-toggle"
      startIcon={isPlaying ? <StopIcon /> : <PlayArrowIcon />}
      sx={{
        height: 44, minWidth: 124, px: 2, borderRadius: 2, fontWeight: 900, letterSpacing: '0.08em', fontSize: '0.85rem', whiteSpace: 'nowrap',
        background: isPlaying ? 'linear-gradient(135deg, #d32f2f 0%, #b71c1c 100%)' : 'linear-gradient(135deg, var(--skin-accent-strong) 0%, var(--skin-accent) 100%)',
        color: isPlaying ? '#fff' : 'var(--skin-accent-text)',
      }}
    >
      {isPlaying ? 'DETENER' : 'INICIAR'}
    </Button>}

    <Box className="compact-transport__tempo" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <BpmStepButton direction={-1} onStep={onNudgeBpm} disabled={tempoLocked} size={44} />
      <Typography data-testid="compact-bpm" aria-label={`${bpm} BPM`} sx={{ fontFamily: '"Share Tech Mono", monospace', fontWeight: 900, fontSize: '1.4rem', color: 'var(--skin-accent)', minWidth: '3.4ch', textAlign: 'center', lineHeight: 1 }}>
        {bpm}
      </Typography>
      <BpmStepButton direction={1} onStep={onNudgeBpm} disabled={tempoLocked} size={44} />
    </Box>

    <Button
      variant="contained"
      size="small"
      className="compact-transport__tap"
      onClick={onTapTempo}
      disabled={tempoLocked}
      startIcon={<SpeedIcon />}
      aria-label="Tap tempo"
      sx={{ height: 44, minWidth: 56, flexShrink: 0, bgcolor: 'rgba(var(--skin-accent-rgb), 0.15)', color: 'var(--skin-accent)', border: '1px solid rgba(var(--skin-accent-rgb), 0.3)', fontWeight: 800, boxShadow: 'none', '&:hover': { bgcolor: 'rgba(var(--skin-accent-rgb), 0.3)', boxShadow: 'none' } }}
    >
      TAP
    </Button>

    <BeatLeds pattern={pattern} isPlaying={isPlaying} className="compact-transport__leds" />

    <Typography className="compact-transport__name" noWrap sx={{ flex: 1, minWidth: 0, color: 'text.secondary', fontSize: '0.85rem', fontWeight: 600 }}>
      {pattern.name}
    </Typography>
    {viewControl && <Box sx={{ ml: 'auto', flexShrink: 0 }}>{viewControl}</Box>}
  </Box>
);
