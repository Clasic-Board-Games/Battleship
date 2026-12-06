import { deadSquares, knowledge } from './bots.js';
import { afloat, foeOf, isSunk, shotsFor, type FinalSeat, type GameState, type LogLine, type Phase } from './engine.js';
import type { LadderId, Rules } from './modes.js';
import { FLEET, type BotLevel, type Ship, type ShipKind } from './types.js';

export interface ShipView extends Ship { i: number; sunk: boolean }
export interface SeatView {
  name: string; bot: boolean; level: BotLevel | null; ready: boolean; afloat: number; sunk: ShipKind[];
  shots: number; hits: number; timedOut: number;
  /** This player's ocean as the viewer may see it: 0 untouched, 1 miss, 2 hit, 3 fired at (result hidden). */
  marks: number[];
  /** Ships of this player the viewer may see: their own fleet, sunk ships (except in Hidden Salvo), everything at the end. */
  ships: ShipView[];
}
export interface VolleyView { n: number; seat: number; cells: number[]; result: ('hit' | 'miss' | '?')[]; hits: number; names: (string | null)[]; sunk: string[]; timedOut: boolean; at: number }
export interface YourView { seat: number; canAct: boolean; need: number; fleet: Ship[] | null; dead: boolean[] | null }
export interface GameView {
  rules: Rules; ladder: LadderId | null; phase: Phase; cur: number; round: number; startedAt: number;
  players: SeatView[]; you: YourView | null; volleys: VolleyView[]; log: LogLine[]; final: FinalSeat[] | null;
}

export function viewFor(s: GameState, seat: number | null): GameView {
  const over = s.phase.k === 'over', hidden = s.rules.mode === 'hidden';
  const players: SeatView[] = s.players.map((p, i) => {
    const own = seat === i;
    const marks = p.marks.map(m => (m === 0 ? 0 : own || over || !hidden ? m : 3));
    const ships: ShipView[] = (p.fleet ?? []).map((f, k) => ({ ...f, i: k, sunk: isSunk(p, k) })).filter(sv => own || over || (sv.sunk && !hidden));
    return {
      name: p.name, bot: p.bot, level: p.bot ? p.level : null, ready: !!p.fleet, afloat: afloat(p),
      sunk: FLEET.filter((_, k) => isSunk(p, k)).map(f => f.kind), shots: p.shots, hits: p.hits, timedOut: p.timedOut, marks, ships,
    };
  });
  const volleys: VolleyView[] = s.volleys.slice(-16).map(v => {
    const defender = seat === foeOf(v.seat);
    const showResult = over || !hidden || defender;
    const showNames = over || defender || (s.rules.everyHit && !hidden);
    return {
      n: v.n, seat: v.seat, cells: v.cells, hits: v.struck.filter(x => x >= 0).length, timedOut: v.timedOut, at: v.at,
      result: v.struck.map(x => (showResult ? (x >= 0 ? 'hit' : 'miss') : '?')),
      names: v.struck.map(x => (showNames && x >= 0 ? FLEET[x].name : null)),
      sunk: v.sunk.map(k => FLEET.find(f => f.kind === k)!.name),
    };
  });
  let you: YourView | null = null;
  if (seat !== null && seat >= 0) {
    const p = s.players[seat];
    const can = s.phase.k === 'deploy' ? !p.fleet : s.phase.k === 'fire' && s.cur === seat;
    you = {
      seat, canAct: can, need: s.phase.k === 'fire' ? shotsFor(s, seat) : 0, fleet: p.fleet,
      dead: s.rules.helper && s.phase.k === 'fire' ? deadSquares(knowledge(s, seat)) : null,
    };
  }
  return { rules: s.rules, ladder: s.ladder, phase: s.phase, cur: s.cur, round: s.round, startedAt: s.startedAt, players, you, volleys, log: s.log.slice(-40), final: s.final };
}
