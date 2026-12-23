// Modo manager: finanzas, sponsors, infraestructura, entrenamiento, fichajes, directiva
import { TEAM, TEAMS } from '../data/teams';
import { COMP, COMPS, TRANSFER_WEEKS, isRwcYear } from '../data/competitions';
import type { World, CompState } from './world';
import { ovr, value, baseWage, fullName } from './players';
import type { Player, AttrKey, Pos } from './types';
import { newNation, nationNewSeason, nationWeek, nationSeasonEnd, nationRepDelta, type NationCareer } from './nation';

export type Infra = 'stadium' | 'training' | 'academy' | 'medical';
export const INFRA_NAME: Record<Infra, string> = { stadium: 'Estadio', training: 'Centro de entrenamiento', academy: 'Academia', medical: 'Departamento médico' };
export const INFRA_DESC: Record<Infra, string> = {
  stadium: 'Más capacidad y mejor ambiente: más ingresos por partido.',
  training: 'Los jugadores progresan más rápido.',
  academy: 'Más y mejores juveniles cada temporada.',
  medical: 'Lesiones más cortas y mejor recuperación física.',
};
export interface Sponsor { name: string; base: number; winBonus: number; objBonus: number; years: number; desc: string }
/** prioridad: 1 alta, 2 media, 3 baja (pesa distinto en la confianza de la directiva y en tu reputación) */
export type Prio = 1 | 2 | 3;
export const PRIO_NAME: Record<Prio, string> = { 1: 'Alta', 2: 'Media', 3: 'Baja' };
export const PRIO_CLASS: Record<Prio, string> = { 1: 'red', 2: 'gold', 3: '' };
/** cuánto suma o resta en la confianza cumplir o no un objetivo según su prioridad */
export const PRIO_BOARD: Record<Prio, [number, number]> = { 1: [16, -24], 2: [9, -12], 3: [5, -5] };
export interface Objective { text: string; comp: string; kind: 'pos' | 'stage' | 'cash' | 'youth'; target: number; prio?: Prio; met?: boolean }
export interface Vacancy { id: string; until: number }
export interface Offer { pid: number; from: string; fee: number; week: number; max?: number; countered?: boolean }
export interface Training { intensity: 'low' | 'normal' | 'high'; focus: 'general' | 'attack' | 'defense' | 'setpiece' | 'fitness' | 'kicking' }
export interface FinanceLine { year: number; week: number; income: number; expense: number; detail: Record<string, number> }
export interface CareerState {
  team: string; manager: string; startYear: number; training: Training; board: number; ticket: number;
  sponsor: Sponsor | null; sponsorOffers: Sponsor[]; objectives: Objective[]; upgrades: { kind: Infra; weeks: number; total: number }[];
  offers: Offer[]; shortlist: number[]; ledger: FinanceLine[]; season: Record<string, number>; seasons: { year: number; pos: string; trophies: string[]; profit: number; board: number }[];
  fired: boolean; wins: number; losses: number;
  nation?: NationCareer | null; // selección que también dirige (opcional)
  /** reputación como entrenador (define qué clubes y selecciones te quieren contratar) */
  rep?: number;
  /** sin club (despedido o renunció): puede seguir solo con la selección o buscar trabajo */
  clubless?: boolean;
  /** clubes y selecciones sin entrenador */
  vacancies?: Vacancy[];
  /** avisos para mostrar al usuario (despidos a mitad de temporada, etc.) */
  alerts?: string[];
  /** clubes que dirigiste y de los que te fuiste esta temporada (no te vuelven a contratar enseguida) */
  exTeams?: string[];
  /** última temporada ya cerrada (para no evaluarla dos veces) */
  endedYear?: number;
}

export const TRAIN_FOCUS: Record<Training['focus'], { n: string; attrs: AttrKey[] | null }> = {
  general: { n: 'General', attrs: null }, attack: { n: 'Ataque', attrs: ['hnd', 'spd'] }, defense: { n: 'Defensa', attrs: ['tkl', 'brk'] },
  setpiece: { n: 'Formaciones fijas', attrs: ['set', 'pow'] }, fitness: { n: 'Físico', attrs: ['sta', 'spd', 'pow'] }, kicking: { n: 'Pateo', attrs: ['kck'] },
};
const LEAGUE_TV: Record<string, number> = { top14: 4.2, prem: 3.2, urc: 2.4, srp: 2.6, jl1: 5.5, currie: 0.7, sra: 0.5 };
export const SALARY_CAP: Record<string, number> = { top14: 10.7, prem: 7.4 };

export function leagueOf(w: World, team: string): string | null {
  for (const d of COMPS) if (!d.national && d.id !== 'cc' && d.teams.includes(team)) return d.id;
  return null;
}
export const wageBill = (w: World, team: string) => w.squad(team).reduce((a, p) => a + p.wage, 0) / 1000; // M€

