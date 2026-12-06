import type { BotLevel, ModeId } from './types.js';

/** Everything the host can set for a table. Every key decides whether a table is ranked. */
export interface Rules {
  mode: ModeId;
  /** House rule: name the ship on every hit (the standard rule names it only when it sinks). */
  everyHit: boolean;
  /** House rule: a hit earns another turn. */
  again: boolean;
  /** House rule: ships can't touch, not even corner to corner. */
  apart: boolean;
  /** Kids help: greys out squares where no ship that's still afloat could fit. */
  helper: boolean;
  /** Seconds per turn, 0 for no timer. When time runs out, one random shot is fired for you. */
  turnSeconds: number;
}

export interface TableSettings extends Rules { name: string; players: number; ranked: boolean }

export const RULE_KEYS = ['mode', 'everyHit', 'again', 'apart', 'helper', 'turnSeconds'] as const satisfies readonly (keyof Rules)[];
export const TURN_SECONDS = [0, 30, 60, 120] as const;

export interface ModeDef { id: ModeId; label: string; blurb: string; minutes: string; ages: string; maxPlayers: number; kids: boolean; defaults: Rules }

const base = { everyHit: false, again: false, apart: false, helper: false, turnSeconds: 0 };

export const MODES: Record<ModeId, ModeDef> = {
  classic: { id: 'classic', label: 'Classic', blurb: 'One shot a turn. The way it has always been played.', minutes: '10–20', ages: '7+', maxPlayers: 2, kids: false, defaults: { ...base, mode: 'classic' } },
  salvo: { id: 'salvo', label: 'Salvo', blurb: 'Fire one shot for every ship you still have afloat, all at once.', minutes: '8–15', ages: '8+', maxPlayers: 2, kids: false, defaults: { ...base, mode: 'salvo' } },
  hidden: { id: 'hidden', label: 'Hidden Salvo', blurb: 'Salvo, but you only hear how many shots hit, never which ones.', minutes: '10–20', ages: '10+', maxPlayers: 2, kids: false, defaults: { ...base, mode: 'hidden' } },
};

export type LadderId = ModeId;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;
export const BOT_BLURB: Record<BotLevel, string> = { 0: 'Easy: fires at random', 1: 'Normal: circles a hit', 2: 'Hard: checkerboard search, follows lines of hits', 3: 'Expert: maps every spot a ship could hide' };

/** Ranked presets: one per mode with the official rules. Each has its own ladder. */
export const PRESETS: Record<LadderId, { label: string; desc: string; rules: Rules }> = Object.fromEntries(
  Object.values(MODES).map(m => [m.id, { label: m.label, desc: m.blurb, rules: m.defaults }]),
) as any;

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Turn untrusted input (from a host's browser) into valid rules. Unknown keys are dropped. */
export function sanitizeRules(input: any): Rules {
  const i = input ?? {};
  const mode: ModeId = typeof i.mode === 'string' && i.mode in MODES ? i.mode : 'classic';
  const t = Number(i.turnSeconds);
  return {
    mode,
    everyHit: mode === 'hidden' ? false : bool(i.everyHit, false),
    again: bool(i.again, false),
    apart: bool(i.apart, false),
    helper: bool(i.helper, false),
    turnSeconds: (TURN_SECONDS as readonly number[]).includes(t) ? t : 0,
  };
}

export function sanitizeTable(input: any): TableSettings {
  const rules = sanitizeRules(input);
  const name = String(input?.name ?? 'My table').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'My table';
  return { ...rules, name, players: 2, ranked: input?.ranked !== false };
}

const rulesKey = (r: Rules) => JSON.stringify(RULE_KEYS.map(k => r[k]));

/** A table is ranked only when its rules exactly match its mode's official rules. Returns that ladder. */
export function ladderFor(r: Rules): LadderId | null {
  return r.mode in PRESETS && rulesKey(PRESETS[r.mode].rules) === rulesKey(r) ? r.mode : null;
}

/** Plain-language summary of the rules, shown before joining a table. */
export function rulesSummary(r: Rules): string[] {
  const out = [`${MODES[r.mode].label}: two captains, a 10 by 10 ocean each and five ships (Carrier 5, Battleship 4, Cruiser 3, Submarine 3, Destroyer 2).`];
  out.push(r.apart ? 'Ships go across or down and may not touch, not even at the corners (house rule).' : 'Ships go across or down, never diagonal, no overlapping. They may touch.');
  if (r.mode === 'classic') out.push('Each turn, fire one shot and hear "hit" or "miss".');
  else out.push('Each turn, fire one shot for every ship you still have afloat, all at once.');
  if (r.mode === 'hidden') out.push('You only hear how many of your shots hit, not which ones. Sinkings are still called out.');
  else out.push(r.everyHit ? 'Every hit names the ship it struck (house rule).' : 'A ship is named when it sinks.');
  if (r.again) out.push('A hit earns another turn (house rule).');
  if (r.helper) out.push('Aim helper: squares where no ship can fit are greyed out.');
  out.push(r.turnSeconds ? `${r.turnSeconds} seconds a turn. When time runs out a random shot is fired for you.` : 'No turn timer.');
  out.push('Sink all five enemy ships to win.');
  return out;
}
