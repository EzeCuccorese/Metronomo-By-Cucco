const LOOKAHEAD_SEC = 0.1;
const TICK_MS = 25;
const MIN_BPM = 30;
const MAX_BPM = 300;
const STYLES = new Set(['click', 'zamba', 'bossa', 'rock']);

const CHORD_VOICINGS = {
  Am: [110.0, 220.0, 261.63, 329.63],
  Dm: [146.83, 220.0, 293.66, 349.23],
  E7: [164.81, 207.65, 246.94, 293.66],
  C: [130.81, 196.0, 261.63, 329.63],
  F: [174.61, 220.0, 261.63, 349.23],
  G7: [196.0, 246.94, 293.66, 349.23],
  Em: [164.81, 196.0, 246.94, 329.63],
};

const DEFAULT_SETTINGS = {
  bpm: 90,
  style: 'click',
  muted: { click: false, drums: false, harmony: false },
  chords: ['Am', 'Dm', 'E7', 'Am'],
};

function normalizeSettings(input) {
  const src = input && typeof input === 'object' ? input : DEFAULT_SETTINGS;
  const rawBpm = Number(src.bpm);
  const bpm = Number.isFinite(rawBpm) ? Math.min(MAX_BPM, Math.max(MIN_BPM, rawBpm)) : DEFAULT_SETTINGS.bpm;
  const style = STYLES.has(src.style) ? src.style : DEFAULT_SETTINGS.style;
  const rawMuted = src.muted && typeof src.muted === 'object' ? src.muted : {};
  const chords =
    Array.isArray(src.chords) && src.chords.length > 0
      ? src.chords.filter((c) => typeof c === 'string' && c in CHORD_VOICINGS)
      : [];

  return {
    bpm,
    style,
    muted: {
      click: Boolean(rawMuted.click),
      drums: Boolean(rawMuted.drums),
      harmony: Boolean(rawMuted.harmony),
    },
    chords: chords.length > 0 ? chords : DEFAULT_SETTINGS.chords,
  };
}

function beatsPerBarFor(style) {
  return style === 'zamba' ? 3 : 4;
}

