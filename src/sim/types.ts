// Tipos principales
export type Pos = 'P' | 'H' | 'L' | 'F' | 'N' | 'SH' | 'FH' | 'C' | 'W' | 'FB';
export const POSITIONS: Pos[] = ['P', 'H', 'L', 'F', 'N', 'SH', 'FH', 'C', 'W', 'FB'];
export const POS_NAME: Record<Pos, string> = {
  P: 'Pilar', H: 'Hooker', L: 'Segunda línea', F: 'Ala', N: 'Octavo', SH: 'Medio scrum', FH: 'Apertura', C: 'Centro', W: 'Wing', FB: 'Fullback',
};
export const FORWARDS: Pos[] = ['P', 'H', 'L', 'F', 'N'];
export type AttrKey = 'spd' | 'pow' | 'hnd' | 'kck' | 'tkl' | 'brk' | 'set' | 'sta' | 'dis';
export const ATTRS: AttrKey[] = ['spd', 'pow', 'hnd', 'kck', 'tkl', 'brk', 'set', 'sta', 'dis'];
export const ATTR_NAME: Record<AttrKey, string> = {
  spd: 'Velocidad', pow: 'Potencia', hnd: 'Manos', kck: 'Pie', tkl: 'Tackle', brk: 'Ruck', set: 'Formaciones', sta: 'Resistencia', dis: 'Disciplina',
};
export type Attrs = Record<AttrKey, number>;

export interface CompStats { apps: number; tries: number; pts: number; tkl: number; mom: number }
export interface SeasonStats { apps: number; tries: number; pts: number; tkl: number; yc: number; rc: number; mom: number; mins: number }
export interface Player {
  id: number; fn: string; ln: string; nat: string; pos: Pos; age: number; a: Attrs; pot: number; real: boolean;
  club: string | null; wage: number; contract: number;
  form: number; fit: number; inj: number; injName: string; susp: number; caps: number;
  st: SeasonStats; car: { apps: number; tries: number; pts: number };
  cs?: Record<string, CompStats>; // estadísticas por competencia en la temporada
}

// Puestos en la cancha: 1-15 titulares, 16-23 suplentes
export const SLOT_POS: Pos[] = ['P', 'H', 'P', 'L', 'L', 'F', 'F', 'N', 'SH', 'FH', 'W', 'C', 'C', 'W', 'FB', 'H', 'P', 'P', 'L', 'F', 'SH', 'FH', 'C'];
export const SLOT_NAME = ['Pilar izq.', 'Hooker', 'Pilar der.', 'Segunda', 'Segunda', 'Ala', 'Ala', 'Octavo', 'Medio scrum', 'Apertura', 'Wing', 'Centro', 'Centro', 'Wing', 'Fullback'];

export interface Tactics {
  style: 'forwards' | 'balanced' | 'expansive';
  kicking: 'low' | 'medium' | 'high';
  defense: 'drift' | 'balanced' | 'rush';
  penalties: 'posts' | 'balanced' | 'corner';
  tempo: 'slow' | 'normal' | 'fast';
  bench: 'early' | 'normal' | 'late';
}
export const DEFAULT_TACTICS: Tactics = { style: 'balanced', kicking: 'medium', defense: 'balanced', penalties: 'balanced', tempo: 'normal', bench: 'normal' };

export interface Fixture {
  id: number; comp: string; round: number; stage: string; week: number; home: string; away: string;
  hs?: number; as?: number; htries?: number; atries?: number; played?: boolean; mom?: number; neutral?: boolean;
  log?: string[];
  leg?: 1 | 2; // partidos de ida y vuelta (se define por global)
}
export interface Standing { team: string; p: number; w: number; d: number; l: number; pf: number; pa: number; tf: number; ta: number; bp: number; pts: number }
