// Lantern Labyrinth — 24 procedurally woven mazes across 6 biomes, 5 guardian kinds with
// last-seen-tile memory, 4 trap kinds, 12 named relics, a locked door + brass key in every maze,
// a minimap that fills as you explore, lantern fog-of-war, timed + step-counted + scored runs,
// 1-3 star clears, keyboard AND click-to-pathfind mouse control, synthesized WebAudio sound.
// Deterministic screenshot states: ?shot=start|play|deep|end&seed=1

import { BIOMES, LEVELS, GUARDIAN_KINDS, TRAP_KINDS, RELIC_NAMES, ITEM_DEFS } from './biomes.js';
import { makeRng, weaveMaze, bfsDist, bfsPath, floorTiles, key, DIRS } from './maze.js';
import { sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1) || 1;

const G = {
  screen: 'title',           // title | play | win | lose | campaign
  levelIdx: 0, maze: null, biome: BIOMES[0], level: LEVELS[0],
  player: { x: 1, y: 1, px: 1, py: 1, dir: [1, 0] },
  start: [1, 1], exit: [1, 1], door: null, doorOpen: false,
  items: [], traps: [], guardians: [], explored: new Set(),
  inventory: { key: 0, oil: 0, tonic: 0, compass: 0, ward: 0 },
  relicsFound: 0, hearts: 4, maxHearts: 4,
  score: 0, steps: 0, time: 0, stars: 0, campaignScore: 0,
  log: [], banner: '', bannerT: 0, paused: false,
  pathQueue: [], moveT: 0, slowT: 0, snareSteps: 0, invulnT: 0,
  oilT: 0, compassT: 0, shield: false, shake: 0, flash: 0,
  buttons: [], hoverTile: null, unlocked: 1, best: {},
  lastTs: 0, animT: 0,
};

try {
  const saved = JSON.parse(localStorage.getItem('lantern-labyrinth') || '{}');
  G.unlocked = Math.min(24, Math.max(1, saved.unlocked || 1));
  G.best = saved.best || {};
} catch { /* fresh lantern */ }

function saveProgress() {
  try { localStorage.setItem('lantern-labyrinth', JSON.stringify({ unlocked: G.unlocked, best: G.best })); } catch { /* private mode */ }
}

function say(text) {
  G.log.unshift(text);
  G.log = G.log.slice(0, 5);
  statusEl.textContent = text;
}

function banner(text) { G.banner = text; G.bannerT = 2.6; }

// ---------------------------------------------------------------- level setup
function startLevel(idx, seedBase = SEED) {
  const level = LEVELS[idx];
  G.levelIdx = idx; G.level = level; G.biome = BIOMES[level.biome];
  const rng = makeRng(seedBase * 100003 + idx * 7919 + 17);
  const maze = weaveMaze(level.cols, level.rows, rng);
  G.maze = maze;
  G.start = [1, 1];
  const dist = bfsDist(maze, 1, 1);
  // Exit = farthest reachable tile, so every maze is a real journey.
  let exit = [1, 1], bestD = -1;
  for (const [k, d] of dist) if (d > bestD) { bestD = d; exit = k.split(',').map(Number); }
  G.exit = exit;
  const floors = floorTiles(maze, rng);
  const used = new Set([key(1, 1), key(exit[0], exit[1])]);
  const take = (minDist, maxDist = 1e9) => {
    for (const [x, y] of floors) {
      const d = dist.get(key(x, y)) ?? 0;
      if (!used.has(key(x, y)) && d >= minDist && d <= maxDist) { used.add(key(x, y)); return [x, y]; }
    }
    return null;
  };

  // Locked door: a shortcut/alcove tile whose closing never seals the exit or the key.
  G.door = null; G.doorOpen = false;
  for (const [x, y] of floors) {
    const d = dist.get(key(x, y)) ?? 0;
    if (used.has(key(x, y)) || d < 6) continue;
    const reach = bfsDist(maze, 1, 1, (bx, by) => bx === x && by === y);
    if (reach.has(key(exit[0], exit[1])) && reach.size > floors.length * 0.55) {
      G.door = [x, y]; used.add(key(x, y)); break;
    }
  }

  G.items = [];
  const keyTile = take(4, Math.max(8, bestD * 0.6));
  if (keyTile && G.door) G.items.push({ id: 'key', x: keyTile[0], y: keyTile[1], taken: false });
  const relicPool = [...RELIC_NAMES].sort(() => rng() - 0.5);
  for (let i = 0; i < level.relics; i++) {
    const t = take(Math.floor(bestD * 0.35));
    if (t) G.items.push({ id: 'relic', name: relicPool[i], x: t[0], y: t[1], taken: false });
  }
  for (const id of ['oil', 'tonic', 'compass', 'ward', 'oil', 'tonic']) {
    const t = take(3);
    if (t) G.items.push({ id, x: t[0], y: t[1], taken: false });
  }

  G.traps = [];
  for (let i = 0; i < level.traps; i++) {
    const t = take(5);
    if (t) G.traps.push({ ...TRAP_KINDS[i % TRAP_KINDS.length], x: t[0], y: t[1], sprung: false, seen: false });
  }

  G.guardians = [];
  for (let i = 0; i < level.guardians; i++) {
    const t = take(Math.floor(bestD * 0.45)) || take(6);
    if (!t) break;
    const def = GUARDIAN_KINDS[(idx + i) % GUARDIAN_KINDS.length];
    G.guardians.push({
      ...def, x: t[0], y: t[1], px: t[0], py: t[1], home: t,
      lastSeen: null, memoryLeft: 0, tickT: rng() * def.tick, waypoint: null, chasing: false,
    });
  }

  G.player = { x: 1, y: 1, px: 1, py: 1, dir: [1, 0] };
  G.inventory = { key: 0, oil: 1, tonic: 0, compass: 0, ward: 0 };
  G.relicsFound = 0; G.hearts = G.maxHearts;
  G.steps = 0; G.time = 0; G.stars = 0;
  G.pathQueue = []; G.moveT = 0; G.slowT = 0; G.snareSteps = 0; G.invulnT = 0;
  G.oilT = 0; G.compassT = 0; G.shield = false; G.paused = false; G.shake = 0;
  G.explored = new Set();
  revealAround(1, 1);
  G.log = [];
  say(`Maze ${level.n}/24 — ${level.title}. Find the glowing EXIT portal.`);
  if (G.door) say('A locked door blocks a shortcut. The Brass Key is somewhere in the maze.');
  G.screen = 'play';
}

function visionRadius() { return G.oilT > 0 ? 6.5 : 4.2; }

function revealAround(x, y) {
  const r = Math.ceil(visionRadius());
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dy * dy <= visionRadius() * visionRadius()) G.explored.add(key(x + dx, y + dy));
  }
}

const doorBlocked = (x, y) => !G.doorOpen && G.door && G.door[0] === x && G.door[1] === y;

