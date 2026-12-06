import { describe, expect, it } from 'vitest';
import {
  FLEET, MODES, PRESETS, apply, botAction, canAct, cellsOf, createGame, deadSquares, fleetError, knowledge, ladderFor, ownerGrid,
  randomFleet, rng, sanitizeTable, shotsFor, viewFor, type BotLevel, type GameState, type Rules, type Ship,
} from '../src/index.js';

const FIXED: Ship[] = [{ x: 0, y: 0, dir: 'h' }, { x: 0, y: 2, dir: 'h' }, { x: 0, y: 4, dir: 'h' }, { x: 0, y: 6, dir: 'h' }, { x: 0, y: 8, dir: 'h' }];
const game = (rules: Partial<Rules> = {}, seed = 7) => createGame({ rules: { ...MODES.classic.defaults, ...rules }, ladder: null, seed, players: [
  { id: 'a', name: 'Ana', bot: false, level: 0 }, { id: 'b', name: 'Ben', bot: false, level: 0 }] });
const deployed = (rules: Partial<Rules> = {}) => { const g = game(rules); apply(g, 0, { t: 'deploy', fleet: FIXED }); apply(g, 1, { t: 'deploy', fleet: FIXED }); return g; };

describe('fleet placement', () => {
  it('matches the standard fleet', () => {
    expect(FLEET.map(f => f.len)).toEqual([5, 4, 3, 3, 2]);
    expect(FLEET.reduce((a, f) => a + f.len, 0)).toBe(17);
  });
  it('accepts touching ships but rejects overlaps, diagonals and ships off the edge', () => {
    expect(fleetError([{ x: 0, y: 0, dir: 'h' }, { x: 0, y: 1, dir: 'h' }, { x: 0, y: 2, dir: 'h' }, { x: 0, y: 3, dir: 'h' }, { x: 0, y: 4, dir: 'h' }])).toBeNull();
    expect(fleetError([{ x: 0, y: 0, dir: 'h' }, { x: 2, y: 0, dir: 'v' }, ...FIXED.slice(2)])).toMatch(/overlaps/);
    expect(fleetError([{ x: 6, y: 0, dir: 'h' }, ...FIXED.slice(1)])).toMatch(/hangs off/);
    expect(fleetError([{ x: 0, y: 0, dir: 'd' }, ...FIXED.slice(1)])).toMatch(/across or down/);
    expect(fleetError(FIXED.slice(0, 4))).toMatch(/all five/);
  });
  it('house rule: ships may not touch, even at the corners', () => {
    expect(fleetError(FIXED, true)).toBeNull();
    expect(fleetError([{ x: 0, y: 0, dir: 'h' }, { x: 5, y: 1, dir: 'h' }, ...FIXED.slice(2)], true)).toMatch(/touches/);
  });
  it('random fleets are always legal', () => {
    const r = rng(1);
    for (let i = 0; i < 200; i++) { expect(fleetError(randomFleet(r))).toBeNull(); expect(fleetError(randomFleet(r, true), true)).toBeNull(); }
  });
});

