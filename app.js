// Христина Соловій — Тримай (3/4) • Інструмент для репетиції танцю
// Sample-accurate gapless looping via Web Audio API + 3/4 Metronome + Secret Admin Panel

const STORAGE_KEY = 'trymay_rehearsal_v1';

const DEFAULT_LYRICS = `[00:01.475]Як тобі сказати, без тебе не можу спати
[00:06.075]І місяць по кімнаті розкинув сатин
[00:11.955]Очі тобі зав'яжу і серце своє покажу
[00:17.475]Тобі про все розкажу з настільних картин
[00:23.345]Тримай мене міцно, одною рукою
[00:29.085]Так сильно і ніжно вбивай мене
[00:34.745]Віддай мені муку, своїми руками
[00:40.645]Моїми губами лікуй, лікуй себе
[01:09.695]Посеред моєї хати на мене будеш кричати
[01:15.515]Бо як же тобі порвати і в серці сліди
[01:21.165]Чи чуєш, як страшно мені у полоні
[01:27.095]Як в твоїх долонях, нема так ніде
[01:32.725]І крила так важко розправити пташці
[01:38.675]Коли бідолашку погубить любов
[01:46.405]Тримай мене міцно, одною рукою
[01:51.715]Так сильно і ніжно вбивай мене
[01:57.555]Віддай мені муку, своїми руками
[02:03.355]Моїми губами лікуй, лікуй себе
[02:32.405]Тримай мене міцно, одною рукою
[02:38.245]Так сильно і ніжно вбивай мене
[02:43.825]Віддай мені муку, своїми руками
[02:49.855]Моїми губами лікуй, лікуй себе`;

const state = {
  audioCtx: null,
  buffer: null,
  sourceNode: null,
  isPlaying: false,
  startTime: 0,
  startOffset: 0,
  currentPos: 0,
  playbackRate: 1.0,
  loopEnabled: false,
  loopA: null,
  loopB: null,
  bpm: 116,
  gridOffset: 0,
  beatsPerBar: 3,
  snapMode: 'bar3', // 'beat' | 'bar3' | 'bar6' | 'off'
  metronomeEnabled: false,
  metronomeVolume: 50, // 0..100, where 50 = 0dB (1.0), 100 = +6dB (2.0)
  lastBeatIndex: -1,
  lyrics: [],
  activeLyricIdx: -1,
  tapTimes: [],
  draggingHandle: null,
  secretBuffer: '',
  syncLineIndex: 0,
};

const els = {
  currentTime: document.getElementById('currentTime'),
  totalTime: document.getElementById('totalTime'),
  snapSelect: document.getElementById('snapSelect'),
  waveformWrapper: document.getElementById('waveformWrapper'),
  waveformCanvas: document.getElementById('waveformCanvas'),
  loopRegion: document.getElementById('loopRegion'),
  handleA: document.getElementById('handleA'),
  handleB: document.getElementById('handleB'),
  playhead: document.getElementById('playhead'),
  lyricsContainer: document.getElementById('lyricsContainer'),
  playBtn: document.getElementById('playBtn'),
  playIcon: document.getElementById('playIcon'),
  pauseIcon: document.getElementById('pauseIcon'),
  setABtn: document.getElementById('setABtn'),
  setBBtn: document.getElementById('setBBtn'),
  loopToggleBtn: document.getElementById('loopToggleBtn'),
  clearLoopBtn: document.getElementById('clearLoopBtn'),
  metroBtn: document.getElementById('metroBtn'),
  metroVolSlider: document.getElementById('metroVolSlider'),
  speedGroup: document.getElementById('speedGroup'),
  tutorialBtn: document.getElementById('tutorialBtn'),
  tourSpotlight: document.getElementById('tourSpotlight'),
  tourCard: document.getElementById('tourCard'),
  tourArrow: document.getElementById('tourArrow'),
  coachStep: document.getElementById('coachStep'),
  coachText: document.getElementById('coachText'),
  coachNextBtn: document.getElementById('coachNextBtn'),
  gotItBtn: document.getElementById('gotItBtn'),
  adminModal: document.getElementById('adminModal'),
  closeAdminBtn: document.getElementById('closeAdminBtn'),
  cancelAdminBtn: document.getElementById('cancelAdminBtn'),
  saveAdminBtn: document.getElementById('saveAdminBtn'),
  adminBpmInput: document.getElementById('adminBpmInput'),
  adminOffsetInput: document.getElementById('adminOffsetInput'),
  adminMeterSelect: document.getElementById('adminMeterSelect'),
  adminPlayBtn: document.getElementById('adminPlayBtn'),
  adminMetroBtn: document.getElementById('adminMetroBtn'),
  setOffsetNowBtn: document.getElementById('setOffsetNowBtn'),
  offsetMinusBtn: document.getElementById('offsetMinusBtn'),
  offsetPlusBtn: document.getElementById('offsetPlusBtn'),
  adminWaveWrap: document.getElementById('adminWaveWrap'),
  adminWaveCanvas: document.getElementById('adminWaveCanvas'),
  adminLrcList: document.getElementById('adminLrcList'),
  adminLyricsTextarea: document.getElementById('adminLyricsTextarea'),
  addLrcRowBtn: document.getElementById('addLrcRowBtn'),
  sortLrcBtn: document.getElementById('sortLrcBtn'),
  exportConfigBtn: document.getElementById('exportConfigBtn'),
  exportLrcBtn: document.getElementById('exportLrcBtn'),
};

