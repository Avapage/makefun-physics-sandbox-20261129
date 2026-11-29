// main.js — Tumbleworks: the game loop, tools, rendering and HUD.
// Classic scripts share one global scope; the files load in this order:
// physics.js, parts.js, scenes.js, audio.js, then this file.

'use strict';

var CANVAS_W = 1280;
var CANVAS_H = 800;
var STEP = 1 / 60;

var TOOLS = [
  { id: 'beam-wood', key: '1', label: 'Wood beam', kind: 'beam', material: 'wood' },
  { id: 'beam-steel', key: '2', label: 'Steel beam', kind: 'beam', material: 'steel' },
  { id: 'plank', key: '3', label: 'Plank', kind: 'plank', material: 'plankWood' },
  { id: 'ball', key: '4', label: 'Ball', kind: 'ball' },
  { id: 'wheel', key: '5', label: 'Wheel', kind: 'wheel' },
  { id: 'rope', key: '6', label: 'Rope', kind: 'rope' },
  { id: 'crate', key: '7', label: 'Crate', kind: 'crate' },
  { id: 'wrecker', key: '8', label: 'Wrecking ball', kind: 'wrecker' },
  { id: 'grab', key: '9', label: 'Grab', kind: 'grab' },
  { id: 'erase', key: '0', label: 'Erase', kind: 'erase' },
];

var game = {
  world: null,
  challenge: null,
  tool: 'beam-wood',
  canvas: null,
  ctx: null,
  running: false,
  paused: false,
  drag: null,
  mouse: { x: 0, y: 0, down: false },
  grabAnchor: null,
  grabLink: null,
  dust: [],
  confetti: [],
  shake: 0,
  partsUsed: 0,
  breaks: 0,
  startedAt: 0,
  elapsed: 0,
  won: false,
  winFrames: 0,
  toastTimer: 0,
  creakTimer: 0,
  rng: makeRng(20261129),
};

function toolById(id) {
  for (const t of TOOLS) if (t.id === id) return t;
  return TOOLS[0];
}

function currentChallenge() {
  return game.challenge;
}

function resetChallenge(challengeId) {
  const ch = challengeById(challengeId || (game.challenge && game.challenge.id) || 'star');
  game.world = makeWorld(WORLD_W, WORLD_H);
  game.challenge = ch;
  ch.setup(game.world);
  game.partsUsed = 0;
  game.breaks = 0;
  game.elapsed = 0;
  game.startedAt = 0;
  game.won = false;
  game.winFrames = 0;
  game.dust = [];
  game.confetti = [];
  game.drag = null;
  game.grabAnchor = null;
  game.grabLink = null;
  // Parts the challenge itself placed (hero ball, crate tower) do not count
  // against the player's budget.
  game.setupParts = countLiveParts(game.world);
  hideWinModal();
  updateHud();
  setChallengeButtons();
}

function startTimerOnce() {
  if (game.startedAt === 0) game.startedAt = performance.now();
}

function livePlayerParts() {
  return Math.max(0, countLiveParts(game.world) - (game.setupParts || 0));
}

function budgetLeft() {
  return game.challenge.budget - livePlayerParts();
}

function trySpendPart() {
  if (budgetLeft() <= 0) {
    showToast('Budget reached — erase something or pick Free Play.');
    return false;
  }
  startTimerOnce();
  return true;
}

// ---- input ----

function canvasPoint(evt) {
  const rect = game.canvas.getBoundingClientRect();
  return {
    x: (evt.clientX - rect.left) * (CANVAS_W / rect.width),
    y: (evt.clientY - rect.top) * (CANVAS_H / rect.height),
  };
}

function nearestParticle(x, y, maxDist) {
  let best = null, bestD2 = maxDist * maxDist;
  for (const p of game.world.particles) {
    if (p.refs === 0) continue;
    const dx = p.x - x, dy = p.y - y, d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = p; }
  }
  return best;
}

