// Modo carrera: dirigir una selección además del club.
// La federación tiene su propio presupuesto, infraestructura, programas, juveniles y objetivos.
import { TEAM } from '../data/teams';
import { COMP, isRwcYear } from '../data/competitions';
import type { World } from './world';
import { makePlayer, ovr, fullName } from './players';
import { POSITIONS, ATTRS, type Pos } from './types';

export type NInfra = 'hpc' | 'academy' | 'medical' | 'analysis';
export const NINFRA_NAME: Record<NInfra, string> = {
  hpc: 'Centro de alto rendimiento', academy: 'Academia nacional juvenil', medical: 'Medicina deportiva', analysis: 'Análisis de rendimiento',
};
export const NINFRA_DESC: Record<NInfra, string> = {
  hpc: 'Los jugadores elegibles de hasta 26 años progresan más rápido, juegues donde juegues.',
  academy: 'Más y mejores juveniles cada temporada, que pasan a clubes del país o quedan libres.',
  medical: 'Los jugadores elegibles se recuperan antes de sus lesiones.',
  analysis: 'La selección rinde un poco más en cada test match (mejor preparación de los rivales).',
};
export const NPROGRAMS = {
  u20: { n: 'Selección Sub-20', d: 'Más juveniles por temporada y con más potencial.', cost: 0.15 },
  camps: { n: 'Concentraciones extra', d: 'Más tiempo juntos antes de cada ventana: la selección rinde más en los partidos.', cost: 0.12 },
} as const;
export type NProgram = keyof typeof NPROGRAMS;

