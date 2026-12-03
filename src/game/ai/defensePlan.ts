import { dist } from '../iso';
import type { MapData } from '../maps';
import type { CoverObject, MapId, SmokeCloud, Team, Vec2 } from '../types';
import { getEffectiveBuildingCover } from '../buildings';
import { hasLineOfSight } from '../los';

export type GarrisonRole = 'rifle' | 'mg' | 'at' | 'sniper' | 'medic';
export type Chassis = 'infantry' | 'wheeled' | 'tracked';

export interface GarrisonSlot {
  coverId: string;
  x: number;
  y: number;
  kind: 'trench' | 'building' | 'dugout' | 'pillbox';
  /** Static base score (role-agnostic weights). */
  score: number;
  /** Static score after role multipliers. */
  roleScores: Record<GarrisonRole, number>;
  /** Visibility fraction per chassis avenue (coverage component). */
  coverageByChassis: Record<Chassis, number>;
  overwatch: number;
  protection: number;
  mutualSupport: number;
  withdrawal: number;
  exposure: number;
  strongpointId: string;
}

export interface Strongpoint {
  id: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  /** 1 = forward (farthest from enemy HQ), 3 = rear (deepest). */
  tier: 1 | 2 | 3;
  sectorId: string;
  keyCoverIds: string[];
  /** Key trench length (weighted) used by the loss rule. */
  trenchWeight: number;
  expectedThreatBearing: number;
  priority: number;
  fallbackTo: string | null;
  garrisonSlots: GarrisonSlot[];
}

export interface DefenseSector {
  id: string;
  name: string;
  strongpointIds: string[];
  reserveHub: Vec2;
  /** Angular window (radians) around the enemy HQ this sector watches. */
  bearing: number;
}

export interface DefenseAvenue {
  id: string;
  name: string;
  points: Vec2[];
  chassis: Chassis;
  weight: number;
}

export interface FortPlanItem {
  kind: 'dragons_teeth' | 'wire' | 'mg_nest' | 'drone_net';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  priority: number;
}

export interface DefensePlan {
  mapId: MapId;
  strongpoints: Strongpoint[];
  sectors: DefenseSector[];
  avenues: DefenseAvenue[];
  fortPlan: FortPlanItem[];
}

export interface DefenseHints {
  sectorNames: string[];
}

export const MAP_DEFENSE_HINTS: Record<MapId, DefenseHints> = {
  urban_crossroads: { sectorNames: ['North Boulevards', 'City Center', 'Market District', 'East Blocks', 'Rail Approach'] },
  desert_ridge: { sectorNames: ['Ridge Pass', 'Canyon Mouth', 'Refinery Flats', 'East Plateau', 'South Wadi'] },
  river_crossing: { sectorNames: ['West Bank', 'North Bridge', 'Island Town', 'South Bridge', 'East Bank'] },
  rail_yard: { sectorNames: ['Yard North', 'Sorting Yard', 'Station Core', 'Freight East', 'Yard South'] },
  eastern_trenches: { sectorNames: ['Village North', 'Trench Belt', 'Church Hill', 'Industrial East', 'South Flats'] },
};

const ROLE_LIST: GarrisonRole[] = ['rifle', 'mg', 'at', 'sniper', 'medic'];

export function roleOfKind(kind: string): GarrisonRole {
  if (kind === 'sniper' || kind === 'observer') return 'sniper';
  if (kind === 'mg_gunner' || kind === 'hmg_team') return 'mg';
  if (kind === 'at_trooper' || kind === 'javelin_team' || kind === 'atgm_team') return 'at';
  if (kind === 'medic') return 'medic';
  return 'rifle';
}

interface SeedCluster {
  x: number;
  y: number;
  radius: number;
  members: CoverObject[];
}

export function distPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function coverCenter(c: CoverObject): Vec2 {
  return c.x2 !== undefined && c.y2 !== undefined ? { x: (c.x + c.x2) * 0.5, y: (c.y + c.y2) * 0.5 } : { x: c.x, y: c.y };
}

