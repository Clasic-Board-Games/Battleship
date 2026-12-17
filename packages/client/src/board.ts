import { FLEET, SIZE, coord, type Ship, type ShipKind } from '@broadside/rules';

/** Cell size the board is drawn at; the whole stage is scaled to fit its host. */
const C = 30;
const W = C * SIZE;
const P = 'position:absolute;';

export interface BoardShip extends Ship { kind: ShipKind; len: number; sunk?: boolean; /** The owner's Broadside fleet from the launcher Locker: [hull, deck, accent]. */ fleet?: string[] | null }

const mix = (hex: string, amt: number) => {
  const n = parseInt(hex.slice(1), 16), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  const f = (c: number) => Math.round((t - c) * p + c).toString(16).padStart(2, '0');
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
};
export interface BoardOpts {
  /** Enemy waters: ships use the rust palette and only sunk ones are shown. */
  enemy: boolean;
  /** Camera tilt and twist. */
  tilt?: number;
  twist?: number;
  onTap?: (c: number) => void;
  onHover?: (c: number | null) => void;
}
export interface CellLook { aim?: Set<number>; ghost?: Map<number, 'ok' | 'bad'>; dead?: boolean[] | null; live?: boolean; picked?: Set<number> }

const motionOk = () => !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** A 3D ship made of CSS faces. The bow points right before the box is rotated for vertical ships. */
function shipHtml(sh: BoardShip, enemy: boolean, anim: 'bob' | 'sink' | 'sunk' | 'drop'): { html: string; h: number } {
  const L = sh.len * C, h = Math.max(3, Math.round(C * (sh.kind === 'sub' ? 0.2 : 0.3)));
  let pal = enemy ? { top: '#b08468', deck: '#7d5a47', side: '#3f2a22', blk: '#8e6a55', blkTop: '#c49a7e', gun: '#2b1d17' }
    : { top: '#dfe6ec', deck: '#a7b4c0', side: '#3d4955', blk: '#c4cdd6', blkTop: '#f2f5f8', gun: '#26313b' };
  // A Locker fleet (Jolly Roger, Arctic Patrol, Stealth) repaints the hull, deck, bridge and guns.
  if (sh.fleet && sh.fleet.length >= 3) {
    const [hull, deck, acc] = sh.fleet;
    pal = { top: mix(deck, 0.35), deck, side: hull, blk: mix(deck, 0.12), blkTop: mix(deck, 0.5), gun: acc };
  }
  const dl = C * .08, dw = L - C * .14, dt = C * .19, dh = C * .62;
  const clip = sh.kind === 'sub' ? 'polygon(3% 22%,10% 0,86% 0,100% 50%,86% 100%,10% 100%,3% 78%,0 50%)'
    : sh.kind === 'carrier' ? 'polygon(0 0,93% 0,100% 28%,100% 72%,93% 100%,0 100%)'
      : 'polygon(1% 6%,78% 0,100% 50%,78% 100%,1% 94%,0 50%)';
  const parts: string[] = [];
  parts.push(`${P}left:${dl - 2}px;top:${dt - 2}px;width:${dw + 4}px;height:${dh + 4}px;border-radius:45%;background:rgba(0,12,24,.5);filter:blur(2px);transform:translateZ(.3px)`);
  parts.push(`${P}left:${dl}px;top:${dt + dh}px;width:${dw * (sh.kind === 'carrier' ? .95 : .82)}px;height:${h}px;transform-origin:50% 0;transform:rotateX(90deg);background:linear-gradient(180deg,#0d141b,${pal.side} 45%,${pal.side})`);
  parts.push(`${P}left:${dl}px;top:${dt}px;width:${h}px;height:${dh}px;transform-origin:0 50%;transform:rotateY(-90deg);background:${pal.side}`);
  parts.push(`${P}left:${dl}px;top:${dt}px;width:${dw}px;height:${dh}px;transform:translateZ(${h}px);background:linear-gradient(180deg,${pal.top},${pal.deck});clip-path:${clip}`);
  const blk = (fx: number, fy: number, fw: number, fd: number, z0: number, bh: number) => {
    const x = dl + dw * fx, y = dt + dh * fy, w = dw * fw, d = dh * fd;
    parts.push(`${P}left:${x}px;top:${y + d}px;width:${w}px;height:${bh}px;transform-origin:50% 0;transform:translateZ(${z0}px) rotateX(90deg);background:linear-gradient(180deg,${pal.side},${pal.blk})`);
    parts.push(`${P}left:${x}px;top:${y}px;width:${bh}px;height:${d}px;transform-origin:0 50%;transform:translateZ(${z0}px) rotateY(-90deg);background:${pal.blk}`);
    parts.push(`${P}left:${x}px;top:${y}px;width:${w}px;height:${d}px;transform:translateZ(${z0 + bh}px);background:${pal.blkTop};border-radius:1px`);
  };
  const gun = (fx: number, dir: number) => {
    const x = dl + dw * fx, y = dt + dh * .5, r = Math.max(3, dh * .42);
    parts.push(`${P}left:${x - r / 2}px;top:${y - r / 2}px;width:${r}px;height:${r}px;border-radius:50%;transform:translateZ(${h + 1.6}px);background:radial-gradient(circle at 40% 35%,${pal.blkTop},${pal.blk});box-shadow:0 0 0 1px ${pal.side}`);
    parts.push(`${P}left:${dir > 0 ? x : x - r * 1.25}px;top:${y - 1}px;width:${r * 1.25}px;height:2px;transform:translateZ(${h + 2.2}px);background:${pal.gun}`);
  };
  if (sh.kind === 'carrier') {
    parts.push(`${P}left:${dl + dw * .06}px;top:${dt + dh * .46}px;width:${dw * .82}px;height:2px;transform:translateZ(${h + .4}px);background:repeating-linear-gradient(90deg,#fff 0 6px,transparent 6px 11px);opacity:.85`);
    parts.push(`${P}left:${dl + dw * .1}px;top:${dt + dh * .16}px;width:${dw * .7}px;height:1px;transform:translateZ(${h + .4}px);background:#ffd76a;opacity:.8`);
    blk(.6, .02, .13, .26, h, h * 1.7);
  } else if (sh.kind === 'sub') blk(.42, .3, .16, .4, h, h * 1.8);
  else if (sh.kind === 'battleship') { blk(.36, .2, .2, .6, h, h * 1.1); blk(.41, .32, .09, .36, h * 2.1, h * 1.1); gun(.66, 1); gun(.78, 1); gun(.18, -1); }
  else if (sh.kind === 'cruiser') { blk(.36, .22, .18, .56, h, h * 1.15); gun(.7, 1); gun(.16, -1); }
  else { blk(.3, .24, .2, .52, h, h); gun(.7, 1); }
  const hullAnim = anim === 'sink' ? 'animation:nvSink 2.6s ease-in forwards;' : anim === 'sunk' ? 'transform:translateZ(-7px) rotateX(-16deg) rotateY(7deg);filter:brightness(.55);'
    : anim === 'drop' ? 'animation:nvDrop .7s cubic-bezier(.3,.7,.3,1) both;' : `animation:nvBob ${2.8 + sh.len * .3}s ease-in-out infinite;`;
  const box = `${P}left:${sh.x * C}px;top:${sh.y * C}px;width:${L}px;height:${C}px;transform-origin:${C / 2}px ${C / 2}px;transform:rotateZ(${sh.dir === 'v' ? 90 : 0}deg);pointer-events:none`;
  return { html: `<div style="${box}"><div style="${P}left:0;top:0;width:${L}px;height:${C}px;${hullAnim}">${parts.map(s => `<div style="${s}"></div>`).join('')}</div></div>`, h };
}

