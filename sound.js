/* Original synthesized cues. The audio device is opened by the sound switch. */
class MineSound {
  constructor() {
    this.enabled = false;
    this.sources = new Set();
    this.generation = 0;
  }

  async setEnabled(enabled) {
    const generation = ++this.generation;
    this.enabled = false;
    this.stop();
    if (!enabled) return false;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    if (!this.context) {
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = 0.48;
      this.master.connect(this.context.destination);
      const length = Math.floor(this.context.sampleRate * 1.5);
      this.noise = this.context.createBuffer(1, length, this.context.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
    }
    await this.context.resume();
    if (generation !== this.generation) return false;
    this.enabled = this.context.state === 'running';
    if (this.enabled) this.click();
    return this.enabled;
  }

  voice(source, endNode, when, duration, volume) {
    const env = this.context.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(volume, when + 0.009);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    endNode.connect(env).connect(this.master);
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      endNode.disconnect();
      env.disconnect();
    };
    source.start(when);
    source.stop(when + duration + 0.015);
  }

  tone(when, frequency, tail, duration, volume, type = 'sine') {
    const osc = this.context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.frequency.exponentialRampToValueAtTime(tail, when + duration);
    this.voice(osc, osc, when, duration, volume);
  }

  grain(when, pitch, tail, duration, volume, type) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(pitch, when);
    filter.frequency.exponentialRampToValueAtTime(tail, when + duration);
    source.connect(filter);
    this.voice(source, filter, when, duration, volume);
  }

  click(count = 1) {
    if (!this.enabled) return;
    const now = this.context.currentTime;
    this.grain(now, 2400, 750, 0.065, 0.52, 'bandpass');
    this.tone(now, 440, 178, 0.085, 0.25, 'triangle');
    const waves = Math.min(6, Math.ceil(Math.sqrt(count)));
    for (let i = 1; i < waves; i++) {
      const pitch = 430 * 2 ** (i / 12);
      this.tone(now + i * 0.055, pitch, pitch * 0.85, 0.074, 0.23, 'triangle');
    }
  }

  impact() {
    if (!this.enabled) return;
    this.stop();
    const now = this.context.currentTime;
    this.grain(now, 4800, 140, 1.12, 0.72, 'lowpass');
    this.tone(now, 160, 39, 1.28, 0.84);
    this.tone(now + 0.045, 240, 79, 0.39, 0.31, 'triangle');
  }

  win() {
    if (!this.enabled) return;
    const now = this.context.currentTime;
    [392, 494, 587, 784].forEach((note, i) =>
      this.tone(now + i * 0.115, note, note, 0.24, 0.42));
  }

  stop() {
    for (const source of this.sources) {
      try { source.stop(); } catch { /* Source already ended. */ }
    }
  }
}
