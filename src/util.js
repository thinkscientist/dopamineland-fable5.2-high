import * as THREE from 'three';

// The candy box. Everything in the world is painted from these.
export const CANDY = ['#ff2e93', '#ff7a1a', '#ffd60a', '#9dff3c', '#2df5c0', '#19d3ff', '#3d5afe', '#9b5cff'];
export const candyColors = CANDY.map((c) => new THREE.Color(c));

export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randSign = () => (Math.random() < 0.5 ? -1 : 1);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export const TAU = Math.PI * 2;

// Damped spring toward `target`. Low damping = wobbly, which is the point.
export class Spring {
  constructor(k = 120, c = 10, x = 0) {
    this.k = k;
    this.c = c;
    this.x = x;
    this.v = 0;
    this.target = x;
  }
  step(dt) {
    const a = -this.k * (this.x - this.target) - this.c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
  kick(v) {
    this.v += v;
  }
}

// Random unit vector, uniform on the sphere.
export function randDir(out = new THREE.Vector3()) {
  const u = Math.random() * 2 - 1;
  const a = Math.random() * TAU;
  const s = Math.sqrt(1 - u * u);
  return out.set(s * Math.cos(a), u, s * Math.sin(a));
}

// Closest approach of a ray to a point: returns distance, writes `t` along the ray.
const _v = new THREE.Vector3();
export function rayPointDistance(origin, dir, p, out) {
  _v.subVectors(p, origin);
  const t = _v.dot(dir);
  out.t = t;
  _v.addScaledVector(dir, -t);
  return _v.length();
}

// Ray / sphere hit. Returns distance along the ray or -1.
export function raySphere(origin, dir, center, radius) {
  _v.subVectors(origin, center);
  const b = _v.dot(dir);
  const c = _v.dot(_v) - radius * radius;
  const h = b * b - c;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t > 0 ? t : -1;
}

export const glossy = (color, extra = {}) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.16,
    metalness: 0.02,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
    ...extra,
  });
