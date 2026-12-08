import * as THREE from 'three';
import { damp, rand, raySphere, Spring, TAU } from '../util.js';

// Ashima / Ian McEwan simplex noise
const NOISE = /* glsl */ `
vec3 jmod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 jmod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 jpermute(vec4 x){ return jmod289(((x * 34.0) + 1.0) * x); }
vec4 jtaylor(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float jnoise(vec3 v){
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = jmod289(i);
  vec4 p = jpermute(jpermute(jpermute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = jtaylor(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}`;

// A physically-lit material whose vertices wobble with noise, dent under a finger
// and ripple when slapped — with normals rebuilt so the gloss stays honest.
function jellyMaterial(a, b, c, seed) {
  const uniforms = {
    uTime: { value: 0 },
    uAmp: { value: 0.16 },
    uPokeDir: { value: new THREE.Vector3(0, 0, 1) },
    uPoke: { value: 0 },
    uRipple: { value: 0 },
    uSeed: { value: seed },
    uA: { value: new THREE.Color(a) },
    uB: { value: new THREE.Color(b) },
    uC: { value: new THREE.Color(c) },
  };
  const mat = new THREE.MeshPhysicalMaterial({
    roughness: 0.07,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    iridescence: 1,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [180, 620],
    envMapIntensity: 1.5,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${NOISE}
        uniform float uTime, uAmp, uPoke, uRipple, uSeed;
        uniform vec3 uPokeDir;
        varying vec3 vJDir;
        varying float vJN;
        vec3 jellyPos(vec3 dir){
          float n = jnoise(dir * 1.25 + vec3(0.0, uTime * 0.32, uSeed));
          float n2 = jnoise(dir * 2.8 - vec3(uTime * 0.45, 0.0, uSeed));
          float r = 1.0 + uAmp * n + uAmp * 0.22 * n2;
          float ang = acos(clamp(dot(dir, uPokeDir), -1.0, 1.0));
          r -= uPoke * exp(-ang * ang / 0.14);
          r += uRipple * 0.07 * sin(ang * 13.0 - uTime * 17.0) * exp(-ang * 1.1);
          return dir * r;
        }`
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 jDir = normalize(position);
        vec3 jP0 = jellyPos(jDir);
        vec3 jT1 = normalize(cross(jDir, abs(jDir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 jT2 = cross(jDir, jT1);
        vec3 jP1 = jellyPos(normalize(jDir + jT1 * 0.012));
        vec3 jP2 = jellyPos(normalize(jDir + jT2 * 0.012));
        vec3 objectNormal = normalize(cross(jP1 - jP0, jP2 - jP0));
        if (dot(objectNormal, jDir) < 0.0) objectNormal = -objectNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 transformed = jP0;
        vJDir = jDir;
        vJN = jnoise(jDir * 1.5 + vec3(uTime * 0.18, uSeed, 0.0));`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform vec3 uA, uB, uC;
        uniform float uTime;
        varying vec3 vJDir;
        varying float vJN;`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float jm = smoothstep(-0.7, 0.7, vJN + vJDir.y * 0.55);
        float jm2 = smoothstep(0.15, 0.9, sin(vJDir.x * 2.4 + vJN * 2.2 + uTime * 0.4) * 0.5 + 0.5);
        diffuseColor.rgb = mix(mix(uA, uB, jm), uC, jm2 * 0.75);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        float jRim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 2.4);
        totalEmissiveRadiance += mix(uB, uC, jm) * jRim * 0.5;`
      );
  };
  mat.customProgramCacheKey = () => 'jelly';
  return { mat, uniforms };
}

const TRIADS = [
  ['#19d3ff', '#3d5afe', '#9dff3c'],
  ['#9b5cff', '#ff2e93', '#19d3ff'],
  ['#ffd60a', '#ff7a1a', '#ff2e93'],
  ['#2df5c0', '#19d3ff', '#ffd60a'],
  ['#ff2e93', '#9b5cff', '#ffd60a'],
  ['#9dff3c', '#2df5c0', '#3d5afe'],
  ['#ff7a1a', '#ff2e93', '#9b5cff'],
];

