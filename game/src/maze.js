// Lantern Labyrinth — seeded maze weaving (recursive backtracker + braiding so there are
// loops to escape through), plus BFS distance / pathfinding shared by the player click-to-move,
// the guardians' memory chase, the exit compass and level placement.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const key = (x, y) => x + ',' + y;

/** Weave a maze of cols x rows cells. Returns { W, H, wall } on a tile grid (true = wall). */
export function weaveMaze(cols, rows, rng) {
  const W = cols * 2 + 1, H = rows * 2 + 1;
  const wall = Array.from({ length: H }, () => Array(W).fill(true));
  const seen = Array.from({ length: rows }, () => Array(cols).fill(false));
  const stack = [[0, 0]];
  seen[0][0] = true; wall[1][1] = false;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const next = DIRS
      .map(([dx, dy]) => [cx + dx, cy + dy, dx, dy])
      .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny][nx]);
    if (!next.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = next[Math.floor(rng() * next.length)];
    wall[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = false;   // knock through the shared wall
    wall[ny * 2 + 1][nx * 2 + 1] = false;
    seen[ny][nx] = true;
    stack.push([nx, ny]);
  }
  // Braid: open ~9% of remaining interior walls so chases have escape loops, not dead ends only.
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!wall[y][x]) continue;
    const horiz = !wall[y][x - 1] && !wall[y][x + 1] && wall[y - 1][x] && wall[y + 1][x];
    const vert = !wall[y - 1][x] && !wall[y + 1][x] && wall[y][x - 1] && wall[y][x + 1];
    if ((horiz || vert) && rng() < 0.09) wall[y][x] = false;
  }
  return { W, H, wall };
}

/** BFS distances from (sx,sy); blocked(x,y) marks extra impassable tiles (locked door, etc). */
export function bfsDist(maze, sx, sy, blocked = () => false) {
  const dist = new Map([[key(sx, sy), 0]]);
  const queue = [[sx, sy]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    const d = dist.get(key(x, y));
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= maze.W || ny >= maze.H) continue;
      if (maze.wall[ny][nx] || blocked(nx, ny) || dist.has(key(nx, ny))) continue;
      dist.set(key(nx, ny), d + 1);
      queue.push([nx, ny]);
    }
  }
  return dist;
}

/** Shortest path (list of [x,y] steps, excluding the start) or null when unreachable. */
export function bfsPath(maze, sx, sy, tx, ty, blocked = () => false) {
  if (sx === tx && sy === ty) return [];
  const prev = new Map([[key(sx, sy), null]]);
  const queue = [[sx, sy]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= maze.W || ny >= maze.H) continue;
      if (maze.wall[ny][nx] || blocked(nx, ny) || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), [x, y]);
      if (nx === tx && ny === ty) {
        const path = [];
        let cur = [nx, ny];
        while (cur && !(cur[0] === sx && cur[1] === sy)) { path.unshift(cur); cur = prev.get(key(cur[0], cur[1])); }
        return path;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

/** All floor tiles, shuffled with the level rng. */
export function floorTiles(maze, rng) {
  const tiles = [];
  for (let y = 0; y < maze.H; y++) for (let x = 0; x < maze.W; x++) if (!maze.wall[y][x]) tiles.push([x, y]);
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles;
}