function ensureAudioCtx() {
  if (!state.audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new AC({ latencyHint: 'interactive' });
  }
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume();
  }
}

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatLrcTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  const hundredths = Math.floor((sec % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function snapTime(sec) {
  if (state.snapMode === 'off' || !state.buffer) return sec;
  const beatDur = 60 / state.bpm;
  let step = beatDur;
  if (state.snapMode === 'bar3') step = beatDur * 3;
  if (state.snapMode === 'bar6') step = beatDur * 6;
  const shifted = sec - state.gridOffset;
  const snapped = Math.round(shifted / step) * step + state.gridOffset;
  return Math.max(0, Math.min(state.buffer.duration, snapped));
}

// --- Metronome (3/4) ---
function playMetronomeClick(isDownbeat, when) {
  if (!state.audioCtx) return;
  const t = when || state.audioCtx.currentTime;
  const osc = state.audioCtx.createOscillator();
  const gain = state.audioCtx.createGain();

  const volMult = state.metronomeVolume / 50; // 50% = 1.0 (0dB), 100% = 2.0 (+6dB)
  const peak = (isDownbeat ? 1.0 : 0.65) * volMult;

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(isDownbeat ? 1200 : 800, t);

  gain.gain.setValueAtTime(Math.max(0.001, peak), t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);

  osc.connect(gain);
  gain.connect(state.audioCtx.destination);
  osc.start(t);
  osc.stop(t + 0.07);
}

function checkMetronome(pos) {
  if (!state.metronomeEnabled || !state.isPlaying) return;
  const beatDur = 60 / state.bpm;
  const lookahead = 0.08; // 80ms lookahead for rock-solid mobile timing
  const beatIdx = Math.floor((pos + lookahead - state.gridOffset) / beatDur);
  if (beatIdx !== state.lastBeatIndex && beatIdx >= 0) {
    state.lastBeatIndex = beatIdx;
    const beatTrackTime = state.gridOffset + beatIdx * beatDur;
    const delta = (beatTrackTime - pos) / state.playbackRate;
    const when = state.audioCtx.currentTime + Math.max(0, delta);
    playMetronomeClick(beatIdx % state.beatsPerBar === 0, when);
  }
}

setInterval(() => {
  if (state.isPlaying && state.metronomeEnabled) {
    checkMetronome(computeCurrentPos());
  }
}, 20);

// --- Playback Engine ---
function stopSource() {
  if (state.sourceNode) {
    try {
      state.sourceNode.onended = null;
      state.sourceNode.stop();
      state.sourceNode.disconnect();
    } catch (_) {}
    state.sourceNode = null;
  }
}

async function startPlayback(offset = state.currentPos) {
  if (!state.buffer) return;
  ensureAudioCtx();
  if (state.audioCtx.state === 'suspended') {
    await state.audioCtx.resume();
  }
  stopSource();

  const src = state.audioCtx.createBufferSource();
  src.buffer = state.buffer;
  src.playbackRate.value = state.playbackRate;

  const hasValidLoop =
    state.loopEnabled &&
    state.loopA !== null &&
    state.loopB !== null &&
    state.loopB > state.loopA + 0.05;

  if (hasValidLoop) {
    src.loop = true;
    src.loopStart = state.loopA;
    src.loopEnd = state.loopB;
    if (offset < state.loopA || offset >= state.loopB) {
      offset = state.loopA;
    }
  } else {
    src.loop = false;
  }

  src.connect(state.audioCtx.destination);
  src.start(0, offset);

  src.onended = () => {
    if (state.isPlaying && !src.loop) {
      state.isPlaying = false;
      state.currentPos = 0;
      state.lastBeatIndex = -1;
      updatePlayButton();
      updateUI();
    }
  };

  state.sourceNode = src;
  state.startTime = state.audioCtx.currentTime;
  state.startOffset = offset;
  state.currentPos = offset;
  state.lastBeatIndex = -1;
  state.isPlaying = true;
  updatePlayButton();
}

function pausePlayback() {
  if (!state.isPlaying) return;
  state.currentPos = computeCurrentPos();
  stopSource();
  state.isPlaying = false;
  state.lastBeatIndex = -1;
  updatePlayButton();
}

function togglePlay() {
  ensureAudioCtx();
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume();
  }
  if (!state.buffer) {
    tryAutoLoadAudio().then(() => {
      if (state.buffer) startPlayback(state.currentPos);
    });
    return;
  }
  if (state.isPlaying) {
    pausePlayback();
  } else {
    startPlayback(state.currentPos);
  }
}

function seekTo(sec) {
  if (!state.buffer) return;
  const clamped = Math.max(0, Math.min(state.buffer.duration, sec));
  state.currentPos = clamped;
  state.lastBeatIndex = -1;
  if (state.isPlaying) {
    startPlayback(clamped);
  } else {
    updateUI();
  }
}

function computeCurrentPos() {
  if (!state.isPlaying || !state.audioCtx || !state.buffer) {
    return state.currentPos;
  }
  const elapsed = (state.audioCtx.currentTime - state.startTime) * state.playbackRate;
  let pos = state.startOffset + elapsed;

  const hasValidLoop =
    state.loopEnabled &&
    state.loopA !== null &&
    state.loopB !== null &&
    state.loopB > state.loopA + 0.05;

  if (hasValidLoop) {
    const loopLen = state.loopB - state.loopA;
    if (pos >= state.loopB) {
      pos = state.loopA + ((pos - state.loopA) % loopLen);
    }
  } else if (pos >= state.buffer.duration) {
    pos = state.buffer.duration;
  }
  return pos;
}

function applyLoopToLiveSource() {
  if (!state.isPlaying || !state.sourceNode) return;
  const hasValidLoop =
    state.loopEnabled &&
    state.loopA !== null &&
    state.loopB !== null &&
    state.loopB > state.loopA + 0.05;

  if (hasValidLoop) {
    state.sourceNode.loop = true;
    state.sourceNode.loopStart = state.loopA;
    state.sourceNode.loopEnd = state.loopB;
  } else {
    state.sourceNode.loop = false;
  }
}

function updatePlayButton() {
  els.playIcon.hidden = state.isPlaying;
  els.pauseIcon.hidden = !state.isPlaying;
}

// --- Waveform & 3/4 Grid ---
function drawWaveform() {
  const canvas = els.waveformCanvas;
  const wrapper = els.waveformWrapper;
  const dpr = window.devicePixelRatio || 1;
  const width = wrapper.clientWidth;
  const height = wrapper.clientHeight;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  if (!state.buffer) {
    ctx.fillStyle = '#8b8b98';
    ctx.font = '14px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Покладіть trymay.mp3 у папку dance-rehearsal/ або оберіть файл угорі', width / 2, height / 2);
    return;
  }

  const duration = state.buffer.duration;
  const beatDur = 60 / state.bpm;
  const totalBeats = Math.floor((duration - state.gridOffset) / beatDur);

  for (let b = 0; b <= totalBeats; b++) {
    const t = state.gridOffset + b * beatDur;
    if (t < 0 || t > duration) continue;
    const x = (t / duration) * width;
    const isBar3 = b % 3 === 0;
    const isPhrase6 = b % 6 === 0;

    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.strokeStyle = isPhrase6
      ? 'rgba(255, 255, 255, 0.28)'
      : isBar3
      ? 'rgba(255, 255, 255, 0.14)'
      : 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = isPhrase6 ? 1.5 : 1;
    ctx.stroke();
  }

  const data = state.buffer.getChannelData(0);
  const step = Math.ceil(data.length / width);
  const amp = height / 2;

  ctx.fillStyle = 'rgba(244, 244, 245, 0.45)';
  for (let i = 0; i < width; i++) {
    let min = 1.0;
    let max = -1.0;
    const startIdx = i * step;
    for (let j = 0; j < step; j++) {
      const val = data[startIdx + j];
      if (val !== undefined) {
        if (val < min) min = val;
        if (val > max) max = val;
      }
    }
    const yTop = (1 + min) * amp;
    const barH = Math.max(2, (max - min) * amp);
    ctx.fillRect(i, yTop, 1.5, barH);
  }
}

