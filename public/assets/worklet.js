/* Cathode browser demo — audio engine (AudioWorkletProcessor).
   The Vector, Chord, Blubb, Butterfly, Starfield and Sincos Demo maths are
   JavaScript ports of the JUCE-free engines in Sources/*.h of Cathode 1.8.4.
   A small built-in stereo drone stands in for the DAW track on GEN MIX. */

const TWO_PI = Math.PI * 2;
const PI = Math.PI;

function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
function noteHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

/* ---------- xorshift random, used where the C++ uses mt19937 / xorshift ---------- */
function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/* ---------- Vector generator (Sources/VectorShape.h) ---------- */
function foldValue(value) {
  for (let i = 0; i < 8 && (value > 1 || value < -1); ++i)
    value = value > 1 ? 2 - value : -2 - value;
  return value;
}

function vectorShapePoint(shape, a, b, position) {
  position -= Math.floor(position);
  switch (shape) {
    case 2: { // polygon
      const sides = a < 3 ? 3 : a;
      const scaled = position * sides;
      const index = Math.floor(scaled);
      const fraction = scaled - index;
      const t0 = TWO_PI * (index % sides) / sides;
      const t1 = TWO_PI * ((index + 1) % sides) / sides;
      const x0 = Math.sin(t0), y0 = Math.cos(t0);
      const x1 = Math.sin(t1), y1 = Math.cos(t1);
      return { x: x0 + (x1 - x0) * fraction, y: y0 + (y1 - y0) * fraction };
    }
    case 3: { // spiral
      const turns = a < 1 ? 1 : a;
      const angle = TWO_PI * turns * position;
      return { x: position * Math.sin(angle), y: position * Math.cos(angle) };
    }
    case 4: { // star
      const sides = a < 3 ? 3 : a;
      let step = b < 1 ? 1 : b;
      const half = Math.floor(sides / 2);
      if (step > half) step = half > 0 ? half : 1;
      const scaled = position * sides;
      const index = Math.floor(scaled);
      const fraction = scaled - index;
      const vertex = (i) => {
        const vi = (((i * step) % sides) + sides) % sides;
        const angle = TWO_PI * vi / sides;
        return { x: Math.sin(angle), y: Math.cos(angle) };
      };
      const from = vertex(index), to = vertex(index + 1);
      return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
    }
    case 5: { // rose
      const petals = a < 1 ? 1 : a;
      const angle = TWO_PI * position;
      const radius = Math.cos(petals * angle);
      return { x: radius * Math.sin(angle), y: radius * Math.cos(angle) };
    }
    case 6: // figure eight
      return { x: Math.cos(TWO_PI * position), y: 0.5 * Math.sin(2 * TWO_PI * position) };
    case 7: { // spiro
      const rolling = 1 / (b < 1 ? 1 : b);
      const pen = 0.2 + 0.06 * (a < 1 ? 1 : a);
      const angle = TWO_PI * position;
      const ratio = (1 + rolling) / rolling;
      const x = (1 + rolling) * Math.cos(angle) - pen * Math.cos(ratio * angle);
      const y = (1 + rolling) * Math.sin(angle) - pen * Math.sin(ratio * angle);
      const scale = 1 / (1 + rolling + pen);
      return { x: x * scale, y: y * scale };
    }
    case 1: // lissajous
      return { x: Math.sin(TWO_PI * a * position), y: Math.cos(TWO_PI * b * position) };
    case 0:
    default: // circle
      return { x: Math.sin(TWO_PI * position), y: Math.cos(TWO_PI * position) };
  }
}

function applyVectorWarp(point, warp) {
  let x = point.x, y = point.y;
  if (warp.skew !== 0) x += warp.skew * y;
  if (warp.rotationDegrees !== 0) {
    const radians = warp.rotationDegrees * PI / 180;
    const c = Math.cos(radians), s = Math.sin(radians);
    const nx = x * c - y * s, ny = x * s + y * c;
    x = nx; y = ny;
  }
  if (warp.fold > 0) {
    const drive = 1 + warp.fold * 3;
    x = foldValue(x * drive);
    y = foldValue(y * drive);
  }
  return { x, y };
}

