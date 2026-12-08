import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource-variable/outfit';
import './style.css';

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { AudioEngine } from './audio.js';
import { Hud } from './hud.js';
import { Confetti, createBackground, createDust, createEnvironment, FinishShader, Sparks } from './fx.js';
import { candyColors, clamp, damp, lerp, pick, rand, smoother } from './util.js';
import { createHero } from './zones/hero.js';
import { createBubbles } from './zones/bubbles.js';
import { createJelly } from './zones/jelly.js';
import { createTunnel } from './zones/tunnel.js';
import { createDonut } from './zones/donut.js';
import { createFinale } from './zones/finale.js';

/* -------------------------------------------------------------------------- */
/*  The itinerary. Each zone has its own sky, fog, glow and band arrangement.  */
/* -------------------------------------------------------------------------- */

const ZONES = [
  { name: 'hello', make: createHero, bg: ['#2a0a5e', '#ff2e93', '#ff7a1a', '#5b1fd6'], fog: '#8a2aa8', fogD: 0.011, accent: '#ffd60a', dust: '#ffe9a8', bloom: 0.5, vig: 0.45 },
  { name: 'pop', make: createBubbles, bg: ['#ff5fa8', '#ffb36b', '#ff8ad4', '#ffd86b'], fog: '#ff8fb8', fogD: 0.012, accent: '#ffffff', dust: '#ffffff', bloom: 0.22, vig: 0.2 },
  { name: 'squish', make: createJelly, bg: ['#0a2a8f', '#19d3ff', '#2df5c0', '#5b3dff'], fog: '#1a86d8', fogD: 0.011, accent: '#9dff3c', dust: '#c9fff2', bloom: 0.4, vig: 0.4 },
  { name: 'whoosh', make: createTunnel, bg: ['#05010f', '#1a0440', '#02000a', '#2a0a5e'], fog: '#07021a', fogD: 0.027, accent: '#19d3ff', dust: '#9b5cff', bloom: 0.6, vig: 0.6 },
  { name: 'yum', make: createDonut, bg: ['#ffd60a', '#ff9a3c', '#ff6fb0', '#ffe98a'], fog: '#ffb84a', fogD: 0.011, accent: '#ff2e93', dust: '#ffffff', bloom: 0.2, vig: 0.2 },
  { name: 'more', make: createFinale, bg: ['#0a0224', '#2a0a5e', '#6a0f6e', '#05010f'], fog: '#12052e', fogD: 0.012, accent: '#ffd60a', dust: '#ffd6f2', bloom: 0.5, vig: 0.55 },
];
const N = ZONES.length;
const GAP = 80; // world units between zones
const CAM_DIST = 14; // how far the camera parks from a zone's centre
const BASE_TAN = Math.tan(THREE.MathUtils.degToRad(25));

for (const z of ZONES) {
  z.bgC = z.bg.map((c) => new THREE.Color(c));
  z.fogC = new THREE.Color(z.fog);
  z.accentC = new THREE.Color(z.accent);
  z.dustC = new THREE.Color(z.dust);
}

const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* -------------------------------- renderer -------------------------------- */

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(ZONES[0].fogC.clone(), ZONES[0].fogD);
scene.environment = createEnvironment(renderer);
scene.environmentIntensity = 0.55; // enough for wet highlights without bleaching the candy colours

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
camera.position.set(0, 0, CAM_DIST);

const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(6, 10, 12);
scene.add(key);
scene.add(new THREE.HemisphereLight(0xffffff, 0xff8ad4, 0.55));

const background = createBackground();
scene.add(background.mesh);
const sparks = new Sparks(mobile ? 5000 : 9000);
scene.add(sparks.points);
const confetti = new Confetti(mobile ? 1200 : 2400);
scene.add(confetti.mesh);
const dust = createDust(mobile ? 350 : 700);
scene.add(dust.points);

const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 })
);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.75, 0.9);
composer.addPass(bloom);
const finish = new ShaderPass(FinishShader);
composer.addPass(finish);
composer.addPass(new OutputPass());

/* ---------------------------------- state ---------------------------------- */

const audio = new AudioEngine();
const pointer = { x: 0, y: 0, sx: 0, sy: 0, dx: 0, dy: 0, px: innerWidth / 2, py: innerHeight / 2, speed: 0, down: false, clicked: false, active: false, lastMove: -1e9, _x: 0, _y: 0 };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const v3 = new THREE.Vector3();
let shakeAmt = 0;
let entered = false;

