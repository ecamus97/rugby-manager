// Competencias, formatos y calendario (semana 0 = primera semana de julio)

export type Format =
  | { kind: 'league'; legs: 1 | 2; playoff: 'top14' | 'sf' | 'qf8' | 'qf6' | 'final' | 'none' }
  | { kind: 'pools'; pools: number; advance: number } // Champions Cup: grupos + octavos
  | { kind: 'worldcup' }                               // 6 grupos de 4, octavos con mejores terceros
  | { kind: 'cross'; finals: 'all' | 'final' }         // dos grupos que se cruzan (cada uno juega contra todo el otro grupo) + finales
  | { kind: 'cup' }                                    // eliminación directa (torneos personalizados)
  | { kind: 'qual'; plan: 'rec' | 'pnc' | 'sud' | 'afr' | 'asia' | 'po' | 'fqt' }; // clasificatorios al Mundial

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
/** Fines de semana de test matches que pisan a los clubes del norte */
const RWC_WINDOW = range(12, 18);
const SIXN_WEEKS = [31, 32, 34, 35, 37];
const NC_WEEKS = [17, 18, 19, 20];
/**
 * Fechas de una liga de clubes europea: nunca en semanas de Champions Cup ni del Mundial; trata de esquivar
 * el Seis Naciones y la ventana de noviembre, y solo juega en esas semanas si no le alcanza el calendario.
 * rwcStart: en año de Mundial la liga arranca después de la final (si no, solo se pausa durante el Mundial).
 */
const clubWeeks = (y: number, from: number, n: number, ko: number[], rwcStart = false) => {
  const rwc = isRwcYear(y);
  const start = rwc && rwcStart ? RWC_WINDOW[RWC_WINDOW.length - 1] + 1 : from;
  const hard = new Set([...CC_WEEKS, ...(rwc ? RWC_WINDOW : [])]);
  const soft = new Set([...SIXN_WEEKS, ...(y % 2 === 0 ? NC_WEEKS : [])]);
  const span = range(start, ko[0] - 1).filter(w => !hard.has(w));
  let ws = span.filter(w => !soft.has(w));
  if (ws.length < n) ws = [...ws, ...span.filter(w => soft.has(w)).slice(0, n - ws.length)];
  if (ws.length < n) ws = [...ws, ...range(from, ko[0] - 1).filter(w => !ws.includes(w) && !CC_WEEKS.includes(w)).slice(0, n - ws.length)]; // último recurso
  return [...ws.sort((a, b) => a - b).slice(0, n), ...ko];
};