function onPointerDown(evt) {
  const pt = canvasPoint(evt);
  game.mouse.x = pt.x; game.mouse.y = pt.y; game.mouse.down = true;
  AudioFX.ensure();
  const tool = toolById(game.tool);
  if (tool.kind === 'ball' && game.challenge.id === 'knockdown') {
    launchKnockdownBall(pt.x, pt.y);
    return;
  }
  if (tool.kind === 'grab') {
    const p = nearestParticle(pt.x, pt.y, 26);
    if (p && p.invMass > 0) {
      game.grabAnchor = addParticle(game.world, pt.x, pt.y, { radius: 0, fixed: true, kind: 'mouse' });
      game.grabLink = addConstraint(game.world, game.grabAnchor, p, { stiffness: 0.4, kind: 'grab' });
    }
    return;
  }
  if (tool.kind === 'erase') {
    eraseAt(pt.x, pt.y);
    game.drag = { kind: 'erase', x: pt.x, y: pt.y };
    return;
  }
  if (tool.kind === 'ball') {
    if (!trySpendPart()) return;
    makeBall(game.world, pt.x, pt.y, 16, pickBallColor());
    AudioFX.pop();
    updateHud();
    return;
  }
  if (tool.kind === 'wheel') {
    if (!trySpendPart()) return;
    makeWheel(game.world, pt.x, pt.y, 30);
    AudioFX.pop();
    updateHud();
    return;
  }
  if (tool.kind === 'crate') {
    if (!trySpendPart()) return;
    makeCrate(game.world, pt.x, pt.y, 48);
    AudioFX.pop();
    updateHud();
    return;
  }
  if (tool.kind === 'wrecker') {
    if (!trySpendPart()) return;
    makeWreckingBall(game.world, pt.x, 40, pt.x, pt.y);
    AudioFX.pop();
    updateHud();
    return;
  }
  // Drag tools: beam, plank, rope.
  game.drag = { kind: tool.kind, material: tool.material, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
}

function onPointerMove(evt) {
  const pt = canvasPoint(evt);
  game.mouse.x = pt.x; game.mouse.y = pt.y;
  if (game.grabAnchor) {
    game.grabAnchor.x = pt.x; game.grabAnchor.y = pt.y;
    game.grabAnchor.px = pt.x; game.grabAnchor.py = pt.y;
    return;
  }
  if (game.drag) {
    if (game.drag.kind === 'erase') { eraseAt(pt.x, pt.y); return; }
    game.drag.x1 = pt.x; game.drag.y1 = pt.y;
  }
}

function onPointerUp(evt) {
  const pt = canvasPoint(evt);
  game.mouse.down = false;
  if (game.grabAnchor) {
    if (game.grabLink) game.grabLink.dead = true;
    game.grabAnchor = null;
    game.grabLink = null;
    game.world.constraints = game.world.constraints.filter(function (c) { return !c.dead; });
    game.world.particles = game.world.particles.filter(function (p) { return p.kind !== 'mouse'; });
    return;
  }
  const drag = game.drag;
  game.drag = null;
  if (!drag || drag.kind === 'erase') return;
  const len = Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0);
  if (len < 12) { showToast('Drag further to place a part.'); return; }
  if (!trySpendPart()) return;
  if (drag.kind === 'beam') makeBeam(game.world, drag.x0, drag.y0, drag.x1, drag.y1, drag.material);
  else if (drag.kind === 'plank') makePlank(game.world, drag.x0, drag.y0, drag.x1, drag.y1, drag.material);
  else if (drag.kind === 'rope') makeRope(game.world, drag.x0, drag.y0, drag.x1, drag.y1);
  AudioFX.pop();
  updateHud();
}

function eraseAt(x, y) {
  const world = game.world;
  const victims = [];
  for (const part of (world.parts || [])) {
    for (const p of part.particles) {
      if (Math.hypot(p.x - x, p.y - y) < 24) { victims.push(part); break; }
    }
    if (victims.indexOf(part) >= 0) continue;
    for (const c of part.constraints) {
      if (c.kind === 'rope' || c.kind === 'grab') continue;
      if (distanceToSegment(x, y, c.a.x, c.a.y, c.b.x, c.b.y) < 14) { victims.push(part); break; }
    }
  }
  if (victims.length === 0) return;
  for (const part of victims) erasePart(world, part);
  AudioFX.pop();
  updateHud();
}

