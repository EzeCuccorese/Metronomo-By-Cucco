import { createPlayer } from './audio.js';
import { createTimer } from './timer.js';

const el = (id) => document.getElementById(id);
const click = (id, action) => el(id).addEventListener('click', action);
const pressed = (id, active) => el(id).setAttribute('aria-pressed', String(active));
const state = {
  bpm: 84,
  style: 'zamba',
  muted: { click: false, drums: false, harmony: false },
  chords: ['Am', 'Dm', 'E7', 'Am'],
};
const voices = { click: 'click', drums: 'drums', pad: 'harmony' };
const storageKey = 'cucco-prototype-last';
const available = ['Am', 'Dm', 'E7', 'C', 'F', 'G7', 'Em'];
let playing = false;
let bar = 0;
let beat = 0;
const player = createPlayer((pulse, measure) => {
  beat = pulse;
  bar = measure;
  drawPulse();
});

function drawPulse() {
  const count = state.style === 'zamba' ? 3 : 4;
  el('meter').textContent = count + '/4';
  if (el('beats').childElementCount !== count) {
    el('beats').replaceChildren(...Array.from({ length: count }, () => document.createElement('i')));
  }
  for (const [index, dot] of [...el('beats').children].entries()) {
    dot.classList.toggle('lit', playing && index === beat);
  }
  for (const [index, chord] of [...el('chords').children].entries()) {
    chord.classList.toggle('current', index === bar);
  }
  el('now').textContent = state.style === 'click' ? state.bpm : state.chords[bar];
  el('next').textContent = state.style === 'click' ? 'BPM' : state.chords[(bar + 1) % 4];
}

function refresh() {
  el('style').value = state.style;
  el('tempo').textContent = state.bpm;
  el('stage-tempo').textContent = state.bpm + ' BPM · ' + (state.style === 'zamba' ? '3/4' : '4/4');
  el('scale').style.setProperty('--angle', ((state.bpm - 30) / 210) * 220 - 110 + 'deg');
  el('chords').replaceChildren(
    ...state.chords.map((name) => {
      const cell = document.createElement('span');
      cell.textContent = name;
      return cell;
    }),
  );
  document.body.classList.toggle('solo', state.style === 'click');
  for (const [id, voice] of Object.entries(voices)) {
    const button = el(id);
    button.disabled = id !== 'click' && state.style === 'click';
    pressed(id, state.muted[voice]);
    button.setAttribute('aria-label', 'Silenciar ' + button.textContent);
    button.title = (state.muted[voice] ? 'Activar ' : 'Silenciar ') + button.textContent;
  }
  drawPulse();
  if (playing) {
    player.update(state);
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      el('error').textContent = 'Este navegador no permite guardar la sesión para retomarla.';
    }
  }
}

async function togglePlay() {
  playing = !playing;
  pressed('play', playing);
  el('action').textContent = playing ? 'Detener' : 'Iniciar';
  el('error').textContent = '';
  if (!playing) {
    player.stop();
    beat = bar = 0;
    drawPulse();
    return;
  }
  try {
    await player.start(state);
    refresh();
  } catch {
    if (playing) await togglePlay();
    el('error').textContent = 'No se pudo iniciar el audio. Revisá el permiso del navegador.';
  }
}

function tempo(value) {
  state.bpm = Math.min(240, Math.max(30, Math.round(value)));
  refresh();
}
const taps = [];
click('tap', () => {
  const time = performance.now();
  if (time - taps.at(-1) > 2200) taps.length = 0;
  taps.push(time);
  if (taps.length > 5) taps.shift();
  if (taps.length > 1) tempo((60000 * (taps.length - 1)) / (time - taps[0]));
});
click('faster', () => tempo(state.bpm + 1));
click('slower', () => tempo(state.bpm - 1));
click('play', togglePlay);
el('style').onchange = () => {
  state.style = el('style').value;
  if (state.style === 'click') state.muted.click = false;
  refresh();
};
for (const [id, voice] of Object.entries(voices))
  click(id, () => {
    state.muted[voice] = !state.muted[voice];
    refresh();
  });

