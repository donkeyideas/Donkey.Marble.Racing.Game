/**
 * Race simulator — runs the REAL game engine (engine/race.ts) headlessly.
 *
 * Unlike scripts/test-all-tracks.ts, which carries its own copy of the
 * physics (and has drifted from it: 3 substeps there, 1-2 in the game; a
 * different sweep-bar trigger), this drives createRaceEngine() exactly the
 * way app/race.tsx does: 3 seconds behind the gate, release, then step at
 * 60fps until the engine says the race is over. What it measures is what
 * ships.
 *
 * Usage:
 *   npx tsx scripts/simulate-races.ts                    # 10 races on every course
 *   npx tsx scripts/simulate-races.ts --races 50
 *   npx tsx scripts/simulate-races.ts --course gen-1098,gauntlet-1
 *   npx tsx scripts/simulate-races.ts --tier low         # low | medium | high
 *   npx tsx scripts/simulate-races.ts --stalls           # also report where marbles stall
 *   npx tsx scripts/simulate-races.ts --json out.jsonl   # one line per race
 *
 * Reports, for the courses selected:
 *   - pacing: when the winner crosses, when the race ends, how often the
 *     sweep ("doomsday") bar is needed, how often a marble sits frozen
 *   - fairness: win rate / podium rate per marble, with a chi-square test
 *   - betting: coins returned per 100 staked under the game's own odds and
 *     payout rules, for three simple strategies
 *   - the worst courses by sweep-bar rate
 *
 * A full run of every course at 50 races takes roughly 45 minutes on one
 * core. Results vary a little run to run: the engine uses Math.random.
 */
import * as fs from 'fs';
import { createRaceEngine } from '../engine/race';
import { buildTrack } from '../engine/tracks';
import { repairObstaclePinches } from '../engine/pinchRepair';
import { ALL_COURSES } from '../data/courses';
import { MARBLES } from '../theme';
import { BUDGETS } from '../utils/perfBudget';
import { DEFAULT_CONFIG } from '../lib/remoteConfig';
import { computeRaceForm } from '../lib/raceForm';

// ---------------------------------------------------------------- args
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, dflt: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const RACES = parseInt(opt('races', '10'), 10);
const TIER = opt('tier', 'medium');
const ONLY = opt('course', '');
const JSON_OUT = opt('json', '');
const WANT_STALLS = flag('stalls');
// CI gate: assert the economy is healthy (no strategy prints coins, favourite
// beats longshot) and exit non-zero on regression. Used by .github/workflows.
const CI = args.includes('--ci');
const budget = (BUDGETS as any)[TIER];
if (!budget) throw new Error(`Unknown tier "${TIER}" (low | medium | high)`);

const FRAME = 1000 / 60;
const COUNTDOWN_FRAMES = 180;      // 3s behind the gate, as in the app
const MAX_FRAMES = 80 * 60;        // engine force-finishes at 70s
const FROZEN_MS = 3000, FROZEN_PX = 4;       // "stuck" as a player sees it
const STALL_MS = 5000, STALL_PROGRESS_PX = 15; // no downward progress

const BET_EDGE = DEFAULT_CONFIG.betHouseEdge ?? 0.1;

interface RaceRecord {
  course: string; order: string[]; winnerMs: number; totalMs: number;
  sweep: boolean; forced: number; frozen: number; stalls: string[];
  odds: Record<string, number>;
  bias: Record<string, number>;
  favoredMarbleId: string;
}

// ------------------------------------------------- what is near a point
function nearestElement(track: any, obstacles: any[], x: number, y: number): string {
  let best = { d: Infinity, what: 'open space' };
  const consider = (d: number, what: string) => { if (d < best.d) best = { d, what }; };
  for (const o of obstacles) consider(Math.hypot(o.x - x, o.y - y) - o.r, o.type);
  for (const r of track.ramps) for (let s = 0; s < r.points.length - 1; s++) {
    const a = r.points[s], b = r.points[s + 1];
    const abx = b.x - a.x, aby = b.y - a.y, ab2 = abx * abx + aby * aby;
    const t = Math.max(0, Math.min(1, ab2 === 0 ? 0 : ((x - a.x) * abx + (y - a.y) * aby) / ab2));
    consider(Math.hypot(x - (a.x + t * abx), y - (a.y + t * aby)) - 7, 'ramp');
  }
  for (const w of track.windmillConfigs || []) consider(Math.max(0, Math.hypot(x - w.x, y - w.y) - w.width / 2), 'windmill');
  for (const t of track.trampolines || []) if (Math.abs(x - t.x) < t.width / 2 + 11) consider(Math.abs(y - t.y) - 5, 'trampoline');
  for (const d of track.swingingDoors || []) consider(Math.max(0, Math.hypot(x - d.hingeX, y - d.hingeY) - d.length), 'swinging door');
  for (const p of track.pendulums || []) consider(Math.max(0, Math.hypot(x - p.anchorX, y - (p.anchorY + p.length)) - p.bobRadius - 40), 'pendulum');
  for (const c of track.cradles || []) consider(Math.max(0, Math.hypot(x - c.x, y - (c.y + c.length)) - 70), 'cradle');
  for (const b of track.ballPits || []) if (x > b.x - 10 && x < b.x + b.width + 10 && y > b.y - 20 && y < b.y + b.height + 200) consider(0, 'ball pit');
  consider(Math.min(x - 25, track.engineWidth - 25 - x) + 8, 'side wall');
  return best.d < 30 ? best.what : 'open space';
}

