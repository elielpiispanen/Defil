import { dist } from '../iso';
import type { CoverObject, Unit } from '../types';
import { roleOfKind, type DefensePlan, type GarrisonRole, type GarrisonSlot } from './defensePlan';

export interface GarrisonReservation {
  unitId: string;
  coverId: string;
  expires: number;
}

const DEFAULT_RESERVATION_TTL = 20;

/** 1 when the contact lies within ±60° of the expected threat bearing, else 0.35. */
export function contactAlignment(
  slot: GarrisonSlot,
  threatBearing: number,
  contactPos: { x: number; y: number }
): number {
  const bearing = Math.atan2(contactPos.y - slot.y, contactPos.x - slot.x);
  let diff = Math.abs(bearing - threatBearing);
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return diff <= Math.PI / 3 ? 1 : 0.35;
}

export function damageStageOf(cover: CoverObject): 'intact' | 'breached' | 'gutted' {
  const frac = cover.hp / Math.max(1, cover.maxHp);
  if (frac <= 0.35) return 'gutted';
  if (frac <= 0.7) return 'breached';
  return 'intact';
}

/** Role-independent runtime scoring shared by the picker and tests. */
export function scoreRuntimeSlot(
  slot: GarrisonSlot,
  threatBearing: number,
  role: GarrisonRole,
  occupancy: number,
  capacity: number,
  contactPos: { x: number; y: number } | null,
  unitPos: { x: number; y: number },
  damageStage: 'intact' | 'breached' | 'gutted'
): number {
  const roleScore = slot.roleScores[role] ?? slot.score;
  const capacityFactor = 1 - Math.min(1, occupancy / Math.max(1, capacity));
  const contactAlign = contactPos ? contactAlignment(slot, threatBearing, contactPos) : 0.7;
  const travel = dist(unitPos.x, unitPos.y, slot.x, slot.y);
  const damagePenalty = damageStage === 'gutted' ? 0.5 : damageStage === 'breached' ? 0.25 : 0;
  return roleScore * capacityFactor * contactAlign - travel * 0.0012 - damagePenalty;
}

export interface PickContext {
  now: number;
  covers: CoverObject[];
  contactPos: { x: number; y: number } | null;
  /** Live occupant count per cover id (reserved seats are added internally). */
  occupancyOf: (coverId: string) => number;
  /** Optional id→cover index; avoids O(slots × covers) scans in hot paths. */
  coverById?: Map<string, CoverObject>;
  /** Optional strongpoint-level filter (e.g. defense-depth tier caps). */
  filterSlot?: (sp: { tier: 1 | 2 | 3 }, slot: GarrisonSlot) => boolean;
}

export interface PickResult {
  slot: GarrisonSlot;
  cover: CoverObject;
  score: number;
}

export class GarrisonPicker {
  public reservations = new Map<string, GarrisonReservation>();
  private reservedCounts = new Map<string, number>();

  public prune(now: number): void {
    for (const [unitId, res] of this.reservations) {
      if (res.expires <= now) this.release(unitId);
    }
  }

  public reserve(unitId: string, coverId: string, now: number, ttl = DEFAULT_RESERVATION_TTL): void {
    this.release(unitId);
    this.reservations.set(unitId, { unitId, coverId, expires: now + ttl });
    this.reservedCounts.set(coverId, (this.reservedCounts.get(coverId) ?? 0) + 1);
  }

  public release(unitId: string): void {
    const res = this.reservations.get(unitId);
    if (!res) return;
    const count = (this.reservedCounts.get(res.coverId) ?? 1) - 1;
    if (count <= 0) this.reservedCounts.delete(res.coverId);
    else this.reservedCounts.set(res.coverId, count);
    this.reservations.delete(unitId);
  }

  public reservedCountOf(coverId: string): number {
    return this.reservedCounts.get(coverId) ?? 0;
  }

  public reservationOf(unitId: string): GarrisonReservation | undefined {
    return this.reservations.get(unitId);
  }

  public clear(): void {
    this.reservations.clear();
    this.reservedCounts.clear();
  }

  public pick(
    unit: Unit,
    plan: DefensePlan,
    ctx: PickContext,
    maxTravel = 900
  ): PickResult | null {
    this.prune(ctx.now);
    const role = roleOfKind(unit.kind);
    let best: PickResult | null = null;
    let bestScore = -Infinity;
    for (const sp of plan.strongpoints) {
      for (const slot of sp.garrisonSlots) {
        if (ctx.filterSlot && !ctx.filterSlot(sp, slot)) continue;
        const cover = ctx.coverById ? ctx.coverById.get(slot.coverId) : ctx.covers.find((c) => c.id === slot.coverId);
        if (!cover || cover.destroyed || cover.hp <= 0) continue;
        const travel = dist(unit.x, unit.y, slot.x, slot.y);
        if (travel > maxTravel) continue;
        const occupancy = ctx.occupancyOf(slot.coverId) + this.reservedCountOf(slot.coverId);
        const capacity = cover.occupantCapacity ?? 4;
        if (occupancy >= capacity) continue;
        const stage = damageStageOf(cover);
        if (stage === 'gutted') continue;
        const score = scoreRuntimeSlot(
          slot,
          sp.expectedThreatBearing,
          role,
          occupancy,
          capacity,
          ctx.contactPos,
          unit,
          stage
        );
        if (score > bestScore) {
          bestScore = score;
          best = { slot, cover, score };
        }
      }
    }
    return best;
  }
}
