import * as THREE from 'three';
import { candyColors, pick, rand, randDir, TAU } from './util.js';

/* -------------------------------------------------------------------------- */
/*  Environment: a tiny studio of coloured light panels, baked into a PMREM.   */
/*  This is what makes everything look like wet candy.                         */
/* -------------------------------------------------------------------------- */

export function createEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(60, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vP;
        void main(){
          float h = normalize(vP).y * 0.5 + 0.5;
          vec3 bottom = vec3(0.16, 0.05, 0.42);
          vec3 mid = vec3(0.95, 0.30, 0.62);
          vec3 top = vec3(0.55, 0.80, 1.0);
          vec3 c = mix(bottom, mid, smoothstep(0.0, 0.55, h));
          c = mix(c, top, smoothstep(0.5, 1.0, h));
          gl_FragColor = vec4(c * 0.85, 1.0);
        }`,
    })
  );
  s.add(sky);

  const panel = (color, intensity, pos, size) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(size, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) })
    );
    m.position.set(...pos);
    s.add(m);
  };
  panel('#ffffff', 9, [10, 30, 18], 12); // big soft key
  panel('#ff4fb0', 6, [-34, 6, 10], 12); // pink rim
  panel('#3fe0ff', 6, [34, -2, 6], 11); // cyan rim
  panel('#ffd24a', 5, [0, -30, 14], 12); // warm bounce
  panel('#b06bff', 4, [0, 10, -36], 14); // violet back
  // little hot dots → sparkly pin highlights
  for (let i = 0; i < 14; i++) {
    const d = randDir().multiplyScalar(40);
    panel('#ffffff', 26, [d.x, Math.abs(d.y) * 0.8 + 4, d.z], 1.2);
  }

  const tex = pmrem.fromScene(s, 0.035).texture;
  pmrem.dispose();
  s.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return tex;
}

/* -------------------------------------------------------------------------- */
/*  Background: a living mesh gradient. Four colour blobs drift and blend.     */
/* -------------------------------------------------------------------------- */

export function createBackground() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const uniforms = {
    uC: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uPulse: { value: 0 },
    uPointer: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform vec3 uC[4];
      uniform float uTime, uAspect, uPulse;
      uniform vec2 uPointer;
      varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        float t = uTime * 0.13;
        p += 0.07 * vec2(sin(p.y * 4.0 + t * 3.0), cos(p.x * 3.4 - t * 2.3));
        vec2 b0 = vec2(sin(t * 1.3) * 0.62, cos(t * 0.9) * 0.42);
        vec2 b1 = vec2(cos(t * 0.7 + 2.0) * 0.75, sin(t * 1.1 + 1.0) * 0.46);
        vec2 b2 = vec2(sin(t * 0.5 + 4.0) * 0.66, cos(t * 1.4 + 3.0) * 0.5);
        vec2 b3 = uPointer * vec2(uAspect, 1.0) * 0.32 + vec2(cos(t * 1.9) * 0.22, sin(t * 1.7) * 0.22);
        float w0 = 1.0 / pow(dot(p - b0, p - b0) + 0.06, 1.6);
        float w1 = 1.0 / pow(dot(p - b1, p - b1) + 0.06, 1.6);
        float w2 = 1.0 / pow(dot(p - b2, p - b2) + 0.06, 1.6);
        float w3 = 1.0 / pow(dot(p - b3, p - b3) + 0.06, 1.6);
        vec3 col = (uC[0] * w0 + uC[1] * w1 + uC[2] * w2 + uC[3] * w3) / (w0 + w1 + w2 + w3);
        col *= 1.0 + uPulse * 0.05;
        col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.012; // dither away banding
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, uniforms };
}

/* -------------------------------------------------------------------------- */
/*  Sparks: one pooled, additive point cloud for every glint in the world.     */
/* -------------------------------------------------------------------------- */

export class Sparks {
  constructor(max = 9000) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3).fill(1e5);
    this.col = new Float32Array(max * 3);
    this.data = new Float32Array(max * 2); // size, life 0..1
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.alive = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aData', new THREE.BufferAttribute(this.data, 2).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 1000 }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `
        attribute vec3 aColor;
        attribute vec2 aData;
        uniform float uScale, uTime;
        varying vec3 vColor;
        varying float vLife;
        void main(){
          vColor = aColor;
          vLife = aData.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.75 + 0.25 * sin(uTime * 28.0 + position.x * 13.0 + position.y * 7.0);
          gl_PointSize = aData.x * uScale * (0.25 + 0.75 * smoothstep(0.0, 0.35, vLife)) * tw / max(0.1, -mv.z);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vLife;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float glow = smoothstep(0.5, 0.0, d);
          glow *= glow;
          float core = smoothstep(0.14, 0.0, d);
          float fade = smoothstep(0.0, 0.25, vLife);
          gl_FragColor = vec4(vColor * (glow * 1.4 + core * 2.6), glow * fade);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.geo = geo;
  }

  emit(x, y, z, vx, vy, vz, color, size = 0.2, life = 1, grav = 0, drag = 1) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    if (this.life[i] <= 0) this.alive++;
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.col[i3] = color.r;
    this.col[i3 + 1] = color.g;
    this.col[i3 + 2] = color.b;
    this.data[i * 2] = size;
    this.data[i * 2 + 1] = 1;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
  }

  burst(p, { count = 20, colors = candyColors, speed = 6, size = 0.2, life = 0.9, grav = 4, drag = 2.2 } = {}) {
    const d = _d;
    for (let i = 0; i < count; i++) {
      randDir(d).multiplyScalar(speed * rand(0.35, 1));
      const c = Array.isArray(colors) ? pick(colors) : colors;
      this.emit(p.x, p.y, p.z, d.x, d.y, d.z, c, size * rand(0.6, 1.3), life * rand(0.6, 1.2), grav, drag);
    }
  }

  update(dt, t) {
    this.uniforms.uTime.value = t;
    if (this.alive <= 0) return;
    const { pos, vel, life, maxLife, grav, drag, data } = this;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const i3 = i * 3;
      if (life[i] <= 0) {
        pos[i3] = pos[i3 + 1] = pos[i3 + 2] = 1e5;
        data[i * 2 + 1] = 0;
        continue;
      }
      alive++;
      const k = Math.max(0, 1 - drag[i] * dt);
      vel[i3] *= k;
      vel[i3 + 1] = vel[i3 + 1] * k - grav[i] * dt;
      vel[i3 + 2] *= k;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      data[i * 2 + 1] = life[i] / maxLife[i];
    }
    this.alive = alive;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aData.needsUpdate = true;
  }
}
const _d = new THREE.Vector3();

