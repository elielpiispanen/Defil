import { clamp, dist, pointToSegment } from './iso';
import type { CoverObject, SmokeCloud, Unit, Vec2 } from './types';
import { resolveCoverCandidates, type CoverSource } from './spatialHash';

const blockedScratch: CoverObject[] = [];

export interface CoverRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Axis-aligned rectangular footprint for covers with explicit width/height
 * (buildings, pillboxes, dugouts). Returns null for circle/segment covers.
 */
export function getCoverRect(c: CoverObject): CoverRect | null {
  if (c.width === undefined || c.height === undefined) return null;
  const hw = c.width * 0.5;
  const hh = c.height * 0.5;
  return { minX: c.x - hw, minY: c.y - hh, maxX: c.x + hw, maxY: c.y + hh };
}

export interface CoverEvaluation {
  coverId: string | null;
  coverKind: CoverObject['kind'] | null;
  protection: number; // 0..0.82
  flanked: boolean;
  inTrench: boolean;
}

function distanceToRect(px: number, py: number, rect: CoverRect): { dist: number; cx: number; cy: number } {
  const cx = clamp(px, rect.minX, rect.maxX);
  const cy = clamp(py, rect.minY, rect.maxY);
  if (cx === px && cy === py) {
    const left = px - rect.minX;
    const right = rect.maxX - px;
    const top = py - rect.minY;
    const bottom = rect.maxY - py;
    const m = Math.min(left, right, top, bottom);
    if (m === left) return { dist: 0, cx: rect.minX, cy: py };
    if (m === right) return { dist: 0, cx: rect.maxX, cy: py };
    if (m === top) return { dist: 0, cx: px, cy: rect.minY };
    return { dist: 0, cx: px, cy: rect.maxY };
  }
  return { dist: dist(px, py, cx, cy), cx, cy };
}

/**
 * Compute distance from a world point (px, py) to a cover object
 * (circle, segment or rectangular footprint).
 */
export function distanceToCover(
  px: number,
  py: number,
  cover: CoverObject
): { dist: number; cx: number; cy: number } {
  if (cover.x2 !== undefined && cover.y2 !== undefined) {
    const seg = pointToSegment(px, py, cover.x, cover.y, cover.x2, cover.y2);
    return { dist: Math.max(0, seg.dist - cover.radius), cx: seg.cx, cy: seg.cy };
  }
  const rect = getCoverRect(cover);
  if (rect) {
    return distanceToRect(px, py, rect);
  }
  const d = dist(px, py, cover.x, cover.y);
  return { dist: Math.max(0, d - cover.radius), cx: cover.x, cy: cover.y };
}

/**
 * Evaluate directional defilade cover for an infantry unit relative to an incoming threat position.
 *
 * - Non-directional cover (trenches, craters, mg_nests) protects 360 degrees if standing inside/adjacent.
 * - Directional cover (sandbags, walls, trees, fallen logs, vehicle wrecks, live friendly armor)
 *   protects when the cover sits between the soldier and the threat (dot product > 0.15).
 * - If the threat attacks from the open side of directional cover, the soldier is FLANKED.
 */