function stage(active) {
  document.body.classList.toggle('stage', active);
  el('play').focus({ preventScroll: true });
}
click('stage', () => stage(true));
click('exit-stage', () => stage(false));
click('rhythm', () => {
  el('style').focus();
  el('style').showPicker?.();
});
click('mix', () => {
  el('click').focus();
  el('click').scrollIntoView({ block: 'nearest' });
});
function edit() {
  el('fields').replaceChildren(
    ...state.chords.map((name, index) => {
      const field = document.createElement('select');
      field.setAttribute('aria-label', 'Compás ' + (index + 1));
      for (const option of available) field.add(new Option(option, option));
      field.value = name;
      return field;
    }),
  );
  el('editor').showModal();
}
click('stage-edit', edit);
click('edit', edit);
click('harmony', edit);
el('editor').querySelector('form').onsubmit = () => {
  state.chords = [...el('fields').children].map((field) => field.value);
  if (state.style === 'click') state.style = 'zamba';
  refresh();
};
document
  .querySelectorAll('.close')
  .forEach((button) => (button.onclick = () => button.closest('dialog').close()));

function renderTimer({ mode, running, remaining, duration }) {
  const time = [Math.floor(remaining / 60), remaining % 60].map((v) => String(v).padStart(2, '0')).join(':');
  el('digits').textContent = time;
  el('clock').querySelector('span').textContent = time;
  el('phase').textContent = mode === 'rest' ? 'Descanso' : running ? 'Foco' : '';
  el('clock').classList.toggle('active', running);
  el('clock').setAttribute('aria-label', (mode === 'rest' ? 'Descanso ' : 'Foco ') + time);
  pressed('focus', mode === 'focus');
  pressed('rest', mode === 'rest');
  pressed('timer-toggle', running);
  el('timer-toggle').textContent = running ? 'Pausar temporizador' : 'Iniciar temporizador';
  el('less').disabled = running || duration <= 60;
  el('more').disabled = running || duration >= 3600;
}
const timer = createTimer(renderTimer);
renderTimer(timer.read());
for (const id of ['clock', 'study']) click(id, () => el('timer').showModal());
for (const id of ['rest', 'focus'])
  click(id, () => {
    if (timer.read().mode !== id) timer.select(id);
  });
click('timer-toggle', timer.toggle);
click('reset', timer.reset);
click('less', () => timer.setMinutes(timer.read().duration / 60 - 1));
click('more', () => timer.setMinutes(timer.read().duration / 60 + 1));
function usesNativeKeys(event) {
  return (
    document.querySelector('dialog[open]') ||
    event.target.matches('select') ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  );
}
document.addEventListener('keydown', (event) => {
  if (usesNativeKeys(event)) return;
  if (event.key === 'Escape' && document.body.classList.contains('stage')) stage(false);
  if (event.key === ' ' && !event.target.matches('button')) {
    event.preventDefault();
    if (!event.repeat) void togglePlay();
  }
  if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    tempo(state.bpm + (event.key === 'ArrowUp' ? 1 : -1));
  }
});

function isTempo(bpm) {
  return Number.isInteger(bpm) && bpm >= 30 && bpm <= 240;
}
function isProgression(chords) {
  return Array.isArray(chords) && chords.length === 4 && chords.every((c) => available.includes(c));
}
function offerResume() {
  let last;
  try {
    last = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    return;
  }
  if (!last || !isTempo(last.bpm) || !isProgression(last.chords)) return;
  if (!Object.values(voices).every((key) => typeof last.muted?.[key] === 'boolean')) return;
  const style = [...el('style').options].find((o) => o.value === last.style);
  if (!style) return;
  el('resume').hidden = false;
  el('resume').textContent = 'Retomar · ' + style.text + ' · ' + last.bpm + ' BPM';
  click('resume', () => {
    Object.assign(state, { style: last.style, bpm: last.bpm, muted: { ...last.muted }, chords: last.chords });
    refresh();
    el('resume').hidden = true;
    if (!playing) void togglePlay();
  });
}
const ticks = Array.from(
  { length: 61 },
  (_, i) =>
    '<path transform="rotate(' + ((i * 220) / 60 - 110) + ' 160 151)" d="M160 6v' + (i % 5 ? 9 : 19) + '"/>',
);
el('scale').innerHTML = ticks.join('') + '<path class="marker" d="M160 5v25"/>';
offerResume();
refresh();