/* ---------- Chord generator (Sources/Chord.h) ---------- */
const CHORD_RATIOS = [
  [],
  [1, 1.5],
  [1, 4 / 3, 1.5],
  [1, 1.25, 1.5],
  [1, 1.2, 1.5],
  [1, 1.25, 1.5, 1.875],
  [1, 1.2, 1.5, 1.8],
  [1, 1.25, 1.5, 1.75],
  [1, 1.25, 1.5, 2.25]
];

class ChordEngine {
  constructor() {
    this.phases = [0, 0, 0, 0];
    this.activeType = 0;
    this.activeVoices = 0;
    this.smoothed = 0;
  }
  reset() {
    this.phases = [0, 0, 0, 0];
    this.activeType = 0;
    this.activeVoices = 0;
    this.smoothed = 0;
  }
  renderSample(p, sr) {
    const requested = clamp(p.chordType | 0, 0, 8);
    if (requested !== 0) {
      this.activeType = requested;
      this.activeVoices = CHORD_RATIOS[requested].length;
    }
    if (this.activeVoices <= 0) return [0, 0];
    const enabled = p.chordOn > 0.5;
    const level = (requested === 0 || !enabled) ? 0 : clamp(p.chordLevel, 0, 1);
    const coef = 1 - Math.exp(-1 / (0.020 * sr));
    this.smoothed += (level - this.smoothed) * coef;
    if (level <= 1e-4 && this.smoothed <= 1e-5) return [0, 0];

    const ratios = CHORD_RATIOS[this.activeType];
    const voices = this.activeVoices;
    const rootHz = noteHz(clamp(Math.round(p.chordNote), 0, 127));
    const voiceScale = 1 / voices;
    let l = 0, r = 0;
    for (let v = 0; v < voices; ++v) {
      const pan = voices > 1 ? -1 + 2 * v / (voices - 1) : 0;
      const theta = (pan + 1) * PI * 0.25;
      const voice = Math.sin(TWO_PI * this.phases[v]);
      l += voice * Math.cos(theta);
      r += voice * Math.sin(theta);
      this.phases[v] += rootHz * ratios[v] / sr;
      if (this.phases[v] >= 1) this.phases[v] -= Math.floor(this.phases[v]);
    }
    const g = this.smoothed * voiceScale;
    return [l * g, r * g];
  }
}