const cellsOf = (s: Ship, len: number) => Array.from({ length: len }, (_, i) => (s.dir === 'v' ? (s.y + i) * SIZE + s.x : s.y * SIZE + s.x + i));

/** One player's ocean drawn as a tilted 3D plane, with ships, pegs, fire, smoke, missiles and splashes. */
export class Board {
  readonly el: HTMLElement;
  private stage: HTMLElement;
  private wrap: HTMLElement;
  private plane: HTMLElement;
  private shipsL: HTMLElement;
  private cellsL: HTMLElement;
  private marksL: HTMLElement;
  private fxL: HTMLElement;
  private cells: HTMLButtonElement[] = [];
  private markKey: string[] = Array(SIZE * SIZE).fill('');
  private shipKey = '';
  private sunkSeen = new Set<number>();
  private zAt: number[] = Array(SIZE * SIZE).fill(0);
  private tilt: number;
  private twist: number;
  private ro: ResizeObserver;

  constructor(host: HTMLElement, private o: BoardOpts) {
    this.tilt = o.tilt ?? 54;
    this.twist = o.twist ?? -10;
    host.innerHTML = '';
    this.el = document.createElement('div');
    this.el.className = 'b3';
    this.el.innerHTML = `<div class="b3stage"><div class="b3wrap"><div class="p3 b3plane">
      <div class="b3ocean"></div><div class="b3edge"></div><div class="b3labels"></div>
      <div class="b3ships"></div><div class="b3cells"></div><div class="b3marks"></div><div class="b3fx"></div></div></div></div>`;
    host.appendChild(this.el);
    const q = (s: string) => this.el.querySelector(s) as HTMLElement;
    this.stage = q('.b3stage'); this.wrap = q('.b3wrap'); this.plane = q('.b3plane');
    this.shipsL = q('.b3ships'); this.cellsL = q('.b3cells'); this.marksL = q('.b3marks'); this.fxL = q('.b3fx');
    this.plane.style.transform = `rotateX(${this.tilt}deg) rotateZ(${this.twist}deg)`;
    const fs = 11, ed = 7;
    q('.b3labels').innerHTML = Array.from({ length: SIZE }, (_, i) =>
      `<span style="${P}left:${-ed - fs - 4}px;top:${i * C}px;width:${fs}px;height:${C}px">${'ABCDEFGHIJ'[i]}</span><span style="${P}top:${-ed - fs - 4}px;left:${i * C}px;width:${C}px;height:${fs}px">${i + 1}</span>`).join('');
    for (let c = 0; c < SIZE * SIZE; c++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'b3c';
      b.style.cssText = `left:${(c % SIZE) * C}px;top:${Math.floor(c / SIZE) * C}px`;
      b.dataset.c = String(c);
      b.setAttribute('aria-label', coord(c));
      this.cells.push(b);
      this.cellsL.appendChild(b);
    }
    this.cellsL.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (b) o.onTap?.(+b.dataset.c!);
    });
    this.cellsL.addEventListener('pointerover', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (b && (e as PointerEvent).pointerType === 'mouse') o.onHover?.(+b.dataset.c!);
    });
    this.cellsL.addEventListener('pointerleave', () => o.onHover?.(null));
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(host);
    this.fit();
  }

  destroy() { this.ro.disconnect(); this.el.remove(); }

  /** Scale the 300px board so the tilted plane fills the host. */
  fit() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const th = this.tilt * Math.PI / 180;
    const needW = W * 1.42, needH = W * (Math.cos(th) + .42) + 40;
    const k = Math.max(.2, Math.min(r.width / needW, r.height / needH));
    this.stage.style.transform = `translate(-50%, -50%) scale(${k.toFixed(3)})`;
  }

  /** Ships to draw. Newly sunk ships play the sinking animation once. */
  setShips(list: BoardShip[], drop: number | null = null) {
    const key = JSON.stringify(list) + drop;
    if (key === this.shipKey) return;
    this.shipKey = key;
    this.zAt.fill(0);
    this.shipsL.innerHTML = list.map(s => {
      const idx = FLEET.findIndex(f => f.kind === s.kind);
      let anim: 'bob' | 'sink' | 'sunk' | 'drop' = 'bob';
      if (s.sunk) { anim = this.sunkSeen.has(idx) || !motionOk() ? 'sunk' : 'sink'; this.sunkSeen.add(idx); }
      else if (drop === idx && motionOk()) anim = 'drop';
      const { html, h } = shipHtml(s, this.o.enemy, anim);
      cellsOf(s, s.len).forEach(c => (this.zAt[c] = s.sunk ? 1 : h + 1));
      return html;
    }).join('');
    this.markKey.fill('');
  }

  /** Forget which ships already sank (a new game at the same table). */
  reset() { this.sunkSeen.clear(); this.shipKey = ''; this.markKey.fill(''); this.marksL.innerHTML = ''; this.fxL.innerHTML = ''; }

  /** Pegs: 1 miss, 2 hit (fire and smoke), 3 fired at with the result hidden. `delay` holds back fresh pegs until a missile lands. */
  setMarks(marks: number[], delay: Map<number, number> = new Map()) {
    const k = 1;
    const bill = `${P}left:0;top:0;width:0;height:0;transform:rotateZ(${-this.twist}deg) rotateX(${-this.tilt}deg) scale(${k})`;
    marks.forEach((m, c) => {
      const key = m ? `${m}:${this.zAt[c]}` : '';
      if (key === this.markKey[c]) return;
      this.markKey[c] = key;
      this.marksL.querySelector(`[data-m="${c}"]`)?.remove();
      if (!m) return;
      const d = delay.get(c);
      const el = document.createElement('div');
      el.dataset.m = String(c);
      el.className = 'b3spot' + (d !== undefined ? ' late' : '');
      el.style.cssText = this.spot(c, m === 2 ? this.zAt[c] : 0) + (d !== undefined ? `;animation-delay:${d}ms` : '');
      const n = c % 7;
      if (m === 2) {
        el.innerHTML = `<div style="${P}left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;background:radial-gradient(circle,rgba(20,10,5,.55),rgba(20,10,5,0) 70%)"></div>
          <div style="${bill}">
          <div style="${P}left:-3px;top:-12px;width:6px;height:12px;border-radius:3px 3px 1px 1px;background:linear-gradient(90deg,#8f1d10,#ff6a4a 45%,#b0261a)"></div>
          <div style="${P}left:-8px;top:-25px;width:16px;height:22px;border-radius:50% 50% 45% 45%/60% 60% 40% 40%;background:radial-gradient(ellipse at 50% 78%,#fff6c2 0,#ffb030 34%,#ff5a36 62%,rgba(255,60,30,0) 72%);transform-origin:50% 100%;animation:nvFlick .${4 + (n % 4)}s infinite"></div>
          <div class="smoke" style="${P}left:-7px;top:-24px;width:14px;height:14px;border-radius:50%;background:radial-gradient(circle,rgba(70,70,76,.85),rgba(70,70,76,0) 70%);animation:nvPuff 2.4s linear infinite;animation-delay:-${(n % 5 * .45).toFixed(2)}s"></div>
          <div class="smoke" style="${P}left:-7px;top:-24px;width:14px;height:14px;border-radius:50%;background:radial-gradient(circle,rgba(70,70,76,.85),rgba(70,70,76,0) 70%);animation:nvPuff 2.4s linear infinite;animation-delay:-${(1.2 + n % 5 * .45).toFixed(2)}s"></div></div>`;
      } else if (m === 1) {
        el.innerHTML = `<div style="${P}left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;border:1.5px solid rgba(255,255,255,.32)"></div>
          <div style="${bill}"><div style="${P}left:-3px;top:-11px;width:6px;height:11px;border-radius:3px 3px 1px 1px;background:linear-gradient(90deg,#9aa8b4,#ffffff 45%,#b7c3cc)"></div></div>`;
      } else {
        el.innerHTML = `<div style="${P}left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;border:1.5px dashed rgba(232,169,28,.7)"></div>
          <div style="${bill}"><div style="${P}left:-3px;top:-11px;width:6px;height:11px;border-radius:3px 3px 1px 1px;background:linear-gradient(90deg,#9c7414,#f4c84a 45%,#b8860b)"></div></div>`;
      }
      this.marksL.appendChild(el);
    });
  }

  /** Aim, placement ghost, aim-helper and whether taps do anything. */
  setLook(l: CellLook) {
    this.el.classList.toggle('armed', !!l.live);
    this.cells.forEach((b, c) => {
      const g = l.ghost?.get(c);
      b.className = 'b3c' + (l.aim?.has(c) ? ' aim' : '') + (g ? ' g' + g : '') + (l.dead?.[c] ? ' dead' : '') + (l.picked?.has(c) ? ' pick' : '') + (this.markKey[c] ? ' done' : '');
    });
  }

  private spot(c: number, z: number) {
    return `${P}left:${((c % SIZE) + .5) * C}px;top:${(Math.floor(c / SIZE) + .5) * C}px;width:0;height:0;transform:translateZ(${z}px);pointer-events:none`;
  }

  /** A missile comes in, then a fireball, a splash, or (result hidden) a grey plume. Starts after `delay` ms. */
  fire(c: number, result: 'hit' | 'miss' | '?', delay: number) {
    if (!motionOk()) return;
    const bill = `${P}left:0;top:0;width:0;height:0;transform:rotateZ(${-this.twist}deg) rotateX(${-this.tilt}deg)`;
    const add = (html: string, z: number, at: number, life: number, extra = '') => {
      setTimeout(() => {
        const el = document.createElement('div');
        el.style.cssText = this.spot(c, z) + extra;
        el.innerHTML = html;
        this.fxL.appendChild(el);
        setTimeout(() => el.remove(), life);
      }, at);
    };
    add(`<div style="${bill}"><div style="${P}left:-2px;top:-70px;width:4px;height:62px;border-radius:2px;background:linear-gradient(180deg,rgba(255,255,255,0),rgba(255,214,140,.95))"></div><div style="${P}left:-3.5px;top:-11px;width:7px;height:11px;border-radius:4px;background:#fff6d0;box-shadow:0 0 10px 4px rgba(255,170,50,.9)"></div></div>`,
      0, delay, 620, ';animation:nvMsl .6s cubic-bezier(.5,0,1,.7) forwards');
    const at = delay + 600, z = result === 'hit' ? this.zAt[c] : 0;
    if (result === 'hit') {
      add(`<div style="${P}left:-15px;top:-15px;width:30px;height:30px;border-radius:50%;border:3px solid rgba(255,206,120,.95);animation:nvRing .7s ease-out forwards"></div>
        <div style="${bill}"><div style="${P}left:-24px;top:-42px;width:48px;height:48px;border-radius:50%;background:radial-gradient(circle,#fffbe0 0,#ffd04a 22%,#ff7a2a 46%,rgba(190,40,20,0) 70%);transform-origin:50% 88%;animation:nvBoom .85s ease-out forwards"></div>
        <div style="${P}left:-10px;top:-26px;width:20px;height:20px;border-radius:50%;background:radial-gradient(circle,rgba(60,58,60,.9),rgba(60,58,60,0) 70%);animation:nvPuff 1.5s ease-out .15s both"></div>
        <div style="${P}left:-4px;top:-30px;width:18px;height:18px;border-radius:50%;background:radial-gradient(circle,rgba(80,76,78,.9),rgba(80,76,78,0) 70%);animation:nvPuff 1.7s ease-out .3s both"></div></div>`, z, at, 1800);
      setTimeout(() => this.shake(), at);
    } else {
      const col = result === '?' ? '220,200,150' : '255,255,255';
      add(`<div style="${P}left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;border:2px solid rgba(${col},.9);animation:nvRing .9s ease-out forwards"></div>
        <div style="${P}left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;border:2px solid rgba(${col},.7);animation:nvRing 1.1s ease-out .18s both"></div>
        <div style="${bill}"><div style="${P}left:-8px;top:-44px;width:16px;height:44px;border-radius:50% 50% 20% 20%/70% 70% 20% 20%;background:linear-gradient(180deg,rgba(${col},.98),rgba(180,222,245,.85) 60%,rgba(120,180,220,0));transform-origin:50% 100%;animation:nvSplash .9s ease-out forwards"></div></div>`, 0, at, 1300);
    }
  }

  shake() {
    if (!motionOk()) return;
    this.wrap.classList.remove('shake');
    void this.wrap.offsetWidth;
    this.wrap.classList.add('shake');
  }
}
