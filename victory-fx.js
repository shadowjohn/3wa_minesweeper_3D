/* A bounded fireworks show above the city map and below the HUD. */
(() => {
  'use strict';

  const palettes = [
    ['#fff7c9', '#ffae3d', '#ffe064'],
    ['#91ffeb', '#45efd9', '#dfffee'],
    ['#ffbce7', '#ff6ea8', '#ffe0ed']
  ];
  const cues = [
    { takeoff: 0, flight: 820, fromX: .20, x: .44, y: .23, portraitY: .32, count: 48, palette: 0, spread: 1 },
    { takeoff: 510, flight: 900, fromX: .82, x: .75, y: .30, portraitY: .36, count: 42, palette: 1, spread: .93 },
    { takeoff: 1240, flight: 850, fromX: .12, x: .25, y: .34, portraitY: .40, count: 44, palette: 2, spread: .94 },
    { takeoff: 1940, flight: 940, fromX: .86, x: .61, y: .22, portraitY: .29, count: 42, palette: 2, spread: .91 },
    { takeoff: 2600, flight: 1000, fromX: .23, x: .36, y: .31, portraitY: .40, count: 48, palette: 0, spread: 1.04 }
  ];
  const loopTime = 3920;
  const maxPixels = 1600000;
  const maxSparkAge = 1600;
  const cueGraceMs = 240;
  const turn = 2 * Math.PI;

  class MineVictoryFx {
    constructor(canvas, onEnd, onCue) {
      this.canvas = canvas;
      this.onEnd = onEnd;
      this.onCue = onCue;
      this.running = false;
      this.particles = 0;
      this.rockets = 0;
      this.launches = 0;
      this.bursts = 0;
      this.cycle = 0;
      this.peak = 0;
      this.frameId = 0;
      this.frame = now => this.draw(now);
    }

    start() {
      if (this.running || !this.canvas) return false;
      const ctx = this.canvas.getContext('2d');
      if (!ctx) return false;
      this.ctx = ctx;
      this.shells = cues.map(cue => {
        const colors = palettes[cue.palette];
        const rays = Array.from({ length: cue.count }, (_, i) => {
          const angle = (i + .58 * Math.random()) / cue.count * turn;
          const speed = (.39 + .61 * Math.random()) * cue.spread;
          return {
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: .9 + Math.random() * .7,
            phase: Math.random() * turn,
            weight: 1.35 + Math.random() * 1.75,
            tint: colors[i % colors.length]
          };
        });
        return { ...cue, impact: cue.takeoff + cue.flight, tint: colors[0], rays };
      });
      this.peak = 0;
      this.launches = 0;
      this.bursts = 0;
      this.cycle = 0;
      this.lastAge = -1;
      this.running = true;
      this.started = null;
      this.canvas.hidden = false;
      this.frameId = requestAnimationFrame(this.frame);
      return true;
    }

    fit() {
      const width = this.canvas.clientWidth;
      const height = this.canvas.clientHeight;
      if (width === this.width && height === this.height) return;
      this.width = width;
      this.height = height;
      const scale = Math.min(1, Math.sqrt(maxPixels / Math.max(1, width * height)));
      this.canvas.width = Math.floor(width * scale);
      this.canvas.height = Math.floor(height * scale);
      this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }

    launch(shell, t, fromX, x, y) {
      const ctx = this.ctx;
      const fromY = this.height * .85;
      const tail = Math.max(0, t - .36);
      const segments = 7;
      // Sample earlier points on the same accelerating flight to form the tail.
      const tailDistance = tail * (.4 + .6 * tail);
      let lastX = fromX + (x - fromX) * tailDistance;
      let lastY = fromY + (y - fromY) * tailDistance;
      ctx.lineCap = 'round';
      for (let i = 1; i <= segments; i++) {
        const strength = i / segments;
        const along = tail + (t - tail) * strength;
        const distance = along * (.4 + .6 * along);
        const trailX = fromX + (x - fromX) * distance;
        const trailY = fromY + (y - fromY) * distance;
        ctx.globalAlpha = .08 + .87 * strength ** 1.7;
        ctx.strokeStyle = i === segments ? '#fff5bf' : shell.tint;
        ctx.lineWidth = 1 + 3.4 * strength;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(trailX, trailY);
        ctx.stroke();
        lastX = trailX;
        lastY = trailY;
      }
      ctx.globalAlpha = .24;
      ctx.fillStyle = shell.tint;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 8, 0, turn);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff9e6';
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3.2, 0, turn);
      ctx.fill();
    }

    explode(burst, age, x, y, radius) {
      const ctx = this.ctx;
      const tail = Math.max(0, age - .16);
      const travel = radius * (1 - Math.exp(-2.2 * age));
      const tailTravel = radius * (1 - Math.exp(-2.2 * tail));
      let particles = 0;
      if (age < .21) {
        ctx.globalAlpha = .78 * (1 - age / .21);
        ctx.fillStyle = '#fff7d6';
        ctx.beginPath();
        ctx.arc(x, y, 6 + age * 110, 0, turn);
        ctx.fill();
      }
      for (const p of burst.rays) {
        if (age >= p.life) continue;
        particles++;
        const px = x + p.vx * travel;
        const py = y + p.vy * travel + radius * age ** 2 * .28;
        const alpha = Math.sqrt(1 - age / p.life) * (.88 + .12 * Math.sin(p.phase + age * 25));
        ctx.globalAlpha = alpha * .92;
        ctx.strokeStyle = p.tint;
        ctx.lineWidth = p.weight;
        ctx.beginPath();
        ctx.moveTo(x + p.vx * tailTravel, y + p.vy * tailTravel + radius * tail ** 2 * .28);
        ctx.lineTo(px, py);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#fff8dc';
        ctx.fillRect(px - 1.3, py - 1.3, 2.6, 2.6);
      }
      return particles;
    }

    draw(now) {
      if (!this.running) return;
      this.started ??= now;
      const age = now - this.started;
      if (document.hidden) {
        this.stop();
        return;
      }
      this.fit();
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.globalCompositeOperation = 'lighter';
      const radius = Math.min(this.width, this.height) * .35;
      const portrait = this.width < this.height;
      this.cycle = Math.floor(age / loopTime);
      this.particles = 0;
      this.rockets = 0;
      // The previous pass can still have sparks in the air as the next rocket rises.
      for (let round = Math.max(0, this.cycle - 1); round <= this.cycle; round++) {
        const elapsed = age - round * loopTime;
        const mirrored = round % 2 !== 0;
        for (const shell of this.shells) {
          if (elapsed < shell.takeoff || elapsed - shell.impact > maxSparkAge) continue;
          const xFraction = mirrored ? 1 - shell.x : shell.x;
          const x = this.width * xFraction;
          const y = this.height * (portrait ? shell.portraitY : shell.y);
          if (elapsed < shell.impact) {
            this.rockets++;
            const fromXFraction = mirrored ? 1 - shell.fromX : shell.fromX;
            this.emitCue('launch', age, round * loopTime + shell.takeoff, 2 * fromXFraction - 1);
            this.launch(shell, (elapsed - shell.takeoff) / shell.flight, this.width * fromXFraction, x, y);
          } else {
            this.emitCue('burst', age, round * loopTime + shell.impact, 2 * xFraction - 1);
            this.particles += this.explode(shell, (elapsed - shell.impact) / 1000, x, y, radius);
          }
        }
      }
      this.peak = Math.max(this.peak, this.particles);
      this.lastAge = age;
      this.frameId = requestAnimationFrame(this.frame);
    }

    emitCue(kind, age, cueAt, pan) {
      // Do not queue older sounds when a display frame was delayed or dropped.
      if (cueAt <= this.lastAge || age - cueAt > cueGraceMs) return;
      if (kind === 'launch') this.launches++;
      else this.bursts++;
      this.onCue?.(kind, pan);
    }

    stop() {
      if (!this.running) return;
      this.running = false;
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
      this.particles = 0;
      this.rockets = 0;
      this.shells = null;
      this.canvas.hidden = true;
      this.canvas.width = this.canvas.height = 0;
      this.width = this.height = 0;
      this.onEnd?.();
    }

    diagnostics() {
      return {
        running: this.running, particles: this.particles, peak: this.peak,
        rockets: this.rockets, launches: this.launches, bursts: this.bursts, cycle: this.cycle
      };
    }
  }

  window.MineVictoryFx = MineVictoryFx;
})();
