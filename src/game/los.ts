import type { CoverObject, SmokeCloud, Vec2 } from './types';
import { resolveCoverCandidates, type CoverSource } from './spatialHash';

const rayScratch: CoverObject[] = [];

/**
 * Slab-method entry t for a segment crossing an axis-aligned rectangle, or null if no hit.
 */
function segmentRectEntryT(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  if (Math.abs(dx) < 1e-6) {
    if (x0 < minX || x0 > maxX) return null;
  } else {
    let ta = (minX - x0) / dx;
    let tb = (maxX - x0) / dx;
    if (ta > tb) {
      const tmp = ta;
      ta = tb;
      tb = tmp;
    }
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  if (Math.abs(dy) < 1e-6) {
    if (y0 < minY || y0 > maxY) return null;
  } else {
    let ta = (minY - y0) / dy;
    let tb = (maxY - y0) / dy;
    if (ta > tb) {
      const tmp = ta;
      ta = tb;
      tb = tmp;
    }
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

export interface LosRayResult {
  endX: number;
  endY: number;
  blocked: boolean;
  dist: number;
}

/**
 * Computes distance from a point to a line segment and parametric t in [0, 1].
 */
function pointToSegmentInfo(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { distSq: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    const ex = px - ax;
    const ey = py - ay;
    return { distSq: ex * ex + ey * ey, t: 0 };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return { distSq: ex * ex + ey * ey, t };
}

/**
 * Raycasts from (x0, y0) to (x1, y1) against sight-blocking covers (intact buildings,
 * steel railcars) and active smoke clouds. Ignores a specific cover ID (e.g., the building
 * a garrisoned unit is firing out of).
 */
export function raycastLineOfSight(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  covers: CoverSource,
  smokes: SmokeCloud[],
  ignoreCoverId?: string | null
): LosRayResult {
  const fullDist = Math.hypot(x1 - x0, y1 - y0);
  if (fullDist < 1) {
    return { endX: x1, endY: y1, blocked: false, dist: 0 };
  }

  let bestT = 1;
  let blocked = false;

  const candidates = resolveCoverCandidates(covers, x0, y0, x1, y1, rayScratch);

  const segIntersectT = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number
  ): number | null => {
    const rX = bx - ax;
    const rY = by - ay;
    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-6) return null;
    const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
    const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
    if (t > 0.04 && t < 0.96 && u >= 0 && u <= 1) {
      return t;
    }
    return null;
  };

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c.blocksSight || c.destroyed || c.hp <= 0) continue;
    if (ignoreCoverId && c.id === ignoreCoverId) continue;

    if (c.x2 !== undefined && c.y2 !== undefined) {
      const hitT = segIntersectT(x0, y0, x1, y1, c.x, c.y, c.x2, c.y2);
      if (hitT !== null && hitT < bestT) {
        bestT = hitT;
        blocked = true;
      }
      continue;
    }

    if (c.width !== undefined && c.height !== undefined) {
      const hw = c.width * 0.5;
      const hh = c.height * 0.5;
      const hitT = segmentRectEntryT(x0, y0, x1, y1, c.x - hw, c.y - hh, c.x + hw, c.y + hh);
      if (hitT !== null && hitT > 0.03 && hitT < 0.97 && hitT < bestT) {
        bestT = hitT;
        blocked = true;
      }
      continue;
    }

    // Quick bounding check
    const r = Math.max(12, c.radius * 0.84);
    const info = pointToSegmentInfo(c.x, c.y, x0, y0, x1, y1);
    if (info.t <= 0.03 || info.t >= 0.97) continue;
    if (info.distSq < r * r) {
      // Back off slightly to obstacle edge
      const hitT = Math.max(0.02, info.t - r / fullDist);
      if (hitT < bestT) {
        bestT = hitT;
        blocked = true;
      }
    }
  }

  for (let i = 0; i < smokes.length; i++) {
    const sm = smokes[i];
    if (sm.life <= 0) continue;
    const r = sm.radius * 0.72;
    const info = pointToSegmentInfo(sm.x, sm.y, x0, y0, x1, y1);
    if (info.t <= 0.04 || info.t >= 0.96) continue;
    if (info.distSq < r * r) {
      const hitT = Math.max(0.02, info.t - (r * 0.5) / fullDist);
      if (hitT < bestT) {
        bestT = hitT;
        blocked = true;
      }
    }
  }

  return {
    endX: x0 + (x1 - x0) * bestT,
    endY: y0 + (y1 - y0) * bestT,
    blocked,
    dist: fullDist * bestT,
  };
}

export function hasLineOfSight(
  a: Vec2,
  b: Vec2,
  covers: CoverSource,
  smokes: SmokeCloud[],
  ignoreCoverId?: string | null
): boolean {
  return !raycastLineOfSight(a.x, a.y, b.x, b.y, covers, smokes, ignoreCoverId).blocked;
}

/**
 * Generates an angular raycast fan for the tactical [V] LoS overlay.
 */
export function computeLosFan(
  originX: number,
  originY: number,
  range: number,
  facing: number,
  halfAngle: number,
  rayCount: number,
  covers: CoverSource,
  smokes: SmokeCloud[],
  ignoreCoverId?: string | null
): Array<{
  angle: number;
  clearEnd: Vec2;
  fullEnd: Vec2;
  blocked: boolean;
}> {
  const results: Array<{
    angle: number;
    clearEnd: Vec2;
    fullEnd: Vec2;
    blocked: boolean;
  }> = [];

  const isFullCircle = halfAngle >= Math.PI - 0.05;
  const steps = Math.max(6, rayCount);
  for (let i = 0; i < steps; i++) {
    const frac = isFullCircle ? i / steps : steps === 1 ? 0.5 : i / (steps - 1);
    const angle = isFullCircle
      ? facing + frac * Math.PI * 2
      : facing - halfAngle + frac * (halfAngle * 2);
    const fx = originX + Math.cos(angle) * range;
    const fy = originY + Math.sin(angle) * range;
    const hit = raycastLineOfSight(originX, originY, fx, fy, covers, smokes, ignoreCoverId);
    results.push({
      angle,
      clearEnd: { x: hit.endX, y: hit.endY },
      fullEnd: { x: fx, y: fy },
      blocked: hit.blocked,
    });
  }

  return results;
}