const SPONSOR_NAMES = ['Banco Austral', 'Cervecería del Puerto', 'AeroSur', 'Telecom Andina', 'Seguros Atlántico', 'Minera Cordillera', 'Energía Verde', 'Vinos del Valle', 'Naviera Patagonia', 'Autos Cóndor', 'Retail Mundial', 'Café Montaña'];

export function newCareer(w: World, team: string, manager: string, nation: string | null = null): CareerState {
  const c: CareerState = {
    team, manager, startYear: w.s.year, training: { intensity: 'normal', focus: 'general' }, board: 60, ticket: 35,
    sponsor: null, sponsorOffers: [], objectives: [], upgrades: [], offers: [], shortlist: [], ledger: [], season: {}, seasons: [],
    fired: false, wins: 0, losses: 0, nation: null,
  };
  if (nation) c.nation = newNation(w, nation);
  c.rep = Math.max(TEAM[team].rep, nation ? TEAM[nation].rep : 0) - 3;
  w.s.mode = 'career'; w.s.career = c;
  newSeasonCareer(w);
  refreshVacancies(w, true);
  return c;
}
export function career(w: World): CareerState {
  const c = w.s.career as CareerState;
  if (c && c.rep == null) c.rep = Math.max(TEAM[c.team]?.rep ?? 60, c.nation ? TEAM[c.nation.id].rep : 0) - 3; // partidas antiguas
  return c;
}
/** Semana absoluta (para que las vacantes duren a través de las temporadas) */
const absWeek = (w: World) => w.s.year * 52 + w.s.week;
export const repOf = (w: World) => Math.round(career(w).rep ?? 60);
/** Reputación mínima que pide un club o una selección para contratarte */
export const repNeeded = (id: string) => Math.round(TEAM[id].national ? TEAM[id].rep - 2 : TEAM[id].rep - 4);
export const canCoach = (w: World, id: string) => repOf(w) >= repNeeded(id);
/** El usuario no dirige nada: tiene que buscar trabajo */
export const unemployed = (w: World) => { const c = career(w); return !!c.clubless && !c.nation; };

export function newSeasonCareer(w: World) {
  const c = career(w);
  c.exTeams = [];
  if (!c.clubless) clubNewSeason(w);
  if (c.nation) nationNewSeason(w, c.nation);
}
/** Sponsor, objetivos y contadores del club para una temporada (o para un club nuevo a mitad de temporada) */
function clubNewSeason(w: World) {
  const c = career(w); const t = TEAM[c.team]; const rng = w.rng;
  const scale = Math.max(0.5, Math.pow(Math.max(5, t.rep - 50), 2) / 150);
  const names = rng.shuffle(SPONSOR_NAMES.slice());
  c.sponsorOffers = [
    { name: names[0], base: r2(scale * 1.1), winBonus: 0, objBonus: 0, years: 1, desc: 'Monto fijo alto, sin bonos.' },
    { name: names[1], base: r2(scale * 0.7), winBonus: r2(scale * 0.035), objBonus: 0, years: 2, desc: 'Fijo menor + bono por cada victoria.' },
    { name: names[2], base: r2(scale * 0.6), winBonus: 0, objBonus: r2(scale * 0.9), years: 1, desc: 'Fijo menor + bono grande si cumples el objetivo de liga.' },
  ];
  if (c.sponsor && c.sponsor.years > 1) { c.sponsor.years--; } else c.sponsor = null;
  c.season = {}; c.wins = 0; c.losses = 0;
  c.objectives = makeObjectives(w);
}

