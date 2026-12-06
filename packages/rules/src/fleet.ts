import { CELLS, FLEET, SIZE, type Ship } from './types.js';

/** The squares a ship covers, or null if it hangs off the board. */
export function cellsOf(s: Ship, len: number): number[] | null {
  if (!Number.isInteger(s.x) || !Number.isInteger(s.y) || s.x < 0 || s.y < 0) return null;
  if (s.dir === 'h' ? s.x + len > SIZE || s.y >= SIZE : s.y + len > SIZE || s.x >= SIZE) return null;
  return Array.from({ length: len }, (_, i) => (s.dir === 'h' ? s.y * SIZE + s.x + i : (s.y + i) * SIZE + s.x));
}

const around = (c: number) => {
  const x = c % SIZE, y = Math.floor(c / SIZE), out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy;
    if ((dx || dy) && nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE) out.push(ny * SIZE + nx);
  }
  return out;
};

/**
 * Checks a whole fleet against the rules: every ship of the standard fleet placed in a straight line across or down,
 * inside the board, no overlaps. With `apart` (house rule) ships may not touch, even corner to corner.
 * Returns an error in plain words, or null when the fleet is legal.
 */
export function fleetError(fleet: unknown, apart = false): string | null {
  if (!Array.isArray(fleet) || fleet.length !== FLEET.length) return 'Place all five ships';
  const owner = new Array<number>(CELLS).fill(-1);
  for (let i = 0; i < FLEET.length; i++) {
    const s = fleet[i] as Ship;
    if (!s || (s.dir !== 'h' && s.dir !== 'v')) return `${FLEET[i].name}: ships go across or down`;
    const cs = cellsOf(s, FLEET[i].len);
    if (!cs) return `${FLEET[i].name} hangs off the board`;
    for (const c of cs) {
      if (owner[c] >= 0) return `${FLEET[i].name} overlaps the ${FLEET[owner[c]].name}`;
      owner[c] = i;
    }
  }
  if (apart) for (let c = 0; c < CELLS; c++) {
    if (owner[c] < 0) continue;
    for (const n of around(c)) if (owner[n] >= 0 && owner[n] !== owner[c]) return `${FLEET[owner[c]].name} touches the ${FLEET[owner[n]].name} (house rule: ships can't touch)`;
  }
  return null;
}

/** Which ship (index into FLEET) sits on each square, or -1 for open water. */
export function ownerGrid(fleet: Ship[]): number[] {
  const g = new Array<number>(CELLS).fill(-1);
  fleet.forEach((s, i) => cellsOf(s, FLEET[i].len)?.forEach(c => (g[c] = i)));
  return g;
}

/** A random legal fleet. `rnd` returns numbers in [0, 1). */
export function randomFleet(rnd: () => number, apart = false): Ship[] {
  for (;;) {
    const out: Ship[] = [];
    let ok = true;
    for (let i = 0; i < FLEET.length && ok; i++) {
      ok = false;
      for (let t = 0; t < 400; t++) {
        const dir = rnd() < 0.5 ? 'h' : 'v', len = FLEET[i].len;
        const s: Ship = { dir, x: Math.floor(rnd() * (dir === 'h' ? SIZE - len + 1 : SIZE)), y: Math.floor(rnd() * (dir === 'v' ? SIZE - len + 1 : SIZE)) };
        const trial = [...out, s];
        if (partialOk(trial, apart)) { out.push(s); ok = true; break; }
      }
    }
    if (ok) return out;
  }
}

function partialOk(fleet: Ship[], apart: boolean) {
  const owner = new Array<number>(CELLS).fill(-1);
  for (let i = 0; i < fleet.length; i++) {
    const cs = cellsOf(fleet[i], FLEET[i].len);
    if (!cs) return false;
    for (const c of cs) { if (owner[c] >= 0) return false; owner[c] = i; }
  }
  if (apart) for (let c = 0; c < CELLS; c++) if (owner[c] >= 0) for (const n of around(c)) if (owner[n] >= 0 && owner[n] !== owner[c]) return false;
  return true;
}

/** Seeded random numbers (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
