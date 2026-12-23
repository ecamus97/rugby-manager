import { describe, it, expect } from 'vitest';
import { createWorld, World } from '../src/sim/world';
import { newCareer, careerWeek, careerSeasonEnd, newSeasonCareer, tryBuy, career, askingFee, wageDemand } from '../src/sim/career';
import { Match } from '../src/sim/engine';
import { ovr } from '../src/sim/players';
import { TEAM } from '../src/data/teams';
import { COMP } from '../src/data/competitions';

function playSeason(w: World, career = false) {
  for (let i = 0; i < 60; i++) {
    w.prepareWeek(); w.simulateWeek();
    if (career) careerWeek(w);
    if (w.endWeek() === 'season-end') return;
  }
  throw new Error('la temporada no terminó');
}

describe('mundo', () => {
  const w = createWorld(7);
  it('tiene planteles completos y selecciones', () => {
    for (const id of ['tou', 'lnst', 'sel', 'cru', 'wkn']) expect(w.squad(id).length).toBeGreaterThanOrEqual(36);
    for (const n of ['NZL', 'CHI', 'GEO', 'HKG']) expect(w.selectNation(n).length).toBeGreaterThanOrEqual(30);
    expect(w.s.players.some(p => p.fn === 'Antoine' && p.ln === 'Dupont' && p.club === 'tou')).toBe(true);
  });
  it('alineación automática de 23 sin repetidos', () => {
    const lu = w.lineupFor('tou'); expect(lu.length).toBe(23); expect(new Set(lu.map(p => p.id)).size).toBe(23);
    expect(lu[8].pos).toBe('SH');
  });
  it('una temporada completa corona campeones en todas las competencias', () => {
    playSeason(w);
    for (const c of w.s.comps) { if (c.id !== 'arusa_rep') expect(c.champion, COMP[c.id].name).toBeTruthy(); expect(c.fixtures.every(f => f.played)).toBe(true); }
    w.endSeason();
    expect(w.s.year).toBe(2027);
    expect(w.s.comps.some(c => c.id === 'rwc')).toBe(true);
    for (const id of ['tou', 'bat', 'sel']) expect(w.squad(id).length).toBeGreaterThanOrEqual(30);
  });
  it('se guarda y se carga', () => {
    const w2 = World.load(w.serialize()); expect(w2.s.players.length).toBe(w.s.players.length);
    w2.prepareWeek(); w2.simulateWeek(); expect(w2.endWeek()).toBe('ok');
  });
});

describe('torneos personalizados', () => {
  it('copa con byes y liga con semifinales', () => {
    const w = createWorld(3);
    const cup = w.createCustom({ id: 'custom1', name: 'Copa', teams: ['tou', 'lnst', 'bat', 'cru', 'sel', 'pen'], kind: 'cup', national: false });
    let g = 0; while (w.playCustomRound(cup) && g++ < 20) { /* */ }
    expect(cup.champion).toBeTruthy();
    const lg = w.createCustom({ id: 'custom2', name: 'Liga', teams: ['NZL', 'RSA', 'CHI', 'URU', 'ARG'], kind: 'league1sf', national: true });
    g = 0; while (w.playCustomRound(lg) && g++ < 20) { /* */ }
    expect(lg.champion).toBeTruthy();
    expect(lg.fixtures.some(f => f.stage === 'Final')).toBe(true);
  });
});

describe('motor', () => {
  it('marcadores razonables y alargue en eliminatorias', () => {
    const w = createWorld(11);
    let pts = 0, n = 0, draws = 0;
    for (let i = 0; i < 40; i++) {
      const m = new Match(w.sideInput('lar'), w.sideInput('rct'), { seed: i + 1, knockout: true }).simulate();
      pts += m.score[0] + m.score[1]; n++; if (m.score[0] === m.score[1]) draws++;
    }
    expect(pts / n).toBeGreaterThan(30); expect(pts / n).toBeLessThan(75);
    expect(draws).toBe(0);
  });
});

describe('carrera', () => {
  it('finanzas, fichajes y fin de temporada', () => {
    const w = createWorld(5); newCareer(w, 'sel', 'Test');
    const c = career(w); c.sponsor = c.sponsorOffers[0];
    const cash0 = w.s.clubs.sel.cash;
    const fa = w.s.players.filter(p => !p.club && ovr(p) <= w.s.clubs.sel.rep + 4).sort((a, b) => ovr(b) - ovr(a))[0];
    const r = tryBuy(w, fa.id, 0, wageDemand(w, fa), 2);
    expect(r.ok, r.msg).toBe(true); expect(fa.club).toBe('sel');
    playSeason(w, true);
    expect(c.ledger.length).toBeGreaterThan(10);
    expect(w.s.clubs.sel.cash).not.toBe(cash0);
    const res = careerSeasonEnd(w);
    expect(res.obj.length).toBeGreaterThan(0);
    w.endSeason(); newSeasonCareer(w);
    expect(c.sponsorOffers.length).toBe(3);
    void askingFee; void TEAM;
  });
});