function updateLoopOverlay() {
  if (!state.buffer || state.loopA === null || state.loopB === null) {
    els.loopRegion.hidden = true;
    return;
  }
  const dur = state.buffer.duration;
  els.loopRegion.hidden = false;
  els.loopRegion.style.left = `${(state.loopA / dur) * 100}%`;
  els.loopRegion.style.width = `${((state.loopB - state.loopA) / dur) * 100}%`;
  els.loopRegion.style.opacity = state.loopEnabled ? '1' : '0.4';
}

function updateUI() {
  const pos = computeCurrentPos();
  state.currentPos = pos;

  els.currentTime.textContent = formatTime(pos);
  if (state.buffer) {
    els.playhead.style.left = `${(pos / state.buffer.duration) * 100}%`;
  }

  checkMetronome(pos);
  updateActiveLyric(pos);
}

function rafLoop() {
  if (state.isPlaying) {
    updateUI();
  }
  requestAnimationFrame(rafLoop);
}
requestAnimationFrame(rafLoop);

// --- Lyrics ---
function parseLyrics(raw) {
  const lines = raw.split(/\r?\n/);
  const parsed = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRegex)];
    const text = line.replace(timeRegex, '').trim();
    if (matches.length > 0 && text) {
      for (const m of matches) {
        const mins = parseInt(m[1], 10);
        const secs = parseInt(m[2], 10);
        const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
        parsed.push({ time: mins * 60 + secs + ms / 1000, text });
      }
    }
  }

  if (parsed.length > 0) {
    parsed.sort((a, b) => a.time - b.time);
    return parsed;
  }

  const plainLines = lines.map((l) => l.trim()).filter(Boolean);
  const dur = state.buffer ? state.buffer.duration : 180;
  const interval = dur / Math.max(1, plainLines.length);
  return plainLines.map((text, idx) => ({ time: idx * interval, text }));
}

