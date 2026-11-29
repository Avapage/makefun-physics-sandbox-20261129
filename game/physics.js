// physics.js — Tumbleworks: a tiny position-based dynamics engine.
// Pure logic, no DOM: particles, distance constraints and static segments,
// integrated with Verlet and solved with Gauss-Seidel iterations.
// Deterministic for a fixed seed and fixed step count.

'use strict';

// Seeded random (mulberry32): every demo scene and screenshot replays exactly.
function makeRng(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampNumber(value, lo, hi) {
  return value < lo ? lo : (value > hi ? hi : value);
}

function makeWorld(width, height) {
  return {
    width: width,
    height: height,
    gravity: 1400,
    damping: 0.999,
    iterations: 10,
    particles: [],
    constraints: [],
    segments: [],
    broken: [],
    time: 0,
  };
}

function addParticle(world, x, y, options) {
  const o = options || {};
  const p = {
    x: x, y: y, px: x, py: y,
    invMass: o.fixed ? 0 : (o.invMass !== undefined ? o.invMass : 1),
    radius: o.radius || 0,
    friction: o.friction !== undefined ? o.friction : 0.4,
    restitution: o.restitution !== undefined ? o.restitution : 0.2,
    kind: o.kind || 'point',
    color: o.color || '#888888',
    id: world.particles.length,
  };
  world.particles.push(p);
  return p;
}

function addConstraint(world, a, b, options) {
  const o = options || {};
  const dx = b.x - a.x, dy = b.y - a.y;
  const c = {
    a: a, b: b,
    rest: o.rest !== undefined ? o.rest : Math.hypot(dx, dy),
    stiffness: o.stiffness !== undefined ? o.stiffness : 1,
    breakStrain: o.breakStrain !== undefined ? o.breakStrain : 0,
    kind: o.kind || 'rod',
    strain: 0,
    // Half-thickness of the beam for collision: a beam is a solid capsule,
    // so balls and parts rest on it instead of falling through. 0 = no
    // collision (ropes, springs).
    thickness: o.thickness !== undefined ? o.thickness : 0,
    // Total positional correction the solver applied to this constraint in
    // one step (px). Kept for the stress glow; the break signal is loadWork.
    solveWork: 0,
    // Live load this step (px): the capsule pushes this constraint's
    // endpoints took from resting weight. Breaks by load when
    // workThreshold > 0.
    loadWork: 0,
    workThreshold: o.workThreshold !== undefined ? o.workThreshold : 0,
    // A fresh part settles for half a second before it can snap: placing a
    // beam must not break the tower it lands on while the structure finds
    // its balance. Sustained overloads outlive the grace period.
    bornAt: world.time || 0,
    overload: 0,
    id: world.constraints.length,
  };
  world.constraints.push(c);
  return c;
}

// A static line the particles collide with: ground, walls, platforms.
function addSegment(world, x1, y1, x2, y2, options) {
  const o = options || {};
  const s = { x1: x1, y1: y1, x2: x2, y2: y2, friction: o.friction !== undefined ? o.friction : 0.5, kind: o.kind || 'solid' };
  world.segments.push(s);
  return s;
}

function integrateParticles(world, dt) {
  const g = world.gravity * dt * dt;
  const damp = world.damping;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    if (p.invMass === 0) continue;
    const vx = (p.x - p.px) * damp;
    const vy = (p.y - p.py) * damp;
    p.px = p.x; p.py = p.y;
    p.x += vx;
    p.y += vy + g;
  }
}

// Corrects each constraint once per iteration, split by inverse mass,
// and records the total correction as the constraint's load signal.
function solveConstraintsClean(world) {
  const list = world.constraints;
  for (let iter = 0; iter < world.iterations; iter++) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.dead) continue;
      const a = c.a, b = c.b;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.0001;
      const diff = (dist - c.rest) / dist;
      const wSum = a.invMass + b.invMass;
      if (wSum === 0) continue;
      const corr = diff * c.stiffness;
      c.solveWork += Math.abs(diff) * c.rest;
      const ox = dx * corr, oy = dy * corr;
      const fa = a.invMass / wSum, fb = b.invMass / wSum;
      a.x += ox * fa; a.y += oy * fa;
      b.x -= ox * fb; b.y -= oy * fb;
    }
  }
}

