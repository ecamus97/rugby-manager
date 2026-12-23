// Componentes HTML reutilizables
import { TEAM, FLAG, NATION_NAME } from '../data/teams';
import { COMP } from '../data/competitions';
import type { World, CompState } from '../sim/world';
import { seasonLabel } from '../sim/world';
import { ovr, value, fullName } from '../sim/players';
import { POS_NAME, type Player, type Fixture, type Standing } from '../sim/types';

export const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const money = (m: number) => `${m < 0 ? '−' : ''}${Math.abs(m) >= 10 ? Math.abs(m).toFixed(1) : Math.abs(m).toFixed(2)} M€`;
export const kwage = (k: number) => k >= 1000 ? `${(k / 1000).toFixed(2)} M€` : `${k} mil €`;
export function ovrColor(v: number) { return v >= 88 ? '#2ecc71' : v >= 80 ? '#9be15d' : v >= 72 ? '#f1c40f' : v >= 64 ? '#f39c12' : '#e67e22'; }
export const ovrTag = (v: number) => `<span class="ovr" style="background:${ovrColor(v)}">${Math.round(v)}</span>`;
export const flag = (nat: string) => FLAG[nat] || '🏳️';

export function badge(id: string, size = 28): string {
  const t = TEAM[id]; if (!t) return '';
  const fs = Math.round(size * (t.short.length > 3 ? 0.32 : 0.4));
  const bg = t.col[0], fg = t.col[1];
  const inner = t.national ? (FLAG[t.nat] || t.short) : esc(t.short);
  return `<span class="badge" style="width:${size}px;height:${size}px;background:${bg};color:${fg};border-color:${fg};font-size:${t.national ? Math.round(size * 0.55) : fs}px">${inner}</span>`;
}
export const teamName = (id: string) => TEAM[id]?.name || id;

export function statusTags(w: World, p: Player): string {
  let s = '';
  if (p.inj > 0) s += `<span class="tag red">🩹 ${p.inj} sem</span>`;
  if (p.susp > 0) s += `<span class="tag red">🟥 ${p.susp}</span>`;
  const cu = w.calledUp(p.id); if (cu) s += `<span class="tag blue">${flag(cu === 'ARX' ? 'ARG' : cu)} selección</span>`;
  return s;
}
export function playerRow(w: World, p: Player, cols: string[], extra = ''): string {
  const cells: Record<string, () => string> = {
    name: () => `<td><b>${esc(fullName(p))}</b>${p.real ? '' : ''} ${statusTags(w, p)}</td>`,
    nat: () => `<td title="${NATION_NAME[p.nat] || p.nat}">${flag(p.nat)}</td>`,
    pos: () => `<td>${p.pos}</td>`,
    age: () => `<td class="n">${p.age}</td>`,
    ovr: () => `<td class="n">${ovrTag(ovr(p))}</td>`,
    pot: () => `<td class="n muted">${p.pot}</td>`,
    club: () => `<td>${p.club ? `${badge(p.club, 20)} <span class="hide-m">${esc(TEAM[p.club].short)}</span>` : '<span class="muted">Libre</span>'}</td>`,
    form: () => `<td class="n">${p.form > 2 ? '▲' : p.form < -2 ? '▼' : '•'}</td>`,
    fit: () => `<td class="n">${Math.round(p.fit)}%</td>`,
    contract: () => `<td class="n">${p.contract <= 1 && p.club ? '<span title="Último año de contrato: si no se renueva, se va libre al final de la temporada" style="color:var(--gold)">1 ⚠</span>' : p.contract}</td>`,
    wage: () => `<td class="n">${kwage(p.wage)}</td>`,
    value: () => `<td class="n">${value(p).toFixed(2)}</td>`,
    apps: () => `<td class="n">${p.st.apps}</td>`,
    tries: () => `<td class="n">${p.st.tries}</td>`,
    pts: () => `<td class="n">${p.st.pts}</td>`,
    caps: () => `<td class="n">${p.caps}</td>`,
  };
  return `<tr class="click" data-a="player" data-id="${p.id}">${cols.map(c => cells[c]()).join('')}${extra}</tr>`;
}
export const PLAYER_HEAD: Record<string, string> = {
  name: '<th>Jugador</th>', nat: '<th></th>', pos: '<th>Pos</th>', age: '<th class="n">Edad</th>', ovr: '<th class="n">Nivel</th>', pot: '<th class="n">Pot</th>',
  club: '<th>Club</th>', form: '<th class="n">Forma</th>', fit: '<th class="n">Físico</th>', contract: '<th class="n">Años</th>', wage: '<th class="n">Sueldo</th>',
  value: '<th class="n">Valor M€</th>', apps: '<th class="n">PJ</th>', tries: '<th class="n">Tries</th>', pts: '<th class="n">Pts</th>', caps: '<th class="n">Caps</th>',
};
export function playerTable(w: World, ps: Player[], cols: string[]): string {
  return `<div class="tscroll"><table class="t"><tr>${cols.map(c => PLAYER_HEAD[c]).join('')}</tr>${ps.map(p => playerRow(w, p, cols)).join('')}</table></div>`;
}

