import { cellsOf, fleetError, ownerGrid, randomFleet, rng } from './fleet.js';
import type { LadderId, Rules } from './modes.js';
import { CELLS, FLEET, coord, type BotLevel, type Ship, type ShipKind } from './types.js';

/** What a defender's square looks like after shots: 0 untouched, 1 miss, 2 hit. */
export type Mark = 0 | 1 | 2;

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  level: BotLevel;
  fleet: Ship[] | null;
  /** Shots this player has received, square by square. */
  marks: Mark[];
  shots: number;
  hits: number;
  timedOut: number;
  resigned: boolean;
}

/** One turn of fire: who fired, at which squares, what each hit, and what sank. */
export interface Volley {
  n: number;
  seat: number;
  cells: number[];
  /** Index into FLEET of the ship each shot hit, or -1 for a miss. */
  struck: number[];
  sunk: ShipKind[];
  timedOut: boolean;
  at: number;
}

export type Phase = { k: 'deploy' } | { k: 'fire'; again: boolean } | { k: 'over'; reason: string; winner: number };

export interface LogLine { at: number; seat: number; text: string }

export interface FinalSeat { seat: number; place: number; shipsLeft: number; shots: number; hits: number; sunk: number }

export interface GameState {
  rules: Rules;
  ladder: LadderId | null;
  seed: number;
  rnd: number;
  players: PlayerState[];
  phase: Phase;
  /** Whose turn it is to fire. */
  cur: number;
  /** Volleys fired so far (the "round" counter the server publishes). */
  round: number;
  volleys: Volley[];
  log: LogLine[];
  startedAt: number;
  endedAt: number | null;
  final: FinalSeat[] | null;
}

export type Action =
  | { t: 'deploy'; fleet: Ship[] }
  | { t: 'fire'; cells: number[] }
  | { t: 'resign' };

export type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });

export interface NewGame { rules: Rules; ladder: LadderId | null; players: { id: string; name: string; bot: boolean; level: BotLevel }[]; seed?: number }

export function createGame(o: NewGame): GameState {
  if (o.players.length !== 2) throw new Error('Broadside is for exactly two players');
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seed);
  const first = r() < 0.5 ? 0 : 1;
  return {
    rules: o.rules, ladder: o.ladder, seed, rnd: Math.floor(r() * 2 ** 31),
    players: o.players.map(p => ({ ...p, fleet: null, marks: new Array<Mark>(CELLS).fill(0), shots: 0, hits: 0, timedOut: 0, resigned: false })),
    phase: { k: 'deploy' }, cur: first, round: 0, volleys: [], log: [], startedAt: Date.now(), endedAt: null, final: null,
  };
}

/** A random number from the game's own stream, so a seed replays the same game. */
export function nextRandom(s: GameState) {
  const r = rng(s.rnd);
  const v = r();
  s.rnd = Math.floor(r() * 2 ** 31);
  return v;
}

export const foeOf = (seat: number) => 1 - seat;
export const isSunk = (p: PlayerState, i: number) => !!p.fleet && (cellsOf(p.fleet[i], FLEET[i].len) ?? []).every(c => p.marks[c] === 2);
export const afloat = (p: PlayerState) => (p.fleet ? FLEET.filter((_, i) => !isSunk(p, i)).length : FLEET.length);
export const openSquares = (p: PlayerState) => p.marks.filter(m => m === 0).length;

/** How many shots this seat fires this turn. */
export function shotsFor(s: GameState, seat: number): number {
  if (s.rules.mode === 'classic') return 1;
  return Math.max(1, Math.min(afloat(s.players[seat]), openSquares(s.players[foeOf(seat)])));
}

export function canAct(s: GameState, seat: number): boolean {
  if (seat < 0 || seat >= s.players.length) return false;
  if (s.phase.k === 'deploy') return !s.players[seat].fleet;
  if (s.phase.k === 'fire') return s.cur === seat;
  return false;
}

/** The seat that is expected to move (for deploy: the first one not ready yet). */
export function actor(s: GameState): number {
  if (s.phase.k === 'deploy') return s.players.findIndex(p => !p.fleet);
  if (s.phase.k === 'fire') return s.cur;
  return -1;
}

function say(s: GameState, seat: number, text: string, now: number) {
  s.log.push({ at: now, seat, text });
  if (s.log.length > 200) s.log.shift();
}

