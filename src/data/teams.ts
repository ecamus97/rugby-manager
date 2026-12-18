// Equipos reales (clubes y selecciones). rep = prestigio/fuerza 1-100, que define plantel generado y presupuesto.
// Los datos de estadios y capacidades son aproximados.

export interface TeamDef {
  id: string; name: string; short: string; nat: string; col: [string, string];
  stadium: string; cap: number; rep: number; national?: boolean; city?: string;
}

const T = (id: string, name: string, short: string, nat: string, c1: string, c2: string, stadium: string, cap: number, rep: number): TeamDef =>
  ({ id, name, short, nat, col: [c1, c2], stadium, cap, rep });
const N = (id: string, name: string, c1: string, c2: string, stadium: string, cap: number, rep: number): TeamDef =>
  ({ id, name, short: id, nat: id, col: [c1, c2], stadium, cap, rep, national: true });

export const TEAMS: TeamDef[] = [
  // ---------- Top 14 (Francia) ----------
  T('tou', 'Stade Toulousain', 'TOU', 'FRA', '#c8102e', '#111111', 'Stade Ernest-Wallon', 19500, 96),
  T('ubb', 'Union Bordeaux Bègles', 'UBB', 'FRA', '#5a2a82', '#111111', 'Stade Chaban-Delmas', 33000, 90),
  T('rct', 'RC Toulon', 'RCT', 'FRA', '#d4002a', '#000000', 'Stade Mayol', 18200, 86),
  T('lar', 'Stade Rochelais', 'SR', 'FRA', '#f2c500', '#111111', 'Stade Marcel-Deflandre', 16000, 86),
  T('bay', 'Aviron Bayonnais', 'AB', 'FRA', '#5bb5e6', '#ffffff', 'Stade Jean-Dauger', 14400, 82),
  T('r92', 'Racing 92', 'R92', 'FRA', '#7fc6e8', '#ffffff', 'Paris La Défense Arena', 30000, 81),
  T('cas', 'Castres Olympique', 'CO', 'FRA', '#0055a4', '#ffffff', 'Stade Pierre-Fabre', 12500, 78),
  T('cle', 'ASM Clermont Auvergne', 'ASM', 'FRA', '#f6d200', '#003a7d', 'Stade Marcel-Michelin', 19000, 79),
  T('sfp', 'Stade Français Paris', 'SF', 'FRA', '#e4007c', '#002b5c', 'Stade Jean-Bouin', 20000, 79),
  T('pau', 'Section Paloise', 'SP', 'FRA', '#006837', '#ffffff', 'Stade du Hameau', 18300, 77),
  T('lou', 'LOU Rugby', 'LOU', 'FRA', '#d4022b', '#0a1f44', 'Matmut Stadium de Gerland', 25000, 77),
  T('mhr', 'Montpellier Hérault', 'MHR', 'FRA', '#002d72', '#f9a01b', 'GGL Stadium', 15700, 76),
  T('usa', 'USA Perpignan', 'USAP', 'FRA', '#e30613', '#ffd700', 'Stade Aimé-Giral', 14600, 72),
  T('mtb', 'US Montauban', 'USM', 'FRA', '#004a9a', '#f6c000', 'Stade Sapiac', 11600, 64),
  // ---------- Premiership (Inglaterra) ----------
  T('bat', 'Bath Rugby', 'BAT', 'ENG', '#002f6c', '#ffffff', 'The Recreation Ground', 14500, 89),
  T('nor', 'Northampton Saints', 'NOR', 'ENG', '#006747', '#d4af37', 'cinch Stadium at Franklin\'s Gardens', 15200, 85),
  T('sar', 'Saracens', 'SAR', 'ENG', '#111111', '#e30613', 'StoneX Stadium', 10500, 85),
  T('lei', 'Leicester Tigers', 'LEI', 'ENG', '#006b3f', '#c8102e', 'Mattioli Woods Welford Road', 25800, 82),
  T('bri', 'Bristol Bears', 'BRI', 'ENG', '#0a2240', '#c8102e', 'Ashton Gate', 27000, 82),
  T('sal', 'Sale Sharks', 'SAL', 'ENG', '#002b5c', '#00a3e0', 'Salford Community Stadium', 12000, 80),
  T('har', 'Harlequins', 'HAR', 'ENG', '#5b2a86', '#e0115f', 'Twickenham Stoop', 14800, 79),
  T('glo', 'Gloucester Rugby', 'GLO', 'ENG', '#c8102e', '#ffffff', 'Kingsholm', 16100, 77),
  T('exe', 'Exeter Chiefs', 'EXE', 'ENG', '#000000', '#ffffff', 'Sandy Park', 15600, 76),
  T('new', 'Newcastle Red Bulls', 'NEW', 'ENG', '#d0021b', '#0b2340', 'Kingston Park', 10200, 66),
  // ---------- URC ----------
  T('lnst', 'Leinster', 'LNS', 'IRE', '#0047ab', '#ffffff', 'Aviva Stadium / RDS Arena', 18500, 95),
  T('mun', 'Munster', 'MUN', 'IRE', '#d0021b', '#ffffff', 'Thomond Park', 25600, 82),
  T('uls', 'Ulster', 'ULS', 'IRE', '#ffffff', '#c8102e', 'Kingspan Stadium', 18200, 77),
  T('con', 'Connacht', 'CON', 'IRE', '#007a3d', '#111111', 'Dexcom Stadium', 8100, 73),
  T('gla', 'Glasgow Warriors', 'GLA', 'SCO', '#1f2a44', '#d4002a', 'Scotstoun Stadium', 7300, 85),
  T('edi', 'Edinburgh Rugby', 'EDI', 'SCO', '#1c1c1c', '#d4002a', 'Hive Stadium', 7800, 78),
  T('car', 'Cardiff Rugby', 'CAR', 'WAL', '#0099dd', '#111111', 'Cardiff Arms Park', 12100, 70),
  T('osp', 'Ospreys', 'OSP', 'WAL', '#111111', '#ffffff', 'Swansea.com Stadium', 20800, 69),
  T('sca', 'Scarlets', 'SCA', 'WAL', '#c8102e', '#ffffff', 'Parc y Scarlets', 14800, 70),
  T('dra', 'Dragons RFC', 'DRA', 'WAL', '#000000', '#c8102e', 'Rodney Parade', 8700, 62),
  T('ben', 'Benetton Rugby', 'BEN', 'ITA', '#007a3d', '#ffffff', 'Stadio Monigo', 6700, 76),
  T('zeb', 'Zebre Parma', 'ZEB', 'ITA', '#111111', '#ffffff', 'Stadio Sergio Lanfranchi', 5000, 62),
  T('bul', 'Vodacom Bulls', 'BUL', 'RSA', '#002b80', '#ffffff', 'Loftus Versfeld', 51700, 89),
  T('sto', 'DHL Stormers', 'STO', 'RSA', '#002b5c', '#ffffff', 'DHL Stadium', 55000, 84),
  T('sha', 'Hollywoodbets Sharks', 'SHA', 'RSA', '#111111', '#ffffff', 'Kings Park', 52000, 83),
  T('lio', 'Emirates Lions', 'LIO', 'RSA', '#d4002a', '#ffffff', 'Emirates Airline Park', 62500, 74),
  // ---------- Super Rugby Pacific ----------
  T('cru', 'Crusaders', 'CRU', 'NZL', '#c8102e', '#111111', 'Apollo Projects Stadium', 18000, 89),
  T('chi', 'Chiefs', 'CHI', 'NZL', '#ffd100', '#c8102e', 'FMG Stadium Waikato', 25800, 90),
  T('blu', 'Blues', 'BLU', 'NZL', '#0033a0', '#ffffff', 'Eden Park', 50000, 88),
  T('hur', 'Hurricanes', 'HUR', 'NZL', '#ffd200', '#111111', 'Sky Stadium', 34500, 86),
  T('hig', 'Highlanders', 'HIG', 'NZL', '#003b71', '#ffcc00', 'Forsyth Barr Stadium', 30700, 78),
  T('bru', 'Brumbies', 'BRU', 'AUS', '#002b5c', '#ffd100', 'GIO Stadium', 25000, 84),
  T('red', 'Queensland Reds', 'RED', 'AUS', '#7b1e3a', '#ffffff', 'Suncorp Stadium', 52500, 81),
  T('wat', 'NSW Waratahs', 'WAR', 'AUS', '#7fc6e8', '#0b2340', 'Allianz Stadium', 42500, 76),
  T('for', 'Western Force', 'FOR', 'AUS', '#002b5c', '#00a3e0', 'HBF Park', 20500, 71),
  T('dru', 'Fijian Drua', 'DRU', 'FIJ', '#00a3e0', '#ffffff', 'HFC Bank Stadium', 15000, 73),
  T('moa', 'Moana Pasifika', 'MOA', 'SAM', '#0b2340', '#00b3a4', 'North Harbour Stadium', 25000, 68),
  // ---------- Currie Cup ----------
  T('cbb', 'Blue Bulls', 'BB', 'RSA', '#002b80', '#ffffff', 'Loftus Versfeld', 51700, 66),
  T('cwp', 'Western Province', 'WP', 'RSA', '#002b5c', '#ffffff', 'DHL Stadium', 55000, 64),
  T('csh', 'Sharks XV', 'SHX', 'RSA', '#111111', '#ffffff', 'Kings Park', 52000, 63),
  T('cgl', 'Golden Lions', 'GL', 'RSA', '#d4002a', '#ffffff', 'Emirates Airline Park', 62500, 62),
  T('cch', 'Toyota Cheetahs', 'CHE', 'RSA', '#f47920', '#ffffff', 'Toyota Stadium', 46000, 63),
  T('cpu', 'Airlink Pumas', 'PUM', 'RSA', '#00843d', '#f6c000', 'Mbombela Stadium', 40900, 60),
  T('cgr', 'Griquas', 'GRI', 'RSA', '#7fc6e8', '#d4002a', 'Griqua Park', 11000, 58),
  // ---------- Japan Rugby League One ----------
  T('wkn', 'Saitama Wild Knights', 'WK', 'JPN', '#0033a0', '#ffffff', 'Kumagaya Rugby Stadium', 24000, 86),
  T('sng', 'Tokyo Sungoliath', 'SUN', 'JPN', '#ffd200', '#111111', 'Ajinomoto Stadium', 49000, 84),
  T('kub', 'Kubota Spears Funabashi', 'KUB', 'JPN', '#f47920', '#ffffff', 'Edogawa Stadium', 7000, 85),
  T('blp', 'Toshiba Brave Lupus Tokyo', 'BL', 'JPN', '#c8102e', '#111111', 'Ajinomoto Stadium', 49000, 86),
  T('tvb', 'Toyota Verblitz', 'TV', 'JPN', '#c8102e', '#ffffff', 'Toyota Stadium', 44000, 80),
  T('kob', 'Kobelco Kobe Steelers', 'KOB', 'JPN', '#d4002a', '#111111', 'Noevir Stadium Kobe', 30000, 80),
  T('can', 'Yokohama Canon Eagles', 'YCE', 'JPN', '#ffffff', '#c8102e', 'Nippatsu Mitsuzawa', 15000, 78),
  T('svr', 'Shizuoka Blue Revs', 'BR', 'JPN', '#0033a0', '#00a3e0', 'Ecopa Stadium', 50000, 78),
  T('mhh', 'Mie Honda Heat', 'MH', 'JPN', '#c8102e', '#ffffff', 'Toyota Stadium', 20000, 70),
  T('urd', 'Urayasu D-Rocks', 'DR', 'JPN', '#0b2340', '#00a3e0', 'Urayasu Park', 6000, 72),
  T('sgd', 'Sagamihara Dynaboars', 'DB', 'JPN', '#006837', '#ffd200', 'Sagamihara Gion Stadium', 15000, 70),
  T('brm', 'Black Rams Tokyo', 'BRT', 'JPN', '#111111', '#c8102e', 'Komazawa Stadium', 20000, 72),
  // ---------- Súper Rugby Américas ----------
  T('sel', 'Selknam', 'SEL', 'CHI', '#002b5c', '#d4002a', 'Estadio Santa Laura', 19000, 63),
  T('pmp', 'Pampas', 'PAM', 'ARG', '#74acdf', '#ffffff', 'CASI', 6000, 68),
  T('dog', 'Dogos XV', 'DOG', 'ARG', '#111111', '#e30613', 'Jockey Club Córdoba', 6000, 64),
  T('tar', 'Tarucas', 'TAR', 'ARG', '#0b5a2b', '#ffd200', 'Jardín de la República', 6000, 62),
  T('pen', 'Peñarol Rugby', 'PEÑ', 'URU', '#ffd200', '#111111', 'Estadio Charrúa', 14000, 63),
  T('cob', 'Cobras Brasil XV', 'COB', 'BRA', '#009c3b', '#ffdf00', 'Estádio Nicolau Alayon', 9000, 55),
  T('yac', 'Yacaré XV', 'YAC', 'PAR', '#d52b1e', '#0038a8', 'Estadio Héroes de Curupayty', 6000, 54),
  T('cap', 'Capibaras XV', 'CAP', 'ARG', '#1d4fa0', '#f2c500', 'Estadio Jockey Club Rosario', 6000, 60),
  // ---------- Selecciones ----------
  N('NZL', 'Nueva Zelanda', '#111111', '#ffffff', 'Eden Park', 50000, 92),
  N('RSA', 'Sudáfrica', '#007a4d', '#ffb612', 'Ellis Park', 62500, 95),
  N('IRE', 'Irlanda', '#169b62', '#ffffff', 'Aviva Stadium', 51700, 92),
  N('FRA', 'Francia', '#002395', '#ffffff', 'Stade de France', 80000, 93),
  N('ENG', 'Inglaterra', '#ffffff', '#c8102e', 'Allianz Stadium Twickenham', 82000, 89),
  N('SCO', 'Escocia', '#0a2240', '#ffffff', 'Scottish Gas Murrayfield', 67100, 85),
  N('ARG', 'Argentina', '#74acdf', '#ffffff', 'Estadio José Amalfitani', 49500, 87),
  N('AUS', 'Australia', '#ffd100', '#006747', 'Accor Stadium', 83500, 83),
  N('WAL', 'Gales', '#d4002a', '#ffffff', 'Principality Stadium', 74500, 75),
  N('ITA', 'Italia', '#0066b3', '#ffffff', 'Stadio Olimpico', 70600, 78),
  N('FIJ', 'Fiyi', '#ffffff', '#111111', 'HFC Bank Stadium', 15000, 79),
  N('JPN', 'Japón', '#ffffff', '#c8102e', 'Japan National Stadium', 68000, 74),
  N('GEO', 'Georgia', '#ffffff', '#d4002a', 'Mikheil Meskhi Stadium', 27200, 74),
  N('SAM', 'Samoa', '#002b7f', '#ffffff', 'Apia Park', 15000, 66),
  N('TGA', 'Tonga', '#c10000', '#ffffff', 'Teufaiva Stadium', 10000, 65),
  N('URU', 'Uruguay', '#5ebcff', '#111111', 'Estadio Charrúa', 14000, 65),
  N('CHI', 'Chile', '#d52b1e', '#0039a6', 'Estadio Santa Laura', 19000, 62),
  N('ESP', 'España', '#c60b1e', '#ffc400', 'Estadio Nacional Complutense', 12000, 63),
  N('POR', 'Portugal', '#006600', '#d4002a', 'Estádio Nacional', 37500, 63),
  N('USA', 'Estados Unidos', '#0a3161', '#b31942', 'Dignity Health Sports Park', 27000, 61),
  N('ROU', 'Rumania', '#002b7f', '#fcd116', 'Arcul de Triumf', 8200, 60),
  N('CAN', 'Canadá', '#d80621', '#ffffff', 'BC Place', 54000, 58),
  N('NAM', 'Namibia', '#003580', '#d21034', 'Hage Geingob Stadium', 10000, 55),
  N('HKG', 'Hong Kong China', '#de2910', '#ffffff', 'Kai Tak Stadium', 50000, 52),
  N('ZIM', 'Zimbabue', '#006400', '#ffd200', 'Harare Sports Club', 10000, 53),
  N('BRA', 'Brasil', '#009c3b', '#ffdf00', 'Estádio do Pacaembu', 40000, 50),
  N('PAR', 'Paraguay', '#d52b1e', '#0038a8', 'Estadio Héroes de Curupayty', 6000, 48),
  N('COL', 'Colombia', '#fcd116', '#003893', 'Estadio de Techo', 9000, 44),
  { ...N('ARX', 'Argentina XV', '#74acdf', '#ffffff', 'CASI', 6000, 66), nat: 'ARG' },
];
export const TEAM: Record<string, TeamDef> = Object.fromEntries(TEAMS.map(t => [t.id, t]));

