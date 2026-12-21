// Modo manager: finanzas, sponsors, infraestructura, entrenamiento, fichajes, directiva
import { TEAM } from '../data/teams';
import { COMP, COMPS, TRANSFER_WEEKS } from '../data/competitions';
import type { World, CompState } from './world';
import { ovr, value, baseWage, fullName } from './players';
import type { Player, AttrKey, Pos } from './types';
import { newNation, nationNewSeason, nationWeek, nationSeasonEnd, type NationCareer } from './nation';

export type Infra = 'stadium' | 'training' | 'academy' | 'medical';
export const INFRA_NAME: Record<Infra, string> = { stadium: 'Estadio', training: 'Centro de entrenamiento', academy: 'Academia', medical: 'Departamento médico' };
export const INFRA_DESC: Record<Infra, string> = {
  stadium: 'Más capacidad y mejor ambiente: más ingresos por partido.',
  training: 'Los jugadores progresan más rápido.',
  academy: 'Más y mejores juveniles cada temporada.',
  medical: 'Lesiones más cortas y mejor recuperación física.',
};
export interface Sponsor { name: string; base: number; winBonus: number; objBonus: number; years: number; desc: string }
export interface Objective { text: string; comp: string; kind: 'pos' | 'stage'; target: number; met?: boolean }
export interface Offer { pid: number; from: string; fee: number; week: number; max?: number; countered?: boolean }
export interface Training { intensity: 'low' | 'normal' | 'high'; focus: 'general' | 'attack' | 'defense' | 'setpiece' | 'fitness' | 'kicking' }
export interface FinanceLine { year: number; week: number; income: number; expense: number; detail: Record<string, number> }
export interface CareerState {
  team: string; manager: string; startYear: number; training: Training; board: number; ticket: number;
  sponsor: Sponsor | null; sponsorOffers: Sponsor[]; objectives: Objective[]; upgrades: { kind: Infra; weeks: number; total: number }[];
  offers: Offer[]; shortlist: number[]; ledger: FinanceLine[]; season: Record<string, number>; seasons: { year: number; pos: string; trophies: string[]; profit: number; board: number }[];
  fired: boolean; wins: number; losses: number;
  nation?: NationCareer | null; // selección que también dirige (opcional)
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
  w.s.mode = 'career'; w.s.career = c;
  newSeasonCareer(w);
  return c;
}
export function career(w: World): CareerState { return w.s.career as CareerState; }

export function newSeasonCareer(w: World) {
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
  if (c.nation) nationNewSeason(w, c.nation);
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
    out.push({ text: target === 1 ? `Terminar primero en ${COMP[lg].name}` : target <= playoffN ? `Clasificar a los playoffs de ${COMP[lg].name} (top ${target})` : `Terminar en el puesto ${target} o mejor en ${COMP[lg].name}`, comp: lg, kind: 'pos', target });
  }
  const cc = w.s.comps.find(x => x.id === 'cc' && x.teams.includes(team));
  if (cc) {
    const strong = TEAM[team].rep >= 85;
    out.push({ text: strong ? 'Llegar a semifinales de la Champions Cup' : 'Pasar la fase de grupos de la Champions Cup', comp: 'cc', kind: 'stage', target: strong ? 3 : 1 });
  }
  return out;
}

// ---------- semana ----------
export function trainMul(w: World, team: string): number {
  const c = career(w);
  if (!c || team !== c.team) return 1;
  const club = w.s.clubs[team];
  return (c.training.intensity === 'high' ? 1.3 : c.training.intensity === 'low' ? 0.75 : 1) * (1 + (club.infra.training - 3) * 0.12);
}
export function trainFocus(w: World, team: string): AttrKey[] | null {
  const c = career(w); if (!c || team !== c.team) return null;
  return TRAIN_FOCUS[c.training.focus].attrs;
}

export function careerWeek(w: World) {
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
    const cap = t.cap * (0.85 + club.infra.stadium * 0.06);
    const fill = Math.min(1, 0.38 + club.fans / 200 + (c.board - 50) / 400 - (c.ticket - 35) / 120 + (home.stage !== 'R' ? 0.2 : 0));
    const att = Math.round(cap * Math.max(0.2, fill));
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

export function careerSeasonEnd(w: World): { pos: string; trophies: string[]; prize: number; obj: Objective[] } {
  const c = career(w); const club = w.s.clubs[c.team];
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
    c.board = clamp(c.board + (o.met ? 15 : -18), 0, 100);
    if (o.met && c.sponsor?.objBonus && o.kind === 'pos') prize += c.sponsor.objBonus;
  }
  if (trophies.length) c.board = clamp(c.board + 10 * trophies.length, 0, 100);
  if (club.cash < 0) c.board = clamp(c.board - 10, 0, 100);
  club.cash = r2(club.cash + prize);
  const profit = Object.values(c.season).reduce((a, b) => a + (typeof b === 'number' && !isNaN(b) ? b : 0), 0) - (c.season['asistencia'] || 0) - (c.season['partidosLocal'] || 0) + prize;
  c.seasons.push({ year: w.s.year, pos, trophies, profit: r2(profit), board: Math.round(c.board) });
  if (c.nation && !nationSeasonEnd(w, c.nation)) c.nation = null;
  if (c.board < 15) { c.fired = true; w.news('La directiva decidió despedirte. Se terminó tu ciclo en el club.', 'board', c.team); }
  // jugadores del usuario con contrato vencido se van
  for (const p of w.squad(c.team)) if (p.contract <= 0) { p.club = null; w.news(`${fullName(p)} terminó su contrato y se fue del club.`, 'transfer', c.team); }
  w.invalidate();
  return { pos, trophies, prize: r2(prize), obj: c.objectives };
}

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
  if (w.squad(c.team).length >= 46) return { ok: false, msg: 'El plantel está lleno (46). Libera a alguien primero.' };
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
export function myTeams(w: World): string[] { const c = career(w); return c.nation ? [c.team, c.nation.id] : [c.team]; }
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