/* ---------- Blubb engine (Sources/Blubb.h) ---------- */
class BlubbEngine {
  constructor(sr) { this.reset(sr); }
  reset(sr) {
    this.sr = sr;
    this.rng = makeRng(0x0b10bb);
    this.phase = 0; this.currentHz = 220; this.targetHz = 220;
    this.amp = 0; this.ampTarget = 0;
    this.jumpLeft = 0; this.jumpRight = 0;
    this.jumpTargetLeft = 0; this.jumpTargetRight = 0;
    this.dropSamples = 0; this.untilNextDrop = 0;
    this.lfoPhase = 0; this.releasing = true; this.wasEnabled = false;
    this.lastAttack = -1; this.lastRelease = -1;
    this.attackCoeff = 0.01; this.releaseCoeff = 0.001;
    this.glideCoeff = 1 - Math.exp(-1 / (0.015 * sr));
    this.lfoIncrement = 1 / (3 * sr);
    this.level = 0;
  }
  trigger(p) {
    this.releasing = false;
    const size = clamp(p.blubbSize, 0, 1);
    const react = clamp(p.blubbReact, 0, 1);
    const jumpAmount = clamp(p.blubbJump, 0, 1);
    const velocity = 0.008 + this.rng() * 0.378;
    const sizeBase = velocity * size * react + size * (1 - react);
    this.ampTarget = sizeBase;
    const durationMs = 10 + (1 - velocity) * 70;
    this.dropSamples = Math.max(1, Math.round(durationMs * 0.001 * this.sr));
    const pitch = clamp(p.blubbHiTop, 24, 96) + this.rng() * 4 + this.lfoPhase * 12;
    this.targetHz = 440 * Math.pow(2, (pitch - 69) / 12);
    const jumpScale = (1 - sizeBase) * jumpAmount * 0.45;
    const back = p.blubbJumpBack > 0.5;
    const baseLeft = back ? 0 : this.jumpLeft;
    const baseRight = back ? 0 : this.jumpRight;
    this.jumpTargetLeft = clamp(baseLeft + (this.rng() * 2 - 1) * jumpScale, -0.8, 0.8);
    this.jumpTargetRight = clamp(baseRight + (this.rng() * 2 - 1) * jumpScale, -0.8, 0.8);
  }
  scheduleNextDrop(p) {
    const density = clamp(p.blubbDensity, 0, 100);
    const periodMs = 150 - density * 0.5 + this.rng() * 100;
    this.untilNextDrop = Math.max(1, Math.round(periodMs * 0.001 * this.sr));
  }
  beginRelease(p) {
    this.releasing = true;
    this.ampTarget = 0;
    if (p.blubbJumpBack > 0.5 || !(p.blubbOn > 0.5)) {
      this.jumpTargetLeft = 0;
      this.jumpTargetRight = 0;
    }
  }
  renderSample(p) {
    const enabled = p.blubbOn > 0.5;
    const levelTarget = enabled ? clamp(p.blubbLevel, 0, 1) : 0;
    this.level += (levelTarget - this.level) * (1 - Math.exp(-1 / (0.020 * this.sr)));
    if (!enabled && this.level <= 1e-4 && !this.releasing && this.amp <= 1e-6) return [0, 0];

    const attackMs = Math.max(0.5, p.blubbAttack);
    const releaseMs = Math.max(0.5, p.blubbRelease);
    if (Math.abs(attackMs - this.lastAttack) > 1e-4) {
      this.lastAttack = attackMs;
      this.attackCoeff = 1 - Math.exp(-1 / (attackMs * 0.001 * this.sr));
    }
    if (Math.abs(releaseMs - this.lastRelease) > 1e-4) {
      this.lastRelease = releaseMs;
      this.releaseCoeff = 1 - Math.exp(-1 / (releaseMs * 0.001 * this.sr));
    }

    if (enabled && !this.wasEnabled) this.untilNextDrop = 0;
    if (!enabled && this.wasEnabled) this.beginRelease(p);
    this.wasEnabled = enabled;

    if (enabled) {
      if (this.untilNextDrop <= 0) {
        this.trigger(p);
        this.scheduleNextDrop(p);
      } else {
        --this.untilNextDrop;
      }
    } else if (!this.releasing && this.amp > 1e-6) {
      this.beginRelease(p);
    }

    if (this.dropSamples > 0) {
      --this.dropSamples;
      if (this.dropSamples <= 0) this.beginRelease(p);
    }

    const coeff = this.releasing ? this.releaseCoeff : this.attackCoeff;
    this.amp += (this.ampTarget - this.amp) * coeff;
    this.jumpLeft += (this.jumpTargetLeft - this.jumpLeft) * coeff;
    this.jumpRight += (this.jumpTargetRight - this.jumpRight) * coeff;
    this.currentHz += (this.targetHz - this.currentHz) * this.glideCoeff;
    this.lfoPhase += this.lfoIncrement;
    if (this.lfoPhase >= 1) this.lfoPhase -= Math.floor(this.lfoPhase);

    const sine = Math.sin(TWO_PI * this.phase);
    const cosine = Math.cos(TWO_PI * this.phase);
    this.phase += this.currentHz / this.sr;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);

    const g = this.level;
    return [(cosine * this.amp + this.jumpLeft) * g, (sine * this.amp + this.jumpRight) * g];
  }
}