function makeObjectives(w: World): Objective[] {
  const c = career(w); const team = c.team; const out: Objective[] = [];
  const lg = leagueOf(w, team);
  if (lg) {
    const teams = COMP[lg].teams.slice().sort((a, b) => w.teamStrength(b) - w.teamStrength(a));
    const rank = teams.indexOf(team) + 1;
    const fmt = COMP[lg].format;
    const playoffN = fmt.kind === 'league' ? (fmt.playoff === 'top14' || fmt.playoff === 'qf6' ? 6 : fmt.playoff === 'qf8' ? 8 : fmt.playoff === 'sf' ? 4 : 1) : 4;
    let target = rank <= 2 ? 2 : rank <= playoffN ? playoffN : Math.min(teams.length - 1, rank + 1);
    if (rank === 1) target = 1;
    out.push({ text: target === 1 ? `Terminar primero en ${COMP[lg].name}` : target <= playoffN ? `Clasificar a los playoffs de ${COMP[lg].name} (top ${target})` : `Terminar en el puesto ${target} o mejor en ${COMP[lg].name}`, comp: lg, kind: 'pos', target, prio: 1 });
  }
  const cc = w.s.comps.find(x => x.id === 'cc' && x.teams.includes(team));
  if (cc) {
    const strong = TEAM[team].rep >= 85;
    out.push({ text: strong ? 'Llegar a semifinales de la Champions Cup' : 'Pasar la fase de grupos de la Champions Cup', comp: 'cc', kind: 'stage', target: strong ? 3 : 1, prio: 2 });
  }
  // finanzas: sin deudas, o al menos bajarlas
  const cash = w.s.clubs[team].cash;
  if (cash >= 0) out.push({ text: 'Terminar la temporada sin deudas (caja en positivo)', comp: '', kind: 'cash', target: 0, prio: TEAM[team].rep >= 80 ? 3 : 2 });
  else out.push({ text: `Bajar la deuda a menos de ${(-cash / 2).toFixed(1)} M€`, comp: '', kind: 'cash', target: r2(cash / 2), prio: 2 });
  // cantera: darle minutos a los jóvenes
  const nYouth = TEAM[team].rep >= 85 ? 2 : 3;
  out.push({ text: `Darle minutos a la cantera: ${nYouth} jugadores de 23 años o menos con 5 partidos o más`, comp: '', kind: 'youth', target: nYouth, prio: 3 });
  return out;
}

// ---------- semana ----------
export function trainMul(w: World, team: string): number {
  const c = career(w);
  if (!c || c.clubless || team !== c.team) return 1;
  const club = w.s.clubs[team];
  return (c.training.intensity === 'high' ? 1.3 : c.training.intensity === 'low' ? 0.75 : 1) * (1 + (club.infra.training - 3) * 0.12);
}
export function trainFocus(w: World, team: string): AttrKey[] | null {
  const c = career(w); if (!c || c.clubless || team !== c.team) return null;
  return TRAIN_FOCUS[c.training.focus].attrs;
}

export function careerWeek(w: World) {
  const c = career(w);
  weeklyVacancies(w);
  if (!c.clubless) clubWeek(w);
  else if (c.nation) nationWeek(w, c.nation);
  // a mitad de temporada: si la confianza se derrumba, te despiden sin esperar al final
  if (!c.clubless && w.s.week >= 8 && c.board < 10) fireFromClub(w, 'La directiva perdió la paciencia con los malos resultados y decidió despedirte.');
  if (c.nation && w.s.week >= 8 && c.nation.board < 10) {
    const id = c.nation.id; c.nation = null; w.s.clubs[id].lineup = null;
    c.rep = clamp((c.rep ?? 60) - 5, 20, 99); addVacancy(w, id); (c.exTeams ||= []).push(id);
    note(w, `🚨 La federación de ${TEAM[id].name} te despidió por los malos resultados de la selección.`, id);
  }
}
function note(w: World, text: string, team?: string) { const c = career(w); (c.alerts ||= []).push(text); w.news(text, 'board', team); }
/** Te despiden del club (o renuncias): quedas sin club; si diriges una selección sigues con ella */
function fireFromClub(w: World, text: string, repLoss = 6, alert = true) {
  const c = career(w); if (c.clubless) return;
  const old = c.team;
  c.clubless = true; c.fired = false; c.offers = []; c.upgrades = []; c.shortlist = []; c.sponsor = null;
  w.s.clubs[old].lineup = null;
  c.rep = clamp((c.rep ?? 60) - repLoss, 20, 99);
  addVacancy(w, old); (c.exTeams ||= []).push(old);
  if (alert) note(w, `🚨 ${text} Se terminó tu ciclo en ${TEAM[old].name}.`, old);
  else w.news(text, 'board', old);
}
export function resignClub(w: World) {
  const c = career(w); if (c.clubless) return;
  // renunciar cuando las cosas van mal cuesta poca reputación; dejar un proyecto que funciona, algo más
  fireFromClub(w, `${c.manager} renunció a ${TEAM[c.team].name}.`, c.board < 35 ? 1 : 3, false);
}
export function resignNation(w: World) {
  const c = career(w); if (!c.nation) return;
  const id = c.nation.id; w.s.clubs[id].lineup = null; c.nation = null;
  c.rep = clamp((c.rep ?? 60) - (w.s.week >= 52 ? 0 : 1), 20, 99);
  addVacancy(w, id); (c.exTeams ||= []).push(id);
  w.news(`${c.manager} deja la selección de ${TEAM[id].name}.`, 'board', id);
}

