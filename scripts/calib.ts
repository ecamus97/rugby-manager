import { RNG } from '../src/sim/rng';
import { makePlayer } from '../src/sim/players';
import { Match } from '../src/sim/engine';
import { SLOT_POS, DEFAULT_TACTICS } from '../src/sim/types';
const rng = new RNG(5);
let id = 1;
const mk = (lvl: number) => SLOT_POS.map(pos => makePlayer(rng, id++, { nat: 'ENG', pos, ovr: lvl + rng.range(-3, 3), club: 'x' }));
const lvlA = +(process.argv[2] || 80), lvlB = +(process.argv[3] || 80), N = +(process.argv[4] || 400);
const A = mk(lvlA), B = mk(lvlB);
let sum = { a: 0, b: 0, ta: 0, tb: 0, pens: 0, conv: 0, yc: 0, rc: 0, wa: 0, d: 0, poss: 0, lb: 0, tkl: 0, sc: 0, lo: 0, steps: 0, drops: 0 };
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const m = new Match({ team: 'a', name: 'A', short: 'A', color: '#f00', color2: '#fff', players: A, tactics: DEFAULT_TACTICS },
    { team: 'b', name: 'B', short: 'B', color: '#00f', color2: '#fff', players: B, tactics: DEFAULT_TACTICS }, { seed: i + 1 });
  m.simulate();
  sum.a += m.score[0]; sum.b += m.score[1]; sum.ta += m.ts[0].tries; sum.tb += m.ts[1].tries;
  sum.pens += m.ts[0].pens + m.ts[1].pens; sum.conv += m.ts[0].conv + m.ts[1].conv; sum.yc += m.ts[0].yc + m.ts[1].yc; sum.rc += m.ts[0].rc + m.ts[1].rc;
  sum.drops += m.ts[0].dg + m.ts[1].dg;
  if (m.score[0] > m.score[1]) sum.wa++; else if (m.score[0] === m.score[1]) sum.d++;
  sum.poss += m.ts[0].poss / (m.ts[0].poss + m.ts[1].poss); sum.lb += m.ts[0].lb + m.ts[1].lb; sum.tkl += m.ts[0].tkl + m.ts[1].tkl;
  sum.sc += m.ts[0].scrW + m.ts[0].scrL + m.ts[1].scrW + m.ts[1].scrL; sum.lo += m.ts[0].loW + m.ts[0].loL + m.ts[1].loW + m.ts[1].loL;
  sum.steps += m.events.length;
}
const f = (v: number) => (v / N).toFixed(2);
console.log(`A ${lvlA} vs B ${lvlB}: pts ${f(sum.a)}-${f(sum.b)} tries ${f(sum.ta)}-${f(sum.tb)} | pens ${f(sum.pens)} conv ${f(sum.conv)} drops ${f(sum.drops)} | amarillas ${f(sum.yc)} rojas ${f(sum.rc)} | gana A ${(sum.wa / N * 100).toFixed(0)}% emp ${(sum.d / N * 100).toFixed(1)}% | poss A ${(sum.poss / N * 100).toFixed(0)}% | quiebres ${f(sum.lb)} tackles ${f(sum.tkl)} scrums ${f(sum.sc)} lineouts ${f(sum.lo)} | eventos ${f(sum.steps)} | ${((Date.now() - t0) / N).toFixed(2)} ms/partido`);
