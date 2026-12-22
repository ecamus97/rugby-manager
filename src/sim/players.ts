// Jugadores: nivel por puesto, generación, valor, sueldo y evolución
import { ATTRS, type Attrs, type AttrKey, type Player, type Pos } from './types';
import type { RNG } from './rng';
import { namePool } from '../data/names';

export const WEIGHTS: Record<Pos, Partial<Record<AttrKey, number>>> = {
  P: { pow: 0.3, set: 0.3, brk: 0.15, tkl: 0.1, sta: 0.1, hnd: 0.05 },
  H: { set: 0.3, pow: 0.2, brk: 0.15, tkl: 0.1, hnd: 0.1, sta: 0.1, spd: 0.05 },
  L: { set: 0.3, pow: 0.25, tkl: 0.15, sta: 0.15, brk: 0.1, hnd: 0.05 },
  F: { brk: 0.3, tkl: 0.25, sta: 0.15, pow: 0.15, spd: 0.1, hnd: 0.05 },
  N: { pow: 0.25, brk: 0.2, tkl: 0.15, hnd: 0.15, sta: 0.15, spd: 0.1 },
  SH: { hnd: 0.35, kck: 0.2, spd: 0.15, tkl: 0.1, sta: 0.1, brk: 0.1 },
  FH: { kck: 0.35, hnd: 0.3, spd: 0.1, tkl: 0.1, sta: 0.1, dis: 0.05 },
  C: { tkl: 0.25, hnd: 0.2, pow: 0.2, spd: 0.2, sta: 0.1, brk: 0.05 },
  W: { spd: 0.45, hnd: 0.2, pow: 0.1, tkl: 0.1, sta: 0.1, kck: 0.05 },
  FB: { spd: 0.3, kck: 0.2, hnd: 0.2, tkl: 0.15, sta: 0.1, dis: 0.05 },
};
// Puestos que puede cubrir (penalización por jugar fuera de puesto)
export const COVER: Record<Pos, Pos[]> = {
  P: [], H: [], L: ['F'], F: ['N', 'L'], N: ['F'], SH: [], FH: ['FB', 'C'], C: ['W', 'FB'], W: ['FB', 'C'], FB: ['W', 'FH'],
};

export function ovrAt(p: Player, pos: Pos = p.pos): number {
  const w = WEIGHTS[pos]; let s = 0;
  for (const k of ATTRS) s += (w[k] || 0) * p.a[k];
  let v = s;
  if (pos !== p.pos) v -= COVER[p.pos].includes(pos) ? 6 : 18;
  return Math.round(v);
}
export const ovr = (p: Player) => ovrAt(p, p.pos);

/** Nivel "en cancha" hoy: con forma, cansancio y lesiones */
export function matchOvr(p: Player, pos: Pos = p.pos): number {
  return ovrAt(p, pos) + p.form * 0.4 - Math.max(0, 80 - p.fit) * 0.15;
}

export function makeAttrs(rng: RNG, pos: Pos, target: number): Attrs {
  const w = WEIGHTS[pos]; const a = {} as Attrs;
  for (const k of ATTRS) {
    const wk = w[k] || 0;
    if (wk >= 0.15) a[k] = target + rng.range(-5, 6);
    else if (wk > 0) a[k] = target + rng.range(-12, 2);
    else a[k] = target - 25 + rng.range(-12, 14);
    if (k === 'dis') a[k] = 50 + rng.range(-15, 35);
    if (k === 'sta') a[k] = target - 4 + rng.range(-8, 10);
  }
  // corregir para que el nivel calce con el objetivo
  for (let it = 0; it < 4; it++) {
    let s = 0; for (const k of ATTRS) s += (w[k] || 0) * a[k];
    const d = target - s; for (const k of ATTRS) if (w[k]) a[k] += d;
  }
  for (const k of ATTRS) a[k] = Math.max(20, Math.min(99, Math.round(a[k])));
  return a;
}

const emptyStats = () => ({ apps: 0, tries: 0, pts: 0, tkl: 0, yc: 0, rc: 0, mom: 0, mins: 0 });

export function makePlayer(rng: RNG, id: number, o: { nat: string; pos: Pos; ovr: number; age?: number; club: string | null; fn?: string; ln?: string; real?: boolean }): Player {
  const pool = namePool(o.nat);
  const age = o.age ?? Math.round(Math.max(18, Math.min(35, 25 + rng.range(-6, 8))));
  const a = makeAttrs(rng, o.pos, o.ovr);
  const potBonus = age < 22 ? rng.range(4, 14) : age < 25 ? rng.range(1, 7) : age < 28 ? rng.range(0, 3) : 0;
  const p: Player = {
    id, fn: o.fn ?? rng.pick(pool.f), ln: o.ln ?? rng.pick(pool.l), nat: o.nat, pos: o.pos, age, a,
    pot: Math.min(97, Math.round(o.ovr + potBonus)), real: !!o.real, club: o.club,
    wage: 0, contract: 1 + rng.int(4), form: 0, fit: 100, inj: 0, injName: '', susp: 0, caps: 0,
    st: emptyStats(), car: { apps: 0, tries: 0, pts: 0 },
  };
  p.wage = baseWage(p);
  return p;
}
export function resetSeasonStats(p: Player) { p.st = emptyStats(); p.cs = {}; }

export function baseWage(p: Player): number { // miles de euros al año
  const o = ovr(p);
  return Math.round(20 * Math.exp((o - 60) * 0.1) * (p.age > 32 ? 0.8 : 1));
}
export function value(p: Player): number { // millones de euros
  const o = ovr(p);
  const ageF = p.age <= 23 ? 1.3 : p.age <= 27 ? 1.15 : p.age <= 30 ? 1 : p.age <= 32 ? 0.65 : 0.35;
  const potF = 1 + Math.max(0, p.pot - o) * 0.03;
  return Math.max(0.01, Math.round(Math.pow(Math.max(0, o - 52) / 10, 2.6) * 0.07 * ageF * potF * 100) / 100);
}

/** Evolución semanal: los jóvenes mejoran hacia su potencial según entrenamiento; los veteranos decaen. */
export function weeklyDevelopment(rng: RNG, p: Player, trainMul: number, focus: AttrKey[] | null) {
  const o = ovr(p);
  let delta = 0;
  // crecimiento anual aproximado hacia el potencial: ~3,5 puntos hasta los 21, ~2,5 hasta los 24, ~1,2 hasta los 27
  // (se frena al acercarse al techo)
  const gap = p.pot - o;
  if (gap > 0) {
    const base = p.age <= 21 ? 0.36 : p.age <= 24 ? 0.25 : p.age <= 27 ? 0.12 : 0;
    delta = base * Math.min(1, 0.25 + gap / 6) * trainMul;
  }
  if (!delta && p.age >= 31) delta = -0.03 * (p.age - 29) * 0.5;
  if (!delta) return;
  const w = WEIGHTS[p.pos];
  const keys = focus && delta > 0 ? focus : (Object.keys(w) as AttrKey[]);
  for (const k of keys) {
    if (rng.chance(0.5)) p.a[k] = Math.max(20, Math.min(99, p.a[k] + delta * (1 + rng.next())));
  }
}

export function fullName(p: Player) { return `${p.fn} ${p.ln}`; }
export function shortName(p: Player) { return `${p.fn[0]}. ${p.ln}`; }
