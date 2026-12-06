/**
 * Purchases the store has charged for but the game server has not confirmed.
 *
 * The store screen always finishes (consumes) a transaction once the store
 * SDK reports it, so Apple / Google never re-deliver it. That is right for
 * avoiding stuck transactions, but it meant that if the one call to
 * /sync/purchase failed for a temporary reason — no signal, a timeout, a
 * server error — the player had paid and nothing would ever try to credit
 * them again. Their only route was a support ticket.
 *
 * Now a purchase whose server confirmation failed for a RETRIABLE reason is
 * written here with its store token and retried on the next app launch,
 * reconnect, or visit to the store. The server de-duplicates by store order
 * id, so retrying can never grant twice. Purchases the server permanently
 * rejects (4xx other than 401: verification failed, unknown product) are not
 * kept — a retry cannot change that answer.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { syncPurchase } from './sync';

const KEY = 'dmr-pending-purchases-v1';
const MAX_ITEMS = 20;
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

export interface PendingPurchase {
  /** Internal pack id: starter | popular | big | whale | season_pass | season_pass_premium */
  packId: string;
  /** Platform store SKU, exactly as sent to the store. */
  productId: string;
  /** Store-issued token / receipt for server verification. */
  purchaseToken: string;
  addedAt: number;
}

let retryInFlight = false;

async function read(): Promise<PendingPurchase[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function write(items: PendingPurchase[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // best-effort
  }
}

/** True for failures worth retrying later: offline/timeout, signed out, server error. */
export function isRetriablePurchaseFailure(status: number): boolean {
  return status === 0 || status === 401 || (status >= 500 && status < 600);
}

export async function addPendingPurchase(
  p: Omit<PendingPurchase, 'addedAt'>,
): Promise<void> {
  if (!p.purchaseToken || !p.productId) return;
  const items = await read();
  if (items.some((i) => i.purchaseToken === p.purchaseToken)) return;
  items.push({ ...p, addedAt: Date.now() });
  await write(items.slice(-MAX_ITEMS));
}

export async function pendingPurchaseCount(): Promise<number> {
  return (await read()).length;
}

/**
 * Re-send every pending purchase to the server. `onConfirmed` is called for
 * each one the server accepts so the caller can apply the entitlement
 * locally; `duplicate` is true when the server had in fact already credited
 * it (the original call got through but its answer was lost).
 *
 * Returns how many were confirmed. Never throws.
 */
export async function retryPendingPurchases(
  onConfirmed: (p: PendingPurchase, duplicate: boolean) => void | Promise<void>,
): Promise<number> {
  if (retryInFlight) return 0;
  retryInFlight = true;
  try {
    const now = Date.now();
    const items = (await read()).filter((i) => now - i.addedAt < MAX_AGE_MS);
    if (items.length === 0) return 0;

    const done = new Set<string>();
    let confirmed = 0;
    for (const item of items) {
      const res = await syncPurchase({
        productId: item.productId,
        purchaseToken: item.purchaseToken,
      });
      if (res.ok) {
        done.add(item.purchaseToken);
        confirmed++;
        try {
          await onConfirmed(item, res.duplicate);
        } catch {
          // The server has it; a local display hiccup must not re-queue it.
        }
      } else if (!isRetriablePurchaseFailure(res.status)) {
        done.add(item.purchaseToken); // permanent rejection
      } else {
        break; // still offline / server still down — try again later
      }
    }

    // Remove only what this pass finished with; anything added meanwhile stays.
    const latest = await read();
    await write(
      latest.filter((i) => !done.has(i.purchaseToken) && now - i.addedAt < MAX_AGE_MS),
    );
    return confirmed;
  } catch {
    return 0;
  } finally {
    retryInFlight = false;
  }
}
