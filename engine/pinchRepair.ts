/**
 * Geometric pinch repair for pegs and bumpers.
 *
 * A peg/bumper whose surface sits between 0 and ~1 marble-diameter from a
 * wall, another peg, or a ramp creates a stable V-pocket that can hold a
 * marble forever. Before any physics bodies are built we close those gaps by
 * snapping the obstacle until it touches its neighbour.
 *
 * This lives in its own module (instead of inline in race.ts) because the
 * result is the PHYSICAL position of every obstacle, and the renderer must
 * draw obstacles at exactly these positions. Previously the engine repaired
 * a private copy while the renderer drew the original `track.obstacles`, so
 * on 107 of 161 tracks at least one peg was drawn somewhere a marble could
 * roll straight through, with its real collision body sitting elsewhere.
 *
 * Pure function: depends only on the track config, no physics engine, no
 * React Native. Safe to call from the engine, the renderer and Node scripts.
 */
import type { TrackConfig, ObstacleInfo } from './tracks';

const MARBLE_RADIUS = 11;
const MARBLE_DIAMETER = MARBLE_RADIUS * 2;
const PINCH_BUFFER = 4;          // extra px beyond marble diameter
const RAMP_HALF_THICKNESS = 7;   // ramp bodies are 14px thick
const WALL_HALF_THICKNESS = 25;  // side walls are 50px bodies centred on x=0 / x=W

function closestPointOnSegment(
  px: number, py: number, ax: number, ay: number, bx: number, by: number,
) {
  const abx = bx - ax, aby = by - ay;
  const apx = px - ax, apy = py - ay;
  const ab2 = abx * abx + aby * aby;
  const t = Math.max(0, Math.min(1, ab2 === 0 ? 0 : (apx * abx + apy * aby) / ab2));
  const cx = ax + t * abx, cy = ay + t * aby;
  return { dist: Math.hypot(px - cx, py - cy), cx, cy };
}

/**
 * Returns a NEW array of obstacles at their physical (collision) positions.
 * Same length and order as `track.obstacles`, so index i still refers to the
 * same peg/bumper. The input track is not mutated.
 */
export function repairObstaclePinches(
  track: Pick<TrackConfig, 'engineWidth' | 'obstacles' | 'ramps'>,
): ObstacleInfo[] {
  const W = track.engineWidth;
  const wallSurfaceL = WALL_HALF_THICKNESS;       // right edge of left wall
  const wallSurfaceR = W - WALL_HALF_THICKNESS;   // left edge of right wall

  // 1. Wall pinches: surface gap in (0, marbleDiameter + buffer) -> touch the wall.
  const repaired: ObstacleInfo[] = track.obstacles.map(o => {
    let x = o.x;
    const leftGap = (x - o.r) - wallSurfaceL;
    if (leftGap > 0 && leftGap < MARBLE_DIAMETER + PINCH_BUFFER) {
      x = wallSurfaceL + o.r;
    }
    const rightGap = wallSurfaceR - (x + o.r);
    if (rightGap > 0 && rightGap < MARBLE_DIAMETER + PINCH_BUFFER) {
      x = wallSurfaceR - o.r;
    }
    return { ...o, x };
  });

  // 2. Peg-to-peg pinches: pull the smaller peg onto the larger one
  //    (gap = -0.5px so the solver treats the pair as one cluster).
  //    Two passes so 3-peg chains converge.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < repaired.length; i++) {
      for (let j = i + 1; j < repaired.length; j++) {
        const a = repaired[i], b = repaired[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const minSafe = a.r + b.r;
        const pinchMax = minSafe + MARBLE_DIAMETER + PINCH_BUFFER;
        if (dist > minSafe && dist < pinchMax) {
          const target = minSafe - 0.5;
          const need = dist - target;
          const ux = dx / dist, uy = dy / dist;
          if (a.r <= b.r) { a.x += ux * need; a.y += uy * need; }
          else { b.x -= ux * need; b.y -= uy * need; }
        }
      }
    }
  }

  // 3. Peg-to-ramp pinches: snap the peg onto the ramp surface.
  for (const obs of repaired) {
    for (const ramp of track.ramps) {
      for (let s = 0; s < ramp.points.length - 1; s++) {
        const a = ramp.points[s], b = ramp.points[s + 1];
        const { dist, cx, cy } = closestPointOnSegment(obs.x, obs.y, a.x, a.y, b.x, b.y);
        const minSafe = obs.r + RAMP_HALF_THICKNESS;
        const pinchMax = minSafe + MARBLE_DIAMETER + PINCH_BUFFER;
        if (dist > minSafe && dist < pinchMax) {
          const ux = (obs.x - cx) / dist, uy = (obs.y - cy) / dist;
          obs.x = cx + ux * (minSafe - 0.5);
          obs.y = cy + uy * (minSafe - 0.5);
        }
      }
    }
  }

  return repaired;
}
