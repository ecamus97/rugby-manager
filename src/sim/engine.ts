// Motor de partido por acciones: cada paso es una acción (fase, patada, scrum, lineout, penal...).
// Sirve tanto para simular rápido como para mostrar el partido en vivo en la cancha 2D.
import { type Player, type Tactics, type Pos, SLOT_POS } from './types';
import { RNG } from './rng';
import { matchOvr } from './players';

export interface SideInput { team: string; name: string; short: string; color: string; color2: string; players: Player[]; tactics: Tactics; boost?: number }
export interface PStat { tries: number; conv: number; pens: number; dg: number; pts: number; tkl: number; mt: number; car: number; m: number; lb: number; to: number; pc: number; yc: number; rc: number; mins: number; on: number; off: number; inj: boolean }
export interface TStat { poss: number; terr: number; tkl: number; mt: number; car: number; m: number; lb: number; to: number; pc: number; scrW: number; scrL: number; loW: number; loL: number; tries: number; conv: number; pens: number; dg: number; yc: number; rc: number; kicks: number }
export interface MEvent {
  t: number; kind: string; team: number; x0: number; x1: number; y: number; y0?: number; text: string; big?: boolean; score: [number, number]; pid?: number; dur: number;
  half: number; sub?: string; who?: number; carry?: number; tackler?: number;
  pen?: boolean;
  regain?: boolean; // en un box kick o up and under, el equipo que pateó recupera la pelota
  nums?: number[][]; // número de camiseta en cada puesto, por equipo // la patada sale de la marca del penal
  play?: string; // tipo de jugada en las fases: pod, pick, tip, line, skip, loop, crash, switch, blind, snipe
  cards?: { y: [number, number][]; r: number[] }[]; // por equipo: amarillas [puesto, minutos que faltan] y rojas
}

/** Dónde se para cada puesto respecto del ruck (en metros hacia el lado abierto). Lo usan el motor y la cancha. */
export const LANE: number[] = [5, 7.5, 10, -5, -8, -0.8, 0.8, -1.6, 1.2, 9, -14, 15, 21, 28, 12];
export const openSide = (by: number) => (by < 35 ? 1 : -1);
export const laneY = (slot: number, by: number) => by + openSide(by) * LANE[slot];

type Phase = 'kickoff' | 'play' | 'scrum' | 'lineout' | 'penalty' | 'conversion' | 'dropout';
const HALF = 2400, FULL = 4800;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const BACK_SLOTS = [8, 9, 10, 11, 12, 13, 14];

const PLAY_DUR: Record<string, number> = { pick: 0.8, snipe: 0.85, pod: 0.9, tip: 1.05, line: 1.2, skip: 1.15, loop: 1.4, crash: 1.1, switch: 1.25, blind: 1.05 };
const PLAY_TEXT: Record<string, string> = {
  pick: '{c} levanta del ruck y entra (pick and go)', tip: 'pase corto entre forwards y carga {c}', loop: 'rulo (loop) de {fh} y la recibe {c}',
  skip: 'pase saltado para {c}', crash: '{c} entra fuerte al choque (crash ball)', switch: 'cruce entre {fh} y {c}', blind: 'se juega por el lado ciego para {c}',
  line: 'la pelota recorre la línea hasta {c}', snipe: 'el medio scrum {c} pica desde el ruck',
};

class Side {
  inp: SideInput; field: (Player | null)[] = []; bench: Player[] = []; used = new Set<number>();
  energy = new Map<number, number>(); binned: { slot: number; until: number; p: Player }[] = []; red = new Set<number>();
  subsMade = 0; r = { scrum: 0, lineout: 0, brk: 0, carry: 0, attack: 0, defense: 0, kick: 0, dis: 0, n: 15 };
  pens22 = 0; day = 0;
  subAt: number[] = []; noAuto = false; // minuto planeado para cada suplente
  temp: { slot: number; p: Player; sub: Player; until: number }[] = []; // reemplazos temporales (evaluación de conmoción, sangre)
  constructor(inp: SideInput) {
    this.inp = inp;
    this.field = inp.players.slice(0, 15);
    this.bench = inp.players.slice(15, 23);
    for (const p of inp.players) this.energy.set(p.id, 100);
  }
  slotPlayer(i: number) { return this.field[i]; }
  onField(): { p: Player; slot: number }[] {
    const out: { p: Player; slot: number }[] = [];
    this.field.forEach((p, slot) => { if (p && !this.binned.some(b => b.slot === slot) && !this.red.has(slot)) out.push({ p, slot }); });
    return out;
  }
  eff(p: Player, slot: number, k: keyof Player['a']) {
    const e = this.energy.get(p.id) ?? 100;
    const pos = SLOT_POS[slot];
    const posPen = matchOvr(p, pos) - matchOvr(p, p.pos);
    return (p.a[k] + posPen * 0.6 + p.form * 0.4) * (0.84 + 0.16 * e / 100);
  }
  avg(slots: number[], k: keyof Player['a']) {
    let s = 0, n = 0;
    for (const sl of slots) { const p = this.field[sl]; if (!p || this.red.has(sl) || this.binned.some(b => b.slot === sl)) { n++; s += 25; continue; } s += this.eff(p, sl, k); n++; }
    return n ? s / n : 40;
  }
  rate(home: boolean) {
    const F = [0, 1, 2, 3, 4, 5, 6, 7], B = BACK_SLOTS;
    const r = this.r;
    r.scrum = this.avg([0, 1, 2], 'set') * 0.4 + this.avg([0, 1, 2], 'pow') * 0.35 + this.avg([3, 4, 5, 6, 7], 'pow') * 0.25;
    r.lineout = this.avg([1], 'set') * 0.35 + this.avg([3, 4], 'set') * 0.45 + this.avg([5, 6, 7], 'set') * 0.2;
    r.brk = this.avg([5, 6, 7], 'brk') * 0.5 + this.avg([0, 1, 2, 3, 4], 'brk') * 0.3 + this.avg(B, 'brk') * 0.2;
    r.carry = this.avg(F, 'pow') * 0.6 + this.avg(F, 'spd') * 0.2 + this.avg(F, 'hnd') * 0.2;
    r.attack = this.avg(B, 'spd') * 0.4 + this.avg(B, 'hnd') * 0.4 + this.avg(B, 'pow') * 0.2;
    r.defense = this.avg([...F, ...B], 'tkl') * 0.8 + this.avg(B, 'spd') * 0.2;
    r.kick = this.avg([9], 'kck') * 0.6 + this.avg([8], 'kck') * 0.25 + this.avg([14], 'kck') * 0.15;
    r.dis = this.avg([...F, ...B], 'dis');
    r.n = this.onField().length;
    for (const k of ['scrum', 'lineout', 'brk', 'carry', 'attack', 'defense'] as const) { if (home) r[k] *= 1.012; r[k] += this.day + (this.inp.boost || 0); }
  }
  goalKicker(): { p: Player; slot: number } | null {
    const on = this.onField(); if (!on.length) return null;
    let best = on[0], bv = -1;
    for (const o of on) { const v = o.p.a.kck + (o.slot === 9 ? 6 : o.slot === 14 || o.slot === 8 ? 2 : 0); if (v > bv) { bv = v; best = o; } }
    return best;
  }
}