// ---------------------------------------------------------------- gameplay
function tryStep(dx, dy) {
  if (G.screen !== 'play' || G.paused) return false;
  const nx = G.player.x + dx, ny = G.player.y + dy;
  G.player.dir = [dx, dy];
  if (G.snareSteps > 0) {
    G.snareSteps--; G.steps++;
    say(`Vine snare! ${G.snareSteps} wasted step${G.snareSteps === 1 ? '' : 's'} left.`);
    sfx.trap(); return true;
  }
  if (doorBlocked(nx, ny)) {
    if (G.inventory.key > 0) {
      G.inventory.key--; G.doorOpen = true; G.score += 150;
      banner('Locked door opened  +150');
      say('Brass Key turns. The locked door swings open (+150).');
      sfx.door();
    } else {
      say('Locked door. You need the Brass Key.');
      sfx.bump();
    }
    return false;
  }
  if (nx < 0 || ny < 0 || nx >= G.maze.W || ny >= G.maze.H || G.maze.wall[ny][nx]) { sfx.bump(); return false; }
  G.player.x = nx; G.player.y = ny; G.steps++;
  revealAround(nx, ny);
  sfx.step();
  onEnterTile(nx, ny);
  return true;
}

function onEnterTile(x, y) {
  for (const item of G.items) {
    if (item.taken || item.x !== x || item.y !== y) continue;
    item.taken = true;
    if (item.id === 'relic') {
      G.relicsFound++; G.score += 300;
      banner(`Relic found: ${item.name}  +300`);
      say(`Relic ${G.relicsFound}/${G.level.relics}: ${item.name} (+300).`);
      sfx.relic();
    } else {
      G.inventory[item.id]++;
      const def = ITEM_DEFS.find((d) => d.id === item.id);
      banner(`${def.name} picked up`);
      say(`${def.name} — ${def.blurb}.`);
      if (item.id === 'key') sfx.key(); else sfx.pickup();
    }
  }
  for (const trap of G.traps) {
    if (trap.sprung || trap.x !== x || trap.y !== y) continue;
    trap.sprung = true; trap.seen = true; G.shake = 0.35; G.flash = 0.25;
    if (trap.kind === 'spike') { hurt('Spike plate!'); }
    else if (trap.kind === 'frost') { G.slowT = 4; say('Frost rune — you are slowed for 4s.'); sfx.trap(); }
    else if (trap.kind === 'ember') { G.time += 6; say('Ember vent — +6s on the clock.'); sfx.trap(); }
    else { G.snareSteps = 3; say('Vine snare — your next 3 steps are wasted.'); sfx.trap(); }
  }
  checkGuardianTouch();
  if (x === G.exit[0] && y === G.exit[1]) winLevel();
}

function hurt(cause) {
  if (G.invulnT > 0) return;
  if (G.shield) {
    G.shield = false; G.invulnT = 2;
    banner('Guardian Ward blocked the hit!');
    say('Your Guardian Ward shatters, but you are unharmed.');
    sfx.use(); return;
  }
  G.hearts--; G.invulnT = 2.5; G.shake = 0.5; G.flash = 0.4; G.score = Math.max(0, G.score - 100);
  say(`${cause} ${G.hearts} heart${G.hearts === 1 ? '' : 's'} left (-100).`);
  sfx.hurt();
  if (G.hearts <= 0) {
    G.screen = 'lose'; sfx.lose();
    say('The lantern goes out...');
  } else {
    // Knocked back to the entrance; explored map and relics are kept.
    G.player.x = G.start[0]; G.player.y = G.start[1];
    G.player.px = G.start[0]; G.player.py = G.start[1];
    G.pathQueue = [];
    revealAround(G.player.x, G.player.y);
  }
}

function checkGuardianTouch() {
  for (const g of G.guardians) {
    if (g.x === G.player.x && g.y === G.player.y) { hurt(`${g.kind} caught you!`); return; }
  }
}

function guardianTick(g) {
  const distP = bfsDist(G.maze, G.player.x, G.player.y, doorBlocked);
  const dHere = distP.get(key(g.x, g.y));
  const sees = dHere !== undefined && dHere <= g.aggro;
  if (sees) {
    if (!g.chasing) { say(`${g.kind} spotted you — it remembers your last seen tile!`); sfx.warn(); }
    g.lastSeen = [G.player.x, G.player.y];
    g.memoryLeft = g.memory;
    g.chasing = true;
  } else if (g.memoryLeft > 0) {
    g.memoryLeft--;
    if (g.memoryLeft === 0) { g.chasing = false; g.lastSeen = null; }
  }
  let target = null;
  if (g.chasing && g.lastSeen) target = g.lastSeen;
  else {
    if (!g.waypoint || (g.x === g.waypoint[0] && g.y === g.waypoint[1])) {
      const near = bfsDist(G.maze, g.home[0], g.home[1], doorBlocked);
      const options = [...near.entries()].filter(([, d]) => d >= 3 && d <= 9);
      if (options.length) g.waypoint = options[Math.floor(Math.random() * options.length)][0].split(',').map(Number);
    }
    target = g.waypoint;
  }
  if (!target) return;
  const path = bfsPath(G.maze, g.x, g.y, target[0], target[1], doorBlocked);
  if (path && path.length) { [g.x, g.y] = path[0]; }
  checkGuardianTouch();
}

function useItem(id) {
  if (G.screen !== 'play' || G.paused || G.inventory[id] <= 0) return;
  if (id === 'oil') { G.oilT = 20; revealAround(G.player.x, G.player.y); say('Lantern Oil — your light widens for 20s.'); }
  else if (id === 'tonic') {
    if (G.hearts >= G.maxHearts) { say('Hearts already full.'); return; }
    G.hearts++; say(`Heart Tonic — back to ${G.hearts} hearts.`);
  }
  else if (id === 'compass') { G.compassT = 6; say('Exit Compass — the way out glows for 6s.'); }
  else if (id === 'ward') { G.shield = true; say('Guardian Ward raised — it will block one hit.'); }
  else return;
  G.inventory[id]--;
  sfx.use();
}

function winLevel() {
  const timeBonus = Math.max(0, Math.round((G.level.par * 1.6 - G.time) * 5));
  const heartBonus = G.hearts * 100;
  G.score += 500 + timeBonus + heartBonus;
  G.stars = 1 + (G.time <= G.level.par ? 1 : 0) + (G.relicsFound >= G.level.relics ? 1 : 0);
  G.campaignScore += G.score;
  G.unlocked = Math.max(G.unlocked, Math.min(24, G.levelIdx + 2));
  const prev = G.best[G.level.n] || 0;
  if (G.score > prev) G.best[G.level.n] = G.score;
  saveProgress();
  G.bannerT = 0;
  G.screen = G.levelIdx === 23 ? 'campaign' : 'win';
  sfx.win();
  say(`Maze ${G.level.n} cleared in ${fmtTime(G.time)} with ${G.steps} steps — ${G.stars} star${G.stars === 1 ? '' : 's'}!`);
}

