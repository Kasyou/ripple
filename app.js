'use strict';

/* ------------------------------------------------------------------ *
 *  Ripple — a small wave tank
 *  A 2D finite-difference shallow-water surface, rendered as light
 *  and shadow.
 * ------------------------------------------------------------------ */

const COLS = 256;
const ROWS = 160;
const N = COLS * ROWS;
const W = 1600;
const H = 1000;
const TAU = Math.PI * 2;
const STEP = 1 / 60;
const BASE_C2 = 0.32;
const MAX_SOURCES = 6;
const SOURCE_SIGMA = 2.2;

const WALL_TOP = [233, 243, 249];
const WALL_MID = [167, 188, 201];
const WALL_LOW = [95, 118, 135];

const PALETTES = [
  {
    id: 'tide',
    name: 'Tide',
    trough: [3, 14, 29],
    base: [9, 45, 74],
    crest: [128, 236, 240],
    glint: [226, 251, 255],
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    trough: [4, 28, 36],
    base: [14, 92, 94],
    crest: [196, 248, 214],
    glint: [251, 255, 240],
  },
  {
    id: 'ink',
    name: 'Ink',
    trough: [8, 10, 24],
    base: [26, 32, 58],
    crest: [240, 236, 220],
    glint: [255, 252, 240],
  },
  {
    id: 'ember',
    name: 'Ember',
    trough: [22, 7, 9],
    base: [64, 24, 20],
    crest: [255, 186, 104],
    glint: [255, 240, 204],
  },
];

const TOOL_ORDER = ['drop', 'stir', 'wall', 'erase', 'source'];

const TOOLS = {
  drop: {
    hint: 'Drop — click to drop a stone, drag to trail droplets',
    note: 'click or drag',
  },
  stir: {
    hint: 'Stir — drag across the water to push it around',
    note: 'drag',
  },
  wall: {
    hint: 'Wall — drag to draw a reflective barrier',
    note: 'drag to draw',
  },
  erase: {
    hint: 'Erase — drag over barriers to remove them',
    note: 'drag to clear',
  },
  source: {
    hint: 'Source — click the water to place a source; click its glowing dot to remove it',
    note: 'click to toggle',
  },
};

const PRESET_LIST = [
  {
    id: 'still',
    name: 'Still water',
    note: 'open water',
    desc: 'Open water with nothing in it. Drop a stone, stir with your hand, or draw a wall and watch the surface remember.',
  },
  {
    id: 'double',
    name: 'Double slit',
    note: 'interference',
    desc: 'A point source on the left drives waves through two narrow gaps. Beyond the barrier the two sets of ripples overlap into bright and calm lanes.',
  },
  {
    id: 'breakwater',
    name: 'Breakwater',
    note: 'diffraction',
    desc: 'A thick sea wall with a single opening. Waves squeeze through the gap and fan out into the sheltered water behind it.',
  },
  {
    id: 'beacon',
    name: 'Beacon',
    note: 'reflection',
    desc: 'A source sits at the focus of a parabolic mirror. Waves that strike the curve come back as a broad, nearly flat front.',
  },
  {
    id: 'rain',
    name: 'Rain',
    note: 'random drops',
    desc: 'No sources, no walls. Drops fall at random and each one hands its rings to the next.',
  },
];

const PRESET_COPY = Object.fromEntries(PRESET_LIST.map((p) => [p.id, p]));

const state = {
  paused: false,
  tool: 'drop',
  palette: 'tide',
  speed: 100,
  damping: 22,
  dropSize: 42,
  freq: 30,
  preset: 'double',
  pointerIn: false,
  pointer: { gx: COLS / 2, gy: ROWS / 2 },
  activePointer: null,
  drawing: false,
  lastGrid: null,
  lastDrop: null,
  exporting: false,
  wallCount: 0,
};

/* ------------------------------------------------------------------ *
 *  Fields
 * ------------------------------------------------------------------ */