function renderLyrics() {
  els.lyricsContainer.innerHTML = '';
  state.lyrics.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'lyric-line';
    row.dataset.idx = idx;

    const left = document.createElement('div');
    left.className = 'lyric-line-left';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'lyric-time';
    timeSpan.textContent = formatTime(item.time);

    const textSpan = document.createElement('span');
    textSpan.textContent = item.text;

    left.appendChild(timeSpan);
    left.appendChild(textSpan);

    const loopBtn = document.createElement('button');
    loopBtn.className = 'lyric-loop-btn';
    loopBtn.textContent = '↻ Петля';
    loopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextTime =
        idx + 1 < state.lyrics.length
          ? state.lyrics[idx + 1].time
          : state.buffer
          ? state.buffer.duration
          : item.time + 4;
      state.loopA = snapTime(item.time);
      state.loopB = Math.max(state.loopA + 0.5, snapTime(nextTime));
      state.loopEnabled = true;
      els.loopToggleBtn.classList.add('active');
      updateLoopOverlay();
      startPlayback(state.loopA);
    });

    row.appendChild(left);
    row.appendChild(loopBtn);

    row.addEventListener('click', () => {
      seekTo(item.time);
      if (!state.isPlaying) startPlayback(item.time);
    });

    els.lyricsContainer.appendChild(row);
  });
}

function updateActiveLyric(pos) {
  if (state.lyrics.length === 0) return;
  let activeIdx = -1;
  for (let i = 0; i < state.lyrics.length; i++) {
    if (pos >= state.lyrics[i].time - 0.05) activeIdx = i;
    else break;
  }
  if (activeIdx !== state.activeLyricIdx) {
    state.activeLyricIdx = activeIdx;
    const rows = els.lyricsContainer.querySelectorAll('.lyric-line');
    rows.forEach((r, i) => {
      if (i === activeIdx) {
        r.classList.add('active');
        r.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        r.classList.remove('active');
      }
    });
  }
}

// --- Persistence & Auto-load trymay.mp3 ---
async function loadSavedConfig() {
  try {
    const res = await fetch(`./config.json?v=${Date.now()}`);
    if (res.ok) {
      const cfg = await res.json();
      if (cfg.bpm) state.bpm = cfg.bpm;
      if (typeof cfg.gridOffset === 'number') state.gridOffset = cfg.gridOffset;
      if (cfg.beatsPerBar) state.beatsPerBar = cfg.beatsPerBar;
      if (cfg.lyricsRaw) {
        els.adminLyricsTextarea.value = cfg.lyricsRaw;
        state.lyrics = parseLyrics(cfg.lyricsRaw);
        renderLyrics();
        drawWaveform();
        return;
      }
    }
  } catch (_) {}

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const cfg = JSON.parse(raw);
      if (cfg.bpm) state.bpm = cfg.bpm;
      if (typeof cfg.gridOffset === 'number') state.gridOffset = cfg.gridOffset;
      if (cfg.beatsPerBar) state.beatsPerBar = cfg.beatsPerBar;
      if (cfg.lyricsRaw) {
        els.adminLyricsTextarea.value = cfg.lyricsRaw;
        state.lyrics = parseLyrics(cfg.lyricsRaw);
        renderLyrics();
        return;
      }
    }
  } catch (_) {}
  els.adminLyricsTextarea.value = DEFAULT_LYRICS;
  state.lyrics = parseLyrics(DEFAULT_LYRICS);
  renderLyrics();
}

function saveConfig(lyricsRaw) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      bpm: state.bpm,
      gridOffset: state.gridOffset,
      lyricsRaw,
    })
  );
}