function fmtTime(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- input
const held = new Set();
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'm') { setMuted(!isMuted()); say(isMuted() ? 'Sound off.' : 'Sound on.'); return; }
  if (G.screen === 'title') {
    if (k === 'enter' || k === ' ') startLevel(Math.min(G.unlocked - 1, 23));
    return;
  }
  if (G.screen === 'win' || G.screen === 'campaign') {
    if (k === 'enter' || k === ' ') { if (G.screen === 'campaign') G.screen = 'title'; else startLevel(G.levelIdx + 1); }
    if (k === 'r') startLevel(G.levelIdx);
    return;
  }
  if (G.screen === 'lose') {
    if (k === 'enter' || k === ' ' || k === 'r') startLevel(G.levelIdx);
    return;
  }
  if (k === 'p' || k === 'escape') { G.paused = !G.paused; return; }
  if (k === 'r') { startLevel(G.levelIdx); return; }
  if (k === '1') useItem('oil');
  if (k === '2') useItem('tonic');
  if (k === '3') useItem('compass');
  if (k === '4') useItem('ward');
  held.add(k);
});
window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));

let boardRect = { x: 0, y: 0, tile: 24 };
canvas.addEventListener('mousemove', (e) => {
  const tx = Math.floor((e.clientX - boardRect.x) / boardRect.tile);
  const ty = Math.floor((e.clientY - boardRect.y) / boardRect.tile);
  G.hoverTile = (G.maze && tx >= 0 && ty >= 0 && tx < G.maze.W && ty < G.maze.H) ? [tx, ty] : null;
});
canvas.addEventListener('click', (e) => {
  for (const b of G.buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) { b.fn(); return; }
  }
  if (G.screen !== 'play' || G.paused || !G.hoverTile) return;
  const [tx, ty] = G.hoverTile;
  if (G.maze.wall[ty][tx] && !doorBlocked(tx, ty)) return;
  // Click-to-pathfind: BFS route (through the locked door only with the key in hand).
  const blocked = G.inventory.key > 0 ? () => false : doorBlocked;
  const path = bfsPath(G.maze, G.player.x, G.player.y, tx, ty, blocked);
  if (path) { G.pathQueue = path; say(`Path marked — ${path.length} steps.`); }
});

// ---------------------------------------------------------------- update
function update(dt) {
  G.animT += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  if (G.shake > 0) G.shake -= dt;
  if (G.flash > 0) G.flash -= dt;
  if (!G.maze) return;
  // Smooth-glide sprites toward their logical tiles.
  const glide = Math.min(1, dt * 10);
  G.player.px += (G.player.x - G.player.px) * glide;
  G.player.py += (G.player.y - G.player.py) * glide;
  for (const g of G.guardians) { g.px += (g.x - g.px) * glide; g.py += (g.y - g.py) * glide; }
  if (G.screen !== 'play' || G.paused || SHOT) return;

  G.time += dt;
  if (G.slowT > 0) G.slowT -= dt;
  if (G.invulnT > 0) G.invulnT -= dt;
  if (G.oilT > 0) G.oilT -= dt;
  if (G.compassT > 0) G.compassT -= dt;

  G.moveT -= dt;
  const stepInterval = G.slowT > 0 ? 0.30 : 0.16;
  if (G.moveT <= 0) {
    let moved = false;
    const dirs = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
    for (const k of held) if (dirs[k]) { G.pathQueue = []; moved = tryStep(dirs[k][0], dirs[k][1]); break; }
    if (!moved && G.pathQueue.length) {
      const [nx, ny] = G.pathQueue[0];
      if (tryStep(nx - G.player.x, ny - G.player.y)) G.pathQueue.shift();
      else G.pathQueue = [];
      moved = true;
    }
    if (moved) G.moveT = stepInterval;
  }

  for (const g of G.guardians) {
    g.tickT -= dt;
    if (g.tickT <= 0) { g.tickT = g.tick; guardianTick(g); if (G.screen !== 'play') return; }
  }
  for (const trap of G.traps) {
    if (!trap.sprung && Math.abs(trap.x - G.player.x) + Math.abs(trap.y - G.player.y) <= 2) trap.seen = true;
  }
}

