import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  Linking,
  Alert,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Fonts, BorderRadius, Spacing } from '../theme';
import BackButton from '../components/BackButton';
import { useGameStore, GameSettings } from '../state/gameStore';
import { setAudioEnabled } from '../utils/audioManager';
import { scheduleIfAlreadyPermitted } from '../utils/eventNotifications';
import { signInWithGoogle, signInWithApple, signOut, getLastGoogleSignInError, deleteAccount } from '../lib/firebase-auth';
import { api } from '../lib/api';
import { resetAccountLocally } from '../lib/accountReset';

/* POST a server-side account-deletion request.
 *
 * Per GDPR/App Store policy, "delete my data" must also wipe server-side
 * records — the previous flow only cleared local AsyncStorage, leaving
 * the player's coins, race history, purchases, etc. on the backend. The
 * server endpoint cascade-deletes everything tied to the player (see
 * apps/dashboard/.../account/delete/route.ts). Failures are swallowed
 * so the local clear still proceeds when the server is offline — the
 * user's intent ("get me out of here") matters more than perfect
 * server-side cleanup, and a re-login on the same device would re-link
 * an orphan account that ops can clean up later. */
async function deleteServerAccount(): Promise<void> {
  try {
    await api.post('/account/delete', {});
  } catch {
    // Best-effort — local delete proceeds regardless.
  }
}

/* Toggle-row definitions, grouped to mirror Screen 23 of the mock.
 * `key` maps 1:1 onto the GameSettings store object. */
type ToggleDef = { key: keyof GameSettings; label: string; desc?: string };

const NOTIFICATION_TOGGLES: ToggleDef[] = [
  { key: 'raceReminders', label: 'Race Reminders', desc: 'Get notified before races start' },
  { key: 'primeTimeAlerts', label: 'Prime Time Alert', desc: 'Never miss the 8 PM main event' },
  { key: 'nightCapAlerts', label: 'Night Cap Reminder', desc: 'Alert for the 10 PM high-roller slot' },
  { key: 'dailyBonusReminder', label: 'Daily Bonus Reminder', desc: "Don't forget your daily login coins" },
];

const PREFERENCE_TOGGLES: ToggleDef[] = [
  { key: 'sound', label: 'Sound Effects' },
  { key: 'vibration', label: 'Vibration' },
  { key: 'cameraShake', label: 'Camera Shake', desc: 'Shake during collisions' },
];

const LEGAL_PAGES = [
  {
    label: 'Privacy Policy',
    sub: 'How we collect, use, and protect your data',
    page: 'privacy',
  },
  {
    label: 'Terms of Service',
    sub: 'Rules governing use of the app',
    page: 'terms',
  },
  {
    label: 'Responsible Gaming',
    sub: 'Our commitment to safe gameplay',
    page: 'responsible-gaming',
  },
  {
    label: 'Support & FAQ',
    sub: 'Get help, report bugs, contact us',
    page: 'support',
  },
];

