import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from 'colyseus.js';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomFleet, rng } from '@broadside/rules';
import { config } from '../src/config.js';

let port = 0;
let shutdown: () => Promise<void>;
let launcherHits: any[] = [];

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'broadside-'));
  // A fake launcher that records results.
  const fake = createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      launcherHits.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ratings: [] }));
    });
  });
  await new Promise<void>(r => fake.listen(0, r));
  Object.assign(config, { devAuth: true, dataDir: dir, botDelayMs: 0 });
  Object.assign(config.launcher, { apiUrl: `http://127.0.0.1:${(fake.address() as any).port}`, resultSecret: 'test-secret' });
  const { Outbox } = await import('../src/outbox.js');
  const ob = await import('../src/outbox.js');
  // rebind the shared outbox to the test settings
  Object.assign((ob.outbox as any).opts, { dataDir: dir, apiUrl: config.launcher.apiUrl, secret: 'test-secret' });
  (ob.outbox as any).dir = path.join(dir, 'outbox');
  await ob.outbox.start(200);
  void Outbox;
  const { createApp } = await import('../src/app.js');
  const { gameServer } = createApp();
  port = 30000 + Math.floor(Math.random() * 20000);
  await gameServer.listen(port);
  shutdown = async () => { ob.outbox.stop(); await gameServer.gracefullyShutdown(false); fake.close(); };
});

afterAll(async () => { await shutdown?.(); });

function client(name: string) {
  const c = new Client(`ws://127.0.0.1:${port}`);
  c.auth.token = `dev:${name}`;
  return c;
}

/** Plays whatever is asked of this seat: a random fleet when deploying, then the first open squares. */
function autoplay(room: Room) {
  let key = '';
  const rnd = rng(Math.floor(Math.random() * 1e9));
  room.onMessage('error', () => {});
  room.onMessage('table', (t: any) => {
    const v = t.view;
    if (!v || t.status !== 'playing' || !v.you?.canAct) return;
    const k = JSON.stringify([v.phase, v.cur, v.round, v.volleys.length]);
    if (k === key) return;
    key = k;
    if (v.phase.k === 'deploy') return room.send('act', { t: 'deploy', fleet: randomFleet(rnd, false) });
    const foe = v.players[1 - v.you.seat];
    const open: number[] = [];
    foe.marks.forEach((m: number, i: number) => { if (m === 0) open.push(i); });
    room.send('act', { t: 'fire', cells: open.slice(0, v.you.need) });
  });
}

describe('table room', () => {
  it('rejects players without a token', async () => {
    const c = new Client(`ws://127.0.0.1:${port}`);
    await expect(c.create('table', {})).rejects.toBeTruthy();
  });

  it('plays a full ranked quick game between two people, hides fleets, and reports the result', async () => {
    const a = await client('Ana').create('table', { quickLadder: 'classic' });
    const b = await client('Ben').joinById(a.roomId);
    const spec = await client('Cy').joinById(a.roomId, { spectate: true });
    const errors: string[] = [];
    [a, b].forEach(r => r.onMessage('error', (e: string) => errors.push(e)));
    expect(a.roomId).toBeTruthy();
    let specView: any = null;
    let leaked = false;
    spec.onMessage('table', (t: any) => {
      specView = t;
      if (t.view?.phase.k === 'fire' && t.view.players.some((p: any) => p.ships.some((x: any) => !x.sunk))) leaked = true;
    });
    for (const r of [spec]) { r.onMessage('chat', () => {}); r.onMessage('chatHistory', () => {}); r.onMessage('result', () => {}); }
    for (const r of [a, b]) { r.onMessage('chat', () => {}); r.onMessage('chatHistory', () => {}); r.onMessage('ratings', () => {}); }
    autoplay(a);
    autoplay(b);
    const done = new Promise<any>(res => a.onMessage('result', res));
    b.onMessage('result', () => {});
    let lastA: any = null;
    a.onMessage('table', (t: any) => (lastA = t));
    await new Promise(r => setTimeout(r, 200));
    expect(lastA.hostId).toBe('dev-ana');
    b.send('start'); // not host: ignored
    await new Promise(r => setTimeout(r, 100));
    expect(errors).toContain('Only the host can do that');
    a.send('start');
    const result = await done;
    expect(result.ranked).toBe(true);
    expect(result.ladder).toBe('classic');
    expect(result.seats.every((s: any) => typeof s.finalCash === 'number' && typeof s.stats.shotsFired === 'number')).toBe(true);
    expect(result.seats).toHaveLength(2);
    expect(result.seats.filter((s: any) => s.bot)).toHaveLength(0);
    expect(result.seats.find((s: any) => s.playerId === 'dev-ben')).toBeTruthy();
    expect(specView.spectator).toBe(true);
    expect(specView.view.you).toBeNull();
    expect(leaked).toBe(false);
    // outbox delivered it, signed, with an idempotency key
    for (let i = 0; i < 50 && !launcherHits.length; i++) await new Promise(r => setTimeout(r, 100));
    const hit = launcherHits.find(h => h.url === '/v1/matches');
    expect(hit.body.matchId).toBe(result.matchId);
    expect(hit.headers['idempotency-key']).toBe(result.matchId);
    expect(hit.headers['x-game-signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    await Promise.all([a.leave(), b.leave(), spec.leave()]);
  }, 60000);

  it('plays a salvo game against an Expert bot', async () => {
    const a = await client('Dee').create('table', { quickLadder: 'salvo', botLevel: 3 });
    for (const t of ['chat', 'chatHistory', 'ratings']) a.onMessage(t, () => {});
    autoplay(a);
    const done = new Promise<any>(res => a.onMessage('result', res));
    await new Promise(r => setTimeout(r, 100));
    a.send('start');
    const result = await done;
    expect(result.seats).toHaveLength(2);
    expect(result.seats.filter((s: any) => s.bot)).toHaveLength(1);
    expect(result.seats.some((s: any) => s.stats.won === 1 || s.stats.won === true)).toBe(true);
    await a.leave();
  }, 60000);

  it('voice tokens are refused to non-seated players', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/voice-token`, { method: 'POST', headers: { authorization: 'Bearer dev:Zed', 'content-type': 'application/json' }, body: JSON.stringify({ room: 'table:nope' }) });
    expect([403, 503]).toContain(res.status);
  });
});
