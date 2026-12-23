// Mundo: jugadores, clubes, competencias, calendario y temporadas
import { TEAMS, TEAM, type TeamDef } from '../data/teams';
import { nationBoost } from './nation';
import { COMPS, COMP, SEASON_WEEKS, TRANSFER_WEEKS, EUROPE, REGION, QUAL_ZONE, BASE_SLOTS, RWC2027_POOLS, RWC_HOSTS, isRwcYear, registerCustom, type CompDef, type CustomDef } from '../data/competitions';
import { REAL_PLAYERS_RAW } from '../data/realPlayers';
import { CLUB_NAT_MIX, BROKEN_SURNAMES, namePool } from '../data/names';
import { RNG } from './rng';
import { makePlayer, ovr, matchOvr, ovrAt, resetSeasonStats, weeklyDevelopment, baseWage, WEIGHTS } from './players';
import { Match, type SideInput } from './engine';
import {
  type Player, type Pos, type Fixture, type Standing, type Tactics, POSITIONS, SLOT_POS, DEFAULT_TACTICS, FORWARDS, type AttrKey, ATTRS,
} from './types';

export const SQUAD_TEMPLATE: Record<Pos, number> = { P: 7, H: 3, L: 5, F: 5, N: 2, SH: 3, FH: 2, C: 4, W: 4, FB: 2 };

export interface ClubState {
  id: string; tactics: Tactics; lineup: number[] | null; cash: number; rep: number;
  infra: { stadium: number; training: number; academy: number; medical: number };
  fans: number; sponsor: string | null;
}
export interface CompState {
  id: string; year: number; teams: string[]; fixtures: Fixture[]; groups: { name: string; teams: string[] }[];
  weeks: number[]; regRounds: number; seeds: Record<string, number>; champion: string | null; runnerUp: string | null;
}
export interface News { year: number; week: number; text: string; kind: 'info' | 'good' | 'bad' | 'transfer' | 'board'; team?: string }
export interface HistoryEntry { year: number; comp: string; champion: string; runnerUp: string | null }
export interface WorldState {
  v: number; seed: number; rng: number; year: number; week: number;
  players: Player[]; nextPid: number; nextFid: number;
  clubs: Record<string, ClubState>; comps: CompState[]; history: HistoryEntry[]; news: News[];
  callups: Record<string, number[]>; mode: 'career' | 'free'; career: any; freeComp: string | null;
  leagueTeams?: Record<string, string[]>; // ligas con ascenso y descenso: equipos de la temporada
  customs: CustomDef[]; customComps: CompState[];
  ranking: Record<string, number>;
  /** camadas por país: gen = calidad de la generación actual (va y viene), trend = mejora de largo plazo */
  talent?: Record<string, { gen: number; trend: number }>;
  rwc: { auto: Record<number, string[]>; qualified: Record<number, string[]>; direct: string[]; rep: string[]; slots?: Record<string, number>; path?: { ps: string[]; aa: string[]; fqt: string[] } };
}

export class World {
  s: WorldState; rng: RNG;
  pmap = new Map<number, Player>();
  private squadCache = new Map<string, Player[]>();
  onNews: ((n: News) => void) | null = null;

  constructor(s: WorldState) {
    this.s = s; this.rng = new RNG(1); this.rng.s = s.rng;
    s.customs = s.customs || []; s.customComps = s.customComps || [];
    for (const c of s.customs) registerCustom(c);
    for (const p of s.players) {
      if (!p.real && BROKEN_SURNAMES.has(p.ln)) { const pool = namePool(p.nat).l; p.ln = pool[p.id % pool.length]; }
      if (!p.cs) p.cs = {};
    }
    if (!s.ranking) s.ranking = initialRanking();
    if (!s.rwc) s.rwc = { auto: {}, qualified: {}, direct: [], rep: [] };
    for (const t of TEAMS) if (t.national && t.id !== 'ARX') {
      if (!s.players.some(p => p.nat === t.id)) fillNation(s, this.rng, t);
      if (s.ranking[t.id] == null) s.ranking[t.id] = rankPoints(t);
    }
    for (const t of TEAMS) if (!s.clubs[t.id]) s.clubs[t.id] = makeClubState(s, t);
    if (!s.players.some(p => p.club === 'cap')) { fillClubSquad(s, this.rng, TEAM['cap']); s.clubs['cap'] = makeClubState(s, TEAM['cap']); }
    // clubes nuevos (por ejemplo las ligas amateur): plantel ficticio y, si la temporada no empezó, su torneo
    for (const t of TEAMS) if (!t.national && !t.gone && !s.players.some(p => p.club === t.id)) { fillClubSquad(s, this.rng, t); s.clubs[t.id] = makeClubState(s, t); }
    if (s.week === 0) for (const def of COMPS) if (['urba', 'arusa', 'arusa2'].includes(def.id) && !s.comps.some(c => c.id === def.id)) { const c = this.makeComp(def, s.year); if (c) s.comps.push(c); }
    for (const c of s.comps) if (c.id === 'nc' && !c.groups.length) {
      c.groups = [{ name: 'Grupo Norte', teams: c.teams.filter(t => EUROPE.has(t)) }, { name: 'Grupo Sur', teams: c.teams.filter(t => !EUROPE.has(t)) }];
    }
    this.reindex();
    // partidas antiguas: selecciones que se habían quedado sin jugadores
    this.ensureNationPools();
  }
  allComps(): CompState[] { return [...this.s.comps, ...this.s.customComps]; }
  createCustom(def: CustomDef): CompState {
    const d = registerCustom(def); this.s.customs.push(def);
    const seeded = def.teams.slice().sort((a, b) => this.teamStrength(b) - this.teamStrength(a));
    const c = this.makeComp(d, this.s.year, def.kind === 'cup' ? seeded : def.teams)!;
    if (def.kind === 'cup') seeded.forEach((t, i) => c.seeds[t] = i + 1);
    this.s.customComps.push(c);
    return c;
  }
  /** Torneo personalizado: juega la siguiente fecha */
  playCustomRound(c: CompState): boolean {
    const next = c.weeks.find(wk => { this.ensureStage(c, wk); const fs = c.fixtures.filter(f => f.week === wk); return fs.length > 0 && fs.some(f => !f.played); });
    if (next == null) { this.checkChampion(c); return false; }
    const saved = this.s.callups; this.s.callups = {};
    for (const f of c.fixtures) if (f.week === next && !f.played) this.playFixture(c, f);
    this.s.callups = saved;
    this.ensureStage(c, next + 1);
    this.checkChampion(c);
    return true;
  }
  reindex() { this.pmap.clear(); for (const p of this.s.players) this.pmap.set(p.id, p); this.squadCache.clear(); }
  invalidate() { this.squadCache.clear(); }
  p(id: number) { return this.pmap.get(id)!; }
  squad(team: string): Player[] {
    let sq = this.squadCache.get(team);
    if (!sq) { sq = this.s.players.filter(p => p.club === team); this.squadCache.set(team, sq); }
    return sq;
  }
  team(id: string): TeamDef { return TEAM[id]; }
  news(text: string, kind: News['kind'] = 'info', team?: string) {
    const n = { year: this.s.year, week: this.s.week, text, kind, team };
    this.s.news.unshift(n); if (this.s.news.length > 200) this.s.news.pop();
    this.onNews?.(n);
  }
  serialize() { this.s.rng = this.rng.s; return JSON.stringify(this.s); }
  static load(str: string) { return new World(JSON.parse(str)); }

  // ---------- disponibilidad y alineaciones ----------
  calledUp(pid: number): string | null {
    for (const n in this.s.callups) if (this.s.callups[n].includes(pid)) return n;
    return null;
  }
  available(p: Player, forNation = false) { return p.inj <= 0 && p.susp <= 0 && (forNation || !this.calledUp(p.id)); }

