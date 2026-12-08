import { CANDY, clamp, damp } from './util.js';

const LEVELS = [
  [0, 'curious'],
  [150, 'tingly'],
  [500, 'giddy'],
  [1200, 'buzzing'],
  [2500, 'glowing'],
  [5000, 'euphoric'],
  [9000, 'electric'],
  [15000, 'transcendent'],
  [25000, 'pure sunshine'],
  [40000, 'ascended'],
  [75000, 'beyond words'],
];

const fmt = (n) => {
  const v = Math.floor(n);
  if (v > 999999) return v.toLocaleString('en-US');
  const s = String(v).padStart(6, '0');
  return s.slice(0, 3) + ',' + s.slice(3);
};

// Everything DOM: the gate, captions, dopamine meter, toasts, +N popups, cursor.
export class Hud {
  constructor({ onEnter, onGoto, onMute, onLevel }) {
    this.onLevel = onLevel;
    this.score = 0;
    this.shown = 0;
    this.level = 0;
    this.lastPop = 0;
    this.toastSlots = [false, false, false];
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const $ = (s) => document.querySelector(s);
    this.el = {
      gate: $('#gate'),
      enter: $('#enter'),
      quiet: $('#enter-quiet'),
      sound: $('#sound'),
      soundLabel: $('.sound-label'),
      score: $('#score'),
      level: $('#level'),
      bar: $('#bar'),
      meter: $('#meter'),
      toasts: $('#toasts'),
      pops: $('#pops'),
      cursor: $('#cursor'),
      presses: $('#presses'),
    };
    this.captions = [...document.querySelectorAll('.caption')].map((el) => ({ el, zone: +el.dataset.zone, on: false }));
    this.dots = [...document.querySelectorAll('.dots button')];

    // gate wordmark: one candy-coloured, bobbing span per letter
    let n = 0;
    document.querySelectorAll('.gate-line').forEach((line) => {
      for (const ch of line.dataset.text) {
        const s = document.createElement('span');
        s.textContent = ch;
        s.style.setProperty('--c', CANDY[n % CANDY.length]);
        s.style.setProperty('--i', n);
        line.appendChild(s);
        n++;
      }
    });

    // split the big caption words so the letters can tumble in
    document.querySelectorAll('.word').forEach((w) => {
      const text = w.dataset.word;
      w.setAttribute('aria-label', text);
      w.textContent = '';
      [...text].forEach((ch, i) => {
        const s = document.createElement('span');
        s.textContent = ch;
        s.setAttribute('aria-hidden', 'true');
        s.style.setProperty('--i', i);
        w.appendChild(s);
      });
    });

    this.el.enter.addEventListener('click', () => this._enter(true, onEnter));
    this.el.quiet.addEventListener('click', () => this._enter(false, onEnter));

    this.muted = false;
    this.el.sound.addEventListener('click', () => {
      this.setMuted(!this.muted);
      onMute(this.muted);
    });

    document.querySelectorAll('[data-goto]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.preventDefault();
        onGoto(+b.dataset.goto);
      })
    );

    // +N popups, pooled
    this.popPool = [];
    for (let i = 0; i < 14; i++) {
      const p = document.createElement('span');
      p.className = 'plus';
      this.el.pops.appendChild(p);
      this.popPool.push(p);
    }
    this.popIdx = 0;

    // custom cursor on real pointers only
    this.fine = matchMedia('(pointer: fine)').matches;
    this.cx = innerWidth / 2;
    this.cy = innerHeight / 2;
    this.tx = this.cx;
    this.ty = this.cy;
    if (this.fine) document.documentElement.classList.add('fine');
  }

  ready() {
    this.el.enter.disabled = false;
    this.el.enter.querySelector('span').textContent = 'let me in';
    this.el.gate.classList.add('ready');
  }

  _enter(sound, cb) {
    if (this.entered) return;
    this.entered = true;
    if (!sound) this.setMuted(true);
    this.el.gate.classList.add('gone');
    document.body.classList.remove('locked');
    document.body.classList.add('entered');
    setTimeout(() => (this.el.gate.hidden = true), 1200);
    cb(sound);
  }

  setMuted(m) {
    this.muted = m;
    this.el.sound.setAttribute('aria-pressed', String(!m));
    this.el.sound.classList.toggle('off', m);
    this.el.soundLabel.textContent = m ? 'sound off' : 'sound on';
  }

  setPresses(n) {
    this.el.presses.textContent = n === 1 ? 'Pushed once. Again.' : `Pushed ${n} times. Again.`;
  }

  setZone(i) {
    this.dots.forEach((d, k) => d.classList.toggle('active', k === i));
    document.body.dataset.zone = i;
  }

  setPointer(x, y, down) {
    this.tx = x;
    this.ty = y;
    if (this.fine) this.el.cursor.classList.toggle('down', !!down);
  }

  setHot(hot) {
    if (this.fine && hot !== this.hot) {
      this.hot = hot;
      this.el.cursor.classList.toggle('hot', hot);
    }
  }

  // Points! `sx, sy` (CSS px) optionally floats a +N at that spot.
  add(points, sx, sy) {
    if (!this.entered) return;
    this.score += points;
    if (sx !== undefined) {
      const now = performance.now();
      if (now - this.lastPop > 70) {
        this.lastPop = now;
        const p = this.popPool[this.popIdx++ % this.popPool.length];
        p.textContent = '+' + points;
        p.style.left = sx + 'px';
        p.style.top = sy + 'px';
        p.style.color = CANDY[(this.popIdx * 3) % CANDY.length];
        const r = (Math.random() - 0.5) * 30;
        p.animate(
          [
            { opacity: 0, transform: `translate(-50%,-50%) scale(.4) rotate(${r}deg)` },
            { opacity: 1, transform: `translate(-50%,-110%) scale(1.15) rotate(${r * 0.4}deg)`, offset: 0.25 },
            { opacity: 0, transform: `translate(-50%,-260%) scale(.9) rotate(0deg)` },
          ],
          { duration: 850, easing: 'cubic-bezier(.2,.9,.3,1)' }
        );
      }
    }
    // level up?
    while (this.level < LEVELS.length - 1 && this.score >= LEVELS[this.level + 1][0]) {
      this.level++;
      this.el.level.textContent = LEVELS[this.level][1];
      this.el.meter.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.14) rotate(-2deg)' }, { transform: 'scale(1)' }],
        { duration: 520, easing: 'cubic-bezier(.3,1.6,.5,1)' }
      );
      this.onLevel(LEVELS[this.level][1], this.level);
    }
  }

  toast(text, color) {
    const slot = this.toastSlots.indexOf(false);
    if (slot < 0) return;
    this.toastSlots[slot] = true;
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    t.style.setProperty('--c', color || CANDY[(Math.random() * CANDY.length) | 0]);
    this.el.toasts.appendChild(t);
    const r = (Math.random() - 0.5) * 14;
    t.style.top = 13 + slot * 13 + 'vh';
    const anim = t.animate(
      [
        { opacity: 0, transform: `translate(-50%,0) scale(.2) rotate(${r * 3}deg)` },
        { opacity: 1, transform: `translate(-50%,0) scale(1.12) rotate(${r}deg)`, offset: 0.16 },
        { opacity: 1, transform: `translate(-50%,0) scale(1) rotate(${r}deg)`, offset: 0.28 },
        { opacity: 1, transform: `translate(-50%,-6px) scale(1) rotate(${r}deg)`, offset: 0.75 },
        { opacity: 0, transform: `translate(-50%,-50px) scale(.9) rotate(${r}deg)` },
      ],
      { duration: 1500, easing: 'cubic-bezier(.2,.9,.3,1)' }
    );
    anim.onfinish = () => {
      t.remove();
      this.toastSlots[slot] = false;
    };
  }

  update(dt, p) {
    // meter
    if (this.shown !== this.score) {
      this.shown = damp(this.shown, this.score, 9, dt);
      if (this.score - this.shown < 0.5) this.shown = this.score;
      const txt = fmt(this.shown);
      if (txt !== this._txt) {
        this._txt = txt;
        this.el.score.textContent = txt;
      }
      const lo = LEVELS[this.level][0];
      const hi = this.level < LEVELS.length - 1 ? LEVELS[this.level + 1][0] : lo * 2;
      this.el.bar.style.transform = `scaleX(${clamp((this.shown - lo) / (hi - lo), 0, 1)})`;
    }

    // captions track the scroll
    for (const c of this.captions) {
      const d = p - c.zone;
      const a = clamp(1 - Math.abs(d) * 2.5, 0, 1);
      const vis = a > 0.001 && this.entered;
      if (vis !== c.vis) {
        c.vis = vis;
        c.el.style.visibility = vis ? 'visible' : 'hidden';
      }
      if (!vis) continue;
      c.el.style.opacity = a.toFixed(3);
      c.el.style.transform = `translate3d(0,${(d * -90).toFixed(1)}px,0)`;
      const on = Math.abs(d) < 0.3;
      if (on !== c.on) {
        c.on = on;
        c.el.classList.toggle('on', on);
      }
    }

    // cursor
    if (this.fine) {
      this.cx = damp(this.cx, this.tx, 28, dt);
      this.cy = damp(this.cy, this.ty, 28, dt);
      this.el.cursor.style.transform = `translate3d(${this.cx.toFixed(1)}px,${this.cy.toFixed(1)}px,0)`;
    }
  }
}