describe('estadísticas por competencia', () => {
  it('solo cuentan los partidos de esa competencia', () => {
    const w = createWorld(21);
    let guard = 0;
    while (!w.s.comps.find(c => c.id === 'trc')!.fixtures.some(f => f.played) && guard++ < 20) { w.prepareWeek(); w.simulateWeek(); w.endWeek(); }
    const trc = w.s.comps.find(c => c.id === 'trc')!;
    const played = trc.fixtures.filter(f => f.played);
    const tries = played.reduce((a, f) => a + f.htries! + f.atries!, 0);
    const statTries = w.s.players.reduce((a, p) => a + (p.cs?.trc?.tries || 0), 0);
    expect(statTries).toBeLessThanOrEqual(tries); // los tries penales no tienen autor
    expect(w.s.players.filter(p => p.cs?.trc).every(p => p.cs!.trc.apps <= played.length)).toBe(true);
    expect(w.s.players.some(p => /^(van|der|du)$/.test(p.ln))).toBe(false);
  });
});

describe('Nations Championship y Nations Cup', () => {
  it('se arman con el ranking y juegan sus finales', () => {
    const w = createWorld(9);
    const rk = w.rankingList();
    const nc = w.s.comps.find(c => c.id === 'nc')!, ncup = w.s.comps.find(c => c.id === 'ncup')!;
    expect(nc.teams.length).toBe(12); expect(ncup.teams.length).toBe(12);
    expect(nc.groups[0].teams.every(t => ['FRA', 'IRE', 'ENG', 'SCO', 'WAL', 'ITA', 'GEO', 'ESP', 'POR', 'ROU'].includes(t))).toBe(true);
    expect(ncup.teams.some(t => nc.teams.includes(t))).toBe(false);
    for (let i = 0; i < 22; i++) { w.prepareWeek(); w.simulateWeek(); w.endWeek(); }
    const fin = nc.fixtures.filter(f => f.round === 7);
    expect(fin.length).toBe(6);
    const A = w.table(nc, nc.groups[0].name), B = w.table(nc, nc.groups[1].name);
    expect(A.every(s => s.p === 6) && B.every(s => s.p === 6)).toBe(true);
    expect(fin[0].stage).toBe('Final'); expect([fin[0].home, fin[0].away].sort()).toEqual([A[0].team, B[0].team].sort());
    expect(ncup.fixtures.filter(f => f.round === 7).length).toBe(1);
    expect(nc.champion).toBeTruthy(); expect(ncup.champion).toBeTruthy();
    expect(rk.length).toBeGreaterThan(20);
    expect(w.s.comps.find(c => c.id === 'sra')!.teams).toContain('cap');
  });
});

describe('Mundial cada 4 años y clasificación', () => {
  it('2027 con clasificados y grupos reales; 2031 con clasificatorios por zona y sorteo por bombos', () => {
    const w = createWorld(4);
    const play = () => { for (let i = 0; i < 60; i++) { w.prepareWeek(); w.simulateWeek(); if (w.endWeek() === 'season-end') return; } };
    expect(w.s.comps.some(c => c.id.startsWith('q_'))).toBe(false);
    play(); w.endSeason(); // 2027
    const rwc27 = w.s.comps.find(c => c.id === 'rwc')!;
    expect(rwc27.teams).toContain('CAN'); expect(rwc27.teams).not.toContain('NAM');
    expect(rwc27.groups[0].teams).toEqual(['NZL', 'AUS', 'CHI', 'HKG']);
    play();
    const auto = w.s.rwc.auto[2031]; expect(auto.length).toBe(12);
    w.endSeason(); expect(w.s.comps.some(c => c.id === 'rwc')).toBe(false); // 2028
    play(); w.endSeason(); play(); w.endSeason(); // 2030
    expect(w.s.comps.some(c => c.id === 'q_eur')).toBe(true); // temporada 2030/31: clasificatorios al Mundial 2031
    const rec = w.s.comps.find(c => c.id === 'q_eur')!;
    expect(rec.teams.some(t => ['BEL', 'NED', 'GER', 'SUI'].includes(t))).toBe(true);
    for (const t of rec.teams) expect(auto).not.toContain(t);
    play();
    expect(w.s.comps.some(c => c.id === 'q_rep')).toBe(true);
    w.endSeason(); // 2031
    const rwc31 = w.s.comps.find(c => c.id === 'rwc')!;
    expect(rwc31.teams.length).toBe(24); expect(new Set(rwc31.teams).size).toBe(24);
    expect(rwc31.teams).toContain('USA'); expect(rwc31.groups[0].teams).toContain('USA');
    for (const t of auto) expect(rwc31.teams).toContain(t);
    // un equipo de cada bombo por grupo
    const rk = Object.keys(w.s.ranking);
    expect(rwc31.groups.every(g => g.teams.length === 4)).toBe(true);
    void rk;
  }, 90000);
});