// ---------------------------------------------------------------- drawing helpers
function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function text(str, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function panel(x, y, w, h, fill = 'rgba(13,17,28,0.88)', stroke = 'rgba(255,255,255,0.14)') {
  rr(x, y, w, h, 14); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke();
}
function button(x, y, w, h, label, fn, accent = '#ffd166') {
  rr(x, y, w, h, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 1.2; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, 14, '#f5f1e6', 'center', 700);
  G.buttons.push({ x, y, w, h, fn });
}

function drawItemIcon(id, cx, cy, s, color) {
  ctx.save(); ctx.translate(cx, cy);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(2, s * 0.12);
  if (id === 'key') {
    ctx.beginPath(); ctx.arc(-s * 0.25, 0, s * 0.3, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 0.55, 0); ctx.moveTo(s * 0.35, 0); ctx.lineTo(s * 0.35, s * 0.3);
    ctx.moveTo(s * 0.55, 0); ctx.lineTo(s * 0.55, s * 0.38); ctx.stroke();
  } else if (id === 'oil') {
    rr(-s * 0.28, -s * 0.1, s * 0.56, s * 0.6, s * 0.14); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -s * 0.55); ctx.quadraticCurveTo(s * 0.25, -s * 0.15, 0, -s * 0.08);
    ctx.quadraticCurveTo(-s * 0.25, -s * 0.15, 0, -s * 0.55); ctx.fill();
  } else if (id === 'tonic') {
    ctx.beginPath();
    ctx.moveTo(0, s * 0.5);
    ctx.bezierCurveTo(-s * 0.7, 0, -s * 0.35, -s * 0.55, 0, -s * 0.2);
    ctx.bezierCurveTo(s * 0.35, -s * 0.55, s * 0.7, 0, 0, s * 0.5);
    ctx.fill();
  } else if (id === 'compass') {
    ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -s * 0.38); ctx.lineTo(s * 0.14, 0); ctx.lineTo(0, s * 0.38); ctx.lineTo(-s * 0.14, 0);
    ctx.closePath(); ctx.fill();
  } else if (id === 'ward') {
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.55); ctx.lineTo(s * 0.45, -s * 0.35); ctx.lineTo(s * 0.45, s * 0.1);
    ctx.quadraticCurveTo(s * 0.45, s * 0.45, 0, s * 0.6);
    ctx.quadraticCurveTo(-s * 0.45, s * 0.45, -s * 0.45, s * 0.1);
    ctx.lineTo(-s * 0.45, -s * 0.35); ctx.closePath(); ctx.fill();
  } else if (id === 'relic') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 ? s * 0.26 : s * 0.55;
      const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawPlayer(cx, cy, s) {
  const bob = Math.sin(G.animT * 6) * s * 0.03;
  ctx.save(); ctx.translate(cx, cy + bob);
  if (G.invulnT > 0 && Math.floor(G.animT * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  // Lantern glow
  const glow = ctx.createRadialGradient(s * 0.42, s * 0.1, 2, s * 0.42, s * 0.1, s * 1.5);
  glow.addColorStop(0, 'rgba(255,190,80,0.55)'); glow.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(s * 0.42, s * 0.1, s * 1.5, 0, 7); ctx.fill();
  // Cloak
  ctx.fillStyle = '#2a9d8f';
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.52);
  ctx.quadraticCurveTo(s * 0.42, -s * 0.1, s * 0.36, s * 0.52);
  ctx.lineTo(-s * 0.36, s * 0.52);
  ctx.quadraticCurveTo(-s * 0.42, -s * 0.1, 0, -s * 0.52);
  ctx.fill();
  ctx.fillStyle = '#1d7268';
  ctx.beginPath(); ctx.arc(0, -s * 0.34, s * 0.30, Math.PI, 0); ctx.fill();
  // Face + eyes look toward travel direction
  ctx.fillStyle = '#ffe0bd';
  ctx.beginPath(); ctx.arc(0, -s * 0.26, s * 0.22, 0, 7); ctx.fill();
  ctx.fillStyle = '#22223b';
  const ex = G.player.dir[0] * s * 0.05, ey = G.player.dir[1] * s * 0.04;
  ctx.beginPath(); ctx.arc(-s * 0.08 + ex, -s * 0.27 + ey, s * 0.035, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.08 + ex, -s * 0.27 + ey, s * 0.035, 0, 7); ctx.fill();
  // Scarf + lantern in hand
  ctx.fillStyle = '#e76f51'; rr(-s * 0.2, -s * 0.08, s * 0.4, s * 0.13, s * 0.06); ctx.fill();
  ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.beginPath(); ctx.moveTo(s * 0.28, s * 0.12); ctx.lineTo(s * 0.42, s * 0.02); ctx.stroke();
  ctx.fillStyle = '#ffd166'; rr(s * 0.32, -s * 0.02, s * 0.2, s * 0.26, 3); ctx.fill();
  ctx.strokeStyle = '#6d4c41'; ctx.lineWidth = 2; ctx.stroke();
  if (G.shield) {
    ctx.strokeStyle = 'rgba(76,201,240,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, s * 0.62, 0, 7); ctx.stroke();
  }
  ctx.restore();
}

function drawGuardian(g, cx, cy, s) {
  ctx.save(); ctx.translate(cx, cy + Math.sin(G.animT * 4 + g.home[0]) * s * 0.03);
  ctx.fillStyle = g.color;
  ctx.beginPath();
  ctx.moveTo(-s * 0.38, s * 0.45);
  ctx.quadraticCurveTo(-s * 0.45, -s * 0.4, 0, -s * 0.48);
  ctx.quadraticCurveTo(s * 0.45, -s * 0.4, s * 0.38, s * 0.45);
  for (let i = 0; i < 4; i++) {
    const x0 = s * 0.38 - i * s * 0.19;
    ctx.lineTo(x0 - s * 0.095, s * 0.30); ctx.lineTo(x0 - s * 0.19, s * 0.45);
  }
  ctx.closePath(); ctx.fill();
  // Horns
  ctx.strokeStyle = g.color; ctx.lineWidth = Math.max(3, s * 0.1); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-s * 0.28, -s * 0.38); ctx.quadraticCurveTo(-s * 0.5, -s * 0.55, -s * 0.42, -s * 0.72); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s * 0.28, -s * 0.38); ctx.quadraticCurveTo(s * 0.5, -s * 0.55, s * 0.42, -s * 0.72); ctx.stroke();
  // Eyes: angry when chasing, sleepy on patrol
  ctx.fillStyle = g.eye;
  ctx.beginPath(); ctx.arc(-s * 0.15, -s * 0.12, s * 0.11, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.15, -s * 0.12, s * 0.11, 0, 7); ctx.fill();
  ctx.fillStyle = '#1a1a2e';
  const look = g.chasing ? Math.sign(G.player.x - g.x) * s * 0.04 : 0;
  ctx.beginPath(); ctx.arc(-s * 0.15 + look, -s * 0.12, s * 0.05, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.15 + look, -s * 0.12, s * 0.05, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.beginPath();
  if (g.chasing) { ctx.moveTo(-s * 0.28, -s * 0.32); ctx.lineTo(-s * 0.04, -s * 0.24); ctx.moveTo(s * 0.28, -s * 0.32); ctx.lineTo(s * 0.04, -s * 0.24); }
  else { ctx.moveTo(-s * 0.28, -s * 0.26); ctx.lineTo(-s * 0.04, -s * 0.26); ctx.moveTo(s * 0.04, -s * 0.26); ctx.lineTo(s * 0.28, -s * 0.26); }
  ctx.stroke();
  if (g.chasing) text('!', 0, -s * 0.85, Math.max(16, s * 0.55), '#ff4757', 'center', 900);
  ctx.restore();
}