/* -------------------------------------------------------------------------- */
/*  Confetti: pooled, tumbling, shiny paper.                                   */
/* -------------------------------------------------------------------------- */

export class Confetti {
  constructor(max = 2400) {
    this.max = max;
    this.cursor = 0;
    this.active = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.r = new Float32Array(max * 3);
    this.w = new Float32Array(max * 3);
    this.s = new Float32Array(max);
    this.life = new Float32Array(max);
    this.phase = new Float32Array(max);
    const geo = new THREE.PlaneGeometry(0.26, 0.15);
    const mat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 0.3,
      metalness: 0.35,
      envMapIntensity: 1.5,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, white);
    }
  }

  spawn(x, y, z, vx, vy, vz, color, scale = 1, life = 3) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    const i3 = i * 3;
    this.p[i3] = x;
    this.p[i3 + 1] = y;
    this.p[i3 + 2] = z;
    this.v[i3] = vx;
    this.v[i3 + 1] = vy;
    this.v[i3 + 2] = vz;
    this.r[i3] = rand(TAU);
    this.r[i3 + 1] = rand(TAU);
    this.r[i3 + 2] = rand(TAU);
    this.w[i3] = rand(-9, 9);
    this.w[i3 + 1] = rand(-9, 9);
    this.w[i3 + 2] = rand(-5, 5);
    this.s[i] = scale;
    this.life[i] = life;
    this.phase[i] = rand(TAU);
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor.needsUpdate = true;
    this.active = Math.max(this.active, 1);
  }

  burst(p, { count = 24, colors = candyColors, speed = 8, up = 3, scale = 1, life = 2.6 } = {}) {
    for (let i = 0; i < count; i++) {
      randDir(_d).multiplyScalar(speed * rand(0.3, 1));
      const c = Array.isArray(colors) ? pick(colors) : colors;
      this.spawn(p.x, p.y, p.z, _d.x, _d.y + up, _d.z, c, scale * rand(0.7, 1.5), life * rand(0.7, 1.2));
    }
  }

  // Party cannon: a cone of paper fired along `dir`.
  cannon(p, dir, { count = 120, speed = 22, spread = 0.35, scale = 1.2 } = {}) {
    for (let i = 0; i < count; i++) {
      randDir(_d).multiplyScalar(spread).add(dir).normalize().multiplyScalar(speed * rand(0.45, 1));
      this.spawn(p.x, p.y, p.z, _d.x, _d.y, _d.z, pick(candyColors), scale * rand(0.7, 1.6), rand(2.6, 4.2));
    }
  }

  update(dt, t) {
    if (!this.active) return;
    const { p, v, r, w, s, life, phase } = this;
    let any = 0;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const i3 = i * 3;
      if (life[i] <= 0) {
        _m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, _m);
        any = 1;
        continue;
      }
      any = 1;
      // heavy air drag + flutter: paper, not pebbles
      const k = Math.max(0, 1 - 2.4 * dt);
      v[i3] = v[i3] * k + Math.sin(t * 3.1 + phase[i]) * 2.2 * dt;
      v[i3 + 1] = v[i3 + 1] * k - 7.5 * dt;
      v[i3 + 2] = v[i3 + 2] * k + Math.cos(t * 2.7 + phase[i]) * 2.2 * dt;
      p[i3] += v[i3] * dt;
      p[i3 + 1] += v[i3 + 1] * dt;
      p[i3 + 2] += v[i3 + 2] * dt;
      r[i3] += w[i3] * dt;
      r[i3 + 1] += w[i3 + 1] * dt;
      r[i3 + 2] += w[i3 + 2] * dt;
      const sc = s[i] * Math.min(1, life[i] * 3);
      _e.set(r[i3], r[i3 + 1], r[i3 + 2]);
      _q.setFromEuler(_e);
      _pos.set(p[i3], p[i3 + 1], p[i3 + 2]);
      _scl.set(sc, sc, sc);
      _m.compose(_pos, _q, _scl);
      this.mesh.setMatrixAt(i, _m);
    }
    this.active = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();