function collideParticleSegment(p, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
  t = clampNumber(t, 0, 1);
  const cx = s.x1 + dx * t, cy = s.y1 + dy * t;
  let nx = p.x - cx, ny = p.y - cy;
  let dist = Math.hypot(nx, ny);
  const minDist = p.radius;
  if (dist >= minDist) return false;
  if (dist === 0) { nx = 0; ny = -1; dist = 1; }
  nx /= dist; ny /= dist;
  const push = minDist - dist;
  p.x += nx * push; p.y += ny * push;
  // Kill the velocity component into the surface, keep the tangential one
  // (with friction), and add a little bounce.
  const vx = p.x - p.px, vy = p.y - p.py;
  const vn = vx * nx + vy * ny;
  if (vn < 0) {
    const tx = -ny, ty = nx;
    const vt = vx * tx + vy * ty;
    const rest = p.restitution;
    // Rolling friction is gentle per step (0.98): a ball keeps rolling
    // instead of stopping in a third of a second, so it can actually cross
    // a bridge it was rolled onto.
    const fr = 1 - s.friction * 0.04;
    p.px = p.x - (tx * vt * fr + nx * -vn * rest);
    p.py = p.y - (ty * vt * fr + ny * -vn * rest);
  }
  return true;
}

function collideParticles(world) {
  const ps = world.particles;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (a.radius <= 0) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (b.radius <= 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const minDist = a.radius + b.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minDist * minDist || d2 === 0) continue;
      const dist = Math.sqrt(d2);
      const nx = dx / dist, ny = dy / dist;
      const push = (minDist - dist) / 2;
      const wSum = a.invMass + b.invMass;
      if (wSum === 0) continue;
      const fa = a.invMass / wSum, fb = b.invMass / wSum;
      a.x -= nx * push * fa * 2; a.y -= ny * push * fa * 2;
      b.x += nx * push * fb * 2; b.y += ny * push * fb * 2;
    }
  }
}

function collideWorldBounds(world) {
  const ps = world.particles;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const r = p.radius;
    if (p.x < r) { p.x = r; }
    if (p.x > world.width - r) { p.x = world.width - r; }
    if (p.y > world.height - r) { p.y = world.height - r; }
    if (p.y < r) { p.y = r; }
  }
}

// Measures each constraint's stretch BEFORE the solver runs: gravity and
// load stretch it first, the solver then pulls it back, so the pre-solve
// stretch is the honest load signal (post-solve stretch is ~0 always).
function measureStrain(world) {
  for (let i = 0; i < world.constraints.length; i++) {
    const c = world.constraints[i];
    if (c.dead) { c.strain = 0; continue; }
    const dx = c.b.x - c.a.x, dy = c.b.y - c.a.y;
    const dist = Math.hypot(dx, dy);
    c.strain = c.rest > 0 ? Math.abs(dist - c.rest) / c.rest : 0;
  }
}

function breakStrainedConstraints(world) {
  for (let i = 0; i < world.constraints.length; i++) {
    const c = world.constraints[i];
    if (c.dead) continue;
    if ((c.overload || 0) >= 4) {
      c.dead = true;
      world.broken.push(c);
    }
  }
}

// After the solve, a constraint counts as overloaded when the live load on
// it stayed over its threshold OR its pre-solve strain stayed over its break
// strain. It snaps after 4 consecutive overloaded steps; the counter resets
// the moment the load eases, so a single impact spike never breaks it.
function measureWorkOverload(world) {
  for (let i = 0; i < world.constraints.length; i++) {
    const c = world.constraints[i];
    if (c.dead) continue;
    if (world.time - (c.bornAt || 0) < 0.5) { c.overload = 0; continue; }
    const workOver = c.workThreshold > 0 && c.loadWork > c.workThreshold;
    const strainOver = c.breakStrain > 0 && c.strain > c.breakStrain;
    if (workOver || strainOver) c.overload = (c.overload || 0) + 1;
    else c.overload = 0;
  }
}

