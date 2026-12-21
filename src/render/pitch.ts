// Cancha 2D animada. Cada evento del motor se convierte en una pequeña coreografía:
// quién recibe la pelota, quién corre, quién tacklea, quién persigue y cómo se reacomodan las líneas.
// Las coordenadas son relativas al local (x: 0 = su try, 100 = try rival); al entretiempo se invierte el dibujo.
import { type Match, type MEvent, openSide } from '../sim/engine';

const L = 100, WID = 70, IG = 9;
interface Key { t: number; x: number; y: number }
interface Dot { keys: Key[]; ox: number; oy: number; ph: number; down: number; off: number }
type BallSeg =
  | { t0: number; t1: number; k: 'hold'; team: number; i: number }
  | { t0: number; t1: number; k: 'fly'; fx: number; fy: number; tx: number; ty: number; arc: number }
  | { t0: number; t1: number; k: 'rest'; x: number; y: number };
type Pt = { x: number; y: number };

const clampX = (x: number) => Math.max(-IG + 0.8, Math.min(L + IG - 0.8, x));
const clampY = (y: number) => Math.max(1, Math.min(69, y));
const smooth = (t: number) => t * t * (3 - 2 * t);
const FWD = [0, 1, 2, 3, 4, 5, 6, 7];

export class Pitch {
  cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w = 0; h = 0; dpr = 1;
  dots: [Dot[], Dot[]] = [[], []];
  ball: BallSeg[] = [];
  flip = false;
  colors: [string, string, string, string] = ['#c00', '#fff', '#00c', '#fff'];
  banner: { text: string; from: number; until: number; color: string } | null = null;
  last: Pt = { x: 50, y: 35 };
  absent: [Set<number>, Set<number>] = [new Set(), new Set()];
  cards: MEvent['cards'] = undefined;
  nums: number[][] | undefined;