export class Match {
  rng: RNG; s: [Side, Side]; t = 0; score: [number, number] = [0, 0]; poss = 0; x = 50; y = 35; phase: Phase = 'kickoff';
  phaseN = 0; half = 1; done = false; knockout: boolean; neutral: boolean;
  /** la jugada anterior fue una patada en juego (up and under / box kick): las faltas de la jugada siguiente tienen que ver con ella */
  afterKick: { team: number; regain: boolean } | null = null;
  events: MEvent[] = []; ts: [TStat, TStat]; ps = new Map<number, PStat>();
  convY = 35; kickoffBy = 0; extra = false; lastScorer = -1;
  private penTeam = 0;

  constructor(home: SideInput, away: SideInput, opts: { seed: number; knockout?: boolean; neutral?: boolean }) {
    this.rng = new RNG(opts.seed);
    this.s = [new Side(home), new Side(away)];
    this.knockout = !!opts.knockout; this.neutral = !!opts.neutral;
    // el 'día' de cada equipo: a veces sale todo y a veces nada
    this.s[0].day = this.rng.range(-5, 5); this.s[1].day = this.rng.range(-5, 5);
    // cada suplente tiene un minuto planeado repartido en el segundo tiempo (según la política del banco)
    const base = [48, 50, 53, 55, 58, 60, 62, 64];
    for (const sd of this.s) {
      const pol = sd.inp.tactics.bench; const shift = pol === 'early' ? -5 : pol === 'late' ? 6 : 0;
      sd.subAt = base.map(b => Math.round(b + shift + this.rng.range(-4, 9)));
    }
    const ts = (): TStat => ({ poss: 0, terr: 0, tkl: 0, mt: 0, car: 0, m: 0, lb: 0, to: 0, pc: 0, scrW: 0, scrL: 0, loW: 0, loL: 0, tries: 0, conv: 0, pens: 0, dg: 0, yc: 0, rc: 0, kicks: 0 });
    this.ts = [ts(), ts()];
    for (const sd of this.s) sd.inp.players.forEach((p, i) => this.ps.set(p.id, { tries: 0, conv: 0, pens: 0, dg: 0, pts: 0, tkl: 0, mt: 0, car: 0, m: 0, lb: 0, to: 0, pc: 0, yc: 0, rc: 0, mins: 0, on: i < 15 ? 0 : -1, off: -1, inj: false }));
    this.rerate();
    this.kickoffBy = this.rng.chance(0.5) ? 0 : 1;
    this.emit('start', -1, 50, 50, `Comienza el partido en ${this.neutral ? 'cancha neutral' : home.name}.`, 1);
  }

  // ---------- utilidades ----------
  get att() { return this.s[this.poss]; }
  get def() { return this.s[1 - this.poss]; }
  dist(team = this.poss) { return team === 0 ? 100 - this.x : this.x; }
  advance(m: number, team = this.poss) { this.x = clamp(this.x + (team === 0 ? m : -m), -2, 102); }
  minute() { return Math.floor(this.t / 60); }
  rerate() { this.s[0].rate(!this.neutral); this.s[1].rate(false); }
  /** Número de camiseta de quien está en cada puesto (los suplentes llevan del 16 al 23) */
  jerseys(sd: Side): number[] { return sd.field.map((p, slot) => (p ? sd.inp.players.indexOf(p) + 1 : slot + 1)); }
  emit(kind: string, team: number, x0: number, x1: number, text: string, dur: number, extra: Partial<MEvent> = {}) {
    const cards = this.s.map(sd => ({ y: sd.binned.map(b => [b.slot, Math.max(1, Math.ceil((b.until - this.t) / 60))] as [number, number]), r: [...sd.red] }));
    const e: MEvent = { t: this.t, kind, team, x0, x1, y: this.y, text, score: [this.score[0], this.score[1]], dur, half: this.half, cards, nums: this.s.map(sd => this.jerseys(sd)), ...extra };
    this.events.push(e); this.out.push(e);
  }
  private out: MEvent[] = [];
  pick(side: Side, slots: number[], key: keyof Player['a'] | null): { p: Player; slot: number } | null {
    const on = side.onField().filter(o => slots.includes(o.slot)); if (!on.length) return side.onField()[0] || null;
    if (!key) return this.rng.pick(on);
    let tot = 0; const w = on.map(o => { const v = Math.pow(Math.max(10, o.p.a[key]), 2); tot += v; return v; });
    let r = this.rng.next() * tot; for (let i = 0; i < on.length; i++) { r -= w[i]; if (r <= 0) return on[i]; }
    return on[on.length - 1];
  }
  nm(o: { p: Player } | null) { return o ? o.p.ln : 'alguien'; }
  st(p: Player | undefined) { return p ? this.ps.get(p.id)! : null; }
  addTime(s: number) {
    const before = this.t;
    this.t += s;
    this.ts[this.poss].poss += s;
    this.ts[this.x >= 50 ? 0 : 1].terr += s;
    // cansancio
    for (const sd of this.s) for (const o of sd.onField()) {
      const e = sd.energy.get(o.p.id)!; const drain = (0.95 - o.p.a.sta / 230) * (s / 60) * (sd.inp.tactics.tempo === 'fast' ? 1.12 : 1);
      sd.energy.set(o.p.id, Math.max(10, e - drain));
    }
    // vuelve el que estaba en el sinbin
    for (const sd of this.s) {
      const back = sd.binned.filter(b => b.until <= this.t);
      if (back.length) { sd.binned = sd.binned.filter(b => b.until > this.t); for (const b of back) this.emit('info', this.s.indexOf(sd), this.x, this.x, `${b.p.ln} vuelve a la cancha tras cumplir los 10 minutos de amarilla.`, 0.6); this.rerate(); }
    }
    // vuelven los reemplazados temporalmente
    for (const sd of this.s) {
      const ti = this.s.indexOf(sd);
      for (const tp of sd.temp.filter(x => x.until <= this.t)) {
        sd.temp = sd.temp.filter(x => x !== tp);
        if (sd.field[tp.slot] !== tp.sub) continue;
        sd.field[tp.slot] = tp.p; const so = this.ps.get(tp.p.id)!; so.off = -1; this.ps.get(tp.sub.id)!.off = this.t;
        this.emit('sub', ti, this.x, this.x, `${tp.p.ln} supera la evaluación y vuelve a la cancha por ${tp.sub.ln}.`, 0.6);
        this.rerate();
      }
    }
    if (Math.floor(before / 60) !== Math.floor(this.t / 60)) { if (this.subs()) this.rerate(); }
    if (Math.floor(before / 600) !== Math.floor(this.t / 600)) this.rerate();
  }