export function evaluateUnitCover(
  unit: Pick<Unit, 'id' | 'x' | 'y' | 'team' | 'isVehicle' | 'isStructure' | 'drill'> & {
    inForest?: boolean;
    elevationTier?: 0 | 1 | 2;
  },
  threatPos: Vec2 | null,
  covers: CoverObject[],
  friendlyVehicles: Array<Pick<Unit, 'id' | 'x' | 'y' | 'radius' | 'team' | 'hp'>> = []
): CoverEvaluation {
  if (unit.isVehicle || unit.isStructure) {
    // Armor on elevation crests receives modest hull-down defilade bonus
    const hillProt = unit.isVehicle && (unit.elevationTier ?? 0) > 0 ? (unit.elevationTier === 2 ? 0.18 : 0.12) : 0;
    return { coverId: null, coverKind: null, protection: hillProt, flanked: false, inTrench: false };
  }

  let bestProtection = 0;
  let bestCoverId: string | null = null;
  let bestKind: CoverObject['kind'] | null = null;
  let bestFlanked = false;
  let inTrench = false;

  const holdBonus = unit.drill === 'hold' ? 0.08 : 0;

  // Forest floor & tree-trunk soft cover (~35%)
  if (unit.inForest) {
    bestProtection = Math.max(bestProtection, Math.min(0.45, 0.35 + holdBonus * 0.5));
  }

  // Elevation crest hull-down baseline bonus
  if ((unit.elevationTier ?? 0) > 0) {
    const hillBase = unit.elevationTier === 2 ? 0.24 : 0.16;
    bestProtection = Math.max(bestProtection, hillBase);
  }

  for (const c of covers) {
    if (c.hp <= 0 || c.protection <= 0 || c.kind === 'drone_net') continue;
    const { dist: d, cx, cy } = distanceToCover(unit.x, unit.y, c);
    const snapRange =
      c.kind === 'trench' ||
      c.kind === 'ditch' ||
      c.kind === 'sunken_road' ||
      c.kind === 'embankment' ||
      c.kind === 'crater' ||
      c.kind === 'dugout' ||
      c.kind === 'pillbox'
        ? 24
        : 24;
    if (d > snapRange) continue;

    if (!c.directional) {
      const prot = Math.min(0.88, c.protection + holdBonus);
      if (prot > bestProtection) {
        bestProtection = prot;
        bestCoverId = c.id;
        bestKind = c.kind;
        bestFlanked = false;
        inTrench =
          (c.kind === 'trench' && !c.destroyed) ||
          (c.kind === 'ditch' && !c.destroyed) ||
          (c.kind === 'sunken_road' && !c.destroyed) ||
          (c.kind === 'dugout' && !c.destroyed) ||
          (c.kind === 'pillbox' && !c.destroyed) ||
          c.kind === 'mg_nest';
      }
      continue;
    }

    // Directional cover check against threat vector
    if (!threatPos) {
      const prot = Math.min(0.76, c.protection + holdBonus);
      if (prot > bestProtection) {
        bestProtection = prot;
        bestCoverId = c.id;
        bestKind = c.kind;
        bestFlanked = false;
      }
      continue;
    }

    const toCoverX = cx - unit.x;
    const toCoverY = cy - unit.y;
    const toCoverLen = Math.hypot(toCoverX, toCoverY);

    const toThreatX = threatPos.x - unit.x;
    const toThreatY = threatPos.y - unit.y;
    const toThreatLen = Math.hypot(toThreatX, toThreatY);

    if (toCoverLen < 1 || toThreatLen < 1) {
      const prot = Math.min(0.72, c.protection * 0.9 + holdBonus);
      if (prot > bestProtection) {
        bestProtection = prot;
        bestCoverId = c.id;
        bestKind = c.kind;
        bestFlanked = false;
      }
      continue;
    }

    const dot = (toCoverX * toThreatX + toCoverY * toThreatY) / (toCoverLen * toThreatLen);
    if (dot >= 0.15) {
      // Cover lies between soldier and enemy!
      const angleFactor = Math.min(1, 0.72 + dot * 0.28);
      const prot = Math.min(0.78, c.protection * angleFactor + holdBonus);
      if (prot > bestProtection) {
        bestProtection = prot;
        bestCoverId = c.id;
        bestKind = c.kind;
        bestFlanked = false;
      }
    } else if (bestProtection === 0) {
      // Soldier is hugging cover on the exposed side -> flanked!
      bestFlanked = true;
      bestCoverId = c.id;
      bestKind = c.kind;
    }
  }

  // Dynamic armored vehicle mobile cover (signature Defilade feature!)
  for (const veh of friendlyVehicles) {
    if (veh.id === unit.id || veh.team !== unit.team || veh.hp <= 0) continue;
    const d = dist(unit.x, unit.y, veh.x, veh.y) - veh.radius;
    if (d > 26) continue;

    if (!threatPos) {
      if (0.52 > bestProtection) {
        bestProtection = 0.52;
        bestCoverId = veh.id;
        bestKind = 'wreck';
        bestFlanked = false;
      }
      continue;
    }
    const toVehX = veh.x - unit.x;
    const toVehY = veh.y - unit.y;
    const toThreatX = threatPos.x - unit.x;
    const toThreatY = threatPos.y - unit.y;
    const vLen = Math.hypot(toVehX, toVehY) || 1;
    const tLen = Math.hypot(toThreatX, toThreatY) || 1;
    const dot = (toVehX * toThreatX + toVehY * toThreatY) / (vLen * tLen);
    if (dot >= 0.2 && 0.58 > bestProtection) {
      bestProtection = 0.58;
      bestCoverId = veh.id;
      bestKind = 'wreck';
      bestFlanked = false;
    }
  }

  return {
    coverId: bestCoverId,
    coverKind: bestKind,
    protection: bestProtection,
    flanked: bestFlanked,
    inTrench,
  };
}

