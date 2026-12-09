import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Dimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, interpolate } from 'react-native-reanimated';
import { Colors, Fonts, MARBLES, Spacing, BorderRadius, MarbleData } from '../theme';
import { useGameStore, SeasonStandingEntry } from '../state/gameStore';
import { raceHaptics } from '../utils/haptics';
import { ALL_COURSES as COURSES } from '../data/courses';
import { SEASON_POINTS } from '../data/seasonSchedule';
import MarbleDot from '../components/MarbleDot';
import CoinPill from '../components/CoinPill';
import { showModal } from '../components/GameModal';

import { getConfig } from '../lib/remoteConfig';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const DISPLAY_MARBLES = MARBLES;

// ── Flip Card Component ──

interface FlipCardProps {
  marble: MarbleData;
  isSelected: boolean;
  badge: 'favorite' | 'longshot' | 'picked' | undefined;
  odds: number;
  winRate: number | null;
  form: ('gold' | 'silver' | 'miss')[];
  seasonStats: { rank: number; entry: SeasonStandingEntry; weekResults: number[] } | null;
  onSelect: () => void;
}

// Each marble's attributes, surfaced on the betting card so players can see what
// a ball is good at before wagering. STAT_META drives the "STATS" attribute bars
// and the quick dominant-trait chip on the card front.
const STAT_META = [
  { key: 'speed' as const, label: 'SPEED' },
  { key: 'power' as const, label: 'POWER' },
  { key: 'bounce' as const, label: 'BOUNCE' },
  { key: 'luck' as const, label: 'LUCK' },
];