function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function pickBallColor() {
  const colors = ['#e2574c', '#4c9be8', '#f2b134', '#58b368', '#9b7ede'];
  return colors[Math.floor(game.rng() * colors.length)];
}

// ---- actions ----

function quake() {
  const world = game.world;
  const rng = game.rng;
  for (const p of world.particles) {
    if (p.invMass === 0) continue;
    p.px -= (rng() - 0.5) * 26;
    p.py -= rng() * 14;
  }
  game.shake = 14;
  AudioFX.noise(0.4, 300, 0.3);
  showToast('Quake! Everything rattles.');
}

function togglePause() {
  game.paused = !game.paused;
  document.getElementById('btn-pause').textContent = game.paused ? '▶ Resume' : '⏸ Pause';
}

function launchKnockdownBall(targetX, targetY) {
  if (game.challenge.id !== 'knockdown') return false;
  if (game.world.ballsLeft <= 0) { showToast('No balls left.'); return true; }
  if (!trySpendPart()) return true;
  game.world.ballsLeft--;
  const ball = makeBall(game.world, 140, 480, 20, '#e2574c');
  const dx = targetX - 140, dy = targetY - 480;
  const d = Math.hypot(dx, dy) || 1;
  const speed = 900;
  ball.center.px = ball.center.x - (dx / d) * speed * STEP;
  ball.center.py = ball.center.y - (dy / d) * speed * STEP;
  AudioFX.pop();
  updateHud();
  return true;
}

// ---- loop ----

function frame(now) {
  if (!game.running) return;
  requestAnimationFrame(frame);
  if (!game.paused) {
    stepWorld(game.world, STEP);
    if (game.startedAt > 0) game.elapsed = (now - game.startedAt) / 1000;
    drainBroken();
    updateEffects(STEP);
    updateStressDisplay();
    checkWinState();
  }
  render();
  updateHudTime();
}

function drainBroken() {
  const world = game.world;
  if (world.broken.length === 0) return;
  for (const c of world.broken) {
    const mx = (c.a.x + c.b.x) / 2, my = (c.a.y + c.b.y) / 2;
    spawnDust(mx, my, 8, '#8a6a42');
    game.breaks++;
  }
  world.broken = [];
  game.shake = Math.max(game.shake, 6);
  AudioFX.snap();
  removeDeadConstraints(world);
}

function updateStressDisplay() {
  for (const c of game.world.constraints) {
    if (c.workThreshold <= 0) { c.displayStress = 0; continue; }
    const target = Math.min(1, (c.loadWork || 0) / c.workThreshold);
    c.displayStress = (c.displayStress || 0) + (target - (c.displayStress || 0)) * 0.25;
  }
  // A random creak while something is heavily loaded.
  game.creakTimer -= STEP;
  if (game.creakTimer <= 0) {
    let maxStress = 0;
    for (const c of game.world.constraints) maxStress = Math.max(maxStress, c.displayStress || 0);
    if (maxStress > 0.7) { AudioFX.creak(); game.creakTimer = 0.4; }
    else game.creakTimer = 0.2;
  }
}

function checkWinState() {
  if (game.won || !game.challenge.checkWin) return;
  if (game.challenge.checkWin(game.world)) {
    game.winFrames++;
    if (game.winFrames > 45) {
      game.won = true;
      const stars = livePlayerParts() <= Math.ceil(game.challenge.budget * 0.6) ? 3
        : (livePlayerParts() <= game.challenge.budget ? 2 : 1);
      spawnConfetti(90);
      AudioFX.chime();
      showWinModal(stars);
    }
  } else {
    game.winFrames = 0;
  }
}