let cur = new Float32Array(N);
let prev = new Float32Array(N);
let next = new Float32Array(N);
const walls = new Uint8Array(N);
let sources = [];
let autoRain = false;
let rainTimer = 0;

/* ------------------------------------------------------------------ *
 *  DOM
 * ------------------------------------------------------------------ */

const canvas = document.getElementById('tank');
const ctx = canvas.getContext('2d', { alpha: false });

const simCanvas = document.createElement('canvas');
simCanvas.width = COLS;
simCanvas.height = ROWS;
const simCtx = simCanvas.getContext('2d');
const image = simCtx.createImageData(COLS, ROWS);

const hintEl = document.getElementById('hint');
const statusEl = document.getElementById('status');
const presetNote = document.getElementById('presetNote');
const presetDesc = document.getElementById('presetDesc');
const presetsEl = document.getElementById('presets');
const toolsEl = document.getElementById('tools');
const toolNote = document.getElementById('toolNote');
const palettesEl = document.getElementById('palettes');
const sourceNote = document.getElementById('sourceNote');
const footInfo = document.getElementById('footInfo');
const speedInput = document.getElementById('speed');
const speedVal = document.getElementById('speedVal');
const dampingInput = document.getElementById('damping');
const dampingVal = document.getElementById('dampingVal');
const dropSizeInput = document.getElementById('dropSize');
const dropSizeVal = document.getElementById('dropSizeVal');
const freqInput = document.getElementById('freq');
const freqVal = document.getElementById('freqVal');
const pauseBtn = document.getElementById('pauseBtn');
const pauseLabel = document.getElementById('pauseLabel');
const pauseIcon = document.getElementById('pauseIcon');
const pausedBadge = document.getElementById('pausedBadge');
const clearBtn = document.getElementById('clearBtn');
const saveBtn = document.getElementById('saveBtn');
const toastEl = document.getElementById('toast');

let toastTimer = null;

/* ------------------------------------------------------------------ *
 *  Parameters
 * ------------------------------------------------------------------ */

function c2Value() {
  const s = state.speed / 100;
  return BASE_C2 * s * s;
}

function dampingValue() {
  // 0 = almost lossless, 100 = rings die within a second.
  return 0.9995 - (state.damping / 100) * 0.0115;
}

function dropSigma() {
  return 2.2 + (state.dropSize / 100) * 5.5;
}

function frequency() {
  return state.freq / 10;
}

function paletteById(id) {
  return PALETTES.find((p) => p.id === id) || PALETTES[0];
}

/* ------------------------------------------------------------------ *
 *  Disturbances
 * ------------------------------------------------------------------ */

function addDrop(gx, gy, sigma, amp) {
  const radius = sigma * 3;
  const x0 = Math.max(0, Math.floor(gx - radius));
  const x1 = Math.min(COLS - 1, Math.ceil(gx + radius));
  const y0 = Math.max(0, Math.floor(gy - radius));
  const y1 = Math.min(ROWS - 1, Math.ceil(gy + radius));
  const inv = 1 / (2 * sigma * sigma);

  for (let y = y0; y <= y1; y++) {
    const row = y * COLS;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (walls[i]) continue;
      const dx = x - gx;
      const dy = y - gy;
      cur[i] -= amp * Math.exp(-(dx * dx + dy * dy) * inv);
    }
  }
}

function paintWall(gx, gy, radius, on) {
  const r = radius;
  const x0 = Math.max(0, Math.floor(gx - r));
  const x1 = Math.min(COLS - 1, Math.ceil(gx + r));
  const y0 = Math.max(0, Math.floor(gy - r));
  const y1 = Math.min(ROWS - 1, Math.ceil(gy + r));
  const r2 = r * r;

  for (let y = y0; y <= y1; y++) {
    const row = y * COLS;
    for (let x = x0; x <= x1; x++) {
      const dx = x - gx;
      const dy = y - gy;
      if (dx * dx + dy * dy > r2) continue;
      const i = row + x;
      if (on) {
        if (!walls[i]) {
          walls[i] = 1;
          cur[i] = 0;
          prev[i] = 0;
          next[i] = 0;
        }
      } else if (walls[i]) {
        walls[i] = 0;
      }
    }
  }
}