function isDefensiveAnchor(c: CoverObject): boolean {
  return c.kind === 'trench' || c.kind === 'dugout' || c.kind === 'pillbox';
}

function isKeyGarrisonCover(c: CoverObject): boolean {
  return c.kind === 'trench' || c.kind === 'dugout' || c.kind === 'pillbox' || c.kind === 'building';
}

function segmentLength(c: CoverObject): number {
  if (c.x2 === undefined) return c.radius * 2;
  return Math.max(24, Math.hypot(c.x2 - c.x, (c.y2 ?? c.y) - c.y));
}

/**
 * Static garrison slot score (build-time, grid raycasts toward the avenues):
 * 0.35 coverage + 0.20 overwatch + 0.20 protection + 0.15 mutual support
 * + 0.10 withdrawal - exposure - hazard. Role multipliers applied afterwards.
 */
export function scoreGarrisonSlot(
  cover: CoverObject,
  strongpoint: { x: number; y: number; fallbackBearing: number },
  avenues: DefenseAvenue[],
  otherSlots: Array<{ x: number; y: number; coverId: string }>,
  covers: CoverObject[],
  weaponRange = 260
): Omit<GarrisonSlot, 'strongpointId' | 'roleScores'> & { roleScores: Record<GarrisonRole, number> } {
  const pos = coverCenter(cover);
  const smokes: SmokeCloud[] = [];
  const ignore = cover.id;

  const isBuildingLike = cover.kind !== 'trench';
  const protectionRaw = isBuildingLike
    ? getEffectiveBuildingCover({ kind: cover.kind, hp: cover.hp, maxHp: cover.maxHp, destroyed: !!cover.destroyed, protection: cover.protection })
    : (cover.protection || 0.7);
  const protection = Math.max(0, Math.min(1, (protectionRaw - 0.4) / 0.5)) * 0.7 + Math.min(0.3, (cover.hp / Math.max(1, cover.maxHp)) * 0.15 + Math.min(cover.occupantCapacity ?? 4, 8) * 0.02);

  const overwatch =
    (cover.kind === 'trench' ? 0.08 : (cover.visionBonus ?? 0) * 2 + (cover.floors ?? 1) * 0.18);

  const coverageByChassis: Record<Chassis, number> = { infantry: 0, wheeled: 0, tracked: 0 };
  let exposureHits = 0;
  let rayBudget = 16;

  for (const ave of avenues) {
    const samples: Array<{ x: number; y: number; w: number }> = [];
    for (let i = 0; i < ave.points.length - 1; i++) {
      const a = ave.points[i];
      const b = ave.points[i + 1];
      const len = Math.max(1, dist(a.x, a.y, b.x, b.y));
      const steps = Math.max(1, Math.ceil(len / 90));
      for (let s = 0; s <= steps; s++) {
        const px = a.x + (b.x - a.x) * (s / steps);
        const py = a.y + (b.y - a.y) * (s / steps);
        const d = dist(pos.x, pos.y, px, py);
        if (d <= weaponRange && d > 26) samples.push({ x: px, y: py, w: ave.weight / (steps + 1) });
        if (d < 150) exposureHits++;
      }
    }
    if (samples.length === 0) continue;
    samples.sort((p, q) => dist(pos.x, pos.y, p.x, p.y) - dist(pos.x, pos.y, q.x, q.y));
    const cap = Math.max(2, Math.floor(rayBudget / Math.max(1, avenues.length)));
    let visibleW = 0;
    let totalW = 0;
    for (const smp of samples.slice(0, cap)) {
      totalW += smp.w;
      if (hasLineOfSight(pos, smp, covers, smokes, ignore)) visibleW += smp.w;
    }
    if (totalW > 0) {
      coverageByChassis[ave.chassis] += (visibleW / totalW) * ave.weight;
    }
  }

  const coverage =
    0.5 * coverageByChassis.infantry + 0.3 * coverageByChassis.wheeled + 0.2 * coverageByChassis.tracked;

  const nearOthers = otherSlots.filter((o) => o.coverId !== cover.id && dist(o.x, o.y, pos.x, pos.y) <= 220);
  let mutualSupport = 0;
  for (const o of nearOthers.slice(0, 3)) {
    if (hasLineOfSight(pos, o, covers, smokes, ignore)) mutualSupport += 0.34;
  }
  mutualSupport = Math.min(1, mutualSupport);

  const fallbackPoint = {
    x: pos.x + Math.cos(strongpoint.fallbackBearing) * 220,
    y: pos.y + Math.sin(strongpoint.fallbackBearing) * 220,
  };
  const withdrawal = hasLineOfSight(pos, fallbackPoint, covers, smokes, ignore) ? 1 : 0.3;

  const exposure = Math.min(1, exposureHits / 14) * 0.45;
  const hazard = cover.volatileFuel ? 0.5 : 0;

  const score = Math.max(
    0,
    0.35 * coverage + 0.2 * Math.min(1, overwatch) + 0.2 * protection + 0.15 * mutualSupport + 0.1 * withdrawal - exposure - hazard
  );

  const roleScores: Record<GarrisonRole, number> = { rifle: 0, mg: 0, at: 0, sniper: 0, medic: 0 };
  roleScores.rifle = Math.max(0, 0.35 * coverage + 0.2 * Math.min(1, overwatch) + 0.2 * (protection * 1.3) + 0.15 * (mutualSupport * 1.3) + 0.1 * withdrawal - exposure - hazard);
  roleScores.mg = Math.max(0, 0.35 * (coverage * 1.6) + 0.2 * Math.min(1, overwatch) + 0.2 * protection + 0.15 * mutualSupport + 0.1 * withdrawal - exposure - hazard);
  const atAvenueCoverage = 0.4 * coverageByChassis.wheeled + 0.6 * coverageByChassis.tracked;
  const standoff = avenues.some((ave) =>
    ave.points.some((p) => {
      const d = dist(pos.x, pos.y, p.x, p.y);
      return d < weaponRange && d >= 250;
    })
  );
  roleScores.at = Math.max(0, 0.35 * (atAvenueCoverage * 2 > 1 ? 1 : atAvenueCoverage * 2) + 0.2 * Math.min(1, overwatch) + 0.2 * protection + 0.15 * mutualSupport + 0.1 * withdrawal + (standoff ? 0.08 : -0.12) - exposure - hazard);
  roleScores.sniper = Math.max(0, 0.35 * coverage + 0.2 * Math.min(1, overwatch * 2) + 0.2 * (protection * 0.5) + 0.15 * mutualSupport + 0.1 * withdrawal - exposure - hazard);
  roleScores.medic = Math.max(0, 0.35 * coverage + 0.2 * Math.min(1, overwatch) + 0.2 * protection + 0.15 * mutualSupport + 0.1 * (withdrawal * 2 > 1 ? 1 : withdrawal * 2) - exposure - hazard);

  return {
    coverId: cover.id,
    x: pos.x,
    y: pos.y,
    kind: cover.kind as GarrisonSlot['kind'],
    score,
    roleScores,
    coverageByChassis,
    overwatch,
    protection,
    mutualSupport,
    withdrawal,
    exposure,
  };
}

