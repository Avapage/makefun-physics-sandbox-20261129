// scenes.js — Tumbleworks: the challenges and the deterministic demo scenes.
// A challenge is a goal, a budget and a win check. A demo scene builds a
// fixed world from a fixed seed so a screenshot replays exactly.

'use strict';

var WORLD_W = 1280;
var WORLD_H = 800;
var GROUND_Y = 760;

function buildGround(world) {
  addSegment(world, 0, GROUND_Y, WORLD_W, GROUND_Y, { kind: 'ground' });
  addSegment(world, 0, 0, 0, WORLD_H, { kind: 'wall' });
  addSegment(world, WORLD_W, 0, WORLD_W, WORLD_H, { kind: 'wall' });
}

var CHALLENGES = [
  {
    id: 'star',
    name: 'Reach the Star',
    tagline: 'Build a tower tall enough to touch the star.',
    budget: 42,
    star: { x: 640, y: 150, r: 42 },
    setup: function (world) {
      buildGround(world);
      // Two low ledges to build from.
      addSegment(world, 90, 640, 300, 640, { kind: 'ledge' });
      addSegment(world, 980, 640, 1190, 640, { kind: 'ledge' });
    },
    checkWin: function (world) {
      const s = this.star;
      for (let i = 0; i < world.particles.length; i++) {
        const p = world.particles[i];
        const dx = p.x - s.x, dy = p.y - s.y;
        if (dx * dx + dy * dy < (s.r + 6) * (s.r + 6)) return true;
      }
      return false;
    },
    hint: 'Beams weld where their ends meet. Triangles hold; long flat spans snap.',
  },
  {
    id: 'bridge',
    name: 'Bridge the Gap',
    tagline: 'Span the chasm, then roll the ball to the flag.',
    budget: 30,
    flag: { x: 1060, y: 640 },
    setup: function (world) {
      addSegment(world, 0, GROUND_Y, 520, GROUND_Y, { kind: 'ground' });
      addSegment(world, 760, GROUND_Y, WORLD_W, GROUND_Y, { kind: 'ground' });
      addSegment(world, 0, 0, 0, WORLD_H, { kind: 'wall' });
      addSegment(world, WORLD_W, 0, WORLD_W, WORLD_H, { kind: 'wall' });
      const ball = makeBall(world, 120, 700, 18, '#e2574c');
      ball.role = 'hero';
      world.heroBall = ball.center;
    },
    checkWin: function (world) {
      const b = world.heroBall;
      return !!b && b.x > 900 && b.y > GROUND_Y - 120;
    },
    hint: 'A flat beam sags and snaps. Triangle trusses carry the ball across.',
  },
  {
    id: 'knockdown',
    name: 'Knockdown',
    tagline: 'Topple every crate off the platform with three balls.',
    budget: 3,
    setup: function (world) {
      buildGround(world);
      addSegment(world, 820, 560, 1180, 560, { kind: 'ledge' });
      addSegment(world, 820, 560, 820, GROUND_Y, { kind: 'ledge' });
      // A crate tower on the platform.
      const tower = [];
      for (let row = 0; row < 3; row++) {
        const y = 560 - 25 - row * 52;
        const n = 3 - row;
        for (let i = 0; i < n; i++) {
          const c = makeCrate(world, 950 + (i - (n - 1) / 2) * 56, y, 48);
          tower.push(c);
        }
      }
      world.crates = tower;
      world.ballsLeft = 3;
    },
    checkWin: function (world) {
      if (!world.crates) return false;
      for (const c of world.crates) {
        let sx = 0, sy = 0;
        for (const p of c.corners) { sx += p.x; sy += p.y; }
        sx /= 4; sy /= 4;
        if (sx > 820 && sx < 1180 && sy < 560 + 60) return false;
      }
      return true;
    },
    hint: 'Click the tray to launch a ball. Three balls, six crates, one platform.',
  },
  {
    id: 'free',
    name: 'Free Play',
    tagline: 'No budget, no goal. Build, break, repeat.',
    budget: 400,
    setup: function (world) { buildGround(world); },
    checkWin: function () { return false; },
    hint: 'Every tool is open. The quake button shakes the whole yard.',
  },
];

function challengeById(id) {
  for (const c of CHALLENGES) if (c.id === id) return c;
  return CHALLENGES[0];
}

// ---- deterministic demo scenes for the screenshots (seeded, fixed steps) ----

