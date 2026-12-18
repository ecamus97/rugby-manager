// Competencias, formatos y calendario (semana 0 = primera semana de julio)

export type Format =
  | { kind: 'league'; legs: 1 | 2; playoff: 'top14' | 'sf' | 'qf8' | 'qf6' | 'none' }
  | { kind: 'pools'; pools: number; advance: number } // Champions Cup: grupos + octavos
  | { kind: 'worldcup' }                               // 6 grupos de 4, octavos con mejores terceros
  | { kind: 'cross'; finals: 'all' | 'final' }         // dos grupos que se cruzan (cada uno juega contra todo el otro grupo) + finales
  | { kind: 'cup' };                                   // eliminación directa (torneos personalizados)

export interface CompDef {
  id: string; name: string; short: string; region: 'europa' | 'sur' | 'sudamerica' | 'selecciones' | 'custom';
  national: boolean; teams: string[]; format: Format;
  weeks: (y: number) => number[] | null; // semanas de cada fecha (null = no se juega esa temporada)
  color: string; prize: number; // premio al campeón en millones de euros
  desc?: string;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const CC_WEEKS = [22, 23, 27, 28, 29, 36, 38, 41, 44];
const avoid = (from: number, to: number, n: number, skip: number[]) => range(from, to).filter(w => !skip.includes(w)).slice(0, n);

export const COMPS: CompDef[] = [
  { id: 'top14', name: 'Top 14', short: 'T14', region: 'europa', national: false, color: '#1d3f8f', prize: 4,
    teams: ['tou', 'ubb', 'rct', 'lar', 'bay', 'r92', 'cas', 'cle', 'sfp', 'pau', 'lou', 'mhr', 'usa', 'mtb'],
    format: { kind: 'league', legs: 2, playoff: 'top14' }, weeks: () => [...avoid(8, 46, 26, CC_WEEKS), 47, 48, 49] },
  { id: 'prem', name: 'Gallagher Premiership', short: 'PREM', region: 'europa', national: false, color: '#5b2a86', prize: 3,
    teams: ['bat', 'nor', 'sar', 'lei', 'bri', 'sal', 'har', 'glo', 'exe', 'new'],
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...avoid(11, 43, 18, CC_WEEKS), 45, 46] },
  { id: 'urc', name: 'United Rugby Championship', short: 'URC', region: 'europa', national: false, color: '#0b7a75', prize: 3,
    teams: ['lnst', 'mun', 'uls', 'con', 'gla', 'edi', 'car', 'osp', 'sca', 'dra', 'ben', 'zeb', 'bul', 'sto', 'sha', 'lio'],
    format: { kind: 'league', legs: 1, playoff: 'qf8' }, weeks: () => [...avoid(10, 43, 15, CC_WEEKS), 45, 46, 47] },
  { id: 'cc', name: 'Investec Champions Cup', short: 'CC', region: 'europa', national: false, color: '#0a2240', prize: 5,
    teams: [], // se llena con los 8 mejores de Top 14, Premiership y URC
    format: { kind: 'pools', pools: 4, advance: 4 }, weeks: () => CC_WEEKS },
  { id: 'srp', name: 'Super Rugby Pacific', short: 'SRP', region: 'sur', national: false, color: '#00205b', prize: 3,
    teams: ['cru', 'chi', 'blu', 'hur', 'hig', 'bru', 'red', 'wat', 'for', 'dru', 'moa'],
    format: { kind: 'league', legs: 1, playoff: 'qf6' }, weeks: () => [...range(32, 42), 44, 45, 46] },
  { id: 'currie', name: 'Currie Cup', short: 'CUR', region: 'sur', national: false, color: '#c8102e', prize: 1,
    teams: ['cbb', 'cwp', 'csh', 'cgl', 'cch', 'cpu', 'cgr'],
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...range(1, 14), 15, 16] },
  { id: 'jl1', name: 'Japan Rugby League One', short: 'JL1', region: 'sur', national: false, color: '#c8102e', prize: 2,
    teams: ['wkn', 'sng', 'kub', 'blp', 'tvb', 'kob', 'can', 'svr', 'mhh', 'urd', 'sgd', 'brm'],
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...range(23, 44), 46, 47] },
  { id: 'sra', name: 'Súper Rugby Américas', short: 'SRA', region: 'sudamerica', national: false, color: '#0b5a2b', prize: 0.5,
    teams: ['sel', 'pmp', 'dog', 'tar', 'cap', 'pen', 'cob', 'yac'],
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...range(30, 43), 44, 45] },
  // ---------- selecciones ----------
  { id: 'sixn', name: 'Seis Naciones', short: '6N', region: 'selecciones', national: true, color: '#0a2240', prize: 6,
    teams: ['FRA', 'IRE', 'ENG', 'SCO', 'WAL', 'ITA'], format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: () => [31, 32, 34, 35, 37] },
  { id: 'trc', name: 'The Rugby Championship', short: 'TRC', region: 'selecciones', national: true, color: '#111111', prize: 4,
    teams: ['NZL', 'RSA', 'AUS', 'ARG'], format: { kind: 'league', legs: 2, playoff: 'none' },
    weeks: y => isRwcYear(y) ? null : [4, 5, 7, 8, 9, 10] },
  { id: 'nc', name: 'Nations Championship', short: 'NC', region: 'selecciones', national: true, color: '#7a1f2b', prize: 6,
    teams: [], // los 12 mejores del ranking: 6 europeos (Grupo Norte) contra 6 del resto (Grupo Sur)
    format: { kind: 'cross', finals: 'all' }, weeks: y => y % 2 === 0 ? [0, 1, 2, 17, 18, 19, 20] : null },
  { id: 'ncup', name: 'Nations Cup', short: 'NCUP', region: 'selecciones', national: true, color: '#3d5a80', prize: 1,
    teams: [], // los 12 siguientes del ranking, en dos grupos que se cruzan; solo se juega la final
    format: { kind: 'cross', finals: 'final' }, weeks: y => y % 2 === 0 ? [0, 1, 2, 17, 18, 19, 20] : null },
  { id: 'rwc', name: 'Rugby World Cup', short: 'RWC', region: 'selecciones', national: true, color: '#b8860b', prize: 10,
    teams: ['RSA', 'IRE', 'FRA', 'NZL', 'ENG', 'ARG', 'SCO', 'AUS', 'FIJ', 'ITA', 'WAL', 'JPN', 'GEO', 'SAM', 'TGA', 'URU', 'CHI', 'ESP', 'POR', 'USA', 'ROU', 'HKG', 'CAN', 'ZIM'],
    desc: 'Cada 4 años, con 24 selecciones: 6 grupos de 4, pasan los 2 primeros y los 4 mejores terceros a octavos. Los 16 que llegan a octavos clasifican directo al siguiente Mundial.',
    format: { kind: 'worldcup' }, weeks: y => isRwcYear(y) ? [12, 13, 14, 15, 16, 17, 18] : null },
  // ---------- clasificatorios al Mundial (la temporada anterior a cada Mundial) ----------
  { id: 'q_eur', name: 'Clasificatorio europeo', short: 'QEU', region: 'selecciones', national: true, color: '#1f4e8c', prize: 0, teams: [],
    desc: 'Rugby Europe Championship: los europeos que no clasificaron directo. Los 2 primeros van al Mundial y el 3° al repechaje final.',
    format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [39, 40, 41, 42, 43] : null },
  { id: 'q_pac', name: 'Clasificatorio Pacífico', short: 'QPA', region: 'selecciones', national: true, color: '#0b7a75', prize: 0, teams: [],
    desc: 'Pacific Nations Cup: Pacífico y Norteamérica. Los 2 primeros van al Mundial y el 3° al repechaje final.',
    format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [39, 40, 41, 42, 43] : null },
  { id: 'q_sud', name: 'Clasificatorio sudamericano', short: 'QSU', region: 'selecciones', national: true, color: '#d52b1e', prize: 0, teams: [],
    desc: 'Sudamérica: el 1° va al Mundial y el 2° al repechaje final.',
    format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [39, 40, 41, 42, 43] : null },
  { id: 'q_afr', name: 'Clasificatorio África y Asia', short: 'QAF', region: 'selecciones', national: true, color: '#8a5a00', prize: 0, teams: [],
    desc: 'África y Asia: el 1° va al Mundial y el 2° al repechaje final.',
    format: { kind: 'league', legs: 2, playoff: 'none' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [38, 39, 40, 41, 42, 43] : null },
  { id: 'q_rep', name: 'Repechaje final', short: 'REP', region: 'selecciones', national: true, color: '#555555', prize: 0, teams: [],
    desc: 'Torneo de repechaje final con los que quedaron cerca en cada región: los mejores completan los 24 cupos del Mundial.',
    format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [45, 46, 47, 48, 49] : null },
  { id: 'sud', name: 'Sudamericano', short: 'SUD', region: 'selecciones', national: true, color: '#d52b1e', prize: 0.3,
    teams: ['CHI', 'URU', 'ARX', 'BRA', 'PAR', 'COL'], format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: () => [6, 7, 8, 9, 10] },
];
/** El Mundial se juega cada 4 años desde 2027 */
export const isRwcYear = (y: number) => y >= 2027 && (y - 2027) % 4 === 0;
export const RWC_HOSTS: Record<number, string> = { 2027: 'AUS', 2031: 'USA' };
/** Clasificatorios: región y cupos directos (el siguiente va al repechaje) */
export const QUALIFIERS: { id: string; teams: string[]; direct: number }[] = [
  { id: 'q_eur', teams: ['FRA', 'IRE', 'ENG', 'SCO', 'WAL', 'ITA', 'GEO', 'ESP', 'POR', 'ROU'], direct: 2 },
  { id: 'q_pac', teams: ['NZL', 'AUS', 'FIJ', 'JPN', 'SAM', 'TGA', 'CAN', 'USA'], direct: 2 },
  { id: 'q_sud', teams: ['ARG', 'URU', 'CHI', 'BRA', 'PAR', 'COL'], direct: 1 },
  { id: 'q_afr', teams: ['RSA', 'NAM', 'ZIM', 'HKG'], direct: 1 },
];
export const EUROPE = new Set(['FRA', 'IRE', 'ENG', 'SCO', 'WAL', 'ITA', 'GEO', 'ESP', 'POR', 'ROU']);
export const COMP: Record<string, CompDef> = Object.fromEntries(COMPS.map(c => [c.id, c]));

