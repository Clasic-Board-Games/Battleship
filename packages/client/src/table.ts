import type { Room } from 'colyseus.js';
import { BOT_LEVELS, FLEET, MODES, SIZE, coord, fleetError, randomFleet, rulesSummary, type GameView, type Ship } from '@broadside/rules';
import { Board, type BoardShip } from './board.js';
import { gameLook, onLooksChange, shade, tableTheme, wantLooks } from './cosmetics.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { $, $$, ask, closeModal, esc, toast } from './ui.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { turnAlerts } from './launcher-turn.js';
import { rankDelta, rankTag } from './rank-badge.js';

let room: Room | null = null;
let T: TableInfo | null = null;
let chat: ChatLine[] = [];
let ratings: any = null;
let result: any = null;
let resultShown = '';
let voiceTried = '';
let lastLogAt = 0;
let atkB: Board | null = null;
let defB: Board | null = null;
let placeB: Board | null = null;
let clock = 0;

/** Local UI state. Nothing is sent until the player confirms. */
const ui = {
  aim: new Set<number>(),
  hover: null as number | null,
  /** Fleet being placed: one slot per ship in FLEET order. */
  place: [null, null, null, null, null] as (Ship | null)[],
  sel: 0 as number | null,
  dir: 'h' as 'h' | 'v',
  drop: null as number | null,
  sent: false,
  /** Highest volley number already animated, per match. */
  seenN: -1,
  seenMatch: '',
  /** Squares whose pegs wait for a missile to land: cell -> delay in ms. */
  lateTop: new Map<number, number>(),
  lateBot: new Map<number, number>(),
  bangN: 0,
};