/**
 * Find the best tactical cover position within `searchRadius` of `anchor`
 * positioned on the defilade (safe) side opposite `threatPos`.
 */
export function findBestCoverSlot(
  anchor: Vec2,
  threatPos: Vec2 | null,
  covers: CoverObject[],
  occupiedPoints: Vec2[],
  searchRadius: number
): Vec2 | null {
  let bestScore = -Infinity;
  let bestPos: Vec2 | null = null;

  for (const c of covers) {
    if (c.hp <= 0 || c.protection < 0.25) continue;
    const { dist: d, cx, cy } = distanceToCover(anchor.x, anchor.y, c);
    if (d > searchRadius) continue;

    let slotX = cx;
    let slotY = cy;

    if (c.directional && threatPos) {
      // Position behind the cover away from threat
      const awayX = cx - threatPos.x;
      const awayY = cy - threatPos.y;
      const len = Math.hypot(awayX, awayY) || 1;
      const offset = c.radius + 12;
      slotX = cx + (awayX / len) * offset;
      slotY = cy + (awayY / len) * offset;
    } else if (c.kind === 'trench' && c.x2 !== undefined && c.y2 !== undefined) {
      // Spread slightly along trench line to avoid bunching
      const segDx = c.x2 - c.x;
      const segDy = c.y2 - c.y;
      const segLen = Math.hypot(segDx, segDy) || 1;
      const hash = ((Math.abs(Math.sin(anchor.x * 12.9898 + anchor.y * 78.233)) * 43758.5) % 1) - 0.5;
      slotX = cx + (segDx / segLen) * hash * Math.min(28, segLen * 0.35);
      slotY = cy + (segDy / segLen) * hash * Math.min(28, segLen * 0.35);
    }

    // Penalize crowded slots
    let crowdPenalty = 0;
    for (const occ of occupiedPoints) {
      const od = dist(slotX, slotY, occ.x, occ.y);
      if (od < 20) crowdPenalty += (20 - od) * 2.5;
    }

    const score = c.protection * 130 - d * 0.65 - crowdPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestPos = { x: slotX, y: slotY };
    }
  }

  return bestPos;
}

/**
 * Check if line-of-sight between A and B is occluded by active smoke clouds.
 */
export function isSightBlockedBySmoke(a: Vec2, b: Vec2, smokes: SmokeCloud[]): boolean {
  for (const s of smokes) {
    if (s.life <= 0) continue;
    const seg = pointToSegment(s.x, s.y, a.x, a.y, b.x, b.y);
    if (seg.dist < s.radius * 0.85) {
      return true;
    }
  }
  return false;
}

/**
 * Check if a vehicle position collides with intact Anti-Tank Dragon's Teeth barriers.
 */
export function isPointBlockedByDragonsTeeth(
  x: number,
  y: number,
  unitRadius: number,
  covers: CoverSource
): boolean {
  const candidates = resolveCoverCandidates(covers, x - 64, y - 64, x + 64, y + 64, blockedScratch);
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c.kind !== 'dragons_teeth' || c.destroyed || c.hp <= 0) continue;
    const { dist: d } = distanceToCover(x, y, c);
    if (d <= unitRadius * 0.65) {
      return true;
    }
  }
  return false;
}

/**
 * Check if a ground unit or vehicle collides with an impassable steep Rock Ridge / cliff outcrop.
 */
export function isPointBlockedByRockRidge(
  x: number,
  y: number,
  unitRadius: number,
  covers: CoverSource
): boolean {
  const candidates = resolveCoverCandidates(covers, x - 96, y - 96, x + 96, y + 96, blockedScratch);
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c.kind !== 'rock_ridge' || c.destroyed || c.hp <= 0) continue;
    const { dist: d } = distanceToCover(x, y, c);
    if (d <= unitRadius * 0.55) {
      return true;
    }
  }
  return false;
}

