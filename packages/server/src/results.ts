import { type GameState, type LadderId, type Rules } from '@broadside/rules';

/** One finished match, as sent to the launcher. Schema documented in docs/launcher-sync.md. */
export interface MatchResult {
  schema: 1;
  matchId: string;
  game: string;
  ranked: boolean;
  ladder: LadderId | null;
  tableName: string;
  rules: Rules;
  startedAt: string;
  endedAt: string;
  endReason: string;
  rounds: number;
  seed: number;
  seats: SeatResult[];
}

export interface SeatResult {
  seat: number;
  /** Launcher player id, or null for a bot seat. */
  playerId: string | null;
  displayName: string;
  bot: boolean;
  botLevel: number | null;
  /** 1 = winner, 2 = the other captain. */
  place: number;
  /** Ships still afloat at the end (the launcher's shared score field). */
  finalCash: number;
  /** Turns where the turn timer ran out and a random shot was fired. */
  timedOutTurns: number;
  /** The player left or dropped and a bot finished the game for them. */
  leftEarly: boolean;
  /** Extra per-seat stats. The launcher stores every numeric key; its manifest decides which it shows. */
  stats: { shipsLeft: number; shipsSunk: number; shotsFired: number; hits: number; accuracy: number; won: number; resigned: number };
}

export interface SeatMeta { left: boolean }

export function buildResult(opts: { matchId: string; game: string; tableName: string; state: GameState; seats: SeatMeta[] }): MatchResult {
  const { state: s } = opts;
  if (s.phase.k !== 'over' || !s.final) throw new Error('Game is not over');
  return {
    schema: 1,
    matchId: opts.matchId,
    game: opts.game,
    ranked: s.ladder !== null,
    ladder: s.ladder,
    tableName: opts.tableName,
    rules: s.rules,
    startedAt: new Date(s.startedAt).toISOString(),
    endedAt: new Date(s.endedAt ?? Date.now()).toISOString(),
    endReason: s.phase.reason,
    rounds: s.round,
    seed: s.seed,
    seats: s.final.map(f => {
      const p = s.players[f.seat], m = opts.seats[f.seat];
      return {
        seat: f.seat, playerId: p.bot ? null : p.id, displayName: p.name, bot: p.bot, botLevel: p.bot ? p.level : null,
        place: f.place, finalCash: f.shipsLeft, timedOutTurns: p.timedOut, leftEarly: m?.left ?? false,
        stats: {
          shipsLeft: f.shipsLeft, shipsSunk: f.sunk, shotsFired: f.shots, hits: f.hits,
          accuracy: f.shots ? Math.round((f.hits / f.shots) * 100) : 0, won: f.place === 1 ? 1 : 0, resigned: p.resigned ? 1 : 0,
        },
      };
    }).sort((a, b) => a.seat - b.seat),
  };
}