function addSource(x, y) {
  sources.push({ x, y, phase: 0 });
}

function toggleSource(gx, gy) {
  let hit = -1;
  let best = 100;
  for (let i = 0; i < sources.length; i++) {
    const dx = sources[i].x - gx;
    const dy = sources[i].y - gy;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      hit = i;
    }
  }

  if (hit >= 0) {
    sources.splice(hit, 1);
  } else if (sources.length >= MAX_SOURCES) {
    toast('Six sources is plenty — remove one first');
    return;
  } else if (gx < 4 || gx > COLS - 5 || gy < 4 || gy > ROWS - 5) {
    toast('Place sources a little further from the edge');
    return;
  } else if (walls[Math.round(gy) * COLS + Math.round(gx)]) {
    toast('That spot is a wall — sources need open water');
    return;
  } else {
    addSource(gx, gy);
  }

  updateSourceUI();
  updateFoot();
}

/* ------------------------------------------------------------------ *
 *  Physics
 * ------------------------------------------------------------------ */

function step() {
  // Oscillating sources: gently pull a small patch toward a sine wave.
  if (sources.length) {
    const omega = TAU * frequency() * STEP;
    const inv = 1 / (2 * SOURCE_SIGMA * SOURCE_SIGMA);
    for (let k = 0; k < sources.length; k++) {
      const s = sources[k];
      s.phase = (s.phase + omega) % TAU;
      const target = Math.sin(s.phase) * 1.05;
      const cx = Math.round(s.x);
      const cy = Math.round(s.y);
      const x0 = Math.max(1, cx - 4);
      const x1 = Math.min(COLS - 2, cx + 4);
      const y0 = Math.max(1, cy - 4);
      const y1 = Math.min(ROWS - 2, cy + 4);
      for (let y = y0; y <= y1; y++) {
        const row = y * COLS;
        for (let x = x0; x <= x1; x++) {
          const i = row + x;
          if (walls[i]) continue;
          const dx = x - s.x;
          const dy = y - s.y;
          const w = Math.exp(-(dx * dx + dy * dy) * inv);
          cur[i] += (target - cur[i]) * w * 0.5;
        }
      }
    }
  }

  // Rain: random drops, each one a new centre of rings.
  if (autoRain) {
    rainTimer -= 1;
    if (rainTimer <= 0) {
      rainTimer = 32 + Math.random() * 44;
      const x = 28 + Math.random() * (COLS - 56);
      const y = 22 + Math.random() * (ROWS - 44);
      addDrop(x, y, 2.8 + Math.random() * 2.4, 0.34 + Math.random() * 0.22);
    }
  }

  const k = c2Value();
  const d = dampingValue();

  // Wave equation on every cell; walls and the tank edge behave like
  // rigid boundaries (the surface slope is clamped to zero).
  for (let y = 0; y < ROWS; y++) {
    const row = y * COLS;
    const rowUp = y > 0 ? row - COLS : row;
    const rowDn = y < ROWS - 1 ? row + COLS : row;
    for (let x = 0; x < COLS; x++) {
      const i = row + x;
      if (walls[i]) {
        next[i] = 0;
        continue;
      }
      const c = cur[i];
      const l = x > 0 && !walls[i - 1] ? cur[i - 1] : c;
      const r = x < COLS - 1 && !walls[i + 1] ? cur[i + 1] : c;
      const u = !walls[rowUp + x] ? cur[rowUp + x] : c;
      const dn = !walls[rowDn + x] ? cur[rowDn + x] : c;
      next[i] = (2 * c - prev[i] + k * (l + r + u + dn - 4 * c)) * d;
    }
  }

  const tmp = prev;
  prev = cur;
  cur = next;
  next = tmp;
}

/* ------------------------------------------------------------------ *
 *  Rendering
 * ------------------------------------------------------------------ */

