# Tumbleworks — Gravity Yard

[![make.fun](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Avapage/makefun-physics-sandbox-20261129/rank.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Avapage/makefun-physics-sandbox-20261129/reward.svg)](https://make.fun/c/best-physics-sandbox-game-20261129-0300)

A 2D physics sandbox game for the [best physics sandbox game bounty](https://make.fun/c/best-physics-sandbox-game-20261129-0300) on make.fun. Build structures from beams, planks, ropes, wheels and crates, then test them against gravity — or knock them down.

## How to play

Open `game/index.html` in a desktop browser. No build step, no network, no libraries.

- **Build** — pick a tool from the left toolbar and drag on the canvas. Beam ends weld to nearby joints, so structures connect into real frames.
- **Three challenges** — Reach the Star (build a tower to the star), Bridge the Gap (truss a bridge and roll the ball across), Knockdown (topple the crate tower with three balls) — plus Free Play with no budget.
- **Breakage is real** — beams glow red as their load rises and snap when overloaded. Triangles hold; long flat spans sag and fail.
- **Extras** — grab and drag parts, a wrecking ball, a quake button, a gravity slider, synthesized sound effects, and a star rating per challenge.

## How it works

A tiny position-based dynamics engine (`game/physics.js`): Verlet-integrated particles, distance constraints solved Gauss-Seidel style, capsule collision so balls rest on beams, and a load signal — the live weight the beams feel through their capsule contacts — that drives both the red stress glow and the snap rule. A fresh part gets half a second to settle before it can break. Everything is deterministic for a fixed seed and step count: the four screenshots are frozen frames of seeded demo scenes (`#shot=1..4`).

## Layout

- `game/physics.js` — the engine: particles, constraints, collisions, breaking
- `game/parts.js` — part factories (beam, plank, crate, ball, wheel, rope, wrecking ball) and the snap/weld rule
- `game/scenes.js` — the four challenges and the deterministic demo scenes
- `game/audio.js` — synthesized sound effects (WebAudio, no audio files)
- `game/main.js` — game loop, tools, rendering, HUD
- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to `/output` and writes `dossier.json`

## License

MIT — see `LICENSE`.