/* ---------- Butterfly engine (Sources/Butterfly.h) ---------- */
class ButterflyEngine {
  constructor(sr) { this.reset(sr); }
  reset(sr) {
    this.sr = sr;
    this.phase = 0; this.flutterPhase = 0; this.whinyPhase = 0;
    this.currentHz = noteHz(48); this.gain = 0; this.levelSmoothed = 0.8;
    this.wasEnabled = false; this.attackCoeff = 1;
    this.releaseCoeff = 1 - Math.exp(-1 / (0.020 * sr));
    this.levelCoeff = 1 - Math.exp(-1 / (0.015 * sr));
    this.frequencyCoeff = 1 - Math.exp(-1 / (0.002 * sr));
  }
  renderSample(p) {
    const enabled = p.butterflyOn > 0.5;
    if (enabled && !this.wasEnabled) {
      this.gain = 0;
      const attackSeconds = Math.max(0.0015, clamp(p.butterflyAttack, 0, 1000) * 0.001);
      this.attackCoeff = 1 - Math.exp(-1 / (attackSeconds * this.sr));
    }
    this.wasEnabled = enabled;
    const targetGain = enabled ? 1 : 0;
    const gainCoeff = enabled ? this.attackCoeff : this.releaseCoeff;
    this.gain += (targetGain - this.gain) * gainCoeff;
    if (!enabled && this.gain <= 1e-5) return [0, 0];

    const wantedLevel = clamp(p.butterflyLevel, 0, 1);
    this.levelSmoothed += (wantedLevel - this.levelSmoothed) * this.levelCoeff;

    const pitch = clamp(p.butterflyPitch, -12, 12);
    const pitchRatio = Math.pow(2, pitch / 12);
    const baseNote = 48;
    const whiny = clamp(p.butterflyWhiny, 0, 10);
    let targetHz = noteHz(baseNote) * pitchRatio;
    if (whiny > 0.001) {
      this.whinyPhase += whiny / this.sr;
      if (this.whinyPhase >= 1) this.whinyPhase -= Math.floor(this.whinyPhase);
      const whine = Math.cos(TWO_PI * this.whinyPhase);
      targetHz = noteHz(baseNote) * Math.pow(0.5, whine * pitchRatio);
    }
    if (!Number.isFinite(targetHz)) targetHz = noteHz(baseNote);
    this.currentHz += (targetHz - this.currentHz) * this.frequencyCoeff;
    this.phase += this.currentHz / this.sr;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);

    const speed = clamp(p.butterflySpeed, 0, 10);
    this.flutterPhase += speed / this.sr;
    if (this.flutterPhase >= 1) this.flutterPhase -= Math.floor(this.flutterPhase);
    const flutter = clamp(p.butterflyFlutter, 0, 1);
    const flutterLfo = Math.cos(TWO_PI * this.flutterPhase);

    const t = TWO_PI * 12 * this.phase;
    const fly = clamp(p.butterflyFly, 0, 1);
    const flower = clamp(p.butterflyFlower, 0, 1);
    const round = clamp(p.butterflyRound, 0, 1);
    const shapeFly = Math.pow(2.714, Math.cos(t));
    const shapeFlower = 2 * Math.cos(4 * t);
    const shapeRound = Math.pow(Math.sin(t / 12), 5);
    const radial = (fly * shapeFly - flower * shapeFlower - round * shapeRound) / 3;
    const wing = TWO_PI * this.phase * (12 + flutter * flutterLfo);

    let left = radial * Math.sin(wing) * 0.75;
    let right = radial * Math.cos(wing) * 0.75;
    left = Number.isFinite(left) ? clamp(left, -2, 2) : 0;
    right = Number.isFinite(right) ? clamp(right, -2, 2) : 0;
    const outputGain = this.gain * this.levelSmoothed;
    return [left * outputGain, right * outputGain];
  }
}

