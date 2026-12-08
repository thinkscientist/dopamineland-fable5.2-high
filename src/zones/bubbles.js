import * as THREE from 'three';
import { candyColors, pick, rand, rayPointDistance, TAU } from '../util.js';

// Zone 1 — POP. A pit of glossy gumballs. Sweep the cursor through and they burst
// in an ever-rising scale; click for a chain reaction. They grow back.
export function createBubbles(ctx) {
  const group = new THREE.Group();
  const N = ctx.mobile ? 220 : 430;

  const mat = new THREE.MeshPhysicalMaterial({
    roughness: 0.1,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    iridescence: 0.9,
    iridescenceIOR: 1.7,
    envMapIntensity: 1.35,
  });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 28, 20), mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  group.add(mesh);

  const home = new Float32Array(N * 3);
  const pos = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const radius = new Float32Array(N);
  const scale = new Float32Array(N); // spring position
  const scaleV = new Float32Array(N);
  const dead = new Float32Array(N); // respawn countdown
  const phase = new Float32Array(N);
  const colors = [];

  for (let i = 0; i < N; i++) {
    const z = rand(-15, 5);
    const depth = 5 - z;
    home[i * 3] = rand(-1, 1) * (9 + depth * 0.95);
    home[i * 3 + 1] = rand(-1, 1) * (5.5 + depth * 0.5);
    home[i * 3 + 2] = z;
    pos.set(home.subarray(i * 3, i * 3 + 3), i * 3);
    // keep the ones nearest the camera small so they don't wall off the view
    radius[i] = 0.32 + Math.pow(Math.random(), 2.2) * (z > -2 ? 0.55 : 1.25);
    scale[i] = 1;
    phase[i] = rand(TAU);
    const c = pick(candyColors);
    colors.push(c);
    mesh.setColorAt(i, c);
  }

  const m4 = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const o = new THREE.Vector3();
  const tmp = { t: 0 };
  let combo = 0;
  let lastPop = -10;
  let now = 0;

  function pop(i, quiet) {
    p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    // shove the neighbours
    for (let j = 0; j < N; j++) {
      if (j === i || dead[j] > 0) continue;
      const dx = pos[j * 3] - p.x;
      const dy = pos[j * 3 + 1] - p.y;
      const dz = pos[j * 3 + 2] - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 16) {
        const f = (5 * (1 - d2 / 16)) / Math.sqrt(d2 + 0.01);
        vel[j * 3] += dx * f;
        vel[j * 3 + 1] += dy * f;
        vel[j * 3 + 2] += dz * f;
        scaleV[j] += 3;
      }
    }
    dead[i] = rand(2.2, 4.5);
    scale[i] = 0;
    scaleV[i] = 0;

    combo = now - lastPop < 0.9 ? combo + 1 : 0;
    lastPop = now;
    const r = radius[i];
    p.add(group.position); // → world
    ctx.confetti.burst(p, { count: Math.round(5 + r * 7), colors: [colors[i], candyColors[2]], speed: 5 + r * 4, up: 2, scale: 0.8 + r * 0.4 });
    ctx.sparks.burst(p, { count: 8, colors: [colors[i]], speed: 6, size: 0.2 + r * 0.1, life: 0.6 });
    if (!quiet) ctx.audio.pop(combo % 15, 0.7 + r * 0.25);
    ctx.score(10 + Math.min(combo, 40), p);
    if (combo === 12) ctx.hud.toast('COMBO!');
    else if (combo === 30) ctx.hud.toast('POP STAR!');
    else if (combo === 60) ctx.hud.toast('UNSTOPPABLE');
    else if (combo > 60 && combo % 50 === 0) ctx.hud.toast('STILL GOING?!');
  }

  return {
    group,

    click() {
      // chain reaction: everything near the cursor goes at once
      o.copy(ctx.ray.origin).sub(group.position);
      let n = 0;
      for (let i = 0; i < N && n < 14; i++) {
        if (dead[i] > 0) continue;
        p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        if (rayPointDistance(o, ctx.ray.direction, p, tmp) < radius[i] + 1.6 && tmp.t > 0) {
          pop(i, n > 2);
          n++;
        }
      }
      if (n > 3) ctx.shake(0.18);
      return n > 0;
    },

    update(dt, t, focus) {
      now = t;
      const ptr = ctx.pointer;
      const live = focus > 0.55 && ptr.active;
      o.copy(ctx.ray.origin).sub(group.position);
      const dir = ctx.ray.direction;
      const pulse = ctx.beat.pulse * ctx.motion;
      let nearest = -1;
      let nearestT = 1e9;

      for (let i = 0; i < N; i++) {
        const i3 = i * 3;
        if (dead[i] > 0) {
          dead[i] -= dt;
          if (dead[i] > 0) {
            m4.makeScale(0, 0, 0);
            mesh.setMatrixAt(i, m4);
            continue;
          }
          // welcome back
          pos[i3] = home[i3];
          pos[i3 + 1] = home[i3 + 1];
          pos[i3 + 2] = home[i3 + 2];
          vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
          scale[i] = 0;
          scaleV[i] = 6;
        }
        const r = radius[i];

        // drift around home on a lazy spring
        const hx = home[i3] + Math.sin(t * 0.5 + phase[i]) * 0.7;
        const hy = home[i3 + 1] + Math.cos(t * 0.4 + phase[i] * 1.3) * 0.9;
        let ax = (hx - pos[i3]) * 5 - vel[i3] * 2.6;
        let ay = (hy - pos[i3 + 1]) * 5 - vel[i3 + 1] * 2.6;
        let az = (home[i3 + 2] - pos[i3 + 2]) * 5 - vel[i3 + 2] * 2.6;

        if (live) {
          p.set(pos[i3], pos[i3 + 1], pos[i3 + 2]);
          const d = rayPointDistance(o, dir, p, tmp);
          if (tmp.t > 0) {
            if (d < r * 0.95) {
              if (tmp.t < nearestT) {
                nearestT = tmp.t;
                nearest = i;
              }
            } else if (d < r + 3) {
              // lean away from the cursor's line of sight
              const f = (26 * (1 - (d - r) / 3)) / d;
              ax += (p.x - (o.x + dir.x * tmp.t)) * f;
              ay += (p.y - (o.y + dir.y * tmp.t)) * f;
              az += (p.z - (o.z + dir.z * tmp.t)) * f;
            }
          }
        }

        vel[i3] += ax * dt;
        vel[i3 + 1] += ay * dt;
        vel[i3 + 2] += az * dt;
        pos[i3] += vel[i3] * dt;
        pos[i3 + 1] += vel[i3 + 1] * dt;
        pos[i3 + 2] += vel[i3 + 2] * dt;

        // jelly-spring the scale back to 1
        scaleV[i] += (-190 * (scale[i] - 1) - 9 * scaleV[i]) * dt;
        scale[i] += scaleV[i] * dt;
        const s = Math.max(0.01, scale[i]) * r * (1 + 0.05 * pulse * Math.sin(phase[i] * 3));
        m4.makeScale(s, s, s);
        m4.setPosition(pos[i3], pos[i3 + 1], pos[i3 + 2]);
        mesh.setMatrixAt(i, m4);
      }
      mesh.instanceMatrix.needsUpdate = true;

      if (nearest >= 0) {
        ctx.hot = true;
        if (ptr.speed > 0.002) pop(nearest);
      }
    },
  };
}