  // ---------- cambios ----------
  /** Cambios: cada suplente entra cerca de su minuto planeado (o antes si el titular está muy cansado). Devuelve si hubo alguno. */
  subs(): boolean {
    const min = this.t / 60; let any = false;
    if (min < 40) return false;
    this.s.forEach((sd, ti) => {
      if (sd.noAuto) return;
      const plan: [number, number[]][] = [[15, [1]], [16, [0]], [17, [2]], [18, [3, 4]], [19, [5, 6, 7]], [20, [8]], [21, [9, 11, 12]], [22, [10, 13, 14, 11, 12]]];
      for (const [bi, slots] of plan) {
        const b = sd.bench[bi - 15]; if (!b || sd.used.has(b.id)) continue;
        const due = min >= (sd.subAt[bi - 15] ?? 60);
        // elegir al más cansado entre los puestos que cubre
        let target = -1, low = 101;
        for (const sl of slots) {
          const p = sd.field[sl]; if (!p || sd.red.has(sl) || sd.binned.some(x => x.slot === sl) || sd.temp.some(x => x.slot === sl)) continue;
          const e = sd.energy.get(p.id)!; if (e < low) { low = e; target = sl; }
        }
        if (target < 0) continue;
        if (!due && !(low < 30 && min >= 45)) continue;
        this.swap(sd, ti, target, b, false); any = true;
      }
    });
    return any;
  }
  swap(sd: Side, ti: number, slot: number, b: Player, injury: boolean) {
    const out = sd.field[slot]; if (!out) return;
    sd.field[slot] = b; sd.used.add(b.id); sd.subsMade++;
    const so = this.ps.get(out.id)!; so.off = this.t; const sb = this.ps.get(b.id)!; sb.on = this.t;
    if (!injury) this.emit('sub', ti, this.x, this.x, `Cambio en ${sd.inp.short}: entra ${b.ln} por ${out.ln}.`, 0.5);
  }
  injury(sd: Side, ti: number, forceTemp = false) {
    const on = sd.onField(); if (!on.length) return;
    const o = this.rng.pick(on); const st = this.ps.get(o.p.id)!;
    const temporary = (forceTemp || this.rng.chance(0.35)) && !sd.temp.some(x => x.slot === o.slot);
    // buscar suplente del mismo grupo
    const fwd = o.slot <= 7;
    const cand = sd.bench.find(b => !sd.used.has(b.id) && (fwd ? ['P', 'H', 'L', 'F', 'N'].includes(b.pos) : !['P', 'H', 'L', 'F', 'N'].includes(b.pos)) && (o.slot > 2 || b.pos === SLOT_POS[o.slot]))
      || sd.bench.find(b => !sd.used.has(b.id));
    if (cand && temporary) {
      // reemplazo temporal: evaluación de conmoción (HIA) o corte con sangre, ~10 minutos
      const hia = this.rng.chance(0.6); const fails = hia && this.rng.chance(0.3);
      this.swap(sd, ti, o.slot, cand, true);
      if (fails) { st.inj = true; this.emit('injury', ti, this.x, this.x, `${o.p.ln} sale a evaluación de conmoción y no la supera. Entra ${cand.ln}.`, 1, { big: true }); }
      else { sd.temp.push({ slot: o.slot, p: o.p, sub: cand, until: this.t + (hia ? 720 : 480) }); this.emit('injury', ti, this.x, this.x, `${o.p.ln} sale ${hia ? 'a evaluación de conmoción' : 'por un corte con sangre'}. Entra ${cand.ln} temporalmente.`, 1, { big: true }); }
      this.rerate(); return;
    }
    st.inj = true;
    if (cand) { this.swap(sd, ti, o.slot, cand, true); this.emit('injury', ti, this.x, this.x, `${o.p.ln} sale lesionado. Entra ${cand.ln}.`, 1, { big: true }); }
    else { this.emit('injury', ti, this.x, this.x, `${o.p.ln} se lesiona y ${sd.inp.short} no tiene cambios: sigue con uno menos.`, 1, { big: true }); sd.red.add(o.slot); }
    this.rerate();
  }

  // ---------- un paso ----------
  step(): MEvent[] {
    this.out = [];
    if (this.done) return this.out;
    switch (this.phase) {
      case 'kickoff': this.kickoff(); break;
      case 'play': this.play(); break;
      case 'scrum': this.scrum(); break;
      case 'lineout': this.lineout(); break;
      case 'penalty': this.penalty(); break;
      case 'conversion': this.conversion(); break;
      case 'dropout': this.dropout(); break;
    }
    this.checkClock();
    return this.out;
  }
  simulate(): this { let guard = 0; while (!this.done && guard++ < 3000) this.step(); if (!this.done) this.finish(); return this; }

  private dead = false; // la pelota está muerta (permite terminar el tiempo)
  checkClock() {
    const end = this.half === 1 ? HALF : this.half === 2 ? FULL : this.half === 3 ? FULL + 600 : FULL + 1200;
    if (this.t < end) return;
    // la conversión de un try (y un penal cobrado) se ejecutan aunque ya se haya cumplido el tiempo
    if ((this.phase === 'conversion' || this.phase === 'penalty') && this.t < end + 240) return;
    if (!this.dead && this.t < end + 240) return;
    if (this.half === 1) {
      this.half = 2; this.t = HALF; this.phase = 'kickoff'; this.kickoffBy = 1 - this.kickoffBy0; this.x = 50;
      this.emit('half', -1, this.x, 50, `Entretiempo: ${this.s[0].inp.short} ${this.score[0]} - ${this.score[1]} ${this.s[1].inp.short}.`, 1.5, { big: true });
      for (const sd of this.s) for (const o of sd.onField()) sd.energy.set(o.p.id, Math.min(100, sd.energy.get(o.p.id)! + 8));
      this.subs(); this.rerate();
      return;
    }
    if (this.half === 2 && this.knockout && this.score[0] === this.score[1]) {
      this.half = 3; this.t = FULL; this.phase = 'kickoff'; this.x = 50; this.extra = true;
      this.emit('half', -1, 50, 50, 'Empate en los 80. ¡Vamos al alargue!', 1.5, { big: true });
      return;
    }
    if (this.half === 3 && this.knockout) {
      if (this.score[0] === this.score[1]) { this.half = 4; this.t = FULL + 600; this.phase = 'kickoff'; this.x = 50; this.emit('half', -1, 50, 50, 'Sigue el empate: segundo tiempo del alargue.', 1); return; }
    }
    if (this.half === 4 && this.knockout && this.score[0] === this.score[1]) {
      // definición por patadas
      const k0 = this.s[0].goalKicker()?.p.a.kck || 60, k1 = this.s[1].goalKicker()?.p.a.kck || 60;
      const w = this.rng.chance(0.5 + (k0 - k1) / 100) ? 0 : 1;
      this.score[w] += 3;
      this.emit('end', w, this.x, this.x, `Definición por patadas: gana ${this.s[w].inp.name}.`, 1, { big: true });
    }
    this.finish();
  }
  private kickoffBy0 = -1;
  finish() {
    if (this.done) return;
    this.done = true;
    for (const sd of this.s) for (const p of sd.inp.players) {
      const st = this.ps.get(p.id)!;
      if (st.on >= 0) st.mins = Math.round(((st.off >= 0 ? st.off : this.t) - st.on) / 60);
    }
    this.emit('end', -1, this.x, this.x, `¡Final! ${this.s[0].inp.name} ${this.score[0]} - ${this.score[1]} ${this.s[1].inp.name}.`, 2, { big: true });
  }

