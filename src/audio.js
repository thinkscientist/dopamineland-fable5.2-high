// Generative soundtrack + interaction sounds, all synthesised with WebAudio.
// Everything is tuned to E♭ major pentatonic, so no matter what you poke it harmonises.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PENTA = [0, 2, 4, 7, 9];
const ROOT = 63; // E♭4

// E♭maj9 → Cm9 → A♭maj9 → B♭6/9
const CHORDS = [
  { bass: 39, notes: [58, 62, 65, 67, 70] },
  { bass: 36, notes: [58, 63, 67, 70, 74] },
  { bass: 44, notes: [60, 63, 67, 70, 72] },
  { bass: 46, notes: [58, 62, 65, 67, 72] },
];

// Per-zone arrangement: the band gets bigger as you travel.
const MIX = [
  { pad: 0.9, bass: 0.0, arp: 0.45, kick: 0.0, hat: 0.0, clap: 0.0, cutoff: 950 },
  { pad: 0.7, bass: 0.6, arp: 0.7, kick: 0.75, hat: 0.5, clap: 0.0, cutoff: 1700 },
  { pad: 0.9, bass: 0.9, arp: 0.3, kick: 0.55, hat: 0.2, clap: 0.0, cutoff: 650 },
  { pad: 0.6, bass: 0.9, arp: 1.0, kick: 1.0, hat: 0.8, clap: 0.7, cutoff: 3200 },
  { pad: 0.8, bass: 0.7, arp: 0.8, kick: 0.8, hat: 0.6, clap: 0.6, cutoff: 2300 },
  { pad: 1.0, bass: 0.9, arp: 1.0, kick: 1.0, hat: 0.8, clap: 0.8, cutoff: 4200 },
];