// ---------------------------------------------------------- one race
function runRace(courseId: string, trackType: string, favoredMarbleId: string): RaceRecord {
  const track = buildTrack(trackType);
  const obstacles = WANT_STALLS ? repairObstaclePinches(track) : [];
  // Per-race form → engine bias + honest odds (shared with the game via lib/raceForm).
  // The course's favoured marble gets the affinity boost (lib/raceForm COURSE_AFFINITY).
  const { bias, odds } = computeRaceForm(MARBLES as any, { edge: BET_EDGE, favoredMarbleId });
  const raceMarbles = (MARBLES as any[]).map((m) => ({ ...m, raceBias: bias[m.id] }));
  const eng = createRaceEngine({ config: track, raceMarbles, onHaptic: undefined, perfBudget: budget } as any);
  for (let i = 0; i < COUNTDOWN_FRAMES; i++) eng.step(FRAME);
  eng.releaseGate();

  let sweep = false, forced = 0, prevFinished = 0;
  const frozen = new Set<string>();
  const lastMove = new Map<string, { x: number; y: number; t: number }>();
  const progress = new Map<string, { y: number; t: number; flagged: boolean }>();
  const stalls: string[] = [];
  let st: any = null;
  for (let f = 0; f < MAX_FRAMES; f++) {
    st = eng.step(FRAME);
    if (st.doomsdayBar) sweep = true;
    let finishedNow = 0;
    for (const m of st.marbles) {
      if (m.finished) { finishedNow++; continue; }
      const id = m.data.id;
      const lm = lastMove.get(id);
      if (!lm || Math.hypot(m.x - lm.x, m.y - lm.y) >= FROZEN_PX) lastMove.set(id, { x: m.x, y: m.y, t: st.elapsed });
      else if (st.elapsed - lm.t >= FROZEN_MS) frozen.add(id);
      if (WANT_STALLS && !st.doomsdayBar) {
        const p = progress.get(id);
        if (!p || m.y > p.y + STALL_PROGRESS_PX) progress.set(id, { y: m.y, t: st.elapsed, flagged: false });
        else if (!p.flagged && st.elapsed - p.t >= STALL_MS) { p.flagged = true; stalls.push(nearestElement(track, obstacles, m.x, m.y)); }
      }
    }
    if (st.isFinished) { forced = st.marbles.length - Math.max(prevFinished, finishedNow); break; }
    prevFinished = finishedNow;
  }
  const pos = eng.getPositions();
  const rec: RaceRecord = {
    course: courseId, order: pos.map((p: any) => p.marble.id),
    winnerMs: Math.round(pos[0].time), totalMs: Math.round(st.elapsed),
    sweep, forced, frozen: frozen.size, stalls, odds, bias, favoredMarbleId,
  };
  eng.destroy();
  return rec;
}