function spawnDust(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    game.dust.push({
      x: x, y: y,
      vx: (game.rng() - 0.5) * 260, vy: -game.rng() * 180,
      life: 0.7 + game.rng() * 0.4, age: 0, color: color, size: 2 + game.rng() * 4,
    });
  }
}

function spawnConfetti(n) {
  const colors = ['#e2574c', '#f2b134', '#58b368', '#4c9be8', '#9b7ede'];
  for (let i = 0; i < n; i++) {
    game.confetti.push({
      x: 100 + game.rng() * 1080, y: -20 - game.rng() * 120,
      vx: (game.rng() - 0.5) * 60, vy: 120 + game.rng() * 160,
      life: 4, age: 0, color: colors[Math.floor(game.rng() * colors.length)],
      size: 5 + game.rng() * 6, spin: game.rng() * 6,
    });
  }
}

function updateEffects(dt) {
  for (const d of game.dust) { d.age += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 500 * dt; }
  game.dust = game.dust.filter(function (d) { return d.age < d.life; });
  for (const c of game.confetti) { c.age += dt; c.x += c.vx * dt; c.y += c.vy * dt; c.spin += dt * 4; }
  game.confetti = game.confetti.filter(function (c) { return c.age < c.life && c.y < CANVAS_H + 40; });
  if (game.shake > 0) game.shake = Math.max(0, game.shake - dt * 30);
}

// ---- rendering ----

function render() {
  const ctx = game.ctx;
  const world = game.world;
  const t = world.time;
  ctx.save();
  if (game.shake > 0) ctx.translate((game.rng() - 0.5) * game.shake, (game.rng() - 0.5) * game.shake);
  drawSky(ctx, t);
  drawGround(ctx);
  drawGoal(ctx, t);
  drawParts(ctx);
  drawParticles(ctx);
  drawDragPreview(ctx);
  drawConfetti(ctx);
  ctx.restore();
}

