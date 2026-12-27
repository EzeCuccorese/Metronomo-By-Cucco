const DEFAULT_MINUTES = { focus: 25, rest: 5 };
const MIN_MINUTES = 1;
const MAX_MINUTES = 60;
const TICK_MS = 250;

export function createTimer(onChange) {
  const durations = {
    focus: DEFAULT_MINUTES.focus * 60,
    rest: DEFAULT_MINUTES.rest * 60,
  };
  let mode = 'focus';
  let running = false;
  let remainingMs = durations[mode] * 1000;
  let endAt = 0;
  let intervalId = null;

  function read() {
    return {
      mode,
      running,
      remaining: Math.ceil(Math.max(0, remainingMs) / 1000),
      duration: durations[mode],
    };
  }

  function emit() {
    if (typeof onChange === 'function') onChange(read());
  }

  function stopInterval() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function pause(nextRemainingMs) {
    stopInterval();
    running = false;
    endAt = 0;
    remainingMs = Math.max(0, nextRemainingMs);
  }

  function switchPhasePaused() {
    mode = mode === 'focus' ? 'rest' : 'focus';
    pause(durations[mode] * 1000);
  }

  function tick() {
    if (!running) return;
    const prevSec = Math.ceil(remainingMs / 1000);
    const nextMs = Math.max(0, endAt - Date.now());
    if (nextMs === 0) {
      switchPhasePaused();
      emit();
      return;
    }
    remainingMs = nextMs;
    if (Math.ceil(nextMs / 1000) !== prevSec) {
      emit();
    }
  }

  function toggle() {
    if (running) {
      const nextMs = Math.max(0, endAt - Date.now());
      if (nextMs === 0) switchPhasePaused();
      else pause(nextMs);
      emit();
      return;
    }
    if (remainingMs <= 0) remainingMs = durations[mode] * 1000;
    running = true;
    endAt = Date.now() + remainingMs;
    intervalId = setInterval(tick, TICK_MS);
    emit();
  }

  function reset() {
    pause(durations[mode] * 1000);
    emit();
  }

  function select(nextMode) {
    if (nextMode !== 'focus' && nextMode !== 'rest') return;
    mode = nextMode;
    pause(durations[mode] * 1000);
    emit();
  }

  function setMinutes(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value)) return;
    const clamped = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(value)));
    durations[mode] = clamped * 60;
    pause(durations[mode] * 1000);
    emit();
  }

  return { toggle, reset, select, setMinutes, read };
}
