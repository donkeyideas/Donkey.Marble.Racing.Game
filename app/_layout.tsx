import { useEffect } from 'react';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts, LilitaOne_400Regular } from '@expo-google-fonts/lilita-one';
import {
  Fredoka_400Regular,
  Fredoka_500Medium,
  Fredoka_600SemiBold,
  Fredoka_700Bold,
} from '@expo-google-fonts/fredoka';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StyleSheet } from 'react-native';
import { scheduleIfAlreadyPermitted } from '../utils/eventNotifications';
import { loadCachedConfig, fetchRemoteConfig, isRewardedAdsEnabled } from '../lib/remoteConfig';
import { fetchAllLiveOps } from '../lib/liveOps';
import { onAuthStateChanged, configureGoogleSignIn } from '../lib/firebase-auth';
import { registerForPushNotifications, unregisterPushNotifications } from '../lib/pushRegistration';
import { initSessionTracker, startSession, endSession } from '../lib/sessionTracker';
import { startAnalyticsSession, logAppOpen, logScreenView } from '../lib/analytics';
import { flushEconomyQueue, clearEconomyQueue } from '../lib/syncQueue';
import { flushRaceSyncQueue, clearRaceSyncQueue } from '../lib/raceSyncQueue';
import { reconcileLocalBalanceOnce } from '../lib/balanceReconcile';
import { useGameStore } from '../state/gameStore';
import { GameModalHost } from '../components/GameModal';
import { useStableWindowDimensions } from '../utils/useStableDimensions';
import { initRewardedAds, loadRewardedAd } from '../utils/rewardedAds';
import { ensureAdConsent } from '../lib/adConsent';
import { onReconnect } from '../lib/networkStatus';
import OfflineBanner from '../components/OfflineBanner';
import { initRapierEngine } from '../engine/createEngine';
import { useRapier } from '../engine/engineConfig';
import { ensurePerfTierLoaded } from '../utils/perfTier';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    LilitaOne_400Regular,
    Fredoka_400Regular,
    Fredoka_500Medium,
    Fredoka_600SemiBold,
    Fredoka_700Bold,
  });

  // Android cold-start fix: on the first launch after an app update the JS
  // bundle can evaluate before the activity window is fully measured, so
  // `Dimensions.get('window')` returns stale values and any module that
  // captures them at import time (e.g. RaceCanvas's render SCALE) is sized
  // wrong — the whole app looks "zoomed in" until the next launch. We hold
  // back the navigator until the window size has settled so route screen
  // modules are imported (and their module-level Dimensions reads run) only
  // once the correct size is available.
  const dimensionsStable = useStableWindowDimensions();
  const ready = fontsLoaded && dimensionsStable;

  // GA4 screen_view on every route change (no-op until analytics configured).
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) logScreenView(pathname);
  }, [pathname]);

  useEffect(() => {
    // Perf tier detection — runs in parallel with the rest of cold-start
    // so the first race after launch picks up the right substep/telemetry
    // budget. Cached after first run, so subsequent launches are O(1).
    ensurePerfTierLoaded().catch(() => {});

    // Load cached remote config immediately, then fetch fresh in background.
    // We chain the Rapier-init check inside the same .then so the engine
    // flag (`feature_rapier_engine`) is read AFTER cached config lands —
    // this avoids racing the fetch and missing a server-side flip.
    loadCachedConfig()
      .then(() => {
        if (useRapier()) {
          initRapierEngine().catch((err) => {
            if (__DEV__) console.warn('[rapier] init failed, falling back to Matter.js:', err);
          });
        }
        return fetchRemoteConfig();
      })
      .catch(() => {});
    // Fetch live ops data (announcements, promos, messages, A/B tests)
    fetchAllLiveOps().catch(() => {});

    // Configure Google Sign-In (webClientId from Firebase Console)
    configureGoogleSignIn('791385622060-goted95ii4ea0emlb046qeni65icb8a1.apps.googleusercontent.com');

    // Sync Firebase auth state → Zustand store, and register/clear push token
    // around sign-in transitions. Registration is gated on having an
    // authenticated session because the /push-token endpoint requires it.
    // The session tracker is initialised once with the current sign-in state
    // and then opens/closes sessions on AppState transitions; we still
    // start/end explicitly on sign-in / sign-out so anonymous time doesn't
    // get attributed to the player.
    // Coin sync (queues + reconciliation) runs on EVERY app launch,
    // independent of Firebase auth state. The mobile API token used by
    // applyEconomyAction is a device-bound session token (set during
    // splash via registerOrLogin), not the Firebase user — gating these
    // behind a Firebase sign-in meant anonymous users never reconciled
    // and their phone-vs-admin coin drift never closed. That was the
    // root cause behind the persistent mismatch even after v3 shipped.
    // Drain both queues, then snap local coins to the server's authoritative
    // post-drain balance. Economy queue runs first so race-sync settlements
    // see the latest balance baseline. Both queues silently reconcile —
    // server wins per the offline architecture decision.
    flushEconomyQueue()
      .then((res) => {
        if (res.drained > 0 && typeof res.balance === 'number') {
          useGameStore.setState({ coins: res.balance });
        }
      })
      .catch(() => {});
    flushRaceSyncQueue()
      .then((res) => {
        if (res.drained > 0 && typeof res.balance === 'number') {
          useGameStore.setState({ coins: res.balance });
        }
      })
      .catch(() => {});
    reconcileLocalBalanceOnce().catch(() => {});
    // Purchases charged by the store but never confirmed by our server
    // (connection lost mid-purchase). See lib/pendingPurchases.ts. Applying
    // one writes to the store (coins / pass tier), so wait for the persisted
    // state to load first — otherwise hydration would overwrite the result.
    const retryPurchases = () => {
      useGameStore.getState().retryPendingPurchases().catch(() => {});
    };
    if (useGameStore.persist.hasHydrated()) {
      retryPurchases();
    } else {
      const unsubPurchaseHydration = useGameStore.persist.onFinishHydration(() => {
        unsubPurchaseHydration();
        retryPurchases();
      });
    }

    // (Rapier init now happens after loadCachedConfig above, so the
    // remote-config flag can gate it on first launch.)

    // Reconnect handler: when we go offline -> online (e.g. subway tunnel
    // ends, or wifi reconnects), drain the queues immediately instead of
    // waiting for the next foreground. Without this, a player who placed
    // a bet underground would see "phantom coin" state until they killed
    // and reopened the app.
    const unsubReconnect = onReconnect(() => {
      flushEconomyQueue().catch(() => {});
      flushRaceSyncQueue()
        .then((res) => {
          if (res.drained > 0 && typeof res.balance === 'number') {
            useGameStore.setState({ coins: res.balance });
          }
        })
        .catch(() => {});
      reconcileLocalBalanceOnce().catch(() => {});
      useGameStore.getState().retryPendingPurchases().catch(() => {});
    });

    const unsubAuth = onAuthStateChanged((user) => {
      const { setFirebaseUser } = useGameStore.getState();
      if (user) {
        setFirebaseUser({
          uid: user.uid,
          displayName: user.displayName,
          photoURL: user.photoURL,
          email: user.email,
        });
        registerForPushNotifications().catch(() => {});
        initSessionTracker(true);
        startSession();
        // GA4 product analytics — new session + app_open (no-op until a
        // Measurement Protocol secret is set in lib/analytics.ts).
        startAnalyticsSession();
        logAppOpen();
        // Re-flush opportunistically on Firebase sign-in (e.g., the user
        // signed in mid-session after launch). The launch-time flushes
        // above already handle the cold-start case.
        flushEconomyQueue().catch(() => {});
        flushRaceSyncQueue()
          .then((res) => {
            if (res.drained > 0 && typeof res.balance === 'number') {
              useGameStore.setState({ coins: res.balance });
            }
          })
          .catch(() => {});
        reconcileLocalBalanceOnce().catch(() => {});
      } else {
        setFirebaseUser(null);
        unregisterPushNotifications().catch(() => {});
        endSession();
        // Drop the queues so the next user doesn't inherit the previous
        // user's pending writes.
        clearEconomyQueue().catch(() => {});
        clearRaceSyncQueue().catch(() => {});
      }
    });

    return () => {
      unsubAuth();
      unsubReconnect();
    };
  }, []);

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
      // Re-schedule event notifications if permission already granted (no prompt).
      // Wait for the persisted store first so the player's notification toggles
      // (Settings screen) are read from disk rather than the all-on defaults.
      const scheduleWithPrefs = () => {
        scheduleIfAlreadyPermitted(useGameStore.getState().settings).catch(() => {});
      };
      if (useGameStore.persist.hasHydrated()) {
        scheduleWithPrefs();
      } else {
        const unsubHydration = useGameStore.persist.onFinishHydration(() => {
          unsubHydration();
          scheduleWithPrefs();
        });
      }
      // Initialise Google Mobile Ads once the app frame is stable, then
      // start pre-loading a rewarded ad in the background so the Lobby's
      // "Watch ad for coins" card can show one instantly. Wrapped in
      // try/catch — a missing native module or network failure must never
      // crash the boot path.
      //
      // Only when the feature is switched on (remote flag
      // feature_rewarded_ads, off by default). This used to run on every
      // launch regardless: the SDK was started and an ad requested that no
      // screen could ever show. Besides the wasted startup work, requests
      // that are never shown drag down the AdMob show rate for the ad unit.
      // The Lobby repeats this when it sees the flag, to cover a flag that
      // arrives after this point.
      (async () => {
        try {
          await loadCachedConfig();
          await fetchRemoteConfig();
          if (!isRewardedAdsEnabled()) return;
          // UMP consent + iOS ATT must run before any ad request, else fill is
          // throttled (non-personalized only) or blocked in GDPR regions.
          const consentOk = await ensureAdConsent();
          if (!consentOk) return;
          await initRewardedAds();
          loadRewardedAd();
        } catch {
          // noop — ad init is best-effort.
        }
      })();
    }
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="light" />
      <OfflineBanner />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          contentStyle: { backgroundColor: '#0a3a96' },
        }}
      />
      {/* Themed Alert replacement — consumes showModal() / hideModal() calls. */}
      <GameModalHost />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0a3a96',
  },
});