  // ---------- acciones ----------
  kickoff() {
    if (this.kickoffBy0 < 0) this.kickoffBy0 = this.kickoffBy;
    const k = this.kickoffBy; const sd = this.s[k];
    const kicker = sd.goalKicker();
    this.poss = k; this.x = 50; this.y = 35; this.dead = false;
    const landing = 10 + this.rng.range(0, 12);
    const regain = this.rng.chance(0.1 + (sd.r.brk - this.s[1 - k].r.brk) / 400);
    this.advance(landing + 10 + this.rng.range(0, 10), k); // la pelota cae entre los 22 y los 10 m rivales
    this.y = this.rng.range(15, 55);
    if (regain) {
      this.emit('kick', k, 50, this.x, `Salida de ${this.nm(kicker)}: ¡${sd.inp.short} recupera la pelota en el aire!`, 1.8, { sub: 'kickoff', who: kicker?.slot, y0: 35 });
      this.phase = 'play'; this.phaseN = 0;
    } else {
      this.poss = 1 - k;
      this.emit('kick', k, 50, this.x, `Salida de ${this.nm(kicker)}. Recibe ${this.s[1 - k].inp.short}.`, 1.8, { sub: 'kickoff', who: kicker?.slot, y0: 35 });
      this.phase = 'play'; this.phaseN = 0;
    }
    this.addTime(15);
  }

  play() {
    const A = this.att, D = this.def, a = this.poss, d = this.dist();
    const tac = A.inp.tactics;
    const lateBehind = this.t > 3600 && this.score[a] < this.score[1 - a];
    // ¿drop?
    if (d > 18 && d < 40 && this.t > 3600 && this.score[1 - a] - this.score[a] >= 0 && this.score[1 - a] - this.score[a] <= 3 && this.rng.chance(0.09)) return this.dropGoal();
    // ¿patear?
    // se patea sobre todo saliendo desde atrás (propias 22 o antes de los 10 m de la mitad);
    // en la mitad de la cancha solo a veces un up and under; dentro de las 22 rivales no se patea
    let kp = d > 78 ? 0.55 : d > 60 ? 0.3 : d > 40 ? 0.04 : 0;
    kp *= tac.kicking === 'high' ? 1.4 : tac.kicking === 'low' ? 0.6 : 1;
    if (this.phaseN > 9 && d > 40) kp *= 1.3;
    if (this.phaseN === 0 && d > 72) kp *= 1.3;
    // el que va perdiendo quiere la pelota para ir a buscar el try
    const deficit = this.score[1 - a] - this.score[a];
    if (deficit > 0 && this.t > 4200) kp *= d > 78 ? 0.3 : 0.08;
    else if (deficit > 7 && this.t > 3000) kp *= 0.5;
    void lateBehind;
    if (this.rng.chance(kp)) { this.afterKick = null; return this.kickPlay(); }
    const ak = this.afterKick; this.afterKick = null;

    this.phaseN++;
    const wB = tac.style === 'expansive' ? 0.7 : tac.style === 'forwards' ? 0.3 : 0.5;
    const off = A.r.attack * wB + A.r.carry * (1 - wB);
    const nf = (A.r.n - D.r.n) * 0.04;
    const diff = clamp((off - D.r.defense) / 26 + nf, -1.5, 1.5);
    const rush = D.inp.tactics.defense === 'rush', drift = D.inp.tactics.defense === 'drift';
    const fast = tac.tempo === 'fast';
    const pKnock = 0.03 + (tac.style === 'expansive' ? 0.012 : 0) + (fast ? 0.004 : 0) + Math.max(0, 72 - A.avg(BACK_SLOTS, 'hnd')) / 900;
    const pTurn = clamp(0.035 + (D.r.brk - A.r.brk) / 700 + (rush ? 0.004 : 0), 0.012, 0.09);
    const pPenAtt = 0.016 + Math.max(0, 60 - A.r.dis) / 1400;
    const pPenDef = 0.026 + Math.max(0, 60 - D.r.dis) / 1100 + (d < 22 ? 0.03 : 0) + (rush ? 0.006 : 0) + (D.r.n < 15 ? -0.005 : 0);
    const pBreak = clamp(0.025 + diff * 0.014 + (tac.style === 'expansive' ? 0.01 : 0) + (rush ? 0.012 : 0) - (drift ? 0.006 : 0) + (fast ? 0.004 : 0) + nf * 0.3, 0.008, 0.12);
    const tsec = fast ? 7 : tac.tempo === 'slow' ? 12 : 9;
    const carrier = this.pick(A, tac.style === 'forwards' ? [0, 1, 2, 3, 4, 5, 6, 7, 11, 12] : tac.style === 'expansive' ? [5, 6, 7, 9, 10, 11, 12, 13, 14] : [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14], 'pow');
    const tackler = this.pick(D, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 'tkl');
    const cs = this.st(carrier?.p), tks = this.st(tackler?.p);
    if (cs) cs.car++; this.ts[a].car++;
    if (tks) tks.tkl++; this.ts[1 - a].tkl++;
    if (this.rng.chance(0.0018)) { const h = this.rng.chance(0.5); this.injury(h ? A : D, h ? a : 1 - a); }
    else if (this.rng.chance(0.0022)) { const h = this.rng.chance(0.5); this.injury(h ? A : D, h ? a : 1 - a, true); }
    const r = this.rng.next();
    let acc = 0;
    const x0 = this.x; const y0 = this.y;
    const play = this.choosePlay(carrier?.slot ?? 0);
    this.y = this.playY(play, carrier?.slot ?? 0, y0);
    const ex = { y0, who: carrier?.slot, tackler: tackler?.slot, play };
    const pdur = PLAY_DUR[play] ?? 0.9;
    if (r < (acc += pKnock)) {
      this.emit('knock', a, x0, x0, `Knock-on de ${this.nm(carrier)}. Scrum para ${D.inp.short}.`, 1, ex);
      this.addTime(tsec); this.poss = 1 - a; this.phase = 'scrum'; this.dead = true; return;
    }
    if (r < (acc += pTurn)) {
      const jackal = this.pick(D, [5, 6, 7, 1, 12, 11], 'brk'); const js = this.st(jackal?.p); if (js) js.to++; this.ts[1 - a].to++;
      this.emit('turnover', 1 - a, x0, x0, `¡Pelota robada! ${this.nm(jackal)} gana el ruck para ${D.inp.short}.`, 1, { y0, who: jackal?.slot });
      this.addTime(tsec); this.poss = 1 - a; this.phaseN = 0; return;
    }
    // la falta se marca donde está la pelota (no donde iba a ir la jugada)
    if (r < (acc += pPenAtt)) { this.y = y0; this.concede(A, a, 'ataque', ak); this.addTime(tsec); return; }
    if (r < (acc += pPenDef)) { this.y = y0; this.concede(D, 1 - a, 'defensa', ak); this.addTime(tsec); return; }
    if (r < (acc += pBreak)) {
      const breaker = this.pick(A, [9, 10, 11, 12, 13, 14, 7, 8], 'spd');
      const bplay = this.choosePlay(breaker?.slot ?? 13); ex.play = bplay;
      this.y = clamp(this.playY(bplay, breaker?.slot ?? 13, y0) + this.rng.range(-12, 12), 4, 66);
      const bs = this.st(breaker?.p); if (bs) bs.lb++; this.ts[a].lb++;
      let gain = 12 + this.rng.range(0, 44) + diff * 3;
      if (gain >= d) {
        // ¿lo alcanzan antes de la línea?
        if (this.rng.chance(0.22) && d > 12) { gain = d - this.rng.range(2, 7); }
        else {
          if (bs) bs.m += Math.round(d);
          this.ts[a].m += Math.round(d);
          this.advance(d + 1); this.addTime(tsec + 6);
          return this.tryScored(a, breaker!, `¡Quiebre de ${this.nm(breaker)}! Rompe la línea y se va al try.`, x0, 'break', y0, bplay);
        }
      }
      if (bs) bs.m += Math.round(gain); this.ts[a].m += Math.round(gain);
      this.advance(gain);
      this.emit('break', a, x0, this.x, `¡Quiebre! ${this.nm(breaker)} rompe la línea y gana ${Math.round(gain)} metros.`, 1.2 + gain / 30 + (PLAY_DUR[bplay] ?? 1) - 0.9, { big: gain > 30, y0, who: breaker?.slot, tackler: tackler?.slot, play: bplay });
      this.addTime(tsec + 4); return;
    }
    // fase normal
    if (d < 5) {
      const pTry = clamp(0.13 + diff * 0.05 + (tac.style === 'forwards' ? 0.04 : 0) + (A.r.carry - D.r.defense) / 400, 0.06, 0.45);
      if (this.rng.chance(pTry)) {
        const sc = this.pick(A, [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13], 'pow');
        this.advance(d + 0.5); this.addTime(tsec);
        this.y = clamp(y0 + this.rng.range(-4, 4), 4, 66);
        return this.tryScored(a, sc!, `¡Try de ${this.nm(sc)}! Se tira a la línea en la fase ${this.phaseN}.`, x0, 'close', y0);
      }
      if (this.rng.chance(0.07)) {
        this.emit('held', a, x0, x0 + (a === 0 ? d : -d), `¡Held up! La defensa de ${D.inp.short} no deja apoyar a ${this.nm(carrier)}.`, 1.3, { big: true, ...ex });
        this.addTime(tsec); this.poss = 1 - a; this.phase = 'dropout'; this.dead = true; return;
      }
    }
    let gain = 2.4 + diff * 1.3 + this.rng.range(-1.5, 4.5) + (tac.style === 'forwards' ? 0.4 : 0);
    if (d < 6) gain = Math.min(gain, d - 0.5);
    gain = Math.max(-1, gain);
    if (cs) cs.m += Math.max(0, Math.round(gain)); this.ts[a].m += Math.max(0, Math.round(gain));
    if (this.rng.chance(0.06)) { if (tks) { tks.tkl--; tks.mt++; } this.ts[1 - a].mt++; this.ts[1 - a].tkl--; }
    this.advance(gain);
    const verbs = ['carga', 'embiste', 'gana la línea de ventaja', 'avanza', 'choca', 'pica por el medio'];
    const how = PLAY_TEXT[play]; const fh = A.onField().find(o => o.slot === 9);
    const desc = how && this.rng.chance(0.6) ? how.replace('{c}', this.nm(carrier)).replace('{fh}', this.nm(fh || null)) : `${this.nm(carrier)} ${this.rng.pick(verbs)}`;
    if (this.phaseN % 2 === 1 || gain > 6 || (how && play !== 'pod')) this.emit('phase', a, x0, this.x, `Fase ${this.phaseN}: ${desc}${gain > 5 ? ` y gana ${Math.round(gain)} m` : ''}.`, pdur, ex);
    else this.emit('phase', a, x0, this.x, '', pdur, ex);
    this.addTime(tsec); this.dead = false;
  }

