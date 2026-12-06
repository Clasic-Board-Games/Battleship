import { autoDeploy, foeOf, isSunk, nextRandom, shotsFor, type Action, type GameState } from './engine.js';
import { cellsOf } from './fleet.js';
import { CELLS, FLEET, SIZE, type BotLevel } from './types.js';

/**
 * What the firing seat knows about the enemy ocean: for every square the chance it holds a ship part
 * (1 = known hit, 0 = known water, between = Hidden Salvo where only the number of hits is known),
 * whether it was fired at, which squares belong to ships already sunk (when that is public), and the
 * lengths of the ships still afloat.
 */
export interface Knowledge { p: number[]; fired: boolean[]; sunkCells: Set<number>; live: number[] }

export function knowledge(s: GameState, seat: number): Knowledge {
  const foe = s.players[foeOf(seat)];
  const p = new Array<number>(CELLS).fill(-1), fired = foe.marks.map(m => m !== 0);
  const hidden = s.rules.mode === 'hidden';
  if (!hidden) foe.marks.forEach((m, c) => { if (m) p[c] = m === 2 ? 1 : 0; });
  else for (const v of s.volleys) if (v.seat === seat) {
    const r = v.struck.filter(x => x >= 0).length / v.cells.length;
    v.cells.forEach(c => (p[c] = r));
  }
  const sunkCells = new Set<number>(), live: number[] = [];
  FLEET.forEach((f, i) => {
    if (isSunk(foe, i)) { if (!hidden) cellsOf(foe.fleet![i], f.len)!.forEach(c => sunkCells.add(c)); }
    else live.push(f.len);
  });
  return { p, fired, sunkCells, live };
}

const nbrs = (c: number) => {
  const x = c % SIZE, y = Math.floor(c / SIZE), o: number[] = [];
  if (x > 0) o.push(c - 1); if (x < SIZE - 1) o.push(c + 1); if (y > 0) o.push(c - SIZE); if (y < SIZE - 1) o.push(c + SIZE);
  return o;
};

/** How likely each open square is to hold a ship, from every way the remaining ships could still lie. */
export function heat(k: Knowledge, pending: Set<number> = new Set()): number[] {
  const score = new Array<number>(CELLS).fill(0);
  for (const len of k.live) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) for (const dir of ['h', 'v'] as const) {
    const cs = cellsOf({ x, y, dir }, len);
    if (!cs) continue;
    let w = 1, hits = 0;
    for (const c of cs) {
      if (k.sunkCells.has(c) || pending.has(c)) { w = 0; break; }
      if (k.fired[c]) { const q = k.p[c]; if (q <= 0) { w = 0; break; } w *= q; hits += q; }
    }
    if (!w) continue;
    w *= 1 + hits * hits * 40;
    for (const c of cs) if (!k.fired[c] && !pending.has(c)) score[c] += w;
  }
  return score;
}

/** Squares where no ship that's still afloat could fit (the kids' aim helper greys these out). */
export function deadSquares(k: Knowledge): boolean[] {
  const h = heat({ ...k, p: k.p.map(q => (q < 0 ? 1 : q)) });
  return h.map((v, c) => !k.fired[c] && v === 0);
}

function pickOne(s: GameState, level: BotLevel, k: Knowledge, pending: Set<number>): number {
  const free: number[] = [];
  for (let c = 0; c < CELLS; c++) if (!k.fired[c] && !pending.has(c)) free.push(c);
  const rnd = <T>(a: T[]) => a[Math.floor(nextRandom(s) * a.length)];
  if (level === 0) return rnd(free);
  const open: number[] = []; for (let c = 0; c < CELLS; c++) if (k.fired[c] && k.p[c] >= 0.5 && !k.sunkCells.has(c)) open.push(c);
  const around = () => [...new Set(open.flatMap(nbrs))].filter(c => !k.fired[c] && !pending.has(c));
  if (level === 1) { const a = around(); return a.length ? rnd(a) : rnd(free); }
  if (level === 2) {
    if (open.length) {
      const set = new Set(open), cand: number[] = [];
      for (const c of open) for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const x = c % SIZE, y = Math.floor(c / SIZE);
        if (x + dx >= SIZE || y + dy >= SIZE || !set.has((y + dy) * SIZE + x + dx)) continue;
        let ax = x, ay = y; while (ax - dx >= 0 && ay - dy >= 0 && set.has((ay - dy) * SIZE + ax - dx)) { ax -= dx; ay -= dy; }
        let bx = x + dx, by = y + dy; while (bx + dx < SIZE && by + dy < SIZE && set.has((by + dy) * SIZE + bx + dx)) { bx += dx; by += dy; }
        for (const [ex, ey] of [[ax - dx, ay - dy], [bx + dx, by + dy]]) {
          const e = ey * SIZE + ex;
          if (ex >= 0 && ey >= 0 && ex < SIZE && ey < SIZE && !k.fired[e] && !pending.has(e)) cand.push(e);
        }
      }
      const a = cand.length ? cand : around();
      if (a.length) return rnd(a);
    }
    const m = Math.min(...(k.live.length ? k.live : [2]));
    const par = free.filter(c => ((c % SIZE) + Math.floor(c / SIZE)) % m === 0);
    return rnd(par.length ? par : free);
  }
  const h = heat(k, pending);
  let best = -1, bc: number[] = [];
  for (const c of free) { if (h[c] > best) { best = h[c]; bc = [c]; } else if (h[c] === best) bc.push(c); }
  return rnd(bc.length ? bc : free);
}

/** The bot's move for this seat, or null if it has nothing to do. */
export function botAction(s: GameState, level: BotLevel, seat: number): Action | null {
  if (s.phase.k === 'deploy') return s.players[seat].fleet ? null : autoDeploy(s);
  if (s.phase.k !== 'fire' || s.cur !== seat) return null;
  const k = knowledge(s, seat), pending = new Set<number>();
  const n = shotsFor(s, seat);
  for (let i = 0; i < n; i++) pending.add(pickOne(s, level, k, pending));
  return { t: 'fire', cells: [...pending] };
}