function createNoiseBuffer(ctx) {
  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createPlayer(onBeat) {
  let ctx = null;
  let noiseBuffer = null;
  let runGain = null;
  let clickBus = null;
  let drumsBus = null;
  let harmonyBus = null;

  let settings = normalizeSettings(DEFAULT_SETTINGS);
  let isPlaying = false;
  let runId = 0;
  let schedulerTimer = null;
  let nextBeatTime = 0;
  let beatIndex = 0;
  let barIndex = 0;

  const beatTimers = new Set();
  const activeSources = new Set();

  function trackSource(node, stopTime) {
    activeSources.add(node);
    const cleanup = () => activeSources.delete(node);
    node.onended = cleanup;
    node.stop(stopTime);
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      ctx = new AudioCtx();
      noiseBuffer = createNoiseBuffer(ctx);
    }
    return ctx;
  }

  function applyBusGains() {
    if (!ctx || !clickBus || !drumsBus || !harmonyBus) return;
    const now = ctx.currentTime;
    clickBus.gain.setTargetAtTime(settings.muted.click ? 0 : 1, now, 0.01);
    drumsBus.gain.setTargetAtTime(settings.muted.drums ? 0 : 1, now, 0.01);
    harmonyBus.gain.setTargetAtTime(settings.muted.harmony ? 0 : 1, now, 0.02);
  }

  function teardownRun() {
    if (schedulerTimer !== null) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }

    for (const timer of beatTimers) {
      clearTimeout(timer);
    }
    beatTimers.clear();

    if (runGain && ctx) {
      try {
        runGain.gain.cancelScheduledValues(ctx.currentTime);
        runGain.gain.setValueAtTime(0, ctx.currentTime);
        runGain.disconnect();
      } catch {
        console.warn('Audio output already disconnected');
      }
    }

    for (const node of activeSources) {
      try {
        node.onended = null;
        node.stop();
      } catch {
        console.warn('Audio source already stopped');
      }
    }
    activeSources.clear();

    runGain = null;
    clickBus = null;
    drumsBus = null;
    harmonyBus = null;
  }

  function playClick(time, accent) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = accent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(accent ? 1040 : 780, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(accent ? 0.28 : 0.18, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);

    osc.connect(gain);
    gain.connect(clickBus);
    osc.start(time);
    trackSource(osc, time + 0.07);
  }

  function playKick(time, level) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.12);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);

    osc.connect(gain);
    gain.connect(drumsBus);
    osc.start(time);
    trackSource(osc, time + 0.22);
  }

  function playRim(time, level) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, time);
    osc.frequency.exponentialRampToValueAtTime(410, time + 0.03);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

    osc.connect(gain);
    gain.connect(drumsBus);
    osc.start(time);
    trackSource(osc, time + 0.06);
  }

  function playNoiseHit(time, level, freq, duration, filterType) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(drumsBus);
    src.start(time);
    trackSource(src, time + duration + 0.02);
  }

  function playSnare(time, level) {
    playNoiseHit(time, level, 1800, 0.11, 'bandpass');
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, time);
    osc.frequency.exponentialRampToValueAtTime(110, time + 0.05);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level * 0.45, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);

    osc.connect(gain);
    gain.connect(drumsBus);
    osc.start(time);
    trackSource(osc, time + 0.09);
  }

  function playHat(time, level) {
    playNoiseHit(time, level, 7200, 0.045, 'highpass');
  }

  function playBossa(time, beat, beatDur) {
    if (beat === 0) {
      playKick(time, 0.32);
      playRim(time, 0.2);
      playHat(time, 0.055);
    } else if (beat === 1) {
      playHat(time, 0.045);
      playKick(time + beatDur * 0.5, 0.2);
      playRim(time + beatDur * 0.5, 0.16);
    } else if (beat === 2) {
      playKick(time, 0.28);
      playHat(time, 0.055);
      playRim(time + beatDur * 0.5, 0.12);
    } else {
      playHat(time, 0.045);
      playRim(time + beatDur * 0.5, 0.15);
      playKick(time + beatDur * 0.5, 0.16);
    }
    return;
  }

  function playPercussion(time, beat, style, beatDur) {
    if (style === 'zamba') {
      if (beat === 0) {
        playRim(time, 0.24);
        playHat(time, 0.05);
        playKick(time + beatDur * (2 / 3), 0.2);
      } else if (beat === 1) {
        playKick(time, 0.4);
        playRim(time + beatDur * 0.5, 0.12);
      } else {
        playKick(time, 0.34);
        playRim(time, 0.15);
      }
      return;
    }

    if (style === 'bossa') return playBossa(time, beat, beatDur);
    if (style === 'rock') {
      playHat(time, beat % 2 === 0 ? 0.085 : 0.07);
      playHat(time + beatDur * 0.5, 0.045);
      if (beat === 0) {
        playKick(time, 0.46);
      } else if (beat === 1) {
        playSnare(time, 0.28);
      } else if (beat === 2) {
        playKick(time, 0.4);
        playKick(time + beatDur * 0.5, 0.24);
      } else {
        playSnare(time, 0.3);
      }
    }
  }

  function playPadChord(time, chordName, barDur) {
    const freqs = CHORD_VOICINGS[chordName];
    if (!freqs) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1050, time);

    const chordGain = ctx.createGain();
    const peak = 0.085 / Math.sqrt(freqs.length);
    const attack = Math.min(0.09, barDur * 0.15);
    const release = Math.min(0.24, barDur * 0.2);
    const sustainEnd = Math.max(time + attack + 0.02, time + barDur * 0.94);

    chordGain.gain.setValueAtTime(0.0001, time);
    chordGain.gain.linearRampToValueAtTime(peak, time + attack);
    chordGain.gain.setValueAtTime(peak, sustainEnd);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, sustainEnd + release);

    filter.connect(chordGain);
    chordGain.connect(harmonyBus);

    const stopTime = sustainEnd + release + 0.04;
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      osc.connect(filter);
      osc.start(time);
      trackSource(osc, stopTime);
    });
  }

  function scheduleBeatCallback(time, beat, bar, token) {
    if (typeof onBeat !== 'function') return;
    const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
    const timer = setTimeout(() => {
      beatTimers.delete(timer);
      if (!isPlaying || token !== runId) return;
      onBeat(beat, bar);
    }, delayMs);
    beatTimers.add(timer);
  }

  function scheduleStep(token) {
    const { bpm, style, muted, chords } = settings;
    const beatsPerBar = beatsPerBarFor(style);
    if (beatIndex >= beatsPerBar) {
      beatIndex = 0;
    }

    const beatDur = 60 / bpm;
    const barDur = beatDur * beatsPerBar;
    const currentBeat = beatIndex;
    const currentBar = barIndex;
    const time = nextBeatTime;

    if (!muted.click) {
      playClick(time, currentBeat === 0);
    }

    if (style !== 'click' && !muted.drums) {
      playPercussion(time, currentBeat, style, beatDur);
    }

    if (style !== 'click' && currentBeat === 0 && !muted.harmony) {
      const chordName = chords[currentBar % chords.length];
      playPadChord(time, chordName, barDur);
    }

    scheduleBeatCallback(time, currentBeat, currentBar, token);

    nextBeatTime += beatDur;
    beatIndex += 1;
    if (beatIndex >= beatsPerBar) {
      beatIndex = 0;
      barIndex = (barIndex + 1) % chords.length;
    }
  }

  function tick(token) {
    if (!isPlaying || token !== runId || !ctx) return;
    // Never replay a backlog of missed attacks after a background tab resumes.
    if (nextBeatTime < ctx.currentTime - 0.1) nextBeatTime = ctx.currentTime + 0.03;
    while (nextBeatTime < ctx.currentTime + LOOKAHEAD_SEC) {
      scheduleStep(token);
    }
  }

  function stop() {
    runId += 1;
    isPlaying = false;
    teardownRun();
  }

  function update(nextSettings) {
    settings = normalizeSettings(nextSettings);
    applyBusGains();
  }

  async function start(nextSettings) {
    stop();
    settings = normalizeSettings(nextSettings);

    const token = runId;
    const audioCtx = ensureContext();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    if (token !== runId) return;

    runGain = audioCtx.createGain();
    runGain.gain.setValueAtTime(1, audioCtx.currentTime);
    runGain.connect(audioCtx.destination);

    clickBus = audioCtx.createGain();
    drumsBus = audioCtx.createGain();
    harmonyBus = audioCtx.createGain();
    clickBus.connect(runGain);
    drumsBus.connect(runGain);
    harmonyBus.connect(runGain);
    applyBusGains();

    isPlaying = true;
    beatIndex = 0;
    barIndex = 0;
    nextBeatTime = audioCtx.currentTime + 0.03;

    tick(token);
    schedulerTimer = setInterval(() => tick(token), TICK_MS);
  }

  return { start, stop, update };
}