// ---------- vacantes ----------
function addVacancy(w: World, id: string, weeks?: number) {
  const c = career(w); const v = (c.vacancies ||= []);
  if (v.some(x => x.id === id)) return;
  v.push({ id, until: absWeek(w) + (weeks ?? 6 + w.rng.int(20)) });
}
/** Clubes y selecciones que pueden quedar sin entrenador (los que el usuario no dirige) */
function coachable(w: World): string[] {
  const c = career(w); const mine = myTeams(w);
  return TEAMS.filter(t => !t.gone && t.id !== 'ARX' && !mine.includes(t.id) && !(c.exTeams || []).includes(t.id)).map(t => t.id);
}
/** Inicio de carrera o fin de temporada: varios clubes y selecciones cambian de entrenador */
export function refreshVacancies(w: World, seasonal: boolean) {
  const c = career(w); c.vacancies = (c.vacancies || []).filter(v => v.until > absWeek(w));
  if (!seasonal) return;
  for (const id of coachable(w)) {
    const t = TEAM[id];
    let p = t.national ? 0.1 : 0.1;
    // los que terminaron mal en su liga tienen más chances de cambiar
    if (!t.national) {
      const lg = leagueOf(w, id); const cs = lg ? w.s.comps.find(x => x.id === lg) : null;
      if (cs && cs.fixtures.some(f => f.played)) { const tbl = w.table(cs); const i = tbl.findIndex(x => x.team === id); if (i >= tbl.length * 0.66) p += 0.12; }
    } else if (isRwcYear(w.s.year)) p += 0.15; // después del Mundial muchas selecciones cambian de ciclo
    if (w.rng.chance(p)) addVacancy(w, id, 8 + w.rng.int(24));
  }
}
function weeklyVacancies(w: World) {
  const c = career(w); const now = absWeek(w);
  for (const v of (c.vacancies || [])) if (v.until <= now) w.news(`${TEAM[v.id].name} anunció a su nuevo entrenador.`, 'info', v.id);
  c.vacancies = (c.vacancies || []).filter(v => v.until > now);
  for (const id of coachable(w)) if (w.rng.chance(TEAM[id].national ? 0.0015 : 0.003)) {
    addVacancy(w, id); w.news(`${TEAM[id].name} se quedó sin entrenador.`, 'info', id);
  }
}
/** Vacantes, las que te pueden contratar primero */
export function vacancyList(w: World) {
  const c = career(w); const now = absWeek(w);
  return (c.vacancies || []).filter(v => v.until > now && !myTeams(w).includes(v.id) && !(c.exTeams || []).includes(v.id))
    .map(v => ({ id: v.id, need: repNeeded(v.id), ok: canCoach(w, v.id), weeks: v.until - now }))
    .sort((a, b) => Number(b.ok) - Number(a.ok) || TEAM[b.id].rep - TEAM[a.id].rep);
}
/** Asumir un club vacante (a mitad de temporada o al terminarla) */
export function takeClub(w: World, id: string): string {
  const c = career(w);
  if (!canCoach(w, id)) return `${TEAM[id].name} busca un entrenador con más reputación.`;
  if (!c.clubless) { const old = c.team; w.s.clubs[old].lineup = null; addVacancy(w, old); (c.exTeams ||= []).push(old); w.news(`${c.manager} deja ${TEAM[old].name}.`, 'board', old); }
  c.team = id; c.clubless = false; c.fired = false; c.board = 55; c.offers = []; c.upgrades = []; c.shortlist = []; c.sponsor = null;
  c.vacancies = (c.vacancies || []).filter(v => v.id !== id);
  clubNewSeason(w);
  w.news(`${c.manager} es el nuevo entrenador de ${TEAM[id].name}.`, 'board', id);
  return '';
}
/** Asumir una selección vacante (sola o junto con el club) */
export function takeNationJob(w: World, id: string): string {
  const c = career(w);
  if (!canCoach(w, id)) return `La federación de ${TEAM[id].name} busca un entrenador con más reputación.`;
  if (c.nation) resignNation(w);
  c.nation = newNation(w, id); nationNewSeason(w, c.nation);
  c.vacancies = (c.vacancies || []).filter(v => v.id !== id);
  w.news(`${c.manager} es el nuevo entrenador de la selección de ${TEAM[id].name}.`, 'board', id);
  return '';
}

/** Público estimado en un partido de local del club del usuario con ese precio de entrada */
export function attendance(w: World, price: number, knockout = false) {
  const c = career(w); const club = w.s.clubs[c.team]; const t = TEAM[c.team];
  const cap = t.cap * (0.85 + club.infra.stadium * 0.06);
  const fill = Math.min(1, 0.38 + club.fans / 200 + (c.board - 50) / 400 - (price - 35) / 120 + (knockout ? 0.2 : 0));
  return Math.round(cap * Math.max(0.2, fill));
}
/** Recaudación estimada por entradas con ese precio: por partido y en lo que queda de temporada */
export function ticketEstimate(w: World, price: number) {
  const c = career(w); const t = TEAM[c.team];
  const cap = Math.round(t.cap * (0.85 + w.s.clubs[c.team].infra.stadium * 0.06));
  const att = attendance(w, price);
  const left = w.s.comps.flatMap(x => x.fixtures).filter(f => f.home === c.team && !f.neutral && !f.played && f.week >= w.s.week).length;
  return { att, cap, perMatch: att * price / 1e6, left, season: att * price / 1e6 * left };
}