  /** La touch más cercana a donde está el pateador (si está casi al medio, cualquiera de las dos) */
  nearTouch(y: number) { return Math.abs(y - 35) < 3 ? (this.rng.chance(0.5) ? 1 : 69) : y < 35 ? 1 : 69; }

  /** Qué jugada se arma para que el carrier reciba la pelota */
  choosePlay(slot: number): string {
    const r = this.rng;
    if (slot <= 4) return r.chance(0.3) ? 'tip' : 'pod';
    if (slot <= 7) return r.chance(0.55) ? 'pick' : r.chance(0.5) ? 'pod' : 'tip';
    if (slot === 8) return 'snipe';
    if (slot === 10) return 'blind';
    const opts: [string, number][] = [['line', 45]];
    if (slot >= 12) opts.push(['skip', 16]);
    if ([9, 11, 12, 13].includes(slot)) opts.push(['loop', 12]);
    if (slot === 11 || slot === 12) opts.push(['crash', 18]);
    if (slot >= 12) opts.push(['switch', 12]);
    if (slot === 14) opts.push(['blind', 10]);
    const tot = opts.reduce((a, o) => a + o[1], 0); let x = r.next() * tot;
    for (const [k, w] of opts) { if ((x -= w) < 0) return k; }
    return 'line';
  }
  /** Dónde termina la fase (a lo ancho), según quién carga y la jugada */
  playY(play: string, slot: number, y0: number): number {
    const o = openSide(y0), r = this.rng;
    let y: number;
    if (play === 'pick') y = y0 + r.range(-1.5, 1.5);
    else if (play === 'snipe') y = y0 + o * r.range(-3, 4);
    else if (play === 'switch') y = y0 + o * (LANE[9] + 3);
    else if (play === 'blind' && slot === 14) y = y0 - o * 9;
    else if (play === 'loop' && slot === 9) y = y0 + o * (LANE[11] + 3);
    else y = laneY(slot, y0);
    return clamp(y + r.range(-2.5, 2.5), 4, 66);
  }