export interface NObjective { text: string; kind: 'rank' | 'rwc' | 'qual' | 'pos' | 'budget'; target: number; comp?: string; prio?: 1 | 2 | 3; met?: boolean }
const PRIO_BOARD: Record<number, [number, number]> = { 1: [16, -24], 2: [9, -12], 3: [5, -5] };
export interface NationCareer {
  id: string; budget: number; board: number;
  infra: Record<NInfra, number>; upgrades: { kind: NInfra; weeks: number; total: number }[];
  programs: Record<NProgram, boolean>;
  objectives: NObjective[]; youth: { pid: number; year: number; grant: boolean }[];
  season: Record<string, number>; seasons: { year: number; rank: number; trophies: string[]; board: number; balance: number }[];
  ledger: { year: number; week: number; income: number; expense: number }[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Tamaño de la federación (millones de euros al año): las grandes manejan mucho más que las chicas */
export const fedScale = (id: string) => Math.max(0.6, Math.pow(Math.max(0, TEAM[id].rep - 40), 2) / 110);
const rankOf = (w: World, id: string) => w.rankingList().filter(n => n !== 'ARX').indexOf(id) + 1;

export function newNation(w: World, id: string): NationCareer {
  const lvl = clamp(Math.round((TEAM[id].rep - 40) / 14), 1, 4);
  const n: NationCareer = {
    id, budget: r2(fedScale(id) * 0.3), board: 60,
    infra: { hpc: lvl, academy: lvl, medical: Math.max(1, lvl - 1), analysis: Math.max(1, lvl - 1) }, upgrades: [],
    programs: { u20: false, camps: false }, objectives: [], youth: [], season: {}, seasons: [], ledger: [],
  };
  return n;
}

/** Inicio de temporada: aporte anual, juveniles de la academia y objetivos de la federación */
export function nationNewSeason(w: World, n: NationCareer) {
  const sc = fedScale(n.id);
  const grant = r2(sc * 0.55);
  n.budget = r2(n.budget + grant);
  n.season = { 'World Rugby y sponsors': grant };
  graduates(w, n);
  n.objectives = nationObjectives(w, n);
}

function graduates(w: World, n: NationCareer) {
  const rng = w.rng; const lvl = n.infra.academy; const u20 = n.programs.u20;
  const count = 1 + lvl + (u20 ? 2 : 0);
  const clubs = Object.keys(w.s.clubs).filter(id => !TEAM[id].national && TEAM[id].nat === n.id);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const pos: Pos = rng.pick(POSITIONS);
    // se reparten entre los clubes del país: va al que tiene el plantel más corto (empates al azar)
    const club = clubs.length ? clubs.map(id => ({ id, n: w.s.players.filter(p => p.club === id).length + rng.next() * 0.5 })).sort((a, b) => a.n - b.n)[0].id : null;
    const p = makePlayer(rng, w.s.nextPid++, { nat: n.id, pos, ovr: 46 + lvl * 2.5 + rng.range(-3, 4) + (u20 ? 1.5 : 0), age: 18 + rng.int(2), club });
    p.pot = Math.min(95, Math.max(ovr(p) + 8, Math.round(66 + lvl * 4 + rng.range(0, 10) + (u20 ? 3 : 0) + w.talent(n.id).gen)));
    p.contract = club ? 3 : 0;
    w.s.players.push(p);
    n.youth.push({ pid: p.id, year: w.s.year, grant: false });
    names.push(`${fullName(p)} (${p.pos}${club ? ', ' + TEAM[club].short : ', libre'})`);
  }
  n.youth = n.youth.filter(y => w.s.year - y.year <= 3);
  w.reindex();
  w.news(`🎓 La academia de ${TEAM[n.id].name} gradúa ${count} juveniles: ${names.join(', ')}.`, 'good', n.id);
}

function nationObjectives(w: World, n: NationCareer): NObjective[] {
  const out: NObjective[] = []; const r = rankOf(w, n.id) || 30; const y = w.s.year;
  const t = r <= 3 ? r : r <= 10 ? r - 1 : r - 2;
  const rwc = w.s.comps.find(c => c.id === 'rwc');
  const rwcYear = isRwcYear(y) && !!rwc?.teams.includes(n.id);
  out.push({ text: t === 1 ? 'Terminar la temporada como número 1 del ranking mundial' : `Terminar la temporada en el top ${t} del ranking mundial`, kind: 'rank', target: Math.max(1, t), prio: rwcYear ? 2 : 1 });
  if (rwcYear) {
    const [tg, txt] = r <= 4 ? [3, 'Llegar a semifinales del Mundial'] : r <= 8 ? [2, 'Llegar a cuartos de final del Mundial'] : r <= 16 ? [1, 'Pasar la fase de grupos del Mundial'] : [0, 'Ganar al menos un partido en el Mundial'];
    out.push({ text: txt, kind: 'rwc', target: tg, prio: 1 });
  }
  if (isRwcYear(y + 1) && y + 1 > 2027 && !w.s.rwc.direct.includes(n.id)) out.push({ text: `Clasificar al Mundial ${y + 1}`, kind: 'qual', target: 1, prio: 1 });
  // el torneo más importante que juega en la temporada (Seis Naciones, Rugby Championship, etc.)
  const tour = w.s.comps.filter(c => COMP[c.id]?.national && c.teams.includes(n.id) && c.id !== 'rwc' && !c.id.startsWith('q_') && COMP[c.id].format.kind === 'league' && !c.groups?.length && c.teams.length >= 3)
    .sort((a, b) => COMP[b.id].prize - COMP[a.id].prize)[0];
  if (tour) {
    const rk = tour.teams.slice().sort((a, b) => w.teamStrength(b) - w.teamStrength(a)).indexOf(n.id) + 1;
    const tg = rk <= 1 ? 1 : Math.min(tour.teams.length - 1, rk);
    out.push({ text: tg === 1 ? `Ganar ${COMP[tour.id].name}` : `Terminar entre los ${tg} primeros de ${COMP[tour.id].name}`, kind: 'pos', comp: tour.id, target: tg, prio: 2 });
  }
  out.push({ text: 'Cerrar la temporada con el presupuesto de la federación en positivo', kind: 'budget', target: 0, prio: 3 });
  return out;
}

/** Bonus de rendimiento en los partidos de la selección (análisis + concentraciones) */
export const nationBoost = (n: NationCareer) => (n.infra.analysis - 1) * 0.35 + (n.programs.camps ? 0.6 : 0);

/** Semana: obras, efectos de la infraestructura, ingresos de los test matches y gastos */
export function nationWeek(w: World, n: NationCareer) {
  const rng = w.rng; const sc = fedScale(n.id); const t = TEAM[n.id];
  let inc = 0, exp = 0;
  const add = (k: string, v: number) => { n.season[k] = (n.season[k] || 0) + v; if (v >= 0) inc += v; else exp -= v; };
  // test matches de local esta semana
  for (const f of w.s.comps.flatMap(c => c.fixtures)) {
    if (f.week !== w.s.week || !f.played || (f.home !== n.id && f.away !== n.id)) continue;
    if (f.home === n.id && !f.neutral) { const att = t.cap * Math.min(1, 0.55 + n.board / 300); add('Entradas de test matches', att * 50 / 1e6); }
    add('Derechos de TV', sc * 0.03);
    const won = f.home === n.id ? f.hs! > f.as! : f.as! > f.hs!; const draw = f.hs === f.as;
    const opp = f.home === n.id ? f.away : f.home;
    const exp2 = w.teamStrength(n.id) - w.teamStrength(opp);
    n.board = clamp(n.board + (won ? (exp2 < 0 ? 3 : 1.2) : draw ? 0 : (exp2 > 3 ? -3 : -1.2)), 0, 100);
  }
  // gastos
  const lv = n.infra.hpc + n.infra.academy + n.infra.medical + n.infra.analysis;
  add('Staff e instalaciones', -lv * sc * 0.0009);
  for (const k of Object.keys(NPROGRAMS) as NProgram[]) if (n.programs[k]) add(NPROGRAMS[k].n, -NPROGRAMS[k].cost * sc / 52);
  n.budget = r2(n.budget + inc - exp);
  n.ledger.push({ year: w.s.year, week: w.s.week, income: inc, expense: exp }); if (n.ledger.length > 60) n.ledger.shift();
  // obras
  for (const u of n.upgrades) { u.weeks--; if (u.weeks <= 0) { n.infra[u.kind]++; w.news(`🏗️ La federación terminó la mejora: ${NINFRA_NAME[u.kind]} nivel ${n.infra[u.kind]}.`, 'good', n.id); } }
  n.upgrades = n.upgrades.filter(u => u.weeks > 0);
  // efectos: progreso de los jóvenes elegibles y recuperación de lesiones
  const elig = w.s.players.filter(p => p.nat === n.id);
  const pHpc = 0.012 * n.infra.hpc;
  for (const p of elig) {
    if (p.age <= 26 && ovr(p) < p.pot && rng.chance(pHpc)) { const k = rng.pick(ATTRS); if (p.a[k] < 99) p.a[k]++; }
    if (p.inj > 0 && rng.chance((n.infra.medical - 1) * 0.1)) p.inj = Math.max(0, p.inj - 1);
  }
  if (n.budget < 0) { n.board = clamp(n.board - 1, 0, 100); if (w.s.week % 6 === 0) w.news(`La federación de ${t.name} está en rojo: el presupuesto es negativo.`, 'board', n.id); }
}

export function nationUpgradeCost(n: NationCareer, kind: NInfra) { return r2(({ hpc: 0.35, academy: 0.3, medical: 0.2, analysis: 0.2 }[kind]) * n.infra[kind] * fedScale(n.id)); }
export function nationStartUpgrade(w: World, n: NationCareer, kind: NInfra): string {
  if (n.infra[kind] >= 5) return 'Ya está al máximo.';
  if (n.upgrades.some(u => u.kind === kind)) return 'Esa obra ya está en curso.';
  const cost = nationUpgradeCost(n, kind); if (n.budget < cost) return 'No alcanza el presupuesto.';
  const weeks = 10 + n.infra[kind] * 4;
  n.budget = r2(n.budget - cost); n.season['Obras'] = (n.season['Obras'] || 0) - cost;
  n.upgrades.push({ kind, weeks, total: weeks });
  w.news(`La federación inicia la mejora de ${NINFRA_NAME[kind]} (${weeks} semanas).`, 'board', n.id);
  return '';
}
export const grantCost = (n: NationCareer) => r2(0.08 + fedScale(n.id) * 0.02);
export function giveGrant(w: World, n: NationCareer, pid: number): string {
  const y = n.youth.find(x => x.pid === pid); const p = w.p(pid);
  if (!y || !p) return 'Ese juvenil ya no está.'; if (y.grant) return 'Ya tiene beca.';
  const c = grantCost(n); if (n.budget < c) return 'No alcanza el presupuesto.';
  n.budget = r2(n.budget - c); n.season['Becas'] = (n.season['Becas'] || 0) - c; y.grant = true;
  p.pot = Math.min(97, p.pot + 4);
  return '';
}

/** Fin de temporada: objetivos, títulos y confianza de la federación. Devuelve false si te despiden. */
export function nationSeasonEnd(w: World, n: NationCareer): boolean {
  const trophies: string[] = [];
  for (const cs of w.s.comps) if (cs.champion === n.id) { trophies.push(COMP[cs.id].name); const b = r2(fedScale(n.id) * 0.15); n.budget = r2(n.budget + b); n.season['Premios'] = (n.season['Premios'] || 0) + b; }
  const r = rankOf(w, n.id);
  for (const o of n.objectives) {
    if (o.kind === 'rank') o.met = r > 0 && r <= o.target;
    else if (o.kind === 'budget') o.met = n.budget >= o.target;
    else if (o.kind === 'pos') { const cs = w.s.comps.find(c => c.id === o.comp); if (!cs) continue; const i = w.table(cs).findIndex(x => x.team === n.id) + 1; o.met = cs.champion === n.id || (i > 0 && i <= o.target); }
    else if (o.kind === 'qual') { const fqt = w.s.comps.find(c => c.id === 'q_rep')?.champion; o.met = (w.s.rwc.qualified[w.s.year + 1] || [...w.s.rwc.direct, ...(fqt ? [fqt] : [])]).includes(n.id); }
    else {
      const cs = w.s.comps.find(c => c.id === 'rwc');
      if (!cs) continue;
      const stages = ['Octavos', 'Cuartos', 'Semifinal', 'Final'];
      let reached = 0, wins = 0;
      for (const f of cs.fixtures) if (f.played && (f.home === n.id || f.away === n.id)) {
        const i = stages.indexOf(f.stage); if (i + 1 > reached) reached = i + 1;
        if ((f.home === n.id ? f.hs! > f.as! : f.as! > f.hs!)) wins++;
      }
      o.met = o.target === 0 ? wins > 0 : reached >= o.target || cs.champion === n.id;
    }
    const [up, down] = PRIO_BOARD[o.prio ?? 1];
    n.board = clamp(n.board + (o.met ? up : down), 0, 100);
  }
  if (trophies.length) n.board = clamp(n.board + 10 * trophies.length, 0, 100);
  if (n.budget < 0) n.board = clamp(n.board - 10, 0, 100);
  const balance = r2(Object.values(n.season).reduce((a, b) => a + b, 0));
  n.seasons.push({ year: w.s.year, rank: r, trophies, board: Math.round(n.board), balance });
  if (n.board < 20) { w.news(`La federación de ${TEAM[n.id].name} decidió no seguir contigo como entrenador de la selección.`, 'board', n.id); return false; }
  return true;
}

/** Cuánto cambia la reputación del entrenador por la temporada de la selección (objetivos y títulos) */
export function nationRepDelta(n: NationCareer): number {
  let d = 0;
  for (const o of n.objectives) d += o.met ? [0, 1.6, 0.8, 0.4][o.prio ?? 1] : [0, -1.8, -0.8, -0.3][o.prio ?? 1];
  const last = n.seasons[n.seasons.length - 1];
  if (last) d += last.trophies.length * 1.5;
  return d;
}
