import * as THREE from 'three';
import { candyColors, clamp, damp, pick, rand, raySphere, Spring, TAU } from '../util.js';

const R = 4.0; // ring radius
const TUBE = 1.9;

const GLAZE = /* glsl */ `
float glazeMask(vec2 uv){
  float th = uv.x * 6.28318;
  float edge = -0.08 + 0.17 * sin(th * 5.0) + 0.09 * sin(th * 11.0 + 1.7) + 0.05 * sin(th * 23.0 + 0.4);
  return smoothstep(edge - 0.035, edge + 0.035, sin(uv.y * 6.28318));
}`;

// Dough + dripping glaze in one physically-lit material: the icing is glossy and clear-coated,
// the dough is matte, and the icing is puffed out a little so it reads as a layer.
function donutMaterial(glaze, dough = '#e9a55a') {
  const uniforms = { uGlaze: { value: new THREE.Color(glaze) }, uDough: { value: new THREE.Color(dough) } };
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.2 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLAZE}\nvarying vec2 vDUv;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDUv = uv;
        transformed += normal * glazeMask(uv) * 0.07;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLAZE}\nuniform vec3 uGlaze, uDough;\nvarying vec2 vDUv;`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float gm = glazeMask(vDUv);
        float bake = smoothstep(0.75, 0.0, abs(sin(vDUv.y * 6.28318)));
        vec3 doughCol = mix(uDough * 0.72, uDough * 1.12, bake);
        diffuseColor.rgb = mix(doughCol, uGlaze, gm);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.78, 0.14, gm);`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= gm;
        #endif`
      );
  };
  mat.customProgramCacheKey = () => 'donut';
  return mat;
}