// A triangulated tower: shared corner coordinates weld the beams together
// through the snap rule, storey by storey.
function buildDemoTower(world, cx, baseY, storeys, spread0) {
  for (let s = 0; s < storeys; s++) {
    const y0 = baseY - s * 86;
    const spread = spread0 - s * 14;
    const xL = cx - spread, xR = cx + spread;
    makeBeam(world, xL, y0, xR, y0, 'wood');
    makeBeam(world, xL, y0, xL, y0 - 86, 'wood');
    makeBeam(world, xR, y0, xR, y0 - 86, 'steel');
    makeBeam(world, xL, y0 - 86, xR, y0 - 86, 'wood');
    makeBeam(world, xL, y0, xR, y0 - 86, 'steel');
    makeBeam(world, xR, y0, xL, y0 - 86, 'wood');
  }
}

function demoSceneStar() {
  const world = makeWorld(WORLD_W, WORLD_H);
  const ch = challengeById('star');
  ch.setup(world);
  const setupParts = countLiveParts(world);
  buildDemoTower(world, 640, GROUND_Y, 4, 150);
  makeBall(world, 640, 300, 16, '#e2574c');
  makeWheel(world, 300, 700, 34);
  makeBall(world, 1050, 700, 16, '#4c9be8');
  return { world: world, steps: 150, challenge: ch, setupParts: setupParts };
}

function demoSceneBridge() {
  const world = makeWorld(WORLD_W, WORLD_H);
  const ch = challengeById('bridge');
  ch.setup(world);
  const setupParts = countLiveParts(world);
  // A truss bridge across the gap: deck beams, apexes, diagonals, plus a
  // flat plank road on top so a ball can actually roll across it.
  const deckY = GROUND_Y - 6;
  for (let s = 0; s < 5; s++) {
    const x0 = 520 + s * 48;
    makeBeam(world, x0, deckY, x0 + 48, deckY, 'wood');
    makeBeam(world, x0, deckY, x0 + 24, deckY - 52, 'steel');
    makeBeam(world, x0 + 48, deckY, x0 + 24, deckY - 52, 'steel');
    if (s > 0) makeBeam(world, x0 - 24, deckY - 52, x0 + 24, deckY - 52, 'wood');
    makePlank(world, x0, deckY - 14, x0 + 48, deckY - 14, 'plankWood');
  }
  // The hero ball, dropped onto the plank road and rolling across it.
  if (world.heroBall) {
    world.heroBall.x = 568; world.heroBall.y = 660;
    world.heroBall.px = world.heroBall.x - 7; world.heroBall.py = world.heroBall.y;
  }
  makeBall(world, 1060, 690, 16, '#4c9be8');
  return { world: world, steps: 14, challenge: ch, setupParts: setupParts };
}

function demoSceneKnockdown() {
  const world = makeWorld(WORLD_W, WORLD_H);
  const ch = challengeById('knockdown');
  ch.setup(world);
  const setupParts = countLiveParts(world);
  // A ball smashes into the crate tower mid-collapse; crates already flying.
  const ball = makeBall(world, 780, 500, 20, '#e2574c');
  ball.center.px = ball.center.x - 16; ball.center.py = ball.center.y + 2;
  const top = world.crates[world.crates.length - 1];
  for (const p of top.corners) { p.px = p.x + 6; p.py = p.y - 2; }
  makeBeam(world, 300, GROUND_Y, 470, GROUND_Y - 120, 'wood');
  makeBeam(world, 470, GROUND_Y - 120, 560, GROUND_Y, 'steel');
  return { world: world, steps: 42, challenge: ch, setupParts: setupParts };
}

function demoSceneWrecker() {
  const world = makeWorld(WORLD_W, WORLD_H);
  const ch = challengeById('free');
  ch.setup(world);
  const setupParts = countLiveParts(world);
  buildDemoTower(world, 900, GROUND_Y, 4, 140);
  // The wrecking ball swings in from the left and meets the tower's face.
  makeWreckingBall(world, 700, 60, 500, 350);
  makeWheel(world, 250, 700, 30);
  makeBall(world, 1050, 700, 18, '#4c9be8');
  return { world: world, steps: 70, challenge: ch, setupParts: setupParts };
}

function demoScene(shot) {
  if (shot === 2) return demoSceneBridge();
  if (shot === 3) return demoSceneKnockdown();
  if (shot === 4) return demoSceneWrecker();
  return demoSceneStar();
}

// Node / browser dual export for the test harness.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    WORLD_W: WORLD_W, WORLD_H: WORLD_H, GROUND_Y: GROUND_Y,
    CHALLENGES: CHALLENGES, challengeById: challengeById, demoScene: demoScene,
  };
}