// Pushes a particle out of a capsule (a beam drawn as a thick segment).
// The particle takes the full push, so it always ends up resting on the
// beam's surface; the beam's endpoints take a share of it (LOAD_SHARE), so
// weight on a beam still bends it and loads its constraints. The capsule's
// own endpoint particles are skipped by the caller.
var CAPSULE_LOAD_SHARE = 0.3;
function collideParticleCapsule(p, ax, ay, bx, by, radius, a, b) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - ax) * dx + (p.y - ay) * dy) / len2;
  t = clampNumber(t, 0, 1);
  const cx = ax + dx * t, cy = ay + dy * t;
  let nx = p.x - cx, ny = p.y - cy;
  let dist = Math.hypot(nx, ny);
  if (dist >= radius) return false;
  if (dist === 0) { nx = 0; ny = -1; dist = 1; }
  nx /= dist; ny /= dist;
  const push = radius - dist;
  p.x += nx * push; p.y += ny * push;
  const wA = a.invMass * (1 - t), wB = b.invMass * t;
  const wSum = wA + wB;
  if (wSum > 0) {
    // The beam feels the push as load, split by contact point. loadAcc is
    // reset every step and read by the break rule, so it measures the live
    // weight resting on the beam rather than a one-off transient.
    const loadA = push * CAPSULE_LOAD_SHARE * (wA / wSum);
    const loadB = push * CAPSULE_LOAD_SHARE * (wB / wSum);
    a.loadAcc = (a.loadAcc || 0) + loadA;
    b.loadAcc = (b.loadAcc || 0) + loadB;
    a.x -= nx * loadA;
    a.y -= ny * loadA;
    b.x -= nx * loadB;
    b.y -= ny * loadB;
  }
  const vx = p.x - p.px, vy = p.y - p.py;
  const vn = vx * nx + vy * ny;
  if (vn < 0) {
    const tx = -ny, ty = nx;
    const vt = vx * tx + vy * ty;
    // Same gentle rolling friction as the ground: a ball keeps its roll.
    p.px = p.x - tx * vt * 0.98;
    p.py = p.y - (ty * vt * 0.98 + ny * -vn * p.restitution);
  }
  return true;
}

function stepWorld(world, dt) {
  integrateParticles(world, dt);
  // Collide before the solve, so the solver sees post-collision positions
  // and the ground cannot pump stretch into the constraints step by step.
  for (let i = 0; i < world.particles.length; i++) world.particles[i].loadAcc = 0;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    for (let s = 0; s < world.segments.length; s++) collideParticleSegment(p, world.segments[s]);
  }
  for (let ci = 0; ci < world.constraints.length; ci++) {
    const c = world.constraints[ci];
    if (c.dead || c.thickness <= 0) continue;
    for (let i = 0; i < world.particles.length; i++) {
      const p = world.particles[i];
      if (p === c.a || p === c.b) continue;
      collideParticleCapsule(p, c.a.x, c.a.y, c.b.x, c.b.y, c.thickness + p.radius, c.a, c.b);
    }
  }
  collideParticles(world);
  collideWorldBounds(world);
  // Live load per constraint: the capsule pushes its endpoints took this
  // step, summed over both ends. Resting weight is a steady per-step push,
  // so this separates 3 balls from 8 far better than solver work.
  for (let i = 0; i < world.constraints.length; i++) {
    const c = world.constraints[i];
    c.loadWork = (c.a.loadAcc || 0) + (c.b.loadAcc || 0);
  }
  measureStrain(world);
  for (let i = 0; i < world.constraints.length; i++) world.constraints[i].solveWork = 0;
  solveConstraintsClean(world);
  measureWorkOverload(world);
  breakStrainedConstraints(world);
  world.time += dt;
}

function removeDeadConstraints(world) {
  world.constraints = world.constraints.filter(function (c) { return !c.dead; });
  world.constraints.forEach(function (c, i) { c.id = i; });
}

// Determinism probe: a fixed scene stepped N times, hashed from positions.
function hashWorld(world) {
  let h = 2166136261;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    const x = Math.round(p.x * 1000), y = Math.round(p.y * 1000);
    h ^= x & 0xffff; h = Math.imul(h, 16777619);
    h ^= y & 0xffff; h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

// Node / browser dual export: classic scripts share globals in the browser;
// under Node the test harness can require this file.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    makeRng: makeRng, clampNumber: clampNumber, makeWorld: makeWorld,
    addParticle: addParticle, addConstraint: addConstraint, addSegment: addSegment,
    stepWorld: stepWorld, hashWorld: hashWorld, removeDeadConstraints: removeDeadConstraints,
  };
}
