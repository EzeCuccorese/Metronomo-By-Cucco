import { symbolForStep } from '../theory/chordVoicing';
import React from 'react';
import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import PauseIcon from '@mui/icons-material/Pause';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { usePlayback } from '../state/PlaybackContext';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { exitFullscreen, useFullscreen } from '../hooks/useFullscreen';
import { usePersistentState } from '../hooks/usePersistentState';
import { useShowUpcomingChord } from '../hooks/useHarmonyPresentation';
import { harmonyGrid, isHarmonySequence, type HarmonyStep } from '../theory/harmonicRhythm';
import { getGroupCount } from '../rhythms/meter';
import type { MixerApi } from '../hooks/useMixer';
import { noteToMidi, spanishNoteName } from '../audio/piano/notes';
import { BpmStepButton } from './TransportControls';
import { getRhythmGroupIndexAtStep } from './rhythmGroupIndex';

function label(step?: HarmonyStep) {
  if (!step) return null;
  if (step.voicing) return `${step.degree} · ${symbolForStep(step)}`;
  const root = step.notes[0] ? noteToMidi(step.notes[0]) : null;
  return root === null ? step.degree : `${step.degree} · ${spanishNoteName(root)}`;
}

function upcomingChordLabel(
  enabled: boolean,
  sequence: readonly HarmonyStep[],
  active: number | undefined,
  describe: (step?: HarmonyStep) => string | null,
) {
  if (!enabled || sequence.length < 2) return null;
  return describe(sequence[((active ?? 0) + 1) % sequence.length]);
}

function QuickMutes({ mixer }: { mixer: MixerApi }) {
  return <Box sx={{ display: 'flex', gap: 0.5, overflowX: 'auto', mr: 'auto' }}>
    {mixer.visibleChannels.map(ch => <Button key={ch.id} size="small" aria-pressed={ch.isMuted}
      aria-label={`Silenciar ${mixer.channelLabels[ch.id]}`} onClick={() => mixer.toggleMute(ch.id)}
      sx={{ minHeight: 44, flexShrink: 0, textDecoration: ch.isMuted ? 'line-through' : 'none',
        color: ch.isMuted ? 'text.secondary' : 'primary.main' }}>{mixer.channelLabels[ch.id]}</Button>)}
  </Box>;
}

interface StageModeProps {
  controls?: React.ReactNode;
  open: boolean;
  mixer?: MixerApi;
  onClose: () => void;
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
}

/**
 * Music-stand view: a giant pulse and tempo, readable from a couple of metres, with only the controls needed
 * to start, stop and nudge the tempo. Fullscreen where the browser can do it (not on iPhone).
 * Reduced motion: no flashing, the lit beat just changes colour and size.
 *
 * (ES) Modo escenario / atril: pulso y BPM gigantes. Pantalla completa solo donde existe.
 */
