import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Animated,
  Dimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors, Fonts, MarbleData, MARBLES } from '../theme';
import { useGameStore, GameMode, SeasonMarbleStats, TOURNAMENT_ROUNDS } from '../state/gameStore';
import MarbleDot from '../components/MarbleDot';
import CoinPill from '../components/CoinPill';
import { ALL_COURSES as COURSES } from '../data/courses';
import { getNextAvailableRace } from '../data/seasonSchedule';

const THEME_STAT_MAP: Record<string, keyof SeasonMarbleStats> = {
  meadow: 'speed', volcano: 'power', frozen: 'bounce', cyber: 'luck',
  beach: 'speed', forest: 'speed', desert: 'power', sunset: 'power',
  night: 'luck', candy: 'bounce', ocean: 'bounce', volcanic: 'power',
  neon: 'luck', snow: 'bounce',
};
const STAT_LABELS: Record<keyof SeasonMarbleStats, string> = {
  speed: 'SPD', power: 'PWR', bounce: 'BNC', luck: 'LCK',
};
const STAT_COLORS: Record<keyof SeasonMarbleStats, string> = {
  speed: '#4dabf7', power: '#ff6b6b', bounce: '#69db7c', luck: '#da77f2',
};

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

const CONFETTI_COLORS = ['#ff6b6b', '#4dabf7', '#69db7c', '#ffd43b', '#da77f2', '#ff922b', '#ffffff'];
const CONFETTI_COUNT = 24;

// Convert 1-indexed placement to ordinal string ("1st", "2nd", "21st", "23rd", etc.)
function ordinal(n: number): string {
  if (n <= 0) return '—';
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

// ── Confetti piece ──────────────────────────────────────────────────────────
function ConfettiPiece({ index }: { index: number }) {
  const fallAnim = useRef(new Animated.Value(-30)).current;
  const swayAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;

  const left = Math.random() * SCREEN_WIDTH;
  const size = 6 + Math.random() * 10;
  const color = CONFETTI_COLORS[index % CONFETTI_COLORS.length];
  const delay = Math.random() * 1200;
  const duration = 2500 + Math.random() * 1500;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fallAnim, {
        toValue: SCREEN_HEIGHT + 40,
        duration,
        delay,
        useNativeDriver: true,
      }),
      Animated.loop(
        Animated.sequence([
          Animated.timing(swayAnim, {
            toValue: 20,
            duration: 400 + Math.random() * 300,
            useNativeDriver: true,
          }),
          Animated.timing(swayAnim, {
            toValue: -20,
            duration: 400 + Math.random() * 300,
            useNativeDriver: true,
          }),
        ])
      ),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration,
        delay: delay + duration * 0.6,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  return (
    <Animated.View
      style={[
        styles.confettiPiece,
        {
          left,
          width: size,
          height: size * 0.6,
          backgroundColor: color,
          borderRadius: 2,
          transform: [
            { translateY: fallAnim },
            { translateX: swayAnim },
            { rotate: `${Math.random() * 360}deg` },
          ],
          opacity: opacityAnim,
        },
      ]}
    />
  );
}

