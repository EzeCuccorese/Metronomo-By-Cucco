import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { getMeterGrouping } from '../rhythms/meter';
import { usePlayback } from '../state/PlaybackContext';
import { useHoldRepeat } from '../hooks/useHoldRepeat';

/**
 * − / + tempo button: tap to step by 1 BPM, hold to repeat (and speed up).
 * (ES) Botón − / +: un toque suma 1 BPM, mantener repite y acelera.
 */
export const BpmStepButton: React.FC<{
  direction: -1 | 1;
  onStep: (deltaBpm: number) => void;
  disabled?: boolean;
  className?: string;
  size?: number;
  testId?: string;
}> = ({ direction, onStep, disabled, className, size = 44, testId }) => {
  const handlers = useHoldRepeat((multiplier) => onStep(direction * multiplier), disabled);
  return (
    <ButtonBase
      {...handlers}
      disabled={disabled}
      className={className}
      aria-label={direction < 0 ? 'Bajar tempo' : 'Subir tempo'}
      data-testid={testId}
      sx={{
        width: size, height: size, flexShrink: 0, borderRadius: 2,
        bgcolor: 'rgba(var(--skin-accent-rgb), 0.15)', color: 'var(--skin-accent)', border: '1px solid rgba(var(--skin-accent-rgb), 0.3)',
        touchAction: 'manipulation',
        '&:hover': { bgcolor: 'rgba(var(--skin-accent-rgb), 0.3)' },
        '&:active': { bgcolor: 'rgba(var(--skin-accent-rgb), 0.45)' },
        '&.Mui-disabled': { opacity: 0.4 },
        '&:focus-visible': { outline: '2px solid var(--skin-accent)', outlineOffset: 2 },
      }}
    >
      {direction < 0 ? <RemoveIcon /> : <AddIcon />}
    </ButtonBase>
  );
};

/** One LED per beat of the bar; the current beat lights up, so the pulse is visible with the Pulso panel hidden. */
export const BeatLeds: React.FC<{ pattern: RhythmPattern; isPlaying: boolean; className?: string }> = ({ pattern, isPlaying, className }) => {
  const step = usePlayback(s => s.step);
  const beats = pattern.timeSignature[0];
  const stepsPerBeat = pattern.subdivision / beats;
  const current = isPlaying ? Math.floor(step / stepsPerBeat) : -1;
  const isSevenEight = pattern.timeSignature[0] === 7 && pattern.timeSignature[1] === 8;
  const groups = getMeterGrouping(pattern.timeSignature, pattern.grouping);
  const hasExplicitGrouping = isSevenEight && pattern.grouping !== undefined && groups.some(groupSize => groupSize > 1);
  const groupStarts = new Set<number>();
  let groupOffset = 0;
  groups.forEach((groupSize, index) => {
    if (hasExplicitGrouping && index > 0) groupStarts.add(groupOffset);
    groupOffset += groupSize;
  });
  if (hasExplicitGrouping) groupStarts.add(0);
  const currentGroup = isPlaying && hasExplicitGrouping
    ? groups.findIndex((groupSize, index) => {
        const start = groups.slice(0, index).reduce((sum, size) => sum + size, 0);
        return current >= start && current < start + groupSize;
      })
    : -1;
  const accessibleLabel = isSevenEight
    ? isPlaying
      ? `Compás 7/8, agrupación ${groups.join('+')}, pulso ${current + 1} de 7${hasExplicitGrouping ? `, grupo ${currentGroup + 1} de ${groups.length}` : ''}`
      : `Compás 7/8, agrupación ${groups.join('+')}, 7 pulsos de corchea`
    : isPlaying ? `Pulso ${current + 1} de ${beats}` : `${beats} pulsos por compás`;
  return (
    <Box className={className} role="img" aria-label={accessibleLabel} data-testid="beat-leds" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
      {Array.from({ length: beats }, (_, i) => (
        <Box
          key={i}
          aria-hidden
          data-active={i === current}
          data-group-start={hasExplicitGrouping ? groupStarts.has(i) : undefined}
          sx={{
            width: 10, height: 10, borderRadius: '50%',
            flexShrink: 0,
            marginLeft: hasExplicitGrouping && i > 0 && groupStarts.has(i) ? 2 : 0,
            outline: hasExplicitGrouping && groupStarts.has(i) ? '1px solid rgba(255,255,255,0.52)' : 'none',
            outlineOffset: 1,
            bgcolor: i === current ? (i === 0 ? 'var(--skin-accent-strong)' : 'var(--skin-accent)') : 'rgba(255,255,255,0.22)',
            boxShadow: i === current ? '0 0 8px rgba(var(--skin-accent-rgb), 0.8)' : 'none',
          }}
        />
      ))}
    </Box>
  );
};