  /** Arma 23 por puesto: titulares 1-15 y banca 16-23 */
  autoLineup(pool: Player[]): Player[] {
    const used = new Set<number>(); const out: (Player | null)[] = new Array(23).fill(null);
    const order = [9, 8, 1, 0, 2, 3, 4, 7, 5, 6, 11, 12, 14, 10, 13, 15, 16, 17, 18, 19, 20, 21, 22];
    // cada puesto se llena primero con jugadores de esa posición; solo si no hay, con alguien que la cubra
    const ALT: Partial<Record<Pos, Pos[]>> = { N: ['F'], F: ['N'], W: ['FB'], FB: ['W', 'FH'], C: ['W'], FH: ['C'] };
    for (const slot of order) {
      const pos = SLOT_POS[slot];
      let best: Player | null = null, bv = -1e9;
      const natural = pool.some(p => !used.has(p.id) && p.pos === pos);
      for (const p of pool) {
        if (used.has(p.id)) continue;
        if (natural && p.pos !== pos) continue;
        let v = matchOvr(p, pos);
        if (!natural && p.pos !== pos && !(ALT[pos] || []).includes(p.pos)) v -= 10;
        if (slot >= 15 && slot === 19 && (p.pos === 'N' || p.pos === 'F')) v += 2;
        if (slot === 21 && p.pos === 'FH') v += 4;
        if (v > bv) { bv = v; best = p; }
      }
      if (best) { used.add(best.id); out[slot] = best; }
    }
    return out.filter((p): p is Player => !!p);
  }
  clubLineup(team: string): Player[] {
    const pool = this.squad(team).filter(p => this.available(p));
    const c = this.s.clubs[team];
    if (c?.lineup) {
      // alineación manual del usuario: se respeta lo disponible y se completa
      const chosen = c.lineup.map(id => this.pmap.get(id)).filter((p): p is Player => !!p && p.club === team && this.available(p));
      if (chosen.length === 23 && c.lineup.length === 23) return chosen;
      const auto = this.autoLineup(pool);
      const res: Player[] = [];
      const used = new Set<number>();
      c.lineup.forEach((id, slot) => {
        const p = this.pmap.get(id);
        if (p && p.club === team && this.available(p) && !used.has(p.id)) { res[slot] = p; used.add(p.id); }
      });
      for (let i = 0; i < 23; i++) if (!res[i]) {
        const pos = SLOT_POS[i];
        const cand = pool.filter(p => !used.has(p.id)).sort((a, b) => matchOvr(b, pos) - matchOvr(a, pos))[0] || auto[i];
        if (cand) { res[i] = cand; used.add(cand.id); }
      }
      return res.filter(Boolean);
    }
    return this.autoLineup(pool);
  }
  /** Nivel de referencia de los juveniles de un país: prestigio de la selección + mejora acumulada + camada actual */
  talent(nat: string) {
    const t = (this.s.talent ||= {})[nat] ||= { gen: 0, trend: 0 };
    return t;
  }
  nationTarget(nat: string) { return (TEAM[nat]?.national ? TEAM[nat].rep : 52) + this.talent(nat).trend; }
  /** Potencial de un juvenil nuevo de ese país (clubRep: prestigio del club que lo forma, si tiene) */
  youthPot(nat: string, clubRep: number | null, bonus = 0) {
    const base = clubRep == null ? this.nationTarget(nat) : 0.8 * this.nationTarget(nat) + 0.2 * clubRep;
    // los países con muchos clubes producen más juveniles, así que cada uno sale algo más bajo en promedio
    const d = clubRep == null ? 7 : Math.min(17, Math.max(13, 11 + 0.45 * nClubs(nat)));
    // la mayoría queda en profesional correcto; pocos llegan a internacional y muy pocos a figura
    let pot = base - d + this.talent(nat).gen + this.rng.range(-8, 8) + bonus;
    const r = this.rng.next();
    if (r < 0.02) pot += 15; else if (r < 0.10) pot += 8; // los cracks que se escapan de la media
    return Math.round(Math.max(42, Math.min(97, pot)));
  }
  /** Juvenil de 18-20 años con un potencial dado */
  makeYouth(nat: string, pos: Pos, pot: number, club: string | null): Player {
    const age = 18 + this.rng.int(3);
    const p = makePlayer(this.rng, this.s.nextPid++, { nat, pos, ovr: Math.max(35, pot - 13 - (20 - age) * 2 - this.rng.range(0, 5)), age, club });
    p.pot = Math.max(pot, ovr(p) + 2); p.contract = club ? 3 : 0;
    return p;
  }
  /** Ningún país se queda sin jugadores: completa con juveniles de su rugby local */
  ensureNationPools() {
    const need: Record<Pos, number> = { P: 9, H: 5, L: 7, F: 7, N: 4, SH: 5, FH: 4, C: 7, W: 7, FB: 4 };
    let added = false;
    for (const t of TEAMS) {
      if (!t.national || t.id === 'ARX') continue;
      const pool = this.s.players.filter(p => p.nat === t.id && p.age <= 32);
      for (const pos of POSITIONS) {
        const have = pool.filter(p => p.pos === pos).length;
        for (let i = have; i < need[pos]; i++) { this.s.players.push(this.makeYouth(t.id, pos, this.youthPot(t.id, null), null)); added = true; }
      }
    }
    if (added) this.reindex();
  }
  /** Fin de temporada: las camadas cambian, los países chicos mejoran de a poco y nadie se queda sin jugadores */
  evolveTalent() {
    for (const t of TEAMS) {
      if (!t.national || t.id === 'ARX') continue;
      const tl = this.talent(t.id);
      // camada: va y viene con ciclos de algunos años (desvío típico de unos 4 puntos de potencial)
      tl.gen = Math.round((tl.gen * 0.72 + this.rng.gauss() * 2.7) * 10) / 10;
      // mejora de largo plazo: los países que no son potencia crecen algo, sin llegar a pelearle a los de arriba
      if (t.rep < 84) tl.trend = Math.min(t.rep < 70 ? 9 : 5, Math.max(-2, tl.trend + this.rng.range(-0.1, 0.65) * (t.rep < 70 ? 1 : 0.6)));
      else tl.trend = Math.min(2, Math.max(-3, tl.trend + this.rng.range(-0.3, 0.3)));
      tl.trend = Math.round(tl.trend * 100) / 100;
      if (tl.gen >= 4.5 && t.rep >= 65) this.news(`✨ ${t.name} tiene una camada juvenil excepcional: se vienen años de muy buenos jugadores.`, 'info', t.id);
      // el rugby local de cada país también produce algún juvenil todos los años (los de los clubes del juego salen de sus academias)
      // países con pocos clubes en el juego: el resto de su rugby (ligas locales, otros clubes) aporta juveniles
      const extra = Math.max(0, Math.round((t.rep >= 75 ? 10 : t.rep >= 60 ? 6 : 3) - 2.5 * nClubs(t.id)));
      for (let i = 0; i < extra; i++) this.s.players.push(this.makeYouth(t.id, this.rng.pick(POSITIONS), this.youthPot(t.id, null), null));
    }
  }
  nationPool(nat: string): Player[] {
    if (nat === 'ARX') {
      const top = new Set(this.s.callups['ARG'] || this.selectNation('ARG').map(p => p.id));
      return this.s.players.filter(p => p.nat === 'ARG' && !top.has(p.id) && (p.club === null || ['pmp', 'dog', 'tar', 'cap'].includes(p.club)));
    }
    return this.s.players.filter(p => p.nat === nat);
  }
  selectNation(nat: string): Player[] {
    const pool = this.nationPool(nat).filter(p => this.available(p, true));
    const picked: Player[] = [];
    const need: Record<Pos, number> = { P: 5, H: 3, L: 4, F: 4, N: 2, SH: 3, FH: 2, C: 4, W: 4, FB: 2 };
    for (const pos of POSITIONS) {
      const c = pool.filter(p => p.pos === pos).sort((a, b) => matchOvr(b) - matchOvr(a)).slice(0, need[pos]);
      picked.push(...c);
    }
    return picked;
  }
  nationLineup(nat: string): Player[] {
    if (nat === this.userNation()) return this.nationPicked(nat);
    const ids = this.s.callups[nat];
    const pool = ids ? ids.map(id => this.p(id)).filter(p => this.available(p, true)) : this.selectNation(nat);
    const c = this.s.clubs[nat];
    if (c?.lineup && this.s.mode === 'career') {
      const chosen = c.lineup.map(id => this.pmap.get(id)).filter((p): p is Player => !!p && pool.includes(p));
      if (chosen.length === 23) return chosen;
    }
    return this.autoLineup(pool);
  }
  /** Selección que dirige el usuario en el modo carrera */
  /** club que dirige el usuario (null en modo libre o si está sin club) */
  userClub(): string | null { return this.s.mode === 'career' && !(this.s.career as any)?.clubless ? (this.s.career as any)?.team ?? null : null; }
  userNation(): string | null { return this.s.mode === 'career' ? (this.s.career as any)?.nation?.id ?? null : null; }
  /** Los 23 que eligió el usuario para su selección (completando con los mejores disponibles si falta alguno) */
  nationPicked(nat: string): Player[] {
    const pool = this.nationPool(nat).filter(p => this.available(p, true));
    const lu = this.s.clubs[nat]?.lineup;
    if (!lu) return this.autoLineup(pool);
    const res: Player[] = []; const used = new Set<number>();
    lu.forEach((id, slot) => { const p = this.pmap.get(id); if (p && pool.includes(p) && !used.has(p.id)) { res[slot] = p; used.add(p.id); } });
    for (let i = 0; i < 23; i++) if (!res[i]) {
      const cand = pool.filter(p => !used.has(p.id)).sort((a, b) => matchOvr(b, SLOT_POS[i]) - matchOvr(a, SLOT_POS[i]))[0];
      if (cand) { res[i] = cand; used.add(cand.id); }
    }
    return res.filter(Boolean);
  }
  lineupFor(team: string): Player[] { return TEAM[team].national ? this.nationLineup(team) : this.clubLineup(team); }
  teamStrength(team: string): number {
    const lu = this.lineupFor(team).slice(0, 15);
    if (!lu.length) return 0;
    return lu.reduce((a, p, i) => a + matchOvr(p, SLOT_POS[i]), 0) / lu.length;
  }
  sideInput(team: string, lineup?: Player[]): SideInput {
    const t = TEAM[team]; const c = this.s.clubs[team];
    const un = this.userNation();
    const boost = un && team === un ? nationBoost((this.s.career as any).nation) : 0;
    return { team, name: t.name, short: t.short, color: t.col[0], color2: t.col[1], players: lineup || this.lineupFor(team), tactics: { ...(c?.tactics || DEFAULT_TACTICS) }, boost };
  }

