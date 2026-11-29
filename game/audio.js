// audio.js — Tumbleworks: synthesized sound effects, no audio files.
// Everything is built from oscillators and filtered noise at play time, so
// the game ships no assets and loads nothing over the network.

'use strict';

var AudioFX = {
  ctx: null,
  muted: false,
  enabled: true,

  ensure: function () {
    if (!this.enabled) return null;
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { this.enabled = false; return null; }
        this.ctx = new AC();
      } catch (e) { this.enabled = false; return null; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },

  tone: function (freq0, freq1, dur, type, gain) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq1), t + dur);
    g.gain.setValueAtTime(gain || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  },

  noise: function (dur, filterFreq, gain) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = filterFreq || 800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter); filter.connect(g); g.connect(ctx.destination);
    src.start(t);
  },

  thud: function (strength) {
    const s = Math.min(1, Math.max(0.1, strength || 0.4));
    this.tone(140, 55, 0.12, 'sine', 0.22 * s);
    this.noise(0.08, 500, 0.12 * s);
  },

  creak: function () {
    this.tone(190 + Math.random() * 60, 120, 0.18, 'sawtooth', 0.03);
  },

  snap: function () {
    this.noise(0.16, 2400, 0.25);
    this.tone(320, 90, 0.1, 'square', 0.05);
  },

  chime: function () {
    this.tone(660, 660, 0.22, 'sine', 0.12);
    setTimeout(function () { AudioFX.tone(880, 880, 0.3, 'sine', 0.12); }, 110);
    setTimeout(function () { AudioFX.tone(1320, 1320, 0.4, 'sine', 0.1); }, 220);
  },

  pop: function () {
    this.tone(500, 900, 0.07, 'sine', 0.1);
  },

  toggleMute: function () {
    this.muted = !this.muted;
    return this.muted;
  },
};