/** The stage itself: only mounted while it is open, so the pulse subscriptions cost nothing the rest of the time. */
const StageContent: React.FC<Omit<StageModeProps, 'open'>> = ({ controls, onClose, pattern, mixer, bpm, isPlaying, isPaused = false, pausePending = false, rehearsalActive = false, tempoLocked, onTogglePlay, onPause, onResume, onStop, onNudgeBpm }) => {
  const fullscreen = useFullscreen();
  const step = usePlayback(s => s.step);
  const reduceMotion = usePrefersReducedMotion();
  const [sequence] = usePersistentState<HarmonyStep[]>('harmony.sequence', [], isHarmonySequence);
  const [showUpcomingChord] = useShowUpcomingChord();
  const chordIndex = usePlayback(s => s.chordIndex);
  const active = harmonyGrid(sequence, pattern.timeSignature, pattern.grouping).indices[chordIndex];
  const describe = (step?: HarmonyStep) => controls && step ? `${step.degree} · ${symbolForStep(step)}` : label(step);
  const chordLabel = controls ? describe(sequence[active ?? 0]) : isPlaying && label(sequence[active]);
  const upcoming = upcomingChordLabel(showUpcomingChord, sequence, active, describe);

  const beats = getGroupCount(pattern.timeSignature, pattern.grouping);
  // Wraps, so a transient out-of-range step can never read "Pulso 5 de 4".
  const current = isPlaying && beats > 0 ? getRhythmGroupIndexAtStep(pattern, step) : -1;
  const downbeat = current === 0;

  const close = () => {
    void exitFullscreen();
    onClose();
  };

  return (
    <>
      <Box
        className="stage-mode-content"
        data-downbeat={downbeat}
        sx={{
          height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', boxSizing: 'border-box',
          pt: 'calc(8px + env(safe-area-inset-top, 0px))', pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          pl: 'calc(16px + env(safe-area-inset-left, 0px))', pr: 'calc(16px + env(safe-area-inset-right, 0px))',
          // The screen flashes softly on the downbeat; with reduced motion only the circles change.
          bgcolor: downbeat && !reduceMotion ? 'var(--skin-elevated)' : 'var(--skin-bg)',
          transition: reduceMotion ? 'none' : 'background-color 0.12s ease-out',
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
          {mixer && <QuickMutes mixer={mixer} />}
          {fullscreen.supported && (
            <IconButton aria-label={fullscreen.active ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={() => { void (fullscreen.active ? fullscreen.exit() : fullscreen.enter()); }} sx={{ color: 'text.secondary', minWidth: 44, minHeight: 44 }}>
              {fullscreen.active ? <FullscreenExitIcon /> : <FullscreenIcon />}
            </IconButton>
          )}
          <Button onClick={close} startIcon={<CloseIcon />} aria-label="Salir del modo escenario" data-testid="stage-close" sx={{ color: 'text.secondary', minHeight: 44, textTransform: 'none' }}>
            Salir
          </Button>
        </Box>

        {controls}
        <Box sx={{
          flex: 1, minHeight: controls ? 166 : 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: chordLabel ? '1vmin' : 'min(2.5vmin, 20px)', textAlign: 'center',
          '@media(max-height:480px) and (min-width:640px)': { minHeight: 0, gap: 0 },
        }}>
          <Box role="img" aria-label={isPlaying ? `Pulso ${current + 1} de ${beats}` : `${beats} pulsos por compás`} data-testid="stage-beats" sx={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 'min(3vmin, 28px)' }}>
            {Array.from({ length: beats }, (_, i) => {
              const lit = i === current;
              const size = `clamp(32px, ${Math.min(16, 90 / beats)}vmin, var(--stage-beat-limit, 140px))`;
              return (
                <Box
                  key={i}
                  aria-hidden
                  data-active={lit}
                  sx={{
                    width: size, height: size, borderRadius: '50%',
                    bgcolor: lit ? (i === 0 ? 'var(--skin-accent-strong)' : 'var(--skin-accent)') : 'rgba(255,255,255,0.14)',
                    boxShadow: lit && !reduceMotion ? '0 0 40px rgba(var(--skin-accent-rgb), 0.7)' : 'none',
                    transform: lit ? 'scale(1.12)' : 'none',
                    transition: reduceMotion ? 'none' : 'background-color 0.06s, transform 0.06s',
                  }}
                />
              );
            })}
          </Box>

          <Typography data-testid="stage-bpm" aria-label={`${bpm} BPM`} sx={{ fontFamily: '"Share Tech Mono", monospace', fontWeight: 900, color: 'var(--skin-accent)', lineHeight: 1, fontSize: chordLabel ? 'clamp(var(--stage-bpm-min, 80px), 19vmin, var(--stage-bpm-max, 180px))' : 'clamp(80px, 30vmin, 340px)' }}>
            {bpm}
          </Typography>
          <Typography sx={{ ...(controls && { '@media(max-height:480px)': { display: 'none' } }), color: 'text.primary', fontWeight: 700, fontSize: 'clamp(18px, 4.5vmin, 44px)' }}>
            {pattern.name}
          </Typography>
          {chordLabel && (
            <Typography data-testid="stage-chord" sx={{ color: 'var(--skin-accent-strong)', fontWeight: 800, fontSize: 'clamp(var(--stage-chord-min, 28px), 8vmin, var(--stage-chord-max, 84px))', lineHeight: 1.1 }}>
              {chordLabel}
              {upcoming && <Box component="span" sx={{ ml: 2, fontSize: '0.58em', color: 'text.secondary' }}>Sigue {upcoming}</Box>}
            </Typography>
          )}
        </Box>

        <Box className="stage-transport" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'min(4vmin, 32px)' }}>
          <BpmStepButton direction={-1} onStep={onNudgeBpm} disabled={tempoLocked} size={48} testId="stage-bpm-down" />
          {rehearsalActive ? <Box className="stage-transport__rehearsal" sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0, maxWidth: 420 }}>
            {isPaused ? <Button className="stage-transport__action" variant="contained" onClick={onResume} disabled={pausePending} aria-label="Reanudar ensayo" data-testid="stage-resume" startIcon={<PlayArrowIcon sx={{ fontSize: 32 }} />} sx={{ height: 72, flex: 1, minWidth: 0, borderRadius: 3, fontWeight: 900, fontSize: '1.1rem' }}><span className="stage-transport__action-label">REANUDAR</span></Button>
              : isPlaying ? <Button className="stage-transport__action" variant="contained" onClick={onPause} disabled={pausePending} aria-label={pausePending ? 'Pausa al final del compás' : 'Pausar ensayo'} data-testid="stage-pause" startIcon={<PauseIcon sx={{ fontSize: 32 }} />} sx={{ height: 72, flex: 1, minWidth: 0, borderRadius: 3, fontWeight: 900, fontSize: '1.1rem', bgcolor: 'var(--skin-accent-strong)' }}><span className="stage-transport__action-label">{pausePending ? 'PAUSANDO' : 'PAUSAR'}</span></Button>
                : <Button className="stage-transport__action" variant="contained" onClick={onTogglePlay} aria-label="Iniciar ensayo" data-testid="stage-play-toggle" startIcon={<PlayArrowIcon sx={{ fontSize: 32 }} />} sx={{ height: 72, flex: 1, minWidth: 0, borderRadius: 3, fontWeight: 900, fontSize: '1.1rem' }}><span className="stage-transport__action-label">INICIAR</span></Button>}
            <Button variant="outlined" onClick={onStop} disabled={!isPlaying && !isPaused && !pausePending} aria-label="Detener ensayo" data-testid="stage-stop" sx={{ height: 72, minWidth: 64, px: 1, borderRadius: 3, color: '#ff7777', borderColor: 'rgba(255,100,100,.5)' }}><StopIcon sx={{ fontSize: 32 }} /></Button>
          </Box> : <Button
            variant="contained"
            onClick={onTogglePlay}
            aria-pressed={isPlaying}
            aria-label={isPlaying ? 'Detener (Espacio)' : 'Iniciar (Espacio)'}
            data-testid="stage-play-toggle"
            startIcon={isPlaying ? <StopIcon sx={{ fontSize: 32 }} /> : <PlayArrowIcon sx={{ fontSize: 32 }} />}
            sx={{
              height: 72, flex: 1, minWidth: 0, maxWidth: 320, borderRadius: 3, fontWeight: 900, fontSize: '1.2rem', letterSpacing: '0.08em',
              background: isPlaying ? 'linear-gradient(135deg, #d32f2f 0%, #b71c1c 100%)' : 'linear-gradient(135deg, var(--skin-accent-strong) 0%, var(--skin-accent) 100%)',
              color: isPlaying ? '#fff' : 'var(--skin-accent-text)',
            }}
          >
            {isPlaying ? 'DETENER' : 'INICIAR'}
          </Button>}
          <BpmStepButton direction={1} onStep={onNudgeBpm} disabled={tempoLocked} size={48} testId="stage-bpm-up" />
        </Box>
      </Box>
    </>
  );
};

export const StageMode: React.FC<StageModeProps> = ({ open, onClose, ...rest }) => (
  <Dialog
    fullScreen
    open={open}
    onClose={() => { void exitFullscreen(); onClose(); }}
    slotProps={{ paper: { 'data-testid': 'stage-mode', 'aria-label': 'Modo escenario' } as never }}
    sx={{ '& .MuiDialog-paper': { bgcolor: 'var(--skin-bg)', backgroundImage: 'none' } }}
  >
    {open && <StageContent onClose={onClose} {...rest} />}
  </Dialog>
);