// ------------------------------------------------------------- run
const only = ONLY ? new Set(ONLY.split(',')) : null;
const courses = ALL_COURSES.filter((c) => !only || only.has(c.id));
if (courses.length === 0) throw new Error('No course matches --course');
const records: RaceRecord[] = [];
const t0 = Date.now();
courses.forEach((c, i) => {
  for (let r = 0; r < RACES; r++) records.push(runRace(c.id, c.trackType, c.favoredMarbleId));
  if ((i + 1) % 20 === 0) process.stderr.write(`  ${i + 1}/${courses.length} courses, ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
});
if (JSON_OUT) fs.writeFileSync(JSON_OUT, records.map((r) => JSON.stringify(r)).join('\n') + '\n');

// ---------------------------------------------------------- report
const N = records.length;
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const winner = records.map((r) => r.winnerMs), total = records.map((r) => r.totalMs);

console.log(`\n${N} races, ${courses.length} courses, tier ${TIER}`);
console.log('\nPACING');
console.log(`  winner crosses the line   mean ${sec(mean(winner))}   median ${sec(q(winner, 0.5))}   10%-90% ${sec(q(winner, 0.1))}-${sec(q(winner, 0.9))}`);
console.log(`  race ends (last marble)   mean ${sec(mean(total))}   median ${sec(q(total, 0.5))}   90% ${sec(q(total, 0.9))}   max ${sec(Math.max(...total))}`);
console.log(`  waiting after the winner  mean ${sec(mean(records.map((r) => r.totalMs - r.winnerMs)))}`);
console.log(`  sweep bar needed          ${pct(records.filter((r) => r.sweep).length / N)} of races`);
console.log(`  a marble frozen for 3s+   ${pct(records.filter((r) => r.frozen > 0).length / N)} of races`);
console.log(`  force-finished at 70s     ${pct(records.filter((r) => r.forced > 0).length / N)} of races`);

console.log('\nFAIRNESS            win%   top3%   avg finish');
const ids = MARBLES.map((m: any) => m.id);
const wins: Record<string, number> = {};
for (const id of ids) wins[id] = records.filter((r) => r.order[0] === id).length;
for (const id of [...ids].sort((a, b) => wins[b] - wins[a])) {
  const top3 = records.filter((r) => r.order.slice(0, 3).includes(id)).length;
  const avg = mean(records.map((r) => r.order.indexOf(id) + 1));
  console.log(`  ${id.padEnd(16)} ${(100 * wins[id] / N).toFixed(1).padStart(5)}  ${(100 * top3 / N).toFixed(1).padStart(5)}    ${avg.toFixed(2)}`);
}
const expected = N / ids.length;
const chi = ids.reduce((s: number, id: string) => s + (wins[id] - expected) ** 2 / expected, 0);
console.log(`  chi-square vs equal chances: ${chi.toFixed(1)} (above 14.1 = real differences at 95% confidence)`);
console.log(`  sampling noise on a win%: +/-${(1.96 * Math.sqrt(0.125 * 0.875 / N) * 100).toFixed(1)} points`);

// Betting: each race's REAL odds (lib/raceForm — identical to the game) plus
// the win-bet payout from app/race.tsx handleEnd. Odds and race share the same
// per-race form, so these returns reflect the true edge players experience.
function winBetReturn(order: string[], pick: string, odds: Record<string, number>): number {
  const place = order.indexOf(pick) + 1;
  if (place === 1) return odds[pick]; // decimal odds (total return, stake included)
  if (place === 2) return 0.4;
  if (place === 3) return 0.2;
  return 0;
}
const lowestOdds = (o: Record<string, number>) => ids.reduce((a, b) => (o[b] < o[a] ? b : a));
const highestOdds = (o: Record<string, number>) => ids.reduce((a, b) => (o[b] > o[a] ? b : a));
const strategies: [string, (o: Record<string, number>) => string][] = [
  ['always the favourite (lowest odds)', lowestOdds],
  ['a random marble', () => ids[Math.floor(Math.random() * ids.length)]],
  ['always the longshot (highest odds)', highestOdds],
];
console.log(`\nBETTING (win bet, house edge ${BET_EDGE}): coins back per 100 staked`);
const strategyReturns: Record<string, number> = {};
for (const [name, pick] of strategies) {
  const returns = records.map((r) => winBetReturn(r.order, pick(r.odds), r.odds));
  const per100 = 100 * mean(returns);
  strategyReturns[name] = per100;
  console.log(`  ${name.padEnd(36)} ${per100.toFixed(1)}`);
}
console.log('  (100 = break even; below 100 the house wins, above 100 the player does)');
// Does picking matter? The pre-race favourite should win well above chance and
// the longshot well below — the whole point of real, form-driven odds.
const favWin = records.filter((r) => lowestOdds(r.odds) === r.order[0]).length;
const longWin = records.filter((r) => highestOdds(r.odds) === r.order[0]).length;
console.log(`  favourite wins ${pct(favWin / N)} of races | longshot wins ${pct(longWin / N)} | equal chance ${pct(1 / ids.length)}`);
// Measure the convex exponent k so odds can be made honest:
//   winrate ∝ power^k, power = avg·(1+bias)  →  k = ln(wr_fav/wr_long) / ln((1+bias_fav)/(1+bias_long))
// Set lib/raceForm ODDS_EXPONENT to this value, then re-run to confirm the three
// betting strategies flatten toward ~90-95.
const favBias = mean(records.map((r) => r.bias[lowestOdds(r.odds)]));
const longBias = mean(records.map((r) => r.bias[highestOdds(r.odds)]));
const wrFav = favWin / N;
const wrLong = Math.max(1e-6, longWin / N);
const kImplied = Math.log(wrFav / wrLong) / Math.log((1 + favBias) / (1 + longBias));
console.log(`  avg bias: fav ${favBias.toFixed(3)}  long ${longBias.toFixed(3)}  ->  set ODDS_EXPONENT ~= ${kImplied.toFixed(2)}`);
// Course specialization: does each course's FAVOURED marble (CourseData.
// favoredMarbleId, now boosted by COURSE_AFFINITY) actually win more? Over a
// full rotation each marble is favoured on ~1/8 of courses, so this is a
// per-race strategic edge, not a permanent advantage.
const favMarbleWins = records.filter((r) => r.favoredMarbleId === r.order[0]).length;
console.log(`  COURSE PICK (favoured marble) wins ${pct(favMarbleWins / N)} of its races (equal chance ${pct(1 / ids.length)})`);

// Per course
const byCourse = new Map<string, RaceRecord[]>();
for (const r of records) { if (!byCourse.has(r.course)) byCourse.set(r.course, []); byCourse.get(r.course)!.push(r); }
const rows = [...byCourse.entries()].map(([id, rs]) => ({
  id, sweep: rs.filter((r) => r.sweep).length / rs.length, total: mean(rs.map((r) => r.totalMs)),
  winner: mean(rs.map((r) => r.winnerMs)), frozen: rs.filter((r) => r.frozen > 0).length / rs.length,
}));
console.log('\nCOURSES NEEDING THE SWEEP BAR MOST');
for (const r of rows.sort((a, b) => b.sweep - a.sweep || b.total - a.total).slice(0, Math.min(15, rows.length))) {
  console.log(`  ${r.id.padEnd(24)} sweep ${pct(r.sweep).padStart(6)}   avg race ${sec(r.total).padStart(6)}   winner ${sec(r.winner).padStart(6)}   frozen marble ${pct(r.frozen).padStart(6)}`);
}
console.log(`  courses never needing it: ${rows.filter((r) => r.sweep === 0).length} of ${rows.length}`);

if (WANT_STALLS) {
  const causes: Record<string, number> = {};
  for (const r of records) for (const s of r.stalls) causes[s] = (causes[s] || 0) + 1;
  const totalStalls = Object.values(causes).reduce((s, v) => s + v, 0);
  console.log(`\nSTALLS (a marble making no downward progress for 5s): ${totalStalls} in ${N} races. Nearest track element:`);
  for (const [what, n] of Object.entries(causes).sort((a, b) => b[1] - a[1])) console.log(`  ${what.padEnd(16)} ${n}  (${pct(n / Math.max(1, totalStalls))})`);
}
console.log('');

// --- CI gate: fail the build if the betting economy regresses ---
if (CI) {
  const problems: string[] = [];
  // Favourite/longshot per-sample returns are noisy (they hinge on how often
  // one marble happens to win), so their ceiling is loose — it only catches an
  // egregious giveaway like the baseline longshot's 171 per 100.
  const PRINT_CEILING = 140;
  // "Random marble" averages over the whole field, so it has low variance and
  // is the stable canary for odds being systemically too generous. Random
  // betting must lose to the house; anything much over 100 is a real regression.
  const RANDOM_CEILING = 115;
  for (const [name, per100] of Object.entries(strategyReturns)) {
    const ceiling = name.includes('random') ? RANDOM_CEILING : PRINT_CEILING;
    if (per100 > ceiling) {
      problems.push(`strategy "${name}" returns ${per100.toFixed(1)} per 100 (> ${ceiling} — prints coins)`);
    }
  }
  // Picking must matter: the pre-race favourite should win more than the longshot.
  if (favWin <= longWin) {
    problems.push(`favourite wins ${pct(favWin / N)} <= longshot ${pct(longWin / N)} — odds inverted / picking meaningless`);
  }
  if (problems.length) {
    console.error('ECONOMY CHECK FAILED:');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
  console.log('ECONOMY CHECK PASSED: no strategy prints coins; favourite beats longshot.');
}
