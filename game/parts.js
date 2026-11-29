// parts.js — Tumbleworks: the parts a player builds with.
// A part owns particles and constraints. Endpoints snap to nearby particles
// of other parts, so beams weld into real structures instead of loose piles.
// Every particle counts how many parts claim it; erasing a part releases
// only the particles no other live part still holds.

'use strict';

var MATERIALS = {
  wood: {
    color: '#b07a3e', dark: '#7d5426', light: '#d9a55f',
    stiffness: 1, breakStrain: 0.09, workThreshold: 0.16,
    thickness: 7, label: 'Wood beam',
  },
  steel: {
    color: '#7d8aa0', dark: '#525f73', light: '#a9b8cc',
    stiffness: 1, breakStrain: 0.05, workThreshold: 0.32,
    thickness: 7, label: 'Steel beam',
  },
  plankWood: {
    color: '#a5713a', dark: '#75511f', light: '#c99a58',
    stiffness: 1, breakStrain: 0.09, workThreshold: 0.16,
    thickness: 6, label: 'Wood plank',
  },
  rope: {
    color: '#c9b18a', dark: '#8f7d5c', light: '#e8d9b5',
    stiffness: 0.9, breakStrain: 0, workThreshold: 0,
    thickness: 0, label: 'Rope',
  },
};

var SNAP_RADIUS = 16;

function claimParticle(particle, part) {
  particle.refs = (particle.refs || 0) + 1;
  particle.parts = particle.parts || [];
  particle.parts.push(part);
  part.particles.push(particle);
}

function releaseParticle(particle, part) {
  const at = (particle.parts || []).indexOf(part);
  if (at >= 0) particle.parts.splice(at, 1);
  particle.refs = Math.max(0, (particle.refs || 1) - 1);
}

function newPart(world, kind, label) {
  const part = { kind: kind, label: label, particles: [], constraints: [], world: world };
  world.parts = world.parts || [];
  world.parts.push(part);
  return part;
}

// The nearest live particle within snap range, or null.
function snapParticle(world, x, y) {
  let best = null, bestD2 = SNAP_RADIUS * SNAP_RADIUS;
  for (let i = 0; i < world.particles.length; i++) {
    const p = world.particles[i];
    if (p.refs === 0) continue;
    const dx = p.x - x, dy = p.y - y, d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = p; }
  }
  return best;
}

function partParticle(world, part, x, y, options) {
  const snapped = snapParticle(world, x, y);
  if (snapped) {
    claimParticle(snapped, part);
    return snapped;
  }
  const p = addParticle(world, x, y, options || {});
  claimParticle(p, part);
  return p;
}

function partConstraint(world, part, a, b, options) {
  const c = addConstraint(world, a, b, options || {});
  part.constraints.push(c);
  return c;
}

// A beam between two points. Long beams get a middle joint so they bend and
// sag instead of staying perfectly straight.
function makeBeam(world, x1, y1, x2, y2, materialName) {
  const mat = MATERIALS[materialName] || MATERIALS.wood;
  const part = newPart(world, 'beam', mat.label);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const a = partParticle(world, part, x1, y1, { radius: 4 });
  const b = partParticle(world, part, x2, y2, { radius: 4 });
  const opts = {
    stiffness: mat.stiffness, breakStrain: mat.breakStrain,
    workThreshold: mat.workThreshold, thickness: mat.thickness, kind: materialName,
  };
  if (len > 130) {
    const m = partParticle(world, part, (x1 + x2) / 2, (y1 + y2) / 2, { radius: 4 });
    partConstraint(world, part, a, m, opts);
    partConstraint(world, part, m, b, opts);
    part.mid = m;
  } else {
    partConstraint(world, part, a, b, opts);
  }
  part.a = a; part.b = b; part.material = materialName;
  return part;
}

// A rigid panel along a dragged line: four corners, edges plus both
// diagonals, so it keeps its shape until it is overloaded.
function makePlank(world, x1, y1, x2, y2, materialName) {
  const mat = MATERIALS[materialName] || MATERIALS.plankWood;
  const part = newPart(world, 'plank', mat.label);
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len * 13, ny = dx / len * 13;
  const ux = dx / len, uy = dy / len;
  const half = len / 2;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const corners = [
    partParticle(world, part, cx - ux * half - nx, cy - uy * half - ny, { radius: 4 }),
    partParticle(world, part, cx + ux * half - nx, cy + uy * half - ny, { radius: 4 }),
    partParticle(world, part, cx + ux * half + nx, cy + uy * half + ny, { radius: 4 }),
    partParticle(world, part, cx - ux * half + nx, cy - uy * half + ny, { radius: 4 }),
  ];
  const opts = {
    stiffness: mat.stiffness, breakStrain: mat.breakStrain,
    workThreshold: mat.workThreshold, thickness: mat.thickness, kind: materialName,
  };
  const edge = (i, j) => partConstraint(world, part, corners[i], corners[j], opts);
  edge(0, 1); edge(1, 2); edge(2, 3); edge(3, 0); edge(0, 2); edge(1, 3);
  part.corners = corners; part.material = materialName;
  return part;
}