/* ---------- Starfield engine (Sources/Starfield.h) ---------- */
class StarfieldEngine {
  constructor(sr) { this.reset(sr); }
  reset(sr) {
    this.sr = sr;
    this.gain = 0; this.wasEnabled = false; this.resetWas = false;
    this.starIndex = 0; this.phase = 0; this.randomState = 0x57415246;
    this.starX = 0; this.starY = 0;
    this.pitchSmoothed = 2500; this.godspeedSmoothed = 2;
    this.levelSmoothed = 0.6;
    this.smoothCoeff = 1 - Math.exp(-1 / (0.02 * sr));
    this.gainCoeff = 1 - Math.exp(-1 / (0.004 * sr));
    this.randomizeStar();
  }
  randomUnit() {
    let s = this.randomState >>> 0;
    s ^= (s << 13) >>> 0; s >>>= 0;
    s ^= s >>> 17;
    s ^= (s << 5) >>> 0; s >>>= 0;
    this.randomState = s;
    return ((s >>> 8) & 0x00ffffff) / 16777215;
  }
  randomizeStar() {
    this.starX = this.randomUnit() * 2 - 1;
    this.starY = this.randomUnit() * 2 - 1;
  }
  renderSample(p) {
    const enabled = p.starfieldOn > 0.5;
    const resetEdge = (p.starfieldReset > 0.5) !== this.resetWas;
    this.resetWas = p.starfieldReset > 0.5;
    if (enabled && (!this.wasEnabled || resetEdge)) {
      this.starIndex = 0; this.phase = 0; this.gain = 0;
      this.randomizeStar();
    }
    this.wasEnabled = enabled;
    const targetGain = enabled ? 1 : 0;
    this.gain += (targetGain - this.gain) * this.gainCoeff;
    this.pitchSmoothed += (clamp(p.starfieldPitch, 0, 10000) - this.pitchSmoothed) * this.smoothCoeff;
    this.godspeedSmoothed += (clamp(p.starfieldGodspeed, 0.1, 20) - this.godspeedSmoothed) * this.smoothCoeff;
    this.levelSmoothed += (clamp(p.starfieldLevel, 0, 1) - this.levelSmoothed) * this.smoothCoeff;
    if (!enabled && this.gain <= 1e-6) return [0, 0];

    const flightsPerSecond = Math.max(0.1, this.godspeedSmoothed);
    this.phase += flightsPerSecond / this.sr;
    if (this.phase >= 1) {
      this.phase -= Math.floor(this.phase);
      this.starIndex = (this.starIndex + 1) % 16;
      this.randomizeStar();
    }
    const curve = clamp(1 + this.pitchSmoothed / 1250, 1, 9);
    const depth = Math.pow(this.phase, curve);
    const scale = 0.25 + 2.25 * depth;
    const fadeIn = clamp(this.phase / 0.02, 0, 1);
    const fadeOut = clamp((1 - this.phase) / 0.08, 0, 1);
    const envelope = fadeIn * fadeOut;
    const g = this.levelSmoothed * this.gain * envelope * scale;
    return [clamp(this.starX * g, -2, 2), clamp(this.starY * g, -2, 2)];
  }
}

/* ---------- Sincos Demo engine (Sources/SincosDemo.h) ---------- */
function sdTriangle(phase, duty) {
  phase -= Math.floor(phase);
  duty = clamp(duty, 1e-6, 1 - 1e-6);
  return phase < duty ? phase / duty : (1 - phase) / (1 - duty);
}
function sdClip01(v) { return clamp(v, 0, 1); }