const ctx = {
  scene,
  camera,
  renderer,
  audio,
  sparks,
  confetti,
  pointer,
  mobile,
  ray: raycaster.ray,
  motion: reduced ? 0.3 : 1,
  beat: { phase: 0, pulse: 0, index: 0 },
  fx: { fovAdd: 0, ca: 0, flash: 0 },
  velocity: 0,
  aspect: 1,
  viewW: 20,
  viewH: 13,
  hot: false,
  hud: null,
  shake(a) {
    shakeAmt = Math.min(1, shakeAmt + a * ctx.motion);
  },
  // award points; pass a world position to float a +N there, null for "at the cursor"
  score(points, wp) {
    if (wp === undefined) return hud.add(points);
    if (wp === null) return hud.add(points, pointer.px, pointer.py);
    v3.copy(wp).project(camera);
    hud.add(points, (v3.x * 0.5 + 0.5) * innerWidth, (-v3.y * 0.5 + 0.5) * innerHeight);
  },
};

const hud = new Hud({
  onEnter(sound) {
    entered = true;
    if (sound) audio.start();
    else audio.muted = true;
    zones[0].start();
    audio.whoosh(0.7);
    window.scrollTo(0, 0);
  },
  onGoto(i) {
    window.scrollTo({ top: i * seg, behavior: reduced ? 'auto' : 'smooth' });
  },
  onMute(m) {
    if (!m && !audio.ctx) audio.start();
    audio.setMuted(m);
  },
  onLevel(name) {
    celebrate(name);
  },
});
ctx.hud = hud;

/* ---------------------------------- layout ---------------------------------- */

let seg = innerHeight * 1.5; // scroll pixels per zone
let pixelRatio = 1;

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const aspect = w / h;
  // cap the pixel count so 4K screens don't melt
  pixelRatio = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2, Math.sqrt(3.4e6 / (w * h)));
  pixelRatio = Math.max(pixelRatio, 0.75) * quality;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);

  // keep the horizontal view generous on tall screens by opening the vertical fov
  const tanV = aspect >= 1.25 ? BASE_TAN : Math.min((BASE_TAN * 1.25) / aspect, Math.tan(THREE.MathUtils.degToRad(40)));
  ctx.baseFov = THREE.MathUtils.radToDeg(Math.atan(tanV)) * 2;
  camera.aspect = aspect;
  ctx.aspect = aspect;
  ctx.viewH = 2 * CAM_DIST * tanV;
  ctx.viewW = ctx.viewH * aspect;
  background.uniforms.uAspect.value = aspect;

  seg = h * 1.5;
  document.getElementById('track').style.height = (N - 1) * seg + h + 'px';
  for (const z of zones) z.resize?.();
}

/* ---------------------------------- zones ---------------------------------- */

let quality = 1;
const zones = [];
// sizes must exist before zones build (they read viewW/viewH)
ctx.aspect = innerWidth / innerHeight;
ctx.viewH = 2 * CAM_DIST * BASE_TAN;
ctx.viewW = ctx.viewH * ctx.aspect;
ZONES.forEach((def, i) => {
  const z = def.make(ctx);
  z.group.position.z = -i * GAP;
  z.group.visible = i === 0;
  z.awake = i === 0;
  scene.add(z.group);
  zones.push(z);
});
resize();
addEventListener('resize', resize);

Promise.race([zones[0].ready, new Promise((r) => setTimeout(r, 5000))]).then(() => {
  // warm-up compile (against the HDR target the composer really draws into)
  // so the first scroll into each zone doesn't hitch
  renderer.setRenderTarget(composer.renderTarget1);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  hud.ready();
});

/* ---------------------------------- input ---------------------------------- */

