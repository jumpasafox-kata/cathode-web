/* Cathode 1.8.4 browser demo — 1999 desktop, modules, scope and audio control. */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const fmtPct = v => Math.round(v * 100) + '%';
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const noteName = m => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

  /* ------------------------------------------------------------------ state */

  const state = {
    vecOn: true, genShape: 1, genRatioA: 3, genRatioB: 2, genRate: 110, genGain: 0, genMix: 1,
    genRotate: 0, genSkew: 0, genFold: 0,
    chordOn: false, chordType: 0, chordNote: 48, chordLevel: 0.6,
    blubbOn: false, blubbDensity: 45, blubbSize: 0.5, blubbReact: 0.25, blubbJump: 0.3,
    blubbJumpBack: true, blubbHiTop: 60, blubbAttack: 4, blubbRelease: 12, blubbLevel: 0.7,
    butterflyOn: false, butterflyPitch: 0, butterflyFly: 0.5, butterflyFlower: 0.5,
    butterflyRound: 0.5, butterflyFlutter: 0.03, butterflySpeed: 5, butterflyWhiny: 5,
    butterflyAttack: 0, butterflyLevel: 0.8,
    starfieldOn: false, starfieldPitch: 2500, starfieldGodspeed: 2, starfieldLevel: 0.6,
    starfieldReset: false,
    sincosDemoOn: false, sincosDemoFreq: 220, sincosDemoPoint: 0, sincosDemoHypot: 0,
    sincosDemoCatheti: 0, sincosDemoRotate: 0, sincosDemoZoom: 0, sincosDemoPosition: 0,
    sincosDemoSlew: 20, sincosDemoPitch: 0, sincosDemoLevel: 0.8,
    scopeMode: 0, scopeWindow: 1, scopeGainX: 1, scopeGainY: 1, scopeLine: 1.4, scopePoint: 3,
    scopeBloom: 0.45, scopeHue: 0.54, scopeSaturation: 0.9, scopeAuto: false, scopeFreeze: false,
    volume: 35
  };

  /* --------------------------------------------------------------- audio I/O */

  let audioCtx = null, node = null, masterGain = null;
  let running = false, starting = false;
  const VOL = () => Math.pow(state.volume / 100, 1.4) * 1.1;

  const syncers = new Map();
  function register(key, fn) {
    if (!syncers.has(key)) syncers.set(key, []);
    syncers.get(key).push(fn);
    fn();
  }
  function refresh(keys) {
    const list = keys == null ? Array.from(syncers.keys()) : [].concat(keys);
    list.forEach(k => (syncers.get(k) || []).forEach(fn => fn()));
  }

  let pushQueued = false;
  function pushParamsSoon() {
    if (!node || pushQueued) return;
    pushQueued = true;
    requestAnimationFrame(() => {
      pushQueued = false;
      pushParams();
    });
  }
  function pushParams() {
    if (!node) return;
    try { node.port.postMessage({ type: 'params', params: Object.assign({}, state) }); } catch (e) { /* ignore */ }
  }

  function setState(patch) {
    Object.assign(state, patch);
    refresh(Object.keys(patch));
    pushParamsSoon();
  }

  /* --------------------------------------------------------------- scope data */

  const ringCap = 1 << 16;
  const ringMask = ringCap - 1;
  const ringL = new Float32Array(ringCap);
  const ringR = new Float32Array(ringCap);
  let ringWrite = 0;
  let ringTotal = ringCap;   // preview data is already in the ring
  let scopeCanvas = null, scopeCtx = null;
  let autoHue = 0, lastFrameTime = performance.now();
  const scopeW = 1000, scopeH = 520;

  function fillPreview() {
    // A 3:2 Lissajous at 110 Hz and 0 dB: the demo's opening vector patch.
    const phaseInc = 110 / 48000;
    const gain = 1.0;
    let p = 0;
    for (let i = 0; i < ringCap; ++i) {
      ringL[i] = Math.sin(2 * Math.PI * 3 * p) * gain;
      ringR[i] = Math.cos(2 * Math.PI * 2 * p) * gain;
      p += phaseInc;
      if (p >= 1) p -= Math.floor(p);
    }
    ringWrite = 0;
    ringTotal = ringCap;
  }

  function onScopeChunk(e) {
    const d = e.data;
    if (!d || d.type !== 'scope') return;
    const l = d.l, r = d.r, n = l.length;
    for (let i = 0; i < n; ++i) {
      const idx = (ringWrite + i) & ringMask;
      ringL[idx] = l[i];
      ringR[idx] = r[i];
    }
    ringWrite = (ringWrite + n) & ringMask;
    ringTotal += n;
    if (ringTotal > 1e9) ringTotal = ringCap + (ringTotal % ringCap);
  }

  function drawScope() {
    if (!scopeCtx) return;
    const ctx = scopeCtx;
    const W = scopeW, H = scopeH;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.globalAlpha = 1;

    // Screen and grid
    ctx.fillStyle = '#0e1730';
    ctx.fillRect(0, 0, W, H);
    const gx = W / 10, gy = H / 6;
    ctx.lineWidth = 1.4;
    for (let i = 1; i < 10; ++i) {
      ctx.strokeStyle = i === 5 ? 'rgba(74,99,166,.85)' : 'rgba(38,54,95,.8)';
      ctx.beginPath();
      ctx.moveTo(Math.round(i * gx) + 0.5, 0);
      ctx.lineTo(Math.round(i * gx) + 0.5, H);
      ctx.stroke();
    }
    for (let i = 1; i < 6; ++i) {
      ctx.strokeStyle = i === 3 ? 'rgba(74,99,166,.85)' : 'rgba(38,54,95,.8)';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(i * gy) + 0.5);
      ctx.lineTo(W, Math.round(i * gy) + 0.5);
      ctx.stroke();
    }

    // Trace
    const wins = [4096, 8192, 24000];
    const mode = clamp(state.scopeMode | 0, 0, 2);
    const winName = ['SHORT', 'MEDIUM', 'LONG'][clamp(state.scopeWindow | 0, 0, 2)];
    const modeName = ['LINE STRIP', 'LINES', 'POINTS'][mode];
    // Match the slot count to the canvas so the scope fits the 1000 x 520 grid.
    let want = wins[clamp(state.scopeWindow | 0, 0, 2)];
    let usedTotal = ringTotal;
    let available = Math.min(usedTotal, want);
    // On this 2:1 canvas, a capture window of 4096 / 8192 / 24000
    // samples draws at the same deflection as Cathode.
    if (available > 32) {
      const hue = ((state.scopeHue + autoHue) % 1 + 1) % 1;
      const deg = Math.round(hue * 360);
      const sat = Math.round(clamp(state.scopeSaturation, 0, 1) * 100);
      const beam = 'hsl(' + deg + ', ' + sat + '%, ' + (58 + Math.round((1 - sat) * 12)) + '%)';
      const core = 'hsl(' + deg + ', ' + Math.max(0, Math.round(sat * 34)) + '%, 88%)';
      const gxGain = clamp(state.scopeGainX, 0, 2);
      const gyGain = clamp(state.scopeGainY, 0, 2);
      const radius = Math.min(W, H) * 0.42;
      const cx = W / 2, cy = H / 2;
      const lw = Math.max(0.8, state.scopeLine * 2);
      const bloom = clamp(state.scopeBloom, 0, 1);
      const maxPts = 4800;
      const step = Math.max(1, Math.floor(available / maxPts));
      const base = (ringWrite - available) & ringMask;
      const px = new Float32Array(Math.ceil(available / step) + 2);
      const py = new Float32Array(px.length);
      let count = 0;
      for (let k = 0; k < available; k += step) {
        const idx = (base + k) & ringMask;
        px[count] = cx + ringL[idx] * gxGain * radius;
        py[count] = cy - ringR[idx] * gyGain * radius;
        ++count;
      }

      const strokeTrace = (width, colour, alpha, glow, coreWidth) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = colour;
        ctx.fillStyle = colour;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = width;
        if (glow > 0) {
          ctx.shadowColor = beam;
          ctx.shadowBlur = glow;
        }
        if (mode === 0) {
          ctx.beginPath();
          for (let i = 0; i < count; ++i) {
            if (i === 0) ctx.moveTo(px[i], py[i]); else ctx.lineTo(px[i], py[i]);
          }
          ctx.stroke();
        } else if (mode === 1) {
          for (let i = 0; i + 1 < count; i += 2) {
            ctx.beginPath();
            ctx.moveTo(px[i], py[i]);
            ctx.lineTo(px[i + 1], py[i + 1]);
            ctx.stroke();
          }
        } else {
          const ps = Math.max(1.4, state.scopePoint * 1.7);
          ctx.beginPath();
          for (let i = 0; i < count; i += 1) {
            ctx.rect(px[i] - ps / 2, py[i] - ps / 2, ps, ps);
          }
          ctx.fill();
        }
        ctx.restore();
      };

      // Phosphor halo + main beam + hot core
      strokeTrace(lw * 3.4, beam, 0.16 + bloom * 0.24, 12 + bloom * 46);
      strokeTrace(lw, beam, 0.92, 6 + bloom * 20);
      if (mode !== 2) strokeTrace(Math.max(0.6, lw * 0.42), core, 0.78, 2 + bloom * 6);
      else strokeTrace(1, core, 0.35, 0);

      // Subtle CRT vignette
      const vig = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.28, cx, cy, Math.max(W, H) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,.38)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      // Tiny scope readout
      ctx.font = '24px VT323, ui-monospace, monospace';
      ctx.fillStyle = 'rgba(166,236,255,.62)';
      ctx.textBaseline = 'top';
      ctx.fillText(modeName + '  ·  ' + winName + '  ·  X-Y', 16, 12);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(166,236,255,.42)';
      ctx.fillText(state.scopeFreeze ? 'FREEZE' : (running ? 'LIVE' : 'PREVIEW'), W - 16, 12);
      ctx.textAlign = 'left';
    } else {
      // Waiting for the first live chunk: grid only, with a small label.
      ctx.font = '24px VT323, ui-monospace, monospace';
      ctx.fillStyle = 'rgba(166,236,255,.62)';
      ctx.textBaseline = 'top';
      ctx.fillText(modeName + '  ·  ' + winName + '  ·  X-Y', 16, 12);
    }

    // Inner frame line
    ctx.strokeStyle = 'rgba(166,236,255,.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);
    ctx.restore();
  }

  function scopeFrame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    if (state.scopeAuto && !state.scopeFreeze) autoHue = (autoHue + dt * 0.032) % 1;
    if (scopeCtx && !state.scopeFreeze) drawScope();
    requestAnimationFrame(scopeFrame);
  }

  /* --------------------------------------------------------------- controls */

  function makeRange(spec) {
    const { key, label, min, max, step = 0, fmt, log = false } = spec;
    const input = el('input', 'w95');
    input.type = 'range';
    input.min = '0';
    input.max = '1000';
    input.step = '1';
    input.setAttribute('aria-label', label);
    const val = el('span', 'val');

    const toPos = v => log
      ? clamp(Math.log(Math.max(v, min) / min) / Math.log(max / min), 0, 1) * 1000
      : clamp((v - min) / (max - min), 0, 1) * 1000;
    const fromPos = p => {
      const t = p / 1000;
      let v = log ? min * Math.pow(max / min, t) : min + (max - min) * t;
      if (step > 0) v = Math.round(v / step) * step;
      return clamp(v, min, max);
    };
    const sync = () => {
      input.value = String(Math.round(toPos(state[key])));
      val.textContent = fmt ? fmt(state[key]) : String(state[key]);
    };
    input.addEventListener('input', () => {
      state[key] = fromPos(parseFloat(input.value));
      refresh(key);
      pushParamsSoon();
    });
    register(key, sync);
    return { input, val };
  }

  function sliderRow(parent, spec) {
    const row = el('div', 'row');
    row.append(el('span', 'lbl', spec.label));
    const { input, val } = makeRange(spec);
    row.append(input, val);
    parent.append(row);
    return row;
  }

  function miniSlider(parent, spec) {
    const cell = el('div', 'mini');
    cell.append(el('span', 'mini-lbl', spec.label));
    const ctl = el('div', 'mini-ctl');
    const { input, val } = makeRange(spec);
    ctl.append(input, val);
    cell.append(ctl);
    parent.append(cell);
  }

  function makeChoice(spec) {
    const sel = el('select', 'w95-select');
    sel.setAttribute('aria-label', spec.label);
    spec.options.forEach((o, i) => {
      const opt = el('option', null, o);
      opt.value = String(i);
      sel.append(opt);
    });
    sel.addEventListener('change', () => {
      state[spec.key] = parseInt(sel.value, 10);
      refresh(spec.key);
      pushParamsSoon();
    });
    register(spec.key, () => { sel.value = String(clamp(state[spec.key] | 0, 0, spec.options.length - 1)); });
    return sel;
  }

  function choiceRow(parent, spec) {
    const row = el('div', 'row');
    row.append(el('span', 'lbl', spec.label), makeChoice(spec));
    parent.append(row);
  }

  function miniChoice(parent, spec) {
    const cell = el('div', 'mini');
    cell.append(el('span', 'mini-lbl', spec.label));
    const ctl = el('div', 'mini-ctl');
    ctl.append(makeChoice(spec));
    cell.append(ctl);
    parent.append(cell);
  }

  function makeCheck(spec) {
    const lab = el('label', 'chk');
    const input = el('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', spec.label);
    const box = el('span', 'box');
    const txt = el('span', 'chk-lbl', spec.label);
    lab.append(input, box, txt);
    input.addEventListener('change', () => {
      state[spec.key] = input.checked;
      refresh(spec.key);
      pushParamsSoon();
    });
    register(spec.key, () => { input.checked = !!state[spec.key]; });
    return lab;
  }

  function powerRow(parent, label, key) {
    const row = el('div', 'row power-row');
    row.append(makeCheck({ key, label }));
    parent.append(row);
    return row;
  }

  function toggleRow(parent, spec) {
    const row = el('div', 'row');
    row.append(makeCheck(spec));
    parent.append(row);
    return row;
  }

  /* --------------------------------------------------------------- modules */

  const SHAPES = ['Circle', 'Lissajous', 'Polygon', 'Spiral', 'Star', 'Rose', 'Figure Eight', 'Spiro'];
  const VOICINGS = ['Off', 'Fifth', 'Sus4', 'Major', 'Minor', 'Maj7', 'Min7', 'Dom7', 'Add 9'];
  const VOICING_RATIOS = ['—', '1 : 3/2', '1 : 4/3 : 3/2', '1 : 5/4 : 3/2', '1 : 6/5 : 3/2',
    '1 : 5/4 : 3/2 : 15/8', '1 : 6/5 : 3/2 : 9/5', '1 : 5/4 : 3/2 : 7/4', '1 : 5/4 : 3/2 : 9/4'];

  function buildVector(body) {
    powerRow(body, 'VEC ON', 'vecOn');
    choiceRow(body, { key: 'genShape', label: 'SHAPE', options: SHAPES });
    sliderRow(body, { key: 'genRate', label: 'RATE', min: 0.2, max: 2000, log: true,
      fmt: v => (v < 10 ? v.toFixed(2) : v.toFixed(1)) + ' Hz' });
    sliderRow(body, { key: 'genRatioA', label: 'RATIO A', min: 1, max: 12, step: 1, fmt: v => String(Math.round(v)) });
    sliderRow(body, { key: 'genRatioB', label: 'RATIO B', min: 1, max: 12, step: 1, fmt: v => String(Math.round(v)) });
    sliderRow(body, { key: 'genGain', label: 'GEN GAIN', min: -60, max: 0, step: 0.1, fmt: v => v.toFixed(1) + ' dB' });
    sliderRow(body, { key: 'genMix', label: 'GEN MIX', min: 0, max: 1, step: 0.001,
      fmt: v => v <= 0.001 ? 'Dry' : v >= 0.999 ? 'Vector' : Math.round(v * 100) + '%' });
    sliderRow(body, { key: 'genRotate', label: 'ROTATE', min: 0, max: 360, step: 0.1, fmt: v => Math.round(v) + '°' });
    sliderRow(body, { key: 'genSkew', label: 'SKEW', min: -1, max: 1, step: 0.001, fmt: v => v.toFixed(2) });
    sliderRow(body, { key: 'genFold', label: 'FOLD', min: 0, max: 1, step: 0.001,
      fmt: v => v <= 0.001 ? 'Off' : Math.round(v * 100) + '%' });
  }

  function buildChord(body) {
    powerRow(body, 'CHORD ON', 'chordOn');
    choiceRow(body, { key: 'chordType', label: 'VOICING', options: VOICINGS });
    sliderRow(body, { key: 'chordNote', label: 'ROOT NOTE', min: 21, max: 108, step: 1, fmt: v => noteName(Math.round(v)) });
    sliderRow(body, { key: 'chordLevel', label: 'CHORD LEVEL', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    const readout = el('div', 'crt-line');
    body.append(readout);
    const update = () => {
      const type = clamp(state.chordType | 0, 0, 8);
      readout.textContent = 'JUST INTONATION  ' + noteName(Math.round(state.chordNote)) + '   ' + VOICING_RATIOS[type];
    };
    register('chordType', update);
    register('chordNote', update);
  }

  function buildBlubb(body) {
    powerRow(body, 'BLUBB ON', 'blubbOn');
    sliderRow(body, { key: 'blubbDensity', label: 'DENSITY', min: 0, max: 100, step: 1, fmt: v => String(Math.round(v)) });
    sliderRow(body, { key: 'blubbSize', label: 'SIZE', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'blubbReact', label: 'REACT', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'blubbJump', label: 'JUMP', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    toggleRow(body, { key: 'blubbJumpBack', label: 'JUMP BACK' });
    sliderRow(body, { key: 'blubbHiTop', label: 'HI TOP', min: 24, max: 96, step: 1, fmt: v => noteName(Math.round(v)) });
    sliderRow(body, { key: 'blubbAttack', label: 'ATTACK', min: 0.5, max: 20, step: 0.1, fmt: v => v.toFixed(1) + ' ms' });
    sliderRow(body, { key: 'blubbRelease', label: 'RELEASE', min: 0.5, max: 20, step: 0.1, fmt: v => v.toFixed(1) + ' ms' });
    sliderRow(body, { key: 'blubbLevel', label: 'LEVEL', min: 0, max: 1, step: 0.001, fmt: fmtPct });
  }

  function buildButterfly(body) {
    powerRow(body, 'BUTTERFLY ON', 'butterflyOn');
    sliderRow(body, { key: 'butterflyRound', label: 'ROUND', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'butterflyFlower', label: 'FLOWER', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'butterflyFly', label: 'FLY', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'butterflyFlutter', label: 'FLUTTER', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'butterflySpeed', label: 'SPEED', min: 0, max: 10, step: 0.1, fmt: v => v.toFixed(1) + ' Hz' });
    sliderRow(body, { key: 'butterflyAttack', label: 'ATTACK', min: 0, max: 1000, step: 1, fmt: v => Math.round(v) + ' ms' });
    sliderRow(body, { key: 'butterflyPitch', label: 'PITCH', min: -12, max: 12, step: 0.1,
      fmt: v => (v > 0 ? '+' : '') + v.toFixed(1) + ' st' });
    sliderRow(body, { key: 'butterflyWhiny', label: 'WHINY', min: 0, max: 10, step: 0.1,
      fmt: v => v <= 0.05 ? 'Pitch' : v.toFixed(1) + ' Hz' });
    sliderRow(body, { key: 'butterflyLevel', label: 'LEVEL', min: 0, max: 1, step: 0.001, fmt: fmtPct });
  }

  function buildStarfield(body) {
    const row = el('div', 'row power-row spread');
    row.append(makeCheck({ key: 'starfieldOn', label: 'STARFIELD ON' }));
    const btn = el('button', 'w95-btn', 'RESTART');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      state.starfieldReset = !state.starfieldReset;
      refresh('starfieldReset');
      if (node) node.port.postMessage({ type: 'restartStarfield' });
    });
    row.append(btn);
    body.append(row);
    sliderRow(body, { key: 'starfieldPitch', label: 'PITCH', min: 0, max: 10000, step: 1, fmt: v => String(Math.round(v)) });
    sliderRow(body, { key: 'starfieldGodspeed', label: 'GODSPEED', min: 0.1, max: 20, step: 0.1, fmt: v => v.toFixed(1) + ' /s' });
    sliderRow(body, { key: 'starfieldLevel', label: 'LEVEL', min: 0, max: 1, step: 0.001, fmt: fmtPct });
  }

  function buildSincosDemo(body) {
    powerRow(body, 'SINCOS DEMO ON', 'sincosDemoOn');
    sliderRow(body, { key: 'sincosDemoFreq', label: 'FREQ', min: 20, max: 1000, log: true, fmt: v => v.toFixed(1) + ' Hz' });
    sliderRow(body, { key: 'sincosDemoPoint', label: 'POINT', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoHypot', label: 'HYPOT', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoCatheti', label: 'CATHETI', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoRotate', label: 'ROTATE', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoZoom', label: 'ZOOM', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoPosition', label: 'POSITION', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    sliderRow(body, { key: 'sincosDemoSlew', label: 'SLEW', min: 0, max: 1000, step: 1, fmt: v => Math.round(v) + ' ms' });
    sliderRow(body, { key: 'sincosDemoPitch', label: 'PITCH', min: -48, max: 48, step: 0.1,
      fmt: v => (v > 0 ? '+' : '') + v.toFixed(1) + ' st' });
    sliderRow(body, { key: 'sincosDemoLevel', label: 'LEVEL', min: 0, max: 1, step: 0.001, fmt: fmtPct });
  }

  function buildScope(body) {
    const bezel = el('div', 'scope-bezel');
    const canvas = el('canvas', 'scope-canvas');
    canvas.width = scopeW;
    canvas.height = scopeH;
    canvas.setAttribute('aria-label', 'Cathode X-Y oscilloscope display');
    bezel.append(canvas);
    body.append(bezel);
    scopeCanvas = canvas;
    scopeCtx = canvas.getContext('2d');

    const grid = el('div', 'ctrl-grid');
    miniChoice(grid, { key: 'scopeMode', label: 'DRAW MODE', options: ['Line Strip', 'Lines', 'Points'] });
    miniChoice(grid, { key: 'scopeWindow', label: 'WINDOW', options: ['Short', 'Medium', 'Long'] });
    miniSlider(grid, { key: 'scopeGainX', label: 'X GAIN', min: 0, max: 2, step: 0.001, fmt: fmtPct });
    miniSlider(grid, { key: 'scopeGainY', label: 'Y GAIN', min: 0, max: 2, step: 0.001, fmt: fmtPct });
    miniSlider(grid, { key: 'scopeLine', label: 'LINE SIZE', min: 0.5, max: 8, step: 0.1, fmt: v => v.toFixed(1) + ' px' });
    miniSlider(grid, { key: 'scopePoint', label: 'POINT SIZE', min: 1, max: 12, step: 0.1, fmt: v => v.toFixed(1) + ' px' });
    miniSlider(grid, { key: 'scopeBloom', label: 'BLOOM', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    miniSlider(grid, { key: 'scopeHue', label: 'HUE', min: 0, max: 1, step: 0.001, fmt: v => Math.round(v * 360) + '°' });
    miniSlider(grid, { key: 'scopeSaturation', label: 'SATURATION', min: 0, max: 1, step: 0.001, fmt: fmtPct });
    body.append(grid);

    const row = el('div', 'row toggle-row');
    row.append(makeCheck({ key: 'scopeAuto', label: 'AUTO COLOR' }), makeCheck({ key: 'scopeFreeze', label: 'FREEZE' }));
    body.append(row);
  }

  const GEN_ITEMS = [
    { id: 'vector', label: 'Vector Generator', icon: 'vector.png' },
    { id: 'chord', label: 'Chord Generator', icon: 'chord.png' },
    { id: 'blubb', label: 'Blubb', icon: 'blubb.png' },
    { id: 'butterfly', label: 'Butterfly', icon: 'butterfly.png' },
    { id: 'starfield', label: 'Starfield', icon: 'starfield.png' },
    { id: 'sincosDemo', label: 'Sincos Demo', icon: 'sincos.png' }
  ];
  const SCOPE_ITEMS = [
    { id: 'scopeV2', label: 'Oscilloscope V2', icon: 'scope_v2.png' }
  ];

  function buildFolder(body, kind) {
    const items = kind === 'generators' ? GEN_ITEMS : SCOPE_ITEMS;
    const grid = el('div', 'folder-grid');
    items.forEach(it => {
      const b = el('button', 'folder-item');
      b.type = 'button';
      b.title = 'Open ' + it.label;
      const img = el('img');
      img.src = 'assets/img/' + it.icon;
      img.width = 32; img.height = 32; img.alt = '';
      b.append(img, el('span', null, it.label));
      b.addEventListener('click', () => openWindow(it.id));
      grid.append(b);
    });
    body.append(grid);
    const note = el('div', 'folder-note');
    if (kind === 'generators') {
      note.textContent = '6 of 19 generators are playable in this browser demo. The full plug-in adds 13 more, from Fractal Spiral to Wirdo Spirals.';
    } else {
      note.textContent = 'Oscilloscope V2 is playable in this browser demo. The full plug-in adds Oscilloscope 1.1, Visualiser and Chladni.';
    }
    body.append(note);
  }

  function buildInfo(body, kind) {
    const wrap = el('div', 'info-copy');
    if (kind === 'help') {
      const h = el('div', 'info-h', 'Cathode browser demo');
      wrap.append(h);
      const paras = [
        'Click the Generators and Scopes folders on the desktop to open modules. Drag a window by its title bar. Click a taskbar button to switch windows, or click the active one to minimise it.',
        'This demo plays six generators — Vector Generator, Chord Generator, Blubb, Butterfly, Starfield and Sincos Demo — through the Oscilloscope V2 X-Y display. Sound is synthesised live in your browser.',
        'The built-in stereo drone stands in for a DAW track. With VEC ON, GEN MIX blends between the drone and the Vector Generator. Set GEN GAIN to −60 dB with GEN MIX at Vector to silence the track and hear a layer on its own.',
        'All module, scope and keyboard handling described on this page belongs to the full Cathode 1.8.4 plug-in. The browser demo is a playable slice of it.'
      ];
      paras.forEach(t => wrap.append(el('p', null, t)));
    } else {
      wrap.append(el('div', 'info-h', 'About this demo'));
      wrap.append(el('p', null, 'Cathode 1.8.4 — a dual-trace audio oscilloscope and vector generator for AU, VST3 and CLAP hosts, with a standalone app.'));
      wrap.append(el('p', null, 'This page runs a browser port of six of Cathode’s nineteen generator engines and the Oscilloscope V2 display. It uses the 1999 Windows 95 desktop from the plug-in.'));
      wrap.append(el('p', null, 'Icons: NineIcons Redux (MIT) and Red Star OS 3.0 folder artwork. VT323 font by The VT323 Project Authors (SIL OFL 1.1).'));
    }
    body.append(wrap);
  }

  const WINDOWS = {
    scopeV2: { title: 'Oscilloscope V2', icon: 'scope_v2_16.png', w: 524, place: [452, 28], build: buildScope, module: true },
    vector: { title: 'Vector Generator', icon: 'vector_16.png', w: 340, place: [136, 46], build: buildVector, module: true },
    chord: { title: 'Chord Generator', icon: 'chord_16.png', w: 340, place: [150, 110], build: buildChord, module: true },
    blubb: { title: 'Blubb', icon: 'blubb_16.png', w: 340, place: [176, 54], build: buildBlubb, module: true },
    butterfly: { title: 'Butterfly', icon: 'butterfly_16.png', w: 340, place: [176, 54], build: buildButterfly, module: true },
    starfield: { title: 'Starfield', icon: 'starfield_16.png', w: 340, place: [186, 86], build: buildStarfield, module: true },
    sincosDemo: { title: 'Sincos Demo', icon: 'sincos_16.png', w: 340, place: [150, 36], build: buildSincosDemo, module: true },
    generators: { title: 'Generators', icon: 'generators_folder_16.png', w: 372, place: [58, 70], build: b => buildFolder(b, 'generators') },
    scopes: { title: 'Scopes', icon: 'scopes_folder_16.png', w: 340, place: [78, 96], build: b => buildFolder(b, 'scopes') },
    help: { title: 'Cathode Help', icon: 'scope_v2_16.png', w: 400, place: [310, 120], build: b => buildInfo(b, 'help') },
    about: { title: 'About this demo', icon: null, w: 360, place: [340, 150], build: b => buildInfo(b, 'about') }
  };

  /* --------------------------------------------------------------- windows */

  const windowsLayer = $('#windows-layer');
  const windows = new Map();
  let zTop = 10;
  let activeId = null;
  const deskW = 1024, deskH = 588;

  function focusWindow(id) {
    const w = windows.get(id);
    if (!w) return;
    if (w.minimized) {
      w.minimized = false;
      w.el.style.display = '';
    }
    activeId = id;
    w.el.style.zIndex = String(++zTop);
    windows.forEach((win, winId) => {
      win.el.classList.toggle('is-active', winId === id);
    });
    updateTaskbar();
  }

  function closeWindow(id) {
    const w = windows.get(id);
    if (!w) return;
    w.el.remove();
    windows.delete(id);
    if (id === 'scopeV2') { scopeCanvas = null; scopeCtx = null; }
    if (activeId === id) {
      activeId = null;
      // Focus the top-most remaining visible window, if any.
      let top = null, topZ = -1;
      windows.forEach((win, winId) => {
        if (!win.minimized && parseInt(win.el.style.zIndex || '0', 10) > topZ) {
          top = winId; topZ = parseInt(win.el.style.zIndex || '0', 10);
        }
      });
      if (top) focusWindow(top); else updateTaskbar();
    } else {
      updateTaskbar();
    }
  }

  function startDrag(e, w) {
    if (e.button !== undefined && e.button !== 0) return;
    if (w.zoomed) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const startL = parseFloat(w.el.style.left) || 0;
    const startT = parseFloat(w.el.style.top) || 0;
    const head = e.currentTarget;
    try { head.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const move = ev => {
      const dx = (ev.clientX - startX) / deskScale;
      const dy = (ev.clientY - startY) / deskScale;
      const width = w.el.offsetWidth || 300;
      const height = w.el.offsetHeight || 100;
      let left = clamp(startL + dx, -width + 70, deskW - 70);
      let top = clamp(startT + dy, 0, deskH - 28);
      w.el.style.left = left + 'px';
      w.el.style.top = top + 'px';
      w.pos.left = left; w.pos.top = top;
    };
    const up = () => {
      head.removeEventListener('pointermove', move);
      head.removeEventListener('pointerup', up);
      head.removeEventListener('pointercancel', up);
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  }

  function toggleZoom(w) {
    if (!w.zoomed) {
      w.prev = { left: w.el.style.left, top: w.el.style.top, width: w.el.style.width, height: w.el.style.height };
      w.zoomed = true;
      w.el.classList.add('zoomed');
      w.el.style.left = '6px';
      w.el.style.top = '6px';
      w.el.style.width = (deskW - 12) + 'px';
      w.el.style.height = (deskH - 12) + 'px';
    } else {
      w.zoomed = false;
      w.el.classList.remove('zoomed');
      if (w.prev) {
        w.el.style.left = w.prev.left || '';
        w.el.style.top = w.prev.top || '';
        w.el.style.width = w.prev.width || '';
        w.el.style.height = w.prev.height || '';
      }
    }
  }

  function createWindow(id) {
    const spec = WINDOWS[id];
    if (!spec) return null;
    const win = el('section', 'win');
    win.dataset.id = id;
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', spec.title);
    win.style.width = spec.w + 'px';
    const place = spec.place || [120, 80];
    win.style.left = place[0] + 'px';
    win.style.top = place[1] + 'px';
    win.style.zIndex = String(++zTop);

    const title = el('div', 'titlebar');
    if (spec.icon) {
      const icon = el('img', 'tb-icon');
      icon.src = 'assets/img/' + spec.icon;
      icon.width = 16; icon.height = 16; icon.alt = '';
      title.append(icon);
    }
    title.append(el('span', 'tb-title', spec.title));
    const btns = el('div', 'tb-buttons');
    const zoomBtn = el('button', 'tb-btn tb-zoom', '□');
    zoomBtn.type = 'button'; zoomBtn.setAttribute('aria-label', 'Zoom ' + spec.title); zoomBtn.title = 'Zoom';
    const closeBtn = el('button', 'tb-btn tb-close', '×');
    closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', 'Close ' + spec.title); closeBtn.title = 'Close';
    btns.append(zoomBtn, closeBtn);
    title.append(btns);
    win.append(title);

    const body = el('div', 'win-body');
    win.append(body);
    windowsLayer.append(win);

    const w = { id, el: win, title: spec.title, icon: spec.icon, pos: { left: place[0], top: place[1] }, minimized: false, zoomed: false, prev: null };
    windows.set(id, w);

    title.addEventListener('pointerdown', ev => {
      if (ev.target.closest('.tb-btn')) return;
      focusWindow(id);
      startDrag(ev, w);
    });
    win.addEventListener('pointerdown', () => {
      if (activeId !== id) focusWindow(id);
    });
    zoomBtn.addEventListener('click', ev => { ev.stopPropagation(); toggleZoom(w); focusWindow(id); });
    closeBtn.addEventListener('click', ev => { ev.stopPropagation(); closeWindow(id); });

    spec.build(body);
    return w;
  }

  function openWindow(id) {
    hideStartMenu();
    let w = windows.get(id);
    if (!w) w = createWindow(id);
    if (!w) return;
    focusWindow(id);
  }

  function updateTaskbar() {
    const bar = $('#task-buttons');
    if (!bar) return;
    bar.textContent = '';
    windows.forEach((w, id) => {
      const b = el('button', 'task-btn' + (id === activeId && !w.minimized ? ' is-active' : ''));
      b.type = 'button';
      b.title = w.title;
      if (w.icon) {
        const img = el('img');
        img.src = 'assets/img/' + w.icon;
        img.width = 16; img.height = 16; img.alt = '';
        b.append(img);
      }
      b.append(el('span', null, w.title));
      b.addEventListener('click', () => {
        if (w.minimized) {
          focusWindow(id);
        } else if (activeId === id) {
          w.minimized = true;
          w.el.style.display = 'none';
          activeId = null;
          updateTaskbar();
        } else {
          focusWindow(id);
        }
      });
      bar.append(b);
    });
  }

  /* --------------------------------------------------------------- start menu */

  const startMenu = $('#start-menu');
  const startBtn = $('#start-btn');
  function hideStartMenu() {
    if (startMenu) startMenu.hidden = true;
    if (startBtn) startBtn.classList.remove('is-open');
  }
  function toggleStartMenu() {
    if (!startMenu) return;
    const show = startMenu.hidden;
    startMenu.hidden = !show;
    startBtn.classList.toggle('is-open', show);
  }
  if (startBtn) {
    startBtn.addEventListener('click', ev => { ev.stopPropagation(); toggleStartMenu(); });
  }
  document.addEventListener('pointerdown', ev => {
    if (!startMenu || startMenu.hidden) return;
    if (startMenu.contains(ev.target) || (startBtn && startBtn.contains(ev.target))) return;
    hideStartMenu();
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hideStartMenu(); });
  $$('#start-menu [data-open]').forEach(b => b.addEventListener('click', () => openWindow(b.dataset.open)));
  $$('[data-open]:not(#start-menu [data-open])').forEach(b => {
    if (b.closest('#start-menu')) return;
    b.addEventListener('click', ev => { ev.preventDefault(); openWindow(b.dataset.open); });
  });

  /* --------------------------------------------------------------- audio start */

  const overlay = $('#start-overlay');
  const startButton = $('#start-audio-btn');
  const overlayError = $('#start-error');
  const statusDot = $('#demo-status');
  const pauseBtn = $('#demo-pause');
  const volumeInput = $('#demo-volume');
  const volumeVal = $('#demo-volume-val');

  function updateVolumeUI() {
    if (volumeInput) volumeInput.value = String(state.volume);
    if (volumeVal) volumeVal.textContent = state.volume + '%';
    if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(VOL(), audioCtx.currentTime, 0.02);
    }
  }

  async function startAudio() {
    if (running || starting) return;
    starting = true;
    if (overlayError) overlayError.textContent = '';
    if (startButton) { startButton.disabled = true; startButton.textContent = 'Starting…'; }
    try {
      if (!navigator.mediaDevices && false) { /* no-op: keeps older browsers from tripping lint */ }
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio is not supported in this browser.');
      if (!audioCtx) {
        audioCtx = new Ctor();
        await audioCtx.audioWorklet.addModule('assets/worklet.js');
        node = new AudioWorkletNode(audioCtx, 'cathode-demo', {
          numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2]
        });
        masterGain = audioCtx.createGain();
        masterGain.gain.value = VOL();
        node.connect(masterGain);
        masterGain.connect(audioCtx.destination);
        node.port.onmessage = onScopeChunk;
      }
      pushParams();
      if (audioCtx.state !== 'running') await audioCtx.resume();
      running = true;
      ringWrite = 0;
      ringTotal = 0;
      if (overlay) overlay.classList.add('is-hidden');
      if (statusDot) { statusDot.textContent = 'Audio on'; statusDot.classList.add('is-on'); }
      if (pauseBtn) pauseBtn.textContent = 'Pause audio';
      if (scopeCanvas && scopeCtx) { /* next frame will show live data */ }
    } catch (err) {
      console.error('Cathode demo audio failed', err);
      if (overlayError) overlayError.textContent = 'Could not start audio: ' + (err && err.message ? err.message : err) + '. Try a current desktop browser.';
      if (statusDot) statusDot.textContent = 'Audio off';
    } finally {
      starting = false;
      if (startButton) { startButton.disabled = false; startButton.textContent = '▶ Start the demo'; }
    }
  }

  if (startButton) startButton.addEventListener('click', startAudio);
  if (overlay) overlay.addEventListener('pointerdown', ev => { ev.stopPropagation(); });
  if (pauseBtn) {
    pauseBtn.addEventListener('click', async () => {
      if (!running || !audioCtx) { await startAudio(); return; }
      if (audioCtx.state === 'running') {
        await audioCtx.suspend();
        pauseBtn.textContent = 'Resume audio';
        if (statusDot) { statusDot.textContent = 'Paused'; statusDot.classList.remove('is-on'); }
      } else {
        await audioCtx.resume();
        pauseBtn.textContent = 'Pause audio';
        if (statusDot) { statusDot.textContent = 'Audio on'; statusDot.classList.add('is-on'); }
      }
    });
  }
  if (volumeInput) {
    volumeInput.addEventListener('input', () => {
      state.volume = parseInt(volumeInput.value, 10);
      updateVolumeUI();
    });
    updateVolumeUI();
  }

  /* --------------------------------------------------------------- presets */

  const PRESETS = {
    lissajous: {
      target: 'vector',
      patch: {
        vecOn: true, genShape: 1, genRatioA: 3, genRatioB: 2, genRate: 110, genGain: 0, genMix: 1,
        genRotate: 0, genSkew: 0, genFold: 0, chordOn: false, chordType: 0, blubbOn: false,
        butterflyOn: false, starfieldOn: false, sincosDemoOn: false, scopeWindow: 1
      }
    },
    butterfly: {
      target: 'butterfly',
      patch: {
        vecOn: true, genGain: -60, genMix: 1, chordOn: false, chordType: 0, blubbOn: false,
        butterflyOn: true, starfieldOn: false, sincosDemoOn: false,
        butterflyPitch: 0, butterflyFly: 0.5, butterflyFlower: 0.5, butterflyRound: 0.5,
        butterflyFlutter: 0.12, butterflySpeed: 3.2, butterflyWhiny: 0, butterflyAttack: 30,
        butterflyLevel: 0.92, scopeWindow: 1
      }
    },
    blubb: {
      target: 'blubb',
      patch: {
        vecOn: true, genGain: -60, genMix: 1, chordOn: false, chordType: 0, blubbOn: true,
        butterflyOn: false, starfieldOn: false, sincosDemoOn: false,
        blubbDensity: 68, blubbSize: 0.7, blubbReact: 0.4, blubbJump: 0.45, blubbJumpBack: true,
        blubbHiTop: 60, blubbAttack: 2, blubbRelease: 10, blubbLevel: 0.95, scopeWindow: 2
      }
    },
    starfield: {
      target: 'starfield',
      patch: {
        vecOn: true, genGain: -60, genMix: 1, chordOn: false, chordType: 0, blubbOn: false,
        butterflyOn: false, starfieldOn: true, sincosDemoOn: false,
        starfieldPitch: 2500, starfieldGodspeed: 2.0, starfieldLevel: 0.95, scopeWindow: 2
      }
    },
    sincos: {
      target: 'sincosDemo',
      patch: {
        vecOn: true, genGain: -60, genMix: 1, chordOn: false, chordType: 0, blubbOn: false,
        butterflyOn: false, starfieldOn: false, sincosDemoOn: true,
        sincosDemoFreq: 110, sincosDemoPoint: 0.3, sincosDemoHypot: 0.3, sincosDemoCatheti: 0.2,
        sincosDemoRotate: 0.35, sincosDemoZoom: 0.4, sincosDemoPosition: 0.08, sincosDemoSlew: 40,
        sincosDemoPitch: 0, sincosDemoLevel: 0.9, scopeWindow: 1
      }
    },
    chord: {
      target: 'chord',
      patch: {
        vecOn: true, genGain: -60, genMix: 1, chordOn: true, chordType: 5, chordNote: 48,
        chordLevel: 0.85, blubbOn: false, butterflyOn: false, starfieldOn: false,
        sincosDemoOn: false, scopeWindow: 1
      }
    }
  };

  async function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    if (!running) await startAudio();
    // Close other generator windows but keep folders and the scope.
    Array.from(windows.keys()).forEach(id => {
      if (WINDOWS[id] && WINDOWS[id].module && id !== 'scopeV2' && id !== p.target) closeWindow(id);
    });
    if (!windows.has('scopeV2')) openWindow('scopeV2');
    setState(p.patch);
    openWindow(p.target);
    focusWindow(p.target);
    // Keep the scope visible under the module window where possible.
    const sw = windows.get('scopeV2');
    if (sw && !sw.zoomed && p.target !== 'scopeV2') sw.el.style.zIndex = String(Math.max(11, (parseInt(sw.el.style.zIndex || '0', 10))));
  }

  $$('[data-preset]').forEach(b => b.addEventListener('click', () => applyPreset(b.dataset.preset)));

  /* --------------------------------------------------------------- desktop fit */

  const shell = $('#desktop-shell');
  const desktop = $('#desktop');
  let deskScale = 1;
  let lastShellW = 0;
  function fitDesktop() {
    if (!shell || !desktop) return;
    const w = shell.clientWidth;
    if (!w) return;
    const widthChanged = w !== lastShellW;
    lastShellW = w;
    // Below a readable fit, hold the desktop at 0.8 and let the shell pan sideways.
    const minScale = 0.8;
    const pannable = w < 1024 * minScale;
    deskScale = pannable ? minScale : Math.min(1.12, w / 1024);
    const h = 640 * deskScale;
    shell.classList.toggle('is-pannable', pannable);
    desktop.classList.toggle('is-pannable', pannable);
    shell.style.height = h + 'px';
    desktop.style.transform = 'scale(' + deskScale + ')';
    if (pannable) {
      desktop.style.left = '0px';
      desktop.style.setProperty('--ov-w', (w / deskScale) + 'px');
      desktop.style.setProperty('--ov-h', (h / deskScale) + 'px');
      if (widthChanged && typeof shell.scrollTo === 'function') shell.scrollLeft = 0;
    } else {
      desktop.style.left = ((w - 1024 * deskScale) / 2) + 'px';
      desktop.style.removeProperty('--ov-w');
      desktop.style.removeProperty('--ov-h');
    }
  }
  if (window.ResizeObserver && shell) new ResizeObserver(fitDesktop).observe(shell);
  window.addEventListener('resize', fitDesktop);

  /* --------------------------------------------------------------- clock */

  function updateClock() {
    const c = $('#clock');
    if (!c) return;
    const d = new Date();
    c.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  setInterval(updateClock, 10000);
  updateClock();

  /* --------------------------------------------------------------- boot */

  function boot() {
    fillPreview();
    fitDesktop();
    openWindow('scopeV2');
    openWindow('vector');
    // Put the vector window in front of the scope, scope top-right.
    const sw = windows.get('scopeV2');
    if (sw) {
      sw.el.style.left = '500px';
      sw.el.style.top = '26px';
      sw.pos = { left: 500, top: 26 };
    }
    const vw = windows.get('vector');
    if (vw) {
      vw.el.style.left = '150px';
      vw.el.style.top = '44px';
      vw.pos = { left: 150, top: 44 };
      focusWindow('vector');
    }
    refresh();
    requestAnimationFrame(scopeFrame);
    requestAnimationFrame(fitDesktop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