export function standingsTable(w: World, rows: Standing[], me?: string, cut = 0): string {
  return `<div class="tscroll"><table class="t"><tr><th>#</th><th>Equipo</th><th class="n">PJ</th><th class="n">G</th><th class="n">E</th><th class="n">P</th><th class="n hide-m">PF</th><th class="n hide-m">PC</th><th class="n">Dif</th><th class="n hide-m">BP</th><th class="n">Pts</th></tr>
  ${rows.map((s, i) => `<tr class="click ${s.team === me ? 'me' : ''} ${cut && i === cut - 1 ? 'cut' : ''}" data-a="team" data-id="${s.team}"><td>${i + 1}</td><td>${badge(s.team, 22)} ${esc(TEAM[s.team].name)}</td><td class="n">${s.p}</td><td class="n">${s.w}</td><td class="n">${s.d}</td><td class="n">${s.l}</td><td class="n hide-m">${s.pf}</td><td class="n hide-m">${s.pa}</td><td class="n">${s.pf - s.pa > 0 ? '+' : ''}${s.pf - s.pa}</td><td class="n hide-m">${s.bp}</td><td class="n"><b>${s.pts}</b></td></tr>`).join('')}
  </table></div>`;
}

export function fixtureRow(w: World, f: Fixture, opts: { me?: string; watch?: boolean; meta?: string } = {}): string {
  if ((f as any).bye) return `<div class="fx"><div class="h">${esc(teamName(f.home))} ${badge(f.home, 22)}</div><div class="sc pend">pasa directo</div><div class="a"></div></div>`;
  const hw = f.played && f.hs! > f.as!, aw = f.played && f.as! > f.hs!;
  const sc = f.played ? `<div class="sc">${f.hs} - ${f.as}</div>` : `<div class="sc pend">${opts.watch ? `<button class="btn sm pri" data-a="watch" data-id="${f.id}">▶ Ver</button>` : 'vs'}</div>`;
  const meta = opts.meta ?? '';
  return `<div class="fx"><div class="h ${hw ? 'w' : ''}" data-a="team" data-id="${f.home}">${esc(teamName(f.home))} ${badge(f.home, 22)}</div>${sc}<div class="a ${aw ? 'w' : ''}" data-a="team" data-id="${f.away}">${badge(f.away, 22)} ${esc(teamName(f.away))}</div>${meta ? `<div class="meta">${meta}</div>` : ''}</div>`;
}

export function compTitle(c: CompState) { const d = COMP[c.id]; return `${d.name} ${d.region === 'custom' ? '' : seasonLabel(c.year, d)}`; }

export function attrBars(p: Player): string {
  const names: [keyof Player['a'], string][] = [['spd', 'Velocidad'], ['pow', 'Potencia'], ['hnd', 'Manos'], ['kck', 'Pie'], ['tkl', 'Tackle'], ['brk', 'Ruck'], ['set', 'Formaciones'], ['sta', 'Resistencia'], ['dis', 'Disciplina']];
  return `<div class="attrs">${names.map(([k, n]) => { const v = Math.round(p.a[k]); return `<div class="a"><span>${n}</span><div class="bar"><i style="width:${v}%;background:${ovrColor(v)}"></i></div><b>${v}</b></div>`; }).join('')}</div>`;
}
export { POS_NAME };
