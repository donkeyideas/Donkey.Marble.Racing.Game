/**
 * GA4 analytics via the Measurement Protocol (HTTP) — NOT the Firebase Web SDK.
 *
 * Why: the Web SDK's `firebase/analytics` only works in a browser — on React
 * Native `isSupported()` is false, so the previous implementation's
 * `getFbAnalytics()` always returned null and every event was silently dropped.
 * The Measurement Protocol is a plain HTTPS endpoint (no native pods, no
 * browser), which fits this app's web-SDK-only Firebase setup, and events land
 * in the SAME GA4 property as the iOS/Android data streams.
 *
 * SETUP (one-time): create a Measurement Protocol API secret for each app data
 * stream — GA4 Admin -> Data streams -> <app stream> -> Measurement Protocol
 * API secrets -> Create — and paste the values into MP_API_SECRET below. With
 * no secret set, every function is a safe no-op (nothing sends, nothing throws).
 *
 * Verify: GA4 -> Admin -> DebugView (events tagged debug_mode), or Realtime.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { FIREBASE_APP_ID } from './firebase';

// ── PASTE YOUR MEASUREMENT PROTOCOL API SECRETS HERE ────────────────────────
// GA4 Admin -> Data streams -> select the app stream -> Measurement Protocol
// API secrets -> Create. One per platform (iOS and Android are separate
// streams). These are client-embedded ingestion keys: low sensitivity and
// rotatable in the console at any time.
const MP_API_SECRET: Record<string, string> = {
  ios: '',
  android: '',
};
// ────────────────────────────────────────────────────────────────────────────

const MP_ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const INSTANCE_ID_KEY = 'dmr-ga-instance-id';

let _instanceId: string | null = null;
// One GA4 session id per app foreground; refreshed by startAnalyticsSession().
let _sessionId = String(Date.now());
let _enabled = true;
// User properties persist across events in the same request (GA4 user_properties).
const _userProps: Record<string, { value: string }> = {};

/** 32-char lowercase hex (valid GA4 app_instance_id shape). */
function hex32(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += ((Math.random() * 16) | 0).toString(16);
  return s;
}

async function getInstanceId(): Promise<string> {
  if (_instanceId) return _instanceId;
  try {
    let id = await AsyncStorage.getItem(INSTANCE_ID_KEY);
    if (!id) {
      id = hex32();
      await AsyncStorage.setItem(INSTANCE_ID_KEY, id);
    }
    _instanceId = id;
    return id;
  } catch {
    _instanceId = hex32();
    return _instanceId;
  }
}

function apiSecret(): string | null {
  return MP_API_SECRET[Platform.OS] || null;
}

/** Opt-out hook (e.g. a privacy toggle). When off, nothing is sent. */
export function setAnalyticsEnabled(on: boolean): void {
  _enabled = on;
}

/** Begin a new GA4 session — call when the app comes to the foreground. */
export function startAnalyticsSession(): void {
  _sessionId = String(Date.now());
}

/** Core transport: fire-and-forget one GA4 event via the Measurement Protocol. */
async function send(name: string, params: Record<string, any> = {}): Promise<void> {
  try {
    if (!_enabled) return;
    const secret = apiSecret();
    if (!secret || !FIREBASE_APP_ID) return; // not configured yet -> no-op
    const aid = await getInstanceId();
    const body: Record<string, any> = {
      app_instance_id: aid,
      events: [
        {
          name,
          params: {
            // GA4 needs these two for events to populate standard reports.
            session_id: _sessionId,
            engagement_time_msec: 100,
            app_version: Constants.expoConfig?.version ?? '0',
            ...params,
          },
        },
      ],
    };
    if (Object.keys(_userProps).length > 0) body.user_properties = _userProps;
    const url =
      `${MP_ENDPOINT}?firebase_app_id=${encodeURIComponent(FIREBASE_APP_ID)}` +
      `&api_secret=${encodeURIComponent(secret)}`;
    await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    // Analytics must never affect gameplay.
  }
}

// ── Events ──────────────────────────────────────────────────────────────────

/** App foregrounded. Call alongside startAnalyticsSession(). */
export async function logAppOpen(): Promise<void> {
  await send('app_open');
}

export async function logScreenView(screenName: string): Promise<void> {
  await send('screen_view', { screen_name: screenName, screen_class: screenName });
}

export async function logRaceComplete(data: {
  courseId: string;
  gameMode: string;
  won: boolean;
  betAmount: number;
  payout: number;
  placement: number;
}): Promise<void> {
  await send('race_complete', {
    course_id: data.courseId,
    game_mode: data.gameMode,
    won: data.won ? 1 : 0,
    bet_amount: data.betAmount,
    payout: data.payout,
    placement: data.placement,
  });
}

export async function logBetPlaced(data: {
  amount: number;
  marbleId: string;
  courseId: string;
}): Promise<void> {
  await send('bet_placed', {
    amount: data.amount,
    marble_id: data.marbleId,
    course_id: data.courseId,
  });
}

/** GA4 recommended `purchase` event — powers revenue reports. */
export async function logPurchase(data: {
  productId: string;
  priceUsd: number;
  coinsGranted: number;
}): Promise<void> {
  await send('purchase', {
    currency: 'USD',
    value: data.priceUsd,
    coins_granted: data.coinsGranted,
    items: [{ item_id: data.productId, quantity: 1 }],
  });
}

export async function logSeasonStart(seasonNumber: number, mode: string): Promise<void> {
  await send('season_start', { season_number: seasonNumber, mode });
}

/** Accumulate GA4 user properties (attached to every subsequent event). */
export function setUserProperties(data: {
  passLevel?: number;
  totalRaces?: number;
  totalSpent?: number;
}): void {
  if (data.passLevel != null) _userProps.pass_level = { value: String(data.passLevel) };
  if (data.totalRaces != null) _userProps.total_races = { value: String(data.totalRaces) };
  if (data.totalSpent != null) _userProps.total_spent = { value: String(data.totalSpent) };
}