export default function SettingsScreen() {
  const router = useRouter();
  const playerName = useGameStore((s) => s.playerName);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const firebaseUid = useGameStore((s) => s.firebaseUid);
  const firebaseDisplayName = useGameStore((s) => s.firebaseDisplayName);
  const firebaseEmail = useGameStore((s) => s.firebaseEmail);
  const setFirebaseUser = useGameStore((s) => s.setFirebaseUser);
  const settings = useGameStore((s) => s.settings);
  const setSetting = useGameStore((s) => s.setSetting);
  const [deleting, setDeleting] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(playerName || '');
  const [signingIn, setSigningIn] = useState(false);

  const isSignedIn = !!firebaseUid;

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      const user = await signInWithGoogle();
      if (user) {
        setFirebaseUser({
          uid: user.uid,
          displayName: user.displayName,
          photoURL: user.photoURL,
          email: user.email,
        });
      } else {
        /* signInWithGoogle returns null AND records the actual reason in
         * getLastGoogleSignInError. Show it so Android SHA-1 / OAuth-
         * client / Play-Services failures are debuggable instead of
         * presenting a useless "please try again" generic. */
        const reason = getLastGoogleSignInError();
        Alert.alert(
          'Sign-In Failed',
          reason
            ? `Couldn't complete sign-in.\n\n${reason}`
            : 'Could not sign in with Google. Please try again.',
        );
      }
    } catch (err: any) {
      Alert.alert('Sign-In Failed', err?.message ?? 'Could not sign in with Google. Please try again.');
    }
    setSigningIn(false);
  };

  const handleAppleSignIn = async () => {
    setSigningIn(true);
    try {
      const user = await signInWithApple();
      if (user) {
        setFirebaseUser({
          uid: user.uid,
          displayName: user.displayName,
          photoURL: user.photoURL,
          email: user.email,
        });
      }
    } catch {
      Alert.alert('Sign-In Failed', 'Could not sign in with Apple. Please try again.');
    }
    setSigningIn(false);
  };

  const handleSignOut = async () => {
    Alert.alert('Sign Out', 'You will be signed out of your account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        onPress: async () => {
          await signOut();
          setFirebaseUser(null);
        },
      },
    ]);
  };

  const handleNameSave = () => {
    const trimmed = nameInput.trim();
    if (trimmed.length >= 2 && trimmed.length <= 16) {
      setPlayerName(trimmed);
      setEditingName(false);
    } else {
      Alert.alert('Invalid Name', 'Name must be 2-16 characters.');
    }
  };

  const handleDeleteAccount = () => {
    /* Three-step delete confirmation.
     *
     * 1) First alert explains what will be deleted.
     * 2) Second alert: "Are you sure?" — last chance to bail.
     * 3) Third alert: "Are you absolutely sure?" — final hard-warning
     *    before the irreversible action fires.
     *
     * Why three: this action wipes server-side AND local data AND deletes
     * the Firebase auth account. There is NO recovery path. App Store
     * guideline 5.1.1(v) requires explicit, clear, multi-step confirmation
     * for irreversible account deletion. */
    Alert.alert(
      'Delete Account',
      'This will permanently delete your account and all data including coins, race history, season progress, and cosmetics.\n\nThis action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you sure?',
              'All your progress will be permanently lost. You will start fresh if you return.',
              [
                { text: 'Keep Account', style: 'cancel' },
                {
                  text: 'Continue',
                  style: 'destructive',
                  onPress: () => {
                    Alert.alert(
                      'Are you absolutely sure?',
                      'This is your final warning. Deleting your account will:\n\n• Erase all server-side data\n• Sign you out of Google/Apple\n• Cancel any active subscriptions linked to this account\n\nThere is NO way to recover your data after this point.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Yes, Delete Everything',
                          style: 'destructive',
                          onPress: async () => {
                            setDeleting(true);
                            /* Track non-fatal failures so we can surface
                             * them at the end without trapping the user
                             * mid-flow. Previous versions silently
                             * swallowed Firebase errors, which is how
                             * "delete" stopped actually deleting. */
                            const warnings: string[] = [];

                            // 1. Server delete FIRST while the auth token
                            //    is still valid. Firebase user delete
                            //    below invalidates the token.
                            try {
                              await deleteServerAccount();
                            } catch (err) {
                              console.warn('[delete-account] server delete failed', err);
                              warnings.push('server data');
                            }

                            // 2. Firebase: delete the auth user, then sign
                            //    out. Log failures — don't bail.
                            if (firebaseUid) {
                              try {
                                await deleteAccount();
                              } catch (err) {
                                console.warn('[delete-account] firebase delete failed', err);
                                warnings.push('cloud identity');
                              }
                              try {
                                await signOut();
                              } catch (err) {
                                console.warn('[delete-account] firebase signOut failed', err);
                              }
                              setFirebaseUser(null);
                            }

                            // 3. Wipe ALL local persistence + reset the
                            //    in-memory Zustand store. Shared helper
                            //    is also called from lib/sync.ts when
                            //    the server signals the account was
                            //    deleted remotely (admin action /
                            //    sibling device), so both delete paths
                            //    leave the device in the same
                            //    "fresh-install" shape.
                            try {
                              await resetAccountLocally();
                            } catch (err) {
                              console.warn('[delete-account] resetAccountLocally failed', err);
                            }

                            setDeleting(false);
                            if (warnings.length > 0) {
                              Alert.alert(
                                'Account Deleted (with warnings)',
                                `Your local data was cleared, but the following may not have been fully removed and may need ops cleanup: ${warnings.join(', ')}.`,
                              );
                            }
                            router.replace('/');
                          },
                        },
                      ],
                    );
                  },
                },
              ],
            );
          },
        },
      ],
    );
  };

  /* Renders one toggle row. The mock styles Sound / Camera Shake / etc.
   * as a label (+ optional description) with a track switch on the right. */
  const renderToggle = ({ key, label, desc }: ToggleDef, idx: number, arr: ToggleDef[]) => (
    <View
      key={key}
      style={[styles.toggleRow, idx === arr.length - 1 && styles.toggleRowLast]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.linkLabel}>{label}</Text>
        {desc ? <Text style={styles.linkSub}>{desc}</Text> : null}
      </View>
      <Switch
        value={settings[key]}
        onValueChange={(v) => {
          setSetting(key, v);
          // Sound effects mute applies immediately via the audio manager.
          if (key === 'sound') setAudioEnabled(v);
          // Notification toggles apply immediately: clear what's scheduled
          // and re-schedule only the reminders still switched on. Silent —
          // never triggers the OS permission prompt from Settings.
          if (key === 'raceReminders' || key === 'primeTimeAlerts' || key === 'dailyBonusReminder') {
            scheduleIfAlreadyPermitted({ ...settings, [key]: v }).catch(() => {});
          }
        }}
        trackColor={{ false: 'rgba(255,255,255,0.15)', true: '#2ecc71' }}
        thumbColor="#ffffff"
        ios_backgroundColor="rgba(255,255,255,0.15)"
      />
    </View>
  );

  return (
    <LinearGradient colors={['#1d56d4', '#0a3a96']} style={styles.fill}>
      <SafeAreaView style={styles.fill}>
        <ScrollView
          style={styles.fill}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <BackButton onPress={() => router.back()} />
            <Text style={styles.headerTitle}>SETTINGS</Text>
            <View style={{ width: 60 }} />
          </View>

          {/* Account Section */}
          <Text style={styles.sectionTitle}>ACCOUNT</Text>

          <View style={styles.card}>
            {editingName ? (
              <View style={styles.accountRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarLetter}>
                    {nameInput ? nameInput[0].toUpperCase() : 'P'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <TextInput
                    value={nameInput}
                    onChangeText={setNameInput}
                    maxLength={16}
                    autoFocus
                    style={styles.nameInput}
                    placeholderTextColor="rgba(255,255,255,0.25)"
                    placeholder="Enter name..."
                    onSubmitEditing={handleNameSave}
                    returnKeyType="done"
                  />
                  <View style={styles.nameActions}>
                    <Pressable onPress={handleNameSave} style={styles.nameSaveBtn}>
                      <Text style={styles.nameSaveBtnText}>SAVE</Text>
                    </Pressable>
                    <Pressable onPress={() => { setEditingName(false); setNameInput(playerName || ''); }} style={styles.nameCancelBtn}>
                      <Text style={styles.nameCancelBtnText}>CANCEL</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : (
              <Pressable onPress={() => { setNameInput(playerName || ''); setEditingName(true); }}>
                <View style={styles.accountRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarLetter}>
                      {playerName ? playerName[0].toUpperCase() : 'P'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.accountName}>{playerName || 'Player'}</Text>
                    <Text style={styles.accountSub}>Tap to change name</Text>
                  </View>
                  <Text style={styles.linkArrow}>{'\u203A'}</Text>
                </View>
              </Pressable>
            )}
          </View>

          {/* Sign In / Account Link */}
          <Text style={styles.sectionTitle}>ONLINE ACCOUNT</Text>

          {isSignedIn ? (
            <View style={styles.card}>
              <View style={styles.accountRow}>
                <View style={[styles.avatar, { backgroundColor: '#2ecc71' }]}>
                  <Text style={styles.avatarLetter}>{'\u2713'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.accountName}>
                    {firebaseDisplayName || 'Connected'}
                  </Text>
                  <Text style={styles.accountSub}>
                    {firebaseEmail || 'Signed in'}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={handleSignOut}
                style={({ pressed }) => [styles.signOutBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.signOutBtnText}>SIGN OUT</Text>
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <Pressable
                onPress={handleGoogleSignIn}
                disabled={signingIn}
                style={({ pressed }) => [
                  styles.signInBtn,
                  pressed && { opacity: 0.7 },
                  signingIn && { opacity: 0.4 },
                ]}
              >
                <Text style={styles.signInBtnText}>
                  {signingIn ? 'SIGNING IN...' : 'SIGN IN WITH GOOGLE'}
                </Text>
                <Text style={styles.linkSub}>Required for multiplayer tournaments</Text>
              </Pressable>

              {Platform.OS === 'ios' && (
                <Pressable
                  onPress={handleAppleSignIn}
                  disabled={signingIn}
                  style={({ pressed }) => [
                    styles.signInBtn,
                    { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.2)' },
                    pressed && { opacity: 0.7 },
                    signingIn && { opacity: 0.4 },
                  ]}
                >
                  <Text style={styles.signInBtnText}>SIGN IN WITH APPLE</Text>
                  <Text style={styles.linkSub}>Required for multiplayer tournaments</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Notifications — Race Reminders, Prime Time Alert and Daily Bonus
              Reminder drive utils/eventNotifications (see renderToggle).
              Night Cap Reminder has no matching event yet, so it is stored
              but does not schedule anything. */}
          <Text style={styles.sectionTitle}>NOTIFICATIONS</Text>
          <View style={styles.card}>{NOTIFICATION_TOGGLES.map(renderToggle)}</View>

          {/* Preferences — Sound gates utils/audioManager, Vibration gates
              utils/haptics, Camera Shake gates the race-screen shake effect. */}
          <Text style={styles.sectionTitle}>PREFERENCES</Text>
          <View style={styles.card}>{PREFERENCE_TOGGLES.map(renderToggle)}</View>

          {/* Legal & Compliance — in-app pages */}
          <Text style={styles.sectionTitle}>LEGAL</Text>

          {LEGAL_PAGES.map((item) => (
            <Pressable
              key={item.page}
              onPress={() => {
                if (item.page === 'support') {
                  router.push('/support');
                } else {
                  router.push({ pathname: '/legal', params: { page: item.page } });
                }
              }}
              style={({ pressed }) => [styles.linkCard, pressed && { opacity: 0.7 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.linkLabel}>{item.label}</Text>
                <Text style={styles.linkSub}>{item.sub}</Text>
              </View>
              <Text style={styles.linkArrow}>{'\u203A'}</Text>
            </Pressable>
          ))}

          {/* Danger Zone */}
          <Text style={styles.sectionTitle}>ACCOUNT ACTIONS</Text>

          <Pressable
            onPress={handleDeleteAccount}
            disabled={deleting}
            style={({ pressed }) => [
              styles.deleteButton,
              pressed && { opacity: 0.7 },
              deleting && { opacity: 0.4 },
            ]}
          >
            <Text style={styles.deleteButtonText}>
              {deleting ? 'DELETING...' : 'DELETE ACCOUNT & ALL DATA'}
            </Text>
            <Text style={styles.deleteSub}>
              Permanently removes all local data and resets the app
            </Text>
          </Pressable>

          {/* Contact */}
          <Text style={styles.sectionTitle}>CONTACT</Text>

          <Pressable
            onPress={() => Linking.openURL('mailto:info@donkeyideas.com')}
            style={({ pressed }) => [styles.linkCard, pressed && { opacity: 0.7 }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.linkLabel}>Email Support</Text>
              <Text style={styles.linkSub}>info@donkeyideas.com</Text>
            </View>
            <Text style={styles.linkArrow}>{'\u203A'}</Text>
          </Pressable>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>Donkey Marble Racing v1.0.1</Text>
            <Text style={styles.footerText}>{'\u00A9'} {new Date().getFullYear()} Donkey Ideas LLC</Text>
            <Text style={styles.footerDisclaimer}>
              Virtual coins only {'\u2014'} No real money gambling {'\u2014'} Ages 17+
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: { padding: Spacing.lg, paddingBottom: 40 },

  /* Header */
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  headerTitle: {
    fontFamily: Fonts.display,
    fontSize: 22,
    color: Colors.white,
  },

  /* Section title */
  sectionTitle: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Colors.whiteAlpha50,
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 20,
  },

  /* Account card */
  card: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: BorderRadius.md,
    padding: 14,
    marginBottom: 4,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.yellow,
    borderWidth: 2,
    borderColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontFamily: Fonts.display,
    fontSize: 20,
    color: Colors.ink,
    marginTop: -1,
  },
  accountName: {
    fontFamily: Fonts.bodyBold,
    fontSize: 16,
    color: Colors.white,
  },
  accountSub: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.whiteAlpha35,
  },
  nameInput: {
    fontFamily: Fonts.bodyBold,
    fontSize: 16,
    color: Colors.white,
    borderBottomWidth: 2,
    borderBottomColor: Colors.yellow,
    paddingBottom: 4,
    marginBottom: 8,
  },
  nameActions: {
    flexDirection: 'row',
    gap: 8,
  },
  nameSaveBtn: {
    backgroundColor: Colors.yellow,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  nameSaveBtnText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 11,
    color: Colors.ink,
    letterSpacing: 0.5,
  },
  nameCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  nameCancelBtnText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 11,
    color: Colors.whiteAlpha50,
    letterSpacing: 0.5,
  },

  /* Toggle rows (Notifications / Preferences groups) */
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  toggleRowLast: {
    borderBottomWidth: 0,
  },

  /* Link cards */
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: BorderRadius.md,
    padding: 14,
    marginBottom: 8,
    gap: 12,
  },
  linkLabel: {
    fontFamily: Fonts.bodyBold,
    fontSize: 14,
    color: Colors.white,
  },
  linkSub: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.whiteAlpha40,
    marginTop: 2,
  },
  linkArrow: {
    fontFamily: Fonts.display,
    fontSize: 24,
    color: Colors.whiteAlpha35,
  },

  /* Sign in / out */
  signInBtn: {
    backgroundColor: 'rgba(66,133,244,0.15)',
    borderWidth: 2,
    borderColor: 'rgba(66,133,244,0.3)',
    borderRadius: BorderRadius.md,
    padding: 16,
    alignItems: 'center' as const,
  },
  signInBtnText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 13,
    color: Colors.white,
    letterSpacing: 0.5,
  },
  signOutBtn: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center' as const,
  },
  signOutBtnText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 11,
    color: Colors.whiteAlpha50,
    letterSpacing: 0.5,
  },

  /* Delete button */
  deleteButton: {
    backgroundColor: 'rgba(231,76,60,0.12)',
    borderWidth: 2,
    borderColor: 'rgba(231,76,60,0.3)',
    borderRadius: BorderRadius.md,
    padding: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  deleteButtonText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 13,
    color: Colors.red,
    letterSpacing: 0.5,
  },
  deleteSub: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: 'rgba(231,76,60,0.6)',
    marginTop: 4,
  },

  /* Footer */
  footer: {
    alignItems: 'center',
    marginTop: 30,
    gap: 4,
  },
  footerText: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.whiteAlpha25,
  },
  footerDisclaimer: {
    fontFamily: Fonts.body,
    fontSize: 10,
    color: Colors.whiteAlpha25,
    marginTop: 4,
    textAlign: 'center',
  },
});
