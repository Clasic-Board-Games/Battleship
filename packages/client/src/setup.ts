import { BOT_BLURB, MODES, PRESETS, TURN_SECONDS, ladderFor, rulesSummary, sanitizeTable, type BotLevel, type LadderId, type TableSettings } from '@broadside/rules';
import { MODE_ART, joinRoom } from './lobby.js';
import { net } from './net.js';
import { app, setSetting } from './state.js';
import { $, esc, toast } from './ui.js';

let S: TableSettings = sanitizeTable({ ...PRESETS.classic.rules, name: '' });
let table: 'casual' | 'ranked' | 'kids' = 'ranked';

function set(patch: Partial<TableSettings>) {
  S = sanitizeTable({ ...S, ...patch });
  render();
}

function pickMode(m: LadderId) {
  S = sanitizeTable({ ...(table === 'ranked' ? PRESETS[m].rules : { ...S, mode: m }), name: S.name });
  render();
}

function render() {
  const M = MODES[S.mode];
  $('#modeCards').innerHTML = (Object.keys(MODES) as LadderId[]).map(k => `<button type="button" class="mode${k === S.mode ? ' on' : ''}" data-mode="${k}" role="radio" aria-checked="${k === S.mode}" style="--mc:${MODE_ART[k]}"><b>${MODES[k].label}</b><small>${esc(MODES[k].blurb)}</small><span class="meta">${MODES[k].minutes} min · ages ${MODES[k].ages}</span></button>`).join('');
  const f: string[] = [];
  const locked = table === 'ranked';
  f.push(`<div class="field"><span>Table type</span><div class="seg" id="tblType">${(['casual', 'ranked', 'kids'] as const).map(k => `<button type="button" data-tt="${k}" class="${table === k ? 'on' : ''}">${{ casual: 'Casual', ranked: 'Ranked', kids: 'Kids' }[k]}</button>`).join('')}</div></div>`);
  f.push(`<label class="field"><span>Bot level if nobody joins</span><select id="setDiff">${([0, 1, 2, 3] as BotLevel[]).map(l => `<option value="${l}" ${l === (table === 'kids' ? 0 : 1) ? 'selected' : ''}>${BOT_BLURB[l]}</option>`).join('')}</select></label>`);
  f.push(`<label class="field"><span>Turn timer</span><select data-k="turnSeconds" ${locked ? 'disabled' : ''}>${TURN_SECONDS.map(t => `<option value="${t}" ${t === S.turnSeconds ? 'selected' : ''}>${t ? `${t} seconds` : 'No timer'}</option>`).join('')}</select></label>`);
  f.push(`<label class="field"><span>Table name</span><input data-k="name" maxlength="40" value="${esc(S.name)}" placeholder="${esc(M.label)} table"></label>`);
  f.push(`<div class="field full"><span>House rules${locked ? ' (locked at ranked tables)' : ''}</span>
    ${S.mode !== 'hidden' ? `<label class="chk"><input type="checkbox" data-k="everyHit" ${S.everyHit ? 'checked' : ''} ${locked ? 'disabled' : ''}> Name the ship on every hit, not only when it sinks</label>` : ''}
    <label class="chk"><input type="checkbox" data-k="again" ${S.again ? 'checked' : ''} ${locked ? 'disabled' : ''}> A hit earns another turn</label>
    <label class="chk"><input type="checkbox" data-k="apart" ${S.apart ? 'checked' : ''} ${locked ? 'disabled' : ''}> Ships can't touch, not even at the corners</label>
    <label class="chk"><input type="checkbox" data-k="helper" ${S.helper ? 'checked' : ''} ${locked ? 'disabled' : ''}> Aim helper: grey out squares where no ship can fit</label></div>`);
  $('#form').innerHTML = f.join('');
  const lad = ladderFor(S);
  const ranked = table === 'ranked' && !!lad;
  $('#sumStatus').innerHTML = ranked ? `<span class="tag rk">Ranked · ${esc(M.label)} ladder</span>` : `<span class="tag">${table === 'kids' ? 'Kids' : 'Casual'}</span> <span class="note">Wins count, ratings don't move.</span>`;
  $('#sumList').innerHTML = rulesSummary(S).map(x => `<li>${esc(x)}</li>`).join('');
  const saved = app.settings.game.savedPresets ?? [];
  $('#saved').innerHTML = saved.length ? saved.map((p, i) => `<button data-saved="${i}">${esc(p.name)}</button>`).join('') : '';
}

export function renderPresets() { render(); }

export function initSetup() {
  $('#modeCards').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mode]'); if (b) pickMode(b.dataset.mode as LadderId); });
  $('#form').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tt]');
    if (!b) return;
    table = b.dataset.tt as typeof table;
    if (table === 'ranked') S = sanitizeTable({ ...PRESETS[S.mode].rules, name: S.name });
    else if (table === 'kids') S = sanitizeTable({ ...S, helper: true, turnSeconds: 0, apart: false });
    render();
  });
  $('#form').addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.k as keyof TableSettings | undefined;
    if (!k) return;
    if (t.type === 'checkbox') return set({ [k]: t.checked } as any);
    if (k === 'name') return set({ name: t.value });
    set({ [k]: +t.value } as any);
  });
  $('#create').addEventListener('click', () => {
    const lvl = ($('#setDiff') as HTMLSelectElement | null)?.value ?? '1';
    const settings = { ...S, name: S.name || `${MODES[S.mode].label} table`, ranked: table === 'ranked' && !!ladderFor(S) };
    void joinRoom(net.createTable(settings, +lvl as BotLevel));
  });
  $('#saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $<HTMLInputElement>('#presetName').value.trim();
    if (!name) return;
    const list = [...(app.settings.game.savedPresets ?? []).filter(p => p.name !== name), { name, rules: { ...S } }].slice(-8);
    setSetting('game', 'savedPresets', list);
    $<HTMLInputElement>('#presetName').value = '';
    toast(`Saved "${name}"`);
    render();
  });
  $('#saved').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-saved]');
    const p = b && app.settings.game.savedPresets?.[+b.dataset.saved!];
    if (p) { S = sanitizeTable(p.rules); table = ladderFor(S) ? 'ranked' : S.helper ? 'kids' : 'casual'; render(); }
  });
  render();
}