// --- IndexedDB Audio Cache ---
function openAudioDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('trymay_audio_db', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveAudioToDB(arrayBuf) {
  try {
    const db = await openAudioDB();
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(arrayBuf, 'track');
  } catch (_) {}
}

async function loadAudioFromDB() {
  try {
    const db = await openAudioDB();
    return await new Promise((resolve) => {
      const tx = db.transaction('files', 'readonly');
      const req = tx.objectStore('files').get('track');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

async function tryAutoLoadAudio() {
  try {
    let arrayBuf = await loadAudioFromDB();
    if (!arrayBuf) {
      const res = await fetch('./trymay.mp3');
      if (!res.ok) throw new Error('Not found');
      arrayBuf = await res.arrayBuffer();
      await saveAudioToDB(arrayBuf.slice(0));
    }
    ensureAudioCtx();
    state.buffer = await new Promise((resolve, reject) => {
      state.audioCtx.decodeAudioData(arrayBuf.slice(0), resolve, reject);
    });
    els.totalTime.textContent = formatTime(state.buffer.duration);
    drawWaveform();
    updateUI();
  } catch (_) {
    drawWaveform();
  }
}

// --- Admin Panel ---
function drawAdminWaveform() {
  const canvas = els.adminWaveCanvas;
  const wrap = els.adminWaveWrap;
  if (!canvas || !wrap) return;
  const dpr = window.devicePixelRatio || 1;
  const width = wrap.clientWidth || 580;
  const height = 96;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  if (!state.buffer) {
    ctx.fillStyle = '#8b8b98';
    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Завантажте трек, щоб бачити хвилю', width / 2, height / 2);
    return;
  }

  // Zoomed window: 16 seconds starting from max(0, gridOffset - 2)
  const winStart = Math.max(0, state.gridOffset - 2);
  const winDur = Math.min(16, state.buffer.duration - winStart);
  const winEnd = winStart + winDur;

  const data = state.buffer.getChannelData(0);
  const sr = state.buffer.sampleRate;
  const startSample = Math.floor(winStart * sr);
  const endSample = Math.floor(winEnd * sr);
  const step = Math.max(1, Math.floor((endSample - startSample) / width));
  const amp = height / 2;

  ctx.fillStyle = 'rgba(244, 244, 245, 0.45)';
  for (let i = 0; i < width; i++) {
    let min = 1.0;
    let max = -1.0;
    const idx = startSample + i * step;
    for (let j = 0; j < step; j++) {
      const v = data[idx + j];
      if (v !== undefined) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    ctx.fillRect(i, (1 + min) * amp, 1.5, Math.max(2, (max - min) * amp));
  }

  // Draw Grid over zoomed window
  const beatDur = 60 / state.bpm;
  const firstBeat = Math.floor((winStart - state.gridOffset) / beatDur);
  const lastBeat = Math.ceil((winEnd - state.gridOffset) / beatDur);

  for (let b = firstBeat; b <= lastBeat; b++) {
    const t = state.gridOffset + b * beatDur;
    if (t < winStart || t > winEnd) continue;
    const x = ((t - winStart) / winDur) * width;
    const isBar = ((b % state.beatsPerBar) + state.beatsPerBar) % state.beatsPerBar === 0;

    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.strokeStyle = b === 0 ? '#ff4757' : isBar ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = b === 0 ? 2 : isBar ? 1.5 : 1;
    ctx.stroke();
  }
}

let adminDragging = false;
let adminDragStartX = 0;
let adminDragStartOffset = 0;

els.adminWaveWrap.addEventListener('mousedown', (e) => {
  if (!state.buffer) return;
  adminDragging = true;
  adminDragStartX = e.clientX;
  adminDragStartOffset = state.gridOffset;
});

window.addEventListener('mousemove', (e) => {
  if (!adminDragging || !state.buffer) return;
  const dx = e.clientX - adminDragStartX;
  const width = els.adminWaveWrap.clientWidth || 580;
  const secPerPx = 16 / width;
  state.gridOffset = Math.max(0, adminDragStartOffset + dx * secPerPx);
  els.adminOffsetInput.value = state.gridOffset.toFixed(2);
  drawAdminWaveform();
  drawWaveform();
});

window.addEventListener('mouseup', () => {
  adminDragging = false;
});

function renderAdminLrcList() {
  const list = els.adminLrcList;
  if (!list) return;
  list.innerHTML = '';

  const items = parseLyrics(els.adminLyricsTextarea.value);
  items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'admin-lrc-row';

    const timeInput = document.createElement('input');
    timeInput.className = 'admin-lrc-time';
    timeInput.value = formatLrcTime(item.time);

    const textInput = document.createElement('input');
    textInput.className = 'admin-lrc-text';
    textInput.value = item.text;

    const syncFromInputs = () => {
      const rows = [...list.querySelectorAll('.admin-lrc-row')];
      els.adminLyricsTextarea.value = rows
        .map((r) => `[${r.querySelector('.admin-lrc-time').value}]${r.querySelector('.admin-lrc-text').value}`)
        .join('\n');
    };

    timeInput.addEventListener('change', syncFromInputs);
    textInput.addEventListener('input', syncFromInputs);

    const stampBtn = document.createElement('button');
    stampBtn.className = 'admin-row-btn';
    stampBtn.textContent = '⏱';
    stampBtn.title = 'Зафіксувати поточний час треку';
    stampBtn.addEventListener('click', () => {
      timeInput.value = formatLrcTime(computeCurrentPos());
      syncFromInputs();
    });

    const playRowBtn = document.createElement('button');
    playRowBtn.className = 'admin-row-btn';
    playRowBtn.textContent = '▶';
    playRowBtn.title = 'Перейти до цього часу';
    playRowBtn.addEventListener('click', () => {
      const m = timeInput.value.match(/^(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
      if (m) {
        const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0);
        seekTo(sec);
        if (!state.isPlaying) startPlayback(sec);
      }
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'admin-row-btn';
    delBtn.textContent = '✕';
    delBtn.title = 'Видалити рядок';
    delBtn.addEventListener('click', () => {
      row.remove();
      syncFromInputs();
    });

    row.appendChild(timeInput);
    row.appendChild(stampBtn);
    row.appendChild(playRowBtn);
    row.appendChild(textInput);
    row.appendChild(delBtn);
    list.appendChild(row);
  });
}

function openAdminPanel() {
  els.adminBpmInput.value = state.bpm;
  els.adminOffsetInput.value = state.gridOffset.toFixed(2);
  els.adminMeterSelect.value = String(state.beatsPerBar);
  renderAdminLrcList();
  els.adminModal.hidden = false;
  requestAnimationFrame(drawAdminWaveform);
}

els.adminPlayBtn.addEventListener('click', togglePlay);
els.adminMetroBtn.addEventListener('click', () => {
  toggleMetronome();
  els.adminMetroBtn.classList.toggle('btn-accent', state.metronomeEnabled);
});

els.setOffsetNowBtn.addEventListener('click', () => {
  const pos = computeCurrentPos();
  state.gridOffset = pos;
  els.adminOffsetInput.value = pos.toFixed(2);
  drawWaveform();
});

els.offsetMinusBtn.addEventListener('click', () => {
  const val = (parseFloat(els.adminOffsetInput.value) || 0) - 0.05;
  state.gridOffset = Math.max(0, val);
  els.adminOffsetInput.value = state.gridOffset.toFixed(2);
  drawWaveform();
});

els.offsetPlusBtn.addEventListener('click', () => {
  const val = (parseFloat(els.adminOffsetInput.value) || 0) + 0.05;
  state.gridOffset = val;
  els.adminOffsetInput.value = state.gridOffset.toFixed(2);
  drawWaveform();
});

els.closeAdminBtn.addEventListener('click', () => (els.adminModal.hidden = true));
els.cancelAdminBtn.addEventListener('click', () => (els.adminModal.hidden = true));

els.saveAdminBtn.addEventListener('click', () => {
  const bpm = parseInt(els.adminBpmInput.value, 10);
  if (bpm >= 40 && bpm <= 240) {
    state.bpm = bpm;
  }
  const offset = parseFloat(els.adminOffsetInput.value);
  if (!isNaN(offset)) state.gridOffset = offset;
  state.beatsPerBar = parseInt(els.adminMeterSelect.value, 10) || 3;

  const raw = els.adminLyricsTextarea.value;
  state.lyrics = parseLyrics(raw);
  saveConfig(raw);
  renderLyrics();
  drawWaveform();
  updateUI();
  els.adminModal.hidden = true;
});

els.addLrcRowBtn.addEventListener('click', () => {
  const stamp = `[${formatLrcTime(computeCurrentPos())}]♪ Програш`;
  const cur = els.adminLyricsTextarea.value.trim();
  els.adminLyricsTextarea.value = cur ? `${cur}\n${stamp}` : stamp;
  renderAdminLrcList();
  els.adminLrcList.scrollTop = els.adminLrcList.scrollHeight;
});

els.sortLrcBtn.addEventListener('click', () => {
  const lines = els.adminLyricsTextarea.value.split(/\r?\n/).filter((l) => l.trim());
  const parseLineTime = (line) => {
    const m = line.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/);
    if (!m) return Infinity;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0);
  };
  lines.sort((a, b) => parseLineTime(a) - parseLineTime(b));
  els.adminLyricsTextarea.value = lines.join('\n');
  renderAdminLrcList();
});

els.exportConfigBtn.addEventListener('click', () => {
  const cfg = {
    bpm: parseInt(els.adminBpmInput.value, 10) || state.bpm,
    gridOffset: parseFloat(els.adminOffsetInput.value) || 0,
    beatsPerBar: parseInt(els.adminMeterSelect.value, 10) || 3,
    lyricsRaw: els.adminLyricsTextarea.value,
  };
  const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'config.json';
  a.click();
});

els.exportLrcBtn.addEventListener('click', () => {
  const blob = new Blob([els.adminLyricsTextarea.value], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'trymay.lrc';
  a.click();
});

// --- Controls ---
els.playBtn.addEventListener('click', togglePlay);

els.snapSelect.addEventListener('change', (e) => {
  state.snapMode = e.target.value;
});

function setLoopA(sec) {
  if (!state.buffer) return;
  const snapped = snapTime(sec);
  state.loopA = snapped;
  if (state.loopB === null || state.loopB <= snapped + 0.1) {
    state.loopB = Math.min(state.buffer.duration, snapped + (60 / state.bpm) * 3);
  }
  updateLoopOverlay();
  applyLoopToLiveSource();
}

function setLoopB(sec) {
  if (!state.buffer) return;
  const snapped = snapTime(sec);
  if (state.loopA === null) state.loopA = 0;
  state.loopB = Math.max(state.loopA + 0.2, snapped);
  updateLoopOverlay();
  applyLoopToLiveSource();
}

function toggleLoop() {
  if (!state.buffer) return;
  if (state.loopA === null || state.loopB === null) {
    state.loopA = snapTime(state.currentPos);
    state.loopB = Math.min(state.buffer.duration, state.loopA + (60 / state.bpm) * 3);
  }
  state.loopEnabled = !state.loopEnabled;
  els.loopToggleBtn.classList.toggle('active', state.loopEnabled);
  updateLoopOverlay();
  applyLoopToLiveSource();
}

function toggleMetronome() {
  state.metronomeEnabled = !state.metronomeEnabled;
  els.metroBtn.classList.toggle('active', state.metronomeEnabled);
  state.lastBeatIndex = -1;
}

els.setABtn.addEventListener('click', () => setLoopA(computeCurrentPos()));
els.setBBtn.addEventListener('click', () => setLoopB(computeCurrentPos()));
els.loopToggleBtn.addEventListener('click', toggleLoop);
els.metroBtn.addEventListener('click', toggleMetronome);
els.metroVolSlider.addEventListener('input', (e) => {
  state.metronomeVolume = parseInt(e.target.value, 10) || 0;
});
els.clearLoopBtn.addEventListener('click', () => {
  state.loopA = null;
  state.loopB = null;
  state.loopEnabled = false;
  els.loopToggleBtn.classList.remove('active');
  updateLoopOverlay();
  applyLoopToLiveSource();
});

els.speedGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.speed-btn');
  if (!btn) return;
  const speed = parseFloat(btn.dataset.speed);
  state.playbackRate = speed;
  els.speedGroup.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  if (state.isPlaying && state.sourceNode) {
    state.startOffset = computeCurrentPos();
    state.startTime = state.audioCtx.currentTime;
    state.sourceNode.playbackRate.value = speed;
  }
});

els.handleA.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  state.draggingHandle = 'a';
});
els.handleB.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  state.draggingHandle = 'b';
});

