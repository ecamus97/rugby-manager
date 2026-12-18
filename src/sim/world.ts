// Mundo: jugadores, clubes, competencias, calendario y temporadas
import { TEAMS, TEAM, type TeamDef } from '../data/teams';
import { COMPS, COMP, SEASON_WEEKS, EUROPE, QUALIFIERS, RWC_HOSTS, isRwcYear, registerCustom, type CompDef, type CustomDef } from '../data/competitions';
import { REAL_PLAYERS_RAW } from '../data/realPlayers';
import { CLUB_NAT_MIX, BROKEN_SURNAMES, namePool } from '../data/names';
import { RNG } from './rng';
import { makePlayer, ovr, matchOvr, ovrAt, resetSeasonStats, weeklyDevelopment, baseWage, WEIGHTS } from './players';
import { Match, type SideInput } from './engine';
import {
  type Player, type Pos, type Fixture, type Standing, type Tactics, POSITIONS, SLOT_POS, DEFAULT_TACTICS, FORWARDS, type AttrKey,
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
  customs: CustomDef[]; customComps: CompState[];
  ranking: Record<string, number>;
  rwc: { auto: Record<number, string[]>; qualified: Record<number, string[]>; direct: string[]; rep: string[] };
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
    if (!s.players.some(p => p.club === 'cap')) { fillClubSquad(s, this.rng, TEAM['cap']); s.clubs['cap'] = makeClubState(s, TEAM['cap']); }
    for (const c of s.comps) if (c.id === 'nc' && !c.groups.length) {
      c.groups = [{ name: 'Grupo Norte', teams: c.teams.filter(t => EUROPE.has(t)) }, { name: 'Grupo Sur', teams: c.teams.filter(t => !EUROPE.has(t)) }];
    }
    this.reindex();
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
    for (const slot of order) {
      const pos = SLOT_POS[slot];
      let best: Player | null = null, bv = -1e9;
      for (const p of pool) {
        if (used.has(p.id)) continue;
        let v = matchOvr(p, pos);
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
    const ids = this.s.callups[nat];
    const pool = ids ? ids.map(id => this.p(id)).filter(p => this.available(p, true)) : this.selectNation(nat);
    const c = this.s.clubs[nat];
    if (c?.lineup && this.s.mode === 'career') {
      const chosen = c.lineup.map(id => this.pmap.get(id)).filter((p): p is Player => !!p && pool.includes(p));
      if (chosen.length === 23) return chosen;
    }
    return this.autoLineup(pool);
  }
  lineupFor(team: string): Player[] { return TEAM[team].national ? this.nationLineup(team) : this.clubLineup(team); }
  teamStrength(team: string): number {
    const lu = this.lineupFor(team).slice(0, 15);
    if (!lu.length) return 0;
    return lu.reduce((a, p, i) => a + matchOvr(p, SLOT_POS[i]), 0) / lu.length;
  }
  sideInput(team: string, lineup?: Player[]): SideInput {
    const t = TEAM[team]; const c = this.s.clubs[team];
    return { team, name: t.name, short: t.short, color: t.col[0], color2: t.col[1], players: lineup || this.lineupFor(team), tactics: { ...(c?.tactics || DEFAULT_TACTICS) } };
  }

  // ---------- semana ----------
  fixturesOfWeek(week = this.s.week): { comp: CompState; f: Fixture }[] {
    const out: { comp: CompState; f: Fixture }[] = [];
    for (const c of this.s.comps) for (const f of c.fixtures) if (f.week === week && !f.played) out.push({ comp: c, f });
    return out;
  }
  prepareWeek() {
    this.buildRepechage();
    for (const c of this.s.comps) this.ensureStage(c);
    // convocatorias de las selecciones que juegan esta semana
    this.s.callups = {};
    const nations = new Set<string>();
    for (const { f } of this.fixturesOfWeek()) for (const t of [f.home, f.away]) if (TEAM[t].national) nations.add(t);
    for (const n of nations) if (n !== 'ARX') this.s.callups[n] = this.selectNation(n).map(p => p.id);
    if (nations.has('ARX')) this.s.callups['ARX'] = this.selectNation('ARX').map(p => p.id);
    this.invalidate();
  }
  playFixture(comp: CompState, f: Fixture, m?: Match): Match {
    const knockout = f.stage !== 'R' && !f.stage.startsWith('Grupo') && !f.stage.startsWith('Pool') && f.stage !== 'Fecha';
    if (!m) {
      m = new Match(this.sideInput(f.home), this.sideInput(f.away), { seed: this.rng.int(1e9), knockout, neutral: !!f.neutral });
      m.simulate();
    }
    this.applyResult(comp, f, m);
    return m;
  }
  newMatch(comp: CompState, f: Fixture, homeLineup?: Player[], awayLineup?: Player[]): Match {
    const knockout = f.stage !== 'R' && !f.stage.startsWith('Grupo') && !f.stage.startsWith('Pool') && f.stage !== 'Fecha';
    return new Match(this.sideInput(f.home, homeLineup), this.sideInput(f.away, awayLineup), { seed: this.rng.int(1e9), knockout, neutral: !!f.neutral });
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
    const teams = teamsOverride || def.teams.slice();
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
      const groups = snake(seeded, 6).map((ts, i) => ({ name: `Grupo ${'ABCDEF'[i]}`, teams: ts }));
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
      if (fmt.playoff === 'sf') {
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
    if (fin) { c.champion = fin.hs! > fin.as! ? fin.home : fin.away; c.runnerUp = fin.hs! > fin.as! ? fin.away : fin.home; }
    else if (def.format.kind === 'league' && def.format.playoff === 'none' && c.fixtures.length && c.fixtures.every(f => f.played)) {
      const t = this.table(c); c.champion = t[0].team; c.runnerUp = t[1]?.team || null;
    }
    if (c.id === 'rwc' && c.champion) this.s.rwc.auto[c.year + 4] = Object.keys(c.seeds);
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
  /** Clasificados directos al Mundial y: los 16 de octavos del Mundial anterior y el anfitrión */
  rwcDirect(y: number): string[] {
    const auto = this.s.rwc.auto[y] || this.rankingList().filter(n => n !== 'ARX').slice(0, 16);
    return [...new Set([...auto, this.rwcHost(y)])];
  }
  makeQualifier(def: CompDef, year: number): CompState | null {
    const q = QUALIFIERS.find(x => x.id === def.id); const weeks = def.weeks(year); if (!q || !weeks) return null;
    if (def.id === QUALIFIERS[0].id) { this.s.rwc.direct = this.rwcDirect(year + 1); this.s.rwc.rep = []; }
    const direct = new Set(this.s.rwc.direct);
    const rk = this.rankingList();
    const maxTeams = def.format.kind === 'league' && def.format.legs === 2 ? Math.floor(weeks.length / 2) + 1 : weeks.length + 1;
    const cand = q.teams.filter(t => !direct.has(t)).sort((a, b) => rk.indexOf(a) - rk.indexOf(b)).slice(0, maxTeams);
    if (cand.length === 1) { this.s.rwc.direct.push(cand[0]); return null; }
    if (cand.length < 2) return null;
    return this.makeComp(def, year, cand);
  }
  /** Cuando terminan los regionales: reparte cupos y arma el repechaje */
  buildRepechage() {
    const def = COMP['q_rep']; const weeks = def.weeks(this.s.year); if (!weeks || this.s.week !== weeks[0]) return;
    if (this.s.comps.some(c => c.id === 'q_rep')) return;
    const rep: string[] = [];
    for (const q of QUALIFIERS) {
      const c = this.s.comps.find(x => x.id === q.id); if (!c) continue;
      const t = this.table(c).map(s => s.team);
      const won = t.slice(0, q.direct); this.s.rwc.direct.push(...won);
      if (t[q.direct]) rep.push(t[q.direct]);
      this.news(`🌍 Al Mundial ${this.s.year + 1} desde el ${COMP[q.id].name.toLowerCase()}: ${won.map(x => TEAM[x].name).join(' y ')}.${t[q.direct] ? ` ${TEAM[t[q.direct]].name} va al repechaje.` : ''}`, 'good');
    }
    this.s.rwc.rep = rep;
    if (rep.length >= 2) { const c = this.makeComp(def, this.s.year, rep); if (c) this.s.comps.push(c); }
  }
  finalizeRwc(y: number) {
    const list = [...new Set(this.s.rwc.direct)];
    const rep = this.s.comps.find(c => c.id === 'q_rep');
    const repOrder = rep ? this.table(rep).map(s => s.team) : this.s.rwc.rep;
    for (const t of repOrder) if (list.length < 24 && !list.includes(t)) list.push(t);
    for (const t of this.rankingList()) if (list.length < 24 && t !== 'ARX' && !list.includes(t)) list.push(t);
    this.s.rwc.qualified[y] = list.slice(0, 24);
    if (repOrder.length) this.news(`🌍 ${TEAM[repOrder[0]].name} gana el repechaje y completa los 24 del Mundial ${y}.`, 'good');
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
    for (const def of COMPS) {
      let c: CompState | null;
      if (def.id === 'cc') c = this.makeComp(def, year, cc);
      else if (def.id === 'nc') c = this.makeComp(def, year, ncTeams, [{ name: 'Grupo Norte', teams: eu }, { name: 'Grupo Sur', teams: rest }]);
      else if (def.id === 'ncup') c = this.makeComp(def, year, next, [{ name: 'Grupo A', teams: ga }, { name: 'Grupo B', teams: gb }]);
      else if (def.id === 'rwc') c = isRwcYear(year) ? this.makeComp(def, year, this.rwcTeams(year)) : null;
      else if (def.id === 'q_rep') c = null; // se arma cuando terminan los clasificatorios regionales
      else if (def.id.startsWith('q_')) c = this.makeQualifier(def, year);
      else c = this.makeComp(def, year);
      if (c) this.s.comps.push(c);
    }
    for (const p of this.s.players) resetSeasonStats(p);
  }
  endSeason() {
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
        if (this.s.mode === 'career' && p.club === this.s.career?.team) continue; // el usuario decide
        if (this.rng.chance(0.72)) { p.contract = 1 + this.rng.int(3); p.wage = baseWage(p); }
        else { p.club = null; p.contract = 0; }
      }
    }
    this.invalidate();
    // juveniles y relleno de planteles de la IA
    for (const t of TEAMS) {
      if (t.national) continue;
      const isUser = this.s.mode === 'career' && this.s.career?.team === t.id;
      const club = this.s.clubs[t.id];
      const youth = 2 + (isUser ? club.infra.academy - 1 : this.rng.int(2));
      for (let i = 0; i < youth; i++) {
        const pos = this.rng.pick(POSITIONS);
        const p = makePlayer(this.rng, this.s.nextPid++, { nat: this.rng.chance(0.85) ? t.nat : pickNat(this.rng, t.nat), pos, ovr: t.rep - 22 + this.rng.range(-4, 6) + (isUser ? club.infra.academy * 1.5 : 0), age: 18 + this.rng.int(2), club: t.id });
        p.pot = Math.min(97, ovr(p) + 10 + this.rng.int(14) + (isUser ? club.infra.academy * 2 : 0));
        p.contract = 3;
        this.s.players.push(p);
        if (isUser) this.news(`Sube desde la academia: ${p.fn} ${p.ln} (${p.pos}, ${p.age} años, potencial ${p.pot}).`, 'good', t.id);
      }
    }
    this.reindex();
    for (const t of TEAMS) if (!t.national && !(this.s.mode === 'career' && this.s.career?.team === t.id)) this.aiFillSquad(t.id);
    // nuevos agentes libres para que el mercado no se vacíe
    const nFree = this.s.players.filter(p => !p.club).length;
    for (let i = nFree; i < 220; i++) this.s.players.push(makePlayer(this.rng, this.s.nextPid++, { nat: pickNat(this.rng, this.rng.pick(['FRA', 'ENG', 'RSA', 'NZL', 'AUS', 'ARG', 'FIJ', 'IRE', 'ITA', 'SCO', 'JPN', 'GEO'])), pos: this.rng.pick(POSITIONS), ovr: 58 + this.rng.range(0, 18), club: null }));
    this.reindex();
    if (isRwcYear(this.s.year + 1) && this.s.year + 1 > 2027) this.finalizeRwc(this.s.year + 1);
    this.startSeason(this.s.year + 1);
  }
  aiFillSquad(team: string) {
    const t = TEAM[team]; const sq = this.squad(team);
    for (const pos of POSITIONS) {
      const have = sq.filter(p => p.pos === pos).length;
      for (let i = have; i < SQUAD_TEMPLATE[pos]; i++) {
        // fichar al mejor agente libre que le alcance, o crear uno
        const fa = this.s.players.filter(p => !p.club && p.pos === pos && ovr(p) <= t.rep + 2).sort((a, b) => ovr(b) - ovr(a))[0];
        if (fa && ovr(fa) >= t.rep - 20) { fa.club = team; fa.contract = 1 + this.rng.int(3); fa.wage = baseWage(fa); }
        else this.s.players.push(makePlayer(this.rng, this.s.nextPid++, { nat: pickNat(this.rng, t.nat), pos, ovr: t.rep - 12 + this.rng.range(-4, 4), club: team }));
      }
    }
    // recortar planteles muy grandes
    const all = this.s.players.filter(p => p.club === team);
    if (all.length > 44) all.sort((a, b) => ovr(a) - ovr(b)).slice(0, all.length - 42).forEach(p => { p.club = null; });
    this.invalidate();
  }
}

export function seasonLabel(year: number, def: CompDef) {
  const calendarYear = ['srp', 'sra', 'sixn', 'jl1'].includes(def.id) ? year + 1 : ['nc', 'ncup', 'trc', 'rwc', 'sud', 'currie'].includes(def.id) ? year : def.id.startsWith('q_') ? year + 1 : null;
  return calendarYear != null ? String(calendarYear) : `${year}/${String(year + 1).slice(2)}`;
}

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
  const t = rng.shuffle(teams.slice()); if (t.length % 2) t.push('BYE');
  const n = t.length; const rounds: [string, string][][] = [];
  const arr = t.slice();
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a === 'BYE' || b === 'BYE') continue;
      pairs.push((r + i) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    arr.splice(1, 0, arr.pop()!);
  }
  if (legs === 2) { const back = rounds.map(r => r.map(([a, b]) => [b, a] as [string, string])); return [...rounds, ...back]; }
  return rounds;
}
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
    const [name, nat, pos, club, by, lv] = line.split('|');
    if (!name || seen.has(name)) continue; seen.add(name);
    const sp = name.indexOf(' ');
    const p = makePlayer(rng, s.nextPid++, { nat, pos: pos as Pos, ovr: +lv, age: year - +by, club: club && TEAM[club] ? club : null, fn: name.slice(0, sp), ln: name.slice(sp + 1), real: true });
    p.contract = 1 + rng.int(4);
    if (p.age >= 34) p.pot = +lv;
    s.players.push(p);
  }
  // completar planteles de clubes
  for (const t of TEAMS) if (!t.national) fillClubSquad(s, rng, t);
  // completar selecciones con jugadores de ligas locales
  for (const t of TEAMS) {
    if (!t.national || t.id === 'ARX') continue;
    for (const pos of POSITIONS) {
      const good = s.players.filter(p => p.nat === t.id && p.pos === pos && ovr(p) >= t.rep - 14).length;
      const need = ({ P: 6, H: 3, L: 5, F: 5, N: 2, SH: 3, FH: 2, C: 4, W: 5, FB: 2 } as Record<Pos, number>)[pos];
      for (let i = good; i < need; i++) s.players.push(makePlayer(rng, s.nextPid++, { nat: t.id, pos, ovr: t.rep - 7 - i * 2.5 + rng.range(-3, 3), club: null }));
    }
  }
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
  for (const t of TEAMS) if (t.national && t.id !== 'ARX') r[t.id] = Math.round((40 + (t.rep - 44) * 0.95) * 100) / 100;
  return r;
}

export { FORWARDS, WEIGHTS, ovrAt };
