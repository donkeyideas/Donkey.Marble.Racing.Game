/**
 * Upper limit on windmill blade width.
 *
 * Tracks are 400 wide with 25px walls, so 350px of open width. A marble is
 * 22px across. The track generator placed "sweeper" windmills 240-340px wide
 * in the middle of the track, turning once every 10-20 seconds; several
 * hand-built tracks have 280px ones. At 340px the blade leaves 5px between
 * its tip and each wall when it is level, so for most of each turn it is a
 * slow revolving door across the whole track: marbles sit on it until it has
 * tilted far enough to open a gap, and the rising half lifts marbles back up.
 *
 * Measured with scripts/simulate-races.ts on the 101 courses that have such a
 * windmill (medium tier):
 *
 *                               as shipped    blades <= 230px
 *   sweep bar needed              31.4%          9.8%
 *   average race                  35.4s         27.4s
 *   races longer than 40s         32.6%          9.8%
 *   races ending in 20-35s        57.5%         87.9%
 *   courses needing the sweep
 *   bar in over half their races    28             8
 *
 * Across all courses, 83% of the moments where a marble made no downward
 * progress for 5 seconds were inside a windmill's sweep, almost all of them
 * one of these.
 *
 * 230px leaves 60px (2.7 marbles) beside each tip. Rotation speed is left
 * alone: also raising it made things worse (15.9% sweep), because a fast
 * blade throws marbles back up the track.
 *
 * The small fast "spinner" windmills (120-150px) are under the limit and are
 * not affected.
 *
 * Applied where track configs are produced (buildTrack / generateTrack), so
 * the physics engine, the renderer and the custom-track preview all see the
 * same blade.
 */
import type { WindmillConfig } from './tracks';

export const MAX_WINDMILL_WIDTH = 230;

export function limitWindmills(windmills: WindmillConfig[]): WindmillConfig[] {
  return windmills.map((w) =>
    w.width > MAX_WINDMILL_WIDTH ? { ...w, width: MAX_WINDMILL_WIDTH } : w,
  );
}