class SincosDemoEngine {
  constructor(sr) { this.reset(sr); }
  reset(sr) {
    this.sr = sr;
    this.phase = 0; this.gain = 0; this.wasEnabled = false;
    this.frequencySmoothed = 220; this.pointSmoothed = 0; this.hypotenuseSmoothed = 0;
    this.cathetiSmoothed = 0; this.rotateSmoothed = 0; this.zoomSmoothed = 0;
    this.positionSmoothed = 0; this.pitchSmoothed = 0; this.levelSmoothed = 0.8;
    this.slewCoeff = 1; this.lastSlewMs = -1;
    this.gainCoeff = 1 - Math.exp(-1 / (0.004 * sr));
  }
  shape(phas, point, hypotenuse, catheti, rotate, zoom, position) {
    const pointerInt = hypotenuse * 0.2;
    const triangleInt = catheti * 0.2;
    const internalZoom = 0.75 * zoom;
    const int1 = 1, int2 = pointerInt, int3 = triangleInt;
    const int4 = internalZoom / (1.01 - internalZoom);
    const int5 = int4;
    const total = int1 + int2 + int3 + int4 + int5;
    const t1 = int1 / total;
    const t2 = (int1 + int2) / total;
    const t3 = (int1 + int2 + int3) / total;
    const t4 = (int1 + int2 + int3 + int4) / total;
    const t5 = 1;

    let phas1 = 0, phas2 = 0, phas3 = 0, phas4 = 0, phas5 = 0;
    let p1 = false, p2 = false, p3 = false, p4 = false, p5 = false;
    if (phas < t1) { phas1 = phas / t1; p1 = true; }
    else if (phas < t2) { phas2 = (phas - t1) / (t2 - t1); p2 = true; }
    else if (phas < t3) { phas3 = (phas - t2) / (t3 - t2); p3 = true; }
    else if (phas < t4) { phas4 = (phas - t3) / (t4 - t3); p4 = true; }
    else if (phas < t5) { phas5 = (phas - t4) / (t5 - t4); p5 = true; }

    let waveX = 0, waveY = 0, z = 1;

    if (p1) {
      const angle = sdClip01(phas1 * (1 + point) - point / 2) + position;
      waveX = Math.cos(TWO_PI * angle);
      waveY = Math.sin(TWO_PI * angle);
    } else if (p2) {
      const line = 1 - sdTriangle(phas2, 0.5 + 0.5 * (triangleInt > 0 ? 1 : 0));
      waveX = line * Math.cos(TWO_PI * position);
      waveY = line * Math.sin(TWO_PI * position);
    } else if (p3) {
      const cosine = Math.cos(TWO_PI * position);
      const sine = Math.sin(TWO_PI * position);
      const sum = Math.abs(cosine) + Math.abs(sine);
      const cosPart = Math.abs(cosine / sum);
      const sinPart = Math.abs(sine / sum);
      phas3 = 1 - sdTriangle(phas3, 0.5 - 0.5 * (pointerInt > 0 ? 1 : 0));
      if (cosPart > 1e-12 && phas3 < cosPart) {
        waveX = phas3 / cosPart * cosine;
      } else {
        waveX = cosine;
        if (sinPart > 1e-12) waveY = (phas3 - cosPart) / sinPart * sine;
      }
    } else if (p4) {
      phas4 = sdTriangle(phas4, 0.5);
      const lineLength = 1 - Math.cos(TWO_PI * position);
      const kk = 2 + 18 * internalZoom;
      if (phas4 * kk < lineLength) {
        waveX = 1 - lineLength + phas4 * kk;
        waveY = Math.sin(TWO_PI * position);
      } else {
        z = 0;
        const denominator = kk - lineLength;
        if (denominator > 1e-12) {
          const phes = (phas4 * kk - lineLength) / denominator;
          waveX = 1 - 2 * internalZoom + phes * 2 * internalZoom;
          const waves = -TWO_PI * position + 2 * internalZoom * PI * phes / Math.max(1e-12, 1 - internalZoom);
          waveY = -internalZoom - (1 - internalZoom) * Math.sin(waves);
        }
      }
    } else if (p5) {
      phas5 = sdTriangle(phas5, 0.5);
      const cosine = Math.cos(TWO_PI * position);
      const sine = Math.sin(TWO_PI * position);
      const lineLength = 1 - sine;
      const cret = rotate * (1 - cosine);
      const lineTime = lineLength + cret;
      const kk = 2 + 18 * internalZoom;
      if (phas5 * kk < lineTime) {
        waveX = cosine;
        waveY = 1 - lineLength + phas5 * kk;
        if (phas5 * kk >= lineLength && cret > 1e-12 && rotate > 1e-12) {
          const angle = (PI / 2) * (waveY - 1) * rotate / cret;
          waveX = -Math.cos(angle) * cret / rotate + 1;
          waveY = Math.sin(angle) * cret / rotate + 1;
        }
      } else {
        z = 0;
        const denominator = kk - lineLength - cret;
        if (denominator > 1e-12) {
          const phes = (phas5 * kk - lineLength - cret) / denominator;
          const x1 = (Math.cos(-TWO_PI * position + 2 * internalZoom * PI * phes / Math.max(1e-12, 1 - internalZoom)) - 1) * (1 - internalZoom);
          const y1 = phes * 2 * internalZoom;
          const angle = (PI / 2) * rotate;
          waveX = x1 * Math.cos(angle) + y1 * Math.sin(angle) + 1 - 2 * internalZoom;
          waveY = y1 * Math.cos(angle) - x1 * Math.sin(angle) + 1 - 2 * internalZoom;
        }
      }
    }

    const scale = 1 - z * internalZoom;
    const offset = z * internalZoom;
    return { left: waveX * scale - offset, right: waveY * scale - offset };
  }
  renderSample(p) {
    const rounded = Math.round(clamp(p.sincosDemoSlew, 0, 1000));
    if (rounded !== this.lastSlewMs) {
      this.lastSlewMs = rounded;
      const seconds = Math.max(0.0005, rounded * 0.001);
      this.slewCoeff = rounded <= 0 ? 1 : 1 - Math.exp(-1 / (seconds * this.sr));
    }
    const enabled = p.sincosDemoOn > 0.5;
    if (enabled && !this.wasEnabled) { this.phase = 0; this.gain = 0; }
    this.wasEnabled = enabled;
    this.gain += ((enabled ? 1 : 0) - this.gain) * this.gainCoeff;
    if (!enabled && this.gain <= 1e-6) return [0, 0];

    const sc = this.slewCoeff;
    this.frequencySmoothed += (clamp(p.sincosDemoFreq, 20, 1000) - this.frequencySmoothed) * sc;
    this.pointSmoothed += (clamp(p.sincosDemoPoint, 0, 1) - this.pointSmoothed) * sc;
    this.hypotenuseSmoothed += (clamp(p.sincosDemoHypot, 0, 1) - this.hypotenuseSmoothed) * sc;
    this.cathetiSmoothed += (clamp(p.sincosDemoCatheti, 0, 1) - this.cathetiSmoothed) * sc;
    this.rotateSmoothed += (clamp(p.sincosDemoRotate, 0, 1) - this.rotateSmoothed) * sc;
    this.zoomSmoothed += (clamp(p.sincosDemoZoom, 0, 1) - this.zoomSmoothed) * sc;
    this.positionSmoothed += (clamp(p.sincosDemoPosition, 0, 1) - this.positionSmoothed) * sc;
    this.pitchSmoothed += (clamp(p.sincosDemoPitch, -48, 48) - this.pitchSmoothed) * sc;
    this.levelSmoothed += (clamp(p.sincosDemoLevel, 0, 1) - this.levelSmoothed) * sc;

    const transposed = this.frequencySmoothed * Math.pow(2, this.pitchSmoothed / 12);
    const hz = clamp(transposed, 0, 0.45 * this.sr);
    this.phase += hz / this.sr;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);

