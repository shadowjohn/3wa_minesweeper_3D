/* Original synthesized tempered-glass cues with 3 selectable A/B/C packs,
   independent FX PRNG variation, limiter clipping protection, and voice cap.
   Audio device opens strictly inside a user gesture. */
(() => {
  'use strict';
  const MAX_VOICES = 28;
  const PACKS = Object.freeze({
    A: Object.freeze({
      id: 'A',
      name: '清脆鋼化玻璃 (A)',
      crackBand: [4200, 1850],
      crackDur: 0.032,
      bodyTone: [540, 215],
      glassModes: [2680, 4310, 5890],
      dropBand: [3150, 6300],
      dropCount: [3, 4],
      cascadeBase: 520,
      cascadeStep: 2,
      flagTone: [880, 1320],
      impactSub: [118, 34],
      impactMid: [265, 62],
      impactNoise: [3400, 125],
      impactRain: 9
    }),
    B: Object.freeze({
      id: 'B',
      name: '厚切建築玻璃 (B)',
      crackBand: [2650, 1120],
      crackDur: 0.044,
      bodyTone: [390, 152],
      glassModes: [1760, 2940, 4120],
      dropBand: [2100, 4350],
      dropCount: [3, 4],
      cascadeBase: 392,
      cascadeStep: 2,
      flagTone: [660, 990],
      impactSub: [96, 28],
      impactMid: [215, 48],
      impactNoise: [2500, 95],
      impactRain: 10
    }),
    C: Object.freeze({
      id: 'C',
      name: '晶透微光玻璃 (C)',
      crackBand: [5600, 2750],
      crackDur: 0.026,
      bodyTone: [680, 290],
      glassModes: [3580, 5340, 7180],
      dropBand: [4100, 7600],
      dropCount: [4, 5],
      cascadeBase: 587,
      cascadeStep: 2.5,
      flagTone: [1046, 1568],
      impactSub: [132, 38],
      impactMid: [310, 74],
      impactNoise: [4400, 150],
      impactRain: 10
    })
  });

  function hashSeed(seed) {
    let h = 2166136261 >>> 0;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 0x9e3779b9;
  }
  function createRng(seed) {
    let a = hashSeed(seed);
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class MineSound {
    constructor({ pack, fxSeed } = {}) {
      this.supported = !!(window.AudioContext || window.webkitAudioContext);
      this.enabled = this.supported;
      this.sources = new Set();
      this.voiceMeta = new Map();
      this.pending = null;
      this.peakVoices = 0;
      this.lastCueSummary = null;
      this.fireworkCues = { launch: 0, burst: 0 };
      const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
      const initialPack = (pack ?? params?.get('soundPack') ?? 'A').toUpperCase();
      this.packId = PACKS[initialPack] ? initialPack : 'A';
      this.setFxSeed(fxSeed ?? params?.get('fxSeed') ?? ('sfx-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)));
    }

    get pack() { return PACKS[this.packId] || PACKS.A; }

    setPack(id) {
      const key = String(id || 'A').toUpperCase();
      if (!PACKS[key]) return this.packId;
      this.packId = key;
      return this.packId;
    }

    cyclePack() {
      const order = ['A', 'B', 'C'];
      const next = order[(order.indexOf(this.packId) + 1) % order.length];
      return this.setPack(next);
    }

    setFxSeed(seed) {
      this.fxSeed = String(seed);
      this.rng = createRng(this.fxSeed);
    }

    setEnabled(enabled) {
      this.enabled = this.supported && enabled;
      if (!this.enabled) this.stop();
    }

    async unlock() {
      if (!this.enabled) return false;
      try {
        if (!this.context || this.context.state === 'closed') {
          const Audio = window.AudioContext || window.webkitAudioContext;
          const ctx = new Audio();
          // Limiter / soft compressor on master bus prevents clipping during big cascades & impacts
          this.limiter = ctx.createDynamicsCompressor();
          this.limiter.threshold.value = -6;
          this.limiter.knee.value = 6;
          this.limiter.ratio.value = 12;
          this.limiter.attack.value = 0.002;
          this.limiter.release.value = 0.09;
          this.master = ctx.createGain();
          this.master.gain.value = 0.68;
          this.limiter.connect(this.master);
          this.master.connect(ctx.destination);
          // Deterministic noise buffer so audio variation stays reproducible under fixed fxSeed
          this.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate);
          const samples = this.noise.getChannelData(0);
          const noiseRng = createRng('mine-glass-noise-v1');
          for (let i = 0; i < samples.length; i++) samples[i] = noiseRng() * 2 - 1;
          this.context = ctx;
        }
        if (this.context.state !== 'running') {
          this.resuming ??= this.context.resume().finally(() => { this.resuming = null; });
          await this.resuming;
        }
        if (!this.enabled || this.context.state !== 'running') return false;
        const cue = this.pending;
        this.pending = null;
        cue?.();
        return true;
      } catch {
        this.pending = null;
        return false;
      }
    }

    canPlay(cue) {
      if (!this.enabled) return false;
      if (this.context?.state === 'running') return true;
      this.pending = cue;
      return false;
    }

    enforceVoiceCap(priority) {
      while (this.sources.size >= MAX_VOICES) {
        let victim = null;
        let victimPrio = Infinity;
        let victimTime = Infinity;
        for (const [src, meta] of this.voiceMeta.entries()) {
          if (meta.priority < victimPrio || (meta.priority === victimPrio && meta.when < victimTime)) {
            victim = src; victimPrio = meta.priority; victimTime = meta.when;
          }
        }
        if (!victim || victimPrio > priority) return false;
        try { victim.stop(); } catch { /* ended */ }
        this.sources.delete(victim);
        this.voiceMeta.delete(victim);
      }
      return true;
    }

    voice(source, endNode, when, duration, volume, priority = 1, attack = 0.004, offset = 0, tail = null, pan = 0) {
      if (!this.enforceVoiceCap(priority)) return false;
      const env = this.context.createGain();
      const safeVol = Math.max(0.0005, Math.min(0.85, volume));
      env.gain.setValueAtTime(0.0001, when);
      env.gain.exponentialRampToValueAtTime(safeVol, when + attack);
      if (tail !== null && duration - tail > attack) env.gain.setValueAtTime(safeVol, when + duration - tail);
      env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
      endNode.connect(env);
      const stereo = pan ? this.context.createStereoPanner?.() : null;
      if (stereo) {
        stereo.pan.setValueAtTime(pan, when);
        env.connect(stereo).connect(this.limiter);
      } else {
        env.connect(this.limiter);
      }
      this.sources.add(source);
      this.voiceMeta.set(source, { priority, when });
      if (this.sources.size > this.peakVoices) this.peakVoices = this.sources.size;
      source.onended = () => {
        this.sources.delete(source);
        this.voiceMeta.delete(source);
        try { source.disconnect(); } catch {}
        try { endNode.disconnect(); } catch {}
        try { env.disconnect(); } catch {}
        try { stereo?.disconnect(); } catch {}
      };
      if (offset > 0) source.start(when, offset);
      else source.start(when);
      source.stop(when + duration + 0.018);
      return true;
    }

    tone(when, frequency, tail, duration, volume, type = 'sine', priority = 1, attack = 0.004, pan = 0) {
      const osc = this.context.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, frequency), when);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, tail), when + duration);
      return this.voice(osc, osc, when, duration, volume, priority, attack, 0, null, pan);
    }

    grain(when, pitch, tail, duration, volume, type = 'bandpass', q = 2.4, priority = 1, attack = 0.002, pan = 0, release = null) {
      const source = this.context.createBufferSource();
      source.buffer = this.noise;
      const filter = this.context.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(40, pitch), when);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, tail), when + duration);
      source.connect(filter);
      return this.voice(source, filter, when, duration, volume, priority, attack, 0, release, pan);
    }

    // Crisp tempered-glass crack aligned with 0ms reveal + staggered shard drop clinks (120-360ms).
    click(count = 1) {
      const p = this.pack;
      const jitter = 0.91 + this.rng() * 0.19; // subtle per-open pitch variation
      const dropMin = p.dropCount[0], dropMax = p.dropCount[1];
      const nDrops = dropMin + Math.floor(this.rng() * (dropMax - dropMin + 1));
      const dropOffsets = [];
      let cursor = 0.115 + this.rng() * 0.045;
      for (let i = 0; i < nDrops; i++) {
        dropOffsets.push(+(cursor * 1000).toFixed(1));
        cursor += 0.045 + this.rng() * 0.068;
      }
      this.lastCueSummary = {
        pack: this.packId,
        event: count > 1 ? 'cascade' : 'open',
        count,
        pitchFactor: +jitter.toFixed(3),
        dropOffsetsMs: dropOffsets,
        activeVoices: this.sources.size,
        peakVoices: this.peakVoices
      };
      if (!this.canPlay(() => this.click(count))) return;
      const now = this.context.currentTime;
      let added = 0;
      // 1. 0ms sharp fracture transient (aligned to first visible glass crack)
      if (this.grain(now, p.crackBand[0] * jitter, p.crackBand[1] * jitter, p.crackDur, 0.56, 'bandpass', 2.8, 2, 0.0015)) added++;
      if (this.tone(now, p.bodyTone[0] * jitter, p.bodyTone[1] * jitter, 0.062, 0.24, 'triangle', 2, 0.002)) added++;
      // 2. Non-harmonic tempered-glass modal shimmer
      for (let m = 0; m < 2; m++) {
        const f = p.glassModes[m] * jitter * (0.97 + this.rng() * 0.06);
        if (this.tone(now + m * 0.004, f, f * 0.985, 0.048 + m * 0.014, 0.16 / (m + 1), 'sine', 2, 0.0015)) added++;
      }
      // 3. Staggered falling glass shard clinks (120–360ms window matching shard bounce/settle)
      for (let i = 0; i < dropOffsets.length; i++) {
        const dt = dropOffsets[i] / 1000;
        const fDrop = (p.dropBand[0] + this.rng() * (p.dropBand[1] - p.dropBand[0])) * jitter;
        const vol = (0.22 + this.rng() * 0.09) * (1 - i * 0.12);
        if (this.tone(now + dt, fDrop, fDrop * 0.992, 0.044 + this.rng() * 0.028, vol, 'sine', 1, 0.0015)) added++;
        if (i < 3 && this.grain(now + dt, fDrop * 0.95, fDrop * 0.58, 0.026, vol * 0.92, 'highpass', 1.8, 1, 0.0015)) added++;
      }
      // 4. Cascade progression tail (rate-limited so large cascades stay crisp & never clip)
      if (count > 1) {
        const waves = Math.min(6, Math.ceil(Math.sqrt(count)));
        for (let i = 1; i < waves; i++) {
          const dt = i * 0.058;
          const note = p.cascadeBase * 2 ** ((i * p.cascadeStep) / 12) * (0.98 + this.rng() * 0.04);
          if (this.tone(now + dt, note, note * 0.96, 0.088, 0.18, 'triangle', 2, 0.003)) added++;
          if (this.grain(now + dt, p.crackBand[0] * 0.92, p.crackBand[1], 0.024, 0.22, 'bandpass', 3.0, 1, 0.002)) added++;
        }
      }
      this.lastCueSummary.voicesAdded = added;
      this.lastCueSummary.activeVoices = this.sources.size;
      this.lastCueSummary.peakVoices = this.peakVoices;
    }

    // Distinct tactile cue for flag placement, question mark, and clear.
    mark(kind = 'flag') {
      const p = this.pack;
      const jitter = 0.96 + this.rng() * 0.08;
      this.lastCueSummary = {
        pack: this.packId,
        event: 'mark:' + (kind || 'clear'),
        pitchFactor: +jitter.toFixed(3),
        activeVoices: this.sources.size,
        peakVoices: this.peakVoices
      };
      if (!this.canPlay(() => this.mark(kind))) return;
      const now = this.context.currentTime;
      if (kind === 'flag') {
        this.tone(now, p.flagTone[0] * jitter, p.flagTone[0] * 1.02 * jitter, 0.055, 0.22, 'triangle', 2, 0.002);
        this.tone(now + 0.032, p.flagTone[1] * jitter, p.flagTone[1] * 0.98 * jitter, 0.072, 0.20, 'sine', 2, 0.002);
        this.grain(now, 3200, 1800, 0.018, 0.14, 'bandpass', 3.5, 1, 0.0015);
      } else if (kind === 'question') {
        this.tone(now, p.flagTone[0] * 0.78 * jitter, p.flagTone[0] * 1.06 * jitter, 0.075, 0.18, 'sine', 2, 0.003);
      } else {
        this.tone(now, p.flagTone[0] * 0.66 * jitter, p.flagTone[0] * 0.44 * jitter, 0.06, 0.16, 'triangle', 1, 0.003);
      }
      this.lastCueSummary.activeVoices = this.sources.size;
      this.lastCueSummary.peakVoices = this.peakVoices;
    }

    // Cinematic 3-stage mine blast:
    //   0ms: single crisp punch + sub-bass crack aligned with hit-cell flash & lid pop
    //   180–720ms: street shockwave low-mid rumble + building/metal groan
    //   280–1420ms: fxSeed-varied glass rain + masonry/sign falling debris tail
    impact(hitIndex = 0) {
      const p = this.pack;
      const blastRng = createRng(this.fxSeed + ':sfx-impact:' + hitIndex);
      const tailOffsets = [];
      const nTail = p.impactRain;
      for (let i = 0; i < nTail; i++) {
        tailOffsets.push(+(0.24 + i * 0.108 + blastRng() * 0.055).toFixed(3));
      }
      this.impactCount = (this.impactCount || 0) + 1;
      this.lastCueSummary = {
        pack: this.packId,
        event: 'impact',
        fxSeed: this.fxSeed,
        hitIndex,
        impactCount: this.impactCount,
        tailOffsetsMs: tailOffsets.map(s => Math.round(s * 1000)),
        activeVoices: this.sources.size,
        peakVoices: this.peakVoices
      };
      if (!this.canPlay(() => this.impact(hitIndex))) return;
      this.stop();
      const now = this.context.currentTime;
      const pitchVar = 0.94 + blastRng() * 0.12;
      // Stage 1 (0ms): thunderous single detonation crack + deep cratering sub-drop aligned to 0ms flash
      this.tone(now, p.impactSub[0] * 1.15 * pitchVar, p.impactSub[1] * 0.72, 1.55, 0.85, 'sine', 3, 0.002);
      this.tone(now, p.impactSub[0] * 1.65 * pitchVar, p.impactSub[1] * 1.05, 1.05, 0.42, 'triangle', 3, 0.003);
      this.grain(now, p.impactNoise[0] * 1.15 * pitchVar, p.impactNoise[1] * 0.75, 0.52, 0.76, 'bandpass', 1.2, 3, 0.0015);
      // Stage 2 (140–960ms): ground-splitting fissure crack + concrete/building collapse roar
      this.tone(now + 0.14, p.impactMid[0] * 0.92 * pitchVar, p.impactMid[1] * 0.65, 0.85, 0.44, 'sawtooth', 3, 0.014);
      this.grain(now + 0.13, 620 * pitchVar, 58, 1.45, 0.68, 'lowpass', 1.0, 3, 0.018);
      // Stage 3 (220–1550ms): staggered car/scooter metallic crashes, masonry thuds & glass rain
      for (let i = 0; i < tailOffsets.length; i++) {
        const dt = tailOffsets[i];
        const f = (p.dropBand[0] * 0.72 + blastRng() * (p.dropBand[1] - p.dropBand[0] * 0.52)) * pitchVar;
        const vol = (0.19 + blastRng() * 0.09) * (1 - i / (tailOffsets.length + 2.5));
        if (i % 3 === 2) {
          // Heavy house chunk / vehicle smash thud
          this.tone(now + dt, (155 + blastRng() * 95) * pitchVar, 38, 0.19, vol * 1.38, 'triangle', 2, 0.003);
          this.grain(now + dt, 780, 140, 0.09, vol * 0.95, 'bandpass', 1.6, 1, 0.003);
        } else {
          // Tempered glass & metallic vehicle/sign crash clink
          this.tone(now + dt, f, f * 0.95, 0.064 + blastRng() * 0.040, vol, 'sine', 2, 0.002);
          if (i % 2 === 0) this.grain(now + dt, f, f * 0.52, 0.044, vol * 0.88, 'bandpass', 2.2, 1, 0.002);
        }
      }
      this.lastCueSummary.activeVoices = this.sources.size;
      this.lastCueSummary.peakVoices = this.peakVoices;
    }

    // Four distinct original cinematic cascade anomaly cues (meteor, lightning, ufo, mage).
    // Shares the exact same master compressor/limiter, MAX_VOICES cap, mute & pack system.
    cascade(anomalyId = 'meteor', plan = null) {
      const p = this.pack;
      const rng = createRng(this.fxSeed + ':sfx-cascade:' + anomalyId + ':' + (plan?.originIndex ?? 0));
      const pitch = 0.95 + rng() * 0.10;
      const notes = [];
      for (let i = 0; i < 6; i++) notes.push(+(0.95 + rng() * 0.12).toFixed(3));
      this.lastCueSummary = {
        pack: this.packId,
        event: 'cascade:' + anomalyId,
        fxSeed: this.fxSeed,
        anomalyId,
        pitchFactor: +pitch.toFixed(3),
        notes,
        activeVoices: this.sources.size,
        peakVoices: this.peakVoices
      };
      if (!this.canPlay(() => this.cascade(anomalyId, plan))) return;
      const now = this.context.currentTime;
      if (anomalyId === 'meteor') {
        // 0–0.35s: bright wind shimmer -> 0.35–0.85s: descending meteor whistle -> 0.86s: bright crystalline star impact -> 0.92–1.85s: sparkling fork chimes
        this.grain(now, 2400 * pitch, 5200 * pitch, 0.34, 0.22, 'bandpass', 3.2, 2, 0.03);
        this.tone(now + 0.34, 1480 * pitch, 420 * pitch, 0.52, 0.24, 'sine', 2, 0.04);
        this.grain(now + 0.34, 3800 * pitch, 950 * pitch, 0.52, 0.28, 'bandpass', 2.0, 2, 0.02);
        // Bright star-impact chime (clearly joyful, completely distinct from defeat BLAST boom!)
        this.tone(now + 0.85, 587 * pitch, 294 * pitch, 0.34, 0.38, 'triangle', 3, 0.003);
        this.tone(now + 0.85, 1175 * pitch, 1175 * pitch, 0.42, 0.28, 'sine', 3, 0.003);
        this.grain(now + 0.85, p.crackBand[0], p.crackBand[1], 0.06, 0.42, 'bandpass', 2.6, 2, 0.002);
        const scale = [587, 659, 784, 880, 1046, 1175, 1318];
        for (let i = 0; i < 7; i++) {
          const dt = 0.94 + i * 0.125 + rng() * 0.03;
          const f = scale[i] * pitch;
          this.tone(now + dt, f, f * 1.01, 0.16, 0.19 * (1 - i * 0.08), 'sine', 1, 0.003);
          if (i % 2 === 0) this.grain(now + dt, f * 2.2, f * 1.2, 0.03, 0.14, 'highpass', 2.0, 1, 0.002);
        }
      } else if (anomalyId === 'lightning') {
        // 0–0.35s: crisp static ozone crackle -> 0.36s: sharp electric snap -> 0.56s: delayed light rolling thunder (1 beat behind light!) -> branch snaps
        this.grain(now, 6400 * pitch, 3200 * pitch, 0.28, 0.24, 'highpass', 3.5, 2, 0.01);
        this.grain(now + 0.35, 5200 * pitch, 1100 * pitch, 0.12, 0.52, 'bandpass', 1.8, 3, 0.0015);
        this.tone(now + 0.35, 1680 * pitch, 340 * pitch, 0.14, 0.26, 'sawtooth', 2, 0.002);
        // Delayed lighter rolling thunder (~200ms after bolt, crisp mid-low — distinct from mine sub-bass explosion)
        this.grain(now + 0.56, 380 * pitch, 110 * pitch, 0.95, 0.40, 'bandpass', 1.2, 2, 0.04);
        this.tone(now + 0.58, 165 * pitch, 82 * pitch, 0.65, 0.22, 'triangle', 2, 0.03);
        for (let i = 0; i < 6; i++) {
          const dt = 0.46 + i * 0.15 + rng() * 0.04;
          const f = (2400 + rng() * 2800) * pitch;
          this.grain(now + dt, f, f * 0.5, 0.035, 0.24, 'bandpass', 2.6, 1, 0.002);
          this.tone(now + dt, 880 + i * 110, 620 + i * 80, 0.055, 0.14, 'triangle', 1, 0.002);
        }
      } else if (anomalyId === 'ufo') {
        // 0–0.6s: hovering hum -> 0.6–1.75s: sci-fi tractor shimmer & bubbly lifts -> 1.92s: comedic 2-spin straggler zip! -> 2.48s: warp blip
        this.tone(now, 196 * pitch, 246 * pitch, 0.65, 0.16, 'sine', 2, 0.08);
        this.tone(now + 0.60, 440 * pitch, 660 * pitch, 1.35, 0.20, 'sine', 2, 0.05);
        this.tone(now + 0.62, 446 * pitch, 672 * pitch, 1.32, 0.14, 'triangle', 2, 0.05); // warm detuned vibrato
        for (let i = 0; i < 6; i++) {
          const dt = 0.70 + i * 0.17 + rng() * 0.03;
          const f = (520 + i * 125) * pitch;
          this.tone(now + dt, f, f * 1.48, 0.11, 0.18, 'sine', 1, 0.006);
        }
        // Comedic straggler double-spin & zip-up (1.92–2.38s)
        this.tone(now + 1.92, 420 * pitch, 580 * pitch, 0.12, 0.22, 'triangle', 2, 0.004);
        this.tone(now + 2.06, 480 * pitch, 680 * pitch, 0.12, 0.22, 'triangle', 2, 0.004);
        this.tone(now + 2.22, 620 * pitch, 1860 * pitch, 0.24, 0.28, 'sine', 2, 0.004);
        // Warp-away shrink blip (2.52s)
        this.tone(now + 2.52, 1320 * pitch, 2640 * pitch, 0.18, 0.18, 'sine', 2, 0.004);
      } else if (anomalyId === 'mage' && plan?.spell) {
        const { release, firstHit } = plan.spell;
        this.playWitchChant(now, release);
        this.tone(now, 293.7 * pitch, 329.6 * pitch, .66, .105, 'sine', 2, .12);
        this.grain(now + release, 1700, 480, .26, .13, 'bandpass', 1.45, 2, .016);
        const bloom = [523, 659, 784, 1046, 1318, 1568];
        for (let i = 0; i < bloom.length; i++) {
          const dt = firstHit + i * .16;
          const f = bloom[i] * pitch;
          this.tone(now + dt, f, f * 1.01, .34, .19 * (1 - i * .08), 'sine', 2, .004);
        }
      } else {
        // mage: 0–0.55s swelling ethereal chant -> 0.55–1.50s rune harp arpeggio -> 1.52–1.76s HUSHED HALF-BEAT -> 1.78s golden butterfly bell bloom!
        this.tone(now, 261.6 * pitch, 293.7 * pitch, 0.62, 0.18, 'sine', 2, 0.14);
        this.tone(now + 0.04, 392.0 * pitch, 440.0 * pitch, 0.58, 0.14, 'triangle', 2, 0.14);
        const harp = [392, 440, 523, 587, 659, 784];
        for (let i = 0; i < harp.length; i++) {
          const dt = 0.56 + i * 0.155;
          const f = harp[i] * pitch;
          this.tone(now + dt, f, f * 0.995, 0.18, 0.18, 'triangle', 2, 0.005);
        }
        // Deliberate hushed half-beat silence 1.52–1.76s, then golden butterfly bloom at 1.78s!
        const bloom = [523, 659, 784, 1046, 1318, 1568];
        for (let i = 0; i < bloom.length; i++) {
          const dt = 1.78 + i * 0.085 + rng() * 0.025;
          const f = bloom[i] * pitch;
          this.tone(now + dt, f, f * 1.01, 0.34, 0.22 * (1 - i * 0.08), 'sine', 2, 0.004);
        }
      }
      this.lastCueSummary.activeVoices = this.sources.size;
      this.lastCueSummary.peakVoices = this.peakVoices;
    }

    async playWitchChant(when, release) {
      const ctx = this.context;
      this.chantRequest?.abort();
      const request = new AbortController();
      this.chantRequest = request;
      try {
        let buffer = this.chantCache?.context === ctx ? this.chantCache.buffer : null;
        if (!buffer) {
          const url = new URL('art/witch-chant-preview.mp3', document.baseURI);
          const response = await fetch(url, { signal: request.signal });
          if (!response.ok) return;
          buffer = await ctx.decodeAudioData(await response.arrayBuffer());
          if (request.signal.aborted) return;
          this.chantCache = { context: ctx, buffer };
        }
        if (!this.enabled || ctx.state !== 'running' || this.context !== ctx || request.signal.aborted) return;
        const offset = Math.max(0, ctx.currentTime - when);
        if (offset > .6) return;
        const audible = Math.min(buffer.duration, release);
        if (audible <= offset + .025) return;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        this.voice(source, source, Math.max(when, ctx.currentTime), audible - offset, .64, 4, .012, offset, .11);
      } catch {
        // The synthesized spell cue still plays if the voice preview cannot load.
      } finally {
        if (this.chantRequest === request) this.chantRequest = null;
      }
    }

    cheer(when, pitch, duration, volume) {
      const ctx = this.context;
      const source = ctx.createOscillator();
      const vowel = ctx.createBiquadFilter();
      source.type = 'sawtooth';
      source.frequency.setValueAtTime(pitch, when);
      source.frequency.exponentialRampToValueAtTime(pitch * 1.55, when + duration * .40);
      source.frequency.exponentialRampToValueAtTime(pitch * .98, when + duration);
      vowel.type = 'bandpass';
      vowel.Q.value = 1.3;
      vowel.frequency.setValueAtTime(610, when);
      vowel.frequency.exponentialRampToValueAtTime(1040, when + duration * .4);
      vowel.frequency.exponentialRampToValueAtTime(480, when + duration);
      source.connect(vowel);
      this.voice(source, vowel, when, duration, volume, 3, .075, 0, .38);
    }

    win() {
      this.lastCueSummary = { pack: this.packId, event: 'win', activeVoices: this.sources.size, peakVoices: this.peakVoices };
      if (!this.canPlay(() => this.win())) return;
      this.fireworkCues = { launch: 0, burst: 0 };
      const now = this.context.currentTime;
      [392, 494, 587, 784].forEach((note, i) => {
        const at = now + .07 + i * .115;
        this.tone(at, note, note, .28, .24, 'triangle', 3, .008);
        this.tone(at + .012, note * 2, note * 2, .17, .075, 'sine', 2, .005);
      });
      this.cheer(now + .10, 247, .77, .19);
      this.cheer(now + .19, 337, .88, .16);
      this.cheer(now + .39, 278, .68, .13);
      [0.21, .32, .44, .54, .66, .82].forEach((at, i) => {
        this.grain(now + at, 1550 + i * 160, 640, .08, .20 - i * .014, 'bandpass', .9, 2);
      });
      this.lastCueSummary.activeVoices = this.sources.size;
      this.lastCueSummary.peakVoices = this.peakVoices;
    }

    firework(kind, pan = 0) {
      // Cue times come from the visible rocket. An inactive audio context must not queue old launches.
      if (!this.enabled || this.context?.state !== 'running' || (kind !== 'launch' && kind !== 'burst')) return false;
      const now = this.context.currentTime;
      const pitch = .94 + this.rng() * .12;
      const balance = Number.isFinite(pan) ? Math.max(-.72, Math.min(.72, pan * .72)) : 0;
      let started;
      if (kind === 'launch') {
        // The propellant cough gives way to a rising, airy whistle.
        started = this.grain(now, 270 * pitch, 420 * pitch, .22, .30, 'bandpass', .85, 2, .009, balance);
        started = this.grain(now + .045, 520 * pitch, 2950 * pitch, .74, .23, 'bandpass', 1.25, 2, .094, balance, .23) || started;
        started = this.grain(now + .11, 780 * pitch, 3950 * pitch, .64, .15, 'bandpass', 4.2, 2, .16, balance, .18) || started;
      } else {
        // A broadband crack marks the visible explosion, followed by a low push and falling sparks.
        started = this.grain(now, 980 * pitch, 510 * pitch, .104, .67, 'highpass', .66, 3, .001, balance);
        started = this.grain(now + .004, 230 * pitch, 64 * pitch, .37, .54, 'lowpass', .67, 3, .005, balance) || started;
        started = this.grain(now + .021, 650 * pitch, 215 * pitch, .63, .28, 'bandpass', .85, 2, .013, balance) || started;
        for (let index = 0; index < 3; index++) {
          const time = now + .10 + index * .105 + .028 * this.rng();
          const sparkBand = pitch * (3600 + 1200 * this.rng());
          started = this.grain(time, sparkBand, sparkBand * .74, .062, .24 * .72 ** index,
            'bandpass', 1.0, 2, .0015, balance) || started;
        }
      }
      if (started) this.fireworkCues[kind]++;
      return started;
    }

    stop() {
      this.pending = null;
      this.chantRequest?.abort();
      this.chantRequest = null;
      for (const source of [...this.sources]) {
        try { source.stop(); } catch { /* Source already ended. */ }
        this.sources.delete(source);
        this.voiceMeta.delete(source);
      }
    }

    diagnostics() {
      return {
        supported: this.supported,
        enabled: this.enabled,
        state: this.context?.state || 'uninitialized',
        pack: this.packId,
        packName: this.pack.name,
        fxSeed: this.fxSeed,
        activeVoices: this.sources.size,
        peakVoices: this.peakVoices,
        maxVoices: MAX_VOICES,
        fireworkCues: { ...this.fireworkCues },
        lastCueSummary: this.lastCueSummary
      };
    }
  }

  MineSound.PACKS = PACKS;
  window.MineSound = MineSound;
})();