export const SEASON_WEEKS = 52;
export const TRANSFER_WEEKS = (w: number) => w <= 9 || (w >= 25 && w <= 29);
export function weekDate(year: number, week: number): Date { const d = new Date(Date.UTC(year, 6, 6)); d.setUTCDate(d.getUTCDate() + week * 7); return d; }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function weekLabel(year: number, week: number) { const d = weekDate(year, week); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }

/** Torneos personalizados del modo libre: se registran en tiempo de ejecución */
export interface CustomDef { id: string; name: string; teams: string[]; kind: 'league1' | 'league2' | 'league1sf' | 'cup'; national: boolean }
export function registerCustom(c: CustomDef): CompDef {
  const n = c.teams.length;
  const regular = c.kind === 'cup' ? 0 : c.kind === 'league2' ? (n % 2 ? n : n - 1) * 2 : (n % 2 ? n : n - 1);
  const ko = c.kind === 'cup' ? Math.ceil(Math.log2(n)) : c.kind === 'league1sf' ? 2 : 0;
  const def: CompDef = {
    id: c.id, name: c.name, short: 'CUS', region: 'custom', national: c.national, teams: c.teams, color: '#6b4fa0', prize: 0,
    format: c.kind === 'cup' ? { kind: 'cup' } : { kind: 'league', legs: c.kind === 'league2' ? 2 : 1, playoff: c.kind === 'league1sf' ? 'sf' : 'none' },
    weeks: () => Array.from({ length: regular + ko }, (_, i) => 1000 + i),
  };
  COMP[c.id] = def;
  return def;
}