function clubWeek(w: World) {
  const c = career(w); const club = w.s.clubs[c.team]; const t = TEAM[c.team];
  const detail: Record<string, number> = {};
  // ingresos
  const lg = leagueOf(w, c.team);
  detail['Derechos de TV'] = (LEAGUE_TV[lg || ''] || 1) / 52;
  if (c.sponsor) detail['Sponsor'] = c.sponsor.base / 52;
  detail['Merchandising'] = (club.fans * t.rep) / 52 / 2500;
  // partido de local esta semana
  const home = w.s.comps.flatMap(x => x.fixtures).find(f => f.week === w.s.week && f.played && f.home === c.team && !f.neutral);
  if (home) {
    const att = attendance(w, c.ticket, home.stage !== 'R');
    detail['Entradas'] = att * c.ticket / 1e6;
    c.season['asistencia'] = (c.season['asistencia'] || 0) + att;
    c.season['partidosLocal'] = (c.season['partidosLocal'] || 0) + 1;
  }
  // bono por victoria
  const mine = w.s.comps.flatMap(x => x.fixtures).filter(f => f.week === w.s.week && f.played && (f.home === c.team || f.away === c.team));
  for (const f of mine) {
    const won = (f.home === c.team ? f.hs! > f.as! : f.as! > f.hs!);
    const draw = f.hs === f.as;
    if (won) { c.wins++; if (c.sponsor?.winBonus) detail['Bono sponsor'] = (detail['Bono sponsor'] || 0) + c.sponsor.winBonus; }
    else if (!draw) c.losses++;
    // la directiva reacciona según lo esperado
    const opp = f.home === c.team ? f.away : f.home;
    const exp = w.teamStrength(c.team) - w.teamStrength(opp);
    const delta = won ? (exp < 0 ? 3 : 1.5) : draw ? 0 : (exp > 3 ? -3.5 : -1.5);
    c.board = clamp(c.board + delta, 0, 100);
    club.fans = clamp(club.fans + (won ? 0.4 : draw ? 0 : -0.3), 10, 100);
  }
  // gastos
  detail['Sueldos'] = -wageBill(w, c.team) / 52;
  // los clubes chicos (amateur) gastan mucho menos en mantención y staff que los profesionales
  const size = Math.min(1, Math.max(0.05, Math.pow((TEAM[c.team].rep - 35) / 40, 2)));
  detail['Mantención y staff'] = -(club.infra.stadium + club.infra.training + club.infra.academy + club.infra.medical) * 0.018 * size;
  let inc = 0, exp = 0;
  for (const k in detail) { if (detail[k] >= 0) inc += detail[k]; else exp -= detail[k]; c.season[k] = (c.season[k] || 0) + detail[k]; }
  club.cash = r2(club.cash + inc - exp);
  c.ledger.push({ year: w.s.year, week: w.s.week, income: inc, expense: exp, detail });
  if (c.ledger.length > 60) c.ledger.shift();
  // obras
  for (const u of c.upgrades) {
    u.weeks--;
    if (u.weeks <= 0) { club.infra[u.kind]++; w.news(`Terminó la mejora: ${INFRA_NAME[u.kind]} nivel ${club.infra[u.kind]}.`, 'good', c.team); }
  }
  c.upgrades = c.upgrades.filter(u => u.weeks > 0);
  // ofertas por tus jugadores
  c.offers = c.offers.filter(o => w.s.week - o.week < 3 && w.p(o.pid)?.club === c.team);
  if (TRANSFER_WEEKS(w.s.week) && w.rng.chance(0.3)) {
    const sq = w.squad(c.team).filter(p => value(p) > 0.15);
    if (sq.length) {
      const p = w.rng.pick(sq);
      const buyers = Object.keys(w.s.clubs).filter(id => !TEAM[id].national && id !== c.team && TEAM[id].rep >= TEAM[c.team].rep - 8);
      if (buyers.length) {
        const from = w.rng.pick(buyers);
        const fee = r2(value(p) * (0.8 + w.rng.next() * 0.6));
        c.offers.push({ pid: p.id, from, fee, week: w.s.week });
        w.news(`${TEAM[from].name} ofrece ${fee.toFixed(2)} M€ por ${fullName(p)}.`, 'transfer', c.team);
      }
    }
  }
  // deudas
  if (club.cash < -2) { c.board = clamp(c.board - 1.5, 0, 100); if (w.s.week % 4 === 0) w.news('La directiva está preocupada por las deudas del club.', 'board', c.team); }
  if (c.nation) nationWeek(w, c.nation);
}

