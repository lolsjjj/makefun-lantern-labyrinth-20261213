// Lantern Labyrinth — content tables: 6 biomes x 4 mazes = 24 levels, 5 guardian kinds,
// 4 trap kinds, 12 named relics and 5 usable inventory items. All names and art are original.

export const BIOMES = [
  { name: 'Cinder Vaults',        sub: 'Warm stone, ember light',      wall: '#5a3226', wallTop: '#8a4b32', floorA: '#2b1d18', floorB: '#33221b', accent: '#ffb347', glow: '#ff7a2f', bg: '#140d0b' },
  { name: 'Mosslight Hollow',     sub: 'Green halls, firefly moss',    wall: '#274a2e', wallTop: '#3f7a48', floorA: '#16241a', floorB: '#1b2c1f', accent: '#b8f26d', glow: '#7ee787', bg: '#0a130c' },
  { name: 'Frostglass Deep',      sub: 'Ice mirrors, blue dark',       wall: '#274b63', wallTop: '#3d7ca6', floorA: '#12222e', floorB: '#162a38', accent: '#9be7ff', glow: '#4cc9f0', bg: '#08131b' },
  { name: 'Tideworn Grotto',      sub: 'Salt pools, pearl light',      wall: '#1f4d4a', wallTop: '#2f7d76', floorA: '#102625', floorB: '#14302d', accent: '#ffe9a8', glow: '#2ec4b6', bg: '#071514' },
  { name: 'Amber Dune Crypts',    sub: 'Sandstone, buried suns',       wall: '#6b4a1f', wallTop: '#a8762f', floorA: '#2e2110', floorB: '#382813', accent: '#ffd166', glow: '#f4a261', bg: '#171006' },
  { name: 'Starfall Observatory', sub: 'Violet stone, fallen stars',    wall: '#3d2a63', wallTop: '#5f439e', floorA: '#1c1530', floorB: '#231a3a', accent: '#e0aaff', glow: '#9d4edd', bg: '#0e0a1c' },
];

// 24 mazes: size, guardians, traps and par time grow across the campaign.
export const LEVELS = Array.from({ length: 24 }, (_, i) => {
  const tier = Math.floor(i / 4);            // biome tier 0..5
  const step = i % 4;                        // maze inside the biome
  return {
    n: i + 1,
    biome: tier,
    title: `${BIOMES[tier].name} ${['I', 'II', 'III', 'IV'][step]}`,
    cols: 11 + tier + (step > 1 ? 1 : 0),    // maze cells across
    rows: 8 + Math.floor(tier / 2) + (step === 3 ? 1 : 0),
    guardians: 1 + Math.floor(i / 4) + (step === 3 ? 1 : 0),
    traps: 2 + Math.floor(i / 3),
    relics: 3,
    par: 55 + i * 7,                          // par seconds for a 3-star clear
  };
});

// Five guardian kinds, each with its own patrol / memory / speed behaviour.
export const GUARDIAN_KINDS = [
  { kind: 'Patroller', color: '#e76f51', eye: '#fff3e2', aggro: 4, tick: 0.62, memory: 3, blurb: 'walks a fixed beat' },
  { kind: 'Hunter',    color: '#d90429', eye: '#ffe5ec', aggro: 7, tick: 0.50, memory: 8, blurb: 'remembers your last seen tile' },
  { kind: 'Sentry',    color: '#f4a261', eye: '#fff8e7', aggro: 5, tick: 0.80, memory: 2, blurb: 'guards one crossing' },
  { kind: 'Wanderer',  color: '#9d4edd', eye: '#f3e8ff', aggro: 4, tick: 0.55, memory: 4, blurb: 'drifts, then lunges' },
  { kind: 'Stalker',   color: '#4361ee', eye: '#e0fbfc', aggro: 8, tick: 0.46, memory: 12, blurb: 'tracks you across the maze' },
];

// Four trap kinds with four different costs.
export const TRAP_KINDS = [
  { kind: 'spike', label: 'Spike plate', color: '#ced4da', effect: 'lose 1 heart' },
  { kind: 'frost', label: 'Frost rune',  color: '#90e0ef', effect: 'slowed for 4s' },
  { kind: 'ember', label: 'Ember vent',  color: '#ff8500', effect: '+6s on the clock' },
  { kind: 'snare', label: 'Vine snare',  color: '#80b918', effect: 'next 3 steps wasted' },
];

// Twelve named relics to hunt, three hidden in every maze.
export const RELIC_NAMES = [
  'Moonpetal Charm', 'Ember Seed', 'Glass Acorn', 'Tide Pearl', 'Sun Disc',
  'Star Shard', 'Owl Sigil', 'River Opal', 'Thorn Crown', 'Cloud Bell',
  'Amber Bee', 'Frost Keystone',
];

// Five usable inventory items (keys open the locked door automatically).
export const ITEM_DEFS = [
  { id: 'key',     name: 'Brass Key',    hotkey: 'auto', color: '#ffd166', blurb: 'opens the locked door' },
  { id: 'oil',     name: 'Lantern Oil',  hotkey: '1',    color: '#ffb703', blurb: 'wider light for 20s' },
  { id: 'tonic',   name: 'Heart Tonic',  hotkey: '2',    color: '#ef476f', blurb: 'restore 1 heart' },
  { id: 'compass', name: 'Exit Compass', hotkey: '3',    color: '#06d6a0', blurb: 'shows the way out for 6s' },
  { id: 'ward',    name: 'Guardian Ward', hotkey: '4',   color: '#4cc9f0', blurb: 'blocks one guardian hit' },
];