const V = () => T?.view ?? null;
const you = () => (T?.you ?? null) as number | null;
/** The player whose fleet is drawn at the bottom: you, or seat 0 for spectators. */
const botSeat = () => you() ?? 0;
const topSeat = () => 1 - botSeat();
const myTurn = () => { const v = V(); return !!v && T?.status === 'playing' && !!v.you?.canAct && v.phase.k === 'fire'; };
const motionOk = () => !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
function put(sel: string, html: string) { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cellsOf = (s: Ship, len: number) => Array.from({ length: len }, (_, i) => (s.dir === 'v' ? (s.y + i) * SIZE + s.x : s.y * SIZE + s.x + i));

export const currentRoom = () => room;
export const inTable = () => !!room;

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; resultShown = ''; voiceTried = ''; lastLogAt = 0;
  resetUi();
  remember(r);
  r.onMessage('table', (t: TableInfo) => { T = t; render(); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => { toast(m); ui.sent = false; render(); });
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; setTimeout(() => showResult(), motionOk() ? 2600 : 0); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; if (resultShown) showResult(true); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  turnAlerts.report(null);
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

function resetUi() {
  ui.aim.clear(); ui.hover = null; ui.place = [null, null, null, null, null]; ui.sel = 0; ui.dir = 'h'; ui.drop = null; ui.sent = false;
  ui.seenN = -1; ui.seenMatch = ''; ui.lateTop.clear(); ui.lateBot.clear();
  atkB?.reset(); defB?.reset(); placeB?.reset();
}

function renderEmpty() {
  turnAlerts.report(null);
  $('#empty').hidden = false; $('#waiting').hidden = true; $('#game').classList.add('idle');
  document.body.classList.remove('talk');
  clearInterval(clock);
}

/* ------------------------------------------------------------------ voice */

/** The table's voice key while this player is seated at a game in progress. */
const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

async function syncVoice() {
  if (!T || T.spectator || T.you === null) { if (voice.key.startsWith('table:')) await voice.leave(); renderMic(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key) {
    voiceTried = key;
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  renderMic();
}

function renderMic() { dock?.render(); }

/* ------------------------------------------------------------------ render */

function boards() {
  if (atkB) return;
  atkB = new Board($('#atkHost'), { enemy: true, tilt: 52, twist: -10, onTap: onAim, onHover: c => { ui.hover = c; } });
  defB = new Board($('#defHost'), { enemy: false, tilt: 54, twist: -10 });
  placeB = new Board($('#placeHost'), { enemy: false, tilt: 50, twist: -8, onTap: onPlace, onHover: c => { ui.hover = c; renderPlace(); } });
}

function render() {
  if (!T) return;
  $('#empty').hidden = true;
  $('#game').classList.remove('idle');
  renderWaiting();
  void syncVoice();
  const v = T.view;
  if (!v) return;
  boards();
  if (ui.seenMatch !== T.matchId) {
    // A new match (or a rematch): forget local aim and placement, and don't replay old shots.
    resetUi();
    ui.seenMatch = T.matchId;
    ui.seenN = v.volleys.length ? v.volleys[v.volleys.length - 1].n : -1;
  }
  const deploy = v.phase.k === 'deploy';
  const placing = deploy && !!v.you && !v.you.fleet;
  if (!deploy) ui.sent = false;
  if (!myTurn()) ui.aim.clear();
  $('#game').classList.toggle('deploy', deploy);
  $('#game').classList.toggle('spectate', !!T.spectator);
  $('#atkHost').hidden = placing;
  $('#placeHost').hidden = !placing;
  animateVolleys(v);
  renderTop(v);
  renderBoards(v);
  if (placing) renderPlace(); else renderFleetList(v);
  renderBar(v);
  renderLog(v);
  tickClock();
  if (v.phase.k === 'over' && result && !resultShown) setTimeout(() => showResult(), motionOk() ? 2600 : 0);
}

function renderTop(v: GameView) {
  const foe = v.players[topSeat()], me = v.players[botSeat()];
  const tag = (p: typeof foe) => rankTag(p.bot ? null : T!.seats[v.players.indexOf(p)]?.id) + esc(p.name);
  put('#vsName', T!.spectator ? `${tag(me)} vs ${tag(foe)}` : `vs ${tag(foe)}${foe.bot && foe.level !== null ? ` (${BOT_LEVELS[foe.level]} bot)` : ''}`);
  $('#modeLine').textContent = `${MODES[v.rules.mode].label} · ${T!.ladder ? 'Ranked' : 'Casual'}${v.phase.k === 'deploy' ? ' · Deploying' : ` · Round ${v.round}`}`;
  $('#foeLbl').textContent = T!.spectator ? `${foe.name.toUpperCase()}'S FLEET` : 'ENEMY FLEET';
  const placing = v.phase.k === 'deploy' && !!v.you && !v.you.fleet;
  $('#atkLbl').textContent = placing ? 'YOUR WATERS · PLACE YOUR FLEET' : T!.spectator ? `${foe.name.toUpperCase()}'S WATERS` : 'ENEMY WATERS';
  $('#defLbl').textContent = T!.spectator ? `${me.name.toUpperCase()}'S FLEET` : 'YOUR FLEET';
  put('#foeFleet', FLEET.map(f => `<span class="fchip${foe.sunk.includes(f.kind) ? ' sunk' : ''}" style="width:${f.len * 9 + 12}px" title="${f.name}">${f.len}</span>`).join(''));
  const s = me.shots, h = me.hits;
  $('#atkStats').textContent = `Shots ${s} · Hits ${h} · ${s ? Math.round((h / s) * 100) + '%' : '–'}`;
}

function shipsFor(v: GameView, seat: number): BoardShip[] {
  const fleet = fleetOf(seat);
  return v.players[seat].ships.map(s => ({ x: s.x, y: s.y, dir: s.dir, kind: FLEET[s.i].kind, len: FLEET[s.i].len, sunk: s.sunk, fleet }));
}

// ---- Locker looks: each admiral's fleet, and the host's table theme around the waters.
function fleetOf(seat: number): string[] | null {
  const s = T?.seats[seat];
  if (!s || s.bot) return null;
  const g = gameLook(s.id);
  return g && g.a.length >= 3 ? g.a.map(String) : null;
}
function wantTableLooks() {
  if (!T) return;
  wantLooks(T.seats.filter(s => s && !s.bot).map(s => s.id));
  tableTheme(T.seats.find(s => s && s.host && !s.bot)?.id, (t, felt) => {
    const bg = `radial-gradient(ellipse at 50% 28%, ${shade(felt, 0.1)} 0%, ${shade(felt, -0.35)} 62%, ${shade(t.room, -0.6)} 100%)`;
    return `#atk, #def, #game.deploy #atk { background: ${bg}; }`;
  });
}
onLooksChange(() => { if (T?.view) renderBoards(T.view); });

function renderBoards(v: GameView) {
  wantTableLooks();
  const top = topSeat(), bot = botSeat();
  atkB!.setShips(shipsFor(v, top));
  atkB!.setMarks(v.players[top].marks, ui.lateTop);
  const aimLive = myTurn();
  const ghost = new Map<number, 'ok' | 'bad'>();
  if (aimLive && ui.hover !== null && !ui.aim.has(ui.hover) && v.players[top].marks[ui.hover] === 0) ghost.set(ui.hover, 'ok');
  atkB!.setLook({ aim: ui.aim, live: aimLive, dead: v.you?.dead ?? null, ghost });
  defB!.setShips(shipsFor(v, bot));
  defB!.setMarks(v.players[bot].marks, ui.lateBot);
  defB!.setLook({});
  ui.lateTop = new Map(); ui.lateBot = new Map();
}

/** Play missiles for any volleys we haven't shown yet, with a big call-out after the last one lands. */
function animateVolleys(v: GameView) {
  const fresh = v.volleys.filter(x => x.n > ui.seenN);
  if (!fresh.length) return;
  ui.seenN = fresh[fresh.length - 1].n;
  let t = 0;
  for (const vo of fresh) {
    const onTop = 1 - vo.seat === topSeat();
    const b = onTop ? atkB! : defB!;
    const late = onTop ? ui.lateTop : ui.lateBot;
    vo.cells.forEach((c, i) => {
      const at = t + i * (vo.cells.length > 1 ? 380 : 0);
      b.fire(c, vo.result[i], at);
      if (motionOk()) late.set(c, at + 600);
    });
    const end = t + (vo.cells.length - 1) * 380 + 650;
    setTimeout(() => bang(vo, onTop), motionOk() ? end : 0);
    t = end + 500;
  }
}

function bang(vo: GameView['volleys'][number], onTop: boolean) {
  const mine = vo.seat === you();
  const foeName = V()?.players[vo.seat]?.name ?? 'Enemy';
  let text: string, sub: string, kind: string;
  const where = vo.cells.map(coord).join(' ');
  if (vo.sunk.length) {
    kind = mine || (T?.spectator && onTop) ? 'sunk' : 'lost';
    text = mine ? 'SUNK!' : T?.spectator ? 'SUNK!' : 'SHIP LOST';
    sub = mine ? `You sank the enemy ${vo.sunk.join(' and ')}` : T?.spectator ? `${foeName} sank the ${vo.sunk.join(' and ')}` : `${foeName} sank your ${vo.sunk.join(' and ')}`;
  } else if (vo.result.includes('?')) {
    kind = vo.hits ? 'hit' : 'miss';
    text = vo.hits ? `${plural(vo.hits, 'HIT')}` : 'ALL MISSED';
    sub = `${vo.cells.length} shots · you don't learn which`;
  } else if (vo.hits) {
    kind = 'hit';
    text = mine ? (vo.hits > 1 ? `${vo.hits} HITS` : 'DIRECT HIT') : T?.spectator ? 'HIT' : 'YOU’RE HIT';
    const names = vo.names.filter(Boolean);
    sub = where + (names.length ? ` · ${[...new Set(names)].join(', ')}` : '');
  } else {
    kind = 'miss';
    text = mine ? 'MISS' : T?.spectator ? 'MISS' : 'THEY MISSED';
    sub = where;
  }
  if (vo.timedOut) sub += ' · out of time, fired at random';
  const el = $('#bang');
  ui.bangN++;
  el.className = `bang ${kind} b${ui.bangN % 2}`;
  el.innerHTML = `${esc(text)}<small>${esc(sub)}</small>`;
}

/* ---------------- deploy */

function placeGhost(): { cells: number[]; ok: boolean } | null {
  if (ui.sel === null || ui.hover === null) return null;
  const f = FLEET[ui.sel];
  const s: Ship = { x: ui.hover % SIZE, y: Math.floor(ui.hover / SIZE), dir: ui.dir };
  const fit = (s.dir === 'h' ? s.x + f.len <= SIZE : s.y + f.len <= SIZE);
  const cells = cellsOf(s, f.len).filter(c => c < SIZE * SIZE && (s.dir === 'v' || Math.floor(c / SIZE) === s.y));
  return { cells, ok: fit && canPut(ui.sel, s) };
}

function canPut(idx: number, s: Ship): boolean {
  const f = FLEET[idx];
  if (s.x < 0 || s.y < 0 || (s.dir === 'h' ? s.x + f.len > SIZE : s.y + f.len > SIZE)) return false;
  const used = new Set<number>();
  const apart = !!V()?.rules.apart;
  ui.place.forEach((o, i) => {
    if (!o || i === idx) return;
    cellsOf(o, FLEET[i].len).forEach(c => {
      used.add(c);
      if (apart) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (c % SIZE) + dx, y = Math.floor(c / SIZE) + dy;
        if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) used.add(y * SIZE + x);
      }
    });
  });
  return cellsOf(s, f.len).every(c => !used.has(c));
}

function renderPlace() {
  const v = V();
  if (!v || !placeB) return;
  const list: BoardShip[] = [], fleet = fleetOf(you() ?? -1);
  wantTableLooks();
  ui.place.forEach((s, i) => { if (s) list.push({ ...s, kind: FLEET[i].kind, len: FLEET[i].len, fleet }); });
  placeB.setShips(list, ui.drop);
  const g = placeGhost();
  const ghost = new Map<number, 'ok' | 'bad'>();
  g?.cells.forEach(c => ghost.set(c, g.ok ? 'ok' : 'bad'));
  placeB.setLook({ live: !ui.sent, ghost });
  put('#fleetList', `<div class="lbl">YOUR FLEET · ${ui.place.filter(Boolean).length} of 5 placed</div>` + FLEET.map((f, i) =>
    `<button type="button" class="pship${ui.sel === i ? ' on' : ''}${ui.place[i] ? ' done' : ''}" data-ship="${i}" ${ui.sent ? 'disabled' : ''}>
      <span class="pn">${f.name}</span><span class="segs">${'<i></i>'.repeat(f.len)}</span><span class="pst">${ui.place[i] ? '✓' : f.len}</span></button>`).join(''));
}

function onPlace(c: number) {
  if (ui.sent) return;
  const s: Ship = { x: c % SIZE, y: Math.floor(c / SIZE), dir: ui.dir };
  if (ui.sel === null) {
    // Pick up the ship under the finger.
    const i = ui.place.findIndex((o, k) => o && cellsOf(o, FLEET[k].len).includes(c));
    if (i >= 0) { ui.dir = ui.place[i]!.dir; ui.place[i] = null; ui.sel = i; }
    renderPlace(); renderBar(V()!);
    return;
  }
  if (!canPut(ui.sel, s)) {
    // Tapping a placed ship while holding another swaps to it.
    const i = ui.place.findIndex((o, k) => o && cellsOf(o, FLEET[k].len).includes(c));
    if (i >= 0) { ui.sel = i; ui.dir = ui.place[i]!.dir; ui.place[i] = null; renderPlace(); renderBar(V()!); return; }
    toast(V()?.rules.apart ? "That doesn't fit. Ships can't touch at this table." : "That doesn't fit there.");
    return;
  }
  ui.place[ui.sel] = s;
  ui.drop = ui.sel;
  const next = ui.place.findIndex(x => !x);
  ui.sel = next >= 0 ? next : null;
  ui.hover = null;
  renderPlace(); renderBar(V()!);
}

/* ---------------- battle */

function onAim(c: number) {
  const v = V();
  if (!v || !myTurn()) return;
  if (v.players[topSeat()].marks[c] !== 0) { toast(`You already fired at ${coord(c)}.`); return; }
  const need = v.you!.need;
  if (ui.aim.has(c)) {
    if (need === 1) return fire();
    ui.aim.delete(c);
  } else if (need === 1) { ui.aim.clear(); ui.aim.add(c); }
  else if (ui.aim.size < need) ui.aim.add(c);
  else toast(`You have ${plural(need, 'shot')}. Tap an aimed square to take it back.`);
  renderBoards(v); renderBar(v);
}

function fire() {
  const v = V();
  if (!v || !myTurn() || ui.aim.size !== v.you!.need) return;
  room?.send('act', { t: 'fire', cells: [...ui.aim] });
  ui.aim.clear();
  renderBoards(v); renderBar(v);
}

function renderFleetList(v: GameView) {
  const seat = botSeat(), p = v.players[seat];
  const last = [...v.volleys].reverse().find(x => x.seat === topSeat());
  const ships = p.ships;
  put('#fleetList', `<div class="lbl">${T!.spectator ? esc(p.name.toUpperCase()) + "'S SHIPS" : 'YOUR SHIPS'}</div>` + FLEET.map((f, i) => {
    const s = ships.find(x => x.i === i);
    const cells = s ? cellsOf(s, f.len) : [];
    const hit = cells.filter(c => p.marks[c] === 2).length;
    const sunk = p.sunk.includes(f.kind);
    return `<div class="fl${sunk ? ' sunk' : ''}"><span class="fn"><b>${f.name}</b><span>${sunk ? 'SUNK' : s ? `${f.len - hit}/${f.len}` : ''}</span></span><span class="segs">${(cells.length ? cells : Array(f.len).fill(-1)).map(c => `<i class="${c >= 0 && p.marks[c] === 2 ? 'x' : ''}"></i>`).join('')}</span></div>`;
  }).join('') + `<p class="lastshot">${last ? esc(`${v.players[last.seat].name} fired at ${last.cells.map(coord).join(', ')}: ${last.result.includes('?') ? plural(last.hits, 'hit') : last.hits ? plural(last.hits, 'hit') : 'miss'}${last.sunk.length ? `, sank ${last.sunk.join(', ')}` : ''}.`) : v.phase.k === 'deploy' ? 'Both fleets are getting into position.' : 'No shots at your fleet yet.'}</p>`);
}

function renderBar(v: GameView) {
  const foe = v.players[topSeat()];
  let hint = '', btns = '';
  if (T!.spectator) {
    hint = v.phase.k === 'over' ? 'Game over.' : v.phase.k === 'deploy' ? 'Captains are placing their fleets.' : `${v.players[v.cur].name} is aiming.`;
  } else if (v.phase.k === 'deploy') {
    const placed = ui.place.filter(Boolean).length;
    if (v.you?.fleet || ui.sent) hint = foe.ready ? 'Both fleets ready.' : `Fleet ready. Waiting for ${foe.name} to place theirs.`;
    else {
      hint = ui.sel !== null ? `Tap the water to place your ${FLEET[ui.sel].name} (${ui.dir === 'h' ? 'across' : 'down'}).` : placed === 5 ? 'All set. Tap a ship to move it, or lock in your fleet.' : 'Tap a ship to place it.';
      const ready = placed === 5 && !fleetError(ui.place, v.rules.apart);
      btns = `<button data-b="rotate">Rotate</button><button data-b="random">Random</button><button class="fire${ready ? ' go' : ''}" data-b="ready" ${ready ? '' : 'disabled'}>READY</button>`;
    }
  } else if (v.phase.k === 'fire') {
    const need = v.you?.need ?? 1;
    if (myTurn()) {
      hint = need > 1 ? `Salvo: one shot for each ship you have afloat. Pick ${need} squares${v.rules.mode === 'hidden' ? ". You'll only hear how many hit" : ''}.`
        : ui.aim.size ? `Aimed at ${coord([...ui.aim][0])}. Tap FIRE, or tap it again.` : 'Tap a square in enemy waters to aim.';
      if ((v.phase as any).again) hint = 'Hit! Fire again. ' + hint;
    } else hint = `${foe.name} is aiming at your fleet…`;
    const ready = myTurn() && ui.aim.size === need;
    btns = `<button class="fire${ready ? ' go' : ''}" data-b="fire" ${ready ? '' : 'disabled'}>FIRE${need > 1 ? ` ${ui.aim.size}/${need}` : ''}</button>`;
  } else {
    hint = (v.phase as any).reason ?? 'Game over.';
    btns = '<button data-b="result" class="pri">Results</button>';
  }
  $('#hint').textContent = hint;
  put('#barBtns', btns);
  const pill = $('#turnPill');
  const go = myTurn() || (v.phase.k === 'deploy' && !!v.you && !v.you.fleet && !ui.sent);
  pill.classList.toggle('go', go);
  turnAlerts.report(T?.status === 'playing' && v.phase.k === 'fire' && v.players[v.cur] ? { key: `${v.round}:${v.cur}`, isMe: myTurn(), name: v.players[v.cur].name } : null);
  pill.dataset.base = v.phase.k === 'over' ? 'GAME OVER' : v.phase.k === 'deploy' ? (go ? 'DEPLOY' : 'WAITING') : myTurn() ? 'YOUR SHOT' : T!.spectator ? `${v.players[v.cur].name.toUpperCase()}` : 'ENEMY TURN';
}

function tickClock() {
  clearInterval(clock);
  const draw = () => {
    const pill = $('#turnPill');
    const left = T?.deadline ? Math.max(0, Math.ceil((T.deadline - Date.now()) / 1000)) : 0;
    pill.textContent = (pill.dataset.base ?? '') + (left && T?.status === 'playing' ? ` · ${left}s` : '');
    pill.classList.toggle('low', !!left && left <= 10);
  };
  draw();
  if (T?.deadline) clock = window.setInterval(draw, 500);
}

/* ------------------------------------------------------------------ chat, log, waiting room */

function renderLog(v: GameView) {
  const last = v.log[v.log.length - 1]?.at ?? 0;
  if (last === lastLogAt) return;
  lastLogAt = last;
  $('#log').innerHTML = v.log.map(l => `<div${l.seat < 0 ? ' class="sys"' : ''}>${esc(l.text)}</div>`).join('');
  $('#log').scrollTop = 1e6;
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : 'playing', openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = `${t.settings.name}: waiting for a captain`;
  put('#wSeats', t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.bot ? ` <span class="note">${s.level} bot</span>` : ''}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    Array.from({ length: Math.max(0, t.settings.players - t.seats.length - invited) }, () => '<div class="seatrow note">Open seat: a bot takes it if you start now</div>').join(''));
  $('#wRules').innerHTML = t.summary.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  put('#wInvite', t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  $('#wNote').textContent = host ? 'Family members can join from the lobby. Start now to play the bot.' : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  const lad = t.ladder ? MODES[t.ladder as keyof typeof MODES]?.label : null;
  $('#wRank').textContent = lad ? `Ranked on the ${lad} ladder. Ranks move only when two people play; bot games count as wins and losses.` : 'Casual game: ranks do not change.';
}

/* ------------------------------------------------------------------ results */

function showResult(update = false) {
  const v = V();
  if (!result || !T || !v?.final) return;
  if (resultShown === result.matchId && !update) return;
  resultShown = result.matchId;
  const order = [...v.final].sort((a, b) => a.place - b.place);
  const mine = order.find(f => f.seat === T!.you);
  const delta = (seat: number) => { const pid = result.seats.find((s: any) => s.seat === seat)?.playerId; const r = ratings?.ratings?.find((x: any) => x.playerId === pid); return rankDelta(r); };
  const win = mine?.place === 1;
  const title = T.spectator ? `${esc(v.players[order[0].seat].name)} wins` : win ? 'VICTORY' : 'DEFEAT';
  const note = T.spectator ? 'You watched as a spectator, so your record does not change.' : result.ranked ? (!ratings ? 'Sending the result to your launcher…' : ratings.ratings?.length ? 'Ranks updated by your launcher.' : (result.seats.filter((x: any) => !x.bot).length < 2 ? 'Saved as a win or loss. Ranks only move when two people play.' : 'Saved by your launcher.')) : 'Casual game: wins and losses count, ranks do not change.';
  const rows = order.map(f => {
    const p = v.players[f.seat], d = delta(f.seat);
    const acc = f.shots ? Math.round((f.hits / f.shots) * 100) + '%' : '–';
    return `<tr class="${f.seat === T!.you ? 'me' : ''}"><td>${f.place === 1 ? '★ ' : ''}${rankTag(p.bot ? null : T!.seats[f.seat]?.id)}${esc(f.seat === T!.you ? 'You' : p.name)}${p.bot ? ' <span class="note">bot</span>' : ''}</td><td class="num">${f.shipsLeft}</td><td class="num">${f.sunk}</td><td class="num">${f.shots}</td><td class="num">${acc}</td>${result.ranked ? `<td class="num ${d === null ? '' : d >= 0 ? 'pos' : 'neg'}">${d === null ? '–' : (d >= 0 ? '+' : '') + d}</td>` : ''}</tr>`;
  }).join('');
  const host = T.seats[T.you ?? -1]?.host;
  void ask(`<span class="restitle ${win || T.spectator ? 'win' : 'lose'}">${title}</span>`, `<p>${esc((v.phase as any).reason ?? result.endReason)}.</p>
    <div class="scroll"><table class="res"><tr><th>Captain</th><th class="num">Ships left</th><th class="num">Sank</th><th class="num">Shots</th><th class="num">Accuracy</th>${result.ranked ? '<th class="num">Rank</th>' : ''}</tr>${rows}</table></div><p class="note">${note}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the boards</button></div>`)
    .then(r => { if (r === 'again') room?.send('rematch'); else if (r === 'ranks') location.hash = 'ranks'; else if (r === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ input */

function onBar(cmd: string) {
  const v = V();
  if (!v) return;
  if (cmd === 'fire') return fire();
  if (cmd === 'result') { resultShown = ''; return showResult(); }
  if (cmd === 'rotate') { ui.dir = ui.dir === 'h' ? 'v' : 'h'; }
  else if (cmd === 'random') {
    ui.place = randomFleet(Math.random, v.rules.apart);
    ui.sel = null; ui.drop = null;
  } else if (cmd === 'ready') {
    const fleet = ui.place as Ship[];
    const err = fleetError(fleet, v.rules.apart);
    if (err) { toast(err); return; }
    ui.sent = true;
    room?.send('act', { t: 'deploy', fleet });
  }
  renderPlace(); renderBar(v);
}

export function initTable() {
  dock = new AvDock({
    game: 'battleship', strip: true, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: false, cam: true }); },
    corner: 'br', phoneCorner: 'tr', landCorner: 'tr', foldOnPhone: true, offset: { x: 322, y: 60, px: 0, py: 96, lx: 130, ly: 4 },
  });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  $('#barBtns').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-b]');
    if (b && !b.disabled) onBar(b.dataset.b!);
  });
  $('#fleetList').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ship]');
    if (!b || b.disabled || ui.sent) return;
    const i = +b.dataset.ship!;
    if (ui.place[i]) { ui.dir = ui.place[i]!.dir; ui.place[i] = null; }
    ui.sel = ui.sel === i && !ui.place[i] ? ui.sel : i;
    renderPlace(); renderBar(V()!);
  });
  $('#chatBtn').addEventListener('click', () => document.body.classList.toggle('talk'));
  $('#talkClose').addEventListener('click', () => document.body.classList.remove('talk'));
  $('#rulesBtn').addEventListener('click', () => {
    const r = V()?.rules ?? T?.settings;
    if (r) void ask('Rules at this table', `<ul>${rulesSummary(r).map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="row"><button class="pri" data-v="x">Close</button></div>`);
  });
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  $('#talkTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (!b) return;
    $$('#talkTabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#chatPane').hidden = b.dataset.t !== 'chat'; $('#logPane').hidden = b.dataset.t !== 'log';
  });
  $('#leaveBtn').addEventListener('click', async () => {
    if (T?.status === 'playing' && !T.spectator && (await ask('Leave the game?', '<p>An Easy bot finishes the game for you. In a ranked game this counts as your result.</p><div class="row"><button class="pri" data-v="go">Leave</button><button data-v="x">Stay</button></div>')) !== 'go') return;
    void leave();
  });
  $('#wLeave').addEventListener('click', () => void leave());
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', {}));
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  $('#atkHost').addEventListener('pointerleave', () => { ui.hover = null; const v = V(); if (v) renderBoards(v); });
  $('#atkHost').addEventListener('pointerover', () => { const v = V(); if (v && myTurn()) renderBoards(v); });
  document.addEventListener('keydown', e => {
    if (!$('#play').classList.contains('on') || (e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'Enter') fire();
    if (e.key === 'r' || e.key === 'R') { if (V()?.phase.k === 'deploy') onBar('rotate'); }
    if (e.key === 'Escape') document.body.classList.remove('talk');
  });
  voice.onChange(renderMic);
  renderEmpty();
}