// Zone 4 — YUM. A giant glazed donut that works like a prize wheel: grab it and fling it.
// It ticks up the scale as it spins and sheds sprinkles when it's really moving,
// while a whole galaxy of sprinkles orbits behind.
export function createDonut(ctx) {
  const group = new THREE.Group();

  /* -------------------------------- the donut -------------------------------- */
  const donut = new THREE.Group();
  const tilt = new THREE.Group(); // tilt back so we see the dough rim
  tilt.rotation.x = -0.42;
  tilt.rotation.y = 0.18;
  tilt.add(donut);
  group.add(tilt);

  const torusGeo = new THREE.TorusGeometry(R, TUBE, 64, 160);
  donut.add(new THREE.Mesh(torusGeo, donutMaterial('#ff5fb0')));

  const capsule = new THREE.CapsuleGeometry(0.075, 0.3, 4, 10);
  const sprinkleMat = new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.8, envMapIntensity: 1.2 });
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const axis = new THREE.Vector3();
  const n = new THREE.Vector3();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();

  // scatter sprinkles across the icing, lying flat on the surface
  const ON = 300;
  const onDonut = new THREE.InstancedMesh(capsule, sprinkleMat, ON);
  for (let i = 0; i < ON; i++) {
    const th = rand(TAU);
    const ph = rand(0.42, Math.PI - 0.42);
    n.set(Math.cos(ph) * Math.cos(th), Math.cos(ph) * Math.sin(th), Math.sin(ph));
    pos.set((R + TUBE * Math.cos(ph)) * Math.cos(th), (R + TUBE * Math.cos(ph)) * Math.sin(th), TUBE * Math.sin(ph));
    pos.addScaledVector(n, 0.13);
    t1.set(-Math.sin(th), Math.cos(th), 0);
    t2.crossVectors(n, t1);
    const a = rand(TAU);
    axis.copy(t1).multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a)).normalize();
    q.setFromUnitVectors(up, axis);
    const s = rand(0.9, 1.5);
    m4.compose(pos, q, scl.set(s, s, s));
    onDonut.setMatrixAt(i, m4);
    onDonut.setColorAt(i, pick(candyColors));
  }
  donut.add(onDonut);

  /* ----------------------------- mini donut moons ----------------------------- */
  const miniGeo = new THREE.TorusGeometry(0.9, 0.48, 28, 64);
  const minis = [];
  ['#7b4a2b', '#b9f2e4', '#fff3c4', '#c9a3ff', '#ff8a5c'].forEach((glaze, i) => {
    const mesh = new THREE.Mesh(miniGeo, donutMaterial(glaze));
    group.add(mesh);
    minis.push({ mesh, radius: rand(8.5, 11.5), speed: rand(0.14, 0.26) * (i % 2 ? -1 : 1), phase: (i / 5) * TAU, spin: rand(0.4, 1.2) });
  });

  /* ------------------------------ sprinkle galaxy ------------------------------ */
  const G = ctx.mobile ? 600 : 1500;
  const galaxy = new THREE.InstancedMesh(capsule, sprinkleMat, G);
  galaxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  galaxy.frustumCulled = false;
  const ring = new THREE.Group();
  ring.rotation.x = 1.15;
  ring.rotation.z = 0.25;
  ring.add(galaxy);
  group.add(ring);
  const gal = [];
  for (let i = 0; i < G; i++) {
    const r = 8.5 + Math.pow(Math.random(), 1.4) * 14;
    gal.push({
      r,
      a: rand(TAU),
      y: (Math.random() + Math.random() - 1) * (0.6 + r * 0.07),
      w: 0.34 * Math.pow(9 / r, 1.5),
      axis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
      spin: rand(0.6, 3),
      s: rand(1.2, 2.6),
    });
    galaxy.setColorAt(i, pick(candyColors));
  }

  /* -------------------------------- interaction -------------------------------- */
  const bounce = new Spring(130, 7, 0);
  const center = new THREE.Vector3();
  const wp = new THREE.Vector3();
  const sc = new THREE.Vector3();
  let spin = 0.5; // rad/s
  let angle = 0;
  let lastTick = 0;
  let grabbed = false;
  let downTravel = 0;
  let over = false;
  let fling = 0;
  const TICK = TAU / 16;

  function fit() {
    group.scale.setScalar(Math.min(0.84, ctx.viewW / 17));
    group.position.x = ctx.aspect > 1.2 ? ctx.viewW * 0.12 : 0;
    group.position.y = ctx.aspect > 1.2 ? 0.3 : 1.8;
  }
  fit();

  function sprinkleBurst(count, speed) {
    for (let i = 0; i < count; i++) {
      const th = rand(TAU);
      pos.set(Math.cos(th) * (R + TUBE * 0.4), Math.sin(th) * (R + TUBE * 0.4), TUBE * 0.8);
      donut.localToWorld(pos);
      // fling tangentially, like mud off a wheel
      t1.set(-Math.sin(th), Math.cos(th), 0.5).multiplyScalar(speed * rand(0.5, 1) * Math.sign(spin || 1));
      t1.applyQuaternion(donut.getWorldQuaternion(q));
      ctx.confetti.spawn(pos.x, pos.y, pos.z, t1.x, t1.y + 2, t1.z + 3, pick(candyColors), rand(0.5, 0.9), rand(1.6, 2.6));
    }
  }

  return {
    group,
    resize: fit,

    click() {
      if (!over) return false;
      grabbed = true;
      downTravel = 0;
      return true;
    },

    update(dt, t, focus) {
      const ptr = ctx.pointer;
      donut.getWorldPosition(center);
      const gs = group.scale.x;
      over = focus > 0.55 && ptr.active && raySphere(ctx.ray.origin, ctx.ray.direction, center, (R + TUBE) * gs) > 0;
      if (over) ctx.hot = true;

      // grab & fling: torque from the pointer's motion around the donut's centre on screen
      if (grabbed) {
        if (!ptr.down) {
          grabbed = false;
          if (downTravel < 0.03) {
            // that was a tap, not a drag — take a bite of joy
            bounce.kick(7);
            spin += (spin >= 0 ? 1 : -1) * 3;
            sprinkleBurst(40, 9);
            ctx.audio.boing(0.2, 0.9);
            ctx.audio.chime(0.4);
            ctx.score(40, donut.getWorldPosition(wp));
            ctx.shake(0.2);
          } else if (Math.abs(spin) > 9) {
            ctx.hud.toast('WHEEEE!');
            ctx.audio.whoosh(0.8);
          }
        } else {
          sc.copy(center).project(ctx.camera);
          const rx = (ptr.x - sc.x) * ctx.aspect;
          const ry = ptr.y - sc.y;
          const dx = ptr.dx * ctx.aspect;
          const dy = ptr.dy;
          downTravel += Math.hypot(dx, dy);
          const r2 = Math.max(0.02, rx * rx + ry * ry);
          const dA = (rx * dy - ry * dx) / r2; // signed angle swept this frame
          spin = damp(spin, clamp(dA / Math.max(dt, 0.004), -26, 26), 14, dt);
        }
      } else {
        // scrolling past gives it a nudge; friction eases it back to a lazy idle spin
        spin += ctx.velocity * 12 * dt;
        const idle = 0.5 * Math.sign(spin || 1);
        spin = damp(spin, idle, 0.55, dt);
      }
      spin = clamp(spin, -30, 30);
      angle += spin * dt;
      donut.rotation.z = angle;

      // prize-wheel ticks, pitched by speed
      const fast = Math.abs(spin);
      if (Math.abs(angle - lastTick) > TICK) {
        lastTick = angle;
        if (fast > 1.6 && focus > 0.5) {
          ctx.audio.tick(Math.min(14, Math.floor(fast * 0.7)), clamp(fast / 10, 0.4, 1));
          ctx.score(2 + Math.floor(fast / 4), fast > 6 ? donut.getWorldPosition(wp) : undefined);
        }
      }
      // centrifuge
      if (fast > 8 && focus > 0.5) {
        fling += dt * fast * 2.2;
        while (fling > 1) {
          fling -= 1;
          sprinkleBurst(1, fast * 0.7);
        }
        ctx.fx.ca += 0.004 * (fast - 8);
      }

      const b = bounce.step(dt);
      const beat = 1 + 0.025 * ctx.beat.pulse * ctx.motion;
      donut.scale.set((1 + b * 0.12) * beat, (1 + b * 0.12) * beat, 1 - b * 0.18);
      tilt.position.y = Math.sin(t * 0.9) * 0.25;
      tilt.rotation.y = 0.18 + Math.sin(t * 0.5) * 0.12 + ptr.sx * 0.2;
      tilt.rotation.x = -0.42 - ptr.sy * 0.15;

      for (const m of minis) {
        const a = t * m.speed + m.phase;
        const tall = ctx.aspect < 1;
        m.mesh.position.set(Math.cos(a) * m.radius * (tall ? 0.6 : 1), Math.sin(a * 1.4 + m.phase) * (tall ? 8 : 3.2), Math.sin(a) * m.radius * 0.55 - 1.5);
        m.mesh.rotation.x += m.spin * dt;
        m.mesh.rotation.y += m.spin * 0.7 * dt;
      }

      // the galaxy turns faster when the donut does
      const drive = 1 + fast * 0.12;
      for (let i = 0; i < G; i++) {
        const s = gal[i];
        s.a += s.w * drive * dt;
        pos.set(Math.cos(s.a) * s.r, s.y, Math.sin(s.a) * s.r);
        q.setFromAxisAngle(s.axis, t * s.spin + i);
        m4.compose(pos, q, scl.set(s.s, s.s, s.s));
        galaxy.setMatrixAt(i, m4);
      }
      galaxy.instanceMatrix.needsUpdate = true;
    },
  };
}
