// Cancha 2D animada: dibuja la cancha, los 30 jugadores y la pelota según los eventos del motor
import type { Match, MEvent } from '../sim/engine';

const L = 100, WID = 70, IG = 9; // largo, ancho, ingoal
interface Dot { x: number; y: number; tx: number; ty: number }

export class Pitch {
  cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w = 0; h = 0; dpr = 1;
  dots: [Dot[], Dot[]] = [[], []];
  ball = { x: 50, y: 35, fx: 50, fy: 35, tx: 50, ty: 35, t: 1, dur: 1, arc: 0 };
  ev: MEvent | null = null; evStart = 0; evDur = 1;
  colors: [string, string, string, string] = ['#c00', '#fff', '#00c', '#fff'];
  banner: { text: string; until: number; color: string } | null = null;
  carrier = -1; carrierTeam = 0;

  constructor(cv: HTMLCanvasElement, m: Match) {
    this.cv = cv; this.ctx = cv.getContext('2d')!;
    this.colors = [m.s[0].inp.color, m.s[0].inp.color2, m.s[1].inp.color, m.s[1].inp.color2];
    if (sameish(this.colors[0], this.colors[2])) this.colors[2] = this.colors[3]; // camisetas parecidas: usa la alternativa
    for (let t = 0; t < 2; t++) for (let i = 0; i < 15; i++) {
      const x = t === 0 ? 50 - 5 - (i % 5) * 6 : 50 + 5 + (i % 5) * 6, y = 8 + Math.floor(i / 5) * 25 + (i % 3) * 4;
      this.dots[t].push({ x, y, tx: x, ty: y });
    }
    this.resize();
  }
  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.cv.getBoundingClientRect(); this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
  }
  // escala cancha → pantalla
  private sx(x: number) { return (x + IG) / (L + IG * 2) * this.w; }
  private sy(y: number) { return y / WID * this.h; }

  setEvent(e: MEvent, m: Match, now: number, speed: number) {
    this.ev = e; this.evStart = now; this.evDur = Math.max(0.25, e.dur) * 1000 / speed;
    const b = this.ball;
    b.fx = b.x; b.fy = b.y; b.tx = e.x1; b.ty = e.y; b.t = 0; b.dur = this.evDur;
    b.arc = e.kind === 'kick' || e.kind === 'pengoal' || e.kind === 'penmiss' || e.kind === 'conv' || e.kind === 'convmiss' || e.kind === 'dropgoal' ? 1 : 0;
    if (e.kind === 'pengoal' || e.kind === 'penmiss' || e.kind === 'conv' || e.kind === 'convmiss' || e.kind === 'dropgoal' || e.kind === 'dropmiss') {
      // la pelota vuela hacia los palos
      b.tx = e.team === 0 ? 100 + 1 : -1; b.ty = 35 + (e.kind.endsWith('miss') ? (Math.random() < 0.5 ? -6 : 6) : 0);
      b.fx = e.kind.startsWith('conv') ? (e.team === 0 ? 78 : 22) : e.x0; b.fy = e.kind.startsWith('conv') ? e.y : e.y;
    }
    this.formation(e, m);
    if (e.kind === 'try') this.banner = { text: 'TRY', until: now + 1800 / speed, color: this.colors[e.team * 2] };
    else if (e.kind === 'pengoal') this.banner = { text: 'PENAL', until: now + 1200 / speed, color: this.colors[e.team * 2] };
    else if (e.kind === 'dropgoal') this.banner = { text: 'DROP', until: now + 1400 / speed, color: this.colors[e.team * 2] };
    else if (e.kind === 'half' || e.kind === 'end') this.banner = { text: e.kind === 'end' ? 'FINAL' : 'ENTRETIEMPO', until: now + 1600 / speed, color: '#111' };
    else if (/amarilla/.test(e.text)) this.banner = { text: 'AMARILLA', until: now + 1200 / speed, color: '#e6b800' };
    else if (/roja/.test(e.text)) this.banner = { text: 'ROJA', until: now + 1400 / speed, color: '#c0392b' };
  }

  /** Coloca a los 30 jugadores según la situación */
  formation(e: MEvent, m: Match) {
    const att = e.team >= 0 ? e.team : m.poss;
    const bx = e.x1, by = Math.max(4, Math.min(66, e.y));
    const set = (t: number, i: number, x: number, y: number) => { const d = this.dots[t][i]; d.tx = clampX(x); d.ty = Math.max(1.5, Math.min(68.5, y)); };
    const k = e.kind;
    for (let t = 0; t < 2; t++) {
      const dir = t === 0 ? 1 : -1; const attacking = t === att;
      if (k === 'scrum') {
        const pack = [[0, -1.2], [0, 0], [0, 1.2], [1.3, -0.6], [1.3, 0.6], [1.6, -1.8], [1.6, 1.8], [2.5, 0]];
        for (let i = 0; i < 8; i++) set(t, i, bx - dir * (0.8 + pack[i][0]), by + pack[i][1] * 1.4);
        set(t, 8, bx - dir * (attacking ? 0.6 : 0.2), by + (attacking ? 3 : -3));
        const open = by < 35 ? 1 : -1;
        for (let i = 9; i < 15; i++) {
          const j = i - 8;
          if (i === 14) set(t, i, bx - dir * (attacking ? 18 : 22), 35);
          else set(t, i, bx - dir * (attacking ? 4 + j * 2 : 2), by + open * (6 + j * 7));
        }
        continue;
      }
      if (k === 'lineout') {
        const side = by < 35 ? 1 : 69; const sgn = side < 35 ? 1 : -1;
        for (let i = 0; i < 8; i++) set(t, i, bx - dir * 0.5, side + sgn * (5 + i * 1.3));
        if (attacking) set(t, 1, bx, side - sgn * 0.5);
        set(t, 8, bx - dir * 3, side + sgn * 17);
        for (let i = 9; i < 14; i++) set(t, i, bx - dir * (attacking ? 6 + (i - 9) * 2.5 : 10), side + sgn * (20 + (i - 9) * 9));
        set(t, 14, bx - dir * 25, 35);
        continue;
      }
      if (k === 'try' || k === 'conv' || k === 'convmiss') {
        const ownLine = t === 0 ? 0 : 100;
        if (attacking) { for (let i = 0; i < 15; i++) set(t, i, 50 + (e.team === 0 ? -1 : 1) * (5 + (i % 5) * 3), 15 + (i * 4) % 45); if (k === 'try') set(t, 10, bx + (e.team === 0 ? 3 : -3), by); }
        else for (let i = 0; i < 15; i++) set(t, i, ownLine - (t === 0 ? 2 : -2), 22 + i * 1.8);
        continue;
      }
      if (k === 'kick' || k === 'start' || k === 'half') {
        // receptores al fondo, pateadores persiguiendo
        const receiving = !attacking;
        for (let i = 0; i < 15; i++) {
          if (receiving) set(t, i, bx - dir * ((i % 4) * 5), 6 + i * 4.2);
          else set(t, i, bx - dir * (8 + (i % 3) * 4), 6 + i * 4.2);
        }
        continue;
      }
      if (k === 'pengoal' || k === 'penmiss' || k === 'penalty' || k === 'tap') {
        for (let i = 0; i < 15; i++) set(t, i, attacking ? bx - dir * (5 + (i % 5) * 2) : bx + (att === 0 ? 1 : -1) * 10 + (i % 3), 10 + i * 3.4);
        if (attacking) set(t, 9, bx, by);
        continue;
      }
      // juego abierto: ruck en la pelota, línea de ataque escalonada y defensa plana
      const open = by < 35 ? 1 : -1;
      if (attacking) {
        const ruck = [[1, 0], [1.2, 1.2], [1.2, -1.2]];
        for (let i = 0; i < 3; i++) set(t, [5, 6, 7][i], bx - dir * ruck[i][0], by + ruck[i][1]);
        set(t, 8, bx - dir * 1.8, by + open * 1.5);
        const pods = [0, 1, 2, 3, 4];
        pods.forEach((pi, j) => set(t, pi, bx - dir * (3 + (j % 2) * 1.5), by + (j < 2 ? -open : open) * (5 + j * 3)));
        set(t, 9, bx - dir * 5, by + open * 6);
        [11, 12, 10, 13].forEach((pi, j) => set(t, pi, bx - dir * (6.5 + j * 1.6), by + open * (11 + j * 7)));
        set(t, 14, bx - dir * 14, by + open * 20);
      } else {
        const line = bx + (att === 0 ? 1 : -1) * 1.5; // la defensa mira hacia el ataque
        const ys = [-26, -19, -13, -8, -4, -1.5, 1.5, 4, 8, 13, 19, 26];
        const order = [10, 11, 3, 0, 5, 1, 2, 6, 4, 7, 12, 13];
        order.forEach((pi, j) => set(t, pi, line + (Math.abs(ys[j]) > 18 ? (att === 0 ? 3 : -3) : 0), by + ys[j]));
        set(t, 8, line + (att === 0 ? 3 : -3), by - open * 3);
        set(t, 9, line + (att === 0 ? 10 : -10), by + open * 10);
        set(t, 14, line + (att === 0 ? 22 : -22), 35);
      }
    }
  }

  draw(now: number) {
    const c = this.ctx; const d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    // pasto
    const stripes = 10;
    for (let i = 0; i < stripes + 2; i++) {
      c.fillStyle = i % 2 ? '#3f8a3a' : '#469a40';
      const x0 = this.sx(-IG + i * ((L + IG * 2) / (stripes + 2))), x1 = this.sx(-IG + (i + 1) * ((L + IG * 2) / (stripes + 2)));
      c.fillRect(x0, 0, x1 - x0 + 1, this.h);
    }
    // ingoals
    c.fillStyle = 'rgba(0,0,0,0.08)'; c.fillRect(0, 0, this.sx(0), this.h); c.fillRect(this.sx(100), 0, this.w - this.sx(100), this.h);
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.6;
    const vline = (x: number, dash = false) => { c.setLineDash(dash ? [6, 6] : []); c.beginPath(); c.moveTo(this.sx(x), 0); c.lineTo(this.sx(x), this.h); c.stroke(); };
    vline(0); vline(100); vline(50); vline(22); vline(78); vline(40, true); vline(60, true); c.setLineDash([]);
    c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,0.45)';
    for (const x of [5, 95]) { c.setLineDash([4, 6]); c.beginPath(); c.moveTo(this.sx(x), 0); c.lineTo(this.sx(x), this.h); c.stroke(); }
    for (const y of [5, 15, 55, 65]) { c.setLineDash([3, 10]); c.beginPath(); c.moveTo(this.sx(0), this.sy(y)); c.lineTo(this.sx(100), this.sy(y)); c.stroke(); }
    c.setLineDash([]);
    // palos
    c.strokeStyle = '#f5f5f5'; c.lineWidth = 3;
    for (const x of [0, 100]) { const px = this.sx(x); c.beginPath(); c.moveTo(px, this.sy(32.2)); c.lineTo(px, this.sy(37.8)); c.stroke(); c.fillStyle = '#f5f5f5'; c.beginPath(); c.arc(px, this.sy(32.2), 3, 0, 7); c.arc(px, this.sy(37.8), 3, 0, 7); c.fill(); }

    // jugadores
    const k = 0.12;
    const r = Math.max(4.5, Math.min(9, this.w / 120));
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < 15; i++) {
        const p = this.dots[t][i];
        p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
        const px = this.sx(p.x), py = this.sy(p.y);
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(px + 1.5, py + 2, r, r * 0.7, 0, 0, 7); c.fill();
        c.fillStyle = this.colors[t * 2]; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill();
        c.lineWidth = 1.5; c.strokeStyle = this.colors[t * 2 + 1]; c.stroke();
        if (r >= 6.5) { c.fillStyle = contrast(this.colors[t * 2]); c.font = `bold ${Math.round(r)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), px, py + 0.5); }
      }
    }
    // pelota
    const b = this.ball;
    b.t = Math.min(1, b.t + 16 / Math.max(1, b.dur));
    const e = easeInOut(b.t);
    b.x = b.fx + (b.tx - b.fx) * e; b.y = b.fy + (b.ty - b.fy) * e;
    const lift = b.arc ? Math.sin(Math.PI * b.t) * Math.min(40, Math.abs(b.tx - b.fx) * 0.9) : 0;
    const bx = this.sx(b.x), by = this.sy(b.y);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(bx + 1, by + 2, 4, 2.5, 0, 0, 7); c.fill();
    c.save(); c.translate(bx, by - lift); c.rotate(b.arc ? now / 120 : 0.3);
    c.fillStyle = '#f3e9d2'; c.strokeStyle = '#6d4b2a'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, 0, 5.5, 3.6, 0, 0, 7); c.fill(); c.stroke();
    c.restore();
    // cartel
    if (this.banner && now < this.banner.until) {
      const a = Math.min(1, (this.banner.until - now) / 300);
      c.globalAlpha = a;
      c.font = `900 ${Math.round(this.h / 5)}px "Barlow Condensed", Impact, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.strokeText(this.banner.text, this.w / 2, this.h / 2);
      c.fillStyle = this.banner.color === '#111' ? '#fff' : this.banner.color; c.fillText(this.banner.text, this.w / 2, this.h / 2);
      c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.strokeText(this.banner.text, this.w / 2, this.h / 2);
      c.globalAlpha = 1;
    }
  }
}
const clampX = (x: number) => Math.max(-IG + 1, Math.min(L + IG - 1, x));
const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
function contrast(hex: string) {
  const n = parseInt(hex.slice(1), 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111' : '#fff';
}
function sameish(a: string, b: string) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const d = Math.abs(((pa >> 16) & 255) - ((pb >> 16) & 255)) + Math.abs(((pa >> 8) & 255) - ((pb >> 8) & 255)) + Math.abs((pa & 255) - (pb & 255));
  return d < 120;
}