function renderField() {
  const data = image.data;
  const pal = paletteById(state.palette);
  const tr = pal.trough[0];
  const tg = pal.trough[1];
  const tb = pal.trough[2];
  const br = pal.base[0];
  const bg = pal.base[1];
  const bb = pal.base[2];
  const cr = pal.crest[0];
  const cg = pal.crest[1];
  const cb = pal.crest[2];
  const lr = pal.glint[0];
  const lg = pal.glint[1];
  const lb = pal.glint[2];
  const gain = 1.18;

  let o = 0;
  for (let y = 0; y < ROWS; y++) {
    const row = y * COLS;
    const rowUp = y > 0 ? row - COLS : row;
    const rowDn = y < ROWS - 1 ? row + COLS : row;
    for (let x = 0; x < COLS; x++, o += 4) {
      const i = row + x;

      if (walls[i]) {
        const top = y === 0 || !walls[i - COLS];
        const bottom = y === ROWS - 1 || !walls[i + COLS];
        let wr;
        let wg;
        let wb;
        if (top) {
          wr = WALL_TOP[0];
          wg = WALL_TOP[1];
          wb = WALL_TOP[2];
        } else if (bottom) {
          wr = WALL_LOW[0];
          wg = WALL_LOW[1];
          wb = WALL_LOW[2];
        } else {
          wr = WALL_MID[0];
          wg = WALL_MID[1];
          wb = WALL_MID[2];
        }
        const n = ((x * 37 + y * 17) % 7) - 3;
        data[o] = wr + n;
        data[o + 1] = wg + n;
        data[o + 2] = wb + n;
        data[o + 3] = 255;
        continue;
      }

      const h = cur[i];
      let t = h * gain;
      if (t > 1) t = 1;
      else if (t < -1) t = -1;

      let r;
      let g;
      let b;
      if (t >= 0) {
        const k = Math.pow(t, 0.58);
        r = br + (cr - br) * k;
        g = bg + (cg - bg) * k;
        b = bb + (cb - bb) * k;
      } else {
        const k = Math.pow(-t, 0.68);
        r = br + (tr - br) * k;
        g = bg + (tg - bg) * k;
        b = bb + (tb - bb) * k;
      }

      // Light from the top-left: surface slope decides how lit a cell is.
      const hl = x > 0 && !walls[i - 1] ? cur[i - 1] : h;
      const hr = x < COLS - 1 && !walls[i + 1] ? cur[i + 1] : h;
      const hu = !walls[rowUp + x] ? cur[rowUp + x] : h;
      const hd = !walls[rowDn + x] ? cur[rowDn + x] : h;
      const gx = hr - hl;
      const gy = hd - hu;

      let sh = 1 + (gx * 0.55 + gy * 0.62) * 2.6;
      if (sh < 0.5) sh = 0.5;
      else if (sh > 1.65) sh = 1.65;

      let spec = gx * 0.62 + gy * 0.72 - 0.015;
      spec = spec > 0 ? Math.min(1, spec * 2.8) : 0;

      r *= sh;
      g *= sh;
      b *= sh;

      if (spec > 0) {
        r += (lr - r) * spec;
        g += (lg - g) * spec;
        b += (lb - b) * spec;
      }

      data[o] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      data[o + 3] = 255;
    }
  }

  simCtx.putImageData(image, 0, 0);
}