// ── Finish row ──────────────────────────────────────────────────────────────
function FinishRow({
  position,
  marble,
  odds,
  isWinner,
  isPlayerPick,
  variant,
  betAmount = 0,
  playerPayout = 0,
}: {
  position: number;
  marble: MarbleData;
  odds: number;
  isWinner: boolean;
  isPlayerPick: boolean;
  variant: 'win' | 'loss';
  betAmount?: number;
  playerPayout?: number;
}) {
  const isWinVariant = variant === 'win';

  const rowHighlight =
    isWinVariant && isWinner
      ? styles.finishRowWinnerWin
      : !isWinVariant && isWinner
      ? styles.finishRowWinnerLoss
      : !isWinVariant && isPlayerPick && !isWinner
      ? styles.finishRowPickLoss
      : undefined;

  const tag = isPlayerPick && isWinner
    ? 'YOUR PICK \u00B7 WINNER'
    : isPlayerPick
      ? 'YOUR PICK'
      : null;

  /* Coin-amount label per row (only when there was a bet):
   *   - Player's pick that won outright (net gain) \u2192 "+net"      (green)
   *   - Player's pick with a partial return (2nd/3rd) \u2192 "+payout back" (muted)
   *   - Player's pick that lost everything \u2192 "-betAmount"      (red)
   *   - Winner (not player's)   \u2192 "+payout missed" muted, so the
   *     player sees the opportunity cost of picking elsewhere
   *   - Other rows              \u2192 blank
   * Quick race / no-bet shows blank everywhere. */
  const hypothetical = Math.round(betAmount * odds);
  let coinLabel: string | null = null;
  let coinTone: 'win' | 'loss' | 'muted' | null = null;
  if (betAmount > 0) {
    if (isPlayerPick) {
      const net = playerPayout - betAmount;
      if (net > 0) {
        coinLabel = `+${net.toLocaleString()}`;
        coinTone = 'win';
      } else if (playerPayout > 0) {
        coinLabel = `+${playerPayout.toLocaleString()} back`;
        coinTone = 'muted';
      } else {
        coinLabel = `-${betAmount.toLocaleString()}`;
        coinTone = 'loss';
      }
    } else if (isWinner) {
      coinLabel = `+${hypothetical.toLocaleString()} missed`;
      coinTone = 'muted';
    }
  }

  return (
    <View style={[styles.finishRow, rowHighlight]}>
      <View style={styles.finishRowTop}>
        <Text
          style={[
            styles.finishPosition,
            isWinVariant ? styles.finishPositionWin : styles.finishPositionLoss,
          ]}
        >
          {position}
        </Text>

        <MarbleDot marble={marble} size={24} />

        <Text
          style={[
            styles.finishName,
            isWinVariant ? styles.finishNameWin : styles.finishNameLoss,
          ]}
          numberOfLines={1}
        >
          {marble.name}
        </Text>

        <View style={{ alignItems: 'flex-end' }}>
          <Text
            style={[
              styles.finishOdds,
              isWinVariant ? styles.finishOddsWin : styles.finishOddsLoss,
            ]}
          >
            {odds.toFixed(1)}x
          </Text>
          {coinLabel && (
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                marginTop: 2,
                color: coinTone === 'win' ? '#22c55e'
                  : coinTone === 'loss' ? '#ef4444'
                  : 'rgba(255,255,255,0.45)',
              }}
            >
              {coinLabel}
            </Text>
          )}
        </View>
      </View>

      {tag && (
        <View style={styles.finishTagRow}>
          <View style={[styles.finishTag, !isWinVariant && !isWinner && styles.finishTagLoss]}>
            <Text style={[styles.finishTagText, !isWinVariant && !isWinner && styles.finishTagTextLoss]}>
              {tag}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ── Stat Growth Card ────────────────────────────────────────────────────────
function StatGrowthCard({ variant }: { variant: 'win' | 'loss' }) {
  const season = useGameStore((s) => s.season);
  const selectedCourseId = useGameStore((s) => s.selectedCourseId);
  const activeMode = useGameStore((s) => s.activeMode);

  if (!season || season.seasonMode !== 'franchise' || !season.seasonMarbleId) return null;
  if (activeMode.type !== 'season' && activeMode.type !== 'playoff') return null;

  const stats = season.seasonStats?.[season.seasonMarbleId];
  if (!stats) return null;

  const course = COURSES.find((c) => c.id === selectedCourseId);
  const primaryStat = course ? THEME_STAT_MAP[course.theme] ?? null : null;
  const isWin = variant === 'win';

  const statKeys: (keyof SeasonMarbleStats)[] = ['speed', 'power', 'bounce', 'luck'];

  return (
    <View style={[isWin ? styles.winCard : styles.lossCard, { marginBottom: 16 }]}>
      <Text style={isWin ? styles.winCardTitle : styles.lossCardTitle}>STAT GROWTH</Text>
      {statKeys.map((key) => {
        const val = stats[key];
        const pct = Math.min((val / 3.0) * 100, 100);
        const isPrimary = key === primaryStat;
        return (
          <View key={key} style={styles.statGrowthRow}>
            <Text style={[styles.statGrowthLabel, isWin ? { color: Colors.ink } : { color: Colors.white }]}>
              {STAT_LABELS[key]}
            </Text>
            <View style={styles.statGrowthTrack}>
              <View style={[styles.statGrowthFill, { width: `${Math.max(2, pct)}%`, backgroundColor: STAT_COLORS[key] }]} />
            </View>
            <Text style={[styles.statGrowthValue, isWin ? { color: Colors.ink } : { color: Colors.white }]}>
              +{val.toFixed(1)}
            </Text>
            {isPrimary && (
              <View style={[styles.statGrowthBoosted, { backgroundColor: STAT_COLORS[key] + '30' }]}>
                <Text style={[styles.statGrowthBoostedText, { color: STAT_COLORS[key] }]}>BOOSTED</Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

// ── Win Screen ──────────────────────────────────────────────────────────────
function getModeDest(mode: GameMode): { primary: string; primaryLabel: string; secondary?: string; secondaryLabel?: string } {
  switch (mode.type) {
    case 'quick_race':
      return { primary: '/courses', primaryLabel: 'RACE AGAIN', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
    case 'season':
      return { primary: '/season', primaryLabel: 'BACK TO SEASON', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
    case 'national_race':
      return { primary: '/national-races', primaryLabel: 'BACK TO EVENTS', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
    case 'tournament':
      return { primary: '/tournament-bracket', primaryLabel: 'VIEW BRACKET', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
    case 'playoff':
      return { primary: '/playoffs', primaryLabel: 'BACK TO PLAYOFFS', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
    case 'multiplayer_tournament':
      return { primary: '/multiplayer-lobby', primaryLabel: 'BACK TO LOBBY', secondary: '/lobby', secondaryLabel: 'MAIN MENU' };
    case 'bet':
    default:
      return { primary: '/lobby', primaryLabel: 'NEXT RACE', secondary: '/lobby', secondaryLabel: 'BACK TO LOBBY' };
  }
}

function WinScreen() {
  const router = useRouter();
  const lastResult = useGameStore((s) => s.lastResult)!;
  const coins = useGameStore((s) => s.coins);
  const resetBet = useGameStore((s) => s.resetBet);
  const activeMode = useGameStore((s) => s.activeMode);
  const odds = useGameStore((s) => s.getOdds());
  const season = useGameStore((s) => s.season);

  const tournaments = useGameStore((s) => s.tournaments);
  const introRacePending = useGameStore((s) => s.introRacePending);

  /* After the first-launch tutorial race, send the new player to the
   * main lobby instead of the quick-race "RACE AGAIN → courses" loop. */
  const dest = introRacePending
    ? { ...getModeDest(activeMode), primary: '/lobby', primaryLabel: 'ENTER GAME' }
    : getModeDest(activeMode);
  const isQuickRace = activeMode.type === 'quick_race';
  const isTournament = activeMode.type === 'tournament';
  const isTournamentChampion = isTournament && tournaments?.currentRound !== undefined && tournaments.currentRound >= TOURNAMENT_ROUNDS;
  const isFranchise = season?.seasonMode === 'franchise' && (activeMode.type === 'season' || activeMode.type === 'playoff');

  // Get the payout for the round that just completed
  const tournamentRoundPayout = isTournament && tournaments
    ? tournaments.roundPayouts?.[tournaments.currentRound - 1] || 0
    : 0;
  const tournamentTotalEarned = isTournament && tournaments ? (tournaments.totalEarned || 0) : 0;

  const handlePrimary = () => {
    resetBet();
    if (introRacePending) useGameStore.getState().setIntroRacePending(false);
    router.replace(dest.primary as any);
  };

  const handleSecondary = () => {
    resetBet();
    if (introRacePending) useGameStore.getState().setIntroRacePending(false);
    router.replace(dest.secondary as any || '/lobby');
  };

  // Season "NEXT RACE" — skip season hub, go straight to betting
  const isSeason = activeMode.type === 'season';
  const nextSeasonRace = isSeason && season?.schedule ? getNextAvailableRace(season.schedule) : null;
  const canNextSeasonRace = isSeason && !!nextSeasonRace;
  const handleNextSeasonRace = () => {
    if (!nextSeasonRace || !season) return;
    resetBet();
    useGameStore.getState().selectCourse(nextSeasonRace.courseId);
    useGameStore.getState().setActiveMode({
      type: 'season',
      weekNumber: nextSeasonRace.weekNumber,
      raceIndex: nextSeasonRace.raceIndex,
    });
    if (season.seasonMode === 'franchise' && season.seasonMarbleId) {
      useGameStore.getState().selectMarble(MARBLES.find(m => m.id === season.seasonMarbleId)!);
    } else {
      useGameStore.getState().selectMarble(null as any);
    }
    useGameStore.getState().setBetAmount(100);
    router.replace('/betting');
  };

  // Tournament "NEXT ROUND" — skip bracket, go straight to next race
  const canNextRound = isTournament && !isTournamentChampion && tournaments && tournaments.currentRound < 7;
  const handleNextRound = () => {
    if (!tournaments || !tournaments.playerPickId) return;
    const round = tournaments.rounds[tournaments.currentRound];
    if (!round) return;
    resetBet();
    useGameStore.getState().selectCourse(round.courseId);
    useGameStore.getState().setActiveMode({
      type: 'tournament',
      tournamentId: tournaments.tournamentId,
      round: tournaments.currentRound,
    });
    useGameStore.getState().selectMarble(MARBLES.find(m => m.id === tournaments.playerPickId)!);
    useGameStore.getState().setBetAmount(0);
    router.replace('/race');
  };


  return (
    <LinearGradient colors={['#ffd84d', '#ffc220', '#ff9a1a']} style={styles.fill}>
      {/* Confetti */}
      <View style={styles.confettiContainer} pointerEvents="none">
        {Array.from({ length: CONFETTI_COUNT }).map((_, i) => (
          <ConfettiPiece key={i} index={i} />
        ))}
      </View>

      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Title — placement-aware. Tournament shows ADVANCED unless the player's pick
            actually won the race (CHAMPION for final round). Other modes use strict
            placement-based wording so players never see "WON!" when they didn't come 1st. */}
        <Text style={styles.winTitle}>
          {isTournament
            ? isTournamentChampion
              ? 'CHAMPION!'
              : lastResult.playerWonRace
                ? 'WON ROUND!'
                : 'ADVANCED!'
            : isQuickRace
              ? lastResult.playerWonRace ? 'YOUR MARBLE WON!' : 'RACE COMPLETE!'
              : isFranchise
                ? lastResult.playerWonRace
                  ? 'YOUR MARBLE WON!'
                  : 'PODIUM FINISH!'
                : lastResult.playerWonRace
                  ? 'YOU WON!'
                  : lastResult.playerPlacement === 2
                    ? 'SO CLOSE!'
                    : 'TOP 3!'}
        </Text>

        {/* Always show the actual placement so the title can never be misread.
            Example: "Your pick finished 2nd of 8". */}
        {lastResult.playerPlacement > 0 && (
          <Text style={styles.placementSubtitle}>
            Your pick finished {ordinal(lastResult.playerPlacement)} of {lastResult.positions.length}
          </Text>
        )}

        {/* Payout — show net profit (payout minus original bet) */}
        {isTournament && (
          <>
            {tournamentRoundPayout > 0 && (
              <Text style={styles.winPayout}>+{tournamentRoundPayout.toLocaleString()}</Text>
            )}
            <Text style={styles.winCoinsLabel}>
              {isTournamentChampion
                ? `Tournament champion! Total earned: ${tournamentTotalEarned.toLocaleString()} coins`
                : tournamentRoundPayout > 0
                  ? `Round ${tournaments?.currentRound ?? ''} survived · Total earned: ${tournamentTotalEarned.toLocaleString()}`
                  : `Survived! ${7 - (tournaments?.currentRound ?? 0)} rounds to go · Payouts start at Round 4`}
            </Text>
          </>
        )}
        {!isQuickRace && !isTournament && lastResult.payout > 0 && (() => {
          const net = lastResult.payout - lastResult.betAmount;
          // Outright win: payout beats the stake, so net is positive.
          if (net > 0) {
            return (
              <>
                <Text style={styles.winPayout}>+{net.toLocaleString()}</Text>
                <Text style={styles.winCoinsLabel}>
                  {lastResult.betAmount.toLocaleString()} bet returned + {net.toLocaleString()} winnings
                </Text>
              </>
            );
          }
          // Partial consolation return (2nd/3rd): payout is less than the stake,
          // so show the coins recovered — never a "+<negative>".
          return (
            <>
              <Text style={styles.winPayoutConsol}>+{lastResult.payout.toLocaleString()}</Text>
              <Text style={styles.winCoinsLabel}>
                Consolation · {lastResult.payout.toLocaleString()} of your {lastResult.betAmount.toLocaleString()} back
              </Text>
            </>
          );
        })()}
        {isQuickRace && (
          <Text style={styles.winCoinsLabel}>
            {lastResult.playerWonRace
              ? 'Your marble finished 1st!'
              : `Your marble finished ${ordinal(lastResult.playerPlacement)}.`}
          </Text>
        )}

        {/* Balance pill */}
        {!isQuickRace && (
          <View style={styles.pillCenter}>
            <CoinPill amount={coins} dark />
          </View>
        )}

        {/* Results card */}
        <View style={styles.winCard}>
          <Text style={styles.winCardTitle}>FINISH ORDER</Text>

          {lastResult.positions.map((entry, index) => {
            const isPlayerPick = lastResult.playerPick?.id === entry.marble.id;
            const isWinner = index === 0;
            return (
              <FinishRow
                key={entry.marble.id}
                position={index + 1}
                marble={entry.marble}
                odds={odds[entry.marble.id] ?? 2.0}
                isWinner={isWinner}
                isPlayerPick={isPlayerPick}
                variant="win"
                betAmount={lastResult.betAmount}
                playerPayout={isPlayerPick ? lastResult.payout : 0}
              />
            );
          })}
        </View>

        {/* Stat growth card for franchise mode */}
        <StatGrowthCard variant="win" />

        {/* Actions */}
        <View style={styles.actions}>
          {/* Tournament: NEXT ROUND as primary action */}
          {canNextRound && (
            <Pressable
              onPress={handleNextRound}
              style={({ pressed }) => [
                styles.shareBtn,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={['#2ecc71', '#27ae60']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.shareBtnGradient}
              >
                <Text style={styles.shareBtnText}>NEXT ROUND</Text>
              </LinearGradient>
            </Pressable>
          )}

          {/* Season: NEXT RACE as primary action */}
          {canNextSeasonRace && (
            <Pressable
              onPress={handleNextSeasonRace}
              style={({ pressed }) => [
                styles.shareBtn,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={['#2ecc71', '#27ae60']}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.shareBtnGradient}
              >
                <Text style={styles.shareBtnText}>NEXT RACE</Text>
              </LinearGradient>
            </Pressable>
          )}

          {/* Primary action (VIEW BRACKET for tournaments, or mode-specific) */}
          <Pressable
            onPress={handlePrimary}
            style={({ pressed }) => [
              (canNextRound || canNextSeasonRace) ? styles.ghostBtnWin : styles.shareBtn,
              pressed && styles.pressed,
            ]}
          >
            {(canNextRound || canNextSeasonRace) ? (
              <Text style={styles.ghostBtnWinText}>{dest.primaryLabel}</Text>
            ) : (
              <LinearGradient
                colors={[Colors.blue, Colors.blueDark]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.shareBtnGradient}
              >
                <Text style={styles.shareBtnText}>{dest.primaryLabel}</Text>
              </LinearGradient>
            )}
          </Pressable>

          {/* Secondary action */}
          {dest.secondary && (
            <Pressable
              onPress={handleSecondary}
              style={({ pressed }) => [
                styles.ghostBtnWin,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.ghostBtnWinText}>{dest.secondaryLabel}</Text>
            </Pressable>
          )}

          <Text style={styles.breakTextWin}>Take a break?</Text>
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

// ── Loss Screen ─────────────────────────────────────────────────────────────
function LossScreen() {
  const router = useRouter();
  const lastResult = useGameStore((s) => s.lastResult)!;
  const coins = useGameStore((s) => s.coins);
  const resetBet = useGameStore((s) => s.resetBet);
  const activeMode = useGameStore((s) => s.activeMode);
  const odds = useGameStore((s) => s.getOdds());
  const season = useGameStore((s) => s.season);

  const tournaments = useGameStore((s) => s.tournaments);

  // Loss fanfare — red screen flash + title shake on mount so a loss feels
  // like a loss, not just text. Triggered for every losing race regardless
  // of mode (quick race, season, tournament, etc).
  const flashOpacity = useRef(new Animated.Value(0)).current;
  const titleShake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(flashOpacity, { toValue: 0.55, duration: 140, useNativeDriver: true }),
      Animated.timing(flashOpacity, { toValue: 0, duration: 800, useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.timing(titleShake, { toValue: -1, duration: 55, useNativeDriver: true }),
      Animated.timing(titleShake, { toValue: 1, duration: 55, useNativeDriver: true }),
      Animated.timing(titleShake, { toValue: -0.7, duration: 55, useNativeDriver: true }),
      Animated.timing(titleShake, { toValue: 0.7, duration: 55, useNativeDriver: true }),
      Animated.timing(titleShake, { toValue: -0.4, duration: 55, useNativeDriver: true }),
      Animated.timing(titleShake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  }, []);
  const shakeX = titleShake.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] });

  const introRacePending = useGameStore((s) => s.introRacePending);
  /* New player just finished the tutorial race → route to main lobby,
   * not the quick-race "RACE AGAIN" loop. */
  const dest = introRacePending
    ? { ...getModeDest(activeMode), primary: '/lobby', primaryLabel: 'ENTER GAME' }
    : getModeDest(activeMode);
  const isQuickRace = activeMode.type === 'quick_race';
  const isTournament = activeMode.type === 'tournament';
  const isFranchise = season?.seasonMode === 'franchise' && (activeMode.type === 'season' || activeMode.type === 'playoff');

  const tournamentTotalEarned = isTournament && tournaments ? (tournaments.totalEarned || 0) : 0;
  const tournamentEntryFee = isTournament && tournaments ? tournaments.entryFee : 0;
  const tournamentNet = tournamentTotalEarned - tournamentEntryFee;

  // Season "NEXT RACE" — skip season hub, go straight to betting
  const isSeason = activeMode.type === 'season';
  const nextSeasonRace = isSeason && season?.schedule ? getNextAvailableRace(season.schedule) : null;
  const canNextSeasonRace = isSeason && !!nextSeasonRace;
  const handleNextSeasonRace = () => {
    if (!nextSeasonRace || !season) return;
    resetBet();
    useGameStore.getState().selectCourse(nextSeasonRace.courseId);
    useGameStore.getState().setActiveMode({
      type: 'season',
      weekNumber: nextSeasonRace.weekNumber,
      raceIndex: nextSeasonRace.raceIndex,
    });
    if (season.seasonMode === 'franchise' && season.seasonMarbleId) {
      useGameStore.getState().selectMarble(MARBLES.find(m => m.id === season.seasonMarbleId)!);
    } else {
      useGameStore.getState().selectMarble(null as any);
    }
    useGameStore.getState().setBetAmount(100);
    router.replace('/betting');
  };

  const handlePrimary = () => {
    resetBet();
    if (introRacePending) useGameStore.getState().setIntroRacePending(false);
    router.replace(dest.primary as any);
  };

  const handleSecondary = () => {
    resetBet();
    if (introRacePending) useGameStore.getState().setIntroRacePending(false);
    router.replace(dest.secondary as any || '/lobby');
  };


  return (
    <LinearGradient colors={['#1d56d4', '#0a3a96', '#0a1a3a']} style={styles.fill}>
      {/* Red impact flash — fires on mount, fades out over ~0.8s */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { backgroundColor: '#e74c3c', opacity: flashOpacity, zIndex: 100 }]}
      />
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Title — show placement context. Shakes briefly on mount to sell
            the impact of losing. */}
        <Animated.Text style={[styles.lossTitle, { transform: [{ translateX: shakeX }] }]}>
          {isTournament
            ? 'ELIMINATED!'
            : isQuickRace
              ? 'RACE COMPLETE!'
              : isFranchise
                ? `FINISHED #${lastResult.playerPlacement}`
                : 'BETTER LUCK!'}
        </Animated.Text>
        <Text style={styles.lossPlacement}>
          {isTournament
            ? tournamentTotalEarned > 0
              ? `Eliminated in round ${tournaments?.currentRound ?? ''}. Earned ${tournamentTotalEarned.toLocaleString()} coins (net: ${tournamentNet >= 0 ? '+' : ''}${tournamentNet.toLocaleString()})`
              : `Your marble finished last. Entry fee of ${tournamentEntryFee.toLocaleString()} lost.`
            : isQuickRace
              ? `Winner: ${lastResult.positions[0]?.marble.name || 'Unknown'}`
              : isFranchise
                ? `${lastResult.playerPick?.name ?? 'Your marble'} finished #${lastResult.playerPlacement} of ${lastResult.positions.length}`
                : `Your marble finished #${lastResult.playerPlacement} of ${lastResult.positions.length}`}
        </Text>

        {/* Net result — 4th+ always loses the full bet */}
        {!isQuickRace && !isTournament && (
          <Text style={styles.lossAmount}>-{lastResult.betAmount}</Text>
        )}

        {/* Balance pill */}
        {!isQuickRace && (
          <View style={styles.pillCenter}>
            <CoinPill amount={coins} />
          </View>
        )}

        {/* Results card */}
        <View style={styles.lossCard}>
          <Text style={styles.lossCardTitle}>FINISH ORDER</Text>

          {lastResult.positions.map((entry, index) => {
            const isPlayerPick = lastResult.playerPick?.id === entry.marble.id;
            const isWinner = index === 0;
            return (
              <FinishRow
                key={entry.marble.id}
                position={index + 1}
                marble={entry.marble}
                odds={odds[entry.marble.id] ?? 2.0}
                isWinner={isWinner}
                isPlayerPick={isPlayerPick}
                variant="loss"
                betAmount={lastResult.betAmount}
                playerPayout={isPlayerPick ? lastResult.payout : 0}
              />
            );
          })}
        </View>

        {/* Stat growth card for franchise mode */}
        <StatGrowthCard variant="loss" />

        {/* Actions */}
        <View style={styles.actions}>
          {/* Season: NEXT RACE as primary action */}
          {canNextSeasonRace && (
            <Pressable
              onPress={handleNextSeasonRace}
              style={({ pressed }) => [
                styles.tryAgainBtn,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={[Colors.yellowBright, Colors.yellow]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.tryAgainGradient}
              >
                <Text style={styles.tryAgainText}>NEXT RACE</Text>
              </LinearGradient>
            </Pressable>
          )}

          {/* Primary action (BACK TO SEASON, etc.) */}
          <Pressable
            onPress={handlePrimary}
            style={({ pressed }) => [
              canNextSeasonRace ? styles.ghostBtnLoss : styles.tryAgainBtn,
              pressed && styles.pressed,
            ]}
          >
            {canNextSeasonRace ? (
              <Text style={styles.ghostBtnLossText}>{dest.primaryLabel}</Text>
            ) : (
              <LinearGradient
                colors={[Colors.yellowBright, Colors.yellow]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.tryAgainGradient}
              >
                <Text style={styles.tryAgainText}>{dest.primaryLabel}</Text>
              </LinearGradient>
            )}
          </Pressable>

          {/* Secondary action */}
          {dest.secondary && (
            <Pressable
              onPress={handleSecondary}
              style={({ pressed }) => [
                styles.ghostBtnLoss,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.ghostBtnLossText}>{dest.secondaryLabel}</Text>
            </Pressable>
          )}

          <Text style={styles.breakTextLoss}>Take a break?</Text>
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

// ── Spectator Screen ────────────────────────────────────────────────────────
// Shown for a playoff race the player has no marble in (didn't qualify or was
// eliminated). Neutral — no confetti, no "you won", no payout, no stat growth.
function SpectatorScreen() {
  const router = useRouter();
  const lastResult = useGameStore((s) => s.lastResult)!;
  const resetBet = useGameStore((s) => s.resetBet);
  const activeMode = useGameStore((s) => s.activeMode);
  const odds = useGameStore((s) => s.getOdds());

  const dest = getModeDest(activeMode);
  const winner = lastResult.positions[0]?.marble;

  const handlePrimary = () => {
    resetBet();
    router.replace(dest.primary as any);
  };
  const handleSecondary = () => {
    resetBet();
    router.replace((dest.secondary as any) || '/lobby');
  };

  return (
    <LinearGradient colors={['#1d56d4', '#0a3a96', '#0a1a3a']} style={styles.fill}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lossTitle}>RACE COMPLETE</Text>
        <Text style={styles.lossPlacement}>
          {winner ? `${winner.name} won the race` : 'The race has finished'}
        </Text>
        <Text style={[styles.lossPlacement, { marginBottom: 20 }]}>
          You&apos;re watching the playoffs — your marble isn&apos;t in this bracket.
        </Text>

        {/* Results card */}
        <View style={styles.lossCard}>
          <Text style={styles.lossCardTitle}>FINISH ORDER</Text>
          {lastResult.positions.map((entry, index) => (
            <FinishRow
              key={entry.marble.id}
              position={index + 1}
              marble={entry.marble}
              odds={odds[entry.marble.id] ?? 2.0}
              isWinner={index === 0}
              isPlayerPick={false}
              variant="loss"
            />
          ))}
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <Pressable
            onPress={handlePrimary}
            style={({ pressed }) => [styles.tryAgainBtn, pressed && styles.pressed]}
          >
            <LinearGradient
              colors={[Colors.yellowBright, Colors.yellow]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.tryAgainGradient}
            >
              <Text style={styles.tryAgainText}>{dest.primaryLabel}</Text>
            </LinearGradient>
          </Pressable>
          {dest.secondary && (
            <Pressable
              onPress={handleSecondary}
              style={({ pressed }) => [styles.ghostBtnLoss, pressed && styles.pressed]}
            >
              <Text style={styles.ghostBtnLossText}>{dest.secondaryLabel}</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

// ── Main Export ──────────────────────────────────────────────────────────────
export default function ResultsScreen() {
  const lastResult = useGameStore((s) => s.lastResult);

  if (!lastResult) {
    return (
      <View style={[styles.fill, styles.emptyContainer]}>
        <Text style={styles.emptyText}>No results yet.</Text>
      </View>
    );
  }

  if (lastResult.spectator) return <SpectatorScreen />;
  return lastResult.won ? <WinScreen /> : <LossScreen />;
}

// ── Styles ──────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ translateY: 2 }],
  },
  scrollContent: {
    alignItems: 'center',
    paddingTop: 70,
    paddingBottom: 50,
    paddingHorizontal: 20,
  },

  // Empty / fallback
  emptyContainer: {
    backgroundColor: Colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: Colors.whiteAlpha50,
    fontFamily: Fonts.bodySemiBold,
    fontSize: 16,
  },

  // ── Confetti ────────────────────────────────────────────────────────────
  confettiContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
    overflow: 'hidden',
  },
  confettiPiece: {
    position: 'absolute',
    top: -20,
  },

  // ── Win layout ──────────────────────────────────────────────────────────
  winTitle: {
    fontFamily: Fonts.display,
    fontSize: 42,
    color: Colors.ink,
    textAlign: 'center',
    textShadowColor: 'rgba(255,255,255,0.3)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 0,
    marginBottom: 8,
  },
  placementSubtitle: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 17,
    color: Colors.ink,
    opacity: 0.75,
    textAlign: 'center',
    marginBottom: 12,
  },
  winPayout: {
    fontFamily: Fonts.display,
    fontSize: 56,
    color: Colors.ink,
    textAlign: 'center',
    lineHeight: 62,
  },
  winPayoutConsol: {
    fontFamily: Fonts.display,
    fontSize: 46,
    color: Colors.inkAlpha50,
    textAlign: 'center',
    lineHeight: 52,
  },
  winCoinsLabel: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 18,
    color: Colors.inkAlpha50,
    textAlign: 'center',
    marginBottom: 16,
  },
  pillCenter: {
    alignItems: 'center',
    marginBottom: 24,
  },

  // Win results card
  winCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: 18,
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    marginBottom: 24,
  },
  winCardTitle: {
    fontFamily: Fonts.display,
    fontSize: 14,
    color: '#0a3a96',
    letterSpacing: 1,
    marginBottom: 12,
  },

  // ── Loss layout ─────────────────────────────────────────────────────────
  lossTitle: {
    fontFamily: Fonts.display,
    fontSize: 36,
    color: Colors.white,
    textAlign: 'center',
    marginBottom: 4,
  },
  lossPlacement: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
    color: Colors.whiteAlpha50,
    textAlign: 'center',
    marginBottom: 12,
  },
  lossAmount: {
    fontFamily: Fonts.display,
    fontSize: 40,
    color: Colors.red,
    textAlign: 'center',
    marginBottom: 16,
  },
  lossPartialReturn: {
    fontFamily: Fonts.display,
    fontSize: 32,
    color: Colors.yellow,
    textAlign: 'center',
  },
  lossNetLabel: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
    color: Colors.whiteAlpha40,
    textAlign: 'center',
    marginBottom: 16,
  },

  // Loss results card
  lossCard: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 18,
    padding: 18,
    width: '100%',
    marginBottom: 24,
  },
  lossCardTitle: {
    fontFamily: Fonts.display,
    fontSize: 14,
    color: Colors.whiteAlpha40,
    letterSpacing: 1,
    marginBottom: 12,
  },

  // ── Finish rows (shared) ───────────────────────────────────────────────
  finishRow: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 4,
  },
  finishRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  finishTagRow: {
    flexDirection: 'row',
    marginTop: 4,
    marginLeft: 34,
  },
  finishRowWinnerWin: {
    backgroundColor: 'rgba(255,194,32,0.2)',
    borderWidth: 2,
    borderColor: Colors.yellow,
  },
  finishRowWinnerLoss: {
    backgroundColor: Colors.yellowAlpha15,
    borderWidth: 1,
    borderColor: 'rgba(255,194,32,0.3)',
  },
  finishRowPickLoss: {
    backgroundColor: Colors.blueAlpha10,
    borderWidth: 1,
    borderColor: 'rgba(77,128,255,0.25)',
  },
  finishPosition: {
    fontFamily: Fonts.bodyBold,
    fontSize: 16,
    width: 24,
    textAlign: 'center',
    marginRight: 10,
  },
  finishPositionWin: {
    color: Colors.ink,
  },
  finishPositionLoss: {
    color: Colors.white,
  },
  finishName: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 15,
    flex: 1,
    marginLeft: 10,
  },
  finishNameWin: {
    color: Colors.ink,
  },
  finishNameLoss: {
    color: Colors.white,
  },
  finishOdds: {
    fontFamily: Fonts.body,
    fontSize: 13,
    marginLeft: 8,
  },
  finishOddsWin: {
    color: Colors.inkAlpha50,
  },
  finishOddsLoss: {
    color: 'rgba(255,255,255,0.3)',
  },
  finishTag: {
    backgroundColor: Colors.yellowAlpha20,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 6,
    marginLeft: 8,
  },
  finishTagLoss: {
    backgroundColor: Colors.blueAlpha10,
  },
  finishTagText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 9,
    color: Colors.ink,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  finishTagTextLoss: {
    color: Colors.whiteAlpha70,
  },

  // ── Actions (shared) ───────────────────────────────────────────────────
  actions: {
    width: '100%',
    alignItems: 'center',
    marginTop: 32,
  },

  // Share button (win)
  shareBtn: {
    width: '100%',
    borderRadius: 50,
    overflow: 'hidden',
    marginBottom: 12,
  },
  shareBtnGradient: {
    paddingVertical: 16,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareBtnText: {
    fontFamily: Fonts.display,
    fontSize: 17,
    color: Colors.white,
  },

  // Ghost button (win variant — dashed, ink text)
  ghostBtnWin: {
    width: '100%',
    borderWidth: 2,
    borderColor: Colors.inkAlpha30,
    borderRadius: 50,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  ghostBtnWinText: {
    fontFamily: Fonts.display,
    fontSize: 17,
    color: Colors.ink,
  },

  breakTextWin: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.inkAlpha50,
    textAlign: 'center',
  },

  // Try again button (loss)
  tryAgainBtn: {
    width: '100%',
    borderRadius: 50,
    overflow: 'hidden',
    marginBottom: 12,
  },
  tryAgainGradient: {
    paddingVertical: 16,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryAgainText: {
    fontFamily: Fonts.display,
    fontSize: 17,
    color: Colors.ink,
  },

  // Ghost button (loss variant — solid border, white 40% text)
  ghostBtnLoss: {
    width: '100%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 50,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  ghostBtnLossText: {
    fontFamily: Fonts.display,
    fontSize: 17,
    color: Colors.whiteAlpha40,
  },

  breakTextLoss: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.whiteAlpha25,
    textAlign: 'center',
  },

  // ── Stat Growth Card ──────────────────────────────────────────────────
  statGrowthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  statGrowthLabel: {
    fontFamily: Fonts.bodyBold,
    fontSize: 11,
    width: 32,
    letterSpacing: 0.5,
  },
  statGrowthTrack: {
    flex: 1,
    height: 6,
    backgroundColor: 'rgba(128,128,128,0.2)',
    borderRadius: 3,
    marginHorizontal: 8,
    overflow: 'hidden',
  },
  statGrowthFill: {
    height: 6,
    borderRadius: 3,
  },
  statGrowthValue: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    width: 36,
    textAlign: 'right',
  },
  statGrowthBoosted: {
    paddingVertical: 1,
    paddingHorizontal: 5,
    borderRadius: 4,
    marginLeft: 6,
  },
  statGrowthBoostedText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 8,
    letterSpacing: 0.5,
  },
});
