// Regenera src/data/realPlayers.ts desde la planilla de jugadores reales descargada como CSV.
// Uso: npm run import-players ruta/al/archivo.csv
import { readFileSync, writeFileSync } from 'fs';
import { TEAM, NATION_NAME } from '../src/data/teams';

const file = process.argv[2];
if (!file) { console.error('Uso: npm run import-players archivo.csv'); process.exit(1); }

function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const rows = parseCSV(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const head = rows[0].map(h => h.trim().toLowerCase());
const col = (name: string) => { const i = head.findIndex(h => h === name || h.startsWith(name + ' ') || h.startsWith(name + '(')); if (i < 0) throw new Error(`Falta la columna "${name}"`); return i; };
const C = {
  name: col('nombre completo'), nat: col('selección (código)'), pos: col('puesto'), club: col('club (código)'), by: col('año de nacimiento'),
  lv: col('nivel'), pot: col('potencial'),
  at: ['velocidad', 'potencia', 'manos', 'pie', 'tackle', 'ruck', 'formaciones', 'resistencia', 'disciplina'].map(col),
};
const POS = new Set(['P', 'H', 'L', 'F', 'N', 'SH', 'FH', 'C', 'W', 'FB']);
const out: string[] = []; const warn: string[] = []; const seen = new Set<string>();
for (const [n, r] of rows.slice(1).entries()) {
  const g = (i: number) => (r[i] ?? '').trim();
  const name = g(C.name).replace(/\s+/g, ' '); if (!name) continue;
  const line = n + 2;
  const nat = g(C.nat).toUpperCase(), pos = g(C.pos).toUpperCase(), club = g(C.club).toLowerCase();
  const by = Math.round(+g(C.by)), lv = Math.round(+g(C.lv)), pot = g(C.pot) ? Math.round(+g(C.pot)) : 0;
  if (!name.includes(' ')) warn.push(`Fila ${line}: "${name}" necesita nombre y apellido`);
  if (!TEAM[nat]?.national && !NATION_NAME[nat]) { warn.push(`Fila ${line}: selección "${nat}" no existe (${name}), se omite`); continue; }
  if (!POS.has(pos)) { warn.push(`Fila ${line}: puesto "${pos}" no válido (${name}), se omite`); continue; }
  if (club && (!TEAM[club] || TEAM[club].national)) { warn.push(`Fila ${line}: club "${club}" no existe (${name}), queda sin club`); }
  if (!(by >= 1950 && by <= 2012)) { warn.push(`Fila ${line}: año de nacimiento "${g(C.by)}" no válido (${name}), se omite`); continue; }
  if (!(lv >= 20 && lv <= 99)) { warn.push(`Fila ${line}: nivel "${g(C.lv)}" no válido (${name}), se omite`); continue; }
  // dos jugadores pueden llamarse igual: se repite solo si coincide también el año de nacimiento
  if (seen.has(name + by)) { warn.push(`Fila ${line}: "${name}" está repetido, se usa el primero`); continue; }
  seen.add(name + by);
  const at = C.at.map(i => g(i)); const full = at.every(v => v !== '' && +v >= 20 && +v <= 99);
  if (!full && at.some(v => v !== '')) warn.push(`Fila ${line}: ${name} tiene atributos incompletos, se generan desde el nivel`);
  const fields = [name, nat, pos, club && TEAM[club] && !TEAM[club].national ? club : '', by, lv];
  if (full) fields.push(pot || '', ...at.map(v => Math.round(+v)));
  else if (pot) fields.push(pot);
  out.push(fields.join('|'));
}
const path = new URL('../src/data/realPlayers.ts', import.meta.url).pathname;
const src = readFileSync(path, 'utf8');
const start = src.indexOf('export const REAL_PLAYERS_RAW = `');
writeFileSync(path, src.slice(0, start) + 'export const REAL_PLAYERS_RAW = `\n' + out.join('\n') + '\n`;\n');
console.log(`${out.length} jugadores escritos en src/data/realPlayers.ts`);
if (warn.length) console.log('Avisos:\n- ' + warn.join('\n- '));