  kickPlay() {
    const A = this.att, D = this.def, a = this.poss, d = this.dist(), x0 = this.x, y0 = this.y;
    this.ts[a].kicks++;
    // en la mitad de la cancha: up and under (patada alta para disputarla en el aire)
    if (d <= 60) {
      const kk = this.pick(A, [9, 14, 8], 'kck');
      const gain = Math.min(14 + this.rng.range(0, 10), d - 8);
      this.advance(gain);
      this.y = clamp(this.y + this.rng.range(-8, 8), 8, 62);
      const regain = this.rng.chance(0.3 + (A.r.brk - D.r.brk) / 300 + (A.avg([10, 13, 5, 6], 'spd') - D.avg([10, 13, 14], 'spd')) / 300);
      const ex = { sub: 'bomb', who: kk?.slot, y0, regain };
      if (regain) { this.emit('kick', a, x0, this.x, `Up and under de ${this.nm(kk)} y ${A.inp.short} la recupera en el aire.`, 2, ex); this.phaseN = 0; this.afterKick = { team: a, regain: true }; }
      else if (this.rng.chance(0.12)) {
        this.emit('kick', a, x0, this.x, `Up and under de ${this.nm(kk)}: ${D.inp.short} no la puede controlar y hay knock-on. Scrum para ${A.inp.short}.`, 2, ex);
        this.phase = 'scrum'; this.dead = true; this.phaseN = 0;
      } else { this.poss = 1 - a; this.phaseN = 0; this.emit('kick', a, x0, this.x, `Up and under de ${this.nm(kk)}. ${D.inp.short} la asegura bajo presión.`, 2, ex); this.afterKick = { team: a, regain: false }; }
      this.addTime(18); return;
    }
    const kicker = this.rng.chance(d > 78 ? 0.35 : 0.45) ? this.pick(A, [8], null) : this.pick(A, [9, 14], 'kck');
    const k = kicker ? kicker.p.a.kck : 60;
    const box = kicker?.slot === 8;
    if (box) {
      const gain = 22 + this.rng.range(0, 12);
      this.advance(gain);
      const regain = this.rng.chance(0.28 + (A.r.brk - D.r.brk) / 300 + (A.avg([10, 13], 'spd') - D.avg([10, 13, 14], 'spd')) / 300);
      this.y = clamp(this.y + this.rng.range(-10, 10), 8, 62);
      if (regain) { this.emit('kick', a, x0, this.x, `Box kick de ${this.nm(kicker)} y ${A.inp.short} la recupera en el aire.`, 1.8, { sub: 'box', who: kicker?.slot, y0, regain: true }); this.phaseN = 0; this.afterKick = { team: a, regain: true }; }
      else { this.poss = 1 - a; this.phaseN = 0; this.emit('kick', a, x0, this.x, `Box kick de ${this.nm(kicker)}. La recibe ${D.inp.short}.`, 1.8, { sub: 'box', who: kicker?.slot, y0 }); this.afterKick = { team: a, regain: false }; }
      this.addTime(18); return;
    }
    const toTouch = this.rng.chance(d > 78 ? 0.65 : 0.35);
    const gain = clamp(25 + (k - 60) * 0.45 + this.rng.range(-6, 18), 12, 60);
    const g = Math.min(gain, d - 5);
    this.advance(g);
    // 50:22
    if (toTouch && x0 !== this.x && d > 50 && d < 80 && this.dist(a) < 22 && this.rng.chance(0.18)) {
      this.y = this.nearTouch(y0);
      this.emit('kick', a, x0, this.x, `¡50:22 de ${this.nm(kicker)}! Lineout propio en los 22 rivales.`, 2, { big: true, sub: 'touch', who: kicker?.slot, y0 });
      this.phase = 'lineout'; this.dead = true; this.addTime(25); return;
    }
    if (toTouch) {
      this.y = this.nearTouch(y0);
      this.emit('kick', a, x0, this.x, `${this.nm(kicker)} patea a touch y gana ${Math.round(Math.abs(this.x - x0))} metros.`, 1.9, { sub: 'touch', who: kicker?.slot, y0 });
      this.poss = 1 - a; this.phase = 'lineout'; this.dead = true; this.addTime(25); return;
    }
    // la patada larga cae por el mismo lado de la cancha, no cruza todo el ancho
    this.y = clamp(y0 + this.rng.range(-14, 14), 8, 62);
    this.poss = 1 - a; this.phaseN = 0;
    this.emit('kick', a, x0, this.x, `Patada larga de ${this.nm(kicker)}. Recibe ${D.inp.short}.`, 1.9, { sub: 'long', who: kicker?.slot, y0 });
    this.addTime(16);
    // el receptor a veces contraataca de inmediato
    if (this.rng.chance(0.08 + (this.s[1 - a].r.attack - A.r.defense) / 200)) {
      const ct = this.pick(D, [10, 13, 14], 'spd'); const g2 = 15 + this.rng.range(0, 30);
      const cst = this.st(ct?.p); if (cst) { cst.lb++; cst.m += Math.round(g2); } this.ts[1 - a].lb++;
      const xx = this.x; this.advance(Math.min(g2, this.dist(1 - a) - 3), 1 - a);
      this.emit('break', 1 - a, xx, this.x, `¡Contraataque de ${this.nm(ct)}! Devuelve la patada corriendo.`, 1.2 + g2 / 30, { big: true, who: ct?.slot, y0: this.y });
    }
  }

  dropGoal() {
    const A = this.att, a = this.poss; const k = A.slotPlayer(9) || A.goalKicker()?.p;
    const kk = k ? k.a.kck : 60; const d = this.dist();
    const ok = this.rng.chance(clamp(0.55 + (kk - 75) / 100 - (d - 22) * 0.015, 0.15, 0.8));
    this.addTime(10);
    if (ok) {
      this.score[a] += 3; this.ts[a].dg++; const st = this.st(k!); if (st) { st.dg++; st.pts += 3; }
      this.emit('dropgoal', a, this.x, this.x, `¡DROP de ${k?.ln}! ${A.inp.short} suma tres puntos.`, 2, { big: true, who: 9 });
      this.kickoffBy = 1 - a; this.phase = 'kickoff'; this.dead = true;
    } else {
      this.emit('dropmiss', a, this.x, this.x, `${k?.ln} intenta el drop... ¡desviado!`, 1.6, { who: 9 });
      this.poss = 1 - a; this.phase = 'dropout'; this.dead = true;
    }
  }