export function apply(s: GameState, seat: number, a: Action, now = Date.now(), timedOut = false): Result {
  if (!a || typeof a !== 'object') return no('Unknown move');
  if (s.phase.k === 'over') return no('The game is over');
  if (a.t === 'resign') {
    s.players[seat].resigned = true;
    say(s, seat, `${s.players[seat].name} struck their colours.`, now);
    finish(s, foeOf(seat), `${s.players[seat].name} resigned`, now);
    return { ok: true };
  }
  if (!canAct(s, seat)) return no(s.phase.k === 'deploy' ? 'Your fleet is already deployed' : 'It is not your turn');

  if (a.t === 'deploy') {
    if (s.phase.k !== 'deploy') return no('Fleets are already deployed');
    const fleet = Array.isArray(a.fleet) ? a.fleet.map(f => ({ x: Number(f?.x), y: Number(f?.y), dir: f?.dir === 'v' ? 'v' : 'h' } as Ship)) : null;
    const err = fleetError(fleet, s.rules.apart);
    if (err) return no(err);
    s.players[seat].fleet = fleet;
    say(s, seat, `${s.players[seat].name} deployed their fleet.`, now);
    if (s.players.every(p => p.fleet)) {
      s.phase = { k: 'fire', again: false };
      say(s, s.cur, `Battle stations. ${s.players[s.cur].name} fires first.`, now);
    }
    return { ok: true };
  }

  if (a.t === 'fire') {
    if (s.phase.k !== 'fire') return no('Deploy your fleet first');
    const foe = s.players[foeOf(seat)], me = s.players[seat];
    const need = shotsFor(s, seat);
    const cells = Array.isArray(a.cells) ? a.cells.map(Number) : [];
    if (cells.length !== need) return no(need === 1 ? 'Pick one square' : `Pick ${need} squares, one for each ship you have afloat`);
    if (new Set(cells).size !== cells.length) return no('Pick different squares');
    for (const c of cells) {
      if (!Number.isInteger(c) || c < 0 || c >= CELLS) return no('That square is off the board');
      if (foe.marks[c] !== 0) return no(`You already fired at ${coord(c)}`);
    }
    const owner = ownerGrid(foe.fleet!);
    const before = FLEET.map((_, i) => isSunk(foe, i));
    const struck = cells.map(c => owner[c]);
    cells.forEach((c, i) => { foe.marks[c] = struck[i] >= 0 ? 2 : 1; });
    const hits = struck.filter(x => x >= 0).length;
    me.shots += cells.length; me.hits += hits;
    if (timedOut) me.timedOut++;
    const sunk = FLEET.filter((_, i) => !before[i] && isSunk(foe, i)).map(f => f.kind);
    s.round++;
    s.volleys.push({ n: s.round, seat, cells, struck, sunk, timedOut, at: now });
    if (s.volleys.length > 400) s.volleys.shift();
    const where = cells.map(coord).join(', ');
    const sunkText = sunk.map(k => FLEET.find(f => f.kind === k)!.name).join(' and ');
    if (s.rules.mode === 'hidden') say(s, seat, `${me.name} fired at ${where}: ${hits} hit${hits === 1 ? '' : 's'}.${sunk.length ? ` Sank the ${sunkText}!` : ''}`, now);
    else say(s, seat, `${me.name} fired at ${where}: ${hits ? (cells.length === 1 ? 'hit' : `${hits} hit${hits === 1 ? '' : 's'}`) : 'miss'}.${sunk.length ? ` Sank the ${sunkText}!` : ''}${timedOut ? ' (time ran out)' : ''}`, now);
    if (afloat(foe) === 0) { finish(s, seat, `${me.name} sank the whole fleet`, now); return { ok: true }; }
    const again = s.rules.again && hits > 0;
    s.phase = { k: 'fire', again };
    if (!again) s.cur = foeOf(seat);
    return { ok: true };
  }
  return no('Unknown move');
}

/** Ends the game with a winner. Places: winner 1, loser 2. */
export function finish(s: GameState, winner: number, reason: string, now = Date.now()) {
  s.phase = { k: 'over', reason, winner };
  s.endedAt = now;
  s.final = s.players.map((p, seat) => ({
    seat, place: seat === winner ? 1 : 2, shipsLeft: afloat(p), shots: p.shots, hits: p.hits,
    sunk: FLEET.filter((_, i) => isSunk(s.players[foeOf(seat)], i)).length,
  }));
  say(s, winner, `${s.players[winner].name} wins: ${reason}.`, now);
}

/** A random legal deploy, used by bots and when a person's deploy is automatic. */
export const autoDeploy = (s: GameState): Action => ({ t: 'deploy', fleet: randomFleet(() => nextRandom(s), s.rules.apart) });