describe('rules', () => {
  it('only the official rules are ranked, one ladder per mode', () => {
    expect(ladderFor(PRESETS.classic.rules)).toBe('classic');
    expect(ladderFor(PRESETS.hidden.rules)).toBe('hidden');
    expect(ladderFor({ ...PRESETS.salvo.rules, again: true })).toBeNull();
    expect(ladderFor({ ...PRESETS.classic.rules, turnSeconds: 60 })).toBeNull();
    expect(sanitizeTable({ players: 9, mode: 'nope', turnSeconds: 7 })).toMatchObject({ players: 2, mode: 'classic', turnSeconds: 0 });
  });
  it('both players deploy in secret, then one shot a turn, alternating', () => {
    const g = game();
    expect(canAct(g, 0) && canAct(g, 1)).toBe(true);
    expect(apply(g, 0, { t: 'deploy', fleet: FIXED }).ok).toBe(true);
    expect(canAct(g, 0)).toBe(false);
    expect(viewFor(g, 1).players[0].ships).toHaveLength(0);
    apply(g, 1, { t: 'deploy', fleet: FIXED });
    expect(g.phase.k).toBe('fire');
    const a = g.cur, b = 1 - a;
    expect(apply(g, b, { t: 'fire', cells: [99] }).ok).toBe(false);
    expect(apply(g, a, { t: 'fire', cells: [99, 98] }).ok).toBe(false);
    expect(apply(g, a, { t: 'fire', cells: [0] }).ok).toBe(true); // hit on the Carrier: still alternates
    expect(g.cur).toBe(b);
    expect(apply(g, b, { t: 'fire', cells: [9] }).ok).toBe(true);
    expect(apply(g, a, { t: 'fire', cells: [0] })).toEqual({ ok: false, error: 'You already fired at A1' });
  });
  it('a ship is named when it sinks, not before; first to sink all five wins', () => {
    const g = deployed(), a = g.cur, b = 1 - a;
    const v0 = () => viewFor(g, a).volleys.at(-1)!;
    apply(g, a, { t: 'fire', cells: [80] }); expect(v0().names).toEqual([null]); apply(g, b, { t: 'fire', cells: [99] });
    apply(g, a, { t: 'fire', cells: [81] }); expect(v0().sunk).toEqual(['Destroyer']);
    expect(viewFor(g, a).players[b].ships.map(s => s.i)).toEqual([4]);
    const all = FLEET.flatMap((f, i) => cellsOf(FIXED[i], f.len)!).filter(c => c !== 80 && c !== 81);
    let miss = 98;
    for (const c of all) { apply(g, b, { t: 'fire', cells: [miss--] }); apply(g, a, { t: 'fire', cells: [c] }); }
    expect(g.phase).toMatchObject({ k: 'over', winner: a });
    expect(g.final!.find(f => f.seat === a)).toMatchObject({ place: 1, sunk: 5 });
  });
  it('salvo fires one shot per ship afloat; hidden salvo only shows the count', () => {
    const g = deployed({ mode: 'salvo' }), a = g.cur, b = 1 - a;
    expect(shotsFor(g, a)).toBe(5);
    apply(g, a, { t: 'fire', cells: [91, 92, 93, 94, 95] });
    apply(g, b, { t: 'fire', cells: [80, 81, 90, 91, 92] }); // sinks a's Destroyer
    expect(shotsFor(g, a)).toBe(4);
    const h = deployed({ mode: 'hidden' }), x = h.cur;
    apply(h, x, { t: 'fire', cells: [0, 1, 50, 51, 52] });
    const seen = viewFor(h, x);
    expect(seen.volleys[0]).toMatchObject({ hits: 2, result: ['?', '?', '?', '?', '?'] });
    expect(seen.players[1 - x].marks[0]).toBe(3);
    expect(viewFor(h, 1 - x).volleys[0].result).toEqual(['hit', 'hit', 'miss', 'miss', 'miss']);
  });
  it('house rules: every hit names the ship, and a hit earns another turn', () => {
    const g = deployed({ everyHit: true, again: true }), a = g.cur;
    apply(g, a, { t: 'fire', cells: [20] });
    expect(viewFor(g, a).volleys[0].names).toEqual(['Battleship']);
    expect(g.cur).toBe(a);
    apply(g, a, { t: 'fire', cells: [55] });
    expect(g.cur).toBe(1 - a);
  });
  it('aim helper greys out squares no ship could fit', () => {
    const g = deployed({ helper: true }), a = g.cur;
    const k = knowledge(g, a);
    k.fired[1] = k.fired[10] = true; k.p[1] = k.p[10] = 0; // water around A1 with only... still room for ships elsewhere
    expect(deadSquares(k)[0]).toBe(true);
    expect(viewFor(g, a).you!.dead).toHaveLength(100);
  });
});

describe('bots', () => {
  const play = (la: BotLevel, lb: BotLevel, mode: Rules['mode'], seed: number) => {
    const g: GameState = createGame({ rules: { ...MODES[mode].defaults }, ladder: null, seed, players: [
      { id: 'x', name: 'X', bot: true, level: la }, { id: 'y', name: 'Y', bot: true, level: lb }] });
    for (let i = 0; i < 400 && g.phase.k !== 'over'; i++) {
      const seat = g.phase.k === 'deploy' ? g.players.findIndex(p => !p.fleet) : g.cur;
      const act = botAction(g, seat === 0 ? la : lb, seat)!;
      const r = apply(g, seat, act);
      expect(r).toEqual({ ok: true });
    }
    expect(g.phase.k).toBe('over');
    return g;
  };
  it('every level finishes legal games in every mode', () => {
    for (const mode of ['classic', 'salvo', 'hidden'] as const) for (let l = 0; l < 4; l++) play(l as BotLevel, 3, mode, 100 + l);
  });
  it('stronger bots need fewer shots', () => {
    const avg = (l: BotLevel) => { let t = 0; for (let s = 0; s < 12; s++) { const g = play(l, 0, 'classic', 500 + s); t += g.players[0].shots; } return t / 12; };
    const e = avg(0), n = avg(1), h = avg(2), x = avg(3);
    expect(n).toBeLessThan(e);
    expect(h).toBeLessThan(n);
    expect(x).toBeLessThan(h + 4);
    expect(x).toBeLessThan(62);
  });
  it('bots never see the enemy fleet: their shots depend only on what is public', () => {
    const g = deployed(), a = g.cur;
    const g2: GameState = structuredClone(g);
    g2.players[1 - a].fleet = randomFleet(rng(3));
    expect(ownerGrid(g2.players[1 - a].fleet!)).not.toEqual(ownerGrid(g.players[1 - a].fleet!));
    expect(botAction(g, 3, a)).toEqual(botAction(g2, 3, a));
  });
});