// Zone 2 — SQUISH. One enormous wobbling jelly and its little moons.
// It dents under the cursor, purrs when stroked and ripples when slapped.
export function createJelly(ctx) {
  const group = new THREE.Group();
  const blobs = [];
  const bigGeo = new THREE.SphereGeometry(1, ctx.mobile ? 120 : 200, ctx.mobile ? 90 : 150);
  const smallGeo = new THREE.SphereGeometry(1, 72, 54);

  const add = (r, triad, orbit) => {
    const { mat, uniforms } = jellyMaterial(...triad, rand(100));
    const mesh = new THREE.Mesh(orbit ? smallGeo : bigGeo, mat);
    group.add(mesh);
    blobs.push({
      mesh,
      uniforms,
      r,
      orbit,
      poke: new Spring(140, 10, 0),
      squash: new Spring(110, 5.5, 0),
      ripple: 0,
      dir: new THREE.Vector3(0, 0, 1),
    });
  };
  add(4.3, ['#ff2e93', '#ff7a1a', '#ffd60a'], null);
  const moons = ctx.mobile ? 5 : 8;
  for (let i = 0; i < moons; i++) {
    add(rand(0.55, 1.35), TRIADS[i % TRIADS.length], {
      radius: rand(7.5, 12.5),
      speed: rand(0.12, 0.3) * (i % 2 ? 1 : -1),
      phase: (i / moons) * TAU + rand(0.5),
      tilt: rand(1.2, 3),
    });
  }

  const center = new THREE.Vector3();
  const hit = new THREE.Vector3();
  const wp = new THREE.Vector3();
  let hovered = null;
  let stroke = 0;
  let lastBeat = -1;

  function fit() {
    group.scale.setScalar(Math.min(1, ctx.viewW / 15));
    group.position.x = ctx.aspect > 1.2 ? ctx.viewW * 0.12 : 0;
    group.position.y = ctx.aspect > 1.2 ? 0 : 1.6;
  }
  fit();

  function slap(b, strength) {
    b.squash.kick(strength);
    b.ripple = 1;
    b.mesh.getWorldPosition(wp);
    const cols = [b.uniforms.uA.value, b.uniforms.uB.value, b.uniforms.uC.value];
    ctx.audio.boing(1 - Math.min(1, b.r / 4.3), 1);
    ctx.sparks.burst(hit, { count: 46, colors: cols, speed: 11, size: 0.3, life: 1.1, grav: 9, drag: 1.2 });
    ctx.score(b.orbit ? 20 : 30, hit);
    ctx.shake(b.orbit ? 0.08 : 0.25);
  }

  return {
    group,
    resize: fit,

    click() {
      if (hovered) {
        slap(hovered, hovered.orbit ? 7 : 9);
        return true;
      }
      // missed? everything shivers anyway
      for (const b of blobs) b.squash.kick(rand(1.5, 3));
      return false;
    },

    update(dt, t, focus) {
      const ptr = ctx.pointer;
      const gs = group.scale.x;

      // bounce on the beat
      if (ctx.beat.index !== lastBeat) {
        lastBeat = ctx.beat.index;
        if (focus > 0.2) for (const b of blobs) b.squash.kick((b.orbit ? 1.6 : 0.9) * ctx.motion);
      }

      // which blob is under the finger?
      let best = null;
      let bestT = 1e9;
      for (const b of blobs) {
        if (b.orbit) {
          const o = b.orbit;
          const a = t * o.speed + o.phase;
          // on tall screens the orbits squeeze in and stretch up so the moons stay in frame
          const tall = ctx.aspect < 1;
          b.mesh.position.set(Math.cos(a) * o.radius * (tall ? 0.55 : 1), Math.sin(a * 1.3 + o.phase) * o.tilt * (tall ? 2.6 : 1), Math.sin(a) * o.radius * 0.5 - 2);
        } else {
          b.mesh.rotation.y = t * 0.12;
        }
        if (focus > 0.55 && ptr.active) {
          b.mesh.getWorldPosition(center);
          const d = raySphere(ctx.ray.origin, ctx.ray.direction, center, b.r * gs * 1.02);
          if (d > 0 && d < bestT) {
            bestT = d;
            best = b;
          }
        }
      }
      if (best) {
        hit.copy(ctx.ray.direction).multiplyScalar(bestT).add(ctx.ray.origin);
        wp.copy(hit);
        best.mesh.worldToLocal(wp).normalize();
        if (best !== hovered) {
          best.dir.copy(wp);
          best.squash.kick(best.orbit ? 3 : 1.6);
          ctx.audio.boing(1 - Math.min(1, best.r / 4.3), 0.45);
          ctx.score(5, hit);
        } else {
          best.dir.lerp(wp, 1 - Math.exp(-18 * dt)).normalize();
        }
        // stroking it makes it sing
        stroke += ptr.speed;
        if (stroke > 0.16) {
          stroke = 0;
          ctx.audio.note(2 + ((Math.random() * 8) | 0), 0.28);
          ctx.sparks.burst(hit, { count: 4, colors: [best.uniforms.uC.value], speed: 3, size: 0.18, life: 0.6, grav: 0 });
          ctx.score(3, hit);
        }
        ctx.hot = true;
      }
      hovered = best;

      const pulse = ctx.beat.pulse * ctx.motion;
      for (const b of blobs) {
        b.poke.target = b === hovered ? (b.orbit ? 0.3 : 0.2) : 0;
        const u = b.uniforms;
        u.uTime.value = t;
        u.uPoke.value = b.poke.step(dt);
        u.uPokeDir.value.copy(b.dir);
        b.ripple = damp(b.ripple, 0, 2.2, dt);
        u.uRipple.value = b.ripple;
        u.uAmp.value = (b.orbit ? 0.12 : 0.17) + 0.04 * pulse;
        const s = THREE.MathUtils.clamp(b.squash.step(dt), -1.5, 1.5);
        b.mesh.scale.set(b.r * (1 - s * 0.1), b.r * (1 + s * 0.2), b.r * (1 - s * 0.1));
      }
    },
  };
}
