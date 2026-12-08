import * as THREE from 'three';
import { clamp, damp, rand, TAU } from '../util.js';

const NEAR = 20; // local z where rings are born behind the camera
const SPACING = 3.1;

// Zone 3 — WHOOSH. A twisting neon hex tunnel that never ends. The far end steers toward the
// cursor, scroll speed stretches everything, and a click fires a shockwave down the pipe.
export function createTunnel(ctx) {
  const group = new THREE.Group();
  const RINGS = 28;
  const LENGTH = RINGS * SPACING;

  // hexagonal hoops
  const ringGeo = new THREE.TorusGeometry(1, 0.02, 6, 6);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, RINGS);
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rings.frustumCulled = false;
  group.add(rings);

  // thin inner circles, counter-rotating
  const haloGeo = new THREE.TorusGeometry(1, 0.008, 4, 72);
  const halos = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), RINGS);
  halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  halos.frustumCulled = false;
  group.add(halos);

  // speed streaks
  const STREAKS = ctx.mobile ? 160 : 340;
  const streakMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.022, 0.022, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    STREAKS
  );
  streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  streakMesh.frustumCulled = false;
  group.add(streakMesh);
  const streaks = [];
  const c = new THREE.Color();
  for (let i = 0; i < STREAKS; i++) {
    streaks.push({ a: rand(TAU), r: rand(1.7, 5.2), z: rand(-LENGTH + NEAR, NEAR), k: rand(0.6, 1.6) });
    c.setHSL(Math.random(), 1, 0.7).multiplyScalar(1.25);
    streakMesh.setColorAt(i, c);
  }
  for (let i = 0; i < RINGS; i++) {
    rings.setColorAt(i, c);
    halos.setColorAt(i, c);
  }

  // the light at the end
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uColor: { value: new THREE.Color() }, uPower: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uPower; varying vec2 vUv;
        void main(){
          float d = length(vUv - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.2);
          gl_FragColor = vec4(uColor * a * uPower, a);
        }`,
    })
  );
  glow.scale.setScalar(15);
  group.add(glow);

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  let travel = 0;
  let speed = 18;
  let boost = 0;
  let shock = -1; // distance the shockwave has travelled, <0 = none
  let steerX = 0;
  let steerY = 0;

  // where the tunnel's centre line sits at depth d (0 at the camera)
  const bendX = (d, t) => Math.sin(d * 0.045 + t * 0.5) * d * 0.045 + steerX * d * 0.09;
  const bendY = (d, t) => Math.cos(d * 0.038 + t * 0.37) * d * 0.03 + steerY * d * 0.07;

  return {
    group,

    click() {
      shock = 0;
      boost = 1;
      ctx.audio.zap();
      ctx.shake(0.22);
      ctx.fx.flash = Math.max(ctx.fx.flash, 0.05);
      ctx.score(15, null);
      return true;
    },

    update(dt, t, focus) {
      const ptr = ctx.pointer;
      const pulse = ctx.beat.pulse * ctx.motion;
      steerX = damp(steerX, ptr.x, 3, dt);
      steerY = damp(steerY, ptr.y, 3, dt);
      boost = damp(boost, 0, 1.6, dt);
      const target = 18 + Math.abs(ctx.velocity) * 70 + boost * 60;
      speed = damp(speed, target, 4, dt);
      travel += speed * dt;
      if (shock >= 0) {
        shock += 85 * dt;
        if (shock > LENGTH + 20) shock = -1;
      }

      const camLocalZ = ctx.camera.position.z - group.position.z;

      for (let i = 0; i < RINGS; i++) {
        // rings stream toward the camera and wrap
        const z = NEAR - ((((i * SPACING - travel) % LENGTH) + LENGTH) % LENGTH);
        const d = Math.max(0, camLocalZ - z);
        const wave = Math.sin(d * 0.22 - t * 2.2);
        let s = 5.4 + wave * 0.5 + pulse * 0.5 * Math.exp(-d * 0.03);
        let hot = 0;
        if (shock >= 0) {
          hot = Math.exp(-Math.pow((d - shock) / 5, 2));
          s += hot * 1.8;
        }
        pos.set(bendX(d, t), bendY(d, t), z);
        q.setFromAxisAngle(zAxis, z * 0.085 + t * 0.25);
        scl.set(s, s, 6);
        m4.compose(pos, q, scl);
        rings.setMatrixAt(i, m4);
        c.setHSL((z * 0.011 + t * 0.07 + 100) % 1, 1, 0.56 + hot * 0.3).multiplyScalar(1.15 + pulse * 0.5 + hot * 3);
        rings.setColorAt(i, c);

        q.setFromAxisAngle(zAxis, -z * 0.05 - t * 0.4);
        const hs = s * (0.74 + 0.05 * Math.sin(t * 1.7 + i));
        scl.set(hs, hs, 1);
        m4.compose(pos, q, scl);
        halos.setMatrixAt(i, m4);
        c.setHSL((z * 0.011 + t * 0.07 + 100.5) % 1, 1, 0.66).multiplyScalar(0.8 + hot * 2.5);
        halos.setColorAt(i, c);
      }
      rings.instanceMatrix.needsUpdate = true;
      rings.instanceColor.needsUpdate = true;
      halos.instanceMatrix.needsUpdate = true;
      halos.instanceColor.needsUpdate = true;

      const stretch = 1 + speed * 0.16;
      for (let i = 0; i < STREAKS; i++) {
        const st = streaks[i];
        st.z += speed * st.k * 1.7 * dt;
        if (st.z > NEAR) {
          st.z -= LENGTH;
          st.a = rand(TAU);
          st.r = rand(1.7, 5.2);
        }
        const d = Math.max(0, camLocalZ - st.z);
        pos.set(bendX(d, t) + Math.cos(st.a) * st.r, bendY(d, t) + Math.sin(st.a) * st.r, st.z);
        scl.set(1, 1, stretch * st.k);
        m4.compose(pos, q.identity(), scl);
        streakMesh.setMatrixAt(i, m4);
      }
      streakMesh.instanceMatrix.needsUpdate = true;

      const far = LENGTH - NEAR + 6;
      glow.position.set(bendX(far + camLocalZ, t), bendY(far + camLocalZ, t), -far);
      glow.material.uniforms.uColor.value.setHSL((t * 0.07 + 0.55) % 1, 0.9, 0.6);
      glow.material.uniforms.uPower.value = 0.55 + pulse * 0.25 + boost * 0.8;

      // hand the camera some drama
      const rush = clamp((speed - 18) / 80, 0, 1);
      ctx.fx.fovAdd += focus * (4 + rush * 22) * ctx.motion;
      ctx.fx.ca += focus * (0.012 + rush * 0.05);
      ctx.audio.setWind(focus > 0.05 ? focus * (0.25 + rush * 0.9) : 0);
    },

    // called when the zone goes out of range
    sleep() {
      ctx.audio.setWind(0);
    },
  };
}