window.addEventListener('pointermove', (e) => {
  if (!state.draggingHandle || !state.buffer) return;
  const rect = els.waveformWrapper.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const time = snapTime(ratio * state.buffer.duration);
  if (state.draggingHandle === 'a' && time < state.loopB - 0.1) state.loopA = time;
  if (state.draggingHandle === 'b' && time > state.loopA + 0.1) state.loopB = time;
  updateLoopOverlay();
  applyLoopToLiveSource();
});

window.addEventListener('pointerup', () => {
  state.draggingHandle = null;
});

els.waveformWrapper.addEventListener('pointerdown', (e) => {
  if (!state.buffer || state.draggingHandle) return;
  const rect = els.waveformWrapper.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  seekTo(snapTime(ratio * state.buffer.duration));
});

// Keyboard Shortcuts + Secret "ambitionambition"
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
    state.secretBuffer = (state.secretBuffer + e.key.toLowerCase()).slice(-16);
    if (state.secretBuffer === 'ambitionambition') {
      state.secretBuffer = '';
      openAdminPanel();
      return;
    }
  }

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === '[') {
    setLoopA(computeCurrentPos());
  } else if (e.key === ']') {
    setLoopB(computeCurrentPos());
  } else if (e.key.toLowerCase() === 'l') {
    toggleLoop();
  } else if (e.key.toLowerCase() === 'm') {
    toggleMetronome();
  }
});