export function careerSeasonEnd(w: World): { pos: string; trophies: string[]; prize: number; obj: Objective[]; nat: { id: string; obj: import('./nation').NObjective[]; kept: boolean } | null; rep: [number, number] } {
  const c = career(w); const rep0 = repOf(w); c.endedYear = w.s.year;
  let nat: { id: string; obj: import('./nation').NObjective[]; kept: boolean } | null = null;
  if (c.nation) {
    const n = c.nation; const kept = nationSeasonEnd(w, n);
    c.rep = clamp((c.rep ?? 60) + nationRepDelta(n), 20, 99);
    nat = { id: n.id, obj: n.objectives, kept };
    if (!kept) { c.nation = null; w.s.clubs[n.id].lineup = null; c.rep = clamp(c.rep - 5, 20, 99); addVacancy(w, n.id); (c.exTeams ||= []).push(n.id); }
  }
  if (c.clubless) {
    refreshVacancies(w, true);
    return { pos: '—', trophies: [], prize: 0, obj: [], nat, rep: [rep0, repOf(w)] };
  }
  const club = w.s.clubs[c.team];
  const trophies: string[] = []; let prize = 0;
  for (const cs of w.s.comps) {
    if (!cs.teams.includes(c.team)) continue;
    const def = COMP[cs.id];
    if (cs.champion === c.team) { trophies.push(def.name); prize += def.prize; }
    else if (cs.runnerUp === c.team) prize += def.prize * 0.4;
  }
  // objetivos
  let pos = '—';
  for (const o of c.objectives) {
    const cs = w.s.comps.find(x => x.id === o.comp); if (!cs) continue;
    if (o.kind === 'pos') {
      const t = w.table(cs).findIndex(s => s.team === c.team) + 1; pos = `${t}° en ${COMP[o.comp].short}`;
      o.met = t <= o.target || cs.champion === c.team;
    } else {
      const stages = ['Octavos', 'Cuartos', 'Semifinal', 'Final'];
      let reached = 0;
      cs.fixtures.forEach(f => { if (f.home === c.team || f.away === c.team) { const i = stages.indexOf(f.stage); if (i + 1 > reached) reached = i + 1; } });
      o.met = reached >= o.target || cs.champion === c.team;
    }
  }
  for (const o of c.objectives) {
    if (o.kind === 'cash') o.met = club.cash + prize >= o.target;
    if (o.kind === 'youth') o.met = w.squad(c.team).filter(p => p.age <= 23 && p.st.apps >= 5).length >= o.target;
    const [up, down] = PRIO_BOARD[o.prio ?? 1];
    c.board = clamp(c.board + (o.met ? up : down), 0, 100);
    // reputación: cumplir lo importante suma, fallar resta
    c.rep = clamp((c.rep ?? 60) + (o.met ? [0, 1.6, 0.8, 0.4][o.prio ?? 1] : [0, -1.8, -0.8, -0.3][o.prio ?? 1]), 20, 99);
    if (o.met && c.sponsor?.objBonus && o.kind === 'pos') prize += c.sponsor.objBonus;
  }
  // títulos: suman reputación según la importancia del torneo
  for (const cs of w.s.comps) if (cs.champion === c.team) c.rep = clamp((c.rep ?? 60) + 0.8 + COMP[cs.id].prize * 0.5, 20, 99);
  if (trophies.length) c.board = clamp(c.board + 10 * trophies.length, 0, 100);
  if (club.cash < 0) c.board = clamp(c.board - 10, 0, 100);
  club.cash = r2(club.cash + prize);
  const profit = Object.values(c.season).reduce((a, b) => a + (typeof b === 'number' && !isNaN(b) ? b : 0), 0) - (c.season['asistencia'] || 0) - (c.season['partidosLocal'] || 0) + prize;
  c.seasons.push({ year: w.s.year, pos, trophies, profit: r2(profit), board: Math.round(c.board) });
  if (c.board < 20) { c.fired = true; w.news('La directiva decidió despedirte. Se terminó tu ciclo en el club.', 'board', c.team); }
  // jugadores del usuario con contrato vencido se van
  for (const p of w.squad(c.team)) if (p.contract <= 0) { p.club = null; w.news(`${fullName(p)} terminó su contrato y se fue del club.`, 'transfer', c.team); }
  w.invalidate();
  if (c.fired) fireFromClub(w, 'La directiva decidió no renovarte tras una temporada por debajo de lo esperado.');
  c.alerts = []; // el resumen de la temporada ya lo cuenta
  refreshVacancies(w, true);
  return { pos, trophies, prize: r2(prize), obj: c.objectives, nat, rep: [rep0, repOf(w)] };
}
/** Fin de temporada sin dirigir a nadie (buscando trabajo) */
export function idleSeasonEnd(w: World) { refreshVacancies(w, true); }