function setPointer(e) {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -((e.clientY / innerHeight) * 2 - 1);
  pointer.px = e.clientX;
  pointer.py = e.clientY;
  pointer.lastMove = performance.now();
}
addEventListener(
  'pointermove',
  (e) => {
    setPointer(e);
    hud.setPointer(e.clientX, e.clientY, pointer.down);
  },
  { passive: true }
);
addEventListener('pointerdown', (e) => {
  if (!entered || e.target.closest?.('button, a, #gate')) return;
  setPointer(e);
  // a fresh touch has no "previous position": don't let it read as a huge swipe
  pointer._x = pointer.x;
  pointer._y = pointer.y;
  pointer.down = true;
  pointer.clicked = true;
  hud.setPointer(e.clientX, e.clientY, true);
});
const release = (e) => {
  pointer.down = false;
  hud.setPointer(e.clientX ?? pointer.px, e.clientY ?? pointer.py, false);
};
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('blur', () => (pointer.down = false));

/* ------------------------------- celebrations ------------------------------- */

function celebrate(name) {
  hud.toast('LEVEL UP · ' + name.toUpperCase(), '#ffd60a');
  audio.fanfare();
  ctx.fx.flash = Math.max(ctx.fx.flash, 0.06);
  const n = mobile ? 90 : 190;
  for (let i = 0; i < n; i++) {
    confetti.spawn(
      camera.position.x + rand(-0.6, 0.6) * ctx.viewW,
      camera.position.y + ctx.viewH * 0.5 + rand(0, 6),
      camera.position.z - rand(6, 15),
      rand(-2, 2),
      rand(-6, 0),
      rand(-1, 1),
      pick(candyColors),
      rand(1, 1.9),
      rand(3, 5)
    );
  }
}

/* ----------------------------------- loop ----------------------------------- */

let p = 0; // smoothed scroll position in zone units, 0 … N-1
let current = -1;
let drip = 0;
let t = 0;
let last = performance.now();
let slow = 0;
let frames = 0;
const colA = new THREE.Color();
const look = new THREE.Vector3();

function frame(nowMs) {
  requestAnimationFrame(frame);
  const rawDt = (nowMs - last) / 1000;
  last = nowMs;
  tick(nowMs, rawDt);
}

