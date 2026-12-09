// Design tokens from the HTML mockup
export const Colors = {
  ink: '#0a1a3a',
  blueDark: '#0a3a96',
  blue: '#1d56d4',
  blueLight: '#4d80ff',
  blueSky: '#6ec1ff',
  yellow: '#ffc220',
  yellowBright: '#ffd84d',
  yellowDeep: '#ff9a1a',
  red: '#e74c3c',
  green: '#2ecc71',
  greenDark: '#27ae60',
  cream: '#fff8e6',
  white: '#ffffff',
  bronze: '#cd7f32',

  // Transparent variants
  whiteAlpha07: 'rgba(255,255,255,0.07)',
  whiteAlpha10: 'rgba(255,255,255,0.1)',
  whiteAlpha12: 'rgba(255,255,255,0.12)',
  whiteAlpha15: 'rgba(255,255,255,0.15)',
  whiteAlpha25: 'rgba(255,255,255,0.25)',
  whiteAlpha35: 'rgba(255,255,255,0.35)',
  whiteAlpha40: 'rgba(255,255,255,0.4)',
  whiteAlpha50: 'rgba(255,255,255,0.5)',
  whiteAlpha60: 'rgba(255,255,255,0.6)',
  whiteAlpha70: 'rgba(255,255,255,0.7)',
  inkAlpha30: 'rgba(10,26,58,0.3)',
  inkAlpha50: 'rgba(10,26,58,0.5)',
  inkAlpha60: 'rgba(10,26,58,0.6)',
  yellowAlpha08: 'rgba(255,194,32,0.08)',
  yellowAlpha15: 'rgba(255,194,32,0.15)',
  yellowAlpha20: 'rgba(255,194,32,0.2)',
  greenAlpha10: 'rgba(46,204,113,0.1)',
  greenAlpha20: 'rgba(46,204,113,0.2)',
  redAlpha20: 'rgba(231,76,60,0.2)',
  blueAlpha10: 'rgba(77,128,255,0.1)',
  purpleAlpha12: 'rgba(155,89,182,0.12)',
  purpleAlpha15: 'rgba(155,89,182,0.15)',
  purpleAlpha25: 'rgba(155,89,182,0.25)',

  // Course theme colors
  meadow: '#2ecc71',
  volcano: '#e74c3c',
  frozen: '#3498db',
  cyber: '#9b59b6',
  grayDark: '#475569',
} as const;

export const Fonts = {
  display: 'LilitaOne_400Regular',
  body: 'Fredoka_400Regular',
  bodyMedium: 'Fredoka_500Medium',
  bodySemiBold: 'Fredoka_600SemiBold',
  bodyBold: 'Fredoka_700Bold',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 14,
  lg: 20,
  xl: 30,
  xxl: 40,
} as const;

export const BorderRadius = {
  sm: 8,
  md: 14,
  lg: 18,
  xl: 20,
  pill: 50,
  round: 9999,
} as const;

// Marble definitions matching the mockup exactly
export interface MarbleData {
  id: string;
  name: string;
  colorLight: string;
  colorDark: string;
  personality: string;
  stats: { speed: number; power: number; bounce: number; luck: number };
  /**
   * Distinct archetype shown on the betting card so every ball reads uniquely
   * (no two share a trait). Derived-by-top-stat produced duplicates like three
   * "POWER" balls; this is an explicit identity instead. The stat profile backs
   * it up (e.g. HEAVY = very low bounce) and is shown as bars on the STATS flip.
   */
  trait: { label: string; icon: string; desc: string };
}

// 8 distinct archetypes. Stats are balanced (base-strength ~19.5–21.5) so every
// ball stays viable over a course rotation; the per-course favourite (affinity)
// drives who wins each individual race. Each has a signature stat AND a clear
// weakness so the identities read differently.
export const MARBLES: MarbleData[] = [
  { id: 'rocky', name: 'Rocky', colorLight: '#ff6b6b', colorDark: '#e74c3c', personality: '"The steady one"', stats: { speed: 3, power: 5, bounce: 1, luck: 3 }, trait: { label: 'HEAVY', icon: '🪨', desc: 'Barely bounces — plows straight through obstacles' } },
  { id: 'dash', name: 'Dash', colorLight: '#74c0fc', colorDark: '#228be6', personality: '"Speed demon"', stats: { speed: 5, power: 2, bounce: 3, luck: 2 }, trait: { label: 'SPRINTER', icon: '⚡', desc: 'Fastest in a straight line / open tracks' } },
  { id: 'lucky', name: 'Lucky', colorLight: '#69db7c', colorDark: '#2ecc71', personality: '"Fortune\'s favorite"', stats: { speed: 2, power: 3, bounce: 2, luck: 5 }, trait: { label: 'CHARMED', icon: '🍀', desc: 'Rides out chaotic peg fields' } },
  { id: 'spike', name: 'Spike', colorLight: '#ffd43b', colorDark: '#ffc220', personality: '"Bounces back"', stats: { speed: 2, power: 5, bounce: 4, luck: 3 }, trait: { label: 'BRUISER', icon: '💥', desc: 'Smashes through bumpers & crowds' } },
  { id: 'nova', name: 'Nova', colorLight: '#da77f2', colorDark: '#9b59b6', personality: '"Wild card"', stats: { speed: 3, power: 2, bounce: 4, luck: 4 }, trait: { label: 'WILDCARD', icon: '🎲', desc: 'Unpredictable — bounce + luck' } },
  { id: 'frosty', name: 'Frosty', colorLight: '#ff922b', colorDark: '#e67e22', personality: '"Cool under pressure"', stats: { speed: 3, power: 2, bounce: 5, luck: 4 }, trait: { label: 'BOUNCER', icon: '🤾', desc: 'Launches off trampolines & cradles' } },
  { id: 'aqua', name: 'Aqua', colorLight: '#66d9e8', colorDark: '#17a2b8', personality: '"Smooth roller"', stats: { speed: 4, power: 1, bounce: 2, luck: 4 }, trait: { label: 'GLIDER', icon: '🌊', desc: 'Light & smooth, but shoved around in a crowd' } },
  { id: 'shadow', name: 'Shadow', colorLight: '#868e96', colorDark: '#495057', personality: '"Dark horse"', stats: { speed: 3, power: 4, bounce: 3, luck: 3 }, trait: { label: 'ALL-ROUNDER', icon: '⚖️', desc: 'No real weakness — the dark horse' } },
];
