# Lantern Labyrinth — 24 Mazes, 6 Biomes, 5 Guardian Kinds, 12 Relics

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/lolsjjj/makefun-lantern-labyrinth-20261213/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/lolsjjj/makefun-lantern-labyrinth-20261213/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

A complete maze game for the make.fun "Make the best maze game" bounty. You carry a lantern
through **24 procedurally woven mazes** (recursive backtracker + braided escape loops) across
**6 biomes** — Cinder Vaults, Mosslight Hollow, Frostglass Deep, Tideworn Grotto, Amber Dune
Crypts and Starfall Observatory — hunting the marked **EXIT portal** in every maze.

## What's inside, by the numbers

- **24 mazes** in a campaign with level select, unlock progression, saved best scores and
  **1–3 star clears** (finish, beat par, find every relic).
- **6 biomes**, each with its own palette, wall stone and backdrop glow.
- **5 guardian kinds** — Patroller, Hunter, Sentry, Wanderer, Stalker — each with its own
  patrol beat, sight range, speed and **last-seen-tile memory**: break line of sight and they
  still hunt the tile where they last saw you.
- **4 trap kinds** — spike plate (−1 heart), frost rune (slowed 4s), ember vent (+6s),
  vine snare (3 wasted steps) — revealed as you approach.
- **12 named relics** (Moonpetal Charm, Star Shard, Tide Pearl, …), 3 hidden per maze, +300 each.
- **5 inventory items**: Brass Key (opens the locked door in every maze), Lantern Oil (wider
  light, 20s), Heart Tonic, Exit Compass (glowing way-out path, 6s), Guardian Ward (blocks a hit).
- A **minimap that fills as you explore**, with explored percentage, exit star, locked-door
  marker, relic dots and your position.
- Every run is **timed, step-counted and scored**, with a par time per maze, hearts, an event
  log, pause / restart / mute, win / lose / campaign-complete screens.
- **Keyboard and mouse**: WASD / arrow keys, or click any tile to BFS-pathfind there;
  items on 1–4, P pause, R restart, M mute. Clickable HUD buttons and inventory slots.
- **Synthesized WebAudio sound** — steps, pickups, guardian warnings, door creaks, win arpeggio.
  No audio files, no images, no network, no build step: plain static files under `game/`.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Deterministic screenshot states: `?shot=start|play|deep|end&seed=1` (see `shots.json`).
The cover screenshot (`screenshots/1-cover.jpg`, the `play` state) shows the visible maze,
the marked EXIT, the part-filled minimap, timer / steps / score counters, the lantern-bearer,
and a five-item inventory all at once.

## Hand it in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node standard library only) copies `game/` and `screenshots/` to the output
directory and writes `dossier.json` with the vendored make.fun library in `vendor/`.

## Layout

- `game/index.html` — page shell
- `game/src/main.js` — game state, guardian AI, rendering, HUD, input, screenshot states
- `game/src/maze.js` — seeded maze weaving, BFS distances and pathfinding
- `game/src/biomes.js` — 6 biomes, 24 levels, 5 guardian kinds, 4 traps, 12 relics, 5 items
- `game/src/audio.js` — WebAudio sound synthesis
- `screenshots/` — 4 real browser screenshots (cover first)
- `main.ts`, `serve.ts`, `vendor/makefun-game.ts` — entry program, local server, make.fun library

All names, art and sounds are original. MIT licensed.