  // ---------- semana ----------
  fixturesOfWeek(week = this.s.week): { comp: CompState; f: Fixture }[] {
    const out: { comp: CompState; f: Fixture }[] = [];
    for (const c of this.s.comps) for (const f of c.fixtures) if (f.week === week && !f.played) out.push({ comp: c, f });
    return out;
  }
  prepareWeek() {
    this.qualSteps();
    this.arusaRepechage();
    for (const c of this.s.comps) this.ensureStage(c);
    // convocatorias de las selecciones que juegan esta semana
    this.s.callups = {};
    const nations = new Set<string>();
    for (const { f } of this.fixturesOfWeek()) for (const t of [f.home, f.away]) if (TEAM[t].national) nations.add(t);
    const un = this.userNation();
    for (const n of nations) if (n !== 'ARX') this.s.callups[n] = (n === un ? this.nationPicked(n) : this.selectNation(n)).map(p => p.id);
    if (nations.has('ARX')) this.s.callups['ARX'] = this.selectNation('ARX').map(p => p.id);
    this.invalidate();
  }
  playFixture(comp: CompState, f: Fixture, m?: Match): Match {
    const knockout = isKO(f);
    if (!m) {
      m = new Match(this.sideInput(f.home), this.sideInput(f.away), { seed: this.rng.int(1e9), knockout, neutral: !!f.neutral });
      m.simulate();
    }
    this.applyResult(comp, f, m);
    return m;
  }
  newMatch(comp: CompState, f: Fixture, homeLineup?: Player[], awayLineup?: Player[], seed?: number): Match {
    const knockout = isKO(f);
    return new Match(this.sideInput(f.home, homeLineup), this.sideInput(f.away, awayLineup), { seed: seed ?? this.rng.int(1e9), knockout, neutral: !!f.neutral });
  }
  applyResult(comp: CompState, f: Fixture, m: Match) {
    f.hs = m.score[0]; f.as = m.score[1]; f.htries = m.ts[0].tries; f.atries = m.ts[1].tries; f.played = true;
    f.mom = m.mom();
    if (TEAM[f.home].national && f.home !== 'ARX' && f.away !== 'ARX') this.updateRanking(f.home, f.away, f.hs!, f.as!, !!f.neutral, comp.id === 'rwc');
    const ratings = m.ratings();
    const national = TEAM[f.home].national;
    for (const sd of m.s) for (const p of sd.inp.players) {
      const st = m.ps.get(p.id)!; if (st.on < 0) continue;
      p.st.apps++; p.st.tries += st.tries; p.st.pts += st.pts; p.st.tkl += st.tkl; p.st.yc += st.yc; p.st.rc += st.rc; p.st.mins += st.mins;
      if (!p.cs) p.cs = {};
      const cs = p.cs[comp.id] || (p.cs[comp.id] = { apps: 0, tries: 0, pts: 0, tkl: 0, mom: 0 });
      cs.apps++; cs.tries += st.tries; cs.pts += st.pts; cs.tkl += st.tkl; if (p.id === f.mom) cs.mom++;
      p.car.apps++; p.car.tries += st.tries; p.car.pts += st.pts;
      if (p.id === f.mom) p.st.mom++;
      if (national) p.caps++;
      p.fit = Math.max(30, p.fit - st.mins * 0.33);
      const r = ratings.get(p.id) ?? 6;
      p.form = Math.max(-10, Math.min(10, p.form * 0.6 + (r - 6.4) * 2));
      if (st.inj) {
        const med = (this.s.clubs[p.club || '']?.infra.medical ?? 2);
        p.inj = Math.max(1, Math.round((1 + this.rng.int(7)) * (1.15 - med * 0.08)));
        p.injName = this.rng.pick(['tobillo', 'isquiotibial', 'hombro', 'rodilla', 'conmoción', 'gemelo', 'costillas', 'muñeca']);
      }
      if (st.rc) p.susp = 2 + this.rng.int(3);
    }
  }
  /** Juega todos los partidos pendientes de la semana (menos los excluidos) y avanza */
  simulateWeek(skip: Set<number> = new Set()) {
    for (const { comp, f } of this.fixturesOfWeek()) if (!skip.has(f.id)) this.playFixture(comp, f);
  }
  endWeek(trainMul: (team: string) => number = () => 1, focus: (team: string) => AttrKey[] | null = () => null) {
    for (const c of this.s.comps) this.checkChampion(c);
    for (const p of this.s.players) {
      if (p.inj > 0) { p.inj--; if (p.inj === 0) p.injName = ''; }
      p.fit = Math.min(100, p.fit + 24);
      if (this.rng.chance(0.25)) weeklyDevelopment(this.rng, p, p.club ? trainMul(p.club) : 0.7, p.club ? focus(p.club) : null);
      p.form *= 0.92;
    }
    // las suspensiones se cumplen por semana con partido
    const played = new Set<string>();
    for (const c of this.s.comps) for (const f of c.fixtures) if (f.week === this.s.week && f.played) { played.add(f.home); played.add(f.away); }
    for (const p of this.s.players) if (p.susp > 0 && p.club && played.has(p.club)) p.susp--;
    // en el período de pases, los clubes también fichan agentes libres
    if (TRANSFER_WEEKS(this.s.week)) { this.aiSignFreeAgents(0.06); this.aiTransfers(4); }
    this.s.week++;
    this.s.callups = {};
    if (this.s.week >= SEASON_WEEKS) return 'season-end';
    return 'ok';
  }

  // ---------- ranking mundial (fórmula de World Rugby simplificada) ----------
  rankingList(): string[] { return Object.keys(this.s.ranking).sort((a, b) => this.s.ranking[b] - this.s.ranking[a]); }
  updateRanking(h: string, a: string, hs: number, as: number, neutral: boolean, worldCup: boolean) {
    const R = this.s.ranking; if (R[h] == null || R[a] == null) return;
    const d = Math.max(-10, Math.min(10, R[h] + (neutral ? 0 : 3) - R[a]));
    let core = hs > as ? 1 - d / 10 : hs < as ? -(1 + d / 10) : -d / 10;
    if (Math.abs(hs - as) > 15) core *= 1.5;
    if (worldCup) core *= 2;
    R[h] = Math.round((R[h] + core) * 100) / 100; R[a] = Math.round((R[a] - core) * 100) / 100;
  }

  // ---------- tablas ----------
  table(c: CompState, group?: string): Standing[] {
    const teams = group ? c.groups.find(g => g.name === group)!.teams : c.groups.length ? c.teams : c.teams;
    const m = new Map<string, Standing>();
    for (const t of teams) m.set(t, { team: t, p: 0, w: 0, d: 0, l: 0, pf: 0, pa: 0, tf: 0, ta: 0, bp: 0, pts: 0 });
    for (const f of c.fixtures) {
      if (!f.played) continue;
      if (group ? !(f.stage === group || f.stage === 'Fecha') : !(f.stage === 'R' || f.stage === 'Fecha')) continue;
      const h = m.get(f.home), a = m.get(f.away); if (!h && !a) continue; // en grupos cruzados solo uno de los dos está en el grupo
      const add = (s: Standing, pf: number, pa: number, tf: number, ta: number) => {
        s.p++; s.pf += pf; s.pa += pa; s.tf += tf; s.ta += ta;
        if (pf > pa) { s.w++; s.pts += 4; } else if (pf === pa) { s.d++; s.pts += 2; } else { s.l++; if (pa - pf <= 7) { s.bp++; s.pts++; } }
        if (tf >= 4) { s.bp++; s.pts++; }
      };
      if (h) add(h, f.hs!, f.as!, f.htries!, f.atries!); if (a) add(a, f.as!, f.hs!, f.atries!, f.htries!);
    }
    return [...m.values()].sort((x, y) => y.pts - x.pts || y.w - x.w || (y.pf - y.pa) - (x.pf - x.pa) || y.tf - x.tf || TEAM[y.team].rep - TEAM[x.team].rep);
  }

