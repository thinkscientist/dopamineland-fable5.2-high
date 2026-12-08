import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import fontUrl from '@fontsource/bagel-fat-one/files/bagel-fat-one-latin-400-normal.woff?url';
import { candyColors, glossy, pick, rand, Spring, TAU } from '../util.js';

const TEXT = 'DOPAMINELAND';
const S = 2.4; // letter height in world units
const CAM = 14; // camera distance at this zone

export function starShape(points = 5, outer = 1, inner = 0.48) {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / (points * 2)) * TAU + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}

function heartShape() {
  const h = new THREE.Shape();
  h.moveTo(0, -0.9);
  h.bezierCurveTo(-1.7, 0.1, -1.0, 1.35, 0, 0.45);
  h.bezierCurveTo(1.0, 1.35, 1.7, 0.1, 0, -0.9);
  return h;
}

// Zone 0 — the title. Twelve fat inflatable letters that drop in, bob, and squish when touched,
// floating in a slow orbit of toys.
export function createHero(ctx) {
  const group = new THREE.Group();
  const title = new THREE.Group();
  group.add(title);

  const letters = [];
  const meshes = [];
  const raycaster = new THREE.Raycaster();
  const wp = new THREE.Vector3();
  let started = false;
  let startT = 0;
  let hovered = -1;
  let now = 0;

  /* ------------------------------ floating toys ------------------------------ */
  const extrude = { depth: 0.4, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.14, bevelSegments: 5, curveSegments: 10 };
  const star = new THREE.ExtrudeGeometry(starShape(), extrude).center();
  const heart = new THREE.ExtrudeGeometry(heartShape(), extrude).center();
  const geos = [
    new THREE.SphereGeometry(0.8, 40, 28),
    new THREE.TorusGeometry(0.7, 0.32, 24, 64),
    new THREE.CapsuleGeometry(0.42, 0.9, 8, 24),
    new THREE.IcosahedronGeometry(0.9, 0),
    new THREE.TorusKnotGeometry(0.5, 0.2, 120, 20),
    new THREE.ConeGeometry(0.7, 1.3, 40),
    star,
    star,
    heart,
    heart,
  ];
  const mats = candyColors.map((c, i) => glossy(c, i % 3 === 0 ? { iridescence: 1, iridescenceIOR: 1.8 } : {}));
  const toys = [];
  const toyCount = ctx.mobile ? 26 : 44;
  for (let i = 0; i < toyCount; i++) {
    const mesh = new THREE.Mesh(pick(geos), pick(mats));
    const front = i % 7 === 0; // a few drift in the foreground, off to the sides
    const z = front ? rand(1, 5) : rand(-18, -4);
    // foreground toys hug the screen edges so they frame the title rather than cover it
    const edge = ctx.viewW * 0.5 * ((CAM - z) / CAM);
    const spreadX = front ? (edge + rand(-0.6, 0.8)) * (i % 2 ? 1 : -1) : rand(-1, 1) * (13 - z * 0.75);
    const tall = ctx.aspect < 1;
    const frontY = tall ? ctx.viewH * rand(0.3, 0.42) * (i % 4 < 2 ? 1 : -1) : rand(-5, 5);
    const base = new THREE.Vector3(tall && front ? spreadX * rand(-0.8, 0.8) : spreadX, front ? frontY : rand(-1, 1) * (8 - z * 0.3), z);
    mesh.scale.setScalar(front ? rand(0.35, 0.6) : rand(0.6, 1.9));
    mesh.rotation.set(rand(TAU), rand(TAU), rand(TAU));
    group.add(mesh);
    toys.push({ mesh, base, spin: new THREE.Vector3(rand(-0.5, 0.5), rand(-0.6, 0.6), rand(-0.3, 0.3)), phase: rand(TAU), amp: rand(0.4, 1.2) });
  }

  /* --------------------------------- letters --------------------------------- */
  let resolveReady;
  const ready = new Promise((r) => (resolveReady = r));

  new TTFLoader().load(
    fontUrl,
    (json) => {
      const font = new Font(json);
      const k = S / font.data.resolution;
      [...TEXT].forEach((ch, i) => {
        const geo = new TextGeometry(ch, {
          font,
          size: S,
          depth: 0.95,
          curveSegments: 10,
          bevelEnabled: true,
          bevelThickness: 0.24,
          bevelSize: 0.08,
          bevelSegments: 6,
        });
        geo.center();
        const color = candyColors[i % candyColors.length];
        const mesh = new THREE.Mesh(geo, glossy(color, { iridescence: 0.35, roughness: 0.2 }));
        mesh.visible = false;
        title.add(mesh);
        meshes.push(mesh);
        const drop = new Spring(64, 6.5, 20);
        drop.target = 0; // starts high above, falls to its place in the title
        letters.push({
          mesh,
          drop,
          color,
          adv: (font.data.glyphs[ch]?.ha ?? 700) * k + 0.2,
          home: new THREE.Vector3(),
          squish: new Spring(170, 8, 0),
          landed: false,
          delay: 0.25 + i * 0.085,
          phase: i * 0.7,
        });
      });
      layout();
      resolveReady();
    },
    undefined,
    (err) => {
      console.warn('Title font failed to load', err);
      resolveReady();
    }
  );

  function layout() {
    if (!letters.length) return;
    const wide = ctx.aspect > 1.15;
    const rows = wide ? [8, 4] : [4, 4, 4];
    const lineH = S * 1.2;
    let idx = 0;
    let maxW = 0;
    rows.forEach((n, r) => {
      const row = letters.slice(idx, idx + n);
      const w = row.reduce((a, l) => a + l.adv, 0);
      maxW = Math.max(maxW, w);
      let x = -w / 2;
      for (const l of row) {
        l.home.set(x + l.adv / 2, ((rows.length - 1) / 2 - r) * lineH, 0);
        x += l.adv;
      }
      idx += n;
    });
    const s = Math.min((ctx.viewW * (wide ? 0.86 : 0.76)) / maxW, (ctx.viewH * 0.58) / (rows.length * lineH), 1.3);
    title.scale.setScalar(s);
    title.position.y = wide ? 0.7 : 1.4;
  }

  function poke(i, strength, big) {
    const l = letters[i];
    l.squish.kick(strength);
    l.mesh.getWorldPosition(wp);
    ctx.audio.note(i % 12, big ? 0.8 : 0.5);
    ctx.sparks.burst(wp, { count: big ? 30 : 10, colors: [l.color, candyColors[2]], speed: big ? 9 : 5, size: 0.22 });
    if (big) ctx.confetti.burst(wp, { count: 26, speed: 9 });
    ctx.score(big ? 25 : 5, wp);
  }

  return {
    group,
    ready,
    resize: layout,

    // called when the visitor passes the gate: the letters fall from the sky
    start() {
      started = true;
      startT = now;
    },

    click() {
      if (hovered < 0) return false;
      poke(hovered, 13, true);
      ctx.audio.chime(0.5);
      return true;
    },

    update(dt, t, focus) {
      now = t;
      const pulse = ctx.beat.pulse;

      for (const toy of toys) {
        const m = toy.mesh;
        m.rotation.x += toy.spin.x * dt;
        m.rotation.y += toy.spin.y * dt;
        m.rotation.z += toy.spin.z * dt;
        m.position.set(
          toy.base.x + Math.sin(t * 0.3 + toy.phase) * toy.amp,
          toy.base.y + Math.cos(t * 0.42 + toy.phase * 1.7) * toy.amp,
          toy.base.z
        );
      }

      if (!letters.length) return;
      for (let i = 0; i < letters.length; i++) {
        const l = letters[i];
        const m = l.mesh;
        if (!started || t - startT < l.delay) continue;
        m.visible = true;
        const y = l.drop.step(dt);
        if (!l.landed && y < 0.35) {
          l.landed = true;
          l.squish.kick(-7);
          m.getWorldPosition(wp);
          ctx.audio.note(i, 0.55);
          ctx.sparks.burst(wp, { count: 14, colors: [l.color], speed: 7, size: 0.2 });
          ctx.shake(0.1);
        }
        const sq = l.squish.step(dt);
        const beat = 1 + 0.035 * pulse * ctx.motion;
        const bob = Math.sin(t * 1.3 + l.phase) * 0.13;
        m.position.set(l.home.x, l.home.y + Math.max(y, -0.6) + bob, l.home.z + sq * 0.45);
        m.scale.set((1 + sq * 0.2) * beat, (1 - sq * 0.2) * beat, 1 + sq * 0.2);
        m.rotation.set(
          Math.cos(t * 0.9 + l.phase) * 0.07,
          Math.sin(t * 0.8 + l.phase) * 0.15 + sq * 0.22,
          sq * 0.1 * (i % 2 ? 1 : -1)
        );
      }

      // touch the letters
      let hit = -1;
      if (started && focus > 0.6 && ctx.pointer.active) {
        raycaster.ray.copy(ctx.ray);
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length) hit = meshes.indexOf(hits[0].object);
      }
      if (hit >= 0 && hit !== hovered && letters[hit].landed) poke(hit, 6, false);
      hovered = hit;
      if (hit >= 0) ctx.hot = true;
    },
  };
}