// A heavy square crate: same panel as a plank, square and twice as heavy.
function makeCrate(world, cx, cy, size) {
  const part = newPart(world, 'crate', 'Crate');
  const h = size / 2;
  const corners = [
    partParticle(world, part, cx - h, cy - h, { radius: 4, invMass: 0.5 }),
    partParticle(world, part, cx + h, cy - h, { radius: 4, invMass: 0.5 }),
    partParticle(world, part, cx + h, cy + h, { radius: 4, invMass: 0.5 }),
    partParticle(world, part, cx - h, cy + h, { radius: 4, invMass: 0.5 }),
  ];
  const opts = {
    stiffness: 1, breakStrain: 0.2, workThreshold: 0.5, thickness: 6, kind: 'crate',
  };
  const edge = (i, j) => partConstraint(world, part, corners[i], corners[j], opts);
  edge(0, 1); edge(1, 2); edge(2, 3); edge(3, 0); edge(0, 2); edge(1, 3);
  part.corners = corners; part.size = size;
  return part;
}

function makeBall(world, x, y, radius, color) {
  const part = newPart(world, 'ball', 'Ball');
  const p = addParticle(world, x, y, {
    radius: radius, restitution: 0.35, friction: 0.3,
    color: color || '#e2574c', kind: 'ball',
  });
  claimParticle(p, part);
  part.center = p;
  return part;
}

// A wheel that rolls: hub plus a ring of rim joints, spokes and rim bars.
function makeWheel(world, cx, cy, radius) {
  const part = newPart(world, 'wheel', 'Wheel');
  const hub = addParticle(world, cx, cy, { radius: 6, color: '#3d4450', kind: 'hub' });
  claimParticle(hub, part);
  part.center = hub;
  const rim = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = addParticle(world, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, {
      radius: 6, friction: 0.6, color: '#2e3440', kind: 'rim',
    });
    claimParticle(p, part);
    rim.push(p);
    partConstraint(world, part, hub, p, {
      stiffness: 1, breakStrain: 0.25, workThreshold: 0.5, thickness: 4, kind: 'spoke',
    });
  }
  for (let i = 0; i < n; i++) {
    partConstraint(world, part, rim[i], rim[(i + 1) % n], {
      stiffness: 1, breakStrain: 0.25, workThreshold: 0.5, thickness: 4, kind: 'rim',
    });
  }
  part.rim = rim; part.radius = radius;
  return part;
}

// A slack rope between two points: a chain of small joints.
function makeRope(world, x1, y1, x2, y2) {
  const part = newPart(world, 'rope', 'Rope');
  const len = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(2, Math.round(len / 18));
  let prev = partParticle(world, part, x1, y1, { radius: 3 });
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const p = partParticle(world, part, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, { radius: 3 });
    partConstraint(world, part, prev, p, {
      stiffness: 0.9, breakStrain: 0, workThreshold: 0, thickness: 0, kind: 'rope',
    });
    prev = p;
  }
  part.a = part.particles[0]; part.b = prev;
  return part;
}

// A heavy wrecking ball on a rope from a fixed anchor at the top.
function makeWreckingBall(world, anchorX, anchorY, ballX, ballY) {
  const part = newPart(world, 'wrecker', 'Wrecking ball');
  const anchor = addParticle(world, anchorX, anchorY, { radius: 0, fixed: true, kind: 'anchor' });
  claimParticle(anchor, part);
  const ball = addParticle(world, ballX, ballY, {
    radius: 26, invMass: 0.15, restitution: 0.25, friction: 0.3,
    color: '#3a3f4a', kind: 'wrecker',
  });
  claimParticle(ball, part);
  part.center = ball; part.anchor = anchor;
  const len = Math.hypot(ballX - anchorX, ballY - anchorY);
  const n = Math.max(2, Math.round(len / 22));
  let prev = anchor;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const p = addParticle(world, anchorX + (ballX - anchorX) * t, anchorY + (ballY - anchorY) * t, { radius: 3 });
    claimParticle(p, part);
    partConstraint(world, part, prev, p, {
      stiffness: 1, breakStrain: 0, workThreshold: 0, thickness: 3, kind: 'rope',
    });
    prev = p;
  }
  partConstraint(world, part, prev, ball, {
    stiffness: 1, breakStrain: 0, workThreshold: 0, thickness: 3, kind: 'rope',
  });
  return part;
}

// Erases a part: its constraints die at once; a particle is freed only when
// no other live part still claims it.
function erasePart(world, part) {
  for (const c of part.constraints) c.dead = true;
  for (const p of part.particles) releaseParticle(p, part);
  world.particles = world.particles.filter(function (p) { return (p.refs || 0) > 0; });
  world.constraints = world.constraints.filter(function (c) { return !c.dead; });
  world.parts = (world.parts || []).filter(function (q) { return q !== part; });
}

function countLiveParts(world) {
  return (world.parts || []).length;
}

// Node / browser dual export for the test harness.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MATERIALS: MATERIALS, newPart: newPart, snapParticle: snapParticle,
    makeBeam: makeBeam, makePlank: makePlank, makeCrate: makeCrate,
    makeBall: makeBall, makeWheel: makeWheel, makeRope: makeRope,
    makeWreckingBall: makeWreckingBall, erasePart: erasePart,
    countLiveParts: countLiveParts,
  };
}