  // ---------- competencias ----------
  makeComp(def: CompDef, year: number, teamsOverride?: string[], groupsOverride?: { name: string; teams: string[] }[]): CompState | null {
    const weeks = def.weeks(year); if (!weeks) return null;
    const teams = teamsOverride || (this.s.leagueTeams?.[def.id] || def.teams).slice();
    const c: CompState = { id: def.id, year, teams, fixtures: [], groups: [], weeks, regRounds: 0, seeds: {}, champion: null, runnerUp: null };
    const f = def.format;
    if (f.kind === 'league') {
      const rounds = roundRobin(teams, f.legs, this.rng);
      rounds.forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, 'R', i + 1, weeks[i], h, a)));
      c.regRounds = rounds.length;
    } else if (f.kind === 'pools') {
      const seeded = teams.slice();
      const groups = snake(seeded, f.pools).map((ts, i) => ({ name: `Pool ${i + 1}`, teams: ts }));
      c.groups = groups;
      for (const g of groups) roundRobin(g.teams, 1, this.rng).forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, g.name, i + 1, weeks[i], h, a)));
      c.regRounds = 5;
    } else if (f.kind === 'worldcup') {
      const seeded = teams.slice().sort((a, b) => TEAM[b].rep - TEAM[a].rep);
      const groups = groupsOverride || snake(seeded, 6).map((ts, i) => ({ name: `Grupo ${'ABCDEF'[i]}`, teams: ts }));
      c.groups = groups;
      for (const g of groups) roundRobin(g.teams, 1, this.rng).forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, g.name, i + 1, weeks[i], h, a, true)));
      c.regRounds = 3;
    } else if (f.kind === 'cross') {
      c.groups = groupsOverride || [{ name: 'Grupo A', teams: teams.slice(0, 6) }, { name: 'Grupo B', teams: teams.slice(6, 12) }];
      const ga = c.groups[0].teams, gb = c.groups[1].teams;
      for (let r = 0; r < 6; r++) for (let i = 0; i < 6; i++) {
        const A = ga[i], B = gb[(i + r) % 6];
        const homeA = (i + r) % 2 === 0;
        this.addFix(c, 'Fecha', r + 1, weeks[r], homeA ? A : B, homeA ? B : A);
      }
      c.regRounds = 6;
    }
    return c;
  }
  addFix(c: CompState, stage: string, round: number, week: number, home: string, away: string, neutral = false) {
    const f: Fixture = { id: this.s.nextFid++, comp: c.id, round, stage, week, home, away, neutral };
    c.fixtures.push(f); return f;
  }
  regularDone(c: CompState) { return c.fixtures.filter(f => f.round <= c.regRounds && (f.stage === 'R' || f.stage === 'Fecha' || f.stage.startsWith('Pool') || f.stage.startsWith('Grupo'))).every(f => f.played); }
  /** Genera las fases eliminatorias cuando llega su semana */
  ensureStage(c: CompState, week = this.s.week) {
    const def = COMP[c.id]; const fmt = def.format;
    const k = c.weeks.indexOf(week); if (k < c.regRounds || k < 0) return;
    const stageIdx = k - c.regRounds;
    const existing = c.fixtures.filter(f => f.week === week); if (existing.length) return;
    if (!this.regularDone(c)) return;
    const W = (f: Fixture) => (f.hs! > f.as! ? f.home : f.away);
    const L = (f: Fixture) => (f.hs! > f.as! ? f.away : f.home);
    const prev = (name: string) => c.fixtures.filter(f => f.stage === name);
    const ko = (stage: string, pairs: [string, string][], neutral = false) => pairs.forEach(([a, b], i) => {
      const [h, aw] = (c.seeds[a] ?? 99) <= (c.seeds[b] ?? 99) ? [a, b] : [b, a];
      this.addFix(c, stage, c.regRounds + stageIdx + 1, week, h, aw, neutral);
    });
    const pairUp = (name: string): [string, string][] => { const ws = prev(name).map(W); const out: [string, string][] = []; for (let i = 0; i < ws.length; i += 2) out.push([ws[i], ws[i + 1]]); return out; };
    if (fmt.kind === 'league') {
      if (fmt.playoff === 'none') return;
      const t = this.table(c).map(s => s.team); if (stageIdx === 0) t.forEach((x, i) => c.seeds[x] = i + 1);
      const isFinal = (fmt.playoff === 'sf' && stageIdx === 1) || (fmt.playoff !== 'sf' && stageIdx === 2);
      const neutralFinal = ['top14', 'prem', 'currie', 'jl1'].includes(c.id) || c.id === 'prem';
      if (fmt.playoff === 'final') { if (stageIdx === 0) ko('Final', [[t[0], t[1]]]); }
      else if (fmt.playoff === 'sf') {
        if (stageIdx === 0) ko('Semifinal', [[t[0], t[3]], [t[1], t[2]]]);
        else ko('Final', pairUp('Semifinal'), neutralFinal);
      } else if (fmt.playoff === 'qf8') {
        if (stageIdx === 0) ko('Cuartos', [[t[0], t[7]], [t[3], t[4]], [t[1], t[6]], [t[2], t[5]]]);
        else if (stageIdx === 1) ko('Semifinal', pairUp('Cuartos'));
        else ko('Final', pairUp('Semifinal'));
      } else { // top14 y qf6: 3v6 y 4v5, el 1 y el 2 esperan
        const first = fmt.playoff === 'top14' ? 'Barrage' : 'Cuartos';
        if (stageIdx === 0) ko(first, [[t[3], t[4]], [t[2], t[5]]]);
        else if (stageIdx === 1) { const q = prev(first); ko('Semifinal', [[t[0], W(q[0])], [t[1], W(q[1])]]); }
        else ko('Final', pairUp('Semifinal'), fmt.playoff === 'top14');
      }
      void isFinal; void L;
    } else if (fmt.kind === 'pools' || fmt.kind === 'worldcup') {
      if (stageIdx === 0) {
        let qual: { team: string; pos: number; s: Standing }[] = [];
        if (fmt.kind === 'pools') {
          for (const g of c.groups) this.table(c, g.name).slice(0, fmt.advance).forEach((s, i) => qual.push({ team: s.team, pos: i, s }));
        } else {
          const thirds: { team: string; pos: number; s: Standing }[] = [];
          for (const g of c.groups) { const tb = this.table(c, g.name); tb.slice(0, 2).forEach((s, i) => qual.push({ team: s.team, pos: i, s })); thirds.push({ team: tb[2].team, pos: 2, s: tb[2] }); }
          thirds.sort((a, b) => b.s.pts - a.s.pts || (b.s.pf - b.s.pa) - (a.s.pf - a.s.pa));
          qual.push(...thirds.slice(0, 4));
        }
        qual.sort((a, b) => a.pos - b.pos || b.s.pts - a.s.pts || (b.s.pf - b.s.pa) - (a.s.pf - a.s.pa));
        qual = qual.slice(0, 16);
        qual.forEach((q, i) => c.seeds[q.team] = i + 1);
        const s = (n: number) => qual[n - 1].team;
        const order: [number, number][] = [[1, 16], [8, 9], [4, 13], [5, 12], [2, 15], [7, 10], [3, 14], [6, 11]];
        ko('Octavos', order.map(([a, b]) => [s(a), s(b)]), fmt.kind === 'worldcup');
      } else {
        const names = ['Octavos', 'Cuartos', 'Semifinal', 'Final'];
        ko(names[stageIdx], pairUp(names[stageIdx - 1]), fmt.kind === 'worldcup' || stageIdx === 3);
      }
    } else if (fmt.kind === 'cross') {
      const A = this.table(c, c.groups[0].name).map(s => s.team), B = this.table(c, c.groups[1].name).map(s => s.team);
      this.table(c).forEach((s, i) => c.seeds[s.team] = i + 1);
      const names = ['Final', 'Tercer puesto', 'Quinto puesto', 'Séptimo puesto', 'Noveno puesto', 'Puesto 11'];
      const n = fmt.finals === 'all' ? A.length : 1;
      for (let i = 0; i < n; i++) this.addFix(c, names[i], 7, week, A[i], B[i], true);
    } else if (fmt.kind === 'qual') {
      this.qualStage(c, fmt.plan, stageIdx, week);
    } else if (fmt.kind === 'cup') {
      const total = c.weeks.length; const left = total - stageIdx;
      const name = left === 1 ? 'Final' : left === 2 ? 'Semifinal' : left === 3 ? 'Cuartos' : left === 4 ? 'Octavos' : `Ronda ${stageIdx + 1}`;
      if (stageIdx === 0) {
        const size = 1 << total; const seeds = c.teams.slice().sort((a, b) => (c.seeds[a] ?? 99) - (c.seeds[b] ?? 99));
        const order = bracketOrder(size);
        for (let i = 0; i < size; i += 2) {
          const a = seeds[order[i] - 1], b = seeds[order[i + 1] - 1];
          if (a && b) ko(name, [[a, b]]);
          else if (a || b) { const t = (a || b)!; const f = this.addFix(c, name, 1, week, t, t, false); f.played = true; f.hs = 1; f.as = 0; f.htries = 0; f.atries = 0; (f as any).bye = true; }
        }
      } else {
        const prevName = c.fixtures.filter(f => f.week === c.weeks[stageIdx - 1]);
        const ws = prevName.map(W); const pairs: [string, string][] = [];
        for (let i = 0; i < ws.length; i += 2) pairs.push([ws[i], ws[i + 1]]);
        ko(name, pairs, true);
      }
    }
  }
  checkChampion(c: CompState) {
    if (c.champion) return;
    const def = COMP[c.id];
    const fin = c.fixtures.find(f => f.stage === 'Final' && f.played);
    if (def.format.kind === 'qual') {
      if (c.id === 'q_po' || c.id === 'arusa_rep') return;
      const o = this.qualOrder(c); if (!o) return;
      c.champion = o[0]; c.runnerUp = o[1] || null;
    } else if (fin) { c.champion = fin.hs! > fin.as! ? fin.home : fin.away; c.runnerUp = fin.hs! > fin.as! ? fin.away : fin.home; }
    else if (def.format.kind === 'league' && def.format.playoff === 'none' && c.fixtures.length && c.fixtures.every(f => f.played)) {
      const t = this.table(c); c.champion = t[0].team; c.runnerUp = t[1]?.team || null;
    }
    if (c.id === 'rwc' && c.champion) this.s.rwc.auto[c.year + 4] = c.groups.flatMap(g => this.table(c, g.name).slice(0, 2).map(x => x.team));
    if (c.champion) {
      this.s.history.push({ year: c.year, comp: c.id, champion: c.champion, runnerUp: c.runnerUp });
      this.news(`🏆 ${TEAM[c.champion].name} campeón de ${def.name} ${seasonLabel(c.year, def)}.`, 'good', c.champion);
    }
  }

  // ---------- clasificación al Mundial ----------
  rwcHost(y: number): string { return RWC_HOSTS[y] || this.rankingList().filter(n => n !== 'ARX')[(y * 7) % 10]; }
  rwcTeams(y: number): string[] {
    if (this.s.rwc.qualified[y]?.length === 24) return this.s.rwc.qualified[y];
    if (y === 2027) return COMP['rwc'].teams.slice();
    const host = this.rwcHost(y);
    return [host, ...this.rankingList().filter(n => n !== 'ARX' && n !== host).slice(0, 23)];
  }
  /** Clasificados directos al Mundial y: los 2 primeros de cada grupo del Mundial anterior y el anfitrión */
  rwcDirect(y: number): string[] {
    const auto = this.s.rwc.auto[y]?.length ? this.s.rwc.auto[y] : this.rankingList().filter(n => n !== 'ARX').slice(0, 12);
    return [...new Set([...auto, this.rwcHost(y)])];
  }
  /** Sorteo del Mundial: 4 bombos de 6 según el ranking, uno de cada bombo por grupo; el anfitrión va al Grupo A */
  rwcDraw(teams: string[], y: number): { name: string; teams: string[] }[] {
    const name = (i: number) => `Grupo ${'ABCDEF'[i]}`;
    if (y === 2027 && RWC2027_POOLS.flat().every(t => teams.includes(t))) return RWC2027_POOLS.map((ts, i) => ({ name: name(i), teams: ts.slice() }));
    const rk = this.rankingList(); const host = this.rwcHost(y);
    const sorted = teams.slice().sort((a, b) => rk.indexOf(a) - rk.indexOf(b));
    const pools: string[][] = Array.from({ length: 6 }, () => []);
    for (let b = 0; b < 4; b++) {
      const band = this.rng.shuffle(sorted.slice(b * 6, b * 6 + 6));
      if (band.includes(host)) { pools[0].push(host); band.filter(t => t !== host).forEach((t, i) => pools[i + 1].push(t)); }
      else band.forEach((t, i) => pools[i].push(t));
    }
    return pools.map((ts, i) => ({ name: name(i), teams: ts }));
  }
  /** Arranca el proceso clasificatorio: directos y cupos por zona (como en 2027) */
  initQualifying(y: number) {
    const direct = this.rwcDirect(y);
    const slots: Record<string, number> = { ...BASE_SLOTS };
    let diff = Object.values(slots).reduce((a, b) => a + b, 0) - (24 - direct.length - 2);
    const hostZone = REGION[this.rwcHost(y)];
    if (diff > 0 && !this.s.rwc.auto[y]?.includes(this.rwcHost(y)) && slots[hostZone] > 0) { slots[hostZone]--; diff--; }
    while (diff > 0) { const z = Object.keys(slots).sort((a, b) => slots[b] - slots[a])[0]; slots[z]--; diff--; }
    while (diff < 0) { slots.EUR++; diff++; }
    this.s.rwc.direct = direct; this.s.rwc.slots = slots; this.s.rwc.path = { ps: [], aa: [], fqt: [] }; this.s.rwc.rep = [];
  }
  blankComp(def: CompDef, year: number, teams: string[], weeks: number[]): CompState {
    return { id: def.id, year, teams, fixtures: [], groups: [], weeks, regRounds: 0, seeds: {}, champion: null, runnerUp: null };
  }
  makeQualifier(def: CompDef, year: number): CompState | null {
    const weeks = def.weeks(year); const fmt = def.format; if (!weeks || fmt.kind !== 'qual') return null;
    const zone = QUAL_ZONE[def.id]; if (!zone) return null;
    const direct = new Set(this.s.rwc.direct); const rk = this.rankingList();
    const cand = rk.filter(t => REGION[t] === zone && !direct.has(t));
    const seed = (c: CompState) => c.teams.slice().sort((a, b) => rk.indexOf(a) - rk.indexOf(b)).forEach((t, i) => c.seeds[t] = i + 1);
    const groupsRR = (c: CompState, groups: string[][]) => {
      c.groups = groups.map((ts, i) => ({ name: `Grupo ${'AB'[i]}`, teams: ts }));
      let n = 0;
      for (const g of c.groups) { const rounds = roundRobin(g.teams, 1, this.rng); n = Math.max(n, rounds.length); rounds.forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, g.name, i + 1, weeks[i], h, a))); }
      c.regRounds = n;
    };
    const plan = fmt.plan;
    if (plan === 'rec') {
      const teams = cand.slice(0, 8); if (teams.length < 2) return null;
      const c = this.blankComp(def, year, teams, weeks); seed(c); groupsRR(c, snake(teams, 2)); return c;
    }
    if (plan === 'pnc') {
      const teams = ['FIJ', 'JPN', 'SAM', 'TGA', 'CAN', 'USA'];
      for (const x of ['AUS', 'NZL'].filter(t => !direct.has(t))) { const k = teams.findIndex(t => direct.has(t)); if (k >= 0) teams[k] = x; }
      if (!teams.some(t => !direct.has(t))) return null;
      const islands = new Set(['FIJ', 'SAM', 'TGA', 'AUS', 'NZL']);
      let A = teams.filter(t => islands.has(t)), B = teams.filter(t => !islands.has(t));
      if (A.length !== 3) [A, B] = snake(teams.slice().sort((a, b) => rk.indexOf(a) - rk.indexOf(b)), 2);
      const c = this.blankComp(def, year, teams, weeks); seed(c); groupsRR(c, [A, B]); return c;
    }
    if (plan === 'sud') {
      const teams = cand.slice(0, 4); if (teams.length < 2) return null;
      const c = this.blankComp(def, year, teams, weeks); seed(c);
      if (teams.length < 4) { roundRobin(teams, 1, this.rng).forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, 'R', i + 1, weeks[i], h, a))); c.regRounds = weeks.length; }
      return c;
    }
    if (plan === 'afr') {
      const teams = cand.slice(0, 8); if (teams.length < 2) return null;
      const c = this.blankComp(def, year, teams, weeks); seed(c); return c;
    }
    if (plan === 'asia') {
      const teams = cand.slice(0, 4); if (teams.length < 2) return null;
      const c = this.blankComp(def, year, teams, weeks); seed(c);
      const rounds = roundRobin(teams, 1, this.rng); rounds.forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, 'R', i + 1, weeks[i], h, a)));
      c.regRounds = weeks.length; return c;
    }
    return null;
  }
  /** Fases de eliminación de los clasificatorios */
  qualStage(c: CompState, plan: string, i: number, week: number) {
    const rd = c.regRounds + i + 1;
    const add = (stage: string, h: string, a: string, leg?: 1 | 2, neutral = false) => { const f = this.addFix(c, stage, rd, week, h, a, neutral); if (leg) f.leg = leg; return f; };
    const byeFix = (stage: string, t: string) => { const f = this.addFix(c, stage, rd, week, t, t); f.played = true; f.hs = 1; f.as = 0; f.htries = 0; f.atries = 0; (f as any).bye = true; };
    const sd = (t: string) => c.seeds[t] ?? 99;
    const home = (a: string, b: string): [string, string] => sd(a) <= sd(b) ? [a, b] : [b, a];
    const W = (st: string) => c.fixtures.filter(f => f.stage === st).map(f => f.hs! > f.as! ? f.home : f.away);
    const L = (st: string) => c.fixtures.filter(f => f.stage === st && !(f as any).bye).map(f => f.hs! > f.as! ? f.away : f.home);
    if (plan === 'rec' || plan === 'pnc') {
      if (i === 0) {
        const A = this.table(c, 'Grupo A').map(x => x.team), B = this.table(c, 'Grupo B').map(x => x.team);
        add('Semifinal', A[0], B[1]); add('Semifinal', B[0], A[1]);
        if (plan === 'pnc') { if (A[2] && B[2]) add('Quinto puesto', A[2], B[2]); }
        else for (const [x, y] of [[A[2], B[3]], [B[2], A[3]]] as [string, string][]) { if (x && y) add('Semifinal 5°', x, y); else if (x || y) byeFix('Semifinal 5°', (x || y)!); }
      } else if (i === 1) {
        const w = W('Semifinal'), l = L('Semifinal');
        add('Final', ...home(w[0], w[1])); add('Tercer puesto', ...home(l[0], l[1]));
        if (plan === 'rec') { const q = W('Semifinal 5°'); if (q.length === 2) add('Quinto puesto', ...home(q[0], q[1])); }
      }
    } else if (plan === 'sud' && c.teams.length >= 4) {
      const s = c.teams.slice().sort((a, b) => sd(a) - sd(b));
      if (i === 0) { add('Semifinal ida', s[3], s[0], 1); add('Semifinal ida', s[2], s[1], 1); }
      else if (i === 1) { for (const f of c.fixtures.filter(f => f.stage === 'Semifinal ida')) add('Semifinal vuelta', f.away, f.home, 2); }
      else if (i === 2) {
        const t = this.ties(c, 'Semifinal');
        const [fh, fa] = home(t[0].w, t[1].w), [th, ta] = home(t[0].l, t[1].l);
        add('Final ida', fa, fh, 1); add('3° puesto ida', ta, th, 1);
      } else if (i === 3) {
        for (const f of c.fixtures.filter(f => f.stage === 'Final ida')) add('Final vuelta', f.away, f.home, 2);
        for (const f of c.fixtures.filter(f => f.stage === '3° puesto ida')) add('3° puesto vuelta', f.away, f.home, 2);
      }
    } else if (plan === 'afr') {
      const s = c.teams.slice().sort((a, b) => sd(a) - sd(b));
      if (i === 0) {
        for (const [x, y] of [[1, 8], [4, 5], [2, 7], [3, 6]]) { const a = s[x - 1], b = s[y - 1]; if (a && b) add('Cuartos', a, b); else if (a || b) byeFix('Cuartos', (a || b)!); }
      } else if (i === 1) {
        const w = W('Cuartos'); for (let k = 0; k + 1 < w.length; k += 2) add('Semifinal', ...home(w[k], w[k + 1]));
      } else if (i === 2) {
        const w = W('Semifinal'), l = L('Semifinal');
        if (w.length === 2) add('Final', ...home(w[0], w[1]));
        if (l.length === 2) add('Tercer puesto', ...home(l[0], l[1]));
      }
    }
  }
  /** Series de ida y vuelta: ganador por global (luego tries y ranking) */
  ties(c: CompState, base: string): { w: string; l: string }[] {
    const rk = this.rankingList();
    return c.fixtures.filter(f => f.stage === base + ' ida').map(f1 => {
      const f2 = c.fixtures.find(f => f.stage === base + ' vuelta' && f.home === f1.away && f.away === f1.home);
      const a = f1.home, b = f1.away;
      const sa = (f1.hs ?? 0) + (f2?.as ?? 0), sb = (f1.as ?? 0) + (f2?.hs ?? 0);
      const ta = (f1.htries ?? 0) + (f2?.atries ?? 0), tb = (f1.atries ?? 0) + (f2?.htries ?? 0);
      const aw = sa > sb || (sa === sb && (ta > tb || (ta === tb && rk.indexOf(a) < rk.indexOf(b))));
      return aw ? { w: a, l: b } : { w: b, l: a };
    });
  }
  /** Orden final de un clasificatorio (null si no terminó) */
  qualOrder(c: CompState): string[] | null {
    const def = COMP[c.id]; if (def.format.kind !== 'qual') return null;
    if (!c.fixtures.length || c.fixtures.some(f => !f.played)) return null;
    const plan = def.format.plan;
    const wl = (st: string) => { const f = c.fixtures.find(x => x.stage === st && !(x as any).bye); return f ? (f.hs! > f.as! ? [f.home, f.away] : [f.away, f.home]) : []; };
    const rest = (o: string[]) => { const rk = this.rankingList(); const pos = (t: string) => { const g = c.groups.find(g => g.teams.includes(t)); return g ? this.table(c, g.name).findIndex(x => x.team === t) : 0; }; return [...new Set([...o, ...c.teams.slice().sort((a, b) => pos(a) - pos(b) || rk.indexOf(a) - rk.indexOf(b))])]; };
    if (plan === 'rec' || plan === 'pnc' || plan === 'afr') {
      if (!c.fixtures.some(f => f.stage === 'Final')) return null;
      return rest([...wl('Final'), ...wl('Tercer puesto'), ...wl('Quinto puesto')]);
    }
    if (plan === 'sud' && c.regRounds === 0) {
      if (!c.fixtures.some(f => f.stage === 'Final vuelta')) return null;
      const f = this.ties(c, 'Final')[0], t = this.ties(c, '3° puesto')[0];
      return rest([f.w, f.l, ...(t ? [t.w, t.l] : [])]);
    }
    return this.table(c).map(x => x.team);
  }
  /** Pasos del proceso: repechajes intercontinentales y Torneo de Repechaje Final */
  qualSteps() {
    const y = this.s.year + 1; if (!isRwcYear(y) || y <= 2027) return;
    const wk = this.s.week; const path = this.s.rwc.path || (this.s.rwc.path = { ps: [], aa: [], fqt: [] });
    const has = (id: string) => this.s.comps.some(c => c.id === id);
    const qual = (ts: string[], label: string) => {
      ts = ts.filter(t => t && !this.s.rwc.direct.includes(t)); if (!ts.length) return;
      this.s.rwc.direct.push(...ts);
      this.news(`🌍 ${ts.map(t => TEAM[t].name).join(', ').replace(/, ([^,]*)$/, ' y $1')} ${ts.length > 1 ? 'clasifican' : 'clasifica'} al Mundial ${y} (${label}).`, 'good', ts[0]);
    };
    const poDef = COMP['q_po'], fqtDef = COMP['q_rep'];
    if (wk === poDef.weeks(this.s.year)![0] && !has('q_po')) {
      const direct = new Set(this.s.rwc.direct); const slots = this.s.rwc.slots || BASE_SLOTS as Record<string, number>;
      const labels: Record<string, string> = { EUR: 'Europa', PAC: 'Pacífico', SUD: 'Sudamérica', AFR: 'África', ASI: 'Asia' };
      for (const [cid, zone] of Object.entries(QUAL_ZONE)) {
        const c = this.s.comps.find(x => x.id === cid); if (!c) continue;
        const el = (this.qualOrder(c) || this.table(c).map(x => x.team)).filter(t => !direct.has(t));
        const n = slots[zone] ?? 0; const won = el.slice(0, n), r = el.slice(n);
        qual(won, won.length > 1 ? won.map((t, k) => `${labels[zone]} ${k + 1}`).join(', ').replace(/^(.*), /, '$1 y ') : `${labels[zone]} 1`);
        if (zone === 'EUR' && r[0]) path.fqt.push(r[0]);
        if (zone === 'PAC' && r[0]) path.ps.push(r[0]);
        if (zone === 'SUD') { if (r[0]) path.ps.push(r[0]); if (r[1]) path.fqt.push(r[1]); }
        if ((zone === 'AFR' || zone === 'ASI') && r[0]) path.aa.push(r[0]);
      }
      const weeks = poDef.weeks(this.s.year)!; const c = this.blankComp(poDef, this.s.year, [...path.ps, ...path.aa], weeks); c.regRounds = 2;
      if (path.ps.length === 2) {
        const [pac, sud] = path.ps;
        const f1 = this.addFix(c, 'Pacífico/Sudamérica ida', 1, weeks[0], sud, pac); f1.leg = 1;
        const f2 = this.addFix(c, 'Pacífico/Sudamérica vuelta', 2, weeks[1], pac, sud); f2.leg = 2;
      } else if (path.ps.length === 1) qual(path.ps, 'repechaje Pacífico/Sudamérica');
      if (path.aa.length === 2) this.addFix(c, 'Asia/África', 2, weeks[1], path.aa[0], path.aa[1], true);
      else path.fqt.push(...path.aa);
      if (c.fixtures.length) { this.s.comps.push(c); this.news(`🌍 Repechajes al Mundial ${y}: ${path.ps.length === 2 ? `${TEAM[path.ps[0]].name} vs ${TEAM[path.ps[1]].name} (ida y vuelta)` : ''}${path.ps.length === 2 && path.aa.length === 2 ? ' y ' : ''}${path.aa.length === 2 ? `${TEAM[path.aa[0]].name} vs ${TEAM[path.aa[1]].name}` : ''}.`, 'info'); }
    }
    if (wk === fqtDef.weeks(this.s.year)![0] && !has('q_rep')) {
      const po = this.s.comps.find(x => x.id === 'q_po');
      if (po) {
        const t = this.ties(po, 'Pacífico/Sudamérica')[0];
        if (t) { qual([t.w], 'ganador del repechaje Pacífico/Sudamérica'); path.fqt.push(t.l); }
        const aa = po.fixtures.find(f => f.stage === 'Asia/África' && f.played);
        if (aa) path.fqt.push(aa.hs! > aa.as! ? aa.home : aa.away);
      }
      const list = [...new Set(path.fqt)].filter(t => !this.s.rwc.direct.includes(t));
      for (const t of this.rankingList()) if (list.length < 4 && t !== 'ARX' && !this.s.rwc.direct.includes(t) && !list.includes(t)) list.push(t);
      const weeks = fqtDef.weeks(this.s.year)!; const c = this.blankComp(fqtDef, this.s.year, list, weeks);
      roundRobin(list, 1, this.rng).forEach((r, i) => r.forEach(([h, a]) => this.addFix(c, 'R', i + 1, weeks[i], h, a, true)));
      c.regRounds = weeks.length; this.s.comps.push(c);
      this.news(`🌍 Torneo de Repechaje Final del Mundial ${y}: ${list.map(t => TEAM[t].name).join(', ')}. Solo el ganador va al Mundial.`, 'info');
    }
  }
  /** Repechaje del Top 10 ARUSA: el 9° contra el finalista de la Segunda Nacional */
  arusaRepechage() {
    const def = COMP['arusa_rep']; if (this.s.week !== def.weeks(this.s.year)![0] || this.s.comps.some(c => c.id === 'arusa_rep')) return;
    const t10 = this.s.comps.find(c => c.id === 'arusa'), s2 = this.s.comps.find(c => c.id === 'arusa2');
    if (!t10 || !s2 || !s2.runnerUp) return;
    const ninth = this.table(t10).map(x => x.team)[8]; if (!ninth) return;
    const c = this.blankComp(def, this.s.year, [ninth, s2.runnerUp], def.weeks(this.s.year)!);
    this.addFix(c, 'Repechaje', 1, this.s.week, ninth, s2.runnerUp);
    this.s.comps.push(c);
    this.news(`Repechaje del Top 10: ${TEAM[ninth].name} (9° del Top 10) recibe a ${TEAM[s2.runnerUp].name} (2° de la Segunda Nacional).`, 'info', ninth);
  }
  finalizeRwc(y: number) {
    const list = [...new Set(this.s.rwc.direct)];
    const fqt = this.s.comps.find(c => c.id === 'q_rep');
    const o = fqt ? (this.qualOrder(fqt) || this.table(fqt).map(x => x.team)) : [];
    const winner = o.find(t => !list.includes(t));
    if (winner && list.length < 24) { list.push(winner); this.news(`🌍 ${TEAM[winner].name} gana el Torneo de Repechaje Final y completa los 24 del Mundial ${y}.`, 'good', winner); }
    for (const t of this.rankingList()) if (list.length < 24 && t !== 'ARX' && !list.includes(t)) list.push(t);
    this.s.rwc.qualified[y] = list.slice(0, 24);
  }

  // ---------- temporada ----------
  ccTeams(): string[] {
    const pick = (id: string) => {
      const prev = this.s.comps.find(c => c.id === id);
      const list = prev && prev.fixtures.some(f => f.played) ? this.table(prev).map(s => s.team) : COMP[id].teams.slice().sort((a, b) => TEAM[b].rep - TEAM[a].rep);
      return list.slice(0, 8);
    };
    // intercalar por ranking para sembrar los grupos
    const a = pick('top14'), b = pick('prem'), c = pick('urc'); const out: string[] = [];
    for (let i = 0; i < 8; i++) out.push(a[i], b[i], c[i]);
    return out;
  }
  startSeason(year: number) {
    const cc = this.ccTeams();
    this.s.year = year; this.s.week = 0;
    this.s.comps = [];
    const rk = this.rankingList().filter(n => n !== 'ARX');
    const eu = rk.filter(n => EUROPE.has(n)).slice(0, 6), rest = rk.filter(n => !EUROPE.has(n)).slice(0, 6);
    const ncTeams = [...eu, ...rest];
    const next = rk.filter(n => !ncTeams.includes(n)).slice(0, 12);
    const ga: string[] = [], gb: string[] = [];
    next.forEach((n, i) => ((i % 4 === 0 || i % 4 === 3) ? ga : gb).push(n));
    if (isRwcYear(year + 1) && year + 1 > 2027) this.initQualifying(year + 1);
    for (const def of COMPS) {
      let c: CompState | null;
      if (def.id === 'cc') c = this.makeComp(def, year, cc);
      else if (def.id === 'nc') c = this.makeComp(def, year, ncTeams, [{ name: 'Grupo Norte', teams: eu }, { name: 'Grupo Sur', teams: rest }]);
      else if (def.id === 'ncup') c = this.makeComp(def, year, next, [{ name: 'Grupo A', teams: ga }, { name: 'Grupo B', teams: gb }]);
      else if (def.id === 'rwc') { const ts = this.rwcTeams(year); c = isRwcYear(year) ? this.makeComp(def, year, ts, this.rwcDraw(ts, year)) : null; }
      else if (def.id === 'q_po' || def.id === 'q_rep' || def.id === 'arusa_rep') c = null; // se arman cuando terminan los clasificatorios regionales
      else if (def.id.startsWith('q_')) c = this.makeQualifier(def, year);
      else c = this.makeComp(def, year);
      if (c) this.s.comps.push(c);
    }
    for (const p of this.s.players) resetSeasonStats(p);
  }
  endSeason() {
    // ascenso y descenso en Chile: el último del Top 10 baja y sube el campeón de la Segunda Nacional
    const t10 = this.s.comps.find(c => c.id === 'arusa'), s2 = this.s.comps.find(c => c.id === 'arusa2');
    if (t10 && s2 && s2.champion) {
      const tt = this.table(t10).map(x => x.team); const down = tt[tt.length - 1]; const up = s2.champion;
      this.s.leagueTeams = this.s.leagueTeams || {};
      this.s.leagueTeams['arusa'] = t10.teams.filter(t => t !== down).concat(up);
      this.s.leagueTeams['arusa2'] = s2.teams.filter(t => t !== up).concat(down);
      this.news(`⬆️ ${TEAM[up].name} asciende al Top 10 ARUSA y ⬇️ ${TEAM[down].name} desciende a la Segunda Nacional.`, 'info', up);
      // repechaje: si gana el de la Segunda, cambia lugar con el 9° del Top 10
      const rep = this.s.comps.find(c => c.id === 'arusa_rep')?.fixtures[0];
      if (rep?.played) {
        const top = rep.home, low = rep.away; const win = rep.hs! > rep.as! ? rep.home : rep.away;
        if (win === low) {
          this.s.leagueTeams['arusa'] = this.s.leagueTeams['arusa'].filter(t => t !== top).concat(low);
          this.s.leagueTeams['arusa2'] = this.s.leagueTeams['arusa2'].filter(t => t !== low).concat(top);
          this.news(`⬆️ ${TEAM[low].name} gana el repechaje y sube al Top 10; ⬇️ ${TEAM[top].name} baja a la Segunda Nacional.`, 'info', low);
        } else this.news(`${TEAM[top].name} gana el repechaje y se mantiene en el Top 10.`, 'info', top);
      }
    }
    // envejecer, retirar, contratos y juveniles
    const retired: Player[] = [];
    for (const p of this.s.players) {
      p.age++;
      if (p.age >= 31) for (const k of Object.keys(p.a) as AttrKey[]) if (k !== 'dis' && k !== 'kck') p.a[k] = Math.max(20, p.a[k] - this.rng.range(0, (p.age - 30) * 0.9));
      const retire = p.age >= 38 || (p.age >= 33 && this.rng.chance((p.age - 32) * 0.18)) || (!p.club && p.age >= 31 && this.rng.chance(0.3));
      if (retire) { retired.push(p); continue; }
      p.contract--;
      p.form = 0; p.fit = 100; p.susp = 0;
    }
    const gone = new Set(retired.map(p => p.id));
    for (const p of retired) if (p.real && ovr(p) > 80) this.news(`${p.fn} ${p.ln} anunció su retiro.`, 'info', p.club || undefined);
    this.s.players = this.s.players.filter(p => !gone.has(p.id));
    this.reindex();
    for (const p of this.s.players) {
      if (p.contract <= 0 && p.club && !TEAM[p.club]?.national) {
        // el club del usuario: si no le renovó durante el último año, el jugador se va libre
        if (p.club === this.userClub()) { this.news(`${p.fn} ${p.ln} terminó su contrato y se fue de ${TEAM[p.club].name}: ahora es agente libre.`, 'transfer', p.club); p.club = null; p.contract = 0; continue; }
        if (this.rng.chance(0.72)) { p.contract = 1 + this.rng.int(3); p.wage = baseWage(p); }
        else { p.club = null; p.contract = 0; }
      }
    }
    this.invalidate();
    // juveniles y relleno de planteles de la IA
    for (const t of TEAMS) {
      if (t.national || t.gone) continue;
      const isUser = this.userClub() === t.id;
      const club = this.s.clubs[t.id];
      const youth = 2 + (isUser ? club.infra.academy - 1 : this.rng.int(2));
      for (let i = 0; i < youth; i++) {
        const pos = this.rng.pick(POSITIONS);
        const nat = this.rng.chance(0.85) ? t.nat : pickNat(this.rng, t.nat);
        // el potencial depende de la camada del país, del nivel del club y (para el usuario) de su academia
        const p = this.makeYouth(nat, pos, this.youthPot(nat, t.rep, isUser ? (club.infra.academy - 2) * 2 : 0), t.id);
        this.s.players.push(p);
        if (isUser) this.news(`Sube desde la academia: ${p.fn} ${p.ln} (${p.pos}, ${p.age} años, potencial ${p.pot}).`, 'good', t.id);
      }
    }
    this.evolveTalent();
    this.ensureNationPools();
    this.reindex();
    this.aiTransfers(25);
    this.aiSignFreeAgents(0.35);
    for (const t of TEAMS) if (!t.national && !t.gone && this.userClub() !== t.id) this.aiFillSquad(t.id);
    // nuevos agentes libres para que el mercado no se vacíe
    const nFree = this.s.players.filter(p => !p.club).length;
    for (let i = nFree; i < 220; i++) this.s.players.push(makePlayer(this.rng, this.s.nextPid++, { nat: pickNat(this.rng, this.rng.pick(['FRA', 'ENG', 'RSA', 'NZL', 'AUS', 'ARG', 'FIJ', 'IRE', 'ITA', 'SCO', 'JPN', 'GEO'])), pos: this.rng.pick(POSITIONS), ovr: 58 + this.rng.range(0, 18), club: null }));
    this.reindex();
    if (isRwcYear(this.s.year + 1) && this.s.year + 1 > 2027) this.finalizeRwc(this.s.year + 1);
    this.startSeason(this.s.year + 1);
  }
  /** Los clubes de la IA fichan agentes libres que les sirven: mejores que el último de su puesto y acordes a su nivel.
   *  chance: probabilidad de que cada agente libre interesante firme en esta pasada (no todos encuentran club). */
  aiSignFreeAgents(chance: number) {
    const user = this.userClub();
    const fas = this.s.players.filter(p => !p.club && p.age <= 34 && p.inj < 8).sort((a, b) => ovr(b) - ovr(a));
    if (!fas.length) return;
    // por club: tamaño del plantel y el peor de cada puesto
    type CI = { t: TeamDef; size: number; worst: Record<string, Player | undefined>; count: Record<string, number> };
    const info = new Map<string, CI>();
    for (const t of TEAMS) if (!t.national && !t.gone && t.id !== user) info.set(t.id, { t, size: 0, worst: {}, count: {} });
    for (const p of this.s.players) {
      const ci = p.club ? info.get(p.club) : undefined; if (!ci) continue;
      ci.size++; ci.count[p.pos] = (ci.count[p.pos] || 0) + 1;
      const w0 = ci.worst[p.pos]; if (!w0 || ovr(p) < ovr(w0)) ci.worst[p.pos] = p;
    }
    let signed = 0;
    const notable: { o: number; text: string; team: string }[] = [];
    for (const fa of fas) {
      if (!this.rng.chance(chance)) continue;
      const o = ovr(fa);
      // clubes a los que les sirve y que le pueden ofrecer algo acorde (ni muy por encima ni muy por debajo de su nivel)
      const cands = [...info.values()].filter(ci => {
        if (o > ci.t.rep + 3 || o < ci.t.rep - 18) return false;
        const wp = ci.worst[fa.pos]; const short = (ci.count[fa.pos] || 0) < SQUAD_TEMPLATE[fa.pos];
        if (ci.size >= 52) return !!wp && o > ovr(wp) + 4; // plantel lleno: solo si es claramente mejor que el último del puesto
        return short || !wp || o > ovr(wp) + 1;
      });
      if (!cands.length) continue;
      // prefiere clubes de su país y los de más nivel
      cands.sort((a, b) => (Number(b.t.nat === fa.nat) * 6 + b.t.rep) - (Number(a.t.nat === fa.nat) * 6 + a.t.rep));
      const ci = this.rng.pick(cands.slice(0, 3));
      if (ci.size >= 52) { const out = ci.worst[fa.pos]!; out.club = null; out.contract = 0; ci.size--; ci.count[fa.pos]--; }
      fa.club = ci.t.id; fa.contract = 1 + this.rng.int(fa.age >= 32 ? 1 : 3); fa.wage = baseWage(fa);
      ci.size++; ci.count[fa.pos] = (ci.count[fa.pos] || 0) + 1;
      const wp = ci.worst[fa.pos]; if (!wp || !wp.club || o < ovr(wp)) ci.worst[fa.pos] = fa;
      if (o >= 80) notable.push({ o, text: `✍️ ${ci.t.name} ficha a ${fa.fn} ${fa.ln} (${fa.pos}, ${o}), que estaba libre.`, team: ci.t.id });
      signed++;
    }
    // en las noticias, solo los fichajes más importantes
    notable.sort((a, b) => b.o - a.o).slice(0, chance > 0.2 ? 3 : 2).forEach(n => this.news(n.text, 'transfer', n.team));
    if (signed) this.invalidate();
  }
  /** Traspasos pagados entre clubes de la IA: los clubes grandes compran a los mejores de clubes más chicos */
  aiTransfers(count: number) {
    const user = this.userClub();
    const clubs = TEAMS.filter(t => !t.national && !t.gone && t.id !== user && t.rep >= 66);
    const notable: { o: number; text: string; team: string }[] = [];
    for (let i = 0; i < count; i++) {
      const buyer = this.rng.pick(clubs);
      const sq = this.squad(buyer.id);
      if (sq.length >= 55) continue;
      const pos = this.rng.pick(POSITIONS);
      const mine = sq.filter(p => p.pos === pos).map(ovr).sort((a, b) => b - a);
      const bar = mine[1] ?? mine[0] ?? 0; // tiene que pelear el puesto de titular
      const cands = this.s.players.filter(p => p.club && p.club !== user && p.club !== buyer.id && p.pos === pos && !TEAM[p.club]?.national && !TEAM[p.club]?.gone
        && TEAM[p.club].rep < buyer.rep - 2 && p.age <= 31 && p.inj === 0 && ovr(p) > bar && ovr(p) <= buyer.rep + 4);
      if (!cands.length) continue;
      const p = this.rng.pick(cands.sort((a, b) => ovr(b) - ovr(a)).slice(0, 5));
      const o = ovr(p); const from = p.club!;
      const fee = Math.round(Math.max(0.05, ((o - 55) ** 2 / 300) * (p.age <= 25 ? 1.3 : p.age >= 29 ? 0.7 : 1) * (0.8 + Math.max(0, p.contract) * 0.15)) * 100) / 100;
      p.club = buyer.id; p.contract = 2 + this.rng.int(3); p.wage = baseWage(p);
      if (o >= 81 || fee >= 3) notable.push({ o, text: `💸 ${buyer.name} compra a ${p.fn} ${p.ln} (${p.pos}, ${o}) a ${TEAM[from].name} por ${fee.toFixed(2)} M€.`, team: buyer.id });
    }
    notable.sort((a, b) => b.o - a.o).slice(0, count > 5 ? 3 : 2).forEach(n => this.news(n.text, 'transfer', n.team));
    if (notable.length || count) this.invalidate();
  }
  aiFillSquad(team: string) {
    const t = TEAM[team]; const sq = this.squad(team);
    for (const pos of POSITIONS) {
      const have = sq.filter(p => p.pos === pos).length;
      for (let i = have; i < SQUAD_TEMPLATE[pos]; i++) {
        // fichar al mejor agente libre que le alcance, o crear uno
        const fa = this.s.players.filter(p => !p.club && p.pos === pos && ovr(p) <= t.rep + 2).sort((a, b) => ovr(b) - ovr(a))[0];
        if (fa && ovr(fa) >= t.rep - 20) { fa.club = team; fa.contract = 1 + this.rng.int(3); fa.wage = baseWage(fa); }
        else this.s.players.push(makePlayer(this.rng, this.s.nextPid++, { nat: pickNat(this.rng, t.nat), pos, ovr: t.rep - 16 + this.rng.range(-4, 3), age: 24 + this.rng.int(8), club: team }));
      }
    }
    // recortar planteles muy grandes
    const all = this.s.players.filter(p => p.club === team);
    if (all.length > 60) all.sort((a, b) => ovr(a) - ovr(b)).slice(0, all.length - 56).forEach(p => { p.club = null; });
    this.invalidate();
  }
}

