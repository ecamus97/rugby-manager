import './style.css';
import { TEAMS, TEAM, NATION_NAME } from './data/teams';
import { COMPS, COMP, weekLabel, TRANSFER_WEEKS, type CustomDef } from './data/competitions';
import { World, createWorld, seasonLabel, type CompState } from './sim/world';
import { Match, type MEvent } from './sim/engine';
import { ovr, ovrAt, value, fullName, matchOvr } from './sim/players';
import { POS_NAME, POSITIONS, ATTRS, ATTR_NAME, SLOT_POS, SLOT_NAME, type Player, type Fixture, type Tactics, type Pos } from './sim/types';
import {
  newCareer, career, newSeasonCareer, careerWeek, careerSeasonEnd, trainMul, trainFocus, leagueOf, wageBill, SALARY_CAP,
  tryBuy, acceptOffer, releasePlayer, renew, renewCost, askingFee, wageDemand, marketSearch, myFixtures, startUpgrade, upgradeCost,
  INFRA_NAME, INFRA_DESC, TRAIN_FOCUS, canTrade, isMine, mySide, counterOffer, type Infra, type CareerState,
  repOf, ticketEstimate, PRIO_CLASS, PRIO_NAME, vacancyList, unemployed, takeClub, takeNationJob, resignClub, resignNation, idleSeasonEnd,
} from './sim/career';
import { Pitch } from './render/pitch';
import { NINFRA_NAME, NINFRA_DESC, NPROGRAMS, newNation, nationNewSeason, nationUpgradeCost, nationStartUpgrade, grantCost, giveGrant, fedScale, nationBoost, type NInfra, type NProgram } from './sim/nation';
import * as H from './ui/h';

const SAVE = 'rugbyManager.save';
const LIVE_SAVE = 'rugbyManager.live'; // partido en vivo en curso, para retomarlo si la página se recarga
type LiveAction = { step: number; a: 'sub'; slot: number; pid: number } | { step: number; a: 'tac'; k: string; v: string };
interface LiveSave { fid: number; comp: string; seed: number; steps: number; actions: LiveAction[]; kind: 'career' | 'free'; speed: number }
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* */ } },
};
type Screen = 'start' | 'setup' | 'career' | 'free' | 'prep' | 'live' | 'summary' | 'fired';
interface Live {
  m: Match; comp: CompState; f: Fixture; pitch: Pitch | null; queue: MEvent[]; speed: number; paused: boolean; user: number;
  tab: 'feed' | 'stats' | 'teams' | 'tactics'; finished: boolean; subOut: number | null; cur: MEvent | null; until: number; onDone: (m: Match) => void;
  seed: number; steps: number; actions: LiveAction[]; kind: 'career' | 'free'; resumed: boolean;
}
const TACTIC_OPTS: { k: keyof Tactics; n: string; o: [string, string][] }[] = [
  { k: 'style', n: 'Estilo de ataque', o: [['forwards', 'Con los forwards'], ['balanced', 'Equilibrado'], ['expansive', 'Expansivo']] },
  { k: 'kicking', n: 'Juego con el pie', o: [['low', 'Poco'], ['medium', 'Normal'], ['high', 'Mucho']] },
  { k: 'defense', n: 'Defensa', o: [['drift', 'Drift'], ['balanced', 'Equilibrada'], ['rush', 'Presión (rush)']] },
  { k: 'penalties', n: 'Penales', o: [['posts', 'A los palos'], ['balanced', 'Según el caso'], ['corner', 'A la esquina']] },
  { k: 'tempo', n: 'Ritmo', o: [['slow', 'Lento'], ['normal', 'Normal'], ['fast', 'Rápido']] },
  { k: 'bench', n: 'Uso de la banca', o: [['early', 'Temprano'], ['normal', 'Normal'], ['late', 'Tarde']] },
];

/** Pone a un jugador en un puesto de los 23: entre titulares se intercambian; si entra alguien de afuera,
 *  el titular que sale pasa a la banca (al puesto de su posición) y el suplente de ese puesto queda afuera. */
function placeInLineup(w: World, lu: number[], slot: number, pid: number): number[] {
  const res = lu.slice(); const prev = res[slot]; const from = res.indexOf(pid);
  if (prev === pid) return res;
  if (from >= 0) { res[from] = prev; res[slot] = pid; return res; } // ya estaba en los 23: se intercambian
  res[slot] = pid;
  if (slot < 15 && prev != null) {
    // el titular que sale va a la banca, al puesto de su posición (o el más parecido)
    const p = w.pmap.get(prev); const fwd = (x: Pos) => ['P', 'H', 'L', 'F', 'N'].includes(x);
    const bench = [15, 16, 17, 18, 19, 20, 21, 22];
    const alt: Partial<Record<Pos, Pos>> = { N: 'F', W: 'C', FB: 'FH' };
    const target = p ? (bench.find(b => SLOT_POS[b] === p.pos) ?? bench.find(b => SLOT_POS[b] === alt[p.pos]) ?? bench.find(b => fwd(SLOT_POS[b]) === fwd(p.pos))) : undefined;
    if (target != null) res[target] = prev;
  }
  return res;
}

class App {
  w: World | null = null;
  screen: Screen = 'start';
  tab = 'home';
  compSel: string | null = null; compTab = 'table';
  setupComp = 'top14'; setupTeam: string | null = null; setupName = 'Esteban'; setupNation = '';
  pendingPrep = false;
  ctx: 'club' | 'nation' = 'club'; // qué equipo estás administrando en el modo carrera
  live: Live | null = null;
  prep: { comp: CompState; f: Fixture } | null = null;
  summary: { m: Match; f: Fixture; comp: CompState; others: Fixture[] } | null = null;
  market = { pos: '' as Pos | '', maxFee: '', free: false, text: '', minOvr: '' };
  squadView: 'list' | 'lineup' = 'list';
  busy = false;
  dbFilter = { text: '', nat: '', pos: '', team: '' };
  weekFilter = '';

  constructor() {
    document.addEventListener('click', e => this.onClick(e));
    document.addEventListener('change', e => this.onChange(e));
    document.addEventListener('input', e => this.onInput(e));
    window.addEventListener('resize', () => this.live?.pitch?.resize());
    this.render();
  }

  // ---------- guardado ----------
  save() { if (!this.w) return; const ok = store.set(SAVE, this.w.serialize()); if (!ok) this.toast('No se pudo guardar (el navegador no tiene espacio).', true); }
  load(): boolean {
    const raw = store.get(SAVE); if (!raw) return false;
    try { this.w = World.load(raw); return true; } catch { this.toast('No se pudo cargar la partida', true); return false; }
  }
  toast(msg: string, bad = false) { const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout((this as any)._t); (this as any)._t = setTimeout(() => t.className = '', 2800); }
  modal(html: string) { $('#modal .box').innerHTML = html; $('#modal').hidden = false; }
  closeModal() { $('#modal').hidden = true; }

  // ---------- render principal ----------
  render() {
    const app = $('#app');
    if (this.live && this.screen !== 'live') this.stopLive();
    const club = this.w?.s.mode === 'career' ? TEAM[career(this.w).team] : null;
    document.documentElement.style.setProperty('--club', club ? (club.col[0] === '#ffffff' || club.col[0] === '#111111' || club.col[0] === '#000000' ? club.col[1] : club.col[0]) : '#2ecc71');
    switch (this.screen) {
      case 'start': app.innerHTML = this.startView(); break;
      case 'setup': app.innerHTML = this.setupView(); break;
      case 'career': app.innerHTML = this.careerView(); break;
      case 'free': app.innerHTML = this.freeView(); break;
      case 'prep': app.innerHTML = this.prepView(); break;
      case 'live': app.innerHTML = this.liveView(); this.mountLive(); break;
      case 'summary': app.innerHTML = this.summaryView(); break;
      case 'fired': app.innerHTML = this.firedView(); break;
    }
    window.scrollTo(0, 0);
  }

  startView() {
    const raw = store.get(SAVE); let info = '';
    if (raw) { try { const s = JSON.parse(raw); info = s.mode === 'career' ? `${TEAM[s.career.team].name} · ${weekLabel(s.year, s.week)}` : `Modo libre · ${weekLabel(s.year, s.week)}`; } catch { /* */ } }
    return `<div class="start"><div class="in">
      <div style="font-size:64px">🏉</div>
      <h1>Rugby<span>Manager</span></h1>
      <p>Las principales ligas del mundo, la Champions Cup, el Mundial y los torneos de selecciones. Dirige un club temporada a temporada o simula cualquier torneo y míralo en vivo.</p>
      <div class="btns">
        ${raw ? `<button class="btn pri big" data-a="continue">Continuar · ${H.esc(info)}</button>` : ''}
        <button class="btn ${raw ? '' : 'pri'} big" data-a="newCareer">Modo carrera</button>
        <button class="btn big" data-a="newFree">Modo libre</button>
        <button class="btn" data-a="help">Cómo jugar</button>
      </div>
      <p class="small muted">Planteles con jugadores reales hasta mediados de 2026 y el resto generado. Se guarda en este navegador.</p>
    </div></div>`;
  }

  setupView() {
    const comps = COMPS.filter(c => !c.national && c.id !== 'cc');
    const def = COMP[this.setupComp];
    const teams = def.teams.slice().sort((a, b) => TEAM[b].rep - TEAM[a].rep);
    const sel = this.setupTeam;
    return `<div class="wrap">
      <div class="spread" style="margin:6px 0 14px"><h2>Nueva carrera</h2><button class="btn" data-a="home">← Volver</button></div>
      <div class="card" style="margin-bottom:12px"><div class="row" style="flex-wrap:wrap;gap:14px"><label class="muted">Tu nombre</label><input id="mgrName" value="${H.esc(this.setupName)}" maxlength="24" style="max-width:220px"/>
        <label class="muted">Selección (opcional)</label><select data-a="setupNation" style="max-width:260px"><option value="">Solo el club</option>${this.nationOptions(this.setupNation)}</select></div>
        <p class="muted small" style="margin:6px 0 0">Si eliges una selección, la diriges a la par del club: con su propio presupuesto, infraestructura, juveniles y objetivos de la federación (pestaña País).</p></div>
      <div class="tabs">${comps.map(c => `<button class="${c.id === this.setupComp ? 'on' : ''}" data-a="setupComp" data-id="${c.id}">${c.name}</button>`).join('')}</div>
      <div class="grid g3">${teams.map(id => {
        const t = TEAM[id]; const stars = Math.max(1, Math.min(5, Math.round((t.rep - 55) / 8)));
        return `<div class="card click" data-a="setupTeam" data-id="${id}" style="${sel === id ? 'border-color:var(--acc);box-shadow:0 0 0 2px var(--acc) inset' : ''}">
          <div class="row">${H.badge(id, 44)}<div><div class="cond" style="font-size:20px;font-weight:700">${H.esc(t.name)}</div><div class="muted small">${H.esc(t.stadium)} · ${t.cap.toLocaleString('es-CL')}</div></div></div>
          <div class="spread" style="margin-top:8px"><span style="color:var(--acc2)">${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}</span><span class="muted small">${stars >= 4 ? 'Candidato al título' : stars === 3 ? 'Aspirante a playoffs' : 'Objetivo: crecer'}</span></div></div>`;
      }).join('')}</div>
      <div class="btns" style="margin:16px 0 40px;justify-content:flex-end"><button class="btn pri big" data-a="startCareer" ${sel ? '' : 'disabled'}>${sel ? `Dirigir a ${H.esc(TEAM[sel].name)}${this.setupNation ? ` y ${H.esc(TEAM[this.setupNation].name)}` : ''} →` : 'Elige un club'}</button></div>
    </div>`;
  }