export const NATION_NAME: Record<string, string> = {
  FRA: 'Francia', ENG: 'Inglaterra', IRE: 'Irlanda', SCO: 'Escocia', WAL: 'Gales', ITA: 'Italia', RSA: 'Sudáfrica', NZL: 'Nueva Zelanda',
  AUS: 'Australia', ARG: 'Argentina', FIJ: 'Fiyi', JPN: 'Japón', GEO: 'Georgia', SAM: 'Samoa', TGA: 'Tonga', URU: 'Uruguay', CHI: 'Chile',
  ESP: 'España', POR: 'Portugal', USA: 'Estados Unidos', ROU: 'Rumania', CAN: 'Canadá', NAM: 'Namibia', HKG: 'Hong Kong', ZIM: 'Zimbabue',
  BRA: 'Brasil', PAR: 'Paraguay', COL: 'Colombia',
};
export const FLAG: Record<string, string> = {
  FRA: '🇫🇷', ENG: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', IRE: '🇮🇪', SCO: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', WAL: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', ITA: '🇮🇹', RSA: '🇿🇦', NZL: '🇳🇿', AUS: '🇦🇺', ARG: '🇦🇷', FIJ: '🇫🇯', JPN: '🇯🇵',
  GEO: '🇬🇪', SAM: '🇼🇸', TGA: '🇹🇴', URU: '🇺🇾', CHI: '🇨🇱', ESP: '🇪🇸', POR: '🇵🇹', USA: '🇺🇸', ROU: '🇷🇴', CAN: '🇨🇦', NAM: '🇳🇦', HKG: '🇭🇰',
  ZIM: '🇿🇼', BRA: '🇧🇷', PAR: '🇵🇾', COL: '🇨🇴',
};