export function seasonLabel(year: number, def: CompDef) {
  const calendarYear = ['srp', 'sra', 'sixn', 'jl1'].includes(def.id) ? year + 1 : ['nc', 'ncup', 'trc', 'rwc', 'sud', 'currie'].includes(def.id) ? year : def.id.startsWith('q_') ? year + 1 : null;
  return calendarYear != null ? String(calendarYear) : `${year}/${String(year + 1).slice(2)}`;
}

function isKO(f: Fixture) { return !f.leg && f.stage !== 'R' && !f.stage.startsWith('Grupo') && !f.stage.startsWith('Pool') && f.stage !== 'Fecha'; }
function bracketOrder(n: number): number[] {
  let o = [1, 2];
  while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap(x => [x, m - x]); }
  return o;
}
function snake<T>(arr: T[], n: number): T[][] {
  const out: T[][] = Array.from({ length: n }, () => []);
  arr.forEach((x, i) => { const r = Math.floor(i / n); const k = r % 2 === 0 ? i % n : n - 1 - (i % n); out[k].push(x); });
  return out;
}
export function roundRobin(teams: string[], legs: 1 | 2, rng: RNG): [string, string][][] {
  // método clásico (Berger): el fijo alterna local y visita, y los demás pares también, así nadie encadena muchos partidos iguales
  const t = rng.shuffle(teams.slice()); if (t.length % 2) t.push('BYE');
  const n = t.length, m = n - 1; const rounds: [string, string][][] = [];
  for (let r = 0; r < m; r++) {
    const pairs: [string, string][] = [];
    const push = (a: string, b: string) => { if (a !== 'BYE' && b !== 'BYE') pairs.push([a, b]); };
    push(...(r % 2 === 0 ? [t[r], t[m]] : [t[m], t[r]]) as [string, string]);
    for (let k = 1; k < n / 2; k++) {
      const a = t[(r + k) % m], b = t[(r - k + m) % m];
      push(...(k % 2 === 1 ? [a, b] : [b, a]) as [string, string]);
    }
    rounds.push(pairs);
  }
  if (legs === 2) { const back = rounds.map(r => r.map(([a, b]) => [b, a] as [string, string])); return [...rounds, ...back]; }
  return rounds;
}
const NCLUBS: Record<string, number> = {};
for (const t of TEAMS) if (!t.national && !t.gone && t.rep >= 58) NCLUBS[t.nat] = (NCLUBS[t.nat] || 0) + 1; // solo clubes profesionales
const nClubs = (nat: string) => NCLUBS[nat] || 0;
function pickNat(rng: RNG, clubNat: string): string {
  const mix = CLUB_NAT_MIX[clubNat]; if (!mix) return clubNat;
  let r = rng.next() * mix.reduce((a, b) => a + b[1], 0);
  for (const [n, w] of mix) { r -= w; if (r <= 0) return n; }
  return clubNat;
}

