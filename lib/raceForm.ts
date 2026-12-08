/**
 * Per-race "form" + honest odds — the single source of truth shared by the
 * game (state/gameStore.ts) and the simulator (scripts/simulate-races.ts) so
 * the two can never drift (the audit flagged that they had).
 *
 * The idea ("make odds real"):
 *   1. Each race, every marble gets a `form` in [FORM_MIN, FORM_MIN+FORM_SPREAD]
 *      centered on ~1.0, on top of its base stats. This is the per-race variance
 *      that makes one race's favourite different from the next.
 *   2. form × base-strength → a per-marble `power`. We hand the engine a `bias`
 *      derived from power (centered on 0 across the field, so the net nudge is
 *      ~zero and race PACING is preserved — only the finishing ORDER shifts).
 *   3. Odds are computed from the SAME power, so the implied probability tracks
 *      the real win rate the physics produces. That's what stops the longshot
 *      from printing money.
 *
 * ODDS_EXPONENT and the engine's FORM_ASSIST are tuned together with
 * `npm run simulate` so the three betting strategies all return ~90-95 per 100
 * and the win-rate spread is real (chi-square > 14).
 */

export interface FormMarble {
  id: string;
  stats: { speed: number; power: number; bounce: number; luck: number };
}

// form ∈ [0.8, 1.2] — enough per-race variance to create a real favourite/
// longshot without overpowering the race.
export const FORM_MIN = 0.8;
export const FORM_SPREAD = 0.4;

// How much a marble's PERMANENT base stats tilt its win rate vs the per-race
// form. 1 = stats fully drive a fixed pecking order (strongest ~17%, weakest
// ~6% — a doomed longshot); 0 = stats ignored, every marble even over time.
// 0.3 keeps stats a mild, learnable edge (~14% vs ~11%) while every marble
// stays viable across a session, so no player's favourite is hopeless — the
// per-race form is the real driver. Tuned via npm run simulate (FAIRNESS).
export const STAT_WEIGHT = 0.3;

// Course affinity. Each course designates a favoured marble (CourseData.
// favoredMarbleId — e.g. bumper/pendulum courses favour the power marbles,
// peg-storm favours Lucky, trampoline favours the bounce marble). On its own
// course that marble's power is multiplied by this, so it becomes the clear
// favourite — and because power drives BOTH the physics nudge and the odds, the
// favourite genuinely wins more AND is priced honestly. The favoured marble
// rotates across courses, so every marble is a specialist somewhere → all stay
// viable over a full rotation (fairness) while each individual race has a
// learnable, strategic favourite. Per-race form still applies on top, so upsets
// still happen. Tuned via `npm run simulate` (FAIRNESS + favourite win rate).
export const COURSE_AFFINITY = 1.4;

// Odds model: win probability ∝ power^k. The engine nudge is a linear force,
// but race dynamics AMPLIFY a small edge, so the real win rate is CONVEX in
// power. With COURSE_AFFINITY always boosting a favourite, that boost already
// concentrates power, so the honest exponent is lower than the pre-affinity 3.8
// — the simulator measures ~2.87. Too HIGH an exponent over-taxes the favourite
// and over-prices the rest (random betting then prints). The simulator prints
// the implied exponent each run; keep this equal to it.
export const ODDS_EXPONENT = 2.9;

// Odds clamps (decimal odds = total return multiple). The MAX is deliberately
// tight: the middle of the field is a scrum (6 marbles all winning ~10-13%),
// and a power-law odds model over-prices those mid/longshot marbles. Capping
// the high end stops random/longshot betting from printing coins while leaving
// the genuine favourite's (low) odds untouched. Tuned via npm run simulate.
export const ODDS_MIN = 1.5;
export const ODDS_MAX = 9;

/** Base stat-strength, same weighting the game has always used. */
export function baseStrength(m: FormMarble): number {
  return m.stats.speed * 2.5 + m.stats.luck * 2 + m.stats.power + m.stats.bounce;
}

export interface RaceForm {
  form: Record<string, number>; // per-marble form multiplier (~0.8-1.2)
  bias: Record<string, number>; // per-marble physics nudge, centered on 0
  odds: Record<string, number>; // decimal odds (total return multiple)
}

/**
 * Compute form, engine bias, and honest odds for one race.
 * @param marbles the marbles racing this round
 * @param opts.standings optional season W/L to tilt form slightly (hot streaks)
 * @param opts.edge house edge (0..1); default 0.10
 * @param opts.favoredMarbleId the course's designated favourite — gets COURSE_AFFINITY
 * @param opts.rng injectable RNG for deterministic tests (defaults to Math.random)
 */
export function computeRaceForm(
  marbles: FormMarble[],
  opts?: {
    standings?: Record<string, { wins: number; losses: number }>;
    edge?: number;
    favoredMarbleId?: string;
    rng?: () => number;
  },
): RaceForm {
  const rng = opts?.rng ?? Math.random;
  const form: Record<string, number> = {};
  const power: Record<string, number> = {};

  // Flatten the permanent stat spread toward the field average by STAT_WEIGHT,
  // so stats are a mild edge rather than a fixed pecking order (see STAT_WEIGHT).
  const avgBase =
    marbles.reduce((s, m) => s + baseStrength(m), 0) / Math.max(1, marbles.length);
  for (const m of marbles) {
    const f = FORM_MIN + rng() * FORM_SPREAD;
    form[m.id] = f;
    let perf = 1;
    const rec = opts?.standings?.[m.id];
    if (rec && rec.wins + rec.losses > 0) {
      const wr = rec.wins / (rec.wins + rec.losses);
      perf = 0.85 + wr * 0.3; // 0.85x..1.15x on season record
    }
    const flatBase = avgBase + (baseStrength(m) - avgBase) * STAT_WEIGHT;
    const aff = opts?.favoredMarbleId === m.id ? COURSE_AFFINITY : 1;
    power[m.id] = flatBase * f * perf * aff;
  }

  const vals = Object.values(power);
  const avg = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);

  // Engine bias: how far above/below the field this marble's power is. Centered
  // on 0 so the field's total nudge is ~zero → pacing preserved.
  const bias: Record<string, number> = {};
  for (const m of marbles) bias[m.id] = avg > 0 ? power[m.id] / avg - 1 : 0;

  // Honest odds: implied win prob ∝ power^ODDS_EXPONENT (convex, matching how
  // race dynamics amplify a form edge), so odds track the real win rate.
  const edge = opts?.edge ?? 0.1;
  const mult = Math.max(0, Math.min(1, 1 - edge));
  const pk: Record<string, number> = {};
  let sum = 0;
  for (const m of marbles) {
    pk[m.id] = power[m.id] ** ODDS_EXPONENT;
    sum += pk[m.id];
  }
  const odds: Record<string, number> = {};
  for (const m of marbles) {
    const prob = sum > 0 ? pk[m.id] / sum : 1 / marbles.length;
    odds[m.id] = Math.round(Math.max(ODDS_MIN, Math.min(ODDS_MAX, mult / prob)) * 10) / 10;
  }

  return { form, bias, odds };
}