function drawSky(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  g.addColorStop(0, '#6fb7e0');
  g.addColorStop(0.6, '#a8d8ef');
  g.addColorStop(1, '#eaf6ff');
  ctx.fillStyle = g;
  ctx.fillRect(-20, -20, CANVAS_W + 40, CANVAS_H + 40);
  // Sun.
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath(); ctx.arc(1120, 110, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,217,77,0.25)';
  ctx.beginPath(); ctx.arc(1120, 110, 62, 0, Math.PI * 2); ctx.fill();
  // Clouds drift slowly with world time.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  const clouds = [[180, 120, 90], [520, 80, 70], [860, 160, 110], [300, 220, 60]];
  for (const c of clouds) {
    const cx = ((c[0] + t * 6) % (CANVAS_W + 240)) - 120;
    ctx.beginPath();
    ctx.ellipse(cx, c[1], c[2], 20, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 40, c[1] + 8, c[2] * 0.6, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant hills.
  ctx.fillStyle = '#8fc97e';
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  for (let x = 0; x <= CANVAS_W; x += 40) ctx.lineTo(x, GROUND_Y - 60 - Math.sin(x * 0.006) * 36);
  ctx.lineTo(CANVAS_W, GROUND_Y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7ab86a';
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  for (let x = 0; x <= CANVAS_W; x += 40) ctx.lineTo(x, GROUND_Y - 26 - Math.sin(x * 0.01 + 2) * 18);
  ctx.lineTo(CANVAS_W, GROUND_Y); ctx.closePath(); ctx.fill();
}

function drawGround(ctx) {
  const world = game.world;
  for (const s of world.segments) {
    if (s.kind === 'wall') continue;
    const w = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (s.kind === 'ground') {
      ctx.fillStyle = '#5d8a4a';
      ctx.fillRect(Math.min(s.x1, s.x2) - 4, Math.min(s.y1, s.y2) - 6, w + 8, 10);
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(Math.min(s.x1, s.x2) - 4, Math.min(s.y1, s.y2) + 4, w + 8, CANVAS_H - Math.min(s.y1, s.y2));
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let x = Math.min(s.x1, s.x2) + 20; x < Math.max(s.x1, s.x2); x += 70) {
        ctx.fillRect(x, Math.min(s.y1, s.y2) + 26, 26, 8);
      }
    } else {
      // Ledge: a concrete slab.
      ctx.fillStyle = '#9aa3ad';
      ctx.fillRect(Math.min(s.x1, s.x2) - 4, Math.min(s.y1, s.y2) - 8, w + 8, 16);
      ctx.fillStyle = '#6e7780';
      ctx.fillRect(Math.min(s.x1, s.x2) - 4, Math.min(s.y1, s.y2) + 8, w + 8, 4);
    }
  }
}

function drawGoal(ctx, t) {
  const ch = game.challenge;
  if (ch.id === 'star' && ch.star) {
    const s = ch.star;
    const pulse = 1 + Math.sin(t * 3) * 0.08;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(255,217,77,0.3)';
    ctx.beginPath(); ctx.arc(0, 0, s.r + 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd94d';
    ctx.strokeStyle = '#d9a400';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s.r : s.r * 0.45;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  if (ch.id === 'bridge' && ch.flag) {
    const f = ch.flag;
    ctx.strokeStyle = '#5a4632';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x, f.y - 90); ctx.stroke();
    const wave = Math.sin(t * 5) * 6;
    ctx.fillStyle = '#58b368';
    ctx.beginPath();
    ctx.moveTo(f.x, f.y - 90);
    ctx.lineTo(f.x + 52, f.y - 76 + wave);
    ctx.lineTo(f.x, f.y - 62);
    ctx.closePath(); ctx.fill();
  }
  if (ch.id === 'knockdown') {
    ctx.fillStyle = '#3d4450';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Balls left: ' + (game.world.ballsLeft || 0), 24, 40);
  }
}

function stressColor(base, stress) {
  if (!stress || stress <= 0.25) return base;
  const k = Math.min(1, (stress - 0.25) / 0.75);
  const r = Math.round(226 * k + parseInt(base.slice(1, 3), 16) * (1 - k));
  const g = Math.round(60 * k + parseInt(base.slice(3, 5), 16) * (1 - k));
  const b = Math.round(40 * k + parseInt(base.slice(5, 7), 16) * (1 - k));
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function drawParts(ctx) {
  const world = game.world;
  // Ropes and beams first (lines), then panels, balls and wheels.
  for (const c of world.constraints) {
    if (c.dead || c.kind === 'grab') continue;
    if (c.kind === 'rope') {
      ctx.strokeStyle = MATERIALS.rope.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke();
    }
  }
  for (const c of world.constraints) {
    if (c.dead) continue;
    if (c.kind === 'wood' || c.kind === 'steel' || c.kind === 'plankWood' || c.kind === 'crate') {
      const mat = MATERIALS[c.kind] || MATERIALS.wood;
      const color = stressColor(mat.color, c.displayStress || 0);
      const w = (c.thickness || 7) * 2;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke();
      ctx.strokeStyle = mat.dark;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); ctx.stroke();
      if (c.kind === 'steel') {
        ctx.fillStyle = mat.light;
        ctx.beginPath(); ctx.arc(c.a.x, c.a.y, 3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(c.b.x, c.b.y, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // Crates and planks as filled panels over their edges.
  for (const part of (world.parts || [])) {
    if ((part.kind === 'crate' || part.kind === 'plank') && part.corners) {
      const mat = MATERIALS[part.kind === 'crate' ? 'plankWood' : (part.material || 'plankWood')];
      ctx.fillStyle = mat.color;
      ctx.strokeStyle = mat.dark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(part.corners[0].x, part.corners[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(part.corners[i].x, part.corners[i].y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (part.kind === 'crate') {
        ctx.strokeStyle = mat.dark;
        ctx.beginPath();
        ctx.moveTo(part.corners[0].x, part.corners[0].y); ctx.lineTo(part.corners[2].x, part.corners[2].y);
        ctx.moveTo(part.corners[1].x, part.corners[1].y); ctx.lineTo(part.corners[3].x, part.corners[3].y);
        ctx.stroke();
      }
    }
  }
  // Balls, wheels and wrecking balls.
  for (const part of (world.parts || [])) {
    if (part.kind === 'ball' && part.center) drawBall(ctx, part.center, part.center.radius || 16, part.center.color);
    if (part.kind === 'wheel' && part.center) drawWheel(ctx, part);
    if (part.kind === 'wrecker' && part.center) drawBall(ctx, part.center, 26, '#3a3f4a');
  }
}

function drawBall(ctx, p, radius, color) {
  const g = ctx.createRadialGradient(p.x - radius * 0.35, p.y - radius * 0.35, radius * 0.1, p.x, p.y, radius);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, color);
  g.addColorStop(1, '#333333');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawWheel(ctx, part) {
  const hub = part.center;
  const r = part.radius;
  ctx.fillStyle = '#22262e';
  ctx.beginPath(); ctx.arc(hub.x, hub.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a5160';
  ctx.beginPath(); ctx.arc(hub.x, hub.y, r * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9d2de';
  ctx.lineWidth = 3;
  for (const rim of part.rim) {
    ctx.beginPath(); ctx.moveTo(hub.x, hub.y); ctx.lineTo(rim.x, rim.y); ctx.stroke();
  }
  ctx.fillStyle = '#d9a400';
  ctx.beginPath(); ctx.arc(hub.x, hub.y, 7, 0, Math.PI * 2); ctx.fill();
}

function drawParticles(ctx) {
  for (const d of game.dust) {
    ctx.globalAlpha = Math.max(0, 1 - d.age / d.life);
    ctx.fillStyle = d.color;
    ctx.beginPath(); ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawDragPreview(ctx) {
  const drag = game.drag;
  if (!drag || drag.kind === 'erase') return;
  const mat = MATERIALS[drag.material] || MATERIALS.wood;
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = mat.light;
  ctx.lineWidth = drag.kind === 'plank' ? 26 : 12;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(drag.x0, drag.y0); ctx.lineTo(drag.x1, drag.y1); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = mat.light;
  ctx.beginPath(); ctx.arc(drag.x0, drag.y0, 6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(drag.x1, drag.y1, 6, 0, Math.PI * 2); ctx.fill();
  const len = Math.round(Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0));
  ctx.fillStyle = '#3d4450';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(len + ' px', (drag.x0 + drag.x1) / 2, (drag.y0 + drag.y1) / 2 - 16);
  ctx.restore();
  // Snap hint on the nearest particle.
  const snapped = snapParticle(game.world, drag.x1, drag.y1);
  if (snapped) {
    ctx.strokeStyle = '#ffd94d';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(snapped.x, snapped.y, 12, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawConfetti(ctx) {
  for (const c of game.confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.spin);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}

// ---- HUD ----

function updateHud() {
  const el = function (id) { return document.getElementById(id); };
  const ch = game.challenge;
  if (el('challenge-name')) el('challenge-name').textContent = ch.name;
  if (el('challenge-hint')) el('challenge-hint').textContent = ch.hint;
  if (el('parts-count')) el('parts-count').textContent = 'Parts ' + livePlayerParts() + ' / ' + ch.budget;
  if (el('breaks-count')) el('breaks-count').textContent = 'Breaks ' + game.breaks;
  if (el('tool-name')) el('tool-name').textContent = toolById(game.tool).label;
}

function updateHudTime() {
  const el = document.getElementById('time-display');
  if (!el) return;
  const s = Math.floor(game.elapsed);
  el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function setChallengeButtons() {
  for (const c of CHALLENGES) {
    const btn = document.getElementById('challenge-' + c.id);
    if (btn) btn.classList.toggle('active', game.challenge.id === c.id);
  }
}

function setToolButtons() {
  for (const t of TOOLS) {
    const btn = document.getElementById('tool-' + t.id);
    if (btn) btn.classList.toggle('active', game.tool === t.id);
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(game.toastTimer);
  game.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
}

function showWinModal(stars) {
  const modal = document.getElementById('win-modal');
  const starEl = document.getElementById('win-stars');
  const textEl = document.getElementById('win-text');
  if (!modal) return;
  starEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const mins = Math.floor(game.elapsed / 60), secs = Math.floor(game.elapsed % 60);
  textEl.textContent = game.challenge.name + ' complete in ' + mins + ':' + String(secs).padStart(2, '0')
    + ' with ' + livePlayerParts() + ' parts and ' + game.breaks + ' breaks.';
  modal.classList.add('show');
}

function hideWinModal() {
  const modal = document.getElementById('win-modal');
  if (modal) modal.classList.remove('show');
}

// ---- wiring ----

function selectTool(id) {
  game.tool = id;
  game.drag = null;
  setToolButtons();
  updateHud();
}

function wireUi() {
  for (const t of TOOLS) {
    const btn = document.getElementById('tool-' + t.id);
    if (btn) btn.addEventListener('click', function () { selectTool(t.id); });
  }
  for (const c of CHALLENGES) {
    const btn = document.getElementById('challenge-' + c.id);
    if (btn) btn.addEventListener('click', function () { resetChallenge(c.id); });
  }
  const quakeBtn = document.getElementById('btn-quake');
  if (quakeBtn) quakeBtn.addEventListener('click', quake);
  const pauseBtn = document.getElementById('btn-pause');
  if (pauseBtn) pauseBtn.addEventListener('click', togglePause);
  const clearBtn = document.getElementById('btn-clear');
  if (clearBtn) clearBtn.addEventListener('click', function () { resetChallenge(); });
  const soundBtn = document.getElementById('btn-sound');
  if (soundBtn) soundBtn.addEventListener('click', function () {
    const muted = AudioFX.toggleMute();
    soundBtn.textContent = muted ? '🔇 Sound off' : '🔊 Sound on';
  });
  const gravity = document.getElementById('gravity-range');
  if (gravity) gravity.addEventListener('input', function () {
    game.world.gravity = 1400 * parseFloat(gravity.value);
    document.getElementById('gravity-value').textContent = parseFloat(gravity.value).toFixed(1) + '×';
  });
  const nextBtn = document.getElementById('btn-next');
  if (nextBtn) nextBtn.addEventListener('click', function () {
    const idx = CHALLENGES.indexOf(game.challenge);
    resetChallenge(CHALLENGES[(idx + 1) % CHALLENGES.length].id);
  });
  const keepBtn = document.getElementById('btn-keep');
  if (keepBtn) keepBtn.addEventListener('click', hideWinModal);

  game.canvas.addEventListener('mousedown', onPointerDown);
  game.canvas.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);
  game.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) {
    if (e.key === ' ') { e.preventDefault(); togglePause(); return; }
    if (e.key === 'q' || e.key === 'Q') { quake(); return; }
    if (e.key === 'Escape') { game.drag = null; return; }
    for (const t of TOOLS) if (e.key === t.key) selectTool(t.id);
  });
}

// ---- boot ----

function bootGame() {
  game.canvas = document.getElementById('game-canvas');
  game.ctx = game.canvas.getContext('2d');
  const shot = (window.location.hash || '').match(/shot=(\d)/);
  if (shot) {
    // Screenshot mode: a fixed demo scene, stepped a fixed number of times,
    // rendered once and frozen, so a headless capture is deterministic.
    const demo = demoScene(parseInt(shot[1], 10));
    game.world = demo.world;
    game.challenge = demo.challenge;
    // The demo scenes build their worlds from the challenge setups, so the
    // setup count is whatever the challenge placed before the demo added on.
    game.setupParts = demo.setupParts || 0;
    for (let i = 0; i < demo.steps; i++) stepWorld(game.world, STEP);
    updateStressDisplay();
    wireUi();
    setToolButtons();
    setChallengeButtons();
    updateHud();
    render();
    document.title = 'Tumbleworks — shot ' + shot[1];
    return;
  }
  resetChallenge('star');
  selectTool('beam-wood');
  wireUi();
  game.running = true;
  requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootGame);
  else bootGame();
}