// ---------- creación del mundo ----------
export function createWorld(seed: number, year = 2026): World {
  const rng = new RNG(seed);
  const s: WorldState = { v: 1, seed, rng: seed, year, week: 0, players: [], nextPid: 1, nextFid: 1, clubs: {}, comps: [], history: [], news: [], callups: {}, mode: 'free', career: null, freeComp: null, customs: [], customComps: [], ranking: {}, rwc: { auto: {}, qualified: {}, direct: [], rep: [] } };
  // jugadores reales
  const seen = new Set<string>();
  for (const line of REAL_PLAYERS_RAW.trim().split('\n')) {
    const [name, nat, pos, club, by, lv, pot, ...at] = line.split('|');
    if (!name || seen.has(name)) continue; seen.add(name);
    const sp = name.indexOf(' ');
    const p = makePlayer(rng, s.nextPid++, { nat, pos: pos as Pos, ovr: +lv, age: year - +by, club: club && TEAM[club] ? club : null, fn: name.slice(0, sp), ln: name.slice(sp + 1), real: true });
    p.contract = 1 + rng.int(4);
    // atributos editados a mano en la base: se usan tal cual
    const nums = at.map(Number);
    if (nums.length >= 9 && nums.slice(0, 9).every(n => n >= 1 && n <= 99)) ATTRS.forEach((k, i) => (p.a[k] = nums[i]));
    if (pot && +pot > 0) p.pot = Math.max(+pot, ovr(p));
    else if (p.age >= 34) p.pot = ovr(p);
    p.wage = baseWage(p);
    s.players.push(p);
  }
  // completar planteles de clubes
  for (const t of TEAMS) if (!t.national && !t.gone) fillClubSquad(s, rng, t);
  // completar selecciones con jugadores de ligas locales
  for (const t of TEAMS) if (t.national && t.id !== 'ARX') fillNation(s, rng, t);
  // Argentina XV: jugadores argentinos de las franquicias
  // agentes libres
  for (let i = 0; i < 180; i++) s.players.push(makePlayer(rng, s.nextPid++, { nat: rng.pick(['FRA', 'ENG', 'RSA', 'NZL', 'AUS', 'ARG', 'FIJ', 'IRE', 'ITA', 'SCO', 'JPN', 'GEO', 'SAM', 'TGA', 'URU', 'CHI']), pos: rng.pick(POSITIONS), ovr: 58 + rng.range(0, 18), club: null }));
  // clubes
  for (const t of TEAMS) s.clubs[t.id] = makeClubState(s, t);
  s.ranking = initialRanking();
  s.rng = rng.s;
  const w = new World(s);
  w.rng.s = rng.s;
  w.startSeason(year);
  return w;
}
const lvl = (rep: number) => Math.max(1, Math.min(5, Math.round((rep - 55) / 9)));
function fillClubSquad(s: WorldState, rng: RNG, t: TeamDef) {
  const have = s.players.filter(p => p.club === t.id);
  for (const pos of POSITIONS) {
    const n = have.filter(p => p.pos === pos).length;
    for (let i = n; i < SQUAD_TEMPLATE[pos]; i++) {
      const depth = i / SQUAD_TEMPLATE[pos];
      const target = t.rep - 9 - depth * 8 + rng.range(-4, 3);
      s.players.push(makePlayer(rng, s.nextPid++, { nat: pickNat(rng, t.nat), pos, ovr: target, club: t.id }));
    }
  }
}
function fillNation(s: WorldState, rng: RNG, t: TeamDef) {
  for (const pos of POSITIONS) {
    const good = s.players.filter(p => p.nat === t.id && p.pos === pos && ovr(p) >= t.rep - 10).length;
    const need = ({ P: 6, H: 3, L: 5, F: 5, N: 2, SH: 3, FH: 2, C: 4, W: 5, FB: 2 } as Record<Pos, number>)[pos];
    // nivel de un internacional de ese país: en los países chicos la selección está por encima del nivel general de su rugby
    const off = Math.max(-8, Math.min(5, (75 - t.rep) * 0.4));
    for (let i = good; i < need; i++) s.players.push(makePlayer(rng, s.nextPid++, { nat: t.id, pos, ovr: t.rep + off - 3 - i * 2 + rng.range(-2, 2), club: null }));
  }
}
const rankPoints = (t: TeamDef) => Math.round((40 + (t.rep - 44) * 0.95) * 100) / 100;
function makeClubState(s: WorldState, t: TeamDef): ClubState {
  const wages = s.players.filter(p => p.club === t.id).reduce((a, p) => a + p.wage, 0) / 1000;
  return {
    id: t.id, tactics: { ...DEFAULT_TACTICS, style: t.rep > 85 ? 'expansive' : t.nat === 'RSA' || t.nat === 'FRA' ? 'forwards' : 'balanced' },
    lineup: null, cash: Math.round((wages * 0.25 + t.rep / 20) * 10) / 10, rep: t.rep,
    infra: { stadium: lvl(t.rep), training: lvl(t.rep), academy: lvl(t.rep - 4), medical: lvl(t.rep - 2) },
    fans: Math.round(40 + t.rep / 2), sponsor: null,
  };
}
/** Puntos iniciales del ranking según el nivel de cada selección */
function initialRanking(): Record<string, number> {
  const r: Record<string, number> = {};
  for (const t of TEAMS) if (t.national && t.id !== 'ARX') r[t.id] = rankPoints(t);
  return r;
}

export { FORWARDS, WEIGHTS, ovrAt };