    const s = this.shape(this.phase, this.pointSmoothed, this.hypotenuseSmoothed,
      this.cathetiSmoothed, this.rotateSmoothed, this.zoomSmoothed, this.positionSmoothed);
    const g = this.gain * this.levelSmoothed;
    return [clamp(s.left * g, -2, 2), clamp(s.right * g, -2, 2)];
  }
}

/* ---------- Processor ---------- */
const SCOPE_CHUNK = 1024;

class CathodeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    this.p = {
      vecOn: true, genShape: 1, genRatioA: 3, genRatioB: 2, genRate: 110,
      genGain: -6, genMix: 1, genRotate: 0, genSkew: 0, genFold: 0,
      chordOn: false, chordType: 0, chordNote: 60, chordLevel: 0.6,
      blubbOn: false, blubbDensity: 45, blubbSize: 0.5, blubbReact: 0.25,
      blubbJump: 0.3, blubbJumpBack: true, blubbHiTop: 60, blubbAttack: 4,
      blubbRelease: 12, blubbLevel: 0.7,
      butterflyOn: false, butterflyPitch: 0, butterflyFly: 0.5, butterflyFlower: 0.5,
      butterflyRound: 0.5, butterflyFlutter: 0.03, butterflySpeed: 5,
      butterflyWhiny: 5, butterflyAttack: 0, butterflyLevel: 0.8,
      starfieldOn: false, starfieldPitch: 2500, starfieldGodspeed: 2,
      starfieldLevel: 0.6, starfieldReset: false,
      sincosDemoOn: false, sincosDemoFreq: 110, sincosDemoPoint: 0.35,
      sincosDemoHypot: 0.25, sincosDemoCatheti: 0.15, sincosDemoRotate: 0.3,
      sincosDemoZoom: 0.35, sincosDemoPosition: 0.1, sincosDemoSlew: 20,
      sincosDemoPitch: 0, sincosDemoLevel: 0.8
    };
    this.dryT = 0;
    this.vectorPhase = 0;
    this.mixSmoothed = 0;
    this.gainSmoothed = 0.5;
    this.mixCoef = 1 - Math.exp(-1 / (0.020 * sr));
    this.chord = new ChordEngine();
    this.blubb = new BlubbEngine(sr);
    this.butterfly = new ButterflyEngine(sr);
    this.starfield = new StarfieldEngine(sr);
    this.sincosDemo = new SincosDemoEngine(sr);
    this.scopeL = new Float32Array(SCOPE_CHUNK);
    this.scopeR = new Float32Array(SCOPE_CHUNK);
    this.scopePos = 0;
    this.port.onmessage = (event) => {
      const d = event.data;
      if (!d) return;
      if (d.type === 'params') Object.assign(this.p, d.params);
      else if (d.type === 'restartStarfield') this.p.starfieldReset = !(this.p.starfieldReset > 0.5);
    };
  }

  drySample() {
    // Built-in stereo "track": an exact 2:3 pair at 110 Hz and 165 Hz,
    // so its X/Y trace closes. It is the stand-in for DAW audio on GEN MIX.
    const t = this.dryT;
    const am = 0.82 + 0.18 * Math.sin(TWO_PI * 0.13 * t);
    const l = 0.19 * (Math.sin(TWO_PI * 110 * t) + 0.22 * Math.sin(TWO_PI * 220 * t + 0.5)) * am;
    const r = 0.19 * (Math.sin(TWO_PI * 165 * t) + 0.22 * Math.sin(TWO_PI * 330 * t + 0.5));
    this.dryT += 1 / sampleRate;
    if (this.dryT > 10000) this.dryT -= 10000;
    return [l, r];
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output.length > 1 ? output[1] : output[0];
    const frames = left.length;
    const p = this.p;
    const sr = sampleRate;

    // Per-block settings objects for the ported engines.
    const vecShape = clamp(p.genShape | 0, 0, 7);
    const ratioA = clamp(p.genRatioA | 0, 1, 12);
    const ratioB = clamp(p.genRatioB | 0, 1, 12);
    const warp = { rotationDegrees: p.genRotate, skew: p.genSkew, fold: p.genFold };
    const vecEnabled = p.vecOn > 0.5;
    const targetMix = vecEnabled ? clamp(p.genMix, 0, 1) : 0;
    const gainTarget = p.genGain <= -60 ? 0 : Math.pow(10, clamp(p.genGain, -60, 0) / 20);
    const inc = clamp(p.genRate, 0.2, 2000) / sr;

    for (let i = 0; i < frames; ++i) {
      // 1. Dry track + Vector Generator crossfade.
      let [l, r] = this.drySample();
      this.mixSmoothed += (targetMix - this.mixSmoothed) * this.mixCoef;
      this.gainSmoothed += (gainTarget - this.gainSmoothed) * this.mixCoef;
      if (this.mixSmoothed > 1e-4) {
        const point = applyVectorWarp(vectorShapePoint(vecShape, ratioA, ratioB, this.vectorPhase), warp);
        const m = this.mixSmoothed;
        const gl = point.x * this.gainSmoothed;
        const gr = point.y * this.gainSmoothed;
        l = l * (1 - m) + gl * m;
        r = r * (1 - m) + gr * m;
      }
      this.vectorPhase += inc;
      if (this.vectorPhase >= 1) this.vectorPhase -= Math.floor(this.vectorPhase);

      // 2. Layer generators add on top of the track, as in Cathode.
      if (p.chordOn > 0.5 || p.chordType !== 0) {
        const c = this.chord.renderSample(p, sr);
        l += c[0]; r += c[1];
      }
      if (p.butterflyOn > 0.5) {
        const b = this.butterfly.renderSample(p);
        l += b[0]; r += b[1];
      }
      if (p.blubbOn > 0.5) {
        const b = this.blubb.renderSample(p);
        l += b[0]; r += b[1];
      }
      if (p.starfieldOn > 0.5 || p.starfieldReset) {
        const s = this.starfield.renderSample(p);
        l += s[0]; r += s[1];
      }
      if (p.sincosDemoOn > 0.5) {
        const s = this.sincosDemo.renderSample(p);
        l += s[0]; r += s[1];
      }

      // 3. Scope feed (raw), then soft-limited audio output.
      this.scopeL[this.scopePos] = clamp(l, -4, 4);
      this.scopeR[this.scopePos] = clamp(r, -4, 4);
      if (++this.scopePos >= SCOPE_CHUNK) {
        const sl = this.scopeL, srArr = this.scopeR;
        this.scopeL = new Float32Array(SCOPE_CHUNK);
        this.scopeR = new Float32Array(SCOPE_CHUNK);
        this.scopePos = 0;
        this.port.postMessage({ type: 'scope', l: sl, r: srArr }, [sl.buffer, srArr.buffer]);
      }
      left[i] = Math.tanh(l);
      right[i] = Math.tanh(r);
    }
    return true;
  }
}

registerProcessor('cathode-demo', CathodeProcessor);