  // ---------- carrera ----------
  header(): string {
    const w = this.w!; const c = career(w); const club = w.s.clubs[c.team];
    const n = c.nation; if (this.ctx === 'nation' && !n && this.tab !== 'ntake') this.ctx = 'club';
    // la pestaña manda: las de la selección empiezan con "n"
    this.ctx = this.tab.startsWith('n') ? 'nation' : 'club';
    if (c.clubless && n) this.ctx = 'nation'; // sin club: solo la selección
    const nat = this.ctx === 'nation' && n;
    const cur = nat ? n!.id : c.team;
    // selector: el club y la selección (o el acceso para asumir una)
    const mine = [...(c.clubless ? [] : [c.team]), ...(n ? [n.id] : [])];
    const sw = `<div class="ctxsw">${mine.map(id => `<button class="${id === cur ? 'on' : ''}" data-a="ctx" data-id="${id === n?.id ? 'nation' : 'club'}" title="Administrar ${H.esc(TEAM[id].name)}">${H.badge(id, 22)} <span>${H.esc(TEAM[id].short)}</span></button>`).join('')}${n ? '' : `<button class="${this.ctx === 'nation' ? 'on' : ''}" data-a="ctx" data-id="nation" title="Dirigir también una selección">＋ Selección</button>`}${c.clubless ? `<button data-a="jobs" title="Buscar un club sin entrenador">＋ Club</button>` : ''}</div>`;
    const rank = n ? w.rankingList().filter(x => x !== 'ARX').indexOf(n.id) + 1 : 0;
    const stats = nat
      ? `<span class="stat" title="Presupuesto de la federación">💰 ${H.money(n!.budget)}</span><span class="stat" title="Confianza de la federación">🏛️ ${Math.round(n!.board)}%</span><span class="stat" title="Ranking mundial">🌍 ${rank}°</span>`
      : `<span class="stat" title="Caja del club">💰 ${H.money(club.cash)}</span><span class="stat" title="Confianza de la directiva">🏛️ ${Math.round(c.board)}%</span>`;
    const repStat = `<span class="stat click" data-a="jobs" title="Tu reputación como entrenador (define quién te quiere contratar). Ver puestos vacantes">⭐ ${repOf(w)}</span>`;
    const tabs: [string, string][] = nat
      ? [['nhome', 'Resumen'], ['nsquad', 'Convocatoria'], ['ntactics', 'Táctica'], ['ncal', 'Calendario'], ['ncomps', 'Competencias'], ['nyouth', 'Juveniles'], ['nfed', 'Federación'], ['nfin', 'Finanzas']]
      : this.ctx === 'nation' ? [['ntake', 'Elegir selección']]
      : [['home', 'Inicio'], ['squad', 'Plantel'], ['tactics', 'Táctica'], ['training', 'Entrenamiento'], ['calendar', 'Calendario'], ['comps', 'Competencias'], ['market', 'Fichajes'], ['finance', 'Finanzas'], ['club', 'Club']];
    return `<div class="top"><div class="in">${H.badge(cur, 38)}<div><div class="name">${H.esc(TEAM[cur].name)}</div><div class="sub">${H.esc(c.manager)} · ${weekLabel(w.s.year, w.s.week)} · semana ${w.s.week + 1}</div></div>
      ${sw}
      <div class="grow"></div>
      ${stats}${repStat}
      ${TRANSFER_WEEKS(w.s.week) ? '<span class="stat" title="Libro de pases abierto">🔓 Pases</span>' : ''}
      <button class="btn pri" data-a="advance">${this.nextLabel()}</button>
      <button class="btn sm" data-a="menu">☰</button></div>
      <div class="nav">${tabs.map(([k, nm]) => `<button class="${this.tab === k ? 'on' : ''}" data-a="tab" data-id="${k}">${nm}${k === 'market' && c.offers.length ? ` <span class="tag gold">${c.offers.length}</span>` : ''}</button>`).join('')}</div></div>`;
  }
  nextLabel() {
    const w = this.w!; const c = career(w);
    const has = myFixtures(w).some(x => x.f.week === w.s.week && !x.f.played);
    return has ? '🏉 Jugar partido' : 'Continuar ▸';
  }
  careerView(): string {
    const w = this.w!; let body = '';
    if (career(w).clubless && !this.tab.startsWith('n')) { this.tab = 'nhome'; this.ctx = 'nation'; }
    switch (this.tab) {
      case 'home': body = this.homeTab(); break;
      case 'squad': body = this.squadTab(); break;
      case 'tactics': body = this.tacticsTab(); break;
      case 'training': body = this.trainingTab(); break;
      case 'calendar': body = this.calendarTab(); break;
      case 'comps': body = this.compsTab(); break;
      case 'market': body = this.marketTab(); break;
      case 'finance': body = this.financeTab(); break;
      case 'club': body = this.clubTab(); break;
      case 'ntake': body = this.nationTab('take'); break;
      case 'nhome': case 'nsquad': case 'ntactics': case 'ncal': case 'ncomps': case 'nyouth': case 'nfed': case 'nfin': body = this.nationTab(this.tab); break;
    }
    void w;
    return this.header() + `<div class="wrap">${body}</div>`;
  }
  homeTab(): string {
    const w = this.w!; const c = career(w);
    const next = myFixtures(w).find(x => !x.f.played && x.f.week >= w.s.week);
    const last = myFixtures(w).filter(x => x.f.played).slice(-5).reverse();
    const lg = leagueOf(w, c.team); const lgc = lg ? w.s.comps.find(x => x.id === lg) : null;
    const tbl = lgc ? w.table(lgc) : [];
    const myPos = tbl.findIndex(s => s.team === c.team);
    const around = tbl.slice(Math.max(0, myPos - 3), Math.max(0, myPos - 3) + 7);
    const meT = next ? mySide(w, next.f) : c.team; const opp = next ? (next.f.home === meT ? next.f.away : next.f.home) : null;
    return `<div class="grid g2">
      <div class="card">
        <h3>Próximo partido</h3>
        ${next && opp ? `<div class="muted small">${H.compTitle(next.comp)} · ${next.f.stage === 'R' ? `Fecha ${next.f.round}` : H.esc(next.f.stage)} · ${weekLabel(w.s.year, next.f.week)}</div>
          ${H.fixtureRow(w, next.f)}
          <div class="spread small" style="margin-top:8px"><span>${H.esc(TEAM[meT].short)}: ${H.ovrTag(w.teamStrength(meT))}</span><span>${H.esc(TEAM[opp].short)}: ${H.ovrTag(w.teamStrength(opp))}</span></div>
          <div class="btns" style="margin-top:10px"><button class="btn pri" data-a="advance">${next.f.week === w.s.week ? '🏉 Preparar partido' : 'Avanzar hasta el partido ▸'}</button></div>` : `<p class="muted">No hay más partidos esta temporada. Avanza para terminarla.</p><button class="btn pri" data-a="advance">Continuar ▸</button>`}
      </div>
      <div class="card"><h3>Objetivos de la directiva</h3>
        ${this.objList(c.objectives) || '<p class="muted">Sin objetivos.</p>'}
        ${(() => { const exp = w.squad(c.team).filter(p => p.contract <= 1); return exp.length ? `<p class="small" style="margin-top:8px;color:var(--gold)">⚠ ${exp.length} contrato${exp.length > 1 ? 's terminan' : ' termina'} al final de la temporada: ${exp.slice(0, 6).map(p => `<span class="click" data-a="player" data-id="${p.id}"><u>${H.esc(p.ln)}</u></span>`).join(', ')}${exp.length > 6 ? '…' : ''}. Si no los renuevas, se van libres.</p>` : ''; })()}
        <div style="margin-top:10px" class="muted small">Confianza de la directiva</div>
        <div class="meter" style="margin:6px 0 4px"><i style="left:calc(${c.board}% - 2px)"></i></div>
        <div class="small muted">${c.board >= 70 ? 'La directiva está feliz contigo.' : c.board >= 40 ? 'La directiva espera mejores resultados.' : c.board >= 20 ? '⚠️ Tu puesto está en riesgo.' : '🚨 Estás a punto de ser despedido.'}</div>
        ${!c.sponsor ? `<div style="margin-top:10px" class="tag gold">Elige un sponsor en Finanzas</div>` : ''}
      </div>
      ${lgc ? `<div class="card"><div class="spread"><h3>${H.esc(COMP[lgc.id].name)}</h3><button class="btn sm" data-a="openComp" data-id="${lgc.id}">Ver tabla</button></div>${H.standingsTable(w, around, c.team)}</div>` : ''}
      <div class="card"><h3>Últimos resultados</h3>${last.length ? last.map(x => H.fixtureRow(w, x.f, { meta: H.compTitle(x.comp) })).join('') : '<p class="muted">Todavía no juegas.</p>'}</div>
      <div class="card" style="grid-column:1/-1"><h3>Noticias</h3><div class="news">${w.s.news.slice(0, 40).map(n => `<div class="${n.kind}"><span class="muted small">${weekLabel(n.year, n.week)}</span><br>${H.esc(n.text)}</div>`).join('') || '<div class="muted">Sin noticias.</div>'}</div></div>
    </div>`;
  }
  squadTab(): string {
    const w = this.w!; const c = career(w);
    const sq = w.squad(c.team).slice().sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || ovr(b) - ovr(a));
    const head = `<div class="spread" style="margin-bottom:10px"><div class="tabs"><button class="${this.squadView === 'list' ? 'on' : ''}" data-a="squadView" data-id="list">Plantel (${sq.length})</button><button class="${this.squadView === 'lineup' ? 'on' : ''}" data-a="squadView" data-id="lineup">Alineación</button></div>
      <span class="muted small">Masa salarial ${H.money(wageBill(w, c.team))}</span></div>`;
    if (this.squadView === 'list') return head + `<div class="card">${H.playerTable(w, sq, ['name', 'nat', 'pos', 'age', 'ovr', 'pot', 'form', 'fit', 'contract', 'wage', 'apps', 'tries'])}</div>`;
    // alineación
    const club = w.s.clubs[c.team];
    const lu = w.clubLineup(c.team);
    const avail = sq.filter(p => w.available(p));
    const rows = SLOT_POS.map((pos, i) => {
      const cur = lu[i];
      const opts = avail.slice().sort((a, b) => matchOvr(b, pos) - matchOvr(a, pos));
      return `<div class="lu ${i >= 15 ? 'bench' : ''}"><b>${i + 1}</b><span class="sl muted small">${i < 15 ? SLOT_NAME[i] : 'Suplente ' + POS_NAME[pos].toLowerCase()}</span>
        <select data-a="slot" data-id="${i}">${opts.map(p => `<option value="${p.id}" ${cur && cur.id === p.id ? 'selected' : ''}>${H.esc(p.fn[0] + '. ' + p.ln)} · ${p.pos} · ${Math.round(matchOvr(p, pos))}</option>`).join('')}</select>
        <span>${cur ? H.ovrTag(matchOvr(cur, pos)) : ''}</span></div>`;
    });
    return head + `<div class="card"><div class="spread"><h3>Los 23 del próximo partido</h3><div class="btns"><span class="muted small">${club.lineup ? 'Alineación manual' : 'Automática (los mejores disponibles)'}</span><button class="btn sm" data-a="autoLineup">Automática</button></div></div>
      ${rows.slice(0, 15).join('')}<div class="muted small" style="margin:10px 0 4px">Banca</div>${rows.slice(15).join('')}
      <p class="muted small">Si pones a un titular en otro puesto del XV, se intercambian. Si sacas a un titular por alguien de afuera, el titular pasa a la banca (a su puesto) y el suplente de ese puesto queda fuera de la nómina.</p></div>
      ${this.outsideList(sq, lu)}`;
  }
  /** Los que quedan fuera de los 23, para comparar al armar la alineación */
  outsideList(sq: Player[], lu: Player[]): string {
    const w = this.w!; const ids = new Set(lu.map(p => p.id));
    const out = sq.filter(p => !ids.has(p.id)).sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || ovr(b) - ovr(a));
    return `<div class="card" style="margin-top:12px"><h3>Fuera de la nómina (${out.length})</h3>
      <table class="t"><tr><th>Jugador</th><th>Puesto</th><th class="n">Edad</th><th class="n">Nivel</th><th class="n">Forma</th><th class="n">Físico</th><th>Estado</th></tr>
      ${out.map(p => `<tr class="click" data-a="player" data-id="${p.id}"><td>${H.esc(fullName(p))}</td><td>${p.pos}</td><td class="n">${p.age}</td><td class="n">${H.ovrTag(ovr(p))}</td><td class="n">${p.form > 2 ? '▲' : p.form < -2 ? '▼' : '•'}</td><td class="n">${Math.round(p.fit)}%</td><td>${w.available(p) ? '<span class="muted small">Disponible</span>' : H.statusTags(w, p)}</td></tr>`).join('')}</table></div>`;
  }
  tacticsTab(): string {
    const w = this.w!; const c = career(w); const t = w.s.clubs[c.team].tactics;
    return `<div class="card"><h3>Táctica</h3><p class="muted">Se aplica a todos los partidos. Durante un partido en vivo puedes cambiarla sin que se guarde.</p>
      ${TACTIC_OPTS.map(o => `<div><b>${o.n}</b><div class="opt">${o.o.map(([v, n]) => `<button class="${(t as any)[o.k] === v ? 'on' : ''}" data-a="tactic" data-k="${o.k}" data-v="${v}">${n}</button>`).join('')}</div></div>`).join('')}
      <div class="muted small">💡 Con forwards poderosos conviene jugar con los forwards y patear a la esquina. Con backs rápidos, expansivo. La defensa rush provoca errores pero deja huecos.</div></div>`;
  }
  trainingTab(): string {
    const w = this.w!; const c = career(w); const club = w.s.clubs[c.team];
    const young = w.squad(c.team).filter(p => p.age <= 23).sort((a, b) => b.pot - a.pot).slice(0, 10);
    return `<div class="grid g2"><div class="card"><h3>Entrenamiento</h3>
      <b>Intensidad</b><div class="opt">${[['low', 'Suave'], ['normal', 'Normal'], ['high', 'Fuerte']].map(([v, n]) => `<button class="${c.training.intensity === v ? 'on' : ''}" data-a="train" data-k="intensity" data-v="${v}">${n}</button>`).join('')}</div>
      <b>Enfoque</b><div class="opt">${Object.entries(TRAIN_FOCUS).map(([v, f]) => `<button class="${c.training.focus === v ? 'on' : ''}" data-a="train" data-k="focus" data-v="${v}">${f.n}</button>`).join('')}</div>
      <p class="muted small">Fuerte acelera el progreso pero cansa más y aumenta las lesiones. El enfoque decide qué atributos mejoran. Centro de entrenamiento nivel ${club.infra.training}: multiplicador ×${trainMul(w, c.team).toFixed(2)}.</p></div>
      <div class="card"><h3>Proyecciones (sub-23)</h3>${young.length ? H.playerTable(w, young, ['name', 'pos', 'age', 'ovr', 'pot']) : '<p class="muted">No hay jugadores jóvenes.</p>'}</div></div>`;
  }
  calendarTab(): string {
    const w = this.w!; const c = career(w);
    const fx = myFixtures(w, c.team);
    return `<div class="card"><h3>Calendario ${w.s.year}/${String(w.s.year + 1).slice(2)}</h3>${fx.map(x => H.fixtureRow(w, x.f, { me: c.team, meta: `${weekLabel(w.s.year, x.f.week)} · ${H.compTitle(x.comp)} · ${x.f.stage === 'R' ? 'Fecha ' + x.f.round : x.f.stage}` })).join('') || '<p class="muted">Sin partidos.</p>'}
      <p class="muted small">Las fases finales aparecen a medida que se clasifican.</p></div>`;
  }
  compsTab(): string {
    const w = this.w!; const c = career(w);
    // si también dirige una selección, acá van solo las de clubes (las de selecciones están en su pestaña)
    const list = c.nation ? w.allComps().filter(x => !COMP[x.id].national) : w.allComps();
    if (!this.compSel || !list.some(x => x.id === this.compSel)) this.compSel = leagueOf(w, c.team) || list[0].id;
    return `<div class="btns" style="justify-content:flex-end;margin-bottom:6px"><button class="btn sm" data-a="ranking">🌍 Ranking mundial</button></div><div class="tabs">${list.map(x => `<button class="${x.id === this.compSel ? 'on' : ''}" data-a="openComp" data-id="${x.id}">${COMP[x.id].short === 'CUS' ? H.esc(COMP[x.id].name) : COMP[x.id].name}</button>`).join('')}</div>` + this.compBody(list.find(x => x.id === this.compSel)!, c.team);
  }
  compBody(comp: CompState | undefined, me?: string): string {
    const w = this.w!; if (!comp) return '<p class="muted">Competencia no disponible esta temporada.</p>';
    const def = COMP[comp.id];
    const tabs = [['table', def.format.kind === 'cup' ? 'Cuadro' : 'Tabla'], ['fixtures', 'Partidos'], ['stats', 'Estadísticas'], ['history', 'Palmarés']];
    let body = '';
    if (this.compTab === 'table') {
      if (comp.groups.length) body = (def.format.kind === 'cross' ? `<p class="muted small">Cada equipo juega contra los 6 del otro grupo. Después, ${def.format.finals === 'all' ? 'el 1° de cada grupo juega la final, el 2° contra el 2° por el tercer puesto, y así hasta el puesto 11-12' : 'los dos primeros de cada grupo juegan la final'}. Los equipos salen del ranking mundial.</p>` : '') + `<div class="grid g2">${comp.groups.map(g => `<div class="card"><h3>${H.esc(g.name)}</h3>${H.standingsTable(w, w.table(comp, g.name), me, def.format.kind === 'pools' ? 4 : def.format.kind === 'cross' ? 1 : 2)}</div>`).join('')}</div>`;
      else if (def.format.kind === 'cup' || (def.format.kind === 'qual' && (comp.regRounds === 0 || comp.id === 'q_po'))) body = '';
      else {
        const f = def.format; const cut = f.kind === 'league' ? (f.playoff === 'top14' || f.playoff === 'qf6' ? 6 : f.playoff === 'qf8' ? 8 : f.playoff === 'sf' ? 4 : 0) : f.kind === 'cross' ? 0 : 0;
        body = `<div class="card">${H.standingsTable(w, w.table(comp), me, cut)}<p class="muted small">Victoria 4 · empate 2 · bonus por 4 tries o perder por 7 o menos.${cut ? ` Clasifican a playoffs los ${cut} primeros.` : ''}</p></div>`;
      }
      const ko = comp.fixtures.filter(f => !['R', 'Fecha'].includes(f.stage) && !f.stage.startsWith('Pool') && !f.stage.startsWith('Grupo'));
      if (ko.length) {
        const stages = [...new Set(ko.map(f => f.stage))];
        body += `<div class="card" style="margin-top:12px"><h3>Fase final</h3>${stages.map(s => `<div class="muted small" style="margin-top:8px">${H.esc(s)}</div>${ko.filter(f => f.stage === s).map(f => H.fixtureRow(w, f)).join('')}`).join('')}</div>`;
      }
      if (def.format.kind === 'qual') {
        const order = w.qualOrder(comp); const inWc = new Set([...w.s.rwc.direct, ...(w.s.rwc.qualified[comp.year + 1] || [])]);
        const note = (t: string) => inWc.has(t) ? '<span class="tag gold">Mundial</span>' : (w.s.rwc.path && Object.values(w.s.rwc.path).some(l => l.includes(t))) ? '<span class="tag">Repechaje</span>' : '';
        if (order && comp.id !== 'q_po' && comp.id !== 'arusa_rep') body = `<div class="card" style="margin-top:12px"><h3>Posiciones finales</h3><table class="t">${order.map((t, i) => `<tr><td>${i + 1}</td><td>${H.badge(t, 20)} ${H.esc(TEAM[t].name)}</td><td class="n">${note(t)}</td></tr>`).join('')}</table></div>` + body;
      }
      if (comp.champion) body = `<div class="card" style="margin-bottom:12px;border-color:var(--acc2)"><div class="row">${H.badge(comp.champion, 48)}<div><div class="muted small">Campeón</div><div class="cond" style="font-size:26px;font-weight:800">🏆 ${H.esc(TEAM[comp.champion].name)}</div></div></div></div>` + body;
    } else if (this.compTab === 'fixtures') {
      const weeks = [...new Set(comp.fixtures.map(f => f.week))].sort((a, b) => a - b);
      const cur = comp.id.startsWith('custom') ? comp.weeks.find(wk => comp.fixtures.some(f => f.week === wk && !f.played)) : w.s.week;
      body = `<div class="card">${weeks.map(wk => {
        const fs = comp.fixtures.filter(f => f.week === wk); const f0 = fs[0];
        const watchable = wk === cur && (w.s.mode === 'free' || comp.id.startsWith('custom'));
        return `<div class="spread" style="margin-top:10px"><b>${f0.stage === 'R' || f0.stage === 'Fecha' ? 'Fecha ' + f0.round : f0.stage.startsWith('Pool') || f0.stage.startsWith('Grupo') ? 'Fecha ' + f0.round : H.esc(f0.stage)}</b><span class="muted small">${wk < 1000 ? weekLabel(comp.year, wk) : ''}</span></div>${fs.map(f => H.fixtureRow(w, f, { me, watch: watchable && !f.played && !(f as any).bye, meta: comp.groups.length && f.stage !== 'R' && (f.stage.startsWith('Pool') || f.stage.startsWith('Grupo')) ? f.stage : '' })).join('')}`;
      }).join('')}</div>`;
    } else if (this.compTab === 'stats') {
      const ps = w.s.players.filter(p => p.cs && p.cs[comp.id]);
      const top = (k: 'tries' | 'pts' | 'tkl' | 'mom') => ps.filter(p => p.cs![comp.id][k] > 0).sort((a, b) => p2(b, k) - p2(a, k) || p2(a, 'apps') - p2(b, 'apps')).slice(0, 10);
      const p2 = (p: Player, k: 'tries' | 'pts' | 'tkl' | 'mom' | 'apps') => p.cs![comp.id][k];
      const list = (k: 'tries' | 'pts' | 'tkl' | 'mom', n: string) => `<div class="card"><h3>${n}</h3><table class="t">${top(k).map((p, i) => `<tr class="click" data-a="player" data-id="${p.id}"><td>${i + 1}</td><td>${H.flag(p.nat)} ${H.esc(fullName(p))}</td><td>${def.national ? '' : p.club ? H.badge(p.club, 18) : ''}</td><td class="n muted small">${p2(p, 'apps')} PJ</td><td class="n"><b>${p2(p, k)}</b></td></tr>`).join('') || '<tr><td class="muted">Sin datos todavía</td></tr>'}</table></div>`;
      body = `<p class="muted small">Estadísticas de esta competencia en la temporada.</p><div class="grid g2">${list('tries', 'Tries')}${list('pts', 'Puntos')}${list('tkl', 'Tackles')}${list('mom', 'Jugador del partido')}</div>`;
    } else {
      const hist = w.s.history.filter(h => h.comp === comp.id).slice().reverse();
      body = `<div class="card"><table class="t"><tr><th>Temporada</th><th>Campeón</th><th>Finalista</th></tr>${hist.map(h => `<tr><td>${seasonLabel(h.year, def)}</td><td>${H.badge(h.champion, 20)} ${H.esc(TEAM[h.champion].name)}</td><td>${h.runnerUp ? H.esc(TEAM[h.runnerUp].name) : '—'}</td></tr>`).join('') || '<tr><td class="muted">Todavía no hay campeones en esta partida.</td></tr>'}</table></div>`;
    }
    const custom = comp.id.startsWith('custom');
    const actions = custom && !comp.champion ? `<div class="btns"><button class="btn pri" data-a="customRound" data-id="${comp.id}">Jugar fecha</button><button class="btn" data-a="customAll" data-id="${comp.id}">Simular todo</button></div>` : '';
    return `<div class="spread" style="margin:8px 0"><h2>${H.esc(H.compTitle(comp))}</h2>${actions}</div>${def.desc ? `<p class="muted small" style="margin:0 0 8px">${H.esc(def.desc)}</p>` : ''}<div class="tabs">${tabs.map(([k, n]) => `<button class="${this.compTab === k ? 'on' : ''}" data-a="compTab" data-id="${k}">${n}</button>`).join('')}</div>${body}`;
  }
  marketTab(): string {
    const w = this.w!; const c = career(w); const f = this.market;
    const res = marketSearch(w, { pos: f.pos, maxFee: f.maxFee ? +f.maxFee : undefined, free: f.free, text: f.text, minOvr: f.minOvr ? +f.minOvr : undefined });
    const offers = c.offers.map((o, i) => { const p = w.p(o.pid); return `<div class="spread card" style="padding:10px;margin-bottom:6px"><div>${H.badge(o.from, 24)} <b>${H.esc(TEAM[o.from].name)}</b> ofrece <b>${H.money(o.fee)}</b> por <a href="#" data-a="player" data-id="${p.id}">${H.esc(fullName(p))}</a> (valor ${value(p).toFixed(2)})</div><div class="btns"><button class="btn sm pri" data-a="acceptOffer" data-id="${i}">Aceptar</button>${o.countered ? '' : `<button class="btn sm" data-a="counterForm" data-id="${i}">Contraoferta</button>`}<button class="btn sm" data-a="rejectOffer" data-id="${i}">Rechazar</button></div></div>`; }).join('');
    const shortlist = c.shortlist.map(id => w.pmap.get(id)).filter((p): p is Player => !!p && p.club !== c.team);
    return `${offers ? `<h3>Ofertas recibidas</h3>${offers}` : ''}
      <div class="card"><div class="spread"><h3>Buscar jugadores</h3><span class="tag ${canTrade(w) ? 'green' : 'red'}">${canTrade(w) ? 'Libro de pases abierto' : 'Libro cerrado: solo agentes libres'}</span></div>
      <div class="btns" style="margin-bottom:10px">
        <select data-a="mf" data-k="pos"><option value="">Todos los puestos</option>${POSITIONS.map(p => `<option value="${p}" ${f.pos === p ? 'selected' : ''}>${POS_NAME[p]}</option>`).join('')}</select>
        <input data-a="mf" data-k="text" placeholder="Nombre" value="${H.esc(f.text)}" style="width:140px"/>
        <input data-a="mf" data-k="maxFee" placeholder="Precio máx. M€" value="${H.esc(f.maxFee)}" style="width:120px" inputmode="decimal"/>
        <input data-a="mf" data-k="minOvr" placeholder="Nivel mín." value="${H.esc(f.minOvr)}" style="width:90px" inputmode="numeric"/>
        <label class="row small"><input type="checkbox" data-a="mf" data-k="free" ${f.free ? 'checked' : ''}/> Solo libres</label>
        <button class="btn sm" data-a="searchMarket">Buscar</button>
      </div>
      <div class="tscroll"><table class="t"><tr><th>Jugador</th><th></th><th>Pos</th><th class="n">Edad</th><th class="n">Nivel</th><th class="n">Pot</th><th>Club</th><th class="n">Precio</th><th class="n">Sueldo pedido</th></tr>
      ${res.map(p => `<tr class="click" data-a="player" data-id="${p.id}"><td><b>${H.esc(fullName(p))}</b> ${H.statusTags(w, p)}</td><td>${H.flag(p.nat)}</td><td>${p.pos}</td><td class="n">${p.age}</td><td class="n">${H.ovrTag(ovr(p))}</td><td class="n muted">${p.pot}</td><td>${p.club ? H.badge(p.club, 20) + ' ' + H.esc(TEAM[p.club].short) : '<span class="tag green">Libre</span>'}</td><td class="n">${p.club ? H.money(askingFee(w, p)) : '—'}</td><td class="n">${H.kwage(wageDemand(w, p))}</td></tr>`).join('')}</table></div></div>
      ${shortlist.length ? `<div class="card" style="margin-top:12px"><h3>Seguidos</h3>${H.playerTable(w, shortlist, ['name', 'nat', 'pos', 'age', 'ovr', 'pot', 'club', 'value'])}</div>` : ''}`;
  }
  financeTab(): string {
    const w = this.w!; const c = career(w); const club = w.s.clubs[c.team];
    const lg = leagueOf(w, c.team); const cap = lg ? SALARY_CAP[lg] : undefined; const bill = wageBill(w, c.team);
    const cats = Object.entries(c.season).filter(([k]) => k !== 'asistencia' && k !== 'partidosLocal');
    const inc = cats.filter(([, v]) => v > 0), exp = cats.filter(([, v]) => v < 0);
    const avgAtt = c.season['partidosLocal'] ? Math.round(c.season['asistencia'] / c.season['partidosLocal']) : 0;
    return `<div class="grid g2">
      <div class="card"><h3>Caja</h3><div class="cond" style="font-size:36px;font-weight:800;color:${club.cash < 0 ? 'var(--red)' : 'var(--acc)'}">${H.money(club.cash)}</div>
        <div style="margin-top:8px">Masa salarial: <b>${H.money(bill)}</b>/año${cap ? ` · tope ${cap} M€` : ''}</div>
        ${cap ? `<div class="bar" style="margin-top:6px"><i style="width:${Math.min(100, bill / cap * 100)}%;background:${bill > cap * 0.95 ? 'var(--red)' : 'var(--acc)'}"></i></div>` : ''}
        <h3 style="margin-top:14px">Esta temporada</h3>
        <table class="t">${inc.map(([k, v]) => `<tr><td>${k}</td><td class="n" style="color:var(--acc)">+${H.money(v)}</td></tr>`).join('')}${exp.map(([k, v]) => `<tr><td>${k}</td><td class="n" style="color:#ff8f84">${H.money(v)}</td></tr>`).join('')}</table>
        ${avgAtt ? `<p class="muted small">Asistencia promedio: ${avgAtt.toLocaleString('es-CL')}</p>` : ''}</div>
      <div class="card"><h3>Sponsor principal</h3>
        ${c.sponsor ? `<div class="cond" style="font-size:22px;font-weight:700">${H.esc(c.sponsor.name)}</div><p class="muted">${H.money(c.sponsor.base)} por temporada${c.sponsor.winBonus ? ` + ${H.money(c.sponsor.winBonus)} por victoria` : ''}${c.sponsor.objBonus ? ` + ${H.money(c.sponsor.objBonus)} si cumples el objetivo de liga` : ''}. ${c.sponsor.years > 1 ? `Quedan ${c.sponsor.years} temporadas.` : 'Termina esta temporada.'}</p>`
          : `<p class="muted">Elige uno para esta temporada:</p>${c.sponsorOffers.map((s, i) => `<div class="card" style="padding:10px;margin-bottom:6px"><div class="spread"><b>${H.esc(s.name)}</b><button class="btn sm pri" data-a="sponsor" data-id="${i}">Firmar</button></div><div class="small">${H.money(s.base)}/temporada${s.winBonus ? ` + ${H.money(s.winBonus)} por victoria` : ''}${s.objBonus ? ` + ${H.money(s.objBonus)} por objetivo` : ''} · ${s.years} temp.</div><div class="muted small">${s.desc}</div></div>`).join('')}`}
        <h3 style="margin-top:14px">Precio de la entrada</h3>
        <div class="row"><input type="range" min="15" max="90" step="5" value="${c.ticket}" data-a="ticket" style="flex:1"/><b id="ticketV">${c.ticket} €</b></div>
        <p class="small" id="ticketEst">${this.ticketText(c.ticket)}</p>
        <p class="muted small">Más caro deja más plata por hincha, pero llena menos el estadio. La estimación es para un partido de liga; en las eliminatorias va más gente.</p></div>
    </div>`;
  }
  ticketText(price: number): string {
    const e = ticketEstimate(this.w!, price);
    return `≈ ${e.att.toLocaleString('es-CL')} espectadores (${Math.round(e.att / e.cap * 100)}% del estadio) · ≈ <b>${H.money(e.perMatch)}</b> por partido${e.left ? ` · ≈ <b>${H.money(e.season)}</b> en los ${e.left} partidos de local que quedan` : ''}`;
  }
  clubTab(): string {
    const w = this.w!; const c = career(w); const club = w.s.clubs[c.team]; const t = TEAM[c.team];
    const infra = (Object.keys(INFRA_NAME) as Infra[]).map(k => {
      const lvl = club.infra[k]; const up = c.upgrades.find(u => u.kind === k);
      return `<div class="card"><div class="spread"><b>${INFRA_NAME[k]}</b><span style="color:var(--acc2)">${'★'.repeat(lvl)}${'☆'.repeat(5 - lvl)}</span></div><p class="muted small">${INFRA_DESC[k]}</p>
        ${up ? `<div class="small">En obras: faltan ${up.weeks} semanas</div><div class="bar"><i style="width:${(1 - up.weeks / up.total) * 100}%;background:var(--acc)"></i></div>` : lvl < 5 ? `<button class="btn sm" data-a="upgrade" data-id="${k}">Mejorar · ${H.money(upgradeCost(w, k))}</button>` : '<span class="tag green">Nivel máximo</span>'}</div>`;
    }).join('');
    const trophies = w.s.history.filter(h => h.champion === c.team);
    return `<div class="grid g2"><div class="card"><div class="row">${H.badge(c.team, 64)}<div><h2>${H.esc(t.name)}</h2><div class="muted">${H.esc(t.stadium)} · ${t.cap.toLocaleString('es-CL')} espectadores · hinchas ${Math.round(club.fans)}%</div></div></div>
      <div class="btns" style="margin-top:10px"><button class="btn sm" data-a="jobs">Puestos vacantes</button><button class="btn sm red" data-a="resignClub">Renunciar al club</button></div>
      <h3 style="margin-top:14px">Vitrina</h3>${trophies.length ? trophies.map(h => `<div>🏆 ${COMP[h.comp].name} ${seasonLabel(h.year, COMP[h.comp])}</div>`).join('') : '<p class="muted">Todavía sin títulos contigo.</p>'}
      <h3 style="margin-top:14px">Historial</h3><table class="t"><tr><th>Temporada</th><th>Liga</th><th>Títulos</th><th class="n">Resultado</th><th class="n">Directiva</th></tr>${c.seasons.map(s => `<tr><td>${s.year}/${String(s.year + 1).slice(2)}</td><td>${s.pos}</td><td>${s.trophies.join(', ') || '—'}</td><td class="n">${H.money(s.profit)}</td><td class="n">${s.board}%</td></tr>`).join('') || '<tr><td class="muted">Primera temporada</td></tr>'}</table></div>
      <div><h3>Infraestructura</h3><div class="grid">${infra}</div></div></div>`;
  }

  /** Objetivos con su prioridad (y si se cumplieron, cuando ya se evaluaron) */
  objList(list: { text: string; prio?: 1 | 2 | 3; met?: boolean }[], done = false): string {
    return list.map(o => `<div style="padding:4px 0">${done ? (o.met ? '✅' : '❌') : '🎯'} ${H.esc(o.text)} <span class="tag ${PRIO_CLASS[o.prio ?? 1]}" title="Prioridad para la directiva">${PRIO_NAME[o.prio ?? 1]}</span></div>`).join('');
  }
  /** Clubes o selecciones sin entrenador: los que te aceptan se pueden asumir */
  vacancyCards(nations: boolean): string {
    const w = this.w!; const list = vacancyList(w).filter(v => !!TEAM[v.id].national === nations);
    if (!list.length) return `<p class="muted">No hay ${nations ? 'selecciones' : 'clubes'} sin entrenador en este momento. Van apareciendo a lo largo de la temporada y sobre todo al terminarla.</p>`;
    return `<div class="grid g2">${list.map(v => `<div class="card ${v.ok ? 'click' : ''}" ${v.ok ? `data-a="${nations ? 'takeNatJob' : 'takeClubJob'}" data-id="${v.id}"` : ''} style="${v.ok ? '' : 'opacity:.5'}"><div class="row">${H.badge(v.id, 36)}<div><b class="cond" style="font-size:18px">${H.esc(TEAM[v.id].name)}</b><div class="muted small">${nations ? 'Selección' : H.esc(COMP[leagueOf(w, v.id) || '']?.name || 'Club')} · nivel ${TEAM[v.id].rep} · ${v.ok ? '<span style="color:var(--acc)">te quiere contratar</span>' : `pide reputación ${v.need}`}</div><div class="muted small">Decide en ${v.weeks} semana${v.weeks === 1 ? '' : 's'}</div></div></div></div>`).join('')}</div>`;
  }
  /** Muestra los avisos pendientes (despidos a mitad de temporada) y manda a buscar trabajo si no dirige a nadie */
  careerAlerts(): boolean {
    const w = this.w; if (!w || w.s.mode !== 'career') return false;
    const c = career(w);
    if (c.alerts?.length) { const msgs = c.alerts; c.alerts = []; this.save();
      if (unemployed(w)) { this.screen = 'fired'; this.render(); }
      else { if (c.clubless) { this.ctx = 'nation'; this.tab = 'nhome'; } else if (!c.nation && this.ctx === 'nation') { this.ctx = 'club'; this.tab = 'home'; } this.screen = 'career'; this.render(); }
      this.modal(`<h2>Novedades de tu carrera</h2>${msgs.map(m => `<p>${H.esc(m)}</p>`).join('')}<p class="muted">Tu reputación ahora es ⭐ ${repOf(w)}.</p><div class="btns"><button class="btn pri" data-a="closeModal">Entendido</button></div>`);
      return true;
    }
    if (unemployed(w) && this.screen === 'career') { this.screen = 'fired'; this.render(); return true; }
    return false;
  }

  nationOptions(sel: string): string {
    const w = this.w; const rk = w ? w.rankingList() : TEAMS.filter(t => t.national).sort((a, b) => b.rep - a.rep).map(t => t.id);
    return rk.filter(id => TEAM[id]?.national && id !== 'ARX').map((id, i) => `<option value="${id}" ${sel === id ? 'selected' : ''}>${i + 1}. ${H.esc(TEAM[id].name)}</option>`).join('');
  }
  nationTab(sec: string): string {
    const w = this.w!; const c = career(w); const n = c.nation;
    if (!n || sec === 'take') return `<div class="card"><h3>Dirigir una selección</h3><p class="muted">Puedes dirigir una selección a la par de tu club. La federación tiene su propio presupuesto, infraestructura, juveniles y objetivos, y eliges la convocatoria y la táctica de cada test match. Solo puedes asumir selecciones que estén sin entrenador y que acepten tu reputación (⭐ ${repOf(w)}).</p>
      ${this.vacancyCards(true)}</div>`;
    const t = TEAM[n.id]; const rk = w.rankingList().filter(x => x !== 'ARX'); const rank = rk.indexOf(n.id) + 1;
    const sc = fedScale(n.id);
    const fx = myFixtures(w, n.id);
    if (sec === 'nhome') {
      const next = fx.find(x => !x.f.played && x.f.week >= w.s.week);
      const last = fx.filter(x => x.f.played).slice(-5).reverse();
      const near = rk.slice(Math.max(0, rank - 4), Math.max(0, rank - 4) + 7);
      return `<div class="grid g2">
        <div class="card"><div class="row">${H.badge(n.id, 64)}<div><h2>${H.esc(t.name)}</h2><div class="muted">${H.esc(t.stadium)} · ${t.cap.toLocaleString('es-CL')} espectadores</div></div></div>
          <h3 style="margin-top:14px">Próximo test match</h3>${next ? `<div class="muted small">${H.compTitle(next.comp)} · ${weekLabel(w.s.year, next.f.week)}</div>${H.fixtureRow(w, next.f)}
            <div class="btns" style="margin-top:8px"><button class="btn pri" data-a="advance">${next.f.week === w.s.week ? '🏉 Preparar partido' : 'Avanzar hasta el partido ▸'}</button><button class="btn" data-a="tab" data-id="nsquad">Convocatoria</button></div>` : '<p class="muted">No hay más partidos de la selección esta temporada.</p>'}
          <h3 style="margin-top:14px">Objetivos de la federación</h3>${this.objList(n.objectives) || '<p class="muted">Sin objetivos esta temporada.</p>'}
          <div class="grid g2" style="margin-top:12px"><div><div class="muted small">Presupuesto</div><div class="cond" style="font-size:26px;font-weight:800;color:${n.budget < 0 ? 'var(--red)' : 'var(--acc)'}">${H.money(n.budget)}</div></div>
            <div><div class="muted small">Confianza de la federación</div><div class="cond" style="font-size:26px;font-weight:800">${Math.round(n.board)}%</div><div class="bar"><i style="width:${n.board}%;background:${n.board < 30 ? 'var(--red)' : 'var(--acc)'}"></i></div></div></div>
          <div class="btns" style="margin-top:12px"><button class="btn sm" data-a="leaveNation">Renunciar a la selección</button><button class="btn sm" data-a="jobs">Puestos vacantes</button></div></div>
        <div><div class="card"><div class="spread"><h3>Ranking mundial</h3><button class="btn sm" data-a="ranking">Ver completo</button></div>
            <table class="t">${near.map(id => `<tr class="${id === n.id ? 'me' : ''}"><td class="n">${rk.indexOf(id) + 1}</td><td>${H.badge(id, 18)} ${H.esc(TEAM[id].name)}</td><td class="n">${(w.s.ranking[id] || 0).toFixed(2)}</td></tr>`).join('')}</table></div>
          <div class="card" style="margin-top:12px"><h3>Últimos resultados</h3>${last.map(x => H.fixtureRow(w, x.f, { me: n.id, meta: H.compTitle(x.comp) })).join('') || '<p class="muted">Todavía no jugó.</p>'}</div></div></div>`;
    }
    if (sec === 'nsquad') {
      const lu = w.nationPicked(n.id);
      const pool = w.nationPool(n.id).filter(p => w.available(p, true));
      const rows = SLOT_POS.map((pos, i) => {
        const cur = lu[i]; const opts = pool.slice().sort((a, b) => matchOvr(b, pos) - matchOvr(a, pos)).slice(0, 40);
        if (cur && !opts.includes(cur)) opts.unshift(cur);
        return `<div class="lu ${i >= 15 ? 'bench' : ''}"><b>${i + 1}</b><span class="sl muted small">${i < 15 ? SLOT_NAME[i] : 'Suplente ' + POS_NAME[pos].toLowerCase()}</span>
          <select data-a="nslot" data-id="${i}">${opts.map(p => `<option value="${p.id}" ${cur && cur.id === p.id ? 'selected' : ''}>${H.esc(p.fn[0] + '. ' + p.ln)} · ${p.pos} · ${Math.round(matchOvr(p, pos))}${p.club ? ' · ' + H.esc(TEAM[p.club].short) : ''}</option>`).join('')}</select>
          <span>${cur ? H.ovrTag(matchOvr(cur, pos)) : ''}</span></div>`;
      });
      const out = w.nationPool(n.id).filter(p => !w.available(p, true) && ovr(p) >= 65).sort((a, b) => ovr(b) - ovr(a)).slice(0, 12);
      const outsideNat = this.outsideList(w.nationPool(n.id).filter(p => ovr(p) >= Math.min(...lu.map(ovr)) - 6), lu);
      return `<div class="grid g2"><div class="card"><div class="spread"><h3>Convocatoria: los 23</h3><div class="btns"><span class="muted small">${w.s.clubs[n.id].lineup ? 'Elegida por ti' : 'Automática'}</span><button class="btn sm" data-a="nautoLineup">Automática</button></div></div>
          ${rows.slice(0, 15).join('')}<div class="muted small" style="margin:10px 0 4px">Banca</div>${rows.slice(15).join('')}</div>
        <div class="card"><h3>Cómo funciona</h3><p class="muted small">Puedes elegir a cualquier jugador elegible que no esté lesionado ni suspendido, juegue donde juegue. Los convocados no juegan por su club la semana del test match. Si alguien se lesiona, su lugar lo ocupa el mejor disponible.</p>
          <h3 style="margin-top:12px">No disponibles</h3>${out.map(p => `<div class="small">${H.esc(fullName(p))} · ${p.pos} · ${H.ovrTag(ovr(p))} ${H.statusTags(w, p)}</div>`).join('') || '<p class="muted small">Todos los elegibles están disponibles.</p>'}</div></div>${outsideNat}`;
    }
    if (sec === 'ntactics') {
      const tac = w.s.clubs[n.id].tactics;
      return `<div class="card"><h3>Táctica de la selección</h3><p class="muted">Se aplica a todos los test matches. Es independiente de la táctica del club.</p>${TACTIC_OPTS.map(o => `<div><b>${o.n}</b><div class="opt">${o.o.map(([v, nn]) => `<button class="${(tac as any)[o.k] === v ? 'on' : ''}" data-a="tactic" data-team="${n.id}" data-k="${o.k}" data-v="${v}">${nn}</button>`).join('')}</div></div>`).join('')}
        <p class="muted small">Rendimiento extra por análisis de rendimiento y concentraciones: +${nationBoost(n).toFixed(1)}</p></div>`;
    }
    if (sec === 'ncal') return `<div class="card"><h3>Calendario de ${H.esc(t.name)} ${w.s.year}/${String(w.s.year + 1).slice(2)}</h3>${fx.map(x => H.fixtureRow(w, x.f, { me: n.id, meta: `${weekLabel(w.s.year, x.f.week)} · ${H.compTitle(x.comp)} · ${x.f.stage === 'R' ? 'Fecha ' + x.f.round : x.f.stage}` })).join('') || '<p class="muted">Sin partidos.</p>'}
      <p class="muted small">Las fases finales y los clasificatorios aparecen a medida que se definen.</p></div>`;
    if (sec === 'ncomps') {
      // todas las competencias de selecciones, primero las que juega la suya
      const plays = (x: CompState) => x.teams.includes(n.id) || x.fixtures.some(f => f.home === n.id || f.away === n.id);
      const comps = w.allComps().filter(x => COMP[x.id].national).sort((a, b) => Number(plays(b)) - Number(plays(a)));
      if (!comps.length) return `<div class="card"><p class="muted">No hay torneos de selecciones esta temporada.</p><button class="btn sm" data-a="ranking">🌍 Ranking mundial</button></div>`;
      if (!this.compSel || !comps.some(x => x.id === this.compSel)) this.compSel = comps[0].id;
      return `<div class="btns" style="justify-content:flex-end;margin-bottom:6px"><button class="btn sm" data-a="ranking">🌍 Ranking mundial</button></div><div class="tabs">${comps.map(x => `<button class="${x.id === this.compSel ? 'on' : ''}" data-a="openComp" data-id="${x.id}">${plays(x) ? H.badge(n.id, 14) + ' ' : ''}${COMP[x.id].name}</button>`).join('')}</div>` + this.compBody(comps.find(x => x.id === this.compSel)!, n.id);
    }
    if (sec === 'nyouth') {
      const youth = n.youth.map(y => ({ y, p: w.p(y.pid) })).filter(o => o.p).sort((a, b) => b.p!.pot - a.p!.pot);
      const rows = youth.map(({ y, p }) => `<tr><td><a href="#" data-a="player" data-id="${p!.id}">${H.esc(fullName(p!))}</a></td><td>${p!.pos}</td><td class="n">${p!.age}</td><td class="n">${H.ovrTag(ovr(p!))}</td><td class="n">${p!.pot}</td><td>${p!.club ? H.badge(p!.club, 18) + ' ' + H.esc(TEAM[p!.club].short) : '<span class="tag green">Libre</span>'}</td><td class="n">${y.year}</td>
        <td class="n">${y.grant ? '<span class="tag gold">Becado</span>' : `<button class="btn sm" data-a="ngrant" data-id="${p!.id}" ${n.budget < grantCost(n) ? 'disabled' : ''}>Becar · ${H.money(grantCost(n))}</button>`}</td></tr>`).join('');
      return `<div class="card"><h3>Juveniles de la academia</h3><p class="muted small">Cada temporada la academia gradúa juveniles elegibles (${1 + n.infra.academy + (n.programs.u20 ? 2 : 0)} por temporada con la academia y los programas actuales). Pasan a clubes del país o quedan libres. Una beca les suma 4 de potencial.</p>
        ${rows ? `<table class="t"><tr><th>Jugador</th><th>Puesto</th><th class="n">Edad</th><th class="n">Nivel</th><th class="n">Potencial</th><th>Club</th><th class="n">Promoción</th><th></th></tr>${rows}</table>` : '<p class="muted">Todavía no hay graduados.</p>'}</div>`;
    }
    if (sec === 'nfed') {
      const infra = (Object.keys(NINFRA_NAME) as NInfra[]).map(k => {
        const lvl = n.infra[k]; const up = n.upgrades.find(u => u.kind === k);
        return `<div class="card"><div class="spread"><b>${NINFRA_NAME[k]}</b><span style="color:var(--acc2)">${'★'.repeat(lvl)}${'☆'.repeat(5 - lvl)}</span></div><p class="muted small">${NINFRA_DESC[k]}</p>
          ${up ? `<div class="small">En obras: faltan ${up.weeks} semanas</div><div class="bar"><i style="width:${(1 - up.weeks / up.total) * 100}%;background:var(--acc)"></i></div>` : lvl < 5 ? `<button class="btn sm" data-a="nupgrade" data-id="${k}" ${n.budget < nationUpgradeCost(n, k) ? 'disabled' : ''}>Mejorar · ${H.money(nationUpgradeCost(n, k))}</button>` : '<span class="tag green">Nivel máximo</span>'}</div>`;
      }).join('');
      const progs = (Object.keys(NPROGRAMS) as NProgram[]).map(k => `<div class="spread" style="padding:6px 0"><div><b>${NPROGRAMS[k].n}</b><div class="muted small">${NPROGRAMS[k].d} Cuesta ${H.money(NPROGRAMS[k].cost * sc)} al año.</div></div>
        <button class="btn sm ${n.programs[k] ? 'pri' : ''}" data-a="nprog" data-id="${k}">${n.programs[k] ? 'Activo' : 'Activar'}</button></div>`).join('');
      return `<h3>Infraestructura de la federación</h3><p class="muted small">Presupuesto disponible: <b>${H.money(n.budget)}</b>. Las obras se pagan al empezar y tardan varias semanas.</p><div class="grid g4">${infra}</div>
        <div class="card" style="margin-top:12px"><h3>Programas</h3><p class="muted small">Se pagan semana a semana del presupuesto de la federación.</p>${progs}</div>`;
    }
    // finanzas
    const inc = Object.entries(n.season).filter(([, v]) => v > 0), exp = Object.entries(n.season).filter(([, v]) => v < 0);
    return `<div class="grid g2"><div class="card"><h3>Presupuesto de la federación</h3><div class="cond" style="font-size:36px;font-weight:800;color:${n.budget < 0 ? 'var(--red)' : 'var(--acc)'}">${H.money(n.budget)}</div>
        <div class="muted small">Aporte anual de World Rugby y sponsors: ${H.money(sc * 0.55)} · más entradas y TV de cada test match</div>
        <h3 style="margin-top:14px">Esta temporada</h3><table class="t">${inc.map(([k, v]) => `<tr><td>${k}</td><td class="n" style="color:var(--acc)">+${H.money(v)}</td></tr>`).join('')}${exp.map(([k, v]) => `<tr><td>${k}</td><td class="n" style="color:#ff8f84">${H.money(v)}</td></tr>`).join('')}</table></div>
      <div class="card"><h3>Historial</h3><table class="t"><tr><th>Temporada</th><th class="n">Ranking</th><th>Títulos</th><th class="n">Balance</th><th class="n">Federación</th></tr>${n.seasons.map(s => `<tr><td>${s.year}/${String(s.year + 1).slice(2)}</td><td class="n">${s.rank}°</td><td>${s.trophies.join(', ') || '—'}</td><td class="n">${H.money(s.balance)}</td><td class="n">${s.board}%</td></tr>`).join('') || '<tr><td class="muted">Primera temporada</td></tr>'}</table></div></div>`;
  }

  // ---------- modo libre ----------
  freeView(): string {
    const w = this.w!;
    w.prepareWeek();
    const week = w.fixturesOfWeek();
    if (this.weekFilter && !week.some(x => x.comp.id === this.weekFilter)) this.weekFilter = '';
    const seasonOver = w.s.week >= 52;
    const groups: Record<string, string> = { europa: 'Europa', sur: 'Hemisferio sur y Japón', sudamerica: 'Sudamérica', selecciones: 'Selecciones' };
    if (this.compSel) {
      const comp = w.allComps().find(c => c.id === this.compSel);
      return `<div class="wrap"><div class="btns" style="margin:6px 0"><button class="btn" data-a="closeComp">← Modo libre</button></div>${this.compBody(comp)}</div>`;
    }
    return `<div class="top"><div class="in"><span style="font-size:28px">🏉</span><div><div class="name">Modo libre</div><div class="sub">${weekLabel(w.s.year, w.s.week)} · semana ${w.s.week + 1} de 52</div></div><div class="grow"></div>
      <button class="btn pri" data-a="freeWeek" ${this.busy || seasonOver ? 'disabled' : ''}>Avanzar semana ▸</button><button class="btn" data-a="freeSeason" ${this.busy || seasonOver ? 'disabled' : ''}>Simular temporada</button><button class="btn sm" data-a="menu">☰</button></div></div>
      <div class="wrap">
      ${seasonOver ? `<div class="card" style="margin-bottom:12px;border-color:var(--acc2)"><div class="spread"><b>🏆 Terminó la temporada ${w.s.year}/${String(w.s.year + 1).slice(2)}</b><button class="btn gold" data-a="freeNewSeason">Comenzar temporada ${w.s.year + 1}/${String(w.s.year + 2).slice(2)}</button></div></div>` : ''}
      <div class="grid g2">
        <div class="card"><div class="spread"><h3>Partidos de esta semana</h3>${week.length ? `<select data-a="weekFilter"><option value="">Todos los torneos (${week.length})</option>${[...new Set(week.map(x => x.comp.id))].map(id => `<option value="${id}" ${this.weekFilter === id ? 'selected' : ''}>${H.esc(COMP[id].name)} (${week.filter(x => x.comp.id === id).length})</option>`).join('')}</select>` : ''}</div>
          ${(() => { const shown = week.filter(x => !this.weekFilter || x.comp.id === this.weekFilter); return shown.length ? shown.map(({ comp, f }) => H.fixtureRow(w, f, { watch: true, meta: H.compTitle(comp) + ' · ' + (f.stage === 'R' ? 'Fecha ' + f.round : f.stage) })).join('') : '<p class="muted">No hay partidos esta semana.</p>'; })()}</div>
        <div class="card"><h3>Base de jugadores</h3><p class="muted">${w.s.players.length.toLocaleString('es-CL')} jugadores en ${TEAMS.length} equipos. Busca por nombre, equipo, país o puesto.</p><button class="btn" data-a="playerDb">🔎 Explorar jugadores</button> <button class="btn" data-a="ranking">🌍 Ranking mundial</button>
          <h3 style="margin-top:14px">Torneo personalizado</h3><p class="muted">Arma tu propio torneo con los equipos que quieras: liga, liga con semifinales o eliminación directa.</p><button class="btn" data-a="customNew">➕ Crear torneo</button>
          ${w.s.customComps.length ? `<div style="margin-top:10px">${w.s.customComps.map(c => `<div class="spread" style="padding:4px 0"><a href="#" data-a="openComp" data-id="${c.id}">${H.esc(COMP[c.id].name)}</a><span class="muted small">${c.champion ? '🏆 ' + H.esc(TEAM[c.champion].name) : 'en juego'}</span></div>`).join('')}</div>` : ''}</div>
      </div>
      ${Object.entries(groups).map(([g, n]) => `<h3 style="margin-top:18px">${n}</h3><div class="grid g3">${w.s.comps.filter(c => COMP[c.id].region === g).map(c => this.compCard(c)).join('')}</div>`).join('')}
      <h3 style="margin-top:18px">Calendario internacional</h3><p class="muted small">El Mundial se juega cada 4 años (2027 en Australia, 2031 en Estados Unidos). Los 2 primeros de cada grupo clasifican directo al siguiente Mundial; el resto de los cupos se juega la temporada anterior con el mismo sistema de 2027: Rugby Europe Championship, Pacific Nations Cup, Sudamérica Rugby, Rugby Africa Cup y Asia Rugby Championship, repechajes intercontinentales y Torneo de Repechaje Final. El Nations Championship y la Nations Cup se juegan en los años pares, y The Rugby Championship todos los años menos el del Mundial.</p>
      </div>`;
  }
  compCard(c: CompState): string {
    const w = this.w!; const def = COMP[c.id];
    const played = c.fixtures.filter(f => f.played).length;
    let lead = '';
    if (c.champion) lead = `🏆 ${H.badge(c.champion, 20)} ${H.esc(TEAM[c.champion].name)}`;
    else if (played) { const t = c.groups.length ? null : w.table(c)[0]; lead = t ? `Líder: ${H.badge(t.team, 20)} ${H.esc(TEAM[t.team].short)} (${t.pts})` : 'Fase de grupos en juego'; }
    else lead = `Empieza el ${weekLabel(c.year, c.weeks[0])}`;
    return `<div class="card click" data-a="openComp" data-id="${c.id}" style="border-left:4px solid ${def.color === '#111111' ? '#888' : def.color}"><div class="cond" style="font-size:19px;font-weight:700">${def.name}</div><div class="muted small">${seasonLabel(c.year, def)} · ${c.teams.length} equipos · ${played}/${c.fixtures.length} partidos</div><div style="margin-top:6px" class="small">${lead}</div></div>`;
  }

  // ---------- partido ----------
  prepView(): string {
    const w = this.w!; const c = career(w); const { comp, f } = this.prep!;
    const me = mySide(w, f); const isNat = me !== c.team;
    const opp = f.home === me ? f.away : f.home;
    const mine = w.lineupFor(me), theirs = w.lineupFor(opp);
    const list = (ps: Player[]) => `<table class="t">${ps.slice(0, 15).map((p, i) => `<tr class="click" data-a="player" data-id="${p.id}"><td class="muted">${i + 1}</td><td>${H.esc(p.fn[0] + '. ' + p.ln)}</td><td class="muted small">${SLOT_NAME[i]}</td><td class="n">${H.ovrTag(matchOvr(p, SLOT_POS[i]))}</td></tr>`).join('')}</table>`;
    const unavailable = isNat ? '' : w.squad(c.team).filter(p => !w.available(p)).map(p => `${H.esc(p.ln)}${p.inj ? ' 🩹' : p.susp ? ' 🟥' : ' ' + H.flag(p.nat)}`).join(', ');
    return this.header() + `<div class="wrap"><div class="card"><div class="muted small">${H.compTitle(comp)} · ${f.stage === 'R' ? 'Fecha ' + f.round : H.esc(f.stage)} · ${f.neutral ? 'Cancha neutral' : H.esc(TEAM[f.home].stadium)}</div>${H.fixtureRow(w, f)}
      <div class="btns" style="margin-top:10px;justify-content:center"><button class="btn pri big" data-a="playLive">▶ Ver en vivo</button><button class="btn big" data-a="playQuick">⚡ Simular resultado</button></div></div>
      <div class="grid g2" style="margin-top:12px"><div class="card"><div class="spread"><h3>${H.esc(TEAM[me].short)} ${H.ovrTag(w.teamStrength(me))}</h3><button class="btn sm" data-a="tab" data-id="${isNat ? 'nation' : 'squad'}" data-sub="lineup">${isNat ? 'Cambiar convocatoria' : 'Cambiar alineación'}</button></div>${list(mine)}${unavailable ? `<p class="muted small">No disponibles: ${unavailable}</p>` : ''}</div>
      <div class="card"><h3>${H.esc(TEAM[opp].short)} ${H.ovrTag(w.teamStrength(opp))}</h3>${list(theirs)}</div></div>
      <div class="card" style="margin-top:12px"><h3>Táctica para este partido</h3>${TACTIC_OPTS.map(o => `<div class="spread"><b class="small">${o.n}</b><div class="opt" style="margin:4px 0">${o.o.map(([v, n]) => `<button class="${(w.s.clubs[me].tactics as any)[o.k] === v ? 'on' : ''}" data-a="tactic" data-k="${o.k}" data-v="${v}">${n}</button>`).join('')}</div></div>`).join('')}</div></div>`;
  }
  startLive(comp: CompState, f: Fixture, userTeam: string | null, onDone: (m: Match) => void, kind: 'career' | 'free' = 'free', resume?: LiveSave) {
    const w = this.w!;
    const seed = resume?.seed ?? w.rng.int(1e9);
    const m = w.newMatch(comp, f, undefined, undefined, seed);
    const user = userTeam === f.home ? 0 : userTeam === f.away ? 1 : -1;
    const actions = resume?.actions ?? []; let steps = 0;
    // retomar: se vuelve a jugar igual hasta donde quedó (mismo seed y mismos cambios del usuario)
    if (resume) for (let s = 0; s < resume.steps && !m.done; s++) { for (const ac of actions.filter(x => x.step === s)) this.applyLiveAction(m, user, ac); m.step(); steps++; }
    this.live = { m, comp, f, pitch: null, queue: [], speed: resume?.speed ?? 1, paused: false, user, tab: 'feed', finished: false, subOut: null, cur: null, until: 0, onDone, seed, steps, actions, kind, resumed: !!resume };
    this.saveLive();
    this.screen = 'live'; this.render();
  }
  applyLiveAction(m: Match, user: number, ac: LiveAction) {
    if (user < 0) return; const sd = m.s[user];
    if (ac.a === 'sub') { const p = sd.bench.find(x => x.id === ac.pid); if (p && !sd.used.has(p.id)) { m.swap(sd, user, ac.slot, p, false); m.rerate(); } }
    else (sd.inp.tactics as any)[ac.k] = ac.v;
  }
  saveLive() {
    const L = this.live; if (!L) return;
    const data: LiveSave = { fid: L.f.id, comp: L.comp.id, seed: L.seed, steps: L.steps, actions: L.actions, kind: L.kind, speed: L.speed };
    store.set(LIVE_SAVE, JSON.stringify(data));
  }
  /** Si quedó un partido en vivo a medias (por ejemplo, se recargó la página), lo retoma */
  resumeLive(): boolean {
    const raw = store.get(LIVE_SAVE); const w = this.w; if (!raw || !w) return false;
    let ls: LiveSave; try { ls = JSON.parse(raw); } catch { store.del(LIVE_SAVE); return false; }
    const comp = w.allComps().find(c => c.id === ls.comp); const f = comp?.fixtures.find(x => x.id === ls.fid);
    if (!comp || !f || f.played) { store.del(LIVE_SAVE); return false; }
    if (ls.kind === 'career' && w.s.mode === 'career') { this.prep = { comp, f }; this.startLive(comp, f, mySide(w, f), m => this.afterUserMatch(m), 'career', ls); }
    else this.startLive(comp, f, w.s.mode === 'career' ? career(w).team : null, m => this.freeLiveDone(comp, f, m), 'free', ls);
    this.toast(`Retomamos el partido donde quedó (minuto ${Math.floor(this.live!.m.t / 60)}).`);
    return true;
  }
  freeLiveDone(comp: CompState, f: Fixture, m: Match) {
    const w = this.w!;
    w.playFixture(comp, f, m);
    if (comp.id.startsWith('custom')) { const cur = f.week; if (comp.fixtures.filter(x => x.week === cur).every(x => x.played)) { w.ensureStage(comp, cur + 1); w.checkChampion(comp); } }
    this.summary = { m, f, comp, others: [] }; this.live = null; this.save(); this.screen = 'summary'; this.render();
  }
  liveView(): string {
    const L = this.live!; const m = L.m; const [a, b] = m.s;
    return `<div class="match">
      <div class="board"><div class="tm">${H.badge(a.inp.team, 40)}<span class="nm">${H.esc(a.inp.name)}</span></div>
        <div><div class="score" id="lvScore">${m.score[0]} - ${m.score[1]}</div><div class="clock" id="lvClock">0'</div></div>
        <div class="tm r"><span class="nm">${H.esc(b.inp.name)}</span>${H.badge(b.inp.team, 40)}</div></div>
      <div class="pitchwrap"><canvas id="pitch"></canvas></div>
      <div class="spread"><div class="btns">
        <button class="btn sm" data-a="lvPause" id="lvPause">⏸ Pausa</button>
        ${[0.5, 1, 2, 4, 8].map(s => `<button class="btn sm ${L.speed === s ? 'pri' : ''}" data-a="lvSpeed" data-id="${s}">${String(s).replace('.', ',')}×</button>`).join('')}
        <button class="btn sm" data-a="lvEnd">⏭ Al final</button></div>
        <div id="lvDone"></div></div>
      <div class="tabs">${[['feed', 'Relato'], ['stats', 'Estadísticas'], ['teams', 'Equipos'], ...(L.user >= 0 ? [['tactics', 'Táctica']] : [])].map(([k, n]) => `<button class="${L.tab === k ? 'on' : ''}" data-a="lvTab" data-id="${k}">${n}</button>`).join('')}</div>
      <div class="card" id="lvPanel"></div></div>`;
  }
  mountLive() {
    const L = this.live!;
    const cv = document.getElementById('pitch') as HTMLCanvasElement;
    L.pitch = new Pitch(cv, L.m);
    if (L.resumed && L.m.events.length) {
      const last = L.m.events[L.m.events.length - 1]; L.pitch.setEvent(last, L.m, performance.now() - 1e6, 1);
      $('#lvClock').textContent = `${Math.floor(Math.min(last.t / 60, 100))}'`;
    } else for (const e of L.m.events) L.queue.push(e);
    this.renderLivePanel();
    const loop = (now: number) => {
      if (!this.live || this.screen !== 'live') return;
      this.tickLive(now);
      L.pitch!.draw(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stopLive() { /* el bucle se detiene solo al cambiar de pantalla */ }
  tickLive(now: number) {
    const L = this.live!; if (L.paused) return;
    if (L.cur && now < L.until) return;
    if (!L.queue.length) {
      if (L.m.done) { if (!L.finished) this.finishLive(); return; }
      L.queue.push(...L.m.step()); L.steps++;
      if (L.steps % 4 === 0 || L.m.done) this.saveLive();
      if (!L.queue.length) return;
    }
    const e = L.queue.shift()!; L.cur = e;
    L.pitch!.setEvent(e, L.m, now, L.speed);
    L.until = now + Math.max(0.12, e.dur) * 1000 / L.speed;
    $('#lvScore').textContent = `${e.score[0]} - ${e.score[1]}`;
    const min = Math.min(e.t / 60, 100); $('#lvClock').textContent = `${Math.floor(min)}'${e.t >= 4800 && !L.m.knockout ? '+' : ''}`;
    if (e.text && L.tab === 'feed') {
      const feed = document.getElementById('lvFeed');
      if (feed) { const d = document.createElement('div'); if (e.big) d.className = 'big'; d.innerHTML = `<span class="m">${Math.floor(e.t / 60)}'</span>${H.esc(e.text)}`; feed.prepend(d); }
    }
    if (L.tab === 'stats' && (e.kind !== 'phase' || Math.random() < 0.1)) this.renderLivePanel();
    if (L.tab === 'teams' && (e.kind === 'sub' || e.kind === 'injury' || e.kind === 'penalty')) this.renderLivePanel();
  }
  finishLive() {
    const L = this.live!; L.finished = true;
    $('#lvDone').innerHTML = `<button class="btn pri" data-a="lvFinish">Ver resumen ▸</button>`;
  }
  renderLivePanel() {
    const L = this.live!; const m = L.m; const el = document.getElementById('lvPanel'); if (!el) return;
    if (L.tab === 'feed') {
      el.innerHTML = `<div class="feed" id="lvFeed">${m.events.slice(0, m.events.length - L.queue.length).filter(e => e.text).reverse().map(e => `<div class="${e.big ? 'big' : ''}"><span class="m">${Math.floor(e.t / 60)}'</span>${H.esc(e.text)}</div>`).join('')}</div>`;
    } else if (L.tab === 'stats') {
      const [a, b] = m.ts; const tp = a.poss + b.poss || 1, tt = a.terr + b.terr || 1;
      const row = (n: string, x: number, y: number, fmt = (v: number) => String(Math.round(v))) => {
        const tot = x + y || 1; return `<div class="statrow"><div class="lbl">${n}</div><b>${fmt(x)}</b><div class="dual"><i style="width:${x / tot * 100}%;background:${m.s[0].inp.color === '#ffffff' ? '#ddd' : m.s[0].inp.color}"></i><i style="width:${y / tot * 100}%;background:${m.s[1].inp.color === '#ffffff' ? '#ddd' : m.s[1].inp.color}"></i></div><b style="text-align:right">${fmt(y)}</b></div>`;
      };
      el.innerHTML = row('Posesión %', a.poss / tp * 100, b.poss / tp * 100) + row('Territorio %', a.terr / tt * 100, b.terr / tt * 100) + row('Tries', a.tries, b.tries) + row('Metros ganados', a.m, b.m) + row('Quiebres de línea', a.lb, b.lb) +
        row('Tackles', a.tkl, b.tkl) + row('Tackles errados', a.mt, b.mt) + row('Pelotas robadas', a.to, b.to) + row('Penales cometidos', a.pc, b.pc) + row('Scrums ganados', a.scrW, b.scrW) + row('Lineouts ganados', a.loW, b.loW) +
        row('Patadas', a.kicks, b.kicks) + row('Amarillas', a.yc, b.yc) + row('Rojas', a.rc, b.rc);
    } else if (L.tab === 'teams') {
      el.innerHTML = `<div class="grid g2">${m.s.map((sd, ti) => {
        const on = sd.field.map((p, slot) => {
          if (!p) return '';
          const st = m.ps.get(p.id)!; const e = Math.round(sd.energy.get(p.id) ?? 100);
          const binned = sd.binned.some(b => b.slot === slot), red = sd.red.has(slot);
          const sel = L.user === ti && L.subOut === slot;
          return `<tr class="${L.user === ti ? 'click' : ''}" ${L.user === ti ? `data-a="lvOut" data-id="${slot}"` : ''} style="${sel ? 'outline:1px solid var(--acc2)' : ''}"><td class="muted">${slot + 1}</td><td>${H.esc(p.ln)} ${binned ? '🟨' : ''}${red ? '🟥' : ''}${st.tries ? ' 🏉'.repeat(st.tries) : ''}</td><td class="n small">${e}%</td></tr>`;
        }).join('');
        const bench = sd.bench.map(p => {
          const used = sd.used.has(p.id);
          return `<tr class="${L.user === ti && !used && L.subOut != null ? 'click' : ''}" ${L.user === ti && !used ? `data-a="lvIn" data-id="${p.id}"` : ''}><td class="muted">${used ? '✓' : ''}</td><td class="${used ? 'muted' : ''}">${H.esc(p.ln)} <span class="muted small">${p.pos}</span></td><td></td></tr>`;
        }).join('');
        // los que ya salieron (cambio, lesión o roja) siguen mostrando lo que hicieron
        const onIds = new Set(sd.field.filter(Boolean).map(p => p!.id));
        const benchIds = new Set(sd.bench.map(p => p.id));
        const gone = sd.inp.players.filter(p => !onIds.has(p.id) && (!benchIds.has(p.id) || sd.used.has(p.id)));
        const off = gone.map(p => { const st = m.ps.get(p.id); return `<tr><td class="muted">↩</td><td class="muted">${H.esc(p.ln)} ${st?.tries ? ' 🏉'.repeat(st.tries) : ''}${st?.pts && st.pts > (st.tries || 0) * 5 ? ` <span class="small">${st.pts} pts</span>` : ''}</td><td class="n small muted">${st?.rc ? '🟥 expulsado' : st?.inj ? '🚑 lesionado' : 'salió'}</td></tr>`; }).join('');
        return `<div><h3>${H.esc(sd.inp.short)}</h3><table class="t">${on}</table>${off ? `<div class="muted small" style="margin:6px 0">Salieron</div><table class="t">${off}</table>` : ''}<div class="muted small" style="margin:6px 0">Banca</div><table class="t">${bench}</table>${L.user === ti ? `<p class="muted small">${L.subOut != null ? 'Ahora toca al suplente que entra.' : 'Para hacer un cambio, toca al jugador que sale.'}</p>` : ''}</div>`;
      }).join('')}</div>`;
    } else {
      const t = m.s[L.user].inp.tactics;
      el.innerHTML = TACTIC_OPTS.map(o => `<div><b class="small">${o.n}</b><div class="opt">${o.o.map(([v, n]) => `<button class="${(t as any)[o.k] === v ? 'on' : ''}" data-a="lvTactic" data-k="${o.k}" data-v="${v}">${n}</button>`).join('')}</div></div>`).join('') + '<p class="muted small">Estos cambios valen solo para este partido.</p>';
    }
  }
  summaryView(): string {
    const w = this.w!; const S = this.summary!; const m = S.m; const f = S.f;
    const scorers = (ti: number) => m.s[ti].inp.players.map(p => ({ p, s: m.ps.get(p.id)! })).filter(x => x.s.pts > 0).map(x => `${H.esc(x.p.ln)} ${x.s.tries ? `${x.s.tries}T ` : ''}${x.s.conv ? `${x.s.conv}C ` : ''}${x.s.pens ? `${x.s.pens}P ` : ''}${x.s.dg ? `${x.s.dg}D` : ''}`).join(' · ');
    const mom = w.pmap.get(f.mom!);
    const ratings = m.ratings();
    const best = (ti: number) => m.s[ti].inp.players.filter(p => ratings.has(p.id)).sort((a, b) => ratings.get(b.id)! - ratings.get(a.id)!).slice(0, 5).map(p => `${H.esc(p.ln)} <b>${ratings.get(p.id)!.toFixed(1)}</b>`).join(' · ');
    const back = w.s.mode === 'career' ? 'Volver al club' : 'Volver';
    return `<div class="match"><div class="board"><div class="tm">${H.badge(f.home, 44)}<span class="nm">${H.esc(TEAM[f.home].name)}</span></div><div><div class="score">${f.hs} - ${f.as}</div><div class="clock">FINAL${m.extra ? ' (alargue)' : ''}</div></div><div class="tm r"><span class="nm">${H.esc(TEAM[f.away].name)}</span>${H.badge(f.away, 44)}</div></div>
      <div class="card" style="margin-top:10px"><div class="spread"><div><b>${H.esc(TEAM[f.home].short)}:</b> ${scorers(0) || '—'}</div></div><div style="margin-top:4px"><b>${H.esc(TEAM[f.away].short)}:</b> ${scorers(1) || '—'}</div>
      ${mom ? `<p>⭐ Jugador del partido: <b>${H.esc(fullName(mom))}</b></p>` : ''}
      <p class="small muted">Mejores: ${H.esc(TEAM[f.home].short)} ${best(0)}<br>${H.esc(TEAM[f.away].short)} ${best(1)}</p></div>
      ${S.others.length ? `<div class="card" style="margin-top:10px"><h3>Otros resultados de la semana</h3>${S.others.slice(0, 30).map(o => H.fixtureRow(w, o, { meta: COMP[o.comp].name })).join('')}</div>` : ''}
      <div class="btns" style="margin:14px 0 30px;justify-content:center"><button class="btn pri big" data-a="summaryBack">${back} ▸</button></div></div>`;
  }
  /** Mercado de entrenadores: sin trabajo, o mirando vacantes mientras diriges */
  firedView(): string {
    const w = this.w!; const c = career(w); const idle = unemployed(w);
    const last = c.seasons[c.seasons.length - 1];
    return `<div class="top"><div class="in"><span style="font-size:28px">💼</span><div><div class="name">${idle ? 'Sin equipo' : 'Puestos vacantes'}</div><div class="sub">${H.esc(c.manager)} · ${weekLabel(w.s.year, w.s.week)}</div></div><div class="grow"></div>
      <span class="stat" title="Reputación como entrenador">⭐ Reputación ${repOf(w)}</span>
      ${idle ? `<button class="btn pri" data-a="jobWait">Esperar ofertas (4 semanas) ▸</button>` : `<button class="btn" data-a="jobsBack">← Volver</button>`}
      <button class="btn sm" data-a="menu">☰</button></div></div>
      <div class="wrap">
      <div class="card"><p>${idle ? 'No estás dirigiendo a ningún equipo. Puedes asumir cualquier club o selección sin entrenador que acepte tu reputación, o esperar a que se abran otros puestos (el mundo sigue jugándose mientras tanto).' : 'Clubes y selecciones que hoy no tienen entrenador. Si asumes otro club dejas el actual; una selección puedes dirigirla a la par de tu club.'}</p>
        <p class="muted small">La reputación sube al cumplir objetivos (sobre todo los de prioridad alta) y ganar títulos, y baja con los objetivos fallados y los despidos. ${last ? `Última temporada: ${H.esc(last.pos)}${last.trophies.length ? ' · 🏆 ' + H.esc(last.trophies.join(', ')) : ''}.` : ''}</p></div>
      <h3 style="margin:14px 0 8px">Clubes sin entrenador</h3>${this.vacancyCards(false)}
      <h3 style="margin:14px 0 8px">Selecciones sin entrenador</h3>${this.vacancyCards(true)}
      <div class="btns" style="justify-content:center;margin:20px 0 40px"><button class="btn" data-a="home">Volver al inicio</button></div></div>`;
  }

  // ---------- flujo de semanas ----------
  finishWeek(): 'ok' | 'season-end' {
    const w = this.w!;
    if (w.s.week >= 52) return 'season-end';
    w.simulateWeek();
    if (w.s.mode === 'career') careerWeek(w);
    const r = w.endWeek(t => w.s.mode === 'career' ? trainMul(w, t) : 1, t => w.s.mode === 'career' ? trainFocus(w, t) : null);
    return r;
  }
  advanceCareer() {
    const w = this.w!; const c = career(w);
    if (w.s.week >= 52) { this.seasonEnd(); return; }
    for (let i = 0; i < 60; i++) {
      w.prepareWeek();
      const mine = w.fixturesOfWeek().find(x => isMine(w, x.f));
      if (mine) { this.prep = mine; this.screen = 'prep'; this.save(); this.render(); return; }
      const offersBefore = c.offers.length;
      const r = this.finishWeek();
      if (r === 'season-end') { this.seasonEnd(); return; }
      if (c.alerts?.length) { this.careerAlerts(); return; }
      if (c.offers.length > offersBefore) this.toast('Llegó una oferta por un jugador (ver Fichajes)');
      w.prepareWeek();
      const nx = w.fixturesOfWeek().find(x => isMine(w, x.f));
      if (nx) { this.prep = nx; this.screen = 'prep'; break; }
    }
    this.save(); this.render();
  }
  afterUserMatch(m: Match) {
    const w = this.w!; const { comp, f } = this.prep || { comp: this.live!.comp, f: this.live!.f };
    if (!f.played) w.playFixture(comp, f, m);
    // si esta semana juegan el club y la selección, primero el otro partido
    const pending = w.fixturesOfWeek().find(x => isMine(w, x.f));
    if (pending) { this.summary = { m, f, comp, others: [] }; this.prep = pending; this.pendingPrep = true; this.live = null; this.save(); this.screen = 'summary'; this.render(); return; }
    const before = new Set(w.allComps().flatMap(c => c.fixtures).filter(x => x.played).map(x => x.id));
    const r = this.finishWeek();
    const others = w.allComps().flatMap(c => c.fixtures).filter(x => x.played && !before.has(x.id));
    this.summary = { m, f, comp, others };
    this.prep = null; this.live = null;
    this.save();
    if (r === 'season-end') { this.pendingSeasonEnd = true; }
    this.screen = 'summary'; this.render();
  }
  /** Asumir un club o una selección vacante */
  takeJob(id: string, isNat: boolean) {
    const w = this.w!; const c = career(w);
    // si la temporada ya terminó, el nuevo cargo empieza con la temporada siguiente
    if (w.s.week >= 52) { w.endSeason(); newSeasonCareer(w); }
    const msg = isNat ? takeNationJob(w, id) : takeClub(w, id);
    if (msg) { this.toast(msg, true); this.render(); return; }
    this.save(); this.screen = 'career';
    if (isNat) { this.ctx = 'nation'; this.tab = 'nhome'; } else { this.ctx = 'club'; this.tab = c.sponsor ? 'home' : 'finance'; }
    this.render(); this.toast(`Nuevo cargo: ${TEAM[id].name}${!isNat && !c.sponsor ? '. Elige un sponsor en Finanzas.' : ''}`);
  }
  pendingSeasonEnd = false;
  seasonEnd() {
    const w = this.w!;
    const c = career(w);
    const done = c.endedYear === w.s.year ? c.seasons.find(x => x.year === w.s.year) || { pos: '—', trophies: [] } : null;
    const club0 = c.clubless ? null : c.team; const nat0 = c.nation?.id ?? null;
    const res = done ? { pos: done.pos, trophies: done.trophies, prize: 0, obj: c.objectives, nat: null, rep: [repOf(w), repOf(w)] as [number, number] } : careerSeasonEnd(w);
    const lostClub = club0 && c.clubless; const lostNat = res.nat && !res.nat.kept;
    const dr = res.rep[1] - res.rep[0];
    this.modal(`<h2>Fin de la temporada ${w.s.year}/${String(w.s.year + 1).slice(2)}</h2>
      ${club0 ? `<h3>${H.badge(club0, 20)} ${H.esc(TEAM[club0].name)}</h3>
      <p>${res.trophies.length ? `🏆 Títulos: <b>${res.trophies.join(', ')}</b>` : 'Sin títulos esta temporada.'}</p>
      <p>Posición: ${res.pos}${res.prize ? ` · Premios: ${H.money(res.prize)}` : ''}</p>
      ${this.objList(res.obj, true)}
      <p>Confianza de la directiva: <b>${Math.round(c.board)}%</b>${lostClub ? ' · <b style="color:var(--red)">te despidieron</b>' : ''}</p>` : ''}
      ${res.nat ? `<h3 style="margin-top:10px">${H.badge(res.nat.id, 20)} ${H.esc(TEAM[res.nat.id].name)}</h3>${this.objList(res.nat.obj, true)}${lostNat ? '<p><b style="color:var(--red)">La federación decidió no seguir contigo.</b></p>' : ''}` : nat0 ? '' : ''}
      <p style="margin-top:10px">Reputación como entrenador: <b>⭐ ${res.rep[1]}</b> ${dr ? `<span style="color:${dr > 0 ? 'var(--acc)' : 'var(--red)'}">(${dr > 0 ? '+' : ''}${dr})</span>` : ''}</p>
      <h3 style="margin-top:12px">Campeones</h3>${w.s.comps.filter(x => x.champion).map(x => `<div>${H.badge(x.champion!, 18)} ${H.esc(TEAM[x.champion!].name)} · <span class="muted">${COMP[x.id].name}</span></div>`).join('')}
      <div class="btns" style="margin-top:14px"><button class="btn pri" data-a="seasonNext">${unemployed(w) ? 'Buscar trabajo ▸' : 'Comenzar la nueva temporada ▸'}</button></div>`);
  }

  // ---------- eventos ----------
  onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!el) { if ((e.target as HTMLElement).id === 'modal') this.closeModal(); return; }
    if (el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    if (el.tagName === 'A') e.preventDefault();
    const a = el.dataset.a!, id = el.dataset.id!; const w = this.w;
    switch (a) {
      case 'home': this.w = null; this.screen = 'start'; this.closeModal(); this.render(); return;
      case 'continue': if (this.load()) { this.screen = this.w!.s.mode === 'career' ? (unemployed(this.w!) ? 'fired' : 'career') : 'free'; this.tab = 'home'; this.compSel = null; if (this.w!.s.mode === 'career' && career(this.w!).clubless) { this.ctx = 'nation'; this.tab = 'nhome'; } if (!this.resumeLive()) this.render(); } return;
      case 'newCareer': this.screen = 'setup'; this.setupTeam = null; this.render(); return;
      case 'newFree': store.del(LIVE_SAVE); this.w = createWorld(Math.floor(Math.random() * 1e9)); this.w.s.mode = 'free'; this.compSel = null; this.screen = 'free'; this.save(); this.render(); return;
      case 'help': this.modal(HELP); return;
      case 'closeModal': this.closeModal(); return;
      case 'setupComp': this.setupComp = id; this.setupTeam = null; this.render(); return;
      case 'setupTeam': this.setupTeam = id; this.render(); return;
      case 'startCareer': { store.del(LIVE_SAVE);
        const nm = (document.getElementById('mgrName') as HTMLInputElement)?.value.trim() || 'Entrenador';
        this.w = createWorld(Math.floor(Math.random() * 1e9)); newCareer(this.w, this.setupTeam!, nm, this.setupNation || null);
        this.w.news(`${nm} asume como nuevo entrenador de ${TEAM[this.setupTeam!].name}${this.setupNation ? ` y de la selección de ${TEAM[this.setupNation].name}` : ''}.`, 'board', this.setupTeam!);
        this.screen = 'career'; this.tab = 'home'; this.compSel = null; this.save(); this.render();
        this.toast('¡Bienvenido! Elige un sponsor en Finanzas antes de empezar.'); return;
      }
      case 'menu': this.modal(`<h2>Menú</h2><div class="btns" style="flex-direction:column;align-items:stretch"><button class="btn" data-a="saveNow">💾 Guardar</button><button class="btn" data-a="help">❓ Cómo jugar</button><button class="btn" data-a="home">🏠 Salir al inicio</button><button class="btn red" data-a="deleteSave">🗑️ Borrar partida guardada</button><button class="btn pri" data-a="closeModal">Cerrar</button></div><p class="muted small">La partida se guarda sola cada semana.</p>`); return;
      case 'saveNow': this.save(); this.toast('Partida guardada'); this.closeModal(); return;
      case 'deleteSave': store.del(SAVE); this.toast('Partida borrada'); this.w = null; this.screen = 'start'; this.closeModal(); this.render(); return;
      case 'tab': {
        let t = id; if (t === 'nation') t = career(w!).nation ? 'nsquad' : 'ntake';
        this.tab = t; this.ctx = t.startsWith('n') && t !== 'nation' ? 'nation' : 'club';
        if (el.dataset.sub && this.ctx === 'club') this.squadView = el.dataset.sub as any;
        this.screen = 'career'; this.render(); return;
      }
      case 'ctx': { this.ctx = id as any; this.tab = id === 'nation' ? (career(w!).nation ? 'nhome' : 'ntake') : 'home'; this.screen = 'career'; this.render(); return; }
      case 'advance': if (!w) return; if (!career(w).clubless && !career(w).sponsor && w.s.week === 0) { this.toast('Primero elige un sponsor en Finanzas del club', true); this.tab = 'finance'; this.ctx = 'club'; this.screen = 'career'; this.render(); return; } this.advanceCareer(); return;
      case 'squadView': this.squadView = id as any; this.render(); return;
      case 'autoLineup': w!.s.clubs[career(w!).team].lineup = null; this.render(); return;
      case 'tactic': { const club = w!.s.clubs[this.screen === 'prep' && this.prep ? mySide(w!, this.prep.f) : el.dataset.team || career(w!).team]; (club.tactics as any)[el.dataset.k!] = el.dataset.v; this.render(); return; }
      case 'train': { const c = career(w!); (c.training as any)[el.dataset.k!] = el.dataset.v; this.render(); return; }
      case 'leaveNation': { const c = career(w!); if (!c.nation) return; this.modal(`<h2>¿Renunciar a la selección?</h2><p>Dejas de dirigir a ${H.esc(TEAM[c.nation.id].name)}${c.clubless ? ' y quedas sin equipo' : ''}. Su presupuesto y sus obras quedan en la federación.</p><div class="btns"><button class="btn red" data-a="leaveNationOk">Renunciar</button><button class="btn" data-a="closeModal">Cancelar</button></div>`); return; }
      case 'leaveNationOk': { resignNation(w!); this.closeModal(); this.save(); if (unemployed(w!)) this.screen = 'fired'; else { this.tab = 'home'; this.ctx = 'club'; } this.render(); return; }
      case 'nupgrade': { const n = career(w!).nation!; const msg = nationStartUpgrade(w!, n, id as NInfra); if (msg) this.toast(msg, true); else this.save(); this.render(); return; }
      case 'nprog': { const n = career(w!).nation!; n.programs[id as NProgram] = !n.programs[id as NProgram]; this.save(); this.render(); return; }
      case 'ngrant': { const n = career(w!).nation!; const msg = giveGrant(w!, n, +id); if (msg) this.toast(msg, true); else { this.toast('Beca entregada: +4 de potencial'); this.save(); } this.render(); return; }
      case 'nautoLineup': { const n = career(w!).nation!; w!.s.clubs[n.id].lineup = undefined as any; w!.invalidate(); this.save(); this.render(); return; }
      case 'openComp': this.compSel = id; this.compTab = 'table'; if (this.screen === 'career') { const toNat = !!career(w!).nation && !!COMP[id]?.national; this.tab = toNat ? 'ncomps' : 'comps'; this.ctx = toNat ? 'nation' : 'club'; } this.render(); return;
      case 'closeComp': this.compSel = null; this.render(); return;
      case 'compTab': this.compTab = id; this.render(); return;
      case 'player': this.playerModal(+id); return;
      case 'editPlayer': this.editPlayerModal(+id); return;
      case 'savePlayer': {
        const p = w!.pmap.get(+id); if (!p) return;
        const val = (k: string) => +(document.querySelector<HTMLInputElement>(`input[data-a=pe][data-k=${k}]`)?.value || NaN);
        for (const k of ATTRS) { const v = val(k); if (Number.isFinite(v)) p.a[k] = Math.round(Math.max(20, Math.min(99, v))); }
        const age = val('age'); if (Number.isFinite(age)) p.age = Math.round(Math.max(16, Math.min(45, age)));
        const pot = val('pot'); if (Number.isFinite(pot)) p.pot = Math.round(Math.max(20, Math.min(99, pot)));
        p.pot = Math.max(p.pot, ovr(p));
        if (!p.real) {
          const fn = (document.getElementById('peFn') as HTMLInputElement)?.value.trim(); const ln = (document.getElementById('peLn') as HTMLInputElement)?.value.trim();
          if (fn) p.fn = fn.slice(0, 20); if (ln) p.ln = ln.slice(0, 24).replace(/\s+/g, ' ');
        }
        w!.invalidate(); this.save(); this.toast(`${fullName(p)} actualizado`); if (this.screen !== "live") this.render(); this.playerModal(p.id); return;
      }
      case 'team': this.teamModal(id); return;
      case 'shortlist': { const c = career(w!); if (!c.shortlist.includes(+id)) c.shortlist.push(+id); else c.shortlist = c.shortlist.filter(x => x !== +id); this.playerModal(+id); return; }
      case 'buyForm': this.buyModal(+id); return;
      case 'buy': {
        const fee = +((document.getElementById('bFee') as HTMLInputElement)?.value || 0), wage = +((document.getElementById('bWage') as HTMLInputElement)?.value || 0), yrs = +((document.getElementById('bYears') as HTMLSelectElement)?.value || 2);
        const r = tryBuy(w!, +id, fee, wage, yrs); this.toast(r.msg, !r.ok);
        if (r.ok) { this.closeModal(); this.save(); this.render(); } return;
      }
      case 'renew': renew(w!, +id, +(el.dataset.y || 2)); this.save(); this.playerModal(+id); this.render(); return;
      case 'release': { const msg = releasePlayer(w!, +id); if (msg) this.toast(msg, true); else { this.closeModal(); this.save(); this.render(); } return; }
      case 'acceptOffer': { const c = career(w!); const o = c.offers[+id]; if (o) acceptOffer(w!, o); this.save(); this.render(); return; }
      case 'rejectOffer': { const c = career(w!); const o = c.offers[+id]; c.offers = c.offers.filter(x => x !== o); this.save(); this.render(); return; }
      case 'counterForm': { const c = career(w!); const o = c.offers[+id]; if (!o) return; const p = w!.p(o.pid);
        this.modal(`<h2>Contraoferta por ${H.esc(fullName(p))}</h2><p class="muted">${H.esc(TEAM[o.from].name)} ofrece ${H.money(o.fee)}. Su valor de mercado es ${H.money(value(p))}. Puedes pedir más, pero si te pasas mucho se retiran. Solo hay una contraoferta por oferta.</p>
          <div class="row" style="gap:10px"><label>Pides (M€) <input id="counterV" type="number" step="0.05" min="0" value="${(o.fee * 1.2).toFixed(2)}" style="width:110px"/></label></div>
          <div class="btns" style="margin-top:12px"><button class="btn pri" data-a="counterOk" data-id="${id}">Enviar contraoferta</button><button class="btn" data-a="closeModal">Cancelar</button></div>`); return; }
      case 'counterOk': { const c = career(w!); const o = c.offers[+id]; if (!o) return; const v = +(document.getElementById('counterV') as HTMLInputElement).value;
        if (!(v > 0)) { this.toast('Ingresa un monto válido', true); return; }
        const msg = counterOffer(w!, o, v); this.closeModal(); this.toast(msg); this.save(); this.render(); return; }
      case 'searchMarket': this.render(); return;
      case 'sponsor': { const c = career(w!); c.sponsor = { ...c.sponsorOffers[+id] }; w!.news(`Firmaste con ${c.sponsor.name} como sponsor principal.`, 'good', c.team); this.save(); this.render(); return; }
      case 'upgrade': { const msg = startUpgrade(w!, id as Infra); if (msg) this.toast(msg, true); else this.save(); this.render(); return; }
      case 'playLive': { const { comp, f } = this.prep!; this.startLive(comp, f, mySide(w!, f), m => this.afterUserMatch(m), 'career'); return; }
      case 'playQuick': { const { comp, f } = this.prep!; const m = w!.playFixture(comp, f); this.afterUserMatch(m); return; }
      case 'summaryBack': {
        this.summary = null;
        if (this.pendingPrep && w!.s.mode === 'career' && this.prep) { this.pendingPrep = false; this.screen = 'prep'; this.render(); return; }
        if (w!.s.mode === 'career') { this.screen = 'career'; this.tab = career(w!).clubless ? 'nhome' : 'home'; this.render(); if (this.pendingSeasonEnd) { this.pendingSeasonEnd = false; this.seasonEnd(); } else this.careerAlerts(); }
        else { this.screen = 'free'; this.render(); }
        return;
      }
      case 'seasonNext': {
        this.closeModal(); const c = career(w!);
        if (unemployed(w!)) { this.save(); this.screen = 'fired'; this.render(); return; }
        w!.endSeason(); newSeasonCareer(w!); this.save();
        if (c.clubless) { this.ctx = 'nation'; this.tab = 'nhome'; } else { this.ctx = 'club'; this.tab = 'finance'; }
        this.screen = 'career'; this.render(); this.toast(c.clubless ? 'Nueva temporada con la selección.' : 'Nueva temporada: elige sponsor y revisa el plantel.'); return;
      }
      case 'jobs': this.screen = 'fired'; this.closeModal(); this.render(); return;
      case 'jobsBack': this.screen = 'career'; this.render(); return;
      case 'takeClubJob': case 'takeNatJob': {
        const c = career(w!); const isNat = a === 'takeNatJob';
        const leaving = !isNat && !c.clubless ? c.team : null;
        if (leaving) { this.modal(`<h2>¿Dejar ${H.esc(TEAM[leaving].name)}?</h2><p>Para dirigir a ${H.esc(TEAM[id].name)} tienes que dejar tu club actual.</p><div class="btns"><button class="btn pri" data-a="takeClubJobOk" data-id="${id}">Asumir ${H.esc(TEAM[id].name)}</button><button class="btn" data-a="closeModal">Cancelar</button></div>`); return; }
        this.takeJob(id, isNat); return;
      }
      case 'takeClubJobOk': this.closeModal(); this.takeJob(id, false); return;
      case 'jobWait': {
        const ww = w!;
        for (let i = 0; i < 4; i++) {
          if (ww.s.week >= 52) { ww.endSeason(); newSeasonCareer(ww); }
          ww.prepareWeek();
          if (this.finishWeek() === 'season-end') { idleSeasonEnd(ww); break; }
        }
        this.save(); this.render(); this.toast(`Pasaron unas semanas: ${weekLabel(ww.s.year, ww.s.week)}`); return;
      }
      case 'resignClub': { const c = career(w!); this.modal(`<h2>¿Renunciar a ${H.esc(TEAM[c.team].name)}?</h2><p>Dejas el club${c.nation ? ' y sigues solo con la selección' : ' y quedas sin equipo'}. Renunciar cuando las cosas van mal cuesta poca reputación; dejar un proyecto que funciona, algo más.</p><div class="btns"><button class="btn red" data-a="resignClubOk">Renunciar</button><button class="btn" data-a="closeModal">Cancelar</button></div>`); return; }
      case 'resignClubOk': {
        resignClub(w!); this.closeModal(); this.save();
        if (unemployed(w!)) { this.screen = 'fired'; } else { this.ctx = 'nation'; this.tab = 'nhome'; this.screen = 'career'; }
        this.render(); return;
      }
      // modo libre
      case 'watch': {
        const f = w!.allComps().flatMap(c => c.fixtures.map(x => ({ c, x }))).find(o => o.x.id === +id); if (!f) return;
        this.startLive(f.c, f.x, w!.s.mode === 'career' ? career(w!).team : null, m => this.freeLiveDone(f.c, f.x, m), 'free');
        return;
      }
      case 'freeWeek': { try { const r = this.finishWeek(); if (r === 'season-end') this.toast('Terminó la temporada'); } catch (e) { console.error(e); this.toast(`Error al simular la semana (${(e as Error).message}). Avísame para revisarlo.`); } this.save(); this.render(); return; }
      case 'freeSeason': this.simSeason(); return;
      case 'freeNewSeason': w!.endSeason(); this.save(); this.render(); this.toast(`Temporada ${w!.s.year}/${String(w!.s.year + 1).slice(2)}`); return;
      case 'playerDb': this.dbModal(); return;
      case 'ranking': {
        const list = w!.rankingList();
        this.modal(`<div class="spread"><h2>Ranking mundial</h2><button class="btn" data-a="closeModal">Cerrar</button></div><p class="muted small">Se actualiza con cada test match (fórmula tipo World Rugby: ganarle a uno mejor rankeado suma más, los partidos por más de 15 valen 1,5 y los del Mundial el doble). Los 12 primeros (6 europeos y 6 del resto) juegan el Nations Championship y los 12 siguientes la Nations Cup.</p>
          <table class="t"><tr><th>#</th><th>Selección</th><th class="n">Puntos</th></tr>${list.map((n, i) => `<tr class="click ${i === 11 ? 'cut' : ''}" data-a="team" data-id="${n}"><td>${i + 1}</td><td>${H.badge(n, 20)} ${H.esc(TEAM[n].name)}</td><td class="n">${w!.s.ranking[n].toFixed(2)}</td></tr>`).join('')}</table>`);
        return;
      }
      case 'dbSearch': this.dbModal(); return;
      case 'customNew': this.customModal(); return;
      case 'customKind': this.customModal(id); return;
      case 'customCreate': this.createCustom(); return;
      case 'customRound': { const c = w!.allComps().find(x => x.id === id)!; w!.playCustomRound(c); this.save(); this.render(); return; }
      case 'customAll': { const c = w!.allComps().find(x => x.id === id)!; let g = 0; while (w!.playCustomRound(c) && g++ < 100) { /* */ } this.save(); this.render(); return; }
      // en vivo
      case 'lvPause': { const L = this.live!; L.paused = !L.paused; el.textContent = L.paused ? '▶ Seguir' : '⏸ Pausa'; return; }
      case 'lvSpeed': { const L = this.live!; L.speed = +id; this.saveLive(); document.querySelectorAll('[data-a="lvSpeed"]').forEach(b => b.classList.toggle('pri', (b as HTMLElement).dataset.id === id)); return; }
      case 'lvEnd': { const L = this.live!; L.m.simulate(); L.queue = []; $('#lvScore').textContent = `${L.m.score[0]} - ${L.m.score[1]}`; $('#lvClock').textContent = 'Final'; this.renderLivePanel(); this.finishLive(); return; }
      case 'lvTab': this.live!.tab = id as any; document.querySelectorAll('[data-a="lvTab"]').forEach(b => b.classList.toggle('on', (b as HTMLElement).dataset.id === id)); this.renderLivePanel(); return;
      case 'lvFinish': { const L = this.live!; store.del(LIVE_SAVE); L.onDone(L.m); return; }
      case 'lvOut': { const L = this.live!; L.subOut = +id; this.renderLivePanel(); return; }
      case 'lvIn': {
        const L = this.live!; if (L.subOut == null) return; const sd = L.m.s[L.user]; const p = sd.bench.find(x => x.id === +id);
        if (p && !sd.used.has(p.id)) { L.actions.push({ step: L.steps, a: 'sub', slot: L.subOut, pid: p.id }); L.m.swap(sd, L.user, L.subOut, p, false); L.m.rerate(); L.subOut = null; this.saveLive(); this.renderLivePanel(); this.toast(`Entra ${p.ln}`); }
        return;
      }
      case 'lvTactic': { const L = this.live!; (L.m.s[L.user].inp.tactics as any)[el.dataset.k!] = el.dataset.v; L.actions.push({ step: L.steps, a: 'tac', k: el.dataset.k!, v: el.dataset.v! }); this.saveLive(); this.renderLivePanel(); return; }
    }
  }
  onChange(e: Event) {
    const el = e.target as HTMLInputElement; const a = el.dataset?.a; const w = this.w;
    if (a === 'setupNation') { this.setupNation = el.value; this.render(); return; }
    if (a === 'nslot' && w) {
      const n = career(w).nation!; const club = w.s.clubs[n.id];
      const lu = w.nationPicked(n.id).map(p => p.id);
      club.lineup = placeInLineup(w, lu, +el.dataset.id!, +el.value); w.invalidate(); this.save(); this.render(); return;
    }
    if (a === 'slot' && w) {
      const c = career(w); const club = w.s.clubs[c.team];
      const lu = w.clubLineup(c.team).map(p => p.id);
      club.lineup = placeInLineup(w, lu, +el.dataset.id!, +el.value); w.invalidate(); this.save(); this.render();
    } else if (a === 'mf') {
      const k = el.dataset.k as keyof App['market'];
      (this.market as any)[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.tagName === 'SELECT' || el.type === 'checkbox') this.render();
    } else if (a === 'ticket' && w) { career(w).ticket = +el.value; }
    else if (a === 'weekFilter') { this.weekFilter = el.value; this.render(); }
    else if (a === 'db') { (this.dbFilter as any)[el.dataset.k!] = el.value; this.dbModal(); }
  }
  onInput(e: Event) {
    const el = e.target as HTMLInputElement;
    if (el.dataset?.a === 'pe') {
      // nivel en vivo mientras se editan los atributos
      const id = +(document.querySelector('[data-a=savePlayer]') as HTMLElement)?.dataset.id!; const p = this.w?.pmap.get(id); const o = document.getElementById('peOvr');
      if (p && o) { const a = { ...p.a }; document.querySelectorAll<HTMLInputElement>('input[data-a=pe]').forEach(x => { if ((ATTRS as readonly string[]).includes(x.dataset.k!)) (a as any)[x.dataset.k!] = Math.max(20, Math.min(99, +x.value || 20)); }); o.textContent = String(ovr({ ...p, a })); }
    }
    if (el.dataset?.a === 'ticket') { const v = document.getElementById('ticketV'); if (v) v.textContent = `${el.value} €`; const est = document.getElementById('ticketEst'); if (est) est.innerHTML = this.ticketText(+el.value); }
    if (el.dataset?.a === 'mf' && el.type !== 'checkbox' && el.tagName !== 'SELECT') (this.market as any)[el.dataset.k!] = el.value;
  }

  // ---------- ventanas ----------
  playerModal(id: number) {
    const w = this.w!; const p = w.pmap.get(id); if (!p) return;
    const mine = w.s.mode === 'career' && p.club === career(w).team;
    const isCareer = w.s.mode === 'career';
    const others = POSITIONS.filter(x => x !== p.pos).map(x => ({ x, v: ovrAt(p, x) })).filter(o => o.v >= ovr(p) - 8).sort((a, b) => b.v - a.v).slice(0, 2);
    let actions = '';
    if (isCareer && mine) {
      actions = `<div class="btns"><span class="muted small">Renovar (pide ${H.kwage(renewCost(w, p))}/año):</span>${[1, 2, 3, 4].map(y => `<button class="btn sm" data-a="renew" data-id="${p.id}" data-y="${y}">${y} año${y > 1 ? 's' : ''}</button>`).join('')}<button class="btn sm red" data-a="release" data-id="${p.id}">Liberar</button></div>`;
    } else if (isCareer && !TEAM[p.club || '']?.national) {
      const c = career(w);
      actions = `<div class="btns"><button class="btn pri" data-a="buyForm" data-id="${p.id}">✍️ Hacer oferta</button><button class="btn" data-a="shortlist" data-id="${p.id}">${c.shortlist.includes(p.id) ? '★ Siguiendo' : '☆ Seguir'}</button></div>`;
    }
    this.modal(`<div class="spread"><div class="row">${p.club ? H.badge(p.club, 44) : ''}<div><h2>${H.flag(p.nat)} ${H.esc(fullName(p))}</h2><div class="muted">${POS_NAME[p.pos]}${others.length ? ` (también ${others.map(o => POS_NAME[o.x].toLowerCase()).join(', ')})` : ''} · ${p.age} años · ${NATION_NAME[p.nat] || p.nat} · ${p.club ? H.esc(TEAM[p.club].name) : 'Sin club'}</div></div></div><div style="text-align:right">${H.ovrTag(ovr(p))}<div class="muted small">potencial ${p.pot}</div></div></div>
      <div style="margin:10px 0">${H.statusTags(w, p)} ${p.inj ? `<span class="muted small">Lesión de ${p.injName}</span>` : ''}</div>
      ${H.attrBars(p)}
      <div class="grid g3" style="margin-top:12px">
        <div class="card"><div class="muted small">Contrato</div><b>${p.contract <= 1 ? 'Termina al final de esta temporada' : `${p.contract} temporadas`}</b><div class="small">${H.kwage(p.wage)}/año</div></div>
        <div class="card"><div class="muted small">Valor de mercado</div><b>${H.money(value(p))}</b>${p.club && isCareer && !mine ? `<div class="small">Piden ${H.money(askingFee(w, p))}</div>` : ''}</div>
        <div class="card"><div class="muted small">Temporada</div><b>${p.st.apps} PJ · ${p.st.tries} tries · ${p.st.pts} pts</b><div class="small">${p.st.tkl} tackles · ${p.st.mom} MVP · ${p.caps} caps</div></div>
      </div>
      <p class="muted small">Carrera en esta partida: ${p.car.apps} partidos, ${p.car.tries} tries, ${p.car.pts} puntos. Forma ${p.form > 2 ? 'buena ▲' : p.form < -2 ? 'mala ▼' : 'normal'} · físico ${Math.round(p.fit)}%.</p>
      ${actions}<div class="btns" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-a="editPlayer" data-id="${p.id}">✏️ Editar jugador</button><button class="btn" data-a="closeModal">Cerrar</button></div>`);
  }
  /** Editar un jugador: los reales solo atributos, potencial y edad; los generados también nombre y apellido */
  editPlayerModal(id: number) {
    const w = this.w!; const p = w.pmap.get(id); if (!p) return;
    const inp = (k: string, v: number, min: number, max: number) => `<input type="number" data-a="pe" data-k="${k}" value="${v}" min="${min}" max="${max}" style="width:76px"/>`;
    this.modal(`<h2>Editar a ${H.esc(fullName(p))}</h2>
      <p class="muted small">${p.real ? 'Jugador real: puedes corregir sus atributos, potencial y edad.' : 'Jugador generado: puedes cambiar su nombre, apellido, atributos, potencial y edad.'} Los cambios quedan en esta partida.</p>
      ${p.real ? '' : `<div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:10px"><label class="muted small">Nombre <input id="peFn" value="${H.esc(p.fn)}" maxlength="20" style="width:150px"/></label><label class="muted small">Apellido <input id="peLn" value="${H.esc(p.ln)}" maxlength="24" style="width:180px"/></label></div>`}
      <div class="grid g3" style="gap:8px">${ATTRS.map(k => `<label class="spread small"><span>${ATTR_NAME[k]}</span>${inp(k, p.a[k], 20, 99)}</label>`).join('')}
        <label class="spread small"><span>Potencial</span>${inp('pot', p.pot, 20, 99)}</label>
        <label class="spread small"><span>Edad</span>${inp('age', p.age, 16, 45)}</label></div>
      <div class="spread" style="margin-top:12px"><span>Nivel con estos atributos (${POS_NAME[p.pos].toLowerCase()}): <b id="peOvr">${ovr(p)}</b></span>
        <div class="btns"><button class="btn pri" data-a="savePlayer" data-id="${p.id}">Guardar</button><button class="btn" data-a="player" data-id="${p.id}">Cancelar</button></div></div>`);
  }
  buyModal(id: number) {
    const w = this.w!; const p = w.p(id); const ask = askingFee(w, p); const dem = wageDemand(w, p);
    this.modal(`<h2>Oferta por ${H.esc(fullName(p))}</h2><p class="muted">${p.club ? `${H.esc(TEAM[p.club].name)} pide cerca de ${H.money(ask)}.` : 'Es agente libre: no hay que pagar traspaso.'} Pide un sueldo de al menos ${H.kwage(dem)} al año.</p>
      <div class="grid g3">
        <label>Traspaso (M€)<br><input id="bFee" type="number" step="0.05" min="0" value="${p.club ? ask.toFixed(2) : '0'}" ${p.club ? '' : 'disabled'}/></label>
        <label>Sueldo (mil €/año)<br><input id="bWage" type="number" step="5" min="0" value="${dem}"/></label>
        <label>Años<br><select id="bYears">${[1, 2, 3, 4].map(y => `<option ${y === 2 ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      </div>
      <p class="muted small">Caja: ${H.money(w.s.clubs[career(w).team].cash)} · Masa salarial: ${H.money(wageBill(w, career(w).team))}</p>
      <div class="btns" style="justify-content:flex-end"><button class="btn" data-a="player" data-id="${p.id}">← Volver</button><button class="btn pri" data-a="buy" data-id="${p.id}">Enviar oferta</button></div>`);
  }
  teamModal(id: string) {
    const w = this.w!; const t = TEAM[id]; if (!t) return;
    const ps = t.national ? w.selectNation(id) : w.squad(id).slice();
    ps.sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || ovr(b) - ovr(a));
    const cols = t.national ? ['name', 'pos', 'age', 'ovr', 'club', 'caps'] : ['name', 'nat', 'pos', 'age', 'ovr', 'pot', 'apps', 'tries'];
    const lg = leagueOf(w, id);
    this.modal(`<div class="spread"><div class="row">${H.badge(id, 52)}<div><h2>${H.esc(t.name)}</h2><div class="muted">${H.esc(t.stadium)} · ${t.cap.toLocaleString('es-CL')} · ${lg ? COMP[lg].name : t.national ? 'Selección' : ''}</div></div></div><div>Nivel ${H.ovrTag(w.teamStrength(id))}</div></div>
      <p class="muted small">${t.national ? 'Convocatoria actual (los mejores disponibles por puesto).' : `${ps.length} jugadores.`}</p>
      ${H.playerTable(w, ps, cols)}<div class="btns" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-a="closeModal">Cerrar</button></div>`);
  }
  dbModal() {
    const w = this.w!; const f = this.dbFilter;
    const res = w.s.players.filter(p => (!f.text || `${p.fn} ${p.ln}`.toLowerCase().includes(f.text.toLowerCase())) && (!f.nat || p.nat === f.nat) && (!f.pos || p.pos === f.pos) && (!f.team || p.club === f.team))
      .sort((a, b) => ovr(b) - ovr(a)).slice(0, 100);
    const nats = Object.keys(NATION_NAME).sort((a, b) => NATION_NAME[a].localeCompare(NATION_NAME[b]));
    const clubs = TEAMS.filter(t => !t.national && !t.gone).sort((a, b) => a.name.localeCompare(b.name));
    this.modal(`<div class="spread"><h2>Base de jugadores</h2><button class="btn" data-a="closeModal">Cerrar</button></div>
      <div class="btns" style="margin:10px 0">
        <input data-a="db" data-k="text" placeholder="Nombre" value="${H.esc(f.text)}" style="width:150px"/>
        <select data-a="db" data-k="nat"><option value="">Todos los países</option>${nats.map(n => `<option value="${n}" ${f.nat === n ? 'selected' : ''}>${H.flag(n)} ${NATION_NAME[n]}</option>`).join('')}</select>
        <select data-a="db" data-k="pos"><option value="">Todos los puestos</option>${POSITIONS.map(p => `<option value="${p}" ${f.pos === p ? 'selected' : ''}>${POS_NAME[p]}</option>`).join('')}</select>
        <select data-a="db" data-k="team"><option value="">Todos los clubes</option>${clubs.map(t => `<option value="${t.id}" ${f.team === t.id ? 'selected' : ''}>${H.esc(t.name)}</option>`).join('')}</select>
        <button class="btn sm" data-a="dbSearch">Buscar</button>
      </div>
      <p class="muted small">Mostrando los 100 mejores que coinciden.</p>
      ${H.playerTable(w, res, ['name', 'nat', 'pos', 'age', 'ovr', 'club', 'apps', 'tries'])}`);
    const inp = document.querySelector('#modal input[data-k="text"]') as HTMLInputElement;
    if (inp) { inp.onkeydown = ev => { if ((ev as KeyboardEvent).key === 'Enter') { this.dbFilter.text = inp.value; this.dbModal(); } }; inp.onchange = () => { this.dbFilter.text = inp.value; }; }
  }
  customSel = new Set<string>(); customKindSel: 'clubs' | 'nations' = 'clubs';
  customModal(kind?: string) {
    if (kind === 'clubs' || kind === 'nations') { this.customKindSel = kind; this.customSel.clear(); }
    const groups = this.customKindSel === 'clubs'
      ? COMPS.filter(c => !c.national && c.id !== 'cc').map(c => ({ n: c.name, teams: c.teams }))
      : [{ n: 'Selecciones', teams: TEAMS.filter(t => t.national).map(t => t.id) }];
    this.modal(`<div class="spread"><h2>Crear torneo</h2><button class="btn" data-a="closeModal">Cerrar</button></div>
      <div class="btns" style="margin:10px 0"><input id="cuName" placeholder="Nombre del torneo" value="Copa de ${new Date().getFullYear()}" style="width:220px"/>
        <select id="cuKind"><option value="league1">Liga (todos contra todos)</option><option value="league1sf">Liga + semifinales y final</option><option value="league2">Liga ida y vuelta</option><option value="cup">Eliminación directa</option></select></div>
      <div class="tabs"><button class="${this.customKindSel === 'clubs' ? 'on' : ''}" data-a="customKind" data-id="clubs">Clubes</button><button class="${this.customKindSel === 'nations' ? 'on' : ''}" data-a="customKind" data-id="nations">Selecciones</button></div>
      ${groups.map(g => `<div class="muted small" style="margin:8px 0 4px">${g.n}</div><div class="chk">${g.teams.map(id => `<label class="${this.customSel.has(id) ? 'on' : ''}"><input type="checkbox" data-a="cuTeam" value="${id}" ${this.customSel.has(id) ? 'checked' : ''}/> ${H.badge(id, 18)} ${H.esc(TEAM[id].short)}</label>`).join('')}</div>`).join('')}
      <p class="muted small" id="cuCount">${this.customSel.size} equipos elegidos (entre 3 y 32).</p>
      <div class="btns" style="justify-content:flex-end"><button class="btn pri" data-a="customCreate">Crear</button></div>`);
    document.querySelectorAll<HTMLInputElement>('#modal input[data-a="cuTeam"]').forEach(inp => inp.onchange = () => {
      if (inp.checked) this.customSel.add(inp.value); else this.customSel.delete(inp.value);
      inp.parentElement!.classList.toggle('on', inp.checked);
      document.getElementById('cuCount')!.textContent = `${this.customSel.size} equipos elegidos (entre 3 y 32).`;
    });
  }
  createCustom() {
    const w = this.w!; const teams = [...this.customSel];
    if (teams.length < 3 || teams.length > 32) { this.toast('Elige entre 3 y 32 equipos', true); return; }
    const name = (document.getElementById('cuName') as HTMLInputElement).value.trim() || 'Torneo';
    const kind = (document.getElementById('cuKind') as HTMLSelectElement).value as CustomDef['kind'];
    if (kind === 'league1sf' && teams.length < 4) { this.toast('Para semifinales se necesitan al menos 4 equipos', true); return; }
    const def: CustomDef = { id: 'custom' + (w.s.customs.length + 1), name, teams, kind, national: this.customKindSel === 'nations' };
    w.createCustom(def); this.customSel.clear(); this.closeModal(); this.compSel = def.id; this.compTab = 'fixtures'; this.save(); this.render();
  }
  async simSeason() {
    const w = this.w!; this.busy = true; this.render();
    try {
      for (let i = 0; i < 60; i++) {
        w.prepareWeek(); const r = this.finishWeek();
        if (i % 4 === 0) { this.toast(`Simulando… ${weekLabel(w.s.year, w.s.week)}`); await new Promise(res => setTimeout(res, 0)); }
        if (r === 'season-end') break;
      }
      this.toast('Temporada simulada');
    } catch (e) {
      console.error(e); this.toast(`Error al simular (${(e as Error).message}). Avísame para revisarlo.`);
    } finally { this.busy = false; this.save(); this.render(); }
  }
}

const HELP = `<h2>Cómo jugar</h2>
<h3>Modo carrera</h3>
<p>Elige un club de cualquiera de las 8 ligas. Cada semana avanzas con <b>Continuar</b>: cuando le toca jugar a tu equipo puedes verlo en vivo en la cancha 2D (con cambios y táctica en tiempo real) o simular el resultado.</p>
<ul>
<li><b>Plantel y alineación:</b> elige tus 23. Los lesionados, suspendidos y convocados a su selección no están disponibles (en las ventanas internacionales te quedarás sin tus figuras).</li>
<li><b>Táctica:</b> estilo de ataque, juego con el pie, defensa, qué hacer con los penales, ritmo y uso de la banca.</li>
<li><b>Entrenamiento:</b> intensidad y enfoque; los jóvenes progresan hacia su potencial.</li>
<li><b>Fichajes:</b> el libro de pases abre en pretemporada (jul-sep) y en enero. Los agentes libres se fichan siempre. Ojo con el tope salarial del Top 14 y la Premiership.</li>
<li><b>Finanzas:</b> elige sponsor, fija el precio de la entrada y mejora estadio, centro de entrenamiento, academia y departamento médico.</li>
<li><b>Directiva y objetivos:</b> cada temporada hay varios objetivos con prioridad alta, media o baja (liga, copa europea, finanzas, cantera). Los de prioridad alta pesan mucho más. Si la confianza se derrumba te despiden, incluso a mitad de temporada.</li>
<li><b>Reputación y puestos vacantes:</b> tu reputación como entrenador sube con objetivos cumplidos y títulos, y baja con fracasos y despidos. Puedes renunciar cuando quieras y asumir clubes o selecciones sin entrenador que acepten tu reputación.</li>
</ul>
<h3>Modo libre</h3>
<p>Avanza la temporada mundial semana a semana o de una vez. Mira en vivo cualquier partido, explora la base de jugadores y arma torneos personalizados con clubes o selecciones.</p>
<h3>Reglas del motor</h3>
<p>Victoria 4 puntos, empate 2, bonus por 4 tries o perder por 7 o menos. Hay scrums, lineouts, mauls, rucks, quiebres, patadas, 50:22, drops, tarjetas amarillas (10 minutos) y rojas, lesiones y cambios. En eliminatorias hay alargue.</p>
<p class="muted small">Los planteles usan jugadores reales destacados según información disponible hasta mediados de 2026; puede haber errores o transferencias recientes. El resto de los jugadores es generado.</p>
<div class="btns" style="justify-content:flex-end"><button class="btn pri" data-a="closeModal">Entendido</button></div>`;

void COMPS; void ({} as CareerState);
(window as any).rugby = new App();