// ---------- fichajes ----------
export function canTrade(w: World) { return TRANSFER_WEEKS(w.s.week); }
export function askingFee(w: World, p: Player): number {
  if (!p.club) return 0;
  const sq = w.lineupFor(p.club); const key = sq.slice(0, 23).some(x => x.id === p.id);
  return r2(value(p) * (key ? 1.6 : 1.15) * (p.contract <= 1 ? 0.7 : 1));
}
export function wageDemand(w: World, p: Player): number {
  const c = career(w); const rep = TEAM[c.team].rep;
  return Math.round(baseWage(p) * (1.05 + Math.max(0, ovr(p) - rep) / 35));
}
export function tryBuy(w: World, pid: number, fee: number, wage: number, years: number): { ok: boolean; msg: string } {
  const c = career(w); const p = w.p(pid); const club = w.s.clubs[c.team];
  if (!p) return { ok: false, msg: 'Jugador no encontrado.' };
  if (p.club === c.team) return { ok: false, msg: 'Ya es tuyo.' };
  if (p.club && !canTrade(w)) return { ok: false, msg: 'El libro de pases está cerrado. Solo puedes fichar agentes libres.' };
  if (w.squad(c.team).length >= 60) return { ok: false, msg: 'El plantel está lleno (60 jugadores). Libera a alguien primero.' };
  if (fee > club.cash + 3) return { ok: false, msg: 'No te alcanza la caja (puedes endeudarte hasta 3 M€).' };
  const lg = leagueOf(w, c.team); const cap = lg ? SALARY_CAP[lg] : undefined;
  if (cap && wageBill(w, c.team) + wage / 1000 > cap) return { ok: false, msg: `Superarías el tope salarial de ${cap} M€.` };
  const ask = askingFee(w, p);
  if (p.club && fee < ask) {
    const close = fee >= ask * 0.85;
    return { ok: false, msg: close ? `${TEAM[p.club].name} pide un poco más. Prueba con ${ask.toFixed(2)} M€.` : `${TEAM[p.club].name} rechaza la oferta.` };
  }
  const demand = wageDemand(w, p);
  if (wage < demand) return { ok: false, msg: `${fullName(p)} quiere al menos ${demand} mil €/año.` };
  // un jugador muy superior al nivel del club no quiere ir (o pide bastante más)
  const gap = ovr(p) - w.teamStrength(c.team);
  if (gap > 16) return { ok: false, msg: `${fullName(p)} no quiere ir: el nivel de ${TEAM[c.team].name} está muy por debajo del suyo.` };
  if (gap > 8) { const need = Math.round(demand * (1 + (gap - 8) * 0.12)); if (wage < need) return { ok: false, msg: `${fullName(p)} duda por el nivel del club: para convencerlo pide al menos ${need} mil €/año.` }; }
  if (p.club) { const seller = w.s.clubs[p.club]; if (seller) seller.cash = r2(seller.cash + fee); }
  club.cash = r2(club.cash - fee);
  const from = p.club ? TEAM[p.club].name : 'agente libre';
  p.club = c.team; p.wage = wage; p.contract = years; p.form = 0;
  w.invalidate();
  if (club.lineup) club.lineup = null;
  w.news(`✍️ Fichaste a ${fullName(p)} (${from}) por ${fee.toFixed(2)} M€ y ${wage} mil €/año.`, 'transfer', c.team);
  // el club vendedor se rearma
  return { ok: true, msg: `¡${fullName(p)} es nuevo jugador del club!` };
}
export function acceptOffer(w: World, o: Offer) {
  const c = career(w); const p = w.p(o.pid); if (!p || p.club !== c.team) return;
  const club = w.s.clubs[c.team]; club.cash = r2(club.cash + o.fee);
  const buyer = w.s.clubs[o.from]; if (buyer) buyer.cash = r2(buyer.cash - o.fee);
  p.club = o.from; p.contract = 2 + w.rng.int(3); p.wage = baseWage(p);
  c.offers = c.offers.filter(x => x !== o); if (club.lineup) club.lineup = null;
  w.invalidate();
  w.news(`💸 Vendiste a ${fullName(p)} a ${TEAM[o.from].name} por ${o.fee.toFixed(2)} M€.`, 'transfer', c.team);
}
/** Contraoferta a una oferta recibida: el club comprador acepta, mejora su oferta o se retira */
export function counterOffer(w: World, o: Offer, price: number): string {
  const c = career(w); const p = w.p(o.pid); if (!p || p.club !== c.team) return 'Ese jugador ya no está.';
  if (o.countered) return 'Ya hiciste una contraoferta por este jugador.';
  o.max = o.max ?? r2(Math.min(value(p) * 1.6, o.fee * (1.08 + w.rng.next() * 0.3)));
  o.countered = true;
  if (price <= o.fee) { acceptOffer(w, o); return `Vendido por ${o.fee.toFixed(2)} M€.`; }
  if (price <= o.max) { o.fee = r2(price); acceptOffer(w, o); return `${TEAM[o.from].name} aceptó: vendiste a ${fullName(p)} por ${o.fee.toFixed(2)} M€.`; }
  if (price <= o.max * 1.2) { o.fee = o.max; return `${TEAM[o.from].name} no llega a eso, pero sube su oferta a ${o.fee.toFixed(2)} M€. Puedes aceptarla o rechazarla.`; }
  c.offers = c.offers.filter(x => x !== o);
  w.news(`${TEAM[o.from].name} se retiró de la negociación por ${fullName(p)}.`, 'transfer', c.team);
  return `${TEAM[o.from].name} considera excesivo el precio y se retira.`;
}
export function releasePlayer(w: World, pid: number): string {
  const c = career(w); const p = w.p(pid); const club = w.s.clubs[c.team];
  if (!p || p.club !== c.team) return '';
  if (w.squad(c.team).length <= 28) return 'No puedes quedar con menos de 28 jugadores.';
  const cost = r2(p.wage / 1000 * Math.max(0, p.contract) * 0.5);
  club.cash = r2(club.cash - cost); p.club = null; p.contract = 0;
  if (club.lineup) club.lineup = null;
  w.invalidate();
  w.news(`Liberaste a ${fullName(p)} (indemnización ${cost.toFixed(2)} M€).`, 'transfer', c.team);
  return '';
}
export function renewCost(w: World, p: Player) { return Math.round(baseWage(p) * (1.1 + Math.max(0, (p.form) / 50))); }
export function renew(w: World, pid: number, years: number) {
  const p = w.p(pid); p.wage = renewCost(w, p); p.contract = years;
  w.news(`Renovaste a ${fullName(p)} por ${years} temporada${years > 1 ? 's' : ''} (${p.wage} mil €/año).`, 'transfer', p.club || undefined);
}
export function upgradeCost(w: World, kind: Infra): number { const l = w.s.clubs[career(w).team].infra[kind]; return r2((kind === 'stadium' ? 3 : 1.6) * l); }
export function startUpgrade(w: World, kind: Infra): string {
  const c = career(w); const club = w.s.clubs[c.team];
  if (club.infra[kind] >= 5) return 'Ya está al máximo.';
  if (c.upgrades.some(u => u.kind === kind)) return 'Ya hay una obra en curso.';
  const cost = upgradeCost(w, kind); if (club.cash < cost) return 'No alcanza la caja.';
  club.cash = r2(club.cash - cost);
  const weeks = kind === 'stadium' ? 20 : 10;
  c.upgrades.push({ kind, weeks, total: weeks });
  w.news(`Comenzó la obra: ${INFRA_NAME[kind]} (${cost.toFixed(1)} M€, ${weeks} semanas).`, 'info', c.team);
  return '';
}