const BASS_PATTERN = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0];
const ARP_PATTERN = [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 4, 2, 3, 4, 3, 1];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.muted = false;
    this.bpm = 112;
    this.zone = 0;
    this.chord = CHORDS[0];
    this.lv = { ...MIX[0] };
    this.layers = {};
    this._last = {};
  }

  get spb() {
    return 60 / this.bpm;
  }

  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const now = ctx.currentTime;
    const gain = (v) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };

    this.master = gain(0);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    this.master.connect(comp).connect(ctx.destination);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, now, 0.5);

    // two seconds of white noise, reused for hats, claps, pops and wind
    const nb = (this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate));
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // a plush synthetic hall
    const irLen = Math.floor(ctx.sampleRate * 3.2);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    this.reverb.connect(gain(0.55)).connect(this.master);

    // dotted-eighth ping-pong-ish delay
    this.delay = ctx.createDelay(1.5);
    this.delay.delayTime.value = this.spb * 0.75;
    const fb = gain(0.36);
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 2600;
    this.delay.connect(dlp).connect(fb).connect(this.delay);
    this.delay.connect(gain(0.5)).connect(this.master);

    this.music = gain(0.85);
    this.music.connect(this.master);
    this.sfx = gain(0.9);
    this.sfx.connect(this.master);
    this.sfxVerb = gain(0.4);
    this.sfxVerb.connect(this.reverb);
    this.sfxDelay = gain(0.22);
    this.sfxDelay.connect(this.delay);

    for (const name of ['pad', 'bass', 'arp', 'kick', 'hat', 'clap']) {
      const g = gain(0);
      g.connect(this.music);
      this.layers[name] = g;
    }
    // pad: saws → lowpass → sidechain duck → layer
    this.padIn = gain(1);
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 900;
    this.padFilter.Q.value = 0.8;
    this.duck = gain(1);
    this.padIn.connect(this.padFilter).connect(this.duck).connect(this.layers.pad);
    this.layers.pad.connect(gain(0.55)).connect(this.reverb);
    this.layers.arp.connect(gain(0.4)).connect(this.delay);
    this.layers.arp.connect(gain(0.35)).connect(this.reverb);
    this.layers.clap.connect(gain(0.3)).connect(this.reverb);

    // wind for the tunnel: looping noise through a band-pass we open with speed
    const wind = ctx.createBufferSource();
    wind.buffer = nb;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.7;
    this.windGain = gain(0);
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx);
    wind.start();

    this.t0 = now + 0.2;
    this.nextTime = this.t0;
    this.step = 0;
    this.timer = setInterval(() => this._tick(), 30);
    this.on = true;
    this.setZone(this.zone, true);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend();
      else ctx.resume();
    });
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.06);
  }

  setZone(z, force) {
    if (z === this.zone && !force) return;
    this.zone = z;
    const mix = MIX[z] || MIX[0];
    this.lv = { ...mix };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const name in this.layers) this.layers[name].gain.setTargetAtTime(mix[name], now, 0.7);
    this.padFilter.frequency.setTargetAtTime(mix.cutoff, now, 0.9);
  }

  // Beat clock for the visuals. Falls back to wall time when audio is off so the world still pulses.
  beat() {
    let tt;
    if (this.ctx && this.on) tt = (this.ctx.currentTime - this.t0) / this.spb;
    else tt = performance.now() / 1000 / this.spb;
    if (tt < 0) tt = 0;
    const index = Math.floor(tt);
    const phase = tt - index;
    return { phase, pulse: Math.exp(-phase * 5), index };
  }

  /* ------------------------------ sequencer ------------------------------ */

  _tick() {
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const stepDur = this.spb / 4;
    if (this.nextTime < ctx.currentTime - 0.25) {
      // fell behind (throttled tab) — jump ahead while staying on the grid
      const skip = Math.ceil((ctx.currentTime - this.nextTime) / stepDur);
      this.nextTime += skip * stepDur;
      this.step += skip;
    }
    while (this.nextTime < ctx.currentTime + 0.14) {
      this._step(this.step, this.nextTime);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  _step(s, t) {
    const sb = s % 16;
    const bar = Math.floor(s / 16);
    const chord = CHORDS[bar % 4];
    const lv = this.lv;
    const stepDur = this.spb / 4;
    if (sb === 0) {
      this.chord = chord;
      if (lv.pad > 0.01) this._pad(chord, t, this.spb * 4);
    }
    if (lv.kick > 0.01 && sb % 4 === 0) this._kick(t);
    if (lv.hat > 0.01) {
      if (sb % 4 === 2) this._hat(t, 0.5);
      else if (sb % 2 === 1) this._hat(t, 0.14);
    }
    if (lv.clap > 0.01 && (sb === 4 || sb === 12)) this._clap(t);
    if (lv.bass > 0.01 && BASS_PATTERN[sb]) this._bass(chord.bass + (sb === 10 ? 12 : 0), t, stepDur * 1.6);
    if (lv.arp > 0.01) {
      // sparse in the calm zones, busy sixteenths when the arrangement opens up
      const busy = lv.arp > 0.6;
      if (busy || sb % 2 === 0) {
        const oct = bar % 2 === 1 && sb >= 8 ? 24 : 12;
        this._pluck(chord.notes[ARP_PATTERN[sb]] + oct, t, sb % 4 === 0 ? 0.8 : 0.5);
      }
    }
  }

  _env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  _noise(t, dur) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.start(t, Math.random() * 1.5, dur + 0.02);
    return src;
  }

  _pad(chord, t, dur) {
    const ctx = this.ctx;
    for (let i = 0; i < 4; i++) {
      for (const det of [-8, 8]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(chord.notes[i]);
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.042, t + 0.55);
        g.gain.setValueAtTime(0.042, t + dur - 0.2);
        g.gain.linearRampToValueAtTime(0, t + dur + 0.7);
        o.connect(g).connect(this.padIn);
        o.start(t);
        o.stop(t + dur + 0.8);
      }
    }
  }

  _kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    o.connect(g).connect(this.layers.kick);
    o.start(t);
    o.stop(t + 0.36);
    // sidechain pump on the pad
    const depth = 1 - 0.5 * this.lv.kick;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setValueAtTime(depth, t);
    this.duck.gain.linearRampToValueAtTime(1, t + 0.3);
  }

  _hat(t, vel) {
    const ctx = this.ctx;
    const src = this._noise(t, 0.06);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
    src.connect(hp).connect(g).connect(this.layers.hat);
  }

  _clap(t) {
    const ctx = this.ctx;
    const src = this._noise(t, 0.25);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) {
      g.gain.setValueAtTime(0.4, t + i * 0.012);
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.012 + 0.01);
    }
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.22);
    src.connect(bp).connect(g).connect(this.layers.clap);
  }

  _bass(midi, t, dur) {
    const ctx = this.ctx;
    const f = mtof(midi);
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = f;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.012);
    g.gain.setValueAtTime(0.32, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    saw.connect(lp).connect(g);
    sub.connect(g);
    g.connect(this.layers.bass);
    saw.start(t);
    sub.start(t);
    saw.stop(t + dur + 0.02);
    sub.stop(t + dur + 0.02);
  }

  _pluck(midi, t, vel) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = mtof(midi);
    const g = ctx.createGain();
    this._env(g, t, 0.16 * vel, 0.004, 0.24);
    o.connect(g).connect(this.layers.arp);
    o.start(t);
    o.stop(t + 0.3);
  }

  /* ------------------------------ sound effects ------------------------------ */

  _ok(key, gap) {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    if (now - (this._last[key] || -1) < gap) return false;
    this._last[key] = now;
    return true;
  }

  _deg(deg) {
    const d = Math.max(0, deg | 0);
    return ROOT + 12 * Math.floor(d / 5) + PENTA[d % 5];
  }

  _bell(midi, vel, t, wet = 1) {
    const ctx = this.ctx;
    const f = mtof(midi);
    const g = ctx.createGain();
    this._env(g, t, 0.3 * vel, 0.004, 1.0);
    const partials = [
      [1, 1],
      [2.0, 0.32],
      [3.01, 0.1],
    ];
    for (const [ratio, amp] of partials) {
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const pg = ctx.createGain();
      pg.gain.value = amp;
      o.connect(pg).connect(g);
      o.start(t);
      o.stop(t + 1.1);
    }
    g.connect(this.sfx);
    if (wet) {
      g.connect(this.sfxVerb);
      g.connect(this.sfxDelay);
    }
  }

  // A bell on the pentatonic scale. `deg` climbs forever: 5 degrees per octave.
  note(deg, vel = 0.7) {
    if (!this._ok('note', 0.025)) return;
    this._bell(this._deg(deg), vel, this.ctx.currentTime);
  }

  // Bubble pop: a pitched blip that drops, plus a tiny burst of air.
  pop(deg, vel = 1) {
    if (!this._ok('pop', 0.028)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = mtof(this._deg(deg));
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
    const g = ctx.createGain();
    this._env(g, t, 0.42 * vel, 0.003, 0.2);
    o.connect(g);
    g.connect(this.sfx);
    g.connect(this.sfxVerb);
    o.start(t);
    o.stop(t + 0.25);
    const n = this._noise(t, 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.2 * vel, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    n.connect(hp).connect(ng).connect(this.sfx);
  }

  // Rubber. `pitch` 0..1 (small things boing higher).
  boing(pitch = 0.5, vel = 1) {
    if (!this._ok('boing', 0.07)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f0 = mtof(this._deg(Math.round(pitch * 9)) - 24);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f0 * 2.2, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.09);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(13, t);
    lfo.frequency.linearRampToValueAtTime(7, t + 0.6);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(f0 * 0.32, t);
    lg.gain.exponentialRampToValueAtTime(0.5, t + 0.65);
    lfo.connect(lg).connect(o.frequency);
    const g = ctx.createGain();
    this._env(g, t, 0.5 * vel, 0.006, 0.7);
    o.connect(g);
    g.connect(this.sfx);
    g.connect(this.sfxVerb);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.75);
    lfo.stop(t + 0.75);
  }

  whoosh(vel = 1) {
    if (!this._ok('whoosh', 0.3)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this._noise(t, 0.9);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.3;
    bp.frequency.setValueAtTime(260, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.4);
    bp.frequency.exponentialRampToValueAtTime(380, t + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28 * vel, t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.9);
    src.connect(bp).connect(g);
    g.connect(this.sfx);
    g.connect(this.sfxVerb);
  }

  zap() {
    if (!this._ok('zap', 0.08)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(2200, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 0.32);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 6;
    lp.frequency.setValueAtTime(6000, t);
    lp.frequency.exponentialRampToValueAtTime(400, t + 0.32);
    const g = ctx.createGain();
    this._env(g, t, 0.22, 0.004, 0.34);
    o.connect(lp).connect(g);
    g.connect(this.sfx);
    g.connect(this.sfxVerb);
    g.connect(this.sfxDelay);
    o.start(t);
    o.stop(t + 0.4);
  }

  // Prize-wheel tick.
  tick(deg = 0, vel = 1) {
    if (!this._ok('tick', 0.022)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = mtof(this._deg(deg) + 12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = mtof(this._deg(deg) + 12);
    bp.Q.value = 3;
    const g = ctx.createGain();
    this._env(g, t, 0.14 * vel, 0.002, 0.05);
    o.connect(bp).connect(g);
    g.connect(this.sfx);
    g.connect(this.sfxVerb);
    o.start(t);
    o.stop(t + 0.07);
  }

  // Firework: chest thump, a wash of noise, then crackle.
  boom(vel = 1) {
    if (!this._ok('boom', 0.09)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.62);
    const n = this._noise(t, 0.6);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.55);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.4 * vel, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    n.connect(lp).connect(ng);
    ng.connect(this.sfx);
    ng.connect(this.sfxVerb);
    for (let i = 0; i < 9; i++) {
      const ct = t + 0.18 + Math.random() * 0.9;
      const c = this._noise(ct, 0.012);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3500 + Math.random() * 3000;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.09 * vel * Math.random(), ct);
      cg.gain.exponentialRampToValueAtTime(0.001, ct + 0.012);
      c.connect(hp).connect(cg).connect(this.sfx);
    }
  }

  // Strum the current chord as bells.
  chime(vel = 0.6) {
    if (!this._ok('chime', 0.12)) return;
    const t = this.ctx.currentTime;
    const notes = this.chord.notes;
    for (let i = 0; i < notes.length; i++) this._bell(notes[i] + 12, vel * (0.7 + i * 0.06), t + i * 0.045);
  }

  // Run up the scale and land on a chord. For level-ups and the big button.
  fanfare() {
    if (!this._ok('fanfare', 0.35)) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 8; i++) this._bell(this._deg(i + 2), 0.45, t + i * 0.055, i % 2);
    const notes = this.chord.notes;
    for (let i = 0; i < notes.length; i++) this._bell(notes[i] + 12, 0.5, t + 0.5 + i * 0.02);
  }

  setWind(level) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(Math.max(0, level) * 0.2, now, 0.12);
    this.windFilter.frequency.setTargetAtTime(350 + level * 1900, now, 0.12);
  }
}