/**
 * Deterministic defense-plan builder. Clusters enemy-side defensive objects into
 * strongpoints (120-unit link distance), assigns sectors from the OPFOR lane anchors,
 * tiers from path distance to the enemy HQ, fallback chains within sectors, derives
 * approach avenues from roads + lane anchors, and scores static garrison slots.
 */
export function buildDefensePlan(map: MapData, covers: CoverObject[]): DefensePlan {
  const hq = map.enemyHq;
  const phq = map.playerHq;
  const maxD = dist(hq.x, hq.y, phq.x, phq.y);

  const anchors = covers.filter((c) => isDefensiveAnchor(c) && !c.destroyed && c.hp > 0 && dist(coverCenter(c).x, coverCenter(c).y, hq.x, hq.y) < maxD * 0.72);

  const parent = new Array(anchors.length).fill(0).map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const LINK = 120;
  for (let i = 0; i < anchors.length; i++) {
    const ci = coverCenter(anchors[i]);
    for (let j = i + 1; j < anchors.length; j++) {
      const cj = coverCenter(anchors[j]);
      if (dist(ci.x, ci.y, cj.x, cj.y) <= LINK) union(i, j);
    }
  }

  const clusters = new Map<number, SeedCluster>();
  anchors.forEach((c, i) => {
    const root = find(i);
    let cl = clusters.get(root);
    if (!cl) {
      cl = { x: 0, y: 0, radius: 0, members: [] };
      clusters.set(root, cl);
    }
    cl.members.push(c);
  });
  for (const cl of clusters.values()) {
    let sx = 0;
    let sy = 0;
    for (const m of cl.members) {
      const p = coverCenter(m);
      sx += p.x;
      sy += p.y;
    }
    cl.x = sx / cl.members.length;
    cl.y = sy / cl.members.length;
    for (const m of cl.members) {
      const p = coverCenter(m);
      cl.radius = Math.max(cl.radius, dist(cl.x, cl.y, p.x, p.y) + segmentLength(m) * 0.5);
    }
    cl.radius = Math.max(90, cl.radius + 36);
  }

  // Nearby buildings join the closest cluster
  const joined = new Set<number>();
  for (let ci = 0; ci < covers.length; ci++) {
    const c = covers[ci];
    if (c.kind !== 'building' || c.destroyed) continue;
    const p = coverCenter(c);
    let bestCl: SeedCluster | null = null;
    let bestD = 150;
    for (const cl of clusters.values()) {
      const d = dist(cl.x, cl.y, p.x, p.y);
      if (d < bestD) {
        bestD = d;
        bestCl = cl;
      }
    }
    if (bestCl) {
      bestCl.members.push(c);
      joined.add(ci);
    }
  }

  const lanes = map.opforFrontlineLanes;
  const hubs = map.opforReserveHubs;
  const hints = MAP_DEFENSE_HINTS[map.theme.id] ?? { sectorNames: lanes.map((_, i) => `Sector ${i + 1}`) };

  const sectorCount = lanes.length;
  const sectors: DefenseSector[] = lanes.map((lane, i) => ({
    id: `sec${i + 1}`,
    name: hints.sectorNames[i] ?? `Sector ${i + 1}`,
    strongpointIds: [],
    reserveHub: hubs[i % hubs.length],
    bearing: Math.atan2(lane.y - hq.y, lane.x - hq.x),
  }));

  const strongpoints: Strongpoint[] = [];
  let spIdx = 0;
  const sectorLetters = ['A', 'B', 'C', 'D', 'E'];
  for (const cl of clusters.values()) {
    if (cl.members.length === 0) continue;
    // Sector = lane anchor bearing closest to the bearing from HQ to this cluster
    const bearingFromHq = Math.atan2(cl.y - hq.y, cl.x - hq.x);
    let secIdx = 0;
    let bestAng = Infinity;
    for (let si = 0; si < sectors.length; si++) {
      let diff = Math.abs(sectors[si].bearing - bearingFromHq);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < bestAng) {
        bestAng = diff;
        secIdx = si;
      }
    }
    const dHq = dist(cl.x, cl.y, hq.x, hq.y);
    spIdx++;
    const spId = `sp${spIdx}`;
    const sp: Strongpoint = {
      id: spId,
      label: `${sectorLetters[secIdx % sectorLetters.length]}-${Math.floor(spIdx / sectorCount) + 1}`,
      x: cl.x,
      y: cl.y,
      radius: cl.radius,
      tier: 2,
      sectorId: sectors[secIdx].id,
      keyCoverIds: cl.members.filter(isKeyGarrisonCover).map((m) => m.id),
      trenchWeight: cl.members.filter((m) => m.kind === 'trench').reduce((acc, m) => acc + segmentLength(m), 0),
      expectedThreatBearing: Math.atan2(phq.y - cl.y, phq.x - cl.x),
      priority: 0,
      fallbackTo: null,
      garrisonSlots: [],
    };
    strongpoints.push(sp);
    sectors[secIdx].strongpointIds.push(spId);
  }

  // Tiers from path-distance-to-HQ rank within each sector (forward = farthest from HQ)
  for (const sec of sectors) {
    const members = strongpoints.filter((s) => s.sectorId === sec.id).sort((a, b) => dist(b.x, b.y, hq.x, hq.y) - dist(a.x, a.y, hq.x, hq.y));
    members.forEach((sp, idx) => {
      const frac = members.length <= 1 ? 0.5 : idx / (members.length - 1);
      sp.tier = members.length === 1 ? 2 : frac < 0.45 ? 1 : frac < 0.8 ? 2 : 3;
    });
  }

  // Fallback chains: nearest next-tier strongpoint in the same sector (toward the HQ);
  // sectors without a deeper tier fall back to the nearest strongpoint closer to the HQ.
  for (const sp of strongpoints) {
    if (sp.tier >= 3) continue;
    let best: Strongpoint | null = null;
    let bestD = Infinity;
    for (const other of strongpoints) {
      if (other.sectorId !== sp.sectorId || other.tier !== sp.tier + 1) continue;
      const d = dist(sp.x, sp.y, other.x, other.y);
      if (d < bestD) {
        bestD = d;
        best = other;
      }
    }
    if (!best) {
      const spDistHq = dist(sp.x, sp.y, hq.x, hq.y);
      for (const other of strongpoints) {
        if (other.id === sp.id) continue;
        if (other.tier === 3) {
          const d = dist(sp.x, sp.y, other.x, other.y);
          if (d < bestD) {
            bestD = d;
            best = other;
          }
        }
      }
      if (!best) {
        for (const other of strongpoints) {
          if (other.id === sp.id) continue;
          if (dist(other.x, other.y, hq.x, hq.y) >= spDistHq) continue;
          const d = dist(sp.x, sp.y, other.x, other.y);
          if (d < bestD) {
            bestD = d;
            best = other;
          }
        }
      }
    }
    sp.fallbackTo = best ? best.id : null;
  }

  // Priority: forward strongpoints covering more avenue traffic rank higher
  for (const sp of strongpoints) {
    const dHq = dist(sp.x, sp.y, hq.x, hq.y);
    const aveWeight = avenuesWeightNear(map, sp.x, sp.y);
    sp.priority = Math.round((1 - dHq / maxD) * 45 + aveWeight * 55);
  }

  // Avenues: player deploy zone -> lane anchor -> enemy HQ, split per chassis
  const chassisCycle: Chassis[] = ['infantry', 'wheeled', 'tracked', 'infantry', 'wheeled'];
  const avenues: DefenseAvenue[] = lanes.map((lane, i) => {
    const points: Vec2[] = [{ x: phq.x, y: phq.y }, { x: lane.x, y: lane.y }, { x: hq.x, y: hq.y }];
    const weight = roadFraction(map, points);
    return {
      id: `ave${i + 1}`,
      name: `${hints.sectorNames[i] ?? `Avenue ${i + 1}`} approach`,
      points,
      chassis: chassisCycle[i % chassisCycle.length],
      weight: Math.max(0.25, weight),
    };
  });

  // Static garrison slot scoring
  for (const sp of strongpoints) {
    const fallbackSp = sp.fallbackTo ? strongpoints.find((s) => s.id === sp.fallbackTo) : null;
    const fbPoint = fallbackSp ?? { x: hq.x, y: hq.y };
    const fallbackBearing = Math.atan2(fbPoint.y - sp.y, fbPoint.x - sp.x);
    const keyCovers = covers.filter((c) => sp.keyCoverIds.includes(c.id) && !c.destroyed && c.hp > 0);
    const centers = keyCovers.map((c) => ({ coverId: c.id, ...coverCenter(c) }));
    sp.garrisonSlots = keyCovers.map((c) => ({
      ...scoreGarrisonSlot(c, { x: sp.x, y: sp.y, fallbackBearing }, avenues, centers, covers),
      strongpointId: sp.id,
    }));
  }

  // Fort plan candidates
  const fortPlan: FortPlanItem[] = [];
  for (const sp of strongpoints) {
    const fbBearing = (() => {
      const fb = sp.fallbackTo ? strongpoints.find((s) => s.id === sp.fallbackTo) : null;
      const p = fb ?? hq;
      return Math.atan2(p.y - sp.y, p.x - sp.x);
    })();
    // Wire across the facing arc with a lane gap; teeth at the avenue-facing mouth
    const arcHalf = 0.7;
    const r = Math.max(90, sp.radius * 0.86);
    for (const side of [-1, 1]) {
      const a = sp.expectedThreatBearing + side * (arcHalf + 0.28);
      const ax = sp.x + Math.cos(a) * r;
      const ay = sp.y + Math.sin(a) * r;
      const bx = sp.x + Math.cos(a) * (r + 62);
      const by = sp.y + Math.sin(a) * (r + 62);
      fortPlan.push({ kind: 'wire', x: ax, y: ay, x2: bx, y2: by, priority: sp.priority });
    }
    const teethA = sp.expectedThreatBearing;
    fortPlan.push({
      kind: 'dragons_teeth',
      x: sp.x + Math.cos(teethA) * (r + 30),
      y: sp.y + Math.sin(teethA) * (r + 30),
      x2: sp.x + Math.cos(teethA + 0.5) * (r + 30),
      y2: sp.y + Math.sin(teethA + 0.5) * (r + 30),
      priority: sp.priority,
    });
    const bestSlot = sp.garrisonSlots.reduce<GarrisonSlot | null>((acc, s) => (!acc || s.score > acc.score ? s : acc), null);
    if (bestSlot) {
      fortPlan.push({ kind: 'mg_nest', x: bestSlot.x, y: bestSlot.y, priority: sp.priority });
    }
    if (sp.tier === 3) {
      const hub = sectors.find((s) => s.id === sp.sectorId)?.reserveHub ?? hq;
      fortPlan.push({ kind: 'drone_net', x: (sp.x + hub.x) * 0.5, y: (sp.y + hub.y) * 0.5, priority: Math.max(1, sp.priority - 20) });
    }
  }

  return { mapId: map.theme.id, strongpoints, sectors, avenues, fortPlan };
}

function roadFraction(map: MapData, points: Vec2[]): number {
  if (map.roads.length === 0) return 0.4;
  let near = 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.max(1, dist(a.x, a.y, b.x, b.y));
    const steps = Math.ceil(len / 80);
    for (let s = 0; s <= steps; s++) {
      const px = a.x + (b.x - a.x) * (s / steps);
      const py = a.y + (b.y - a.y) * (s / steps);
      total++;
      for (const road of map.roads) {
        let hit = false;
        for (const rp of road.points) {
          if (dist(px, py, rp.x, rp.y) <= road.width * 0.9 + 24) {
            hit = true;
            break;
          }
        }
        if (hit) {
          near++;
          break;
        }
      }
    }
  }
  return total > 0 ? near / total : 0.4;
}

function avenuesWeightNear(map: MapData, x: number, y: number): number {
  let w = 0;
  for (const lane of map.opforFrontlineLanes) {
    const d = dist(x, y, lane.x, lane.y);
    if (d < 620) w += 1 - d / 620;
  }
  return Math.min(1, w);
}

export function strongpointLabel(plan: DefensePlan, sp: Strongpoint): string {
  void plan;
  return sp.label;
}

export type DefenseTeam = Team;
