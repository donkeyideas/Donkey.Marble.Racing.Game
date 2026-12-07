/**
 * Ad consent + iOS App Tracking Transparency (ATT) — must run BEFORE any ad is
 * requested.
 *
 * Why this exists: ads were served non-personalized only (low fill / low eCPM)
 * and, in GDPR regions, could be blocked entirely — because nothing ran the
 * UMP (Google User Messaging Platform) consent flow or the iOS ATT prompt.
 *
 * Flow:
 *   1. iOS: request ATT (so a consenting user's IDFA is available — without it
 *      iOS 14.5+ can't serve personalized ads at all).
 *   2. UMP: gatherConsent() refreshes consent info and shows the Google consent
 *      form if the region requires one. Returns `canRequestAds`.
 *
 * With UMP in place we DON'T force `requestNonPersonalizedAdsOnly` — Google
 * reads the stored consent string and serves personalized ads to consenting
 * users automatically. `nonPersonalized()` only returns true when the user
 * actually declined, as a belt-and-suspenders signal for the ad request.
 *
 * Console setup required (one-time): AdMob -> Privacy & messaging -> create &
 * publish a GDPR consent message (and an ATT message) for the app. Without a
 * published message the form simply never shows (canRequestAds stays true in
 * non-GDPR regions), so this is safe to ship before the console is configured.
 */
import { Platform } from 'react-native';
import { AdsConsent } from 'react-native-google-mobile-ads';

let _initialized = false;
let _canRequestAds = true; // optimistic default (non-GDPR regions need no form)
let _nonPersonalized = false;

/** Whether ads may be requested at all (false only if consent is required and not yet given). */
export function canRequestAds(): boolean {
  return _canRequestAds;
}

/** Whether the next ad request should be non-personalized (user declined tracking). */
export function nonPersonalized(): boolean {
  return _nonPersonalized;
}

async function requestATT(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    // Dynamic import so a missing native module (e.g. headless/test) never throws.
    const tt = require('expo-tracking-transparency');
    const current = await tt.getTrackingPermissionsAsync();
    // Only prompt if the OS hasn't recorded a decision yet.
    const status =
      current?.status === 'undetermined'
        ? (await tt.requestTrackingPermissionsAsync())?.status
        : current?.status;
    _nonPersonalized = status !== 'granted';
  } catch {
    // ATT unavailable -> leave _nonPersonalized at its default (false).
  }
}

/**
 * Run ATT + UMP once. Idempotent and never throws. Returns whether ads may be
 * requested. Call at app boot before initRewardedAds()/loadRewardedAd().
 */
export async function ensureAdConsent(): Promise<boolean> {
  if (_initialized) return _canRequestAds;
  _initialized = true;
  try {
    await requestATT();
    const info = await AdsConsent.gatherConsent();
    _canRequestAds = info?.canRequestAds ?? true;
    // If the user denied ATT on iOS, keep requests non-personalized even when
    // GDPR consent itself wasn't required.
    try {
      const choices = await AdsConsent.getUserChoices();
      if (choices && choices.selectPersonalisedAds === false) _nonPersonalized = true;
    } catch {
      /* getUserChoices only meaningful when a TCF form ran; ignore otherwise */
    }
  } catch {
    // UMP failure must not block ads in non-consent regions.
    _canRequestAds = true;
  }
  return _canRequestAds;
}