export const COMPS: CompDef[] = [
  { id: 'top14', name: 'Top 14', short: 'T14', region: 'europa', national: false, color: '#1d3f8f', prize: 4,
    teams: ['tou', 'ubb', 'rct', 'lar', 'bay', 'r92', 'cas', 'cle', 'sfp', 'pau', 'lou', 'mhr', 'usa', 'van'],
    format: { kind: 'league', legs: 2, playoff: 'top14' }, weeks: y => clubWeeks(y, 8, 26, [47, 48, 49]) },
  { id: 'prem', name: 'Gallagher Premiership', short: 'PREM', region: 'europa', national: false, color: '#5b2a86', prize: 3,
    teams: ['bat', 'nor', 'sar', 'lei', 'bri', 'sal', 'har', 'glo', 'exe', 'new'],
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: y => clubWeeks(y, 11, 18, isRwcYear(y) ? [46, 47] : [45, 46], true) },
  { id: 'urc', name: 'United Rugby Championship', short: 'URC', region: 'europa', national: false, color: '#0b7a75', prize: 3,
    teams: ['lnst', 'mun', 'uls', 'con', 'gla', 'edi', 'car', 'osp', 'sca', 'dra', 'ben', 'zeb', 'bul', 'sto', 'sha', 'lio'],
    format: { kind: 'league', legs: 1, playoff: 'qf8' }, weeks: y => clubWeeks(y, 10, 15, [45, 46, 47], true) },
  { id: 'cc', name: 'Investec Champions Cup', short: 'CC', region: 'europa', national: false, color: '#0a2240', prize: 5,
    teams: [], // se llena con los 8 mejores de Top 14, Premiership y URC
    format: { kind: 'pools', pools: 4, advance: 4 }, weeks: () => CC_WEEKS },
  { id: 'srp', name: 'Super Rugby Pacific', short: 'SRP', region: 'sur', national: false, color: '#00205b', prize: 3,
    teams: ['cru', 'chi', 'blu', 'hur', 'hig', 'bru', 'red', 'wat', 'for', 'dru'],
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
  // ---------- ligas amateur de Argentina y Chile (planteles ficticios). Van de julio a junio con pausa en el verano ----------
  { id: 'urba', name: 'Top 14 de la URBA', short: 'URBA', region: 'sudamerica', national: false, color: '#1b3f8b', prize: 0.05,
    teams: ['ualu', 'uadr', 'ubac', 'ubcr', 'ucsi', 'uchm', 'ucub', 'uhin', 'ulpl', 'ulma', 'ulti', 'unew', 'urbv', 'usic'],
    desc: 'Torneo superior de la Unión de Rugby de Buenos Aires: 14 clubes, todos contra todos a dos ruedas; los 4 primeros juegan semifinales y final.',
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...range(0, 12), ...range(34, 48)] },
  { id: 'arusa', name: 'Top 10 ARUSA', short: 'T10', region: 'sudamerica', national: false, color: '#d52b1e', prize: 0.03,
    teams: ['ccob', 'cold', 'cred', 'cpwc', 'csta', 'cojo', 'cmac', 'cuc', 'cdob', 'cspo'],
    desc: 'Primera Nacional de Chile (Asociación de Rugby de Santiago): 10 clubes a dos ruedas, semifinales 1° vs 4° y 2° vs 3° y final. El último desciende y lo reemplaza el primero de la Segunda Nacional; el 9° juega un repechaje contra el 2° de la Segunda.',
    format: { kind: 'league', legs: 2, playoff: 'sf' }, weeks: () => [...range(0, 8), ...range(36, 46)] },
  { id: 'arusa2', name: 'Segunda Nacional', short: 'S2', region: 'sudamerica', national: false, color: '#8a1c1c', prize: 0.01,
    teams: ['calu', 'cabr', 'cgau', 'clag', 'ctro', 'cgab', 'cgeo', 'cloc', 'cnew', 'ctab'],
    desc: 'Segunda división de Chile: 10 clubes a dos ruedas, sin final. El primero asciende directo al Top 10 y el segundo juega el repechaje contra el 9° del Top 10.',
    format: { kind: 'league', legs: 2, playoff: 'none' }, weeks: () => [...range(0, 8), ...range(36, 44)] },
  { id: 'arusa_rep', name: 'Repechaje Top 10', short: 'REP', region: 'sudamerica', national: false, color: '#8a1c1c', prize: 0, teams: [],
    desc: 'El 9° del Top 10 ARUSA recibe al 2° de la Segunda Nacional. El ganador juega el Top 10 la próxima temporada.',
    format: { kind: 'qual', plan: 'po' }, weeks: () => [47] },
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
    desc: 'Cada 4 años, con 24 selecciones. Sorteo con 4 bombos según el ranking (el anfitrión va al Grupo A): 6 grupos de 4, pasan los 2 primeros y los 4 mejores terceros a octavos. Los 2 primeros de cada grupo clasifican directo al siguiente Mundial.',
    format: { kind: 'worldcup' }, weeks: y => isRwcYear(y) ? [12, 13, 14, 15, 16, 17, 18] : null },
  // ---------- clasificatorios al Mundial (la temporada anterior a cada Mundial, mismo sistema que para 2027) ----------
  { id: 'q_eur', name: 'Rugby Europe Championship', short: 'REC', region: 'selecciones', national: true, color: '#1f4e8c', prize: 0, teams: [],
    desc: 'Clasificatorio europeo: los 8 mejores europeos sin cupo, en 2 grupos de 4. Los 2 primeros de cada grupo van al Mundial (Europa 1 a 4, ordenados por las semifinales y la final). El ganador del partido por el 5° puesto (Europa 5) va al Torneo de Repechaje Final.',
    format: { kind: 'qual', plan: 'rec' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [38, 39, 40, 42, 43] : null },
  { id: 'q_pac', name: 'Pacific Nations Cup', short: 'PNC', region: 'selecciones', national: true, color: '#0b7a75', prize: 0, teams: [],
    desc: 'Clasificatorio del Pacífico y Norteamérica: 6 selecciones en 2 zonas (islas del Pacífico y Pacífico Norte), semifinales cruzadas, final y partido por el 5° puesto. Las selecciones que ya clasificaron juegan igual; las 3 mejores del resto van al Mundial (Pacífico 1 a 3) y la siguiente (Pacífico 4) juega el repechaje contra Sudamérica 2.',
    format: { kind: 'qual', plan: 'pnc' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [38, 39, 40, 42, 43] : null },
  { id: 'q_sud', name: 'Clasificatorio Sudamérica Rugby', short: 'SAR', region: 'selecciones', national: true, color: '#d52b1e', prize: 0, teams: [],
    desc: 'Los 4 mejores sudamericanos sin cupo: semifinales de ida y vuelta (1 vs 4 y 2 vs 3), final y 3° puesto de ida y vuelta. El campeón va al Mundial (Sudamérica 1), el finalista juega el repechaje contra Pacífico 4 y el ganador del 3° puesto va al Torneo de Repechaje Final.',
    format: { kind: 'qual', plan: 'sud' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [38, 39, 41, 42] : null },
  { id: 'q_afr', name: 'Rugby Africa Cup', short: 'RAC', region: 'selecciones', national: true, color: '#8a5a00', prize: 0, teams: [],
    desc: 'Clasificatorio africano: 8 selecciones en eliminación directa (1 vs 8, 2 vs 7, 3 vs 6, 4 vs 5 según el ranking). El campeón va al Mundial (África 1) y el finalista (África 2) juega el repechaje contra Asia 2.',
    format: { kind: 'qual', plan: 'afr' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [44, 45, 46] : null },
  { id: 'q_asi', name: 'Asia Rugby Championship', short: 'ARC', region: 'selecciones', national: true, color: '#b5121b', prize: 0, teams: [],
    desc: 'Clasificatorio asiático: 4 selecciones, todos contra todos. El primero va al Mundial (Asia 1) y el segundo (Asia 2) juega el repechaje contra África 2.',
    format: { kind: 'qual', plan: 'asia' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [44, 45, 46] : null },
  { id: 'q_po', name: 'Repechajes intercontinentales', short: 'RPI', region: 'selecciones', national: true, color: '#555555', prize: 0, teams: [],
    desc: 'Pacífico 4 vs Sudamérica 2 a ida y vuelta: el ganador va al Mundial y el perdedor al Torneo de Repechaje Final. Asia 2 vs África 2 a un partido: el ganador va al Torneo de Repechaje Final.',
    format: { kind: 'qual', plan: 'po' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [47, 48] : null },
  { id: 'q_rep', name: 'Torneo de Repechaje Final', short: 'FQT', region: 'selecciones', national: true, color: '#333333', prize: 0, teams: [],
    desc: 'Cuadrangular en cancha neutral entre Europa 5, Sudamérica 3, el ganador de Asia/África y el perdedor de Pacífico/Sudamérica. El ganador completa los 24 del Mundial.',
    format: { kind: 'qual', plan: 'fqt' }, weeks: y => isRwcYear(y + 1) && y + 1 > 2027 ? [49, 50, 51] : null },
  { id: 'sud', name: 'Sudamericano', short: 'SUD', region: 'selecciones', national: true, color: '#d52b1e', prize: 0.3,
    teams: ['CHI', 'URU', 'ARX', 'BRA', 'PAR', 'COL'], format: { kind: 'league', legs: 1, playoff: 'none' }, weeks: () => [6, 7, 8, 9, 10] },
];
/** El Mundial se juega cada 4 años desde 2027 */
export const isRwcYear = (y: number) => y >= 2027 && (y - 2027) % 4 === 0;
export const RWC_HOSTS: Record<number, string> = { 2027: 'AUS', 2031: 'USA' };
/** Zona de World Rugby de cada selección */
export const REGION: Record<string, 'EUR' | 'PAC' | 'SUD' | 'AFR' | 'ASI'> = {
  FRA: 'EUR', IRE: 'EUR', ENG: 'EUR', SCO: 'EUR', WAL: 'EUR', ITA: 'EUR', GEO: 'EUR', ESP: 'EUR', POR: 'EUR', ROU: 'EUR', BEL: 'EUR', NED: 'EUR', GER: 'EUR', SUI: 'EUR',
  NZL: 'PAC', AUS: 'PAC', FIJ: 'PAC', JPN: 'PAC', SAM: 'PAC', TGA: 'PAC', CAN: 'PAC', USA: 'PAC',
  ARG: 'SUD', URU: 'SUD', CHI: 'SUD', BRA: 'SUD', PAR: 'SUD', COL: 'SUD',
  RSA: 'AFR', NAM: 'AFR', ZIM: 'AFR', KEN: 'AFR', ALG: 'AFR', UGA: 'AFR', SEN: 'AFR', MAR: 'AFR', CIV: 'AFR',
  HKG: 'ASI', UAE: 'ASI', KOR: 'ASI', SRI: 'ASI', MAS: 'ASI',
};
/** Cupos de cada zona en los clasificatorios (como en 2027) */
export const QUAL_ZONE: Record<string, 'EUR' | 'PAC' | 'SUD' | 'AFR' | 'ASI'> = { q_eur: 'EUR', q_pac: 'PAC', q_sud: 'SUD', q_afr: 'AFR', q_asi: 'ASI' };
export const BASE_SLOTS = { EUR: 4, PAC: 3, SUD: 1, AFR: 1, ASI: 1 };
/** Mundial 2027: grupos reales del sorteo (3 dic 2025) */
export const RWC2027_POOLS = [['NZL', 'AUS', 'CHI', 'HKG'], ['RSA', 'ITA', 'GEO', 'ROU'], ['ARG', 'FIJ', 'ESP', 'CAN'], ['IRE', 'SCO', 'URU', 'POR'], ['FRA', 'JPN', 'USA', 'SAM'], ['ENG', 'WAL', 'TGA', 'ZIM']];
export const EUROPE = new Set(Object.keys(REGION).filter(k => REGION[k] === 'EUR'));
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