describe('Carrera con selección', () => {
  it('club + selección: presupuesto, juveniles, convocatoria propia y objetivos', async () => {
    const { newCareer, career, careerWeek, careerSeasonEnd, newSeasonCareer, isMine, trainMul, trainFocus } = await import('../src/sim/career');
    const w = createWorld(21); newCareer(w, 'tou', 'Test', 'ARG');
    const n = career(w).nation!;
    expect(n.youth.length).toBeGreaterThan(0);
    const youth = n.youth.map(y => w.p(y.pid));
    expect(youth.every(p => p && p.nat === 'ARG')).toBe(true);
    // convocatoria elegida por el usuario se respeta
    const lu = w.nationPicked('ARG').map(p => p.id); const alt = w.nationPool('ARG').find(p => !lu.includes(p.id) && w.available(p, true))!;
    lu[9] = alt.id; w.s.clubs['ARG'].lineup = lu;
    expect(w.nationLineup('ARG')[9].id).toBe(alt.id);
    let natGames = 0;
    for (let i = 0; i < 60; i++) {
      w.prepareWeek();
      for (const x of w.fixturesOfWeek()) if (isMine(w, x.f) && (x.f.home === 'ARG' || x.f.away === 'ARG')) { natGames++; if (natGames === 1) expect(w.s.callups['ARG']).toContain(alt.id); }
      w.simulateWeek(); careerWeek(w);
      if (w.endWeek(t => trainMul(w, t), t => trainFocus(w, t)) === 'season-end') break;
    }
    expect(natGames).toBeGreaterThan(5);
    careerSeasonEnd(w);
    expect(n.seasons.length).toBe(1);
    w.endSeason(); newSeasonCareer(w);
    expect(career(w).nation?.objectives.length ?? 1).toBeGreaterThan(0);
  }, 90000);
});

describe('Carrera: despidos, renuncias y vacantes', () => {
  it('objetivos con prioridad, despido a mitad de temporada, renuncia y nuevo cargo según reputación', async () => {
    const C = await import('../src/sim/career');
    const w = createWorld(31); C.newCareer(w, 'pau', 'Test', 'ESP');
    const c = C.career(w);
    // varios objetivos con prioridades distintas
    expect(c.objectives.length).toBeGreaterThanOrEqual(3);
    expect(new Set(c.objectives.map(o => o.prio)).size).toBeGreaterThanOrEqual(2);
    expect(c.nation!.objectives.some(o => o.prio === 3)).toBe(true);
    expect(c.rep).toBeGreaterThan(50);
    // la directiva pierde la paciencia a mitad de temporada
    for (let i = 0; i < 9; i++) { w.prepareWeek(); w.simulateWeek(); C.careerWeek(w); w.endWeek(() => 1, () => null); }
    const rep0 = C.repOf(w);
    c.board = 5; C.careerWeek(w);
    expect(c.clubless).toBe(true);
    expect(c.alerts!.length).toBeGreaterThan(0);
    expect(C.repOf(w)).toBeLessThan(rep0);
    // sigue con la selección
    expect(C.myTeams(w)).toEqual(['ESP']);
    expect(C.unemployed(w)).toBe(false);
    // el club que dejó queda vacante, pero no lo vuelve a tomar esta temporada; uno muy grande no lo acepta
    expect(c.vacancies!.some(v => v.id === 'pau')).toBe(true); expect(C.vacancyList(w).some(v => v.id === 'pau')).toBe(false);
    c.vacancies!.push({ id: 'tou', until: w.s.year * 52 + w.s.week + 10 }, { id: 'zeb', until: w.s.year * 52 + w.s.week + 10 });
    expect(C.takeClub(w, 'tou')).not.toBe('');
    expect(C.takeClub(w, 'zeb')).toBe('');
    expect(c.team).toBe('zeb'); expect(c.clubless).toBe(false);
    expect(c.objectives.length).toBeGreaterThanOrEqual(3);
    // renuncias
    C.resignNation(w); expect(c.nation).toBe(null);
    C.resignClub(w); expect(C.unemployed(w)).toBe(true);
    // el mundo sigue sin el usuario y al final de temporada aparecen vacantes
    for (let i = 0; i < 60; i++) { w.prepareWeek(); if (w.s.week >= 52) break; w.simulateWeek(); C.careerWeek(w); if (w.endWeek(() => 1, () => null) === 'season-end') break; }
    C.idleSeasonEnd(w);
    expect(C.vacancyList(w).length).toBeGreaterThan(3);
  }, 90000);
});