// ---------------------------------------------------------------- board + HUD
function drawBoard(bx, by, tile) {
  const { maze, biome } = G;
  boardRect = { x: bx, y: by, tile };
  const shakeX = G.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
  ctx.save(); ctx.translate(shakeX, 0);
  panel(bx - 10, by - 10, maze.W * tile + 20, maze.H * tile + 20, 'rgba(8,10,18,0.92)', biome.accent + '55');

  for (let y = 0; y < maze.H; y++) for (let x = 0; x < maze.W; x++) {
    const px = bx + x * tile, py = by + y * tile;
    const explored = G.explored.has(key(x, y));
    const dPlayer = Math.hypot(x - G.player.px, y - G.player.py);
    const lit = dPlayer <= visionRadius();
    if (maze.wall[y][x]) {
      ctx.fillStyle = explored || lit ? biome.wall : '#232c42';
      rr(px + 1, py + 1, tile - 2, tile - 2, Math.min(6, tile * 0.18)); ctx.fill();
      if (explored || lit) {
        ctx.fillStyle = biome.wallTop;
        rr(px + 2, py + 2, tile - 4, Math.max(3, tile * 0.30), Math.min(5, tile * 0.15)); ctx.fill();
        // deterministic stone speckles
        const h = (x * 73856093) ^ (y * 19349663);
        ctx.fillStyle = 'rgba(255,255,255,0.13)';
        ctx.beginPath(); ctx.arc(px + tile * (0.25 + (h % 50) / 100), py + tile * 0.62, Math.max(1.2, tile * 0.05), 0, 7); ctx.fill();
      }
    } else {
      ctx.fillStyle = (x + y) % 2 ? biome.floorA : biome.floorB;
      if (!explored && !lit) ctx.fillStyle = '#151a28';
      ctx.fillRect(px, py, tile, tile);
      if (!lit && explored) { ctx.fillStyle = 'rgba(4,6,12,0.45)'; ctx.fillRect(px, py, tile, tile); }
    }
  }

  const cx = (x) => bx + (x + 0.5) * tile;
  const cy = (y) => by + (y + 0.5) * tile;

  // Compass path to the exit
  if (G.compassT > 0) {
    const path = bfsPath(maze, G.player.x, G.player.y, G.exit[0], G.exit[1], doorBlocked);
    if (path) {
      ctx.fillStyle = '#06d6a0';
      for (const [x, y] of path) { ctx.beginPath(); ctx.arc(cx(x), cy(y), Math.max(2.5, tile * 0.11), 0, 7); ctx.fill(); }
    }
  }
  // Click-to-move queued path
  if (G.pathQueue.length) {
    ctx.fillStyle = 'rgba(255,209,102,0.85)';
    for (const [x, y] of G.pathQueue) { ctx.beginPath(); ctx.arc(cx(x), cy(y), Math.max(2, tile * 0.08), 0, 7); ctx.fill(); }
  }
  if (G.hoverTile && G.screen === 'play') {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
    ctx.strokeRect(bx + G.hoverTile[0] * tile + 2, by + G.hoverTile[1] * tile + 2, tile - 4, tile - 4);
  }

  // Entrance marker
  text('IN', cx(G.start[0]), cy(G.start[1]) + tile * 0.28, Math.max(9, tile * 0.34), 'rgba(255,255,255,0.55)', 'center', 800);

  // Locked door
  if (G.door && !G.doorOpen) {
    const [dx, dy] = G.door;
    ctx.fillStyle = '#7f5539';
    rr(bx + dx * tile + 2, by + dy * tile + 2, tile - 4, tile - 4, 4); ctx.fill();
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(cx(dx), cy(dy) - tile * 0.08, tile * 0.13, 0, 7); ctx.fill();
    ctx.fillRect(cx(dx) - 2, cy(dy), 4, tile * 0.22);
    text('LOCKED', cx(dx), cy(dy) - tile * 0.62, Math.max(9, tile * 0.32), '#ffd166', 'center', 800);
  }

  // Traps (revealed when near or sprung)
  for (const trap of G.traps) {
    if (!trap.seen && !trap.sprung) continue;
    ctx.save(); ctx.translate(cx(trap.x), cy(trap.y));
    ctx.globalAlpha = trap.sprung ? 0.45 : 0.95;
    ctx.strokeStyle = trap.color; ctx.fillStyle = trap.color; ctx.lineWidth = 2;
    if (trap.kind === 'spike') {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(i * tile * 0.24 - tile * 0.1, tile * 0.28);
        ctx.lineTo(i * tile * 0.24, -tile * 0.28); ctx.lineTo(i * tile * 0.24 + tile * 0.1, tile * 0.28);
        ctx.closePath(); ctx.fill();
      }
    } else if (trap.kind === 'frost') {
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -tile * 0.3, Math.sin(a) * -tile * 0.3);
        ctx.lineTo(Math.cos(a) * tile * 0.3, Math.sin(a) * tile * 0.3);
        ctx.stroke();
      }
    } else if (trap.kind === 'ember') {
      ctx.beginPath(); ctx.arc(0, tile * 0.08, tile * 0.24, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd60a';
      ctx.beginPath(); ctx.arc(0, -tile * 0.1, tile * 0.13, 0, 7); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, tile * 0.3, 0.4, 5.2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, tile * 0.18, 2.4, 7.2); ctx.stroke();
    }
    ctx.restore();
  }

  // Items + relics (only where explored or lit)
  for (const item of G.items) {
    if (item.taken) continue;
    const near = Math.hypot(item.x - G.player.px, item.y - G.player.py) <= visionRadius() + 0.5;
    if (!near && !G.explored.has(key(item.x, item.y))) continue;
    const bob = Math.sin(G.animT * 3 + item.x * 1.7 + item.y) * tile * 0.05;
    const def = ITEM_DEFS.find((d) => d.id === item.id);
    const color = item.id === 'relic' ? '#ffe66d' : def.color;
    const halo = ctx.createRadialGradient(cx(item.x), cy(item.y), 1, cx(item.x), cy(item.y), tile * 0.55);
    halo.addColorStop(0, color + '66'); halo.addColorStop(1, color + '00');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx(item.x), cy(item.y), tile * 0.55, 0, 7); ctx.fill();
    drawItemIcon(item.id, cx(item.x), cy(item.y) + bob, tile * 0.72, color);
    if (item.id === 'key') text('KEY', cx(item.x), cy(item.y) - tile * 0.55, Math.max(9, tile * 0.32), '#ffd166', 'center', 800);
    if (item.id === 'relic') text('RELIC', cx(item.x), cy(item.y) - tile * 0.55, Math.max(9, tile * 0.32), '#ffe66d', 'center', 800);
  }

  // EXIT portal — always marked, beacon visible across the maze
  {
    const [ex, ey] = G.exit;
    const pulse = 1 + Math.sin(G.animT * 4) * 0.08;
    const beam = ctx.createLinearGradient(0, by, 0, cy(ey));
    beam.addColorStop(0, 'rgba(6,214,160,0)');
    beam.addColorStop(1, 'rgba(6,214,160,0.35)');
    ctx.fillStyle = beam;
    ctx.fillRect(cx(ex) - tile * 0.16, by, tile * 0.32, cy(ey) - by);
    const halo = ctx.createRadialGradient(cx(ex), cy(ey), 2, cx(ex), cy(ey), tile * 1.1 * pulse);
    halo.addColorStop(0, 'rgba(6,214,160,0.75)'); halo.addColorStop(1, 'rgba(6,214,160,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx(ex), cy(ey), tile * 1.1 * pulse, 0, 7); ctx.fill();
    ctx.strokeStyle = '#06d6a0'; ctx.lineWidth = Math.max(3, tile * 0.12);
    ctx.beginPath(); ctx.ellipse(cx(ex), cy(ey), tile * 0.34 * pulse, tile * 0.44 * pulse, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#d8fff3'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx(ex), cy(ey), tile * 0.2, tile * 0.3, 0, 0, 7); ctx.stroke();
    // EXIT label with backing pill so it reads at any size
    const label = 'EXIT';
    ctx.font = `900 ${Math.max(12, tile * 0.42)}px system-ui, sans-serif`;
    const lw = ctx.measureText(label).width + 14;
    rr(cx(ex) - lw / 2, cy(ey) - tile * 0.95, lw, Math.max(18, tile * 0.58), 8);
    ctx.fillStyle = '#063f31'; ctx.fill();
    ctx.strokeStyle = '#06d6a0'; ctx.lineWidth = 1.5; ctx.stroke();
    text(label, cx(ex), cy(ey) - tile * 0.95 + Math.max(18, tile * 0.58) / 2, Math.max(12, tile * 0.42), '#a7f3d0', 'center', 900);
  }

  for (const g of G.guardians) {
    const near = Math.hypot(g.px - G.player.px, g.py - G.player.py) <= visionRadius() + 1;
    if (!near && !G.explored.has(key(g.x, g.y))) continue;
    drawGuardian(g, cx(g.px), cy(g.py), tile * 0.95);
  }

  drawPlayer(cx(G.player.px), cy(G.player.py), tile * 0.95);
  text('YOU', cx(G.player.px), cy(G.player.py) - tile * 0.78, Math.max(10, tile * 0.36), '#ffffff', 'center', 900);

  // Lantern vignette
  const vg = ctx.createRadialGradient(cx(G.player.px), cy(G.player.py), tile * 2.2, cx(G.player.px), cy(G.player.py), tile * (visionRadius() + 2.4));
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2,4,10,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(bx, by, maze.W * tile, maze.H * tile);
  ctx.restore();
}

function drawMinimap(x, y, w) {
  const { maze, biome } = G;
  const tile = Math.min(w / maze.W, 150 / maze.H);
  const mw = maze.W * tile, mh = maze.H * tile;
  text('MAP — fills as you explore', x, y + 8, 12, biome.accent, 'left', 800);
  const exploredCount = [...G.explored].filter((k) => {
    const [ex, ey] = k.split(',').map(Number);
    return ex >= 0 && ey >= 0 && ex < maze.W && ey < maze.H;
  }).length;
  const pct = Math.round(100 * exploredCount / (maze.W * maze.H));
  text(`${pct}% explored`, x + w, y + 8, 12, '#cfd8dc', 'right', 700);
  const ox = x + (w - mw) / 2, oy = y + 20;
  rr(ox - 5, oy - 5, mw + 10, mh + 10, 10);
  ctx.fillStyle = 'rgba(5,8,14,0.95)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.stroke();
  for (let ty = 0; ty < maze.H; ty++) for (let tx = 0; tx < maze.W; tx++) {
    if (!G.explored.has(key(tx, ty))) continue;
    ctx.fillStyle = maze.wall[ty][tx] ? biome.wallTop : '#e8e3d5';
    ctx.fillRect(ox + tx * tile, oy + ty * tile, Math.max(1, tile - 0.5), Math.max(1, tile - 0.5));
  }
  // Exit star + door + player dot always marked on the map
  drawItemIcon('relic', ox + (G.exit[0] + 0.5) * tile, oy + (G.exit[1] + 0.5) * tile, Math.max(10, tile * 1.6), '#06d6a0');
  if (G.door && !G.doorOpen) {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(ox + G.door[0] * tile - 1, oy + G.door[1] * tile - 1, tile + 2, tile + 2);
  }
  for (const item of G.items) {
    if (item.taken || item.id !== 'relic' || !G.explored.has(key(item.x, item.y))) continue;
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath(); ctx.arc(ox + (item.x + 0.5) * tile, oy + (item.y + 0.5) * tile, 2.5, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#2a9d8f'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ox + (G.player.px + 0.5) * tile, oy + (G.player.py + 0.5) * tile, Math.max(3.5, tile * 0.55), 0, 7);
  ctx.fill(); ctx.stroke();
  return mh + 30;
}

function drawHud(x, y, w, h) {
  const { biome, level } = G;
  panel(x, y, w, h);
  let cy = y + 16;
  cy += drawMinimap(x + 16, cy, w - 32) + 6;

  // Hearts + relics + status chips
  for (let i = 0; i < G.maxHearts; i++) {
    drawItemIcon('tonic', x + 30 + i * 30, cy + 10, 24, i < G.hearts ? '#ef476f' : 'rgba(255,255,255,0.18)');
  }
  text(`Relics ${G.relicsFound}/${level.relics}`, x + w - 16, cy + 10, 15, '#ffe66d', 'right', 800);
  cy += 34;
  const chips = [];
  if (G.shield) chips.push('Ward up');
  if (G.oilT > 0) chips.push(`Oil ${Math.ceil(G.oilT)}s`);
  if (G.compassT > 0) chips.push(`Compass ${Math.ceil(G.compassT)}s`);
  if (G.slowT > 0) chips.push(`Slowed ${Math.ceil(G.slowT)}s`);
  if (G.snareSteps > 0) chips.push(`Snared ${G.snareSteps}`);
  if (G.door) chips.push(G.doorOpen ? 'Door open' : 'Door locked');
  text(chips.length ? chips.join('   ·   ') : 'Lantern steady. Guardians patrol the dark.', x + 16, cy, 12.5, '#a8dadc', 'left', 600);
  cy += 24;

  // Inventory: 5 slots, click or hotkey to use
  text('INVENTORY — click or press 1-4 to use', x + 16, cy, 12, biome.accent, 'left', 800);
  cy += 12;
  const slotW = (w - 32 - 4 * 8) / 5;
  ITEM_DEFS.forEach((def, i) => {
    const sx = x + 16 + i * (slotW + 8);
    const count = G.inventory[def.id];
    rr(sx, cy, slotW, 64, 10);
    ctx.fillStyle = count > 0 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)'; ctx.fill();
    ctx.strokeStyle = count > 0 ? def.color : 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1.4; ctx.stroke();
    drawItemIcon(def.id, sx + slotW / 2, cy + 22, 30, count > 0 ? def.color : 'rgba(255,255,255,0.25)');
    text(`x${count}`, sx + slotW / 2, cy + 44, 13, count > 0 ? '#ffffff' : 'rgba(255,255,255,0.4)', 'center', 800);
    text(def.hotkey, sx + slotW / 2, cy + 57, 10, 'rgba(255,255,255,0.55)', 'center', 700);
    if (def.id !== 'key' && count > 0) G.buttons.push({ x: sx, y: cy, w: slotW, h: 64, fn: () => useItem(def.id) });
  });
  cy += 72;
  text('Key · Oil · Tonic · Compass · Ward', x + w / 2, cy, 11.5, 'rgba(255,255,255,0.6)', 'center', 600);
  cy += 22;

  // Quest + guardian roster
  text('QUEST', x + 16, cy, 12, biome.accent, 'left', 800);
  cy += 18;
  const quest = G.door && !G.doorOpen && G.inventory.key === 0
    ? 'Find the Brass Key, open the door, reach EXIT.'
    : `Reach EXIT. Par ${fmtTime(level.par)} · ${level.guardians} guardians · ${level.traps} traps.`;
  text(quest, x + 16, cy, 13, '#f1faee', 'left', 600);
  cy += 22;
  const kindList = [...new Set(G.guardians.map((g) => g.kind))];
  const kinds = kindList.length > 3 ? kindList.slice(0, 3).join(', ') + ` +${kindList.length - 3} kinds` : kindList.join(', ');
  text(`Guardians here: ${kinds || 'none'}`, x + 16, cy, 12.5, '#ffb4a2', 'left', 600);
  cy += 26;

  // Event log
  text('LANTERN LOG', x + 16, cy, 12, biome.accent, 'left', 800);
  cy += 18;
  for (const line of G.log.slice(0, 4)) {
    const wrapped = wrapText(line, w - 32, 12.5);
    for (const part of wrapped.slice(0, 2)) {
      text(part, x + 16, cy, 12.5, 'rgba(241,250,238,0.88)', 'left', 500);
      cy += 17;
    }
  }
  return cy;
}

function wrapText(str, maxW, size) {
  ctx.font = `500 ${size}px system-ui, sans-serif`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (ctx.measureText(line + ' ' + word).width > maxW && line) { lines.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) lines.push(line);
  return lines;
}

function drawTopBar(w) {
  const { biome, level } = G;
  panel(16, 12, w - 32, 62, 'rgba(10,13,22,0.9)', biome.accent + '66');
  drawItemIcon('oil', 48, 43, 34, '#ffb703');
  text('LANTERN LABYRINTH', 72, 32, 21, '#ffffff', 'left', 900);
  text(`Maze ${level.n}/24 · ${level.title} · ${biome.sub}`, 72, 56, 13, biome.accent, 'left', 700);
  const stats = [
    ['TIME', fmtTime(G.time)],
    ['STEPS', String(G.steps)],
    ['SCORE', String(G.score)],
    ['PAR', fmtTime(level.par)],
  ];
  const startX = w - 32 - stats.length * 104;
  stats.forEach(([label, value], i) => {
    const x = startX + i * 104;
    text(label, x + 46, 30, 11, 'rgba(255,255,255,0.55)', 'center', 800);
    text(value, x + 46, 54, 22, '#ffd166', 'center', 900);
  });
}

function drawPlay(w, h) {
  const biome = G.biome;
  ctx.fillStyle = biome.bg; ctx.fillRect(0, 0, w, h);
  // soft biome glow backdrop
  const bg = ctx.createRadialGradient(w * 0.36, h * 0.45, 60, w * 0.36, h * 0.45, w * 0.62);
  bg.addColorStop(0, biome.glow + '2e'); bg.addColorStop(1, biome.glow + '00');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

  drawTopBar(w);
  const hudW = 348;
  const boardAvailW = w - hudW - 56;
  const boardAvailH = h - 92 - 52;
  const tile = Math.floor(Math.min(boardAvailW / G.maze.W, boardAvailH / G.maze.H));
  const bx = 26 + Math.max(0, (boardAvailW - tile * G.maze.W) / 2);
  const by = 92 + Math.max(0, (boardAvailH - tile * G.maze.H) / 2);
  drawBoard(bx, by, tile);
  drawHud(w - hudW - 16, 92, hudW, h - 92 - 52);

  // Footer controls + buttons
  text('Move: WASD / arrows / click a tile to pathfind    Items: 1-4    Pause: P    Restart: R    Sound: M',
    26, h - 26, 13.5, 'rgba(255,255,255,0.78)', 'left', 600);
  const bw = 104;
  button(w - 16 - bw * 3 - 16, h - 44, bw, 34, G.paused ? 'Resume' : 'Pause', () => { G.paused = !G.paused; });
  button(w - 16 - bw * 2 - 8, h - 44, bw, 34, 'Restart', () => startLevel(G.levelIdx));
  button(w - 16 - bw, h - 44, bw, 34, isMuted() ? 'Sound: off' : 'Sound: on', () => setMuted(!isMuted()));

  if (G.bannerT > 0 && G.banner) {
    ctx.font = '800 19px system-ui, sans-serif';
    const bw2 = ctx.measureText(G.banner).width + 44;
    const bx2 = bx + (tile * G.maze.W - bw2) / 2;
    rr(bx2, by + 14, bw2, 40, 12);
    ctx.fillStyle = 'rgba(8,20,16,0.92)'; ctx.fill();
    ctx.strokeStyle = '#06d6a0'; ctx.lineWidth = 1.5; ctx.stroke();
    text(G.banner, bx + tile * G.maze.W / 2, by + 35, 19, '#d8fff3', 'center', 800);
  }
  if (G.paused) overlay(w, h, 'Paused', 'Press P or click Resume to keep exploring.', [['Resume', () => { G.paused = false; }]]);
  if (G.flash > 0) { ctx.fillStyle = `rgba(239,71,111,${G.flash * 0.5})`; ctx.fillRect(0, 0, w, h); }
}

function overlay(w, h, title, sub, buttons) {
  ctx.fillStyle = 'rgba(4,6,12,0.62)'; ctx.fillRect(0, 0, w, h);
  const pw = Math.min(560, w - 80), ph = 240;
  const px = (w - pw) / 2, py = (h - ph) / 2;
  panel(px, py, pw, ph, 'rgba(12,16,28,0.96)', G.biome.accent);
  text(title, w / 2, py + 58, 36, '#ffffff', 'center', 900);
  text(sub, w / 2, py + 104, 16, '#cfd8dc', 'center', 600);
  buttons.forEach(([label, fn], i) => {
    button(w / 2 - 190 + i * 200, py + 140, 180, 46, label, fn, G.biome.accent);
  });
}

function drawEnd(w, h) {
  drawPlay(w, h);
  const won = G.screen === 'win' || G.screen === 'campaign';
  ctx.fillStyle = 'rgba(4,6,12,0.58)'; ctx.fillRect(0, 0, w, h);
  const pw = Math.min(620, w - 80), ph = 436;
  const px = (w - pw) / 2, py = (h - ph) / 2;
  panel(px, py, pw, ph, 'rgba(12,16,28,0.97)', won ? '#06d6a0' : '#ef476f');
  if (won) {
    text(G.screen === 'campaign' ? 'All 24 Mazes Lit!' : `Maze ${G.level.n} Cleared!`, w / 2, py + 52, 38, '#ffffff', 'center', 900);
    for (let i = 0; i < 3; i++) {
      drawItemIcon('relic', w / 2 - 64 + i * 64, py + 112, 52, i < G.stars ? '#ffe66d' : 'rgba(255,255,255,0.18)');
    }
    text(`${G.stars} of 3 stars — beat par and find all ${G.level.relics} relics for 3`, w / 2, py + 150, 14, '#cfd8dc', 'center', 600);
  } else {
    text('The Lantern Goes Out', w / 2, py + 52, 38, '#ffffff', 'center', 900);
    text(`Maze ${G.level.n} · ${G.level.title} — the guardians keep their dark, this time.`, w / 2, py + 96, 15, '#cfd8dc', 'center', 600);
  }
  const rows = [
    ['Time', `${fmtTime(G.time)}  (par ${fmtTime(G.level.par)})`],
    ['Steps counted', String(G.steps)],
    ['Relics found', `${G.relicsFound}/${G.level.relics}`],
    ['Hearts left', `${Math.max(0, G.hearts)}/${G.maxHearts}`],
    ['Maze score', String(G.score)],
    ['Campaign score', String(G.campaignScore)],
  ];
  rows.forEach(([label, value], i) => {
    const y = py + 188 + i * 28;
    text(label, px + 70, y, 16, 'rgba(255,255,255,0.65)', 'left', 600);
    text(value, px + pw - 70, y, 17, '#ffd166', 'right', 800);
  });
  if (G.screen === 'campaign') {
    button(w / 2 - 200, py + ph - 62, 190, 46, 'Title screen', () => { G.screen = 'title'; });
    button(w / 2 + 10, py + ph - 62, 190, 46, 'Play again', () => { G.campaignScore = 0; startLevel(0); });
  } else if (won) {
    button(w / 2 - 200, py + ph - 62, 190, 46, 'Replay maze', () => startLevel(G.levelIdx));
    button(w / 2 + 10, py + ph - 62, 190, 46, `Next: Maze ${G.level.n + 1}`, () => startLevel(G.levelIdx + 1));
  } else {
    button(w / 2 - 200, py + ph - 62, 190, 46, 'Title screen', () => { G.screen = 'title'; });
    button(w / 2 + 10, py + ph - 62, 190, 46, 'Try again', () => startLevel(G.levelIdx));
  }
}

function drawTitle(w, h) {
  ctx.fillStyle = '#0b0e17'; ctx.fillRect(0, 0, w, h);
  // Six biome stripes across the top
  BIOMES.forEach((b, i) => {
    ctx.fillStyle = b.wallTop;
    ctx.fillRect(i * w / 6, 0, w / 6 + 1, 10);
  });
  const bg = ctx.createRadialGradient(w / 2, h * 0.34, 40, w / 2, h * 0.34, w * 0.55);
  bg.addColorStop(0, 'rgba(255,183,3,0.20)'); bg.addColorStop(1, 'rgba(255,183,3,0)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

  drawItemIcon('oil', w / 2, 86, 64, '#ffb703');
  text('LANTERN LABYRINTH', w / 2, 146, 52, '#ffffff', 'center', 900);
  text('24 procedurally woven mazes  ·  6 biomes  ·  5 guardian kinds  ·  4 trap kinds  ·  12 named relics', w / 2, 188, 17, '#ffd166', 'center', 700);
  text('Carry your lantern to the marked EXIT. The minimap fills as you explore; guardians remember your last seen tile.', w / 2, 218, 15.5, '#cfd8dc', 'center', 600);

  // Feature cards
  const cards = [
    ['Every maze', 'Locked door + Brass Key, 3 relics,\ntraps, timed + step-counted run'],
    ['Guardians', 'Patroller · Hunter · Sentry\nWanderer · Stalker — with memory'],
    ['Your pack', 'Lantern Oil · Heart Tonic\nExit Compass · Guardian Ward'],
    ['Controls', 'WASD / arrows, or click any tile\nto pathfind. Items 1-4, P, R, M'],
  ];
  const cw = Math.min(272, (w - 120) / 4);
  cards.forEach(([title, body], i) => {
    const x = w / 2 - (cw * 4 + 36) / 2 + i * (cw + 12);
    panel(x, 244, cw, 92, 'rgba(13,17,28,0.9)', BIOMES[i % 6].accent + '88');
    text(title, x + cw / 2, 268, 16, BIOMES[i % 6].accent, 'center', 800);
    body.split('\n').forEach((line, j) => text(line, x + cw / 2, 296 + j * 22, 13.5, '#e8e3d5', 'center', 600));
  });

  // Level select: 24 mazes in 6 biome columns
  text('CHOOSE A MAZE — clear one to unlock the next', w / 2, 372, 14, '#a8dadc', 'center', 800);
  const gridW = Math.min(1080, w - 80);
  const colW = gridW / 6;
  const gx = (w - gridW) / 2;
  BIOMES.forEach((b, col) => {
    text(b.name, gx + col * colW + colW / 2, 398, 13.5, b.accent, 'center', 800);
    for (let row = 0; row < 4; row++) {
      const idx = col * 4 + row;
      const level = LEVELS[idx];
      const x = gx + col * colW + 8, y = 416 + row * 62, bw = colW - 16, bh = 52;
      const locked = level.n > G.unlocked;
      rr(x, y, bw, bh, 10);
      ctx.fillStyle = locked ? 'rgba(255,255,255,0.04)' : b.wall + 'cc'; ctx.fill();
      ctx.strokeStyle = locked ? 'rgba(255,255,255,0.14)' : b.accent; ctx.lineWidth = 1.3; ctx.stroke();
      text(locked ? `Maze ${level.n} · locked` : `Maze ${level.n}`, x + bw / 2, y + 18, 15, locked ? 'rgba(255,255,255,0.45)' : '#ffffff', 'center', 800);
      const best = G.best[level.n];
      text(locked ? 'clear the maze before' : `${level.guardians} guard · par ${fmtTime(level.par)}${best ? ' · ★' + best : ''}`,
        x + bw / 2, y + 38, 11.5, locked ? 'rgba(255,255,255,0.35)' : '#ffe9a8', 'center', 600);
      if (!locked) G.buttons.push({ x, y, w: bw, h: bh, fn: () => startLevel(idx) });
    }
  });

  button(w / 2 - 170, h - 74, 340, 52, `Start Maze ${Math.min(G.unlocked, 24)}  (Enter)`, () => startLevel(Math.min(G.unlocked - 1, 23)), '#06d6a0');
}

// ---------------------------------------------------------------- screenshot states
function setupShot(kind) {
  if (kind === 'start') {
    G.unlocked = 9;
    G.best = { 1: 1820, 2: 1640, 3: 2010, 4: 1490, 5: 1760, 6: 1580, 7: 1930, 8: 1710 };
    G.screen = 'title';
    return;
  }
  const idx = kind === 'deep' ? 19 : 6;      // Frostglass Deep II / Starfall Observatory IV
  startLevel(idx, SEED);
  // Walk the player part-way along the true route so the map is genuinely part-filled.
  const route = bfsPath(G.maze, 1, 1, G.exit[0], G.exit[1], doorBlocked) || [];
  const upto = Math.floor(route.length * (kind === 'end' ? 1 : 0.42));
  for (let i = 0; i < upto; i++) {
    G.player.x = route[i][0]; G.player.y = route[i][1];
    revealAround(G.player.x, G.player.y);
  }
  G.player.px = G.player.x; G.player.py = G.player.y;
  G.player.dir = [1, 0];
  G.steps = kind === 'end' ? route.length : 87;
  G.time = kind === 'end' ? 96 : 83;
  G.score = kind === 'deep' ? 2140 : 1240;
  G.hearts = 3;
  G.inventory = { key: 1, oil: 2, tonic: 1, compass: 1, ward: 1 };
  G.relicsFound = 2;
  G.shield = true;
  G.compassT = 6;                                  // dotted way-out path visible
  for (const item of G.items) if (item.id === 'key') item.taken = true;
  // One guardian close enough to read, mid-chase, remembering the player's tile.
  if (G.guardians.length) {
    const g = G.guardians[0];
    const dist = bfsDist(G.maze, G.player.x, G.player.y, doorBlocked);
    let spot = null;
    for (const [k, d] of dist) if (d === 3) { spot = k.split(',').map(Number); break; }
    if (spot) { g.x = spot[0]; g.y = spot[1]; g.px = spot[0]; g.py = spot[1]; }
    g.chasing = true; g.lastSeen = [G.player.x, G.player.y]; g.memoryLeft = g.memory;
  }
  for (const trap of G.traps) {
    if (Math.abs(trap.x - G.player.x) + Math.abs(trap.y - G.player.y) <= 5) trap.seen = true;
  }
  G.log = [];
  say(`${G.guardians[0]?.kind || 'Guardian'} spotted you — it remembers your last seen tile!`);
  say('Relic 2/3: Star Shard (+300).');
  say('Brass Key picked up — the locked door can be opened.');
  banner(kind === 'deep' ? 'Relic found: Star Shard  +300' : 'Brass Key picked up');
  G.bannerT = 99;
  if (kind === 'end') {
    G.player.x = G.exit[0]; G.player.y = G.exit[1];
    G.player.px = G.exit[0]; G.player.py = G.exit[1];
    G.campaignScore = 9840;
    winLevel();
  }
}

// ---------------------------------------------------------------- main loop
if (SHOT) setupShot(SHOT);
else startLevel(0), G.screen = 'title';

function frame(ts) {
  const dt = Math.min(0.05, (ts - G.lastTs) / 1000 || 0.016);
  G.lastTs = ts;
  update(dt);
  G.buttons = [];
  const w = canvas.width, h = canvas.height;
  if (G.screen === 'title') drawTitle(w, h);
  else if (G.screen === 'play') drawPlay(w, h);
  else drawEnd(w, h);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