function tick(nowMs, rawDt) {
  const dt = Math.min(Math.max(rawDt, 0.001), 1 / 30);
  t += dt;

  /* scroll → journey */
  const target = entered ? clamp(scrollY / seg, 0, N - 1) : 0;
  const prev = p;
  p = damp(p, target, 6.5, dt);
  if (Math.abs(target - p) < 0.0004) p = target;
  ctx.velocity = damp(ctx.velocity, (p - prev) / dt, 12, dt);
  drip += Math.abs(p - prev);
  if (drip > 0.04) {
    drip = 0;
    hud.add(2);
  }

  const i = Math.min(N - 2, Math.floor(p));
  const f = clamp(p - i, 0, 1);
  const e = smoother(f);
  const A = ZONES[i];
  const B = ZONES[i + 1];

  const idx = Math.round(p);
  if (idx !== current) {
    if (current >= 0 && Math.abs(ctx.velocity) > 0.25) audio.whoosh(0.8);
    current = idx;
    hud.setZone(idx);
    audio.setZone(idx);
  }

  /* pointer */
  pointer.dx = pointer.x - pointer._x;
  pointer.dy = pointer.y - pointer._y;
  pointer._x = pointer.x;
  pointer._y = pointer.y;
  pointer.speed = Math.hypot(pointer.dx, pointer.dy);
  pointer.active = entered && nowMs - pointer.lastMove < 1600;
  pointer.sx = damp(pointer.sx, pointer.x, 4, dt);
  pointer.sy = damp(pointer.sy, pointer.y, 4, dt);

  ctx.beat = audio.beat();
  const pulse = ctx.beat.pulse * ctx.motion;
  ctx.fx.fovAdd = 0;
  ctx.fx.ca = 0;
  ctx.fx.flash = damp(ctx.fx.flash, 0, 7, dt);
  ctx.hot = false;

  /* camera: glide down the z-axis, easing to a stop at every zone */
  shakeAmt = damp(shakeAmt, 0, 6, dt);
  const sh = shakeAmt * 0.35;
  const arc = Math.sin(f * Math.PI);
  camera.position.set(
    pointer.sx * 1.1 * ctx.motion + (Math.random() - 0.5) * sh,
    pointer.sy * 0.7 * ctx.motion + arc * 1.3 * ctx.motion + (Math.random() - 0.5) * sh,
    CAM_DIST - (i + e) * GAP
  );
  look.set(pointer.sx * 0.25, pointer.sy * 0.18, camera.position.z - CAM_DIST);
  camera.lookAt(look);
  camera.rotateZ((Math.sin(f * Math.PI * 2) * 0.07 - ctx.velocity * 0.03) * ctx.motion);
  camera.updateMatrixWorld();

  ndc.set(pointer.x, pointer.y);
  raycaster.setFromCamera(ndc, camera);

  /* zones */
  for (let k = 0; k < N; k++) {
    const z = zones[k];
    const dist = Math.abs(p - k);
    const awake = dist < 0.985;
    if (awake !== z.awake) {
      z.awake = awake;
      z.group.visible = awake;
      if (!awake) z.sleep?.();
    }
    if (awake) z.update(dt, t, clamp(1 - dist, 0, 1));
  }

  /* clicks */
  if (pointer.clicked) {
    pointer.clicked = false;
    const z = zones[current];
    const handled = Math.abs(p - current) < 0.45 ? z.click?.() : false;
    raycaster.ray.at(9, v3);
    sparks.burst(v3, { count: handled ? 8 : 16, colors: [A.accentC, B.accentC, candyColors[0]], speed: 4, size: 0.14, life: 0.6, grav: 2 });
    if (!handled) audio.note((Math.random() * 10) | 0, 0.3);
    hud.add(1);
  }
  hud.setHot(ctx.hot);

  /* cursor leaves a trail of glitter */
  if (entered && hud.fine && pointer.speed > 0.004) {
    raycaster.ray.at(8, v3);
    const c = Math.random() < 0.5 ? A.accentC : pick(candyColors);
    sparks.emit(v3.x + rand(-0.08, 0.08), v3.y + rand(-0.08, 0.08), v3.z, rand(-0.4, 0.4), rand(-0.2, 0.7), 0, c, 0.1, 0.55, 1.2, 1.5);
  }

  sparks.update(dt, t);
  confetti.update(dt, t);

  /* atmosphere: blend sky, fog, glow between the two nearest zones */
  const bg = background.uniforms;
  for (let k = 0; k < 4; k++) bg.uC.value[k].lerpColors(A.bgC[k], B.bgC[k], e);
  bg.uTime.value = t;
  bg.uPulse.value = pulse;
  bg.uPointer.value.set(pointer.sx, pointer.sy);
  scene.fog.color.lerpColors(A.fogC, B.fogC, e);
  scene.fog.density = lerp(A.fogD, B.fogD, e);
  dust.uniforms.uColor.value.lerpColors(A.dustC, B.dustC, e);
  dust.uniforms.uCam.value.copy(camera.position);
  dust.uniforms.uTime.value = t;

  camera.fov = ctx.baseFov + ctx.fx.fovAdd + Math.abs(ctx.velocity) * 9 * ctx.motion;
  camera.updateProjectionMatrix();
  const pointScale = (innerHeight * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  sparks.uniforms.uScale.value = pointScale;
  dust.uniforms.uScale.value = pointScale;

  bloom.strength = lerp(A.bloom, B.bloom, e) + pulse * 0.07;
  finish.uniforms.uCA.value = (0.006 + ctx.fx.ca + Math.abs(ctx.velocity) * 0.05) * (reduced ? 0.4 : 1);
  finish.uniforms.uVignette.value = lerp(A.vig, B.vig, e);
  finish.uniforms.uFlash.value = ctx.fx.flash * ctx.motion;
  finish.uniforms.uFlashColor.value.copy(colA.lerpColors(A.accentC, B.accentC, e));

  hud.update(dt, p);
  composer.render(dt);

  /* if we're struggling, quietly drop resolution rather than frames */
  frames++;
  if (rawDt > 1 / 38 && rawDt < 0.25) slow++;
  if (frames >= 120) {
    if (slow > 70 && quality > 0.6) {
      quality = Math.max(0.6, quality - 0.15);
      resize();
    }
    frames = 0;
    slow = 0;
  }
}
requestAnimationFrame(frame);

// handy for poking around in the console
window.dopamine = {
  ctx,
  zones,
  hud,
  audio,
  goto: (i) => window.scrollTo(0, i * seg),
  // advance the world n frames by hand (useful when the tab is throttled)
  step: (n = 60) => {
    for (let k = 0; k < n; k++) tick(performance.now(), 1 / 60);
  },
};