/* -------------------------------------------------------------------------- */
/*  Dust: twinkling motes that wrap around the camera, so travel has parallax. */
/* -------------------------------------------------------------------------- */

export function createDust(count = 700) {
  const size = new THREE.Vector3(44, 28, 70);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = Math.random() * size.x;
    pos[i * 3 + 1] = Math.random() * size.y;
    pos[i * 3 + 2] = Math.random() * size.z;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = {
    uCam: { value: new THREE.Vector3() },
    uSize: { value: size },
    uTime: { value: 0 },
    uScale: { value: 1000 },
    uColor: { value: new THREE.Color('#ffffff') },
    uStretch: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: `
      attribute float aSeed;
      uniform vec3 uCam, uSize;
      uniform float uTime, uScale;
      varying float vA;
      void main(){
        vec3 p = position;
        p.y += uTime * (0.25 + aSeed * 0.5);
        p.x += sin(uTime * 0.4 + aSeed * 40.0) * 0.6;
        p = mod(p - uCam + uSize * 0.5, uSize) - uSize * 0.5 + uCam;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.5 + 0.5 * sin(uTime * (2.0 + aSeed * 4.0) + aSeed * 60.0);
        float depth = -mv.z;
        vA = tw * smoothstep(34.0, 10.0, depth) * smoothstep(0.5, 3.0, depth);
        gl_PointSize = (0.05 + aSeed * 0.11) * uScale / max(0.1, depth);
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * 1.6, a * a * vA);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 9;
  return { points, uniforms };
}

/* -------------------------------------------------------------------------- */
/*  Final pass: speed-reactive chromatic fringe, vignette, soft flash.         */
/* -------------------------------------------------------------------------- */

export const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uCA: { value: 0 },
    uVignette: { value: 0.5 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#ffffff') },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uCA, uVignette, uFlash;
    uniform vec3 uFlashColor;
    varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5;
      float d = length(c);
      vec2 off = c * d * uCA;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + off).b;
      col *= mix(1.0, smoothstep(0.95, 0.25, d), uVignette);
      col += uFlashColor * uFlash;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
