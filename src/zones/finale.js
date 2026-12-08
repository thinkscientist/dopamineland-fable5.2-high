import * as THREE from 'three';
import { candyColors, glossy, pick, rand, randDir, raySphere, Spring, TAU } from '../util.js';
import { starShape } from './hero.js';

const WORDS = ['MORE!', 'YES!', 'AGAIN!', 'WOOO!', 'MAXIMUM!', 'UNREAL!', 'DON’T STOP', 'OH MY', 'ENCORE!'];
const SHAPES = ['sphere', 'sphere', 'double', 'ring', 'heart', 'smiley', 'sphere', 'double'];

// Zone 5 — MORE. A night sky, endless fireworks, and one big irresistible button.
export function createFinale(ctx) {
  const group = new THREE.Group();
  const density = ctx.mobile ? 0.55 : 1;

  /* -------------------------------- the button -------------------------------- */
  const button = new THREE.Group();
  button.rotation.x = 0.92;
  group.add(button);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 4.1, 1.2, 80), glossy('#2a0a5e', { roughness: 0.25 }));
  button.add(base);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.24, 24, 120), glossy('#ffb300', { metalness: 0.5, roughness: 0.36, clearcoat: 0.2, envMapIntensity: 0.65 }));
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.6;
  button.add(trim);

  const cap = new THREE.Group();
  cap.position.y = 0.6;
  button.add(cap);
  const capMat = glossy('#d4005c', { emissive: new THREE.Color('#ff0a6c'), emissiveIntensity: 0.1, envMapIntensity: 0.55, roughness: 0.22, clearcoatRoughness: 0.12 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.05, 72, 36, 0, TAU, 0, Math.PI / 2), capMat);
  dome.scale.y = 0.6;
  cap.add(dome);
  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(starShape(5, 1.05, 0.52), { depth: 0.2, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 4 }).center(),
    glossy('#fff8ee', { emissive: new THREE.Color('#ffe9a0'), emissiveIntensity: 0.12 })
  );
  star.rotation.x = -Math.PI / 2;
  star.position.y = 1.92;
  cap.add(star);

  const press = new Spring(320, 11, 0);
  const hoverS = new Spring(120, 12, 0);
  let presses = 0;
  let over = false;
  let lastBeat = -1;
  const rockets = [];
  const queue = []; // delayed launches: { at, x }
  let now = 0;

  const center = new THREE.Vector3();
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  const plane = new THREE.Plane();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function fit() {
    const s = Math.min(0.8, ctx.viewW / 14);
    button.scale.setScalar(s);
    button.position.y = ctx.aspect > 1.2 ? -2.6 : -1.6;
    button.position.x = ctx.aspect > 1.2 ? ctx.viewW * 0.17 : 0;
  }
  fit();

  /* -------------------------------- fireworks -------------------------------- */
  function explode(pos, shape, quiet) {
    const c1 = pick(candyColors);
    const c2 = pick(candyColors);
    const S = ctx.sparks;
    const size = 0.42;
    const emit = (dx, dy, dz, speed, col, life = 1.9, sz = size) =>
      S.emit(pos.x, pos.y, pos.z, dx * speed, dy * speed, dz * speed, col, sz, life * rand(0.85, 1.1), 2.6, 1.55);

    if (shape === 'sphere' || shape === 'double') {
      const n = Math.round(170 * density);
      for (let i = 0; i < n; i++) {
        randDir(d);
        emit(d.x, d.y, d.z, 12 * rand(0.88, 1), c1);
      }
      const inner = Math.round((shape === 'double' ? 110 : 40) * density);
      for (let i = 0; i < inner; i++) {
        randDir(d);
        emit(d.x, d.y, d.z, 6.5 * rand(0.7, 1), c2, 1.5, 0.28);
      }
    } else if (shape === 'ring') {
      const tiltA = rand(-0.9, 0.9);
      const tiltB = rand(-0.9, 0.9);
      const n = Math.round(120 * density);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        d.set(Math.cos(a), Math.sin(a), 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), tiltA).applyAxisAngle(new THREE.Vector3(0, 1, 0), tiltB);
        emit(d.x, d.y, d.z, 12, c1);
        if (i % 2 === 0) emit(d.x, d.y, d.z, 7.5, c2, 1.6, 0.26);
      }
    } else if (shape === 'heart') {
      const n = Math.round(150 * density);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const x = 16 * Math.pow(Math.sin(a), 3);
        const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
        emit(x / 17, y / 17 + 0.15, rand(-0.03, 0.03), 12.5, candyColors[0], 2.1);
        if (i % 3 === 0) emit((x / 17) * 0.55, (y / 17) * 0.55 + 0.1, 0, 12.5, c2, 1.6, 0.26);
      }
    } else if (shape === 'smiley') {
      const yellow = candyColors[2];
      const n = Math.round(90 * density);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        emit(Math.cos(a), Math.sin(a), 0, 12, yellow, 2.1);
      }
      for (const ex of [-0.36, 0.36])
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          emit(ex + Math.cos(a) * 0.07, 0.3 + Math.sin(a) * 0.12, 0, 12, c2, 2.1, 0.3);
        }
      for (let i = 0; i <= 26; i++) {
        const a = Math.PI * (1.15 + (0.7 * i) / 26);
        emit(Math.cos(a) * 0.6, Math.sin(a) * 0.6 + 0.08, 0, 12, yellow, 2.1);
      }
    }
    // white-hot centre
    S.burst(pos, { count: Math.round(24 * density), colors: [new THREE.Color(1, 1, 1)], speed: 3, size: 0.5, life: 0.5, grav: 0, drag: 3 });
    ctx.audio.boom(quiet ? 0.28 : 0.8);
    if (!quiet) {
      ctx.shake(0.16);
      ctx.fx.flash = Math.max(ctx.fx.flash, 0.035);
    }
  }

  function launch(x, quiet) {
    const z = rand(-14, -3);
    rockets.push({
      x: x ?? rand(-1, 1) * ctx.viewW * 0.42,
      y: -ctx.viewH * 0.6,
      z,
      ty: rand(1.5, ctx.viewH * 0.36),
      vy: rand(20, 27),
      wob: rand(TAU),
      color: pick(candyColors),
      shape: pick(SHAPES),
      quiet,
    });
  }

  function pushIt() {
    presses++;
    press.kick(-13);
    ctx.hud.setPresses(presses);
    ctx.hud.toast(WORDS[(presses - 1) % WORDS.length]);
    ctx.audio.fanfare();
    ctx.audio.boom(0.7);
    ctx.shake(0.5);
    ctx.fx.flash = Math.max(ctx.fx.flash, 0.07);

    // a volley that grows the more you press
    const n = Math.min(5 + presses, 12);
    for (let i = 0; i < n; i++) queue.push({ at: now + 0.05 + i * 0.11, x: ((i + 0.5) / n - 0.5) * ctx.viewW * 0.85 + rand(-1, 1) });

    // confetti cannons from both bottom corners
    for (const side of [-1, 1]) {
      p.set(side * ctx.viewW * 0.52, -ctx.viewH * 0.52, 3).add(group.position);
      d.set(-side * 0.55, 1, -0.25).normalize();
      ctx.confetti.cannon(p, d, { count: Math.round(130 * density), speed: 30 });
    }
    // sparks ring off the button itself
    cap.getWorldPosition(p);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * TAU;
      ctx.sparks.emit(p.x, p.y, p.z, Math.cos(a) * 16, Math.sin(a) * 7 + 3, Math.sin(a) * 6, pick(candyColors), 0.36, 1.1, 3, 2.2);
    }
    ctx.score(100 + Math.min(presses * 10, 400), p);
  }

  return {
    group,
    resize: fit,

    click() {
      if (over) {
        pushIt();
        return true;
      }
      // anywhere else in the sky: instant firework right where you pointed
      plane.setFromNormalAndCoplanarPoint(zAxis, p.set(0, 0, group.position.z - 5));
      if (ctx.ray.intersectPlane(plane, p)) {
        explode(p, pick(SHAPES), false);
        ctx.audio.chime(0.35);
        ctx.score(15, p);
      }
      return true;
    },

    update(dt, t, focus) {
      now = t;
      const ptr = ctx.pointer;
      const pulse = ctx.beat.pulse * ctx.motion;

      cap.getWorldPosition(center);
      over = focus > 0.55 && ptr.active && raySphere(ctx.ray.origin, ctx.ray.direction, center, 3.5 * button.scale.x) > 0;
      if (over) ctx.hot = true;
      hoverS.target = over ? 1 : 0;
      const h = hoverS.step(dt);
      const pr = THREE.MathUtils.clamp(press.step(dt), -0.85, 0.35);
      cap.position.y = 0.6 + pr * 0.85 + h * 0.12;
      cap.scale.set(1 - pr * 0.05, 1 + pr * 0.12, 1 - pr * 0.05);
      capMat.emissiveIntensity = 0.08 + pulse * 0.16 + h * 0.18 + Math.max(0, -pr) * 1.2;
      star.rotation.z = t * 0.6;
      button.rotation.z = Math.sin(t * 0.7) * 0.04;
      button.rotation.x = 0.92 + Math.sin(t * 0.5) * 0.03 - ptr.sy * 0.08;
      button.rotation.y = ptr.sx * 0.12;

      // the sky keeps itself busy on the beat
      if (ctx.beat.index !== lastBeat) {
        lastBeat = ctx.beat.index;
        if (focus > 0.5 && lastBeat % 2 === 0) launch(undefined, true);
      }
      while (queue.length && queue[0].at <= t) launch(queue.shift().x, false);

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy * dt;
        r.vy = Math.max(6, r.vy - 9 * dt);
        const wx = group.position.x + r.x + Math.sin(r.y * 0.6 + r.wob) * 0.25;
        const wy = group.position.y + r.y;
        const wz = group.position.z + r.z;
        ctx.sparks.emit(wx, wy, wz, rand(-0.6, 0.6), -rand(1, 4), rand(-0.6, 0.6), r.color, 0.22, 0.45, 2, 1);
        if (r.y >= r.ty) {
          explode(p.set(wx, wy, wz), r.shape, r.quiet);
          rockets.splice(i, 1);
        }
      }
    },
  };
}
