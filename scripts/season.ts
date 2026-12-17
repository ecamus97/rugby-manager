import { createWorld, seasonLabel } from '../src/sim/world';
import { COMP } from '../src/data/competitions';
import { TEAM } from '../src/data/teams';
import { ovr } from '../src/sim/players';
const t0 = Date.now();
const w = createWorld(42);
console.log('jugadores', w.s.players.length, 'creado en', Date.now() - t0, 'ms');
const seasons = +(process.argv[2] || 1);
for (let s = 0; s < seasons; s++) {
  const t1 = Date.now(); let matches = 0;
  for (;;) {
    w.prepareWeek();
    matches += w.fixturesOfWeek().length;
    w.simulateWeek();
    if (w.endWeek() === 'season-end') break;
  }
  console.log(`temporada ${w.s.year}: ${matches} partidos en ${Date.now() - t1} ms`);
  for (const c of w.s.comps) {
    const tb = c.fixtures.filter(f => f.played);
    const pts = tb.reduce((a, f) => a + f.hs! + f.as!, 0) / Math.max(1, tb.length);
    console.log(`  ${COMP[c.id].name} ${seasonLabel(c.year, COMP[c.id])}: campeón ${c.champion ? TEAM[c.champion].name : '—'} / ${c.runnerUp ? TEAM[c.runnerUp].name : '—'} · ${tb.length}/${c.fixtures.length} partidos · ${pts.toFixed(1)} pts/partido`);
  }
  const top = w.s.players.slice().sort((a, b) => b.st.tries - a.st.tries).slice(0, 3).map(p => `${p.fn} ${p.ln} ${p.st.tries}`);
  console.log('  máximos tryman:', top.join(', '));
  if (s < seasons - 1) w.endSeason();
}
const size = w.serialize().length; console.log('guardado', (size / 1024).toFixed(0), 'KB');