  constructor(cv: HTMLCanvasElement, m: Match) {
    this.cv = cv; this.ctx = cv.getContext('2d')!;
    this.colors = [m.s[0].inp.color, m.s[0].inp.color2, m.s[1].inp.color, m.s[1].inp.color2];
    if (sameish(this.colors[0], this.colors[2])) this.colors[2] = this.colors[3];
    const now = performance.now();
    for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) {
      this.dots[t].push({ keys: [{ t: now, x: 50, y: 35 }], ox: rnd(-1.5, 1.5), oy: rnd(-2, 2), ph: Math.random() * 6.28, down: 0, off: 0 });
    }
    const ko = this.kickoffLayout(0);
    for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) this.dots[t][i].keys = [{ t: now, ...ko[t][i] }];
    this.ball = [{ t0: now, t1: now, k: 'rest', x: 50, y: 35 }];
    this.resize();
  }
  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.cv.getBoundingClientRect(); this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
  }
  private sx(x: number) { const v = this.flip ? L - x : x; return (v + IG) / (L + IG * 2) * this.w; }
  private sy(y: number) { return y / WID * this.h; }

  // ---------- posición en el tiempo ----------
  dotPos(d: Dot, now: number): Pt {
    const k = d.keys;
    if (now <= k[0].t) return { x: k[0].x, y: k[0].y };
    for (let i = 1; i < k.length; i++) {
      if (now <= k[i].t) {
        const a = k[i - 1], b = k[i]; const f = smooth((now - a.t) / Math.max(1, b.t - a.t));
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
    }
    const l = k[k.length - 1];
    return { x: l.x + Math.sin(now / 900 + d.ph) * 0.35, y: l.y + Math.cos(now / 1100 + d.ph) * 0.35 };
  }
  ballPos(now: number): Pt & { h: number; holder: [number, number] | null } {
    let seg = this.ball[this.ball.length - 1];
    for (const s of this.ball) if (now >= s.t0 && now <= s.t1) { seg = s; break; }
    if (now < this.ball[0].t0) seg = this.ball[0];
    if (seg.k === 'hold') { const p = this.dotPos(this.dots[seg.team][seg.i], now); return { x: p.x + 0.4, y: p.y + 0.3, h: 0, holder: [seg.team, seg.i] }; }
    if (seg.k === 'rest') return { x: seg.x, y: seg.y, h: 0, holder: null };
    const f = Math.max(0, Math.min(1, (now - seg.t0) / Math.max(1, seg.t1 - seg.t0)));
    return { x: seg.fx + (seg.tx - seg.fx) * f, y: seg.fy + (seg.ty - seg.fy) * f, h: Math.sin(Math.PI * f) * seg.arc, holder: null };
  }

  // ---------- formaciones base ----------
  /** Juego abierto: ruck en (bx,by), el equipo att ataca */
  openLayout(att: number, bx: number, by: number): Pt[][] {
    const out: Pt[][] = [[], []];
    const open = by < 35 ? 1 : -1; // hacia dónde hay más espacio
    for (let t = 0; t < 2; t++) {
      const dir = t === 0 ? 1 : -1; const P: Pt[] = new Array(15);
      const d = this.dots[t];
      const o = (i: number) => ({ x: d[i].ox, y: d[i].oy });
      if (t === att) {
        P[5] = { x: bx - dir * 0.9, y: by - 0.8 }; P[6] = { x: bx - dir * 0.9, y: by + 0.8 }; P[7] = { x: bx - dir * 2.2, y: by - open * 1.6 };
        P[8] = { x: bx - dir * 1.4, y: by + open * 1.2 };
        // pods de forwards: tres al lado abierto, dos al ciego
        P[0] = { x: bx - dir * 4.5, y: by + open * 5 }; P[1] = { x: bx - dir * 5, y: by + open * 7.5 }; P[2] = { x: bx - dir * 4.5, y: by + open * 10 };
        P[3] = { x: bx - dir * 4, y: by - open * 5 }; P[4] = { x: bx - dir * 4.6, y: by - open * 8 };
        // línea de backs escalonada
        P[9] = { x: bx - dir * 7.5, y: by + open * 9 };
        P[11] = { x: bx - dir * 9.5, y: by + open * 15 }; P[12] = { x: bx - dir * 11.5, y: by + open * 21 };
        P[13] = { x: bx - dir * 13, y: by + open * 28 }; P[10] = { x: bx - dir * 9, y: by - open * 14 };
        P[14] = { x: bx - dir * 18, y: by + open * 12 };
      } else {
        const line = bx + (att === 0 ? 1 : -1) * 1.6;
        const back = att === 0 ? 1 : -1;
        const ys = [-30, -21, -14, -8.5, -4, -1.5, 1.5, 4, 8.5, 14, 21, 30];
        const order = open > 0 ? [10, 12, 3, 0, 5, 1, 2, 6, 4, 11, 7, 13] : [13, 7, 11, 4, 6, 2, 1, 5, 0, 3, 12, 10];
        order.forEach((pi, j) => {
          const wide = Math.abs(ys[j]);
          P[pi] = { x: line + back * (wide > 20 ? 4 : wide > 12 ? 1.5 : 0), y: by + ys[j] * (open > 0 ? 1 : 1) + open * 2 };
        });
        P[8] = { x: line + back * 4, y: by - open * 2.5 };
        P[9] = { x: line + back * 9, y: by + open * 8 };
        P[14] = { x: line + back * 22, y: 35 + open * 6 };
      }
      for (let i = 0; i < 15; i++) { const q = o(i); out[t][i] = { x: clampX(P[i].x + q.x * 0.6), y: clampY(P[i].y + q.y * 0.6) }; }
    }
    return out;
  }
  kickoffLayout(kicker: number): Pt[][] {
    const out: Pt[][] = [[], []];
    for (let t = 0; t < 2; t++) {
      const dir = t === 0 ? 1 : -1;
      for (let i = 0; i < 15; i++) {
        if (t === kicker) out[t][i] = { x: 50 - dir * (1.5 + (i % 3) * 1.2), y: clampY(6 + i * 4.2 + this.dots[t][i].oy) };
        else {
          const fwd = i < 8;
          const x = fwd ? 50 - dir * (12 + (i % 3) * 4) : 50 - dir * (24 + (i % 4) * 7);
          const y = fwd ? 12 + (i * 6.5) % 46 : 10 + ((i - 8) * 9.5) % 52;
          out[t][i] = { x: clampX(x), y: clampY(y + this.dots[t][i].oy) };
        }
      }
    }
    return out;
  }

  // ---------- coreografía ----------
  setEvent(e: MEvent, m: Match, now: number, speed: number) {
    const D = Math.max(0.25, e.dur) * 1000 / speed;
    // cambio de lado: se reflejan las posiciones para que la transición sea continua
    const flipNow = e.half === 2 || e.half === 4;
    if (flipNow !== this.flip) {
      this.flip = flipNow;
      for (const tm of this.dots) for (const d of tm) { const p = this.dotPos(d, now); d.keys = [{ t: now, x: L - p.x, y: p.y }]; }
      const b = this.ballPos(now); this.ball = [{ t0: now, t1: now, k: 'rest', x: L - b.x, y: b.y }];
    }
    // punto de partida: donde está cada uno ahora
    for (const tm of this.dots) for (const d of tm) { const p = this.dotPos(d, now); d.keys = [{ t: now, x: p.x, y: p.y }]; d.down = 0; }
    const T = (f: number) => now + f * D;
    // jugadores afuera por amarilla (10 minutos) o roja (resto del partido): caminan a la banda y desaparecen
    const out: [Set<number>, Set<number>] = [new Set(), new Set()];
    (e.cards || []).forEach((c, t) => { c.y.forEach(([sl]) => out[t].add(sl)); c.r.forEach(sl => out[t].add(sl)); });
    for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) {
      const d = this.dots[t][i];
      if (out[t].has(i) && !d.off) { const p = d.keys[0]; d.keys.push({ t: T(0.9), x: 50 + (t === 0 ? -3 : 3), y: p.y < 35 ? -3 : 73 }); d.off = T(0.9); }
      else if (!out[t].has(i) && d.off) { d.off = 0; d.keys = [{ t: now, x: 50 + (t === 0 ? -3 : 3), y: -3 }]; }
    }
    this.absent = out; this.cards = e.cards; if (e.nums) this.nums = e.nums;
    const go = (t: number, i: number, f: number, p: Pt) => { if (!out[t].has(i)) this.dots[t][i].keys.push({ t: T(f), x: clampX(p.x), y: clampY(p.y) }); };
    const all = (lay: Pt[][], f: number, skip: Set<string> = new Set()) => { for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) if (!skip.has(t + ':' + i)) go(t, i, f, lay[t][i]); };
    const cur = (t: number, i: number) => { const k = this.dots[t][i].keys; return k[k.length - 1]; };
    const bp = this.ballPos(now);
    const att = e.team >= 0 ? e.team : m.poss;
    const dir = att === 0 ? 1 : -1;
    const y0 = e.y0 ?? bp.y, y1 = clampY(e.y);
    const who = e.who ?? 9;
    const ball: BallSeg[] = [];
    const rest = (f0: number, p: Pt) => ball.push({ t0: T(f0), t1: T(f0) + 1, k: 'rest', x: p.x, y: p.y });
    const hold = (f0: number, f1: number, t: number, i: number) => ball.push({ t0: T(f0), t1: T(f1), k: 'hold', team: t, i });
    const fly = (f0: number, f1: number, a: Pt, b: Pt, arc: number) => ball.push({ t0: T(f0), t1: T(f1), k: 'fly', fx: a.x, fy: a.y, tx: b.x, ty: b.y, arc });
    const k = e.kind;
    const line = att === 0 ? 100 : 0;
    const nearest = (team: number, p: Pt, n: number, exclude: number[] = []) =>
      [...Array(15).keys()].filter(i => !exclude.includes(i) && !out[team].has(i)).map(i => ({ i, d: dist(cur(team, i), p) })).sort((a, b) => a.d - b.d).slice(0, n).map(o => o.i);

    /** Arma la jugada hasta que el carrier recibe: pases por la línea, rulos, cruces, pases saltados o pick and go.
     *  Devuelve cuándo y dónde recibe; mueve a los que participan y arma los tramos de la pelota. */
    const buildPlay = (A: number, c: number, play: string, x0: number, y0: number, skipSet: Set<string>) => {
      const dA = A === 0 ? 1 : -1; const op = openSide(y0);
      const lay = this.openLayout(A, x0, y0);
      const ruck: Pt = { x: x0 - dA * 0.8, y: y0 };
      const on = (i: number) => !out[A].has(i) && i !== c;
      skipSet.add(`${A}:${c}`);
      if (play === 'pick') {
        const p0 = { x: x0 - dA * 1.2, y: y0 + 0.6 };
        go(A, c, 0.1, p0); go(A, 8, 0.08, { x: x0 - dA * 1.6, y: y0 - 1.2 });
        rest(0, ruck); hold(0.14, 0.15, A, c);
        return { f: 0.14, pos: p0 };
      }
      go(A, 8, 0.06, ruck);
      if (play === 'snipe' || c === 8) { hold(0, 0.1, A, 8); return { f: 0.08, pos: ruck }; }
      hold(0, 0.08, A, 8);
      const recv = (i: number, dx = 1.2): Pt => ({ x: lay[A][i].x + dA * dx, y: lay[A][i].y });
      let chain: number[] = [];
      const side = (i: number) => Math.sign(lay[A][i].y - y0);
      const cSide = side(c) || op;
      if (play === 'tip') {
        const pod = [0, 1, 2, 3, 4].filter(i => on(i)).sort((a, b) => dist(lay[A][a], lay[A][c]) - dist(lay[A][b], lay[A][c]))[0];
        if (pod != null) chain = [pod];
      } else if (play === 'line') {
        const wide = Math.abs(lay[A][c].y - y0);
        chain = [9, 11, 12, 13].filter(i => on(i) && side(i) === cSide && Math.abs(lay[A][i].y - y0) < wide)
          .sort((a, b) => Math.abs(lay[A][a].y - y0) - Math.abs(lay[A][b].y - y0))
          .filter((i, n) => i === 9 || n === 0 || Math.random() < 0.7);
      } else if (play === 'skip' || play === 'crash' || play === 'switch') {
        if (on(9)) chain = [9];
      } else if (play === 'loop') {
        const mate = on(11) ? 11 : on(12) ? 12 : -1;
        if (on(9) && mate >= 0) chain = [9, mate, 9];
        else if (c === 9 && mate >= 0) chain = [mate];
        else if (on(9)) chain = [9];
      }
      // tiempos: el medio scrum saca a los 0.08 y cada pase toma 0.1
      let f = 0.08; let from: Pt = ruck;
      // el que recibe tiene que estar a la par o detrás del que pasa (no hay pase adelante)
      const behind = (p: Pt): Pt => ((p.x - from.x) * dA > -0.6 ? { x: from.x - dA * (0.6 + Math.random() * 0.8), y: p.y } : p);
      const seen = new Map<number, number>();
      for (let n = 0; n < chain.length; n++) {
        const i = chain[n]; skipSet.add(`${A}:${i}`);
        const k2 = (seen.get(i) || 0); seen.set(i, k2 + 1);
        // en el rulo el apertura vuelve a recibir por afuera de su compañero
        const at: Pt = behind(k2 > 0 ? { x: lay[A][chain[n - 1]].x, y: lay[A][chain[n - 1]].y + cSide * 4 } : recv(i));
        if (k2 === 0) go(A, i, Math.max(0.06, f - 0.04), { x: at.x - dA * 1.5, y: at.y });
        go(A, i, f + 0.08, at);
        fly(f, f + 0.08, from, at, 0.5); hold(f + 0.08, f + 0.1, A, i);
        from = at; f += 0.1;
        // después de pasar sigue corriendo un poco
        if (chain.indexOf(i, n + 1) < 0) go(A, i, Math.min(0.95, f + 0.18), { x: at.x + dA * 2.5, y: at.y + cSide * 1.5 });
      }
      let cp: Pt;
      if (play === 'switch') cp = { x: from.x - dA * 0.5, y: from.y + cSide * 1 };   // corta hacia adentro y se cruza con el apertura
      else if (play === 'crash') cp = { x: lay[A][c].x + dA * 3, y: lay[A][c].y };    // entra recto y fuerte
      else cp = recv(c, play === 'skip' ? 0.8 : 1.5);
      cp = behind(cp);
      go(A, c, Math.max(0.08, f - 0.05), { x: cp.x - dA * (play === 'switch' ? 0 : 2), y: play === 'switch' ? cp.y + cSide * 6 : cp.y });
      go(A, c, f + 0.08, cp);
      fly(f, f + 0.08, from, cp, play === 'skip' ? 1.4 : 0.5);
      return { f: f + 0.08, pos: cp };
    };

    /** Quiebre: el corredor pasa la línea, un defensor erra el tackle, dos lo persiguen desde atrás y el fullback sale a cubrir.
     *  El resto de la defensa reacciona recién cuando la línea se rompe. */
    const breakRun = (c: number, got: { f: number; pos: Pt }, end: Pt, endF: number, isTry: boolean, skip: Set<string>) => {
      const A = att, Dn = 1 - att; const g = got.f;
      const fGL = Math.min(endF - 0.25, g + 0.12);
      const gl = { x: e.x0 + dir * 1.5, y: clampY(got.pos.y + (end.y - got.pos.y) * 0.15) };
      const sw = { x: gl.x + (end.x - gl.x) * 0.5, y: clampY(gl.y + (end.y - gl.y) * 0.55 + rnd(-4, 4)) };
      go(A, c, fGL, gl); go(A, c, fGL + (endF - fGL) * 0.5, sw); go(A, c, endF, end);
      const used = new Set<number>();
      // el que erra el tackle
      const missed = nearest(Dn, gl, 1)[0];
      if (missed != null) { used.add(missed); go(Dn, missed, fGL - 0.03, { x: gl.x + dir * 0.9, y: gl.y + 0.9 }); this.dots[Dn][missed].down = T(fGL); }
      // el fullback (el más profundo) sale a cubrir
      const free = () => [...Array(15).keys()].filter(i => !out[Dn].has(i) && !used.has(i));
      const deep = free().sort((a, b) => (cur(Dn, b).x - cur(Dn, a).x) * dir)[0];
      let tackler: number | undefined;
      if (deep != null) {
        used.add(deep); const p0 = cur(Dn, deep);
        go(Dn, deep, fGL, { x: p0.x, y: p0.y + (end.y - p0.y) * 0.15 });
        if (isTry) { const side = end.y < 35 ? 1 : -1; go(Dn, deep, endF + 0.02, { x: end.x - dir * 1.4, y: end.y + side * 2.5 }); this.dots[Dn][deep].down = T(endF + 0.02); }
        else { go(Dn, deep, endF - 0.01, { x: end.x + dir * 0.7, y: end.y + 0.5 }); this.dots[Dn][deep].down = T(endF); tackler = deep; }
      }
      // dos que persiguen desde atrás
      const chasers = free().map(i => ({ i, d: dist(cur(Dn, i), gl) })).sort((a, b) => a.d - b.d).slice(0, 2).map(o => o.i);
      chasers.forEach((i, j) => {
        used.add(i); go(Dn, i, fGL, cur(Dn, i));
        go(Dn, i, fGL + (endF - fGL) * 0.5, { x: sw.x - dir * (3 + j * 2), y: sw.y + (j ? 2.5 : -2.5) });
        go(Dn, i, endF, { x: end.x - dir * (2.2 + j * 2), y: end.y + (j ? 1.5 : -1.5) });
      });
      for (const i of used) skip.add(`${Dn}:${i}`);
      // apoyo del ataque
      const support = nearest(A, got.pos, 3, [c, 8]).filter(i => !skip.has(`${A}:${i}`));
      support.forEach((i, j) => { skip.add(`${A}:${i}`); go(A, i, fGL + 0.1, { x: sw.x - dir * (4 + j * 2), y: sw.y + (j - 1) * 4 }); go(A, i, endF + 0.04, { x: end.x - dir * (2.5 + j * 2.5), y: end.y + (j - 1) * 3 }); });
      // el resto reacciona tarde: la defensa se da vuelta cuando se rompe la línea, el ataque sigue la jugada
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) if (!skip.has(`${t}:${i}`)) {
        const p0 = cur(t, i);
        if (t === Dn) {
          go(t, i, fGL, { x: p0.x - dir * 0.5, y: p0.y });
          const back = Math.min(14, Math.max(0, (end.x - p0.x) * dir) * 0.45);
          go(t, i, endF, { x: p0.x + dir * back, y: p0.y + (end.y - p0.y) * 0.2 });
        } else {
          go(t, i, g, p0);
          go(t, i, endF, { x: p0.x + dir * Math.min(8, Math.max(0, (end.x - p0.x) * dir) * 0.3), y: p0.y + (end.y - p0.y) * 0.15 });
        }
      }
      return { tackler, missed };
    };

    if (k === 'phase' || k === 'knock' || k === 'turnover' || k === 'held') {
      // A = equipo que llevaba la pelota en la fase
      const A = k === 'turnover' ? 1 - att : att; const dA = A === 0 ? 1 : -1;
      const x0 = e.x0, x1 = e.x1;
      const fwdOn = [5, 6, 7, 0, 2].filter(i => !out[A].has(i));
      const c = k === 'turnover' ? (fwdOn[Math.floor(Math.random() * fwdOn.length)] ?? 5) : who;
      const play = k === 'turnover' ? 'pod' : (e.play || 'pod');
      const skip = new Set<string>();
      const got = buildPlay(A, c, play, x0, y0, skip);
      const contact = { x: x1 + (k === 'held' ? dA * 1.2 : 0), y: y1 };
      const cf = Math.min(0.86, got.f + (play === 'pick' ? 0.45 : 0.3));
      go(A, c, cf, { x: contact.x - dA * 0.4, y: contact.y });
      const tk = k === 'turnover' ? who : nearest(1 - A, contact, 1)[0];
      skip.add(`${1 - A}:${tk}`);
      go(1 - A, tk, cf - 0.03, { x: contact.x + dA * 0.6, y: contact.y + 0.3 });
      const newAtt = k === 'turnover' || k === 'knock' ? 1 - A : A;
      const endLay = this.openLayout(newAtt, x1, y1);
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) if (!skip.has(`${t}:${i}`)) { const p0 = cur(t, i); go(t, i, got.f * 0.9, { x: p0.x + (t === A ? 0 : -dA * 0.6), y: p0.y + (y1 - p0.y) * 0.08 }); go(t, i, Math.max(got.f + 0.1, cf - 0.1), mid(cur(t, i), endLay[t][i], 0.55)); go(t, i, 1, endLay[t][i]); }
      for (const key of skip) { const [t, i] = key.split(':').map(Number); if (i !== c && !(t === 1 - A && i === tk)) go(t, i, 1, endLay[t][i]); }
      go(A, c, 1, { x: contact.x - dA * 0.6, y: contact.y }); go(1 - A, tk, 1, { x: contact.x + dA * 0.5, y: contact.y });
      this.dots[A][c].down = T(cf + 0.02); if (k !== 'turnover') this.dots[1 - A][tk].down = T(cf + 0.02);
      hold(got.f, cf + 0.02, A, c);
      if (k === 'knock') { fly(cf + 0.02, cf + 0.12, contact, { x: contact.x + dA * 2, y: contact.y + 1.5 }, 0.8); rest(cf + 0.12, { x: contact.x + dA * 2, y: contact.y + 1.5 }); }
      else if (k === 'turnover') hold(cf + 0.04, 1, 1 - A, tk);
      else rest(cf + 0.02, contact);
    } else if (k === 'break') {
      const x1 = e.x1; const c = who;
      const skip = new Set<string>();
      const got = buildPlay(att, c, e.play || 'line', e.x0, y0, skip);
      const end = { x: x1, y: y1 };
      const r = breakRun(c, got, end, 0.88, false, skip);
      const endLay = this.openLayout(att, x1, y1);
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) {
        if ((t === att && i === c) || (t === 1 - att && (i === r.tackler || i === r.missed))) continue;
        go(t, i, 1, endLay[t][i]);
      }
      hold(got.f, 0.88, att, c); rest(0.88, end);
    } else if (k === 'try') {
      const sub = e.sub || 'break'; const c = who;
      const td = { x: line + dir * 2.2, y: y1 };
      const tdF = sub === 'pentry' ? 0.05 : sub === 'close' ? 0.45 : 0.68;
      let downers: { missed?: number; tackler?: number } = {};
      if (sub === 'break') {
        const skip = new Set<string>();
        const got = buildPlay(att, c, e.play || 'line', e.x0, y0, skip);
        downers = breakRun(c, got, td, tdF, true, skip);
        hold(got.f, tdF, att, c);
      } else if (sub === 'close') {
        const startLay = this.openLayout(att, e.x0, y0);
        go(att, c, 0.12, startLay[att][c]); go(att, c, tdF, td);
        const pile = [...nearest(att, td, 5, [c])];
        pile.forEach((i, j) => go(att, i, tdF, { x: line + dir * (0.2 - (j % 2)), y: y1 + (j - 2) * 1.2 }));
        nearest(1 - att, td, 6).forEach((i, j) => go(1 - att, i, tdF, { x: line + dir * (1.5 + (j % 2)), y: y1 + (j - 2.5) * 1.3 }));
        hold(0, 0.12, att, 8); fly(0.12, 0.22, { x: e.x0 - dir, y: y0 }, startLay[att][c], 0.5); hold(0.22, tdF, att, c);
      } else if (sub === 'maul') {
        // el maul empuja hasta la línea
        const fw = FWD;
        fw.forEach((i, j) => { go(att, i, 0.1, { x: e.x0 - dir * (0.6 + (j % 3) * 0.8), y: y0 + ((j % 3) - 1) * 1.1 }); go(att, i, tdF, { x: line + dir * (1 - (j % 3) * 0.8), y: y1 + ((j % 3) - 1) * 1.1 }); });
        fw.forEach((i, j) => { go(1 - att, i, 0.1, { x: e.x0 + dir * (0.8 + (j % 3) * 0.8), y: y0 + ((j % 3) - 1) * 1.1 }); go(1 - att, i, tdF, { x: line + dir * (2 + (j % 3) * 0.8), y: y1 + ((j % 3) - 1) * 1.1 }); });
        hold(0, tdF, att, c === 1 ? 1 : 7);
      }
      // celebración y regreso
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) {
        const p = cur(t, i);
        if (t === 1 - att && i === downers.missed) continue;
        if (t === att) go(t, i, 1, { x: (p.x + td.x) / 2 - dir * rnd(2, 10), y: (p.y + td.y) / 2 + rnd(-5, 5) });
        else go(t, i, 1, { x: line + dir * rnd(0.5, 3), y: clampY(p.y * 0.6 + 35 * 0.4 + rnd(-6, 6)) });
      }
      if (sub !== 'pentry') { this.dots[att][c].down = T(tdF - 0.04); rest(tdF, td); } else rest(0, { x: line, y: 35 });
      this.banner = { text: 'TRY', from: T(tdF), until: T(tdF) + 1700 / speed, color: this.colors[att * 2] };
    } else if (k === 'conv' || k === 'convmiss' || k === 'pengoal' || k === 'penmiss' || k === 'dropgoal' || k === 'dropmiss') {
      const goalKick = k.startsWith('conv') || k.startsWith('pen');
      const spot: Pt = k.startsWith('conv') ? { x: line - dir * (12 + Math.abs(e.y - 35) * 0.25), y: clampY(e.y) }
        : k.startsWith('pen') ? { x: e.x0, y: clampY(Math.max(8, Math.min(62, e.y))) }
        : { x: e.x0 - dir * 4, y: clampY(e.y) };
      const kicker = who;
      const miss = k.endsWith('miss');
      const target = { x: line + dir * 3, y: 35 + (miss ? (Math.random() < 0.5 ? -5.5 : 5.5) : rnd(-1.5, 1.5)) };
      go(att, kicker, 0.3, { x: spot.x - dir * 1.5, y: spot.y + 0.5 }); go(att, kicker, 0.45, { x: spot.x - dir * 0.3, y: spot.y });
      go(att, kicker, 1, { x: spot.x + dir * 1, y: spot.y });
      for (let i = 0; i < 15; i++) {
        if (goalKick) {
          if (i !== kicker) go(att, i, 0.5, { x: spot.x - dir * (10 + (i % 4) * 4), y: clampY(spot.y + ((i % 7) - 3) * 4) });
          go(1 - att, i, 0.5, k.startsWith('conv') ? { x: line + dir * (1 + (i % 2)), y: 20 + i * 2.1 } : { x: line + dir * (2 + (i % 3)), y: 18 + i * 2.4 });
        }
      }
      if (goalKick) { rest(0, spot); fly(0.5, 0.88, spot, target, 18); rest(0.88, target); }
      else { hold(0, 0.15, att, 8); fly(0.15, 0.3, { x: e.x0, y: e.y }, spot, 0.5); hold(0.3, 0.42, att, kicker); fly(0.45, 0.85, spot, target, 14); rest(0.85, target); }
      if (k === 'pengoal') this.banner = { text: 'PENAL', from: T(0.86), until: T(0.86) + 1200 / speed, color: this.colors[att * 2] };
      if (k === 'dropgoal') this.banner = { text: 'DROP', from: T(0.84), until: T(0.84) + 1300 / speed, color: this.colors[att * 2] };
      if (k === 'conv') this.banner = { text: '+2', from: T(0.86), until: T(0.86) + 800 / speed, color: this.colors[att * 2] };
    } else if (k === 'kick') {
      const sub = e.sub || 'long';
      const kickoff = sub === 'kickoff', dropout = sub === 'dropout';
      const pen = !!e.pen;
      const from: Pt = kickoff ? { x: 50, y: 35 } : dropout ? { x: e.x0 + dir * 2, y: 35 } : pen ? { x: e.x0, y: clampY(y0) } : sub === 'box' ? { x: e.x0 - dir * 1.5, y: y0 } : sub === 'bomb' && who === 8 ? { x: e.x0 - dir * 1.5, y: y0 } : { x: e.x0 - dir * (sub === 'bomb' ? 7 : 9), y: y0 };
      const land: Pt = { x: e.x1, y: sub === 'touch' ? (y1 < 35 ? -0.5 : 70.5) : y1 };
      const kicker = kickoff ? who : dropout ? 9 : sub === 'box' ? 8 : who;
      if (kickoff) {
        const lay = this.kickoffLayout(att);
        all(lay, 0.12, new Set([`${att}:${kicker}`]));
        go(att, kicker, 0.12, { x: 50 - dir * 1, y: 35 });
      } else if (dropout) {
        go(att, kicker, 0.12, from);
      } else if (pen) {
        // el pateador va a la marca; su equipo detrás de la pelota y el rival a 10 m
        go(att, kicker, 0.12, { x: from.x - dir * 1.2, y: from.y + 0.4 });
        for (let i = 0; i < 15; i++) if (i !== kicker) { const p = cur(att, i); go(att, i, 0.15, { x: dir === 1 ? Math.min(p.x, from.x - 1) : Math.max(p.x, from.x + 1), y: p.y }); }
        for (let i = 0; i < 15; i++) { const p = cur(1 - att, i); const lim = from.x + dir * 10; go(1 - att, i, 0.15, { x: dir === 1 ? Math.max(p.x, lim) : Math.min(p.x, lim), y: p.y }); }
      } else {
        go(att, kicker, 0.12, from);
      }
      const kf = kickoff || dropout ? 0.18 : 0.2;
      const shPos = cur(att, 8);
      const lf = 0.72;
      // persecución
      for (let i = 0; i < 15; i++) {
        if (i === kicker) { go(att, i, 1, { x: from.x + dir * 6, y: from.y }); continue; }
        const p = cur(att, i);
        go(att, i, 1, { x: clampX(p.x + (land.x - p.x) * 0.75), y: clampY(p.y + (35 - p.y) * 0.1) });
      }
      // receptores: el más cercano va a la pelota, el resto se acomoda delante
      const receivers = nearest(1 - att, land, 3);
      const recvLay = this.openLayout(1 - att, land.x - dir * 4, clampY(land.y));
      for (let i = 0; i < 15; i++) {
        if (i === receivers[0]) { go(1 - att, i, lf, { x: land.x + dir * (e.regain ? 0.8 : 0), y: clampY(land.y) }); go(1 - att, i, 1, { x: land.x - dir * 1, y: clampY(land.y) }); continue; }
        go(1 - att, i, 1, recvLay[1 - att][i]);
      }
      // box kick o up and under: los perseguidores saltan a disputarla; si la recuperan, la agarra el primero que llega
      let catcher = -1;
      if (sub === 'box' || sub === 'bomb') {
        const ch = nearest(att, land, 2, [kicker]);
        ch.forEach((i, j) => go(att, i, lf, { x: land.x - dir * (0.6 + j * 1.5), y: clampY(land.y + (j ? 1.5 : -0.5)) }));
        if (e.regain && ch.length) catcher = ch[0];
      }
      if (pen) rest(0, from);
      else if (!kickoff) hold(0, 0.1, att, 8);
      if (!kickoff && !pen && kicker !== 8) fly(0.1, kf, shPos, from, 0.6);
      else if (kickoff) rest(0, from);
      fly(kf, lf, from, land, sub === 'box' ? 20 : sub === 'bomb' ? 26 : sub === 'touch' ? 9 : 14);
      if (sub === 'touch') rest(lf, land); else if (catcher >= 0) hold(lf, 1, att, catcher); else hold(lf, 1, 1 - att, receivers[0]);
    } else if (k === 'lineout' || k === 'maul') {
      const touch = y1 < 35 ? 0 : 70; const sgn = touch === 0 ? 1 : -1;
      const x0 = e.x0;
      for (let t = 0; t < 2; t++) {
        const dd = t === 0 ? 1 : -1;
        for (let i = 0; i < 8; i++) go(t, i, 0.35, { x: x0 - dd * 0.6, y: touch + sgn * (5 + i * 1.3) });
        go(t, 8, 0.35, { x: x0 - dd * 3, y: touch + sgn * 17 });
        for (let i = 9; i < 14; i++) go(t, i, 0.35, { x: x0 - dd * (8 + (i - 9) * 2.5), y: touch + sgn * (20 + (i - 9) * 8) });
        go(t, 14, 0.35, { x: x0 - dd * 15, y: 38 });
      }
      go(att, 1, 0.35, { x: x0, y: touch - sgn * 0.3 });
      const jumper = 4;
      if (k === 'maul') {
        FWD.forEach((i, j) => { go(att, i, 0.6, { x: x0 - dir * (0.5 + (j % 3)), y: touch + sgn * (10 + (j % 3) * 1.2) }); go(att, i, 1, { x: e.x1 - dir * (0.5 + (j % 3)), y: touch + sgn * (10 + (j % 3) * 1.2) }); });
        FWD.forEach((i, j) => { go(1 - att, i, 0.6, { x: x0 + dir * (0.8 + (j % 3)), y: touch + sgn * (10 + (j % 3) * 1.2) }); go(1 - att, i, 1, { x: e.x1 + dir * (0.8 + (j % 3)), y: touch + sgn * (10 + (j % 3) * 1.2) }); });
        hold(0, 1, att, 1);
      } else {
        rest(0, { x: x0, y: touch });
        fly(0.4, 0.62, { x: x0, y: touch }, { x: x0, y: touch + sgn * 10 }, 4);
        hold(0.62, 0.8, att, jumper); fly(0.8, 0.95, cur(att, jumper), cur(att, 8), 0.8); hold(0.95, 1, att, 8);
      }
    } else if (k === 'scrum') {
      const bx = e.x0, by = Math.max(15, Math.min(55, y1));
      const pack = [[0, -1.2], [0, 0], [0, 1.2], [1.3, -0.6], [1.3, 0.6], [1.7, -1.8], [1.7, 1.8], [2.6, 0]];
      const open = by < 35 ? 1 : -1;
      for (let t = 0; t < 2; t++) {
        const dd = t === 0 ? 1 : -1; const attacking = t === att;
        for (let i = 0; i < 8; i++) { go(t, i, 0.3, { x: bx - dd * (0.7 + pack[i][0]), y: by + pack[i][1] * 1.3 }); go(t, i, 1, { x: bx - dd * (0.7 + pack[i][0]) + (attacking ? dd : -dd) * 0.8, y: by + pack[i][1] * 1.3 }); }
        go(t, 8, 0.3, { x: bx - dd * (attacking ? 0.4 : 0.1), y: by + (attacking ? 2.6 : -2.6) });
        for (let i = 9; i < 15; i++) { const j = i - 8; go(t, i, 0.35, i === 14 ? { x: bx - dd * (attacking ? 16 : 20), y: 35 } : { x: bx - dd * (attacking ? 5 + j * 2 : 5.5), y: by + open * (6 + j * 7) }); }
      }
      rest(0, { x: bx, y: by + 2.4 }); fly(0.35, 0.45, { x: bx, y: by + 2.4 }, { x: bx, y: by }, 0);
      rest(0.45, { x: bx, y: by }); fly(0.8, 0.9, { x: bx, y: by }, { x: bx - dir * 3, y: by + 1 }, 0); hold(0.9, 1, att, 8);
    } else if (k === 'half' || k === 'start') {
      const lay = this.kickoffLayout(m.kickoffBy);
      all(lay, 1); rest(0, { x: 50, y: 35 });
      if (k === 'half') this.banner = { text: e.text.includes('alargue') ? 'ALARGUE' : 'ENTRETIEMPO', from: now, until: now + 1600 / speed, color: '#111' };
    } else if (k === 'end') {
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) { const p = cur(t, i); go(t, i, 1, { x: p.x + rnd(-3, 3), y: p.y + rnd(-3, 3) }); }
      rest(0, { x: bp.x, y: bp.y });
      this.banner = { text: 'FINAL', from: now, until: now + 2500 / speed, color: '#111' };
    } else if (k === 'penalty' || k === 'tap') {
      // se detiene el juego: la pelota en la marca y los jugadores se acercan
      const mark = { x: e.x0, y: clampY(e.y) };
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) { const p = cur(t, i); go(t, i, 1, t === att ? { x: p.x + (mark.x - p.x) * 0.2, y: p.y + (mark.y - p.y) * 0.1 } : { x: p.x + dir * 3, y: p.y }); }
      if (k === 'tap') { const near = nearest(att, mark, 1)[0]; go(att, near, 0.3, mark); hold(0.3, 1, att, near); go(att, near, 1, { x: mark.x + dir * 3, y: mark.y }); }
      else rest(0, mark);
      if (/amarilla/.test(e.text)) this.banner = { text: 'AMARILLA', from: now, until: now + 1300 / speed, color: '#e6b800' };
      else if (/roja/.test(e.text)) this.banner = { text: 'ROJA', from: now, until: now + 1500 / speed, color: '#c0392b' };
    } else {
      // info, cambios, lesiones: todos quietos con pequeños ajustes
      for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) { const p = cur(t, i); go(t, i, 1, { x: p.x + rnd(-0.6, 0.6), y: p.y + rnd(-0.6, 0.6) }); }
      rest(0, { x: bp.x, y: bp.y });
    }
    for (const tm of this.dots) for (const d of tm) d.keys.sort((a, b) => a.t - b.t);
    if (!ball.length) rest(0, { x: bp.x, y: bp.y });
    ball.sort((a, b) => a.t0 - b.t0);
    this.ball = ball;
  }

  draw(now: number) {
    const c = this.ctx; const d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    const stripes = 12;
    for (let i = 0; i < stripes; i++) {
      c.fillStyle = i % 2 ? '#3f8a3a' : '#469a40';
      const x0 = i / stripes * this.w, x1 = (i + 1) / stripes * this.w;
      c.fillRect(x0, 0, x1 - x0 + 1, this.h);
    }
    c.fillStyle = 'rgba(0,0,0,0.08)'; c.fillRect(0, 0, this.sx(this.flip ? 100 : 0), this.h); c.fillRect(this.sx(this.flip ? 0 : 100), 0, this.w, this.h);
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.6;
    const vline = (x: number, dash = false) => { c.setLineDash(dash ? [6, 6] : []); c.beginPath(); c.moveTo(this.sx(x), 0); c.lineTo(this.sx(x), this.h); c.stroke(); };
    vline(0); vline(100); vline(50); vline(22); vline(78); vline(40, true); vline(60, true); c.setLineDash([]);
    c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,0.45)';
    for (const x of [5, 95]) { c.setLineDash([4, 6]); c.beginPath(); c.moveTo(this.sx(x), 0); c.lineTo(this.sx(x), this.h); c.stroke(); }
    for (const y of [5, 15, 55, 65]) { c.setLineDash([3, 10]); c.beginPath(); c.moveTo(this.sx(0), this.sy(y)); c.lineTo(this.sx(100), this.sy(y)); c.stroke(); }
    c.setLineDash([]);
    c.strokeStyle = '#f5f5f5'; c.lineWidth = 3;
    for (const x of [0, 100]) { const px = this.sx(x); c.beginPath(); c.moveTo(px, this.sy(32.2)); c.lineTo(px, this.sy(37.8)); c.stroke(); c.fillStyle = '#f5f5f5'; c.beginPath(); c.arc(px, this.sy(32.2), 3, 0, 7); c.arc(px, this.sy(37.8), 3, 0, 7); c.fill(); }

    const r = Math.max(4.5, Math.min(9, this.w / 120));
    const b = this.ballPos(now);
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < 15; i++) {
        const dot = this.dots[t][i];
        if (dot.off && now >= dot.off) continue;
        const p = this.dotPos(dot, now);
        const px = this.sx(p.x), py = this.sy(p.y);
        const down = dot.down && now > dot.down;
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(px + 1.5, py + 2, r * (down ? 1.3 : 1), r * 0.7, 0, 0, 7); c.fill();
        c.fillStyle = this.colors[t * 2]; c.beginPath();
        if (down) c.ellipse(px, py, r * 1.25, r * 0.75, 0, 0, 7); else c.arc(px, py, r, 0, 7);
        c.fill();
        c.lineWidth = b.holder && b.holder[0] === t && b.holder[1] === i ? 2.6 : 1.5;
        c.strokeStyle = b.holder && b.holder[0] === t && b.holder[1] === i ? '#ffe14d' : this.colors[t * 2 + 1]; c.stroke();
        if (r >= 6.5) { c.fillStyle = contrast(this.colors[t * 2]); c.font = `bold ${Math.round(r)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(this.nums?.[t]?.[i] ?? i + 1), px, py + 0.5); }
      }
    }
    // tarjetas: quién está afuera y cuánto le falta
    if (this.cards) this.cards.forEach((cd, t) => {
      const jn = (sl: number) => this.nums?.[t]?.[sl] ?? sl + 1;
      const items = [...cd.y.map(([sl, m]) => ({ sl, txt: `${jn(sl)} · ${m}'`, col: '#f1c40f' })), ...cd.r.map(sl => ({ sl, txt: `${jn(sl)}`, col: '#e74c3c' }))];
      items.forEach((it, n) => {
        const right = t === 1; const x = right ? this.w - 8 - (n + 1) * 62 : 8 + n * 62, y = 6;
        c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(x, y, 58, 18);
        c.fillStyle = it.col; c.fillRect(x + 4, y + 3, 9, 12);
        c.fillStyle = '#fff'; c.font = 'bold 11px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(it.txt, x + 17, y + 9.5);
      });
    });
    const bx = this.sx(b.x), by = this.sy(b.y); const lift = b.h * (this.h / 70);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(bx + 1, by + 2, 4, 2.5, 0, 0, 7); c.fill();
    c.save(); c.translate(bx, by - lift); c.rotate(b.h > 0.5 ? now / 110 : 0.3);
    const bs = 1 + Math.min(0.6, b.h / 25);
    c.fillStyle = '#f3e9d2'; c.strokeStyle = '#6d4b2a'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, 0, 5.5 * bs, 3.6 * bs, 0, 0, 7); c.fill(); c.stroke();
    c.restore();
    if (this.banner && now >= this.banner.from && now < this.banner.until) {
      const a = Math.min(1, (this.banner.until - now) / 300, (now - this.banner.from) / 120);
      c.globalAlpha = a;
      c.font = `900 ${Math.round(this.h / 5)}px "Barlow Condensed", Impact, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.strokeText(this.banner.text, this.w / 2, this.h / 2);
      c.fillStyle = this.banner.color === '#111' || this.banner.color === '#ffffff' ? '#fff' : this.banner.color; c.fillText(this.banner.text, this.w / 2, this.h / 2);
      c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.strokeText(this.banner.text, this.w / 2, this.h / 2);
      c.globalAlpha = 1;
    }
  }
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt, f: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
function contrast(hex: string) {
  const n = parseInt(hex.slice(1), 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111' : '#fff';
}
function sameish(a: string, b: string) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const d = Math.abs(((pa >> 16) & 255) - ((pb >> 16) & 255)) + Math.abs(((pa >> 8) & 255) - ((pb >> 8) & 255)) + Math.abs((pa & 255) - (pb & 255));
  return d < 120;
}