function drawOverlay() {
  const sx = W / COLS;
  const sy = H / ROWS;

  // Sources: a steady dot with a ring that swells with each cycle.
  for (let k = 0; k < sources.length; k++) {
    const s = sources[k];
    const px = (s.x + 0.5) * sx;
    const py = (s.y + 0.5) * sy;
    const t = ((s.phase % TAU) + TAU) % TAU / TAU;

    ctx.beginPath();
    ctx.arc(px, py, 11 + t * 24, 0, TAU);
    ctx.strokeStyle = `rgba(232, 252, 255, ${0.34 * (1 - t)})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, 10, 0, TAU);
    ctx.fillStyle = 'rgba(5, 22, 33, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 253, 255, 0.95)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, 3.6, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  // Tool cursor.
  if (state.pointerIn && !state.exporting) {
    const px = (state.pointer.gx + 0.5) * sx;
    const py = (state.pointer.gy + 0.5) * sy;
    let radius;
    if (state.tool === 'drop') radius = dropSigma() * sx;
    else if (state.tool === 'stir') radius = 4.2 * sx;
    else if (state.tool === 'wall' || state.tool === 'erase') radius = 2.7 * sx;
    else radius = 12;

    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, Math.max(9, radius), 0, TAU);
    ctx.strokeStyle = 'rgba(4, 16, 24, 0.55)';
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = state.tool === 'erase' ? 'rgba(255, 205, 160, 0.92)' : 'rgba(238, 253, 255, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
}

function render() {
  renderField();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(simCanvas, 0, 0, W, H);
  drawOverlay();
}

/* ------------------------------------------------------------------ *
 *  Experiments
 * ------------------------------------------------------------------ */

function applyPreset(id) {
  cur.fill(0);
  prev.fill(0);
  next.fill(0);
  walls.fill(0);
  sources = [];
  autoRain = false;
  rainTimer = 0;

  const preset = PRESET_COPY[id] || PRESET_COPY.still;
  state.preset = preset.id;

  if (preset.id === 'double') {
    // Barrier with two slits, source on the centre line.
    for (let y = 0; y < ROWS; y++) {
      if ((y >= 54 && y <= 66) || (y >= 94 && y <= 106)) continue;
      for (let x = 86; x <= 89; x++) walls[y * COLS + x] = 1;
    }
    addSource(38, 80);
  } else if (preset.id === 'breakwater') {
    // Thick vertical sea wall with one opening on the source's centre line.
    for (let y = 0; y < ROWS; y++) {
      if (y >= 67 && y <= 98) continue;
      for (let x = 118; x <= 131; x++) walls[y * COLS + x] = 1;
    }
    addSource(42, 82.5);
  } else if (preset.id === 'beacon') {
    // Parabolic mirror opening left, source at its focus.
    for (let y = 14; y <= 146; y++) {
      const xc = Math.round(178 - ((y - 80) * (y - 80)) / 120);
      for (let x = xc - 1; x <= xc + 1; x++) {
        if (x >= 0 && x < COLS) walls[y * COLS + x] = 1;
      }
    }
    addSource(148, 80);
  } else if (preset.id === 'rain') {
    autoRain = true;
    rainTimer = 10;
  }

  state.preset = preset.id;
  updatePresetUI();
  updateSourceUI();
  updateFoot();
}

/* ------------------------------------------------------------------ *
 *  UI
 * ------------------------------------------------------------------ */

function updatePresetUI() {
  const preset = PRESET_COPY[state.preset] || PRESET_COPY.still;
  presetNote.textContent = preset.note;
  presetDesc.textContent = preset.desc;
  for (const btn of presetsEl.querySelectorAll('button[data-preset]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.preset === state.preset));
  }
}

function updateSourceUI() {
  const n = sources.length;
  sourceNote.textContent = n === 0 ? 'none placed' : `${n} oscillator${n === 1 ? '' : 's'}`;
}

function updateFoot() {
  let count = 0;
  for (let i = 0; i < N; i++) count += walls[i];
  state.wallCount = count;
  const s = sources.length;
  footInfo.textContent = `${s} source${s === 1 ? '' : 's'} · ${count} barrier cell${count === 1 ? '' : 's'}`;
}

function updateToolUI() {
  hintEl.textContent = TOOLS[state.tool].hint;
  toolNote.textContent = TOOLS[state.tool].note;
  for (const btn of toolsEl.querySelectorAll('button[data-tool]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.tool === state.tool));
  }
}

function buildPresets() {
  presetsEl.innerHTML = '';
  for (const preset of PRESET_LIST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.preset = preset.id;
    btn.textContent = preset.name;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      applyPreset(preset.id);
      if (state.paused) setPaused(false);
      state.pointerIn = false;
      render();
    });
    presetsEl.append(btn);
  }
}

function buildPalettes() {
  palettesEl.innerHTML = '';
  for (const pal of PALETTES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'palette';
    btn.dataset.palette = pal.id;
    btn.title = pal.name;
    btn.setAttribute('aria-label', `${pal.name} water colour`);
    btn.setAttribute('aria-pressed', String(pal.id === state.palette));
    const c = pal.crest;
    const b = pal.base;
    const t = pal.trough;
    btn.style.background = `linear-gradient(135deg, rgb(${c[0]}, ${c[1]}, ${c[2]}) 0%, rgb(${b[0]}, ${b[1]}, ${b[2]}) 52%, rgb(${t[0]}, ${t[1]}, ${t[2]}) 100%)`;
    btn.addEventListener('click', () => {
      state.palette = pal.id;
      for (const b2 of palettesEl.querySelectorAll('button')) {
        b2.setAttribute('aria-pressed', String(b2 === btn));
      }
      render();
    });
    palettesEl.append(btn);
  }
}

function setPaused(paused) {
  state.paused = paused;
  pauseLabel.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-pressed', String(paused));
  pausedBadge.hidden = !paused;
  statusEl.textContent = paused ? 'Simulation paused' : '256 × 160 cells · 60 Hz';
  pauseIcon.innerHTML = paused
    ? '<path d="M7 4.6v10.8L15.4 10 7 4.6z" fill="currentColor"/>'
    : '<path d="M7 4.5v11M13 4.5v11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>';
  if (!paused) accumulator = 0;
}

function togglePause() {
  setPaused(!state.paused);
}

function clearWater() {
  cur.fill(0);
  prev.fill(0);
  next.fill(0);
  for (const s of sources) s.phase = 0;
  toast('Water cleared');
  render();
}

function setTool(tool) {
  if (!TOOLS[tool]) return;
  state.tool = tool;
  state.drawing = false;
  state.activePointer = null;
  state.lastGrid = null;
  updateToolUI();
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
}

let accumulator = 0;

/* ------------------------------------------------------------------ *
 *  Pointer input
 * ------------------------------------------------------------------ */

function pointerGrid(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    gx: ((event.clientX - rect.left) / rect.width) * COLS - 0.5,
    gy: ((event.clientY - rect.top) / rect.height) * ROWS - 0.5,
  };
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  event.preventDefault();

  const p = pointerGrid(event);
  state.pointerIn = true;
  state.pointer = p;
  state.activePointer = event.pointerId;
  state.lastGrid = p;
  state.lastDrop = p;
  state.drawing = true;

  try {
    canvas.setPointerCapture(event.pointerId);
  } catch (_) {
    /* synthetic events have no capture */
  }

  if (state.tool === 'drop') {
    addDrop(p.gx, p.gy, dropSigma(), 1.1);
  } else if (state.tool === 'stir') {
    addDrop(p.gx, p.gy, 4.2, 0.32);
  } else if (state.tool === 'wall') {
    paintWall(p.gx, p.gy, 2.7, true);
    updateFoot();
  } else if (state.tool === 'erase') {
    paintWall(p.gx, p.gy, 2.7, false);
    updateFoot();
  } else if (state.tool === 'source') {
    toggleSource(p.gx, p.gy);
    state.drawing = false;
  }
});

canvas.addEventListener('pointermove', (event) => {
  const p = pointerGrid(event);
  state.pointerIn = true;
  state.pointer = p;

  if (!state.drawing || event.pointerId !== state.activePointer) return;
  const last = state.lastGrid || p;

  if (state.tool === 'drop') {
    const sigma = dropSigma();
    const dx = p.gx - state.lastDrop.gx;
    const dy = p.gy - state.lastDrop.gy;
    if (Math.hypot(dx, dy) > Math.max(3, sigma * 0.85)) {
      addDrop(p.gx, p.gy, sigma * 0.72, 0.5);
      state.lastDrop = p;
    }
  } else if (state.tool === 'stir') {
    const dist = Math.hypot(p.gx - last.gx, p.gy - last.gy);
    if (dist > 0.8) {
      const n = Math.max(1, Math.ceil(dist / 1.6));
      for (let k = 1; k <= n; k++) {
        addDrop(last.gx + ((p.gx - last.gx) * k) / n, last.gy + ((p.gy - last.gy) * k) / n, 4.0, 0.045);
      }
    }
  } else if (state.tool === 'wall' || state.tool === 'erase') {
    const on = state.tool === 'wall';
    const dist = Math.hypot(p.gx - last.gx, p.gy - last.gy);
    if (dist > 0.6) {
      const n = Math.max(1, Math.ceil(dist / 1.3));
      for (let k = 1; k <= n; k++) {
        paintWall(last.gx + ((p.gx - last.gx) * k) / n, last.gy + ((p.gy - last.gy) * k) / n, 2.7, on);
      }
      updateFoot();
    }
  }

  state.lastGrid = p;
});

function endPointer(event) {
  if (event && event.pointerId !== state.activePointer) return;
  state.drawing = false;
  state.activePointer = null;
  state.lastGrid = null;
  state.lastDrop = null;
  updateFoot();
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => {
  if (!state.drawing) state.pointerIn = false;
});
canvas.addEventListener('pointerenter', () => {
  state.pointerIn = true;
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

/* ------------------------------------------------------------------ *
 *  Controls
 * ------------------------------------------------------------------ */

toolsEl.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-tool]');
  if (btn) setTool(btn.dataset.tool);
});

speedInput.addEventListener('input', () => {
  state.speed = Number(speedInput.value);
  speedVal.textContent = `${(state.speed / 100).toFixed(2)}×`;
});

dampingInput.addEventListener('input', () => {
  state.damping = Number(dampingInput.value);
  dampingVal.textContent = String(state.damping);
});

dropSizeInput.addEventListener('input', () => {
  state.dropSize = Number(dropSizeInput.value);
  dropSizeVal.textContent = String(state.dropSize);
});

freqInput.addEventListener('input', () => {
  state.freq = Number(freqInput.value);
  freqVal.textContent = `${frequency().toFixed(1)} Hz`;
});

pauseBtn.addEventListener('click', togglePause);
clearBtn.addEventListener('click', clearWater);

saveBtn.addEventListener('click', () => {
  state.exporting = true;
  render();
  canvas.toBlob((blob) => {
    state.exporting = false;
    if (!blob) {
      toast('Could not save the frame');
      render();
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ripple.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    render();
    toast('Frame saved — 1600 × 1000');
  }, 'image/png');
});

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = event.target && event.target.tagName ? event.target.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (event.code === 'Space') {
    if (tag === 'BUTTON') return;
    event.preventDefault();
    togglePause();
  } else if (event.key === 'c' || event.key === 'C') {
    clearWater();
  } else if (event.key >= '1' && event.key <= '5') {
    setTool(TOOL_ORDER[Number(event.key) - 1]);
  }
});

/* ------------------------------------------------------------------ *
 *  Boot
 * ------------------------------------------------------------------ */

let lastTime = 0;

function frame(now) {
  const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
  lastTime = now;

  if (!state.paused) {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= STEP && steps < 3) {
      step();
      accumulator -= STEP;
      steps++;
    }
    if (accumulator > STEP) accumulator = 0;
  }

  render();
  requestAnimationFrame(frame);
}

buildPresets();
buildPalettes();
updateToolUI();
speedVal.textContent = `${(state.speed / 100).toFixed(2)}×`;
dampingVal.textContent = String(state.damping);
dropSizeVal.textContent = String(state.dropSize);
freqVal.textContent = `${frequency().toFixed(1)} Hz`;

applyPreset('double');

// Let the first experiment settle for a few seconds before it appears.
for (let i = 0; i < 330; i++) step();

render();
requestAnimationFrame(frame);