window.addEventListener('resize', drawWaveform);

// Interactive Spotlight Tutorial
const TOUR_KEY = 'trymay_tour_v4';
const COACH_STEPS = [
  { el: () => els.playBtn, text: 'Натисни Play (▶), щоб запустити або зупинити трек' },
  { el: () => els.lyricsContainer, text: 'Клікни на рядок ліриксу для переходу, або на «↻ Петля» поруч' },
  { el: () => els.loopToggleBtn, text: 'Натисни «↻ Петля», щоб зациклити момент' },
  {
    el: () => els.waveformWrapper,
    text: () =>
      window.innerWidth < 768 && window.innerHeight > window.innerWidth
        ? '🔄 Поверни телефон горизонтально! Посунь A або B — і послухай 10 сек (або тисни Далі)'
        : 'Посунь маркери A або B на хвилі — і послухай результат (10 сек або тисни Далі)',
  },
  { el: () => els.loopToggleBtn, text: 'Натисни «↻ Петля» ще раз, щоб тимчасово вимкнути петлю (межі A/B залишаться)' },
  { el: () => els.clearLoopBtn, text: 'А кнопка «✕» повністю стирає межі петлі' },
  { el: () => els.metroBtn, text: 'Увімкни «♩ Метроном» 3/4, щоб чітко чути такт' },
  { el: () => els.metroVolSlider, text: 'Регулюй гучність метроному (100% = +6 дБ)' },
  { el: () => els.tutorialBtn, text: 'Завжди можеш відкрити цей туторіал знову тут' },
];
let coachIdx = 0;
let coachDragTimer = null;