export function marketSearch(w: World, f: { pos?: Pos | ''; maxFee?: number; free?: boolean; text?: string; minOvr?: number }): Player[] {
  const c = career(w);
  return w.s.players.filter(p => p.club !== c.team && !TEAM[p.club || '']?.national &&
    (!f.pos || p.pos === f.pos) && (!f.free || !p.club) && (!f.minOvr || ovr(p) >= f.minOvr) &&
    (f.maxFee == null || askingFee(w, p) <= f.maxFee) &&
    (!f.text || `${p.fn} ${p.ln}`.toLowerCase().includes(f.text.toLowerCase())))
    .sort((a, b) => ovr(b) - ovr(a)).slice(0, 80);
}

/** Equipos que dirige el usuario: el club y, si tiene, la selección */
export function myTeams(w: World): string[] { const c = career(w); const t = c.clubless ? [] : [c.team]; return c.nation ? [...t, c.nation.id] : t; }
export function isMine(w: World, f: { home: string; away: string }) { const t = myTeams(w); return t.includes(f.home) || t.includes(f.away); }
/** El equipo del usuario en ese partido */
export function mySide(w: World, f: { home: string; away: string }) { const t = myTeams(w); return t.includes(f.home) ? f.home : f.away; }
export function myFixtures(w: World, team?: string) {
  const out: { comp: CompState; f: import('./types').Fixture }[] = [];
  const teams = team ? [team] : myTeams(w);
  for (const cs of w.s.comps) for (const f of cs.fixtures) if (teams.includes(f.home) || teams.includes(f.away)) out.push({ comp: cs, f });
  return out.sort((a, b) => a.f.week - b.f.week);
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