function FlipCard({ marble, isSelected, badge, odds, winRate, form, seasonStats, onSelect }: FlipCardProps) {
  const flip = useSharedValue(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const toggleFlip = useCallback(() => {
    const next = !isFlipped;
    setIsFlipped(next);
    flip.value = withTiming(next ? 1 : 0, { duration: 400 });
  }, [isFlipped, flip]);

  const frontAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 800 },
      { rotateY: `${interpolate(flip.value, [0, 1], [0, 90])}deg` },
    ],
    opacity: flip.value > 0.5 ? 0 : 1,
  }));

  const backAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 800 },
      { rotateY: `${interpolate(flip.value, [0, 1], [-90, 0])}deg` },
    ],
    opacity: flip.value > 0.5 ? 1 : 0,
  }));

  return (
    <View style={[styles.cardWrapper]}>
      {/* Front Face */}
      <Animated.View style={[styles.card, isSelected && styles.cardSelected, frontAnimStyle]}>
        <Pressable
          onPress={onSelect}
          style={({ pressed }) => [styles.cardInner, pressed && styles.cardPressed]}
        >
          <View style={styles.badgeSlot}>
            {badge && (
              <View
                style={[
                  styles.badge,
                  badge === 'favorite' && styles.badgeFavorite,
                  badge === 'longshot' && styles.badgeLongshot,
                  badge === 'picked' && styles.badgePicked,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    badge === 'favorite' && styles.badgeTextFavorite,
                    badge === 'longshot' && styles.badgeTextLongshot,
                    badge === 'picked' && styles.badgeTextPicked,
                  ]}
                >
                  {badge === 'favorite' ? 'FAVORITE' : badge === 'longshot' ? 'LONGSHOT' : 'PICKED'}
                </Text>
              </View>
            )}
          </View>

          <MarbleDot marble={marble} size={52} />
          <Text style={styles.cardName}>{marble.name}</Text>
          <Text style={[styles.cardTrait, { color: marble.colorLight }]}>
            {marble.trait.icon} {marble.trait.label}
          </Text>
          <Text style={styles.cardOdds}>{odds.toFixed(1)}x</Text>

          <View style={styles.statsRow}>
            {winRate !== null ? (
              <Text style={styles.winRate}>{winRate}% W</Text>
            ) : (
              <Text style={styles.winRate}>NEW</Text>
            )}
            <View style={styles.formDots}>
              {form.length > 0
                ? form.map((result, di) => (
                    <View key={di} style={[
                      styles.formDot,
                      result === 'gold' && styles.formDotGold,
                      result === 'silver' && styles.formDotSilver,
                      result === 'miss' && styles.formDotMiss,
                    ]} />
                  ))
                : Array.from({ length: 3 }).map((_, di) => (
                    <View key={di} style={[styles.formDot, styles.formDotEmpty]} />
                  ))
              }
            </View>
          </View>

          {/* Flip trigger */}
          <Pressable onPress={toggleFlip} hitSlop={6} style={styles.flipBtn}>
            <Text style={styles.flipBtnText}>STATS</Text>
          </Pressable>
        </Pressable>
      </Animated.View>

      {/* Back Face — Season Stats */}
      <Animated.View style={[styles.card, styles.cardBack, isSelected && styles.cardSelected, backAnimStyle]}>
        <Pressable
          onPress={toggleFlip}
          style={({ pressed }) => [styles.cardBackInner, pressed && styles.cardPressed]}
        >
          <View style={styles.backHeader}>
            <MarbleDot marble={marble} size={22} />
            <Text style={styles.backName}>{marble.name}</Text>
          </View>

          {/* Innate attributes — so players know what this ball is good at */}
          <Text style={[styles.backTrait, { color: marble.colorLight }]}>{marble.trait.icon} {marble.trait.label}</Text>
          <Text style={styles.backPersonality}>{marble.trait.desc}</Text>
          <View style={styles.attrList}>
            {STAT_META.map((s) => (
              <View key={s.key} style={styles.attrRow}>
                <Text style={styles.attrLabel}>{s.label}</Text>
                <View style={styles.attrBarTrack}>
                  <View
                    style={[
                      styles.attrBarFill,
                      { width: `${Math.min(100, (marble.stats[s.key] / 5) * 100)}%`, backgroundColor: marble.colorLight },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>

          {seasonStats ? (
            <>
              <View style={styles.backStatsGrid}>
                <View style={styles.backStatCell}>
                  <Text style={styles.backStatValue}>#{seasonStats.rank}</Text>
                  <Text style={styles.backStatLabel}>RANK</Text>
                </View>
                <View style={styles.backStatCell}>
                  <Text style={[styles.backStatValue, { color: Colors.yellow }]}>{seasonStats.entry.points}</Text>
                  <Text style={styles.backStatLabel}>PTS</Text>
                </View>
                <View style={styles.backStatCell}>
                  <Text style={styles.backStatValue}>{seasonStats.entry.wins}-{seasonStats.entry.losses}</Text>
                  <Text style={styles.backStatLabel}>W-L</Text>
                </View>
                <View style={styles.backStatCell}>
                  <Text style={styles.backStatValue}>{seasonStats.entry.podiums}</Text>
                  <Text style={styles.backStatLabel}>POD</Text>
                </View>
              </View>

              {/* Weekly placements */}
              {seasonStats.weekResults.length > 0 && (
                <View style={styles.weekResultsRow}>
                  {seasonStats.weekResults.map((place, wi) => (
                    <View key={wi} style={[
                      styles.weekDot,
                      place === 1 && styles.weekDotGold,
                      place >= 2 && place <= 3 && styles.weekDotSilver,
                      place > 3 && styles.weekDotMiss,
                    ]}>
                      <Text style={styles.weekDotText}>{place}</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : (
            <Text style={styles.backNoData}>No season data</Text>
          )}

          <Pressable onPress={onSelect} style={styles.selectFromBack}>
            <Text style={styles.selectFromBackText}>SELECT</Text>
          </Pressable>
        </Pressable>
      </Animated.View>
    </View>
  );
}

export default function BettingScreen() {
  const router = useRouter();
  const coins = useGameStore((s) => s.coins);
  const selectedMarble = useGameStore((s) => s.selectedMarble);
  const selectMarble = useGameStore((s) => s.selectMarble);
  const betAmount = useGameStore((s) => s.betAmount);
  const setBetAmount = useGameStore((s) => s.setBetAmount);
  const betsToday = useGameStore((s) => s.betsToday);
  const lastBetDate = useGameStore((s) => s.lastBetDate);
  const placeBet = useGameStore((s) => s.placeBet);
  const odds = useGameStore((s) => s.getOdds());
  const standings = useGameStore((s) => s.seasonStandings);
  const raceHistory = useGameStore((s) => s.raceHistory);
  const seasonWeek = useGameStore((s) => s.seasonWeek);

  const betType = useGameStore((s) => s.betType);
  const setBetType = useGameStore((s) => s.setBetType);
  const exactaPicks = useGameStore((s) => s.exactaPicks);
  const setExactaPicks = useGameStore((s) => s.setExactaPicks);

  const activeMode = useGameStore((s) => s.activeMode);
  const selectedCourseId = useGameStore((s) => s.selectedCourseId);
  const season = useGameStore((s) => s.season);
  const selectedOdds = selectedMarble ? odds[selectedMarble.id] : 0;

  // Payout calculation based on bet type
  const potential = betType === 'exacta' && exactaPicks.length >= 2
    ? Math.round(betAmount * (odds[exactaPicks[0].id] || 2) * (odds[exactaPicks[1].id] || 2) * 0.5)
    : betType === 'trifecta' && exactaPicks.length >= 3
    ? Math.round(betAmount * (odds[exactaPicks[0].id] || 2) * (odds[exactaPicks[1].id] || 2) * (odds[exactaPicks[2].id] || 2) * 0.3)
    : Math.round(betAmount * selectedOdds);

  // Franchise mode: auto-select the season marble and lock others
  const isFranchiseLocked = season?.seasonMode === 'franchise'
    && season.seasonMarbleId
    && (activeMode.type === 'season' || activeMode.type === 'playoff');
  const franchiseMarble = isFranchiseLocked
    ? MARBLES.find((m) => m.id === season!.seasonMarbleId) ?? null
    : null;

  useEffect(() => {
    if (franchiseMarble && (!selectedMarble || selectedMarble.id !== franchiseMarble.id)) {
      selectMarble(franchiseMarble);
    }
  }, [franchiseMarble]);

  // Season stats per marble (for card back)
  const getSeasonStats = useCallback((marbleId: string) => {
    if (!season) return null;
    const entry = season.standings[marbleId];
    if (!entry) return null;

    // Rank
    const sorted = Object.entries(season.standings)
      .sort(([, a], [, b]) => b.points - a.points || b.wins - a.wins);
    const rank = sorted.findIndex(([id]) => id === marbleId) + 1;

    // Weekly placement results
    const weekResults: number[] = [];
    for (const week of season.schedule) {
      const race = week.races[0];
      if (race.status === 'completed' && race.positions) {
        const pos = race.positions.indexOf(marbleId);
        if (pos >= 0) weekResults.push(pos + 1);
      }
    }

    return { rank, entry, weekResults };
  }, [season]);

  // Current course — pre-set for season/national/tournament, otherwise from schedule
  const currentCourse = COURSES.find(c => c.id === selectedCourseId) || COURSES[(seasonWeek - 1) % COURSES.length];
  // The course's favoured marble (CourseData.favoredMarbleId) now gets the
  // affinity boost, so it's genuinely this race's favourite. Surface it so
  // players can factor it into their pick.
  const favoredMarble = MARBLES.find(m => m.id === currentCourse.favoredMarbleId);

  // Form dots: last 5 race finishes for a marble (green=1st, yellow=2nd-3rd, red=4th+)
  const getForm = (marbleId: string) => {
    return raceHistory.slice(-5).map(race => {
      const pos = race.positions.indexOf(marbleId);
      if (pos === 0) return 'gold';
      if (pos === 1 || pos === 2) return 'silver';
      return 'miss';
    });
  };

  // Win rate from standings
  const getWinRate = (marbleId: string) => {
    const record = standings[marbleId];
    if (!record || (record.wins + record.losses === 0)) return null;
    return Math.round((record.wins / (record.wins + record.losses)) * 100);
  };

  // Recent winners for the results strip
  const recentWinners = raceHistory.slice(-10).reverse().map(race => {
    return MARBLES.find(m => m.id === race.positions[0]);
  }).filter(Boolean) as MarbleData[];

  // Handle marble selection for multi-pick modes
  const handleMarbleSelect = useCallback((marble: MarbleData) => {
    if (betType === 'win') {
      selectMarble(marble);
    } else {
      // Exacta/Trifecta: build ordered picks
      const maxPicks = betType === 'exacta' ? 2 : 3;
      const existing = exactaPicks.findIndex(p => p.id === marble.id);
      if (existing >= 0) {
        // Deselect: remove and shift others down
        const newPicks = exactaPicks.filter(p => p.id !== marble.id);
        setExactaPicks(newPicks);
        // Also set selectedMarble to first pick for display
        selectMarble(newPicks[0] || (null as any));
      } else if (exactaPicks.length < maxPicks) {
        const newPicks = [...exactaPicks, marble];
        setExactaPicks(newPicks);
        selectMarble(newPicks[0]);
      }
    }
  }, [betType, exactaPicks, selectMarble, setExactaPicks]);

  const handleLockIn = async () => {
    if (betType === 'exacta' && exactaPicks.length < 2) return;
    if (betType === 'trifecta' && exactaPicks.length < 3) return;
    if (betType === 'win' && !selectedMarble) return;
    // Surface "not enough coins" up-front so the button doesn't appear
    // dead. Previously placeBet just returned false silently when
    // betAmount > coins, leaving testers confused about why nothing
    // happened after they tapped Lock In.
    if (betAmount > coins) {
      showModal({
        title: 'Not enough coins',
        message: `This bet needs ${betAmount} coins; you have ${coins}. Pick a smaller wager.`,
        buttons: [{ label: 'OK', variant: 'yellow' }],
      });
      return;
    }
    // Tag this as a standard bet mode (unless already set by season/national/tournament)
    const currentMode = useGameStore.getState().activeMode;
    if (currentMode.type !== 'season' && currentMode.type !== 'national_race' && currentMode.type !== 'tournament' && currentMode.type !== 'playoff') {
      useGameStore.getState().setActiveMode({ type: 'bet' });
    }
    /* placeBet is async because the coin debit goes through the server's
     * /economy/transaction endpoint. Await before navigating — if the
     * server rejects, surface the actual reason + full diagnostic so the
     * tester can paste it back and we can fix root cause. */
    const res = await placeBet();
    if (res.ok) {
      raceHaptics.betPlaced();
      /* replace, not push — keeps the race-flow stack flat. With push
       * the season loop (season→betting→race→results→season) left a
       * stale betting screen behind every week. */
      router.replace('/race');
      return;
    }
    /* 402 = the server holds fewer coins than this device was showing.
     * Nothing is wrong with the bet itself; the display was out of date.
     * Pull the real balance so the screen corrects itself and say so in
     * plain words, instead of leaving the player staring at a number the
     * server will keep refusing. */
    if (res.status === 402) {
      const fresh = await useGameStore.getState().refreshBalanceFromServer();
      showModal({
        title: 'Balance updated',
        message: fresh !== null
          ? `Your coin balance was out of date. You have ${fresh.toLocaleString()} coins. Pick a wager you can cover and try again.`
          : 'Your coin balance is out of date and we could not refresh it. Check your connection and try again.',
        buttons: [{ label: 'OK', variant: 'yellow' }],
      });
      return;
    }
    // Full diagnostic in the modal so we can debug from a screenshot:
    //   - Server status code (or 0 for network / -1 for client-side)
    //   - Server message (falls back to a generic if empty)
    //   - The course id we tried to bet on (so gen-XXXX procedural
    //     tracks vs hand-crafted ones are distinguishable — the admin
    //     server may not allow procedural ids in its place_bet allowlist)
    //   - The marble id and bet amount
    const cid = useGameStore.getState().selectedCourseId || '(none)';
    const msg = res.message && res.message.length > 0
      ? res.message
      : 'Server returned no message';
    const serverTag = res.status > 0 ? `server ${res.status}`
                    : res.status === 0 ? 'network'
                    : 'client';
    showModal({
      title: 'Bet failed',
      message: `${msg}\n\n[${serverTag}] course=${cid} marble=${selectedMarble?.id ?? '(none)'} amount=${betAmount}`,
      buttons: [{ label: 'OK', variant: 'yellow' }],
    });
  };

  // Find favorite (lowest odds) and longshot (highest odds) from displayed marbles
  const favoriteId = DISPLAY_MARBLES.reduce((best, m) => odds[m.id] < odds[best.id] ? m : best).id;
  const longshotId = DISPLAY_MARBLES.reduce((worst, m) => odds[m.id] > odds[worst.id] ? m : worst).id;

  const getBadge = (_index: number, marble: MarbleData): 'favorite' | 'longshot' | 'picked' | undefined => {
    if (selectedMarble?.id === marble.id) return 'picked';
    if (marble.id === favoriteId) return 'favorite';
    if (marble.id === longshotId) return 'longshot';
    return undefined;
  };

  return (
    <LinearGradient colors={['#0d3a8f', '#0a1a3a']} style={styles.fill}>
      {/* Top bar */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            /* Mode-aware back. router.back() popped blindly through the
             * navigation stack — in a long season the stack accumulates
             * a [betting, season] pair every week, so "back" wandered
             * into stale prior-week screens instead of the season hub.
             * Navigate explicitly to the mode's home screen instead. */
            switch (activeMode.type) {
              case 'season':        router.replace('/season'); break;
              case 'playoff':       router.replace('/playoffs'); break;
              case 'national_race': router.replace('/national-races'); break;
              case 'tournament':    router.replace('/tournament-bracket'); break;
              default:              router.replace('/lobby'); break;
            }
          }}
          hitSlop={12}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <View style={styles.backRow}>
            <Text style={styles.backArrow}>{'\u2039'}</Text>
            <Text style={styles.backLabel}>BACK</Text>
          </View>
        </Pressable>

        <Text style={styles.timer}>{'\u23F1'}</Text>

        <CoinPill amount={coins} />
      </View>

      {/* Course + Title */}
      <Text style={styles.courseLabel}>
        {currentCourse.name.toUpperCase()}
        {activeMode.type === 'season' ? ` — WEEK ${activeMode.weekNumber}` : ''}
        {activeMode.type === 'national_race' ? ` — ${activeMode.eventId.toUpperCase().replace('-', ' ')}` : ''}
      </Text>
      {favoredMarble && !isFranchiseLocked && (
        <Text style={[styles.favorsText, { color: favoredMarble.colorLight }]}>
          {'★'} FAVOURED: {favoredMarble.name.toUpperCase()}
        </Text>
      )}
      <Text style={styles.title}>
        {isFranchiseLocked ? `RACING AS ${franchiseMarble!.name.toUpperCase()}` : 'PICK YOUR MARBLE'}
      </Text>

      {/* Franchise banner */}
      {isFranchiseLocked && (
        <View style={styles.franchiseBanner}>
          <MarbleDot marble={franchiseMarble!} size={18} />
          <Text style={styles.franchiseBannerText}>
            FRANCHISE MODE — {activeMode.type === 'playoff' ? 'PLAYOFFS' : `WEEK ${(activeMode as any).weekNumber ?? ''}`}
          </Text>
        </View>
      )}

      {/* Bet type selector */}
      {activeMode.type === 'bet' && (
        <View style={styles.betTypeRow}>
          {(['win', 'exacta', 'trifecta'] as const).map(type => (
            <Pressable
              key={type}
              onPress={() => setBetType(type)}
              style={[styles.betTypeBtn, betType === type && styles.betTypeBtnActive]}
            >
              <Text style={[styles.betTypeBtnText, betType === type && styles.betTypeBtnTextActive]}>
                {type === 'win' ? 'WIN' : type === 'exacta' ? 'EXACTA' : 'TRIFECTA'}
              </Text>
              <Text style={styles.betTypeDesc}>
                {type === 'win' ? '1st place' : type === 'exacta' ? '1st + 2nd' : 'Top 3 order'}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* Exacta/Trifecta pick order display */}
      {betType !== 'win' && exactaPicks.length > 0 && (
        <View style={styles.pickOrderRow}>
          {exactaPicks.map((pick, i) => (
            <View key={pick.id} style={styles.pickOrderItem}>
              <Text style={styles.pickOrderNum}>{i + 1}{i === 0 ? 'st' : i === 1 ? 'nd' : 'rd'}</Text>
              <View style={[styles.pickOrderDot, { backgroundColor: pick.colorLight }]} />
              <Text style={styles.pickOrderName}>{pick.name}</Text>
            </View>
          ))}
          {Array.from({ length: (betType === 'exacta' ? 2 : 3) - exactaPicks.length }).map((_, i) => (
            <View key={`empty-${i}`} style={styles.pickOrderItem}>
              <Text style={styles.pickOrderNum}>{exactaPicks.length + i + 1}{exactaPicks.length + i === 0 ? 'st' : exactaPicks.length + i === 1 ? 'nd' : 'rd'}</Text>
              <View style={[styles.pickOrderDot, { backgroundColor: 'rgba(255,255,255,0.2)' }]} />
              <Text style={styles.pickOrderName}>---</Text>
            </View>
          ))}
        </View>
      )}

      {/* Franchise mode: 2×2 grid of big bet-amount cards filling the
          middle of the screen. Selected card highlights with a gold border.
          Bettor mode: the regular marble grid. */}
      {!isFranchiseLocked ? (
        <ScrollView
          style={styles.gridScroll}
          contentContainerStyle={styles.gridContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.grid}>
            {DISPLAY_MARBLES.map((marble, index) => (
              <FlipCard
                key={marble.id}
                marble={marble}
                isSelected={betType === 'win' ? selectedMarble?.id === marble.id : exactaPicks.some(p => p.id === marble.id)}
                badge={getBadge(index, marble)}
                odds={odds[marble.id]}
                winRate={getWinRate(marble.id)}
                form={getForm(marble.id)}
                seasonStats={getSeasonStats(marble.id)}
                onSelect={() => handleMarbleSelect(marble)}
              />
            ))}
          </View>
        </ScrollView>
      ) : (
        <View style={styles.franchiseBetGrid}>
          {(() => {
            // Chunk into rows of 2 so the grid grows vertically to fill the
            // available space (each row flex:1, each card flex:1) instead
            // of leaving a big empty area below 4 square cards.
            const amts = getConfig().betAmounts;
            const rows: number[][] = [];
            for (let i = 0; i < amts.length; i += 2) rows.push(amts.slice(i, i + 2));
            const odds = selectedOdds || 5;
            return rows.map((row, ri) => (
              <View key={ri} style={styles.franchiseBetRow}>
                {row.map((amount) => {
                  const active = betAmount === amount;
                  const win = Math.round(amount * odds);
                  return (
                    <Pressable
                      key={amount}
                      onPress={() => setBetAmount(amount)}
                      style={({ pressed }) => [
                        styles.franchiseBetCard,
                        active && styles.franchiseBetCardActive,
                        pressed && { opacity: 0.9 },
                      ]}
                    >
                      <Text style={[styles.franchiseBetAmount, active && styles.franchiseBetAmountActive]}>
                        {amount}
                      </Text>
                      <Text style={styles.franchiseBetLabel}>BET</Text>
                      <View style={styles.franchiseBetDivider} />
                      <Text style={[styles.franchiseBetWinAmount, active && styles.franchiseBetWinAmountActive]}>
                        {win.toLocaleString()}
                      </Text>
                      <Text style={styles.franchiseBetLabel}>WIN</Text>
                    </Pressable>
                  );
                })}
              </View>
            ));
          })()}
        </View>
      )}

      {/* Recent Results strip — hidden in franchise mode since the marble is
          already locked for the season; nothing to pick, so the strip just
          wastes vertical space. */}
      {!isFranchiseLocked && recentWinners.length > 0 && (
        <View style={styles.recentSection}>
          <Text style={styles.recentTitle}>RECENT WINNERS</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentScroll}>
            {recentWinners.map((winner, i) => (
              <View key={i} style={styles.recentItem}>
                <View style={[styles.recentDot, { backgroundColor: winner.colorLight }]} />
                <Text style={styles.recentName}>{winner.name}</Text>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Bottom bar */}
      <View style={styles.bottomBar}>
        {/* "YOUR PICK: X" line is redundant in franchise mode (the marble is
            already locked and labeled at the top of the screen), so we skip
            it and jump straight to the wager. Bettor mode still shows it. */}
        {!isFranchiseLocked && (
        <Text style={styles.pickLine}>
          {betType === 'win' ? 'YOUR PICK: ' : betType === 'exacta' ? 'EXACTA: ' : 'TRIFECTA: '}
          <Text style={styles.pickName}>
            {betType === 'win'
              ? (selectedMarble ? selectedMarble.name.toUpperCase() : '---')
              : exactaPicks.length > 0
                ? exactaPicks.map(p => p.name.toUpperCase()).join(' \u203A ')
                : '---'}
          </Text>
          {betType === 'win' && selectedMarble ? (
            <Text style={styles.pickOdds}> — {selectedOdds.toFixed(1)}x</Text>
          ) : null}
        </Text>
        )}
        {!isFranchiseLocked && betType === 'win' && selectedMarble && (
          <Text style={styles.payoutTiers}>
            1st: +{potential} · 2nd: +{Math.round(betAmount * 0.5)} · 3rd: +{Math.round(betAmount * 0.25)}
          </Text>
        )}
        {betType !== 'win' && exactaPicks.length >= (betType === 'exacta' ? 2 : 3) && (
          <Text style={styles.payoutTiers}>
            Exact order match: +{potential}
          </Text>
        )}

        {/* Small bet-chip row — hidden in franchise mode because the big
            franchise bet cards above already cover this. Bettor / quick
            bet flows still get the chip row. */}
        {!isFranchiseLocked && (
          <View style={styles.betRow}>
            {getConfig().betAmounts.map((amount) => {
              const active = betAmount === amount;
              return (
                <Pressable
                  key={amount}
                  onPress={() => setBetAmount(amount)}
                  style={[styles.betBtn, active && styles.betBtnActive]}
                >
                  <Text style={[styles.betBtnText, active && styles.betBtnTextActive]}>
                    {amount}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Lock in CTA */}
        {(() => {
          const pickIncomplete = betType === 'win'
            ? !selectedMarble
            : exactaPicks.length < (betType === 'exacta' ? 2 : 3);
          const cantAfford = betAmount > coins;
          // Keep the button enabled when the user can't afford so the
          // tap fires `handleLockIn` and the explanatory modal pops —
          // otherwise a fresh install with <100 coins just sees a
          // grayed-out button with no hint.
          const disabled = pickIncomplete;
          return (
        <Pressable
          onPress={handleLockIn}
          disabled={disabled}
          style={({ pressed }) => [
            styles.lockInBtn,
            (disabled || cantAfford) && styles.lockInBtnDisabled,
            pressed && styles.pressed,
          ]}
        >
          <LinearGradient
            colors={[Colors.yellowBright, Colors.yellow]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.lockInGradient}
          >
            <Text style={styles.lockInText}>
              {cantAfford && !pickIncomplete
                ? `NEED ${betAmount - coins} MORE COINS`
                : betType === 'win'
                  ? `LOCK IN ${betAmount} \u2192 WIN UP TO ${potential}`
                  : betType === 'exacta'
                    ? exactaPicks.length < 2 ? `PICK ${2 - exactaPicks.length} MORE` : `LOCK IN ${betAmount} \u2192 WIN ${potential}`
                    : exactaPicks.length < 3 ? `PICK ${3 - exactaPicks.length} MORE` : `LOCK IN ${betAmount} \u2192 WIN ${potential}`
              }
            </Text>
          </LinearGradient>
        </Pressable>
          );
        })()}

        {/* Footer — informational count only. The old "X of 10" implied a
            daily bet limit that was never enforced; we want players racing
            more, not fewer, so just show today's count. */}
        <Text style={styles.footerText}>
          {lastBetDate === new Date().toISOString().slice(0, 10) ? betsToday : 0} bets today
        </Text>
      </View>
    </LinearGradient>
  );
}

const CARD_GAP = 10;
const CARD_WIDTH = (SCREEN_WIDTH - 40 - CARD_GAP) / 2;

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  pressed: {
    opacity: 0.6,
  },

  // Top bar
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 50,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backArrow: {
    color: Colors.white,
    fontSize: 24,
    fontFamily: Fonts.bodySemiBold,
    marginRight: 4,
    marginTop: -2,
  },
  backLabel: {
    color: Colors.white,
    fontSize: 14,
    fontFamily: Fonts.bodyBold,
  },
  timer: {
    color: Colors.yellow,
    fontSize: 18,
    fontFamily: Fonts.bodyBold,
  },

  // Course label
  courseLabel: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 11,
    color: Colors.yellowDeep,
    textAlign: 'center',
    letterSpacing: 1,
    paddingHorizontal: 20,
    marginBottom: 2,
  },
  favorsText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 10,
    textAlign: 'center',
    letterSpacing: 1,
    marginBottom: 6,
  },

  // Title
  title: {
    fontFamily: Fonts.display,
    fontSize: 22,
    color: Colors.white,
    textAlign: 'center',
    paddingHorizontal: 20,
    paddingBottom: 10,
  },

  // Grid
  gridScroll: {
    flex: 1,
  },
  gridContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_GAP,
  },
  franchiseSoloWrap: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  // Franchise mode: 2x2 grid of big bet-amount cards filling the screen.
  franchiseBetGrid: {
    flex: 1,
    flexDirection: 'column',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  // Row of 2 bet cards — flex:1 so two rows split the grid's height evenly.
  franchiseBetRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  franchiseBetCard: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.10)',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    /* Pre-reserve the same shadow space as the active variant so the cards
     * don't shift / size differently when one becomes selected. Setting
     * shadowOpacity to 0 leaves the layout slot intact without a visible
     * shadow. Android's elevation does the same thing. */
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  /* Active state was rendering inconsistently — on some Androids the
   * elevation-driven material shadow + the 15% yellow inner tint looked
   * like a DARKER INNER BOX inside the yellow border (different from
   * the smaller-digit "25" card next to it). Solid border + slightly
   * stronger inner fill, no platform-shadow tricks → identical look for
   * 25 / 100 / 250 / 500 when selected. */
  franchiseBetCardActive: {
    backgroundColor: 'rgba(255,194,32,0.20)',
    borderColor: Colors.yellow,
    borderWidth: 2,
  },
  franchiseBetAmount: {
    fontFamily: Fonts.display,
    fontSize: 44,
    color: Colors.white,
    lineHeight: 50,
  },
  franchiseBetAmountActive: {
    color: Colors.yellow,
  },
  franchiseBetLabel: {
    fontFamily: Fonts.bodyBold,
    fontSize: 10,
    color: Colors.whiteAlpha40,
    letterSpacing: 1.5,
    marginTop: 2,
  },
  franchiseBetDivider: {
    width: 40,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.15)',
    marginVertical: 10,
  },
  franchiseBetWinAmount: {
    fontFamily: Fonts.display,
    fontSize: 22,
    color: '#2ecc71',
    lineHeight: 26,
  },
  franchiseBetWinAmountActive: {
    color: '#2ecc71',
  },

  // Card
  cardWrapper: {
    width: CARD_WIDTH,
  },
  card: {
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 16,
    overflow: 'hidden',
  },
  cardBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cardInner: {
    padding: 14,
    alignItems: 'center',
  },
  cardSelected: {
    backgroundColor: Colors.yellowAlpha15,
    borderColor: Colors.yellow,
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardName: {
    fontFamily: Fonts.bodyBold,
    fontSize: 14,
    color: Colors.white,
    marginTop: 8,
    textAlign: 'center',
  },
  cardOdds: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.whiteAlpha50,
    marginTop: 2,
    textAlign: 'center',
  },
  cardTrait: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 9,
    marginTop: 2,
    textAlign: 'center',
    letterSpacing: 0.5,
  },

  // Stats row (win rate + form dots)
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  winRate: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 10,
    color: Colors.whiteAlpha40,
  },
  formDots: {
    flexDirection: 'row',
    gap: 3,
  },
  formDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  formDotGold: {
    backgroundColor: Colors.yellow,
  },
  formDotSilver: {
    backgroundColor: Colors.whiteAlpha50,
  },
  formDotMiss: {
    backgroundColor: Colors.red,
  },
  formDotEmpty: {
    backgroundColor: Colors.whiteAlpha15,
  },

  // Badges
  badgeSlot: {
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  badge: {
    borderRadius: 8,
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  badgeFavorite: {
    backgroundColor: Colors.greenAlpha20,
  },
  badgeLongshot: {
    backgroundColor: Colors.redAlpha20,
  },
  badgePicked: {
    backgroundColor: Colors.yellowAlpha20,
  },
  badgeText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  badgeTextFavorite: {
    color: Colors.green,
  },
  badgeTextLongshot: {
    color: Colors.red,
  },
  badgeTextPicked: {
    color: Colors.ink,
  },

  // Flip trigger
  flipBtn: {
    marginTop: 8,
    backgroundColor: Colors.whiteAlpha07,
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  flipBtnText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 9,
    color: Colors.whiteAlpha35,
    letterSpacing: 0.5,
  },

  // Back face
  cardBackInner: {
    padding: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    flex: 1,
  },
  backHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  backName: { fontFamily: Fonts.bodyBold, fontSize: 12, color: Colors.white },
  backTrait: { fontFamily: Fonts.bodyBold, fontSize: 9, textAlign: 'center', letterSpacing: 0.5 },
  backPersonality: { fontFamily: Fonts.body, fontSize: 9, color: Colors.whiteAlpha50, fontStyle: 'italic', textAlign: 'center', marginBottom: 4 },
  attrList: { width: '100%', gap: 2, marginBottom: 6 },
  attrRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  attrLabel: { fontFamily: Fonts.bodySemiBold, fontSize: 7, color: Colors.whiteAlpha50, width: 40 },
  attrBarTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  attrBarFill: { height: '100%', borderRadius: 2 },
  backStatsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, width: '100%', marginBottom: 4 },
  backStatCell: { width: '46%', backgroundColor: Colors.whiteAlpha07, borderRadius: 6, paddingVertical: 4, alignItems: 'center' },
  backStatLabel: { fontFamily: Fonts.bodySemiBold, fontSize: 8, color: Colors.whiteAlpha35, letterSpacing: 0.5 },
  backStatValue: { fontFamily: Fonts.bodyBold, fontSize: 13, color: Colors.white },
  backNoData: { fontFamily: Fonts.body, fontSize: 11, color: Colors.whiteAlpha25, marginTop: 10 },

  weekResultsRow: { flexDirection: 'row', gap: 3, marginBottom: 4, flexWrap: 'wrap', justifyContent: 'center' },
  weekDot: { width: 18, height: 18, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  weekDotGold: { backgroundColor: Colors.yellowAlpha20 },
  weekDotSilver: { backgroundColor: 'rgba(192,192,192,0.15)' },
  weekDotMiss: { backgroundColor: Colors.redAlpha20 },
  weekDotText: { fontFamily: Fonts.bodyBold, fontSize: 9, color: Colors.white },

  selectFromBack: { backgroundColor: Colors.yellowAlpha20, paddingVertical: 5, paddingHorizontal: 16, borderRadius: 8 },
  selectFromBackText: { fontFamily: Fonts.bodyBold, fontSize: 10, color: Colors.yellow, letterSpacing: 0.5 },

  // Recent results
  recentSection: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
    backgroundColor: 'rgba(0,0,0,0.15)',
  },
  recentTitle: {
    fontFamily: Fonts.bodyBold,
    fontSize: 10,
    color: Colors.whiteAlpha35,
    letterSpacing: 1,
    paddingHorizontal: 20,
    marginBottom: 6,
  },
  recentScroll: {
    paddingHorizontal: 20,
    gap: 12,
  },
  recentItem: {
    alignItems: 'center',
    gap: 3,
  },
  recentDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  recentName: {
    fontFamily: Fonts.body,
    fontSize: 9,
    color: Colors.whiteAlpha50,
  },

  // Bottom bar
  bottomBar: {
    backgroundColor: '#0a1a3a',
    borderTopWidth: 2,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 14,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  pickLine: {
    color: Colors.whiteAlpha50,
    fontSize: 13,
    fontFamily: Fonts.bodySemiBold,
    textAlign: 'center',
    marginBottom: 4,
  },
  payoutTiers: {
    color: Colors.whiteAlpha35,
    fontSize: 11,
    fontFamily: Fonts.body,
    textAlign: 'center',
    marginBottom: 10,
  },
  pickName: {
    color: Colors.yellow,
    fontFamily: Fonts.bodyBold,
  },
  pickOdds: {
    color: Colors.whiteAlpha50,
  },

  // Bet buttons
  betRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  betBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  betBtnActive: {
    backgroundColor: Colors.yellowAlpha20,
    borderColor: Colors.yellow,
  },
  betBtnText: {
    color: Colors.white,
    fontFamily: Fonts.bodyBold,
    fontSize: 14,
  },
  betBtnTextActive: {
    color: Colors.yellow,
  },

  // Lock in CTA
  lockInBtn: {
    borderRadius: 50,
    overflow: 'hidden',
    marginBottom: 10,
  },
  lockInBtnDisabled: {
    opacity: 0.4,
  },
  lockInGradient: {
    paddingVertical: 16,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockInText: {
    fontFamily: Fonts.display,
    fontSize: 17,
    color: Colors.ink,
  },

  // Footer
  footerText: {
    color: Colors.whiteAlpha25,
    fontSize: 11,
    fontFamily: Fonts.body,
    textAlign: 'center',
  },

  // Franchise mode
  franchiseBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,194,32,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,194,32,0.2)',
    borderRadius: 10,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  franchiseBannerText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 11,
    color: Colors.yellow,
    letterSpacing: 0.5,
  },
  lockedCard: {
    opacity: 0.35,
  },

  // Bet type selector
  betTypeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
  },
  betTypeBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  betTypeBtnActive: {
    backgroundColor: 'rgba(255,194,32,0.15)',
    borderColor: Colors.yellow,
  },
  betTypeBtnText: {
    fontFamily: Fonts.bodyBold,
    fontSize: 12,
    color: 'rgba(255,255,255,0.5)',
    letterSpacing: 0.5,
  },
  betTypeBtnTextActive: {
    color: Colors.yellow,
  },
  betTypeDesc: {
    fontFamily: Fonts.body,
    fontSize: 9,
    color: 'rgba(255,255,255,0.3)',
    marginTop: 1,
  },

  // Pick order display for exacta/trifecta
  pickOrderRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  pickOrderItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pickOrderNum: {
    fontFamily: Fonts.bodyBold,
    fontSize: 10,
    color: Colors.yellow,
  },
  pickOrderDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  pickOrderName: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 11,
    color: Colors.white,
  },
});