function positionTour(targetEl) {
  const rect = targetEl.getBoundingClientRect();
  const pad = 6;
  els.tourSpotlight.style.left = `${rect.left - pad}px`;
  els.tourSpotlight.style.top = `${rect.top - pad}px`;
  els.tourSpotlight.style.width = `${rect.width + pad * 2}px`;
  els.tourSpotlight.style.height = `${rect.height + pad * 2}px`;

  const cardW = Math.min(420, window.innerWidth - 24);
  const left = Math.max(12, Math.min(window.innerWidth - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
  els.tourCard.style.left = `${left}px`;

  const spaceBelow = window.innerHeight - rect.bottom;
  const spaceAbove = rect.top;
  const cardH = els.tourCard.offsetHeight || 130;

  if (spaceBelow >= cardH + 16) {
    els.tourCard.style.top = `${rect.bottom + 10}px`;
    els.tourArrow.textContent = '↑';
  } else if (spaceAbove >= cardH + 16) {
    els.tourCard.style.top = `${Math.max(8, rect.top - cardH - 10)}px`;
    els.tourArrow.textContent = '↓';
  } else {
    els.tourCard.style.top = `${Math.max(8, Math.min(window.innerHeight - cardH - 8, 12))}px`;
    els.tourArrow.textContent = '•';
  }
  els.tourCard.style.bottom = 'auto';
}

function showCoachStep(idx) {
  if (idx >= COACH_STEPS.length) {
    closeTutorial();
    return;
  }
  coachIdx = idx;
  const step = COACH_STEPS[idx];
  els.coachStep.textContent = `${idx + 1}/${COACH_STEPS.length}`;
  els.coachText.textContent = typeof step.text === 'function' ? step.text() : step.text;
  els.coachNextBtn.textContent = idx === COACH_STEPS.length - 1 ? 'Готово' : 'Далі';
  els.tourSpotlight.hidden = false;
  els.tourCard.hidden = false;
  positionTour(step.el());
}

function advanceCoachIf(expectedStep) {
  if (!els.tourCard.hidden && coachIdx === expectedStep) {
    showCoachStep(expectedStep + 1);
  }
}

function closeTutorial() {
  els.tourSpotlight.hidden = true;
  els.tourCard.hidden = true;
  try { localStorage.setItem(TOUR_KEY, '1'); } catch (_) {}
}

// Block clicks outside highlighted element & tour card during tutorial
['click', 'pointerdown'].forEach((evt) => {
  document.addEventListener(
    evt,
    (e) => {
      if (els.tourCard.hidden) return;
      const targetEl = COACH_STEPS[coachIdx]?.el();
      if (els.tourCard.contains(e.target) || (targetEl && targetEl.contains(e.target))) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );
});

els.tutorialBtn.addEventListener('click', () => showCoachStep(0));
els.coachNextBtn.addEventListener('click', () => showCoachStep(coachIdx + 1));
els.gotItBtn.addEventListener('click', closeTutorial);
window.addEventListener('resize', () => {
  if (!els.tourCard.hidden) positionTour(COACH_STEPS[coachIdx].el());
});

// Auto-advance on real user actions
els.playBtn.addEventListener('click', () => advanceCoachIf(0));
els.lyricsContainer.addEventListener('click', (e) => {
  if (e.target.closest('.lyric-loop-btn')) advanceCoachIf(2);
  else if (e.target.closest('.lyric-line')) advanceCoachIf(1);
});
els.loopToggleBtn.addEventListener('click', () => {
  if (coachIdx === 2) advanceCoachIf(2);
  else if (coachIdx === 4) advanceCoachIf(4);
});
window.addEventListener('pointerup', () => {
  if (!els.tourCard.hidden && coachIdx === 3 && !coachDragTimer) {
    coachDragTimer = setTimeout(() => {
      coachDragTimer = null;
      advanceCoachIf(3);
    }, 10000);
  }
});
window.addEventListener('orientationchange', () => {
  if (!els.tourCard.hidden) setTimeout(() => showCoachStep(coachIdx), 250);
});
els.clearLoopBtn.addEventListener('click', () => advanceCoachIf(5));
els.metroBtn.addEventListener('click', () => advanceCoachIf(6));
els.metroVolSlider.addEventListener('input', () => advanceCoachIf(7));

try {
  if (!localStorage.getItem(TOUR_KEY)) {
    setTimeout(() => showCoachStep(0), 300);
  }
} catch (_) {}

// Init
loadSavedConfig();
renderLyrics();
tryAutoLoadAudio();
