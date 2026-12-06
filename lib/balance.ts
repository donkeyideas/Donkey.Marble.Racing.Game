/**
 * Authoritative coin balance helpers.
 *
 * Two facts about the server drive this file:
 *
 *  1. When the server recognises a key it has already processed (a retry of
 *     the same request, or a "natural key" such as one daily bonus per day,
 *     one reconciliation per player, one entry per tournament), it does NOT
 *     apply the action again. It answers `replayed: true` (economy) or
 *     `duplicate: true` (race sync) and returns the balance stored on the
 *     ORIGINAL ledger row. That number is a historical snapshot, taken
 *     whenever the first request was processed. It can be months old.
 *
 *  2. GET /auth/me always returns the player's current balance.
 *
 * The app used to copy the snapshot from (1) straight into the coin display.
 * The worst case was the launch-time balance reconciliation: after a player
 * had been reconciled once, every later launch got `replayed: true` and reset
 * the displayed coins to whatever the balance was on the day of that first
 * reconciliation. Players saw coins they did not have, the server then
 * rejected their bets with 402 "Insufficient balance", and real winnings
 * appeared to vanish on the next server response.
 *
 * Rule enforced by the callers of this module: a replayed/duplicate response
 * never supplies a balance. The current balance is fetched instead.
 *
 * This module only imports ./api so every other sync module can use it
 * without creating an import cycle.
 */
import { api } from './api';

interface MeResponse {
  player?: { coins?: number };
}

/**
 * The player's current balance according to the server, or null when it
 * cannot be fetched right now (offline, signed out, server error). Never
 * throws.
 */
export async function fetchAuthoritativeBalance(): Promise<number | null> {
  try {
    const res = await api.get<MeResponse>('/auth/me');
    const balance = res?.player?.coins;
    return typeof balance === 'number' && Number.isFinite(balance) ? balance : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Coin-write tracking                                                */
/*                                                                     */
/*  A balance the server returned is only safe to adopt if no coin     */
/*  write started or finished between the moment that request was      */
/*  sent and the moment its answer is applied. Otherwise the answer    */
/*  may describe the balance from before a bet or payout that has      */
/*  since landed, and adopting it would visibly undo that bet/payout   */
/*  until the next sync.                                               */
/*                                                                     */
/*  Every module that POSTs something which can move coins brackets    */
/*  the request with beginCoinWrite()/endCoinWrite(). Readers capture   */
/*  coinWriteEpoch() before their request and compare afterwards.       */
/* ------------------------------------------------------------------ */

let writesInFlight = 0;
let writeEpoch = 0;

export function beginCoinWrite(): void {
  writesInFlight++;
  writeEpoch++;
}

export function endCoinWrite(): void {
  writesInFlight = Math.max(0, writesInFlight - 1);
  writeEpoch++;
}

/** Number of coin-moving requests currently awaiting a server answer. */
export function coinWritesInFlight(): number {
  return writesInFlight;
}

/** Changes every time a coin-moving request starts or finishes. */
export function coinWriteEpoch(): number {
  return writeEpoch;
}