  concede(side: Side, ti: number, where: string, ak: { team: number; regain: boolean } | null = null) {
    // después de una patada en juego, las faltas son las típicas de esa disputa
    let reasons = where === 'defensa' ? ['manos en el ruck', 'offside', 'no soltar al tackleado', 'tackle alto', 'entrar por el costado'] : ['no soltar la pelota', 'obstrucción', 'sostener en el piso'];
    let chasers: number[] | null = null;
    if (ak) {
      const kickers = ti === ak.team;
      if (kickers && !ak.regain) { reasons = ['jugador adelantado al pateador (offside)', 'tackle a un jugador en el aire', 'obstrucción al receptor']; chasers = [9, 10, 11, 12, 13, 14, 5, 6]; }
      else if (kickers) reasons = ['no soltar la pelota tras recuperar la patada', 'sostener en el piso'];
      else if (!ak.regain) reasons = ['no soltar la pelota tras recibir la patada', 'sostener en el piso'];
      else { reasons = ['manos en el ruck', 'offside', 'tackle a un jugador en el aire']; chasers = [10, 11, 12, 13, 14, 8]; }
    }
    const reason = this.rng.pick(reasons);
    const off = this.pick(side, chasers ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], null);
    const os = this.st(off?.p); if (os) os.pc++; this.ts[ti].pc++;
    const inOwn22 = this.dist(1 - ti) < 22;
    if (inOwn22) side.pens22++;
    this.poss = 1 - ti; this.phase = 'penalty'; this.dead = true; this.penTeam = 1 - ti;
    const onLine = this.dist(1 - ti) < 4;
    // la marca nunca queda a menos de 5 m de la línea de try (ni de touch)
    this.x = clamp(this.x, 5, 95); this.y = clamp(this.y, 5, 65);
    let card = '';
    const pY = (where === 'defensa' ? 0.035 : 0.012) + (reason.includes('en el aire') ? 0.3 : 0) + (inOwn22 ? 0.05 : 0) + (side.pens22 >= 3 && inOwn22 ? 0.12 : 0) + Math.max(0, 55 - side.r.dis) / 600;
    if (off && this.rng.chance(0.004)) {
      card = 'roja'; side.red.add(off.slot); this.ts[ti].rc++; if (os) os.rc++;
    } else if (off && this.rng.chance(pY)) {
      card = 'amarilla'; side.binned.push({ slot: off.slot, until: this.t + 600, p: off.p }); this.ts[ti].yc++; if (os) os.yc++;
      if (side.pens22 >= 3) side.pens22 = 0;
    }
    this.emit('penalty', 1 - ti, this.x, this.x, `Penal para ${this.s[1 - ti].inp.short}: ${reason} de ${this.nm(off)}.${card ? ` ¡Tarjeta ${card}!` : ''}`, 1, { big: !!card });
    if (card) this.rerate();
    // try penal: falta cínica en la línea
    if (where === 'defensa' && onLine && this.rng.chance(0.08)) {
      this.score[1 - ti] += 7; this.ts[1 - ti].tries++;
      this.emit('try', 1 - ti, this.x, this.x, `¡Try penal para ${this.s[1 - ti].inp.short}! El árbitro va directo a los palos.`, 2, { big: true, sub: 'pentry' });
      if (off && !card) { side.binned.push({ slot: off.slot, until: this.t + 600, p: off.p }); this.ts[ti].yc++; if (os) os.yc++; this.rerate(); }
      this.kickoffBy = ti; this.phase = 'kickoff';
    }
  }

  penalty() {
    const T = this.penTeam, sd = this.s[T]; this.poss = T;
    const d = this.dist(T); const gk = sd.goalKicker(); const k = gk ? gk.p.a.kck : 60;
    const tac = sd.inp.tactics.penalties;
    const range = 30 + (k - 60) * 0.55 + (tac === 'posts' ? 6 : tac === 'corner' ? -6 : 0);
    const diff = this.score[T] - this.score[1 - T];
    const late = this.t > 4200;
    let choice: 'posts' | 'touch' | 'tap' | 'scrum' = d <= range ? 'posts' : 'touch';
    if (choice === 'posts' && tac === 'corner' && d < 28 && this.rng.chance(0.55)) choice = 'touch';
    if (choice === 'posts' && late && diff < -3 && diff >= -7 && d < 25 && this.rng.chance(0.6)) choice = 'touch';
    if (choice === 'posts' && late && diff < -7) choice = 'touch';
    if (d < 6 && sd.inp.tactics.style === 'forwards' && this.rng.chance(0.35)) choice = 'tap';
    // con un scrum dominante, cerca del try a veces se pide scrum en la marca
    if (choice !== 'posts' && d < 15 && sd.r.scrum - this.s[1 - T].r.scrum > 3 && this.rng.chance(0.3)) choice = 'scrum';
    // todo se ejecuta en la marca del penal (donde fue la falta)
    this.y = clamp(this.y, 5, 65);
    if (choice === 'posts') {
      const angle = Math.abs(this.y - 35) / 35;
      const p = clamp(0.94 - Math.max(0, d - 12) * 0.013 - angle * 0.14 + (k - 78) / 140, 0.2, 0.97);
      this.addTime(70);
      if (this.rng.chance(p)) {
        this.score[T] += 3; this.ts[T].pens++; const st = this.st(gk?.p); if (st) { st.pens++; st.pts += 3; }
        this.emit('pengoal', T, this.x, this.x, `${this.nm(gk)} patea a los palos desde ${Math.round(d)} m... ¡adentro! Tres puntos.`, 2.6, { big: true, who: gk?.slot });
        this.kickoffBy = 1 - T; this.phase = 'kickoff';
      } else {
        this.emit('penmiss', T, this.x, this.x, `${this.nm(gk)} patea desde ${Math.round(d)} m... ¡no entra!`, 2.4, { who: gk?.slot });
        this.poss = 1 - T; this.phase = 'dropout';
      }
      return;
    }
    if (choice === 'scrum') {
      this.emit('info', T, this.x, this.x, `${sd.inp.short} elige scrum en la marca del penal.`, 0.8);
      this.y = clamp(this.y, 15, 55); this.phase = 'scrum'; this.addTime(30); return;
    }
    if (choice === 'tap') {
      this.emit('tap', T, this.x, this.x, `${sd.inp.short} juega rápido el penal con un tap.`, 0.8);
      this.phase = 'play'; this.phaseN = 0; this.addTime(10); this.dead = false; return;
    }
    const x0 = this.x; const y0 = this.y;
    const gain = Math.min(d - 5, 18 + k / 5 + this.rng.range(-4, 10));
    this.advance(Math.max(0, gain), T);
    this.y = this.nearTouch(y0);
    this.emit('kick', T, x0, this.x, `${this.nm(gk)} patea el penal a touch. Lineout ${sd.inp.short} a ${Math.round(this.dist(T))} m del try.`, 2, { sub: 'touch', who: gk?.slot, y0, pen: true });
    this.phase = 'lineout'; this.addTime(40);
  }

  lineout() {
    this.x = clamp(this.x, 5, 95); // el lineout tampoco puede ser a menos de 5 m del try
    const T = this.poss, A = this.s[T], O = this.s[1 - T];
    const d = this.dist(T); const x0 = this.x;
    const win = clamp(0.86 + (A.r.lineout - O.r.lineout) / 400, 0.7, 0.96);
    this.addTime(25);
    if (this.rng.chance(0.025)) { this.emit('lineout', T, x0, x0, `Lanzamiento torcido de ${this.nm(A.onField().find(o => o.slot === 1) || null)}. Scrum para ${O.inp.short}.`, 1); this.poss = 1 - T; this.phase = 'scrum'; return; }
    if (!this.rng.chance(win)) {
      this.ts[T].loL++; this.ts[1 - T].loW++;
      const thief = this.pick(O, [3, 4, 5, 6, 7], 'set');
      this.emit('lineout', 1 - T, x0, x0, `¡Robo en el lineout! ${this.nm(thief)} se queda con la pelota.`, 1.2);
      this.poss = 1 - T; this.phase = 'play'; this.phaseN = 0; this.dead = false; return;
    }
    this.ts[T].loW++;
    const jumper = this.pick(A, [3, 4, 5, 6, 7], 'set');
    if (d <= 16 && this.rng.chance(A.inp.tactics.style === 'forwards' ? 0.8 : 0.6)) {
      // maul
      const pTry = clamp(0.22 + (A.r.carry - O.r.carry) / 300 + (d < 7 ? 0.14 : 0) + (A.inp.tactics.style === 'forwards' ? 0.05 : 0), 0.06, 0.6);
      const r = this.rng.next();
      if (r < pTry) {
        const hk = A.onField().find(o => o.slot === 1) || this.pick(A, [0, 1, 2, 3, 4, 5, 6, 7], 'pow');
        this.advance(d + 0.5, T); this.addTime(15);
        return this.tryScored(T, hk!, `Lineout de ${this.nm(jumper)}, se arma el maul... ¡y empuja hasta el try! Apoya ${this.nm(hk)}.`, x0, 'maul', this.y);
      }
      if (r < pTry + 0.13) { this.emit('maul', T, x0, x0, `El maul avanza y ${O.inp.short} lo derrumba ilegalmente.`, 1.2); this.addTime(15); this.concede(O, 1 - T, 'defensa'); return; }
      if (r < pTry + 0.2) { this.emit('maul', T, x0, x0, `${O.inp.short} frena el maul y gana la pelota.`, 1.2); this.poss = 1 - T; this.phase = 'scrum'; this.addTime(15); return; }
      const g = this.rng.range(2, 7); this.advance(Math.min(g, d - 1), T);
      this.emit('maul', T, x0, this.x, `Maul de ${A.inp.short} que gana ${Math.round(g)} m. Sale la pelota.`, 1.2);
      this.phase = 'play'; this.phaseN = 1; this.addTime(15); this.dead = false; return;
    }
    this.emit('lineout', T, x0, x0, `Lineout limpio para ${A.inp.short}, lo gana ${this.nm(jumper)}.`, 1);
    this.phase = 'play'; this.phaseN = 0; this.dead = false;
  }

  scrum() {
    // scrum: al menos a 5 m de la línea de try y a 15 m de touch
    this.x = clamp(this.x, 5, 95);
    const T = this.poss, A = this.s[T], O = this.s[1 - T]; const x0 = this.x;
    this.y = clamp(this.y, 15, 55);
    const pow = A.r.scrum - O.r.scrum;
    this.addTime(35);
    if (this.rng.chance(0.15)) { this.addTime(25); }
    if (this.rng.chance(0.19)) {
      const toA = this.rng.chance(clamp(0.5 + pow / 50, 0.2, 0.8));
      const lose = toA ? O : A; const li = toA ? 1 - T : T;
      if (toA) { this.ts[T].scrW++; } else { this.ts[T].scrL++; this.ts[1 - T].scrW++; }
      this.emit('scrum', toA ? T : 1 - T, x0, x0, `¡Scrum dominante de ${(toA ? A : O).inp.short}! Penal por colapso de ${lose.inp.short}.`, 1.3, { big: Math.abs(pow) > 6 });
      this.concede(lose, li, 'defensa'); return;
    }
    if (!this.rng.chance(clamp(0.92 + pow / 400, 0.8, 0.97))) {
      this.ts[T].scrL++; this.ts[1 - T].scrW++;
      this.emit('scrum', 1 - T, x0, x0, `¡Pelota robada en el scrum! ${O.inp.short} empuja y se queda con ella.`, 1.2);
      this.poss = 1 - T; this.phase = 'play'; this.phaseN = 0; this.dead = false; return;
    }
    this.ts[T].scrW++;
    this.emit('scrum', T, x0, x0, `Scrum ganado por ${A.inp.short}.`, 0.9);
    this.phase = 'play'; this.phaseN = 0; this.dead = false;
  }

  dropout() {
    const T = this.poss; const x0 = this.x;
    this.x = T === 0 ? 0 : 100;
    const g = 35 + this.rng.range(0, 15); this.advance(g, T);
    this.emit('kick', T, T === 0 ? 0 : 100, this.x, `Salida desde el ingoal de ${this.s[T].inp.short}.`, 1.8, { sub: 'dropout', y0: 35, who: 9 });
    this.poss = 1 - T; this.phase = 'play'; this.phaseN = 0; this.addTime(30); this.dead = false;
  }

  tryScored(team: number, scorer: { p: Player; slot: number } | null, text: string, fromX?: number, sub = 'break', fromY?: number, play?: string) {
    this.score[team] += 5; this.ts[team].tries++;
    const st = scorer ? this.st(scorer.p) : null; if (st) { st.tries++; st.pts += 5; }
    // donde apoya: cerca de donde venía la jugada (un quiebre puede abrirse hacia la banda)
    // en un quiebre, si hay espacio el corredor se acerca a los palos antes de apoyar (la defensa a veces se lo impide)
    const k = this.rng.chance(0.55) ? this.rng.range(0.5, 1) : this.rng.range(0, 0.3);
    this.convY = fromY == null ? this.rng.range(5, 65) : sub === 'close' || sub === 'maul' ? clamp(this.y, 4, 66) : clamp(this.y + (35 - this.y) * k + this.rng.range(-3, 3), 3, 67);
    this.y = this.convY; this.x = team === 0 ? 100 : 0;
    const fx = fromX ?? this.x; const run = Math.abs(this.x - fx);
    this.emit('try', team, fx, this.x, text, 1.8 + Math.min(2.4, run / 22), { big: true, pid: scorer?.p.id, who: scorer?.slot, sub, y0: fromY ?? this.y, play });
    this.phase = 'conversion'; this.poss = team; this.dead = true; this.lastScorer = team;
    this.s[1 - team].pens22 = 0;
  }
  conversion() {
    const T = this.poss, sd = this.s[T]; const gk = sd.goalKicker(); const k = gk ? gk.p.a.kck : 60;
    const angle = Math.abs(this.convY - 35) / 30;
    const p = clamp(0.84 + (k - 78) / 100 - angle * 0.42, 0.25, 0.97);
    this.addTime(60);
    if (this.rng.chance(p)) {
      this.score[T] += 2; this.ts[T].conv++; const st = this.st(gk?.p); if (st) { st.conv++; st.pts += 2; }
      this.emit('conv', T, this.x, this.x, `${this.nm(gk)} convierte${angle > 0.6 ? ' desde la banda' : ''}.`, 2.4, { who: gk?.slot });
    } else this.emit('convmiss', T, this.x, this.x, `${this.nm(gk)} falla la conversión.`, 2.2, { who: gk?.slot });
    this.kickoffBy = 1 - T; this.phase = 'kickoff'; this.dead = true;
  }

  // ---------- resumen ----------
  ratings(): Map<number, number> {
    const out = new Map<number, number>();
    this.s.forEach((sd, ti) => {
      const won = this.score[ti] > this.score[1 - ti];
      for (const p of sd.inp.players) {
        const s = this.ps.get(p.id)!; if (s.on < 0) continue;
        let r = 6 + s.tries * 0.8 + s.tkl * 0.04 + s.lb * 0.35 + s.to * 0.35 + (s.conv * 2 + s.pens * 3 + s.dg * 3) * 0.06 + s.car * 0.03 + s.m * 0.006 - s.pc * 0.2 - s.yc * 0.8 - s.rc * 2 - s.mt * 0.1 + (won ? 0.4 : -0.2);
        if (s.mins < 25) r = 6 + (r - 6) * 0.6;
        out.set(p.id, Math.round(clamp(r, 3, 10) * 10) / 10);
      }
    });
    return out;
  }
  mom(): number {
    const r = this.ratings(); let best = -1, bv = -1;
    const winner = this.score[0] >= this.score[1] ? 0 : 1;
    for (const p of this.s[winner].inp.players) { const v = r.get(p.id); if (v != null && v > bv) { bv = v; best = p.id; } }
    return best;
  }
}

export type { Pos };
