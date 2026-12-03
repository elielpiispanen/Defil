import {
  WORLD_H,
  WORLD_W,
  isPointInDeepWater,
  isPointInForest,
  isPointInMarsh,
  isPointOnIntactBridge,
  isPointOnRoad,
  isPointInShallowFord,
  type MapData,
} from './maps';
import { getCoverRect } from './cover';
import type { BridgeSpan, CoverObject, MarshZone, WeatherMode } from './types';

export type Chassis = 'infantry' | 'wheeled' | 'tracked';

export interface NavBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const NAV_CELL = 32;
const NAV_COLS = Math.floor(WORLD_W / NAV_CELL);
const NAV_ROWS = Math.floor(WORLD_H / NAV_CELL);
const NAV_SIZE = NAV_COLS * NAV_ROWS;
const SQRT2 = Math.SQRT2;
const MAX_CACHED_FIELDS = 64;

const STEP_DX = new Int8Array([1, -1, 0, 0, 1, 1, -1, -1]);
const STEP_DY = new Int8Array([0, 0, 1, -1, 1, -1, 1, -1]);
const STEP_LEN = new Float64Array([1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2]);

export function navCellIndex(x: number, y: number): number {
  const cx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(x / NAV_CELL)));
  const cy = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(y / NAV_CELL)));
  return cy * NAV_COLS + cx;
}

/**
 * 2-cell (64-unit) quantized flow-field target index. Reduces LRU cache thrashing
 * when dozens of units move toward slightly jittered destinations in the same area.
 */
export function navFlowTargetIndex(x: number, y: number): number {
  const cx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(x / NAV_CELL))) & ~1;
  const cy = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(y / NAV_CELL))) & ~1;
  return cy * NAV_COLS + cx;
}

export function coverNavBounds(c: CoverObject): NavBounds | null {
  if (c.kind === 'building' || c.kind === 'pillbox' || c.kind === 'dugout') {
    const rect = getCoverRect(c);
    if (rect) {
      return {
        minX: rect.minX - 6,
        minY: rect.minY - 6,
        maxX: rect.maxX + 6,
        maxY: rect.maxY + 6,
      };
    }
    const r = c.radius + 6;
    return { minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r };
  }
  if (c.kind === 'railcar' || c.kind === 'rock_ridge' || c.kind === 'dragons_teeth') {
    const x2 = c.x2 ?? c.x;
    const y2 = c.y2 ?? c.y;
    const markRadius = c.radius + NAV_CELL * 0.5;
    return {
      minX: Math.min(c.x, x2) - markRadius,
      minY: Math.min(c.y, y2) - markRadius,
      maxX: Math.max(c.x, x2) + markRadius,
      maxY: Math.max(c.y, y2) + markRadius,
    };
  }
  return null;
}

export function bridgeNavBounds(b: BridgeSpan): NavBounds {
  const r = b.halfLength + b.halfWidth + NAV_CELL;
  return {
    minX: b.x - r,
    minY: b.y - r,
    maxX: b.x + r,
    maxY: b.y + r,
  };
}

export function marshNavBounds(m: Pick<MarshZone, 'x' | 'y' | 'rx' | 'ry'>): NavBounds {
  const r = Math.max(m.rx, m.ry) + NAV_CELL;
  return {
    minX: m.x - r,
    minY: m.y - r,
    maxX: m.x + r,
    maxY: m.y + r,
  };
}

export function mergeNavBounds(a: NavBounds | null, b: NavBounds | null): NavBounds | null {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export class FlowField {
  public readonly integration: Float64Array;

  constructor(size: number) {
    this.integration = new Float64Array(size).fill(Infinity);
  }
}

const EMPTY_FIELD = new FlowField(NAV_SIZE);

function markCellsOverlappingRect(
  blocked: Uint8Array,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  clipCx0 = 0,
  clipCy0 = 0,
  clipCx1 = NAV_COLS - 1,
  clipCy1 = NAV_ROWS - 1
): void {
  const cx0 = Math.max(clipCx0, Math.floor(minX / NAV_CELL));
  const cx1 = Math.min(clipCx1, Math.floor(maxX / NAV_CELL));
  const cy0 = Math.max(clipCy0, Math.floor(minY / NAV_CELL));
  const cy1 = Math.min(clipCy1, Math.floor(maxY / NAV_CELL));
  for (let cy = cy0; cy <= cy1; cy++) {
    const rowBase = cy * NAV_COLS;
    for (let cx = cx0; cx <= cx1; cx++) {
      blocked[rowBase + cx] = 1;
    }
  }
}

function markCellsAlongSegment(
  blocked: Uint8Array,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  clipCx0 = 0,
  clipCy0 = 0,
  clipCx1 = NAV_COLS - 1,
  clipCy1 = NAV_ROWS - 1
): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len / (NAV_CELL * 0.5)));
  const markRadius = radius + NAV_CELL * 0.5;
  const markRadiusSq = markRadius * markRadius;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    const cx0 = Math.max(clipCx0, Math.floor((px - markRadius) / NAV_CELL));
    const cx1 = Math.min(clipCx1, Math.floor((px + markRadius) / NAV_CELL));
    const cy0 = Math.max(clipCy0, Math.floor((py - markRadius) / NAV_CELL));
    const cy1 = Math.min(clipCy1, Math.floor((py + markRadius) / NAV_CELL));
    for (let cy = cy0; cy <= cy1; cy++) {
      const wy = cy * NAV_CELL + NAV_CELL * 0.5;
      const dy = wy - py;
      const dySq = dy * dy;
      const rowBase = cy * NAV_COLS;
      for (let cx = cx0; cx <= cx1; cx++) {
        const wx = cx * NAV_CELL + NAV_CELL * 0.5;
        const dx = wx - px;
        if (dx * dx + dySq <= markRadiusSq) {
          blocked[rowBase + cx] = 1;
        }
      }
    }
  }
}

/**
 * Chassis-weighted terrain speed multiplier, mirroring computeUnitTerrainSpeedMultiplier
 * at grid resolution (weather fixed per battle).
 */
function terrainMultiplier(
  chassis: Chassis,
  onRoad: boolean,
  inMarsh: boolean,
  inForest: boolean,
  inFord: boolean,
  isMud: boolean
): number {
  if (chassis === 'infantry') {
    let mult = onRoad ? 1.12 : isMud ? 0.88 : 1.0;
    if (inFord) mult *= 0.55;
    else if (inMarsh && !onRoad) mult *= 0.68;
    return mult;
  }
  const wheeled = chassis === 'wheeled';
  if (onRoad) return wheeled ? 1.45 : 1.25;
  if (inMarsh) return wheeled ? 0.3 : 0.36;
  let mult = wheeled ? (isMud ? 0.55 : 0.72) : isMud ? 0.78 : 0.88;
  if (inForest) mult *= 0.8;
  return mult;
}

/**
 * Flow-field navigation over the 32-unit world grid with separate infantry, wheeled and
 * tracked passability. Terrain speed weights steer units along roads and streets.
 * Supports incremental rectangular patching when bridges collapse, covers are destroyed,
 * or fortifications are placed mid-battle.
 * Flow fields are Dijkstra-integrated per (chassis, quantized target cell) and LRU-cached.
 */
export class Navigation {
  public readonly cols = NAV_COLS;
  public readonly rows = NAV_ROWS;
  public readonly cell = NAV_CELL;
  /**
   * When true (compute worker active), cache misses do NOT run the Dijkstra flood on
   * the calling thread; the field arrives asynchronously via adoptExternalField and
   * flowDirection returns null (direct-steering fallback) until then.
   */
  public deferMisses = false;
  private readonly map: MapData;
  private readonly isMud: boolean;
  private readonly blocked: Record<Chassis, Uint8Array>;
  private readonly cost: Record<Chassis, Float32Array>;
  private readonly flowCache = new Map<string, FlowField>();
  private heapIdx = new Int32Array(NAV_SIZE * 2);
  private heapCost = new Float64Array(NAV_SIZE * 2);

  constructor(
    map: MapData,
    weather: WeatherMode,
    extraCovers: MapData['covers'] = [],
    bridges?: BridgeSpan[],
    marshes?: MapData['marshes']
  ) {
    this.map = map;
    this.isMud = weather === 'rain_mud';

    this.blocked = {
      infantry: new Uint8Array(NAV_SIZE),
      wheeled: new Uint8Array(NAV_SIZE),
      tracked: new Uint8Array(NAV_SIZE),
    };
    this.cost = {
      infantry: new Float32Array(NAV_SIZE).fill(1),
      wheeled: new Float32Array(NAV_SIZE).fill(1),
      tracked: new Float32Array(NAV_SIZE).fill(1),
    };

    const covers = extraCovers.length > 0 ? extraCovers : map.covers;
    const activeBridges = bridges ?? map.bridges;
    const activeMarshes = marshes ?? map.marshes;
    this.recomputeCells(0, 0, NAV_COLS - 1, NAV_ROWS - 1, covers, activeBridges, activeMarshes);
  }

  private recomputeCells(
    cx0: number,
    cy0: number,
    cx1: number,
    cy1: number,
    covers: CoverObject[],
    bridges: BridgeSpan[],
    marshes: MapData['marshes']
  ): void {
    const infBlocked = this.blocked.infantry;
    const whlBlocked = this.blocked.wheeled;
    const trkBlocked = this.blocked.tracked;
    const infCost = this.cost.infantry;
    const whlCost = this.cost.wheeled;
    const trkCost = this.cost.tracked;
    const map = this.map;
    const isMud = this.isMud;

    for (let cy = cy0; cy <= cy1; cy++) {
      const rowBase = cy * NAV_COLS;
      const wy = cy * NAV_CELL + NAV_CELL * 0.5;
      for (let cx = cx0; cx <= cx1; cx++) {
        const idx = rowBase + cx;
        const wx = cx * NAV_CELL + NAV_CELL * 0.5;

        infBlocked[idx] = 0;
        whlBlocked[idx] = 0;
        trkBlocked[idx] = 0;

        const onBridge = isPointOnIntactBridge(wx, wy, bridges) !== null;
        const onRoad = onBridge || isPointOnRoad(wx, wy, map.roads);
        const inForest = isPointInForest(wx, wy, map.forests);
        const inMarsh = !onRoad && isPointInMarsh(wx, wy, marshes);
        const inFord = isPointInShallowFord(wx, wy, map.waterZones);
        const inDeepWaterInf = isPointInDeepWater(
          wx,
          wy,
          map.waterZones,
          bridges,
          false,
          map.riverIslands
        );
        const inDeepWaterVeh = isPointInDeepWater(
          wx,
          wy,
          map.waterZones,
          bridges,
          true,
          map.riverIslands
        );

        if (inDeepWaterInf && !inFord) infBlocked[idx] = 1;
        if (inDeepWaterVeh) {
          whlBlocked[idx] = 1;
          trkBlocked[idx] = 1;
        }

        if (onRoad) {
          infCost[idx] = 1 / 1.12;
          whlCost[idx] = 1 / 1.45;
          trkCost[idx] = 1 / 1.25;
        } else {
          infCost[idx] = 1 / terrainMultiplier('infantry', false, inMarsh, inForest, inFord, isMud);
          whlCost[idx] = 1 / terrainMultiplier('wheeled', false, inMarsh, inForest, false, isMud);
          trkCost[idx] = 1 / terrainMultiplier('tracked', false, inMarsh, inForest, false, isMud);
        }
      }
    }

    const regionMinX = cx0 * NAV_CELL;
    const regionMinY = cy0 * NAV_CELL;
    const regionMaxX = (cx1 + 1) * NAV_CELL;
    const regionMaxY = (cy1 + 1) * NAV_CELL;

    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      if (c.destroyed || c.hp <= 0) continue;
      const b = coverNavBounds(c);
      if (!b) continue;
      if (b.maxX < regionMinX || b.minX > regionMaxX || b.maxY < regionMinY || b.minY > regionMaxY) {
        continue;
      }

      if (c.kind === 'building' || c.kind === 'pillbox' || c.kind === 'dugout') {
        markCellsOverlappingRect(infBlocked, b.minX, b.minY, b.maxX, b.maxY, cx0, cy0, cx1, cy1);
        markCellsOverlappingRect(whlBlocked, b.minX, b.minY, b.maxX, b.maxY, cx0, cy0, cx1, cy1);
        markCellsOverlappingRect(trkBlocked, b.minX, b.minY, b.maxX, b.maxY, cx0, cy0, cx1, cy1);
      } else if (c.kind === 'railcar' || c.kind === 'rock_ridge') {
        const x2 = c.x2 ?? c.x;
        const y2 = c.y2 ?? c.y;
        markCellsAlongSegment(infBlocked, c.x, c.y, x2, y2, c.radius, cx0, cy0, cx1, cy1);
        markCellsAlongSegment(whlBlocked, c.x, c.y, x2, y2, c.radius, cx0, cy0, cx1, cy1);
        markCellsAlongSegment(trkBlocked, c.x, c.y, x2, y2, c.radius, cx0, cy0, cx1, cy1);
      } else if (c.kind === 'dragons_teeth') {
        const x2 = c.x2 ?? c.x;
        const y2 = c.y2 ?? c.y;
        markCellsAlongSegment(whlBlocked, c.x, c.y, x2, y2, c.radius, cx0, cy0, cx1, cy1);
        markCellsAlongSegment(trkBlocked, c.x, c.y, x2, y2, c.radius, cx0, cy0, cx1, cy1);
      }
    }
  }

  /**
   * Incrementally re-evaluates navigation cells overlapping `bounds` (plus a 1-cell margin)
   * against current covers, bridges, and marshes, then invalidates cached flow fields.
   */
  public patchRegion(
    bounds: NavBounds,
    covers: CoverObject[],
    bridges: BridgeSpan[] = this.map.bridges,
    marshes: MapData['marshes'] = this.map.marshes
  ): void {
    const cx0 = Math.max(0, Math.floor(bounds.minX / NAV_CELL) - 1);
    const cy0 = Math.max(0, Math.floor(bounds.minY / NAV_CELL) - 1);
    const cx1 = Math.min(NAV_COLS - 1, Math.floor(bounds.maxX / NAV_CELL) + 1);
    const cy1 = Math.min(NAV_ROWS - 1, Math.floor(bounds.maxY / NAV_CELL) + 1);
    if (cx0 > cx1 || cy0 > cy1) return;
    this.recomputeCells(cx0, cy0, cx1, cy1, covers, bridges, marshes);
    this.clearCache();
  }

  public chassisOf(isVehicle: boolean, isWheeled: boolean): Chassis {
    if (!isVehicle) return 'infantry';
    return isWheeled ? 'wheeled' : 'tracked';
  }

  public cellIndexAt(x: number, y: number): number {
    return navCellIndex(x, y);
  }

  public flowTargetIndexAt(x: number, y: number): number {
    return navFlowTargetIndex(x, y);
  }

  public isBlocked(chassis: Chassis, x: number, y: number): boolean {
    return this.blocked[chassis][this.cellIndexAt(x, y)] === 1;
  }

  public hasFlow(chassis: Chassis, targetX: number, targetY: number): boolean {
    return this.flowCache.has(`${chassis}:${this.flowTargetIndexAt(targetX, targetY)}`);
  }

  public clearCache(): void {
    this.flowCache.clear();
  }

  public get cacheSize(): number {
    return this.flowCache.size;
  }

  /**
   * Build (or fetch) the Dijkstra-integrated flow field toward the quantized target cell.
   */
  public getFlow(chassis: Chassis, targetX: number, targetY: number): FlowField {
    const targetIdx = this.flowTargetIndexAt(targetX, targetY);
    const key = `${chassis}:${targetIdx}`;
    const cached = this.flowCache.get(key);
    if (cached) {
      this.flowCache.delete(key);
      this.flowCache.set(key, cached);
      return cached;
    }
    if (this.deferMisses) return EMPTY_FIELD;

    const field = new FlowField(NAV_SIZE);
    const blockedArr = this.blocked[chassis];
    const costArr = this.cost[chassis];
    const integration = field.integration;

    let heapIdx = this.heapIdx;
    let heapCost = this.heapCost;
    let heapLen = 0;

    const push = (idx: number, cost: number): void => {
      if (heapLen >= heapIdx.length) {
        const nextIdx = new Int32Array(heapIdx.length * 2);
        const nextCost = new Float64Array(heapCost.length * 2);
        nextIdx.set(heapIdx);
        nextCost.set(heapCost);
        heapIdx = nextIdx;
        heapCost = nextCost;
        this.heapIdx = nextIdx;
        this.heapCost = nextCost;
      }
      let i = heapLen++;
      heapIdx[i] = idx;
      heapCost[i] = cost;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heapCost[parent] <= cost) break;
        heapIdx[i] = heapIdx[parent];
        heapCost[i] = heapCost[parent];
        heapIdx[parent] = idx;
        heapCost[parent] = cost;
        i = parent;
      }
    };

    // Seed from quantized target cell, or nearest unblocked neighbor if quantization hit a wall
    const seedIdx = blockedArr[targetIdx] !== 1 ? targetIdx : this.findUnblockedSeed(blockedArr, targetIdx);
    if (seedIdx >= 0) {
      integration[seedIdx] = 0;
      push(seedIdx, 0);
    }

    while (heapLen > 0) {
      const cur = heapIdx[0];
      const poppedCost = heapCost[0];
      heapLen--;
      if (heapLen > 0) {
        const lastIdx = heapIdx[heapLen];
        const lastCost = heapCost[heapLen];
        let i = 0;
        for (;;) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let m = i;
          let mc = lastCost;
          if (l < heapLen && heapCost[l] < mc) {
            m = l;
            mc = heapCost[l];
          }
          if (r < heapLen && heapCost[r] < mc) {
            m = r;
          }
          if (m === i) break;
          heapIdx[i] = heapIdx[m];
          heapCost[i] = heapCost[m];
          i = m;
        }
        heapIdx[i] = lastIdx;
        heapCost[i] = lastCost;
      }

      if (poppedCost > integration[cur]) continue;
      const curCost = integration[cur];
      const curCellCost = costArr[cur];
      const cx = cur % NAV_COLS;
      const cy = (cur - cx) / NAV_COLS;

      for (let d = 0; d < 8; d++) {
        const sx = STEP_DX[d];
        const sy = STEP_DY[d];
        const nx = cx + sx;
        const ny = cy + sy;
        if (nx < 0 || nx >= NAV_COLS || ny < 0 || ny >= NAV_ROWS) continue;
        const nIdx = ny * NAV_COLS + nx;
        if (blockedArr[nIdx] === 1) continue;
        if (sx !== 0 && sy !== 0) {
          if (
            blockedArr[cy * NAV_COLS + nx] === 1 ||
            blockedArr[ny * NAV_COLS + cx] === 1
          ) {
            continue;
          }
        }
        const newCost = curCost + (curCellCost + costArr[nIdx]) * 0.5 * STEP_LEN[d];
        if (newCost < integration[nIdx]) {
          integration[nIdx] = newCost;
          push(nIdx, newCost);
        }
      }
    }

    this.cacheField(key, field);
    return field;
  }

  private findUnblockedSeed(blockedArr: Uint8Array, idx: number): number {
    const cx = idx % NAV_COLS;
    const cy = (idx - cx) / NAV_COLS;
    for (let d = 0; d < 8; d++) {
      const nx = cx + STEP_DX[d];
      const ny = cy + STEP_DY[d];
      if (nx < 0 || nx >= NAV_COLS || ny < 0 || ny >= NAV_ROWS) continue;
      const nIdx = ny * NAV_COLS + nx;
      if (blockedArr[nIdx] !== 1) return nIdx;
    }
    return -1;
  }

  private cacheField(key: string, field: FlowField): void {
    this.flowCache.set(key, field);
    if (this.flowCache.size > MAX_CACHED_FIELDS) {
      const oldest = this.flowCache.keys().next().value;
      if (oldest !== undefined) this.flowCache.delete(oldest);
    }
  }

  /**
   * Installs a Dijkstra-integrated field computed off-thread (compute worker) into the
   * local LRU cache so subsequent flowDirection calls answer synchronously.
   */
  public adoptExternalField(chassis: Chassis, targetIdx: number, integration: Float64Array): void {
    if (integration.length !== NAV_SIZE) return;
    const field = new FlowField(NAV_SIZE);
    field.integration.set(integration);
    this.cacheField(`${chassis}:${targetIdx}`, field);
  }

  /**
   * Local flow direction at (fromX, fromY) toward (targetX, targetY), or null when the
   * unit is at/near the target cell or no navigable path exists (caller falls back to
   * direct steering).
   */
  public flowDirection(
    chassis: Chassis,
    fromX: number,
    fromY: number,
    targetX: number,
    targetY: number
  ): { x: number; y: number } | null {
    const field = this.getFlow(chassis, targetX, targetY);
    const blockedArr = this.blocked[chassis];
    const costArr = this.cost[chassis];
    const fromIdx = this.cellIndexAt(fromX, fromY);
    const fromInt = field.integration[fromIdx];
    if (!isFinite(fromInt)) return null;
    const targetIdx = this.flowTargetIndexAt(targetX, targetY);
    if (fromIdx === targetIdx || fromInt === 0) return null;

    const cx = fromIdx % NAV_COLS;
    const cy = (fromIdx - cx) / NAV_COLS;
    let bestCost = fromInt;
    let bestDx = 0;
    let bestDy = 0;
    let found = false;
    for (let d = 0; d < 8; d++) {
      const sx = STEP_DX[d];
      const sy = STEP_DY[d];
      const nx = cx + sx;
      const ny = cy + sy;
      if (nx < 0 || nx >= NAV_COLS || ny < 0 || ny >= NAV_ROWS) continue;
      const nIdx = ny * NAV_COLS + nx;
      if (blockedArr[nIdx] === 1) continue;
      if (sx !== 0 && sy !== 0) {
        if (blockedArr[cy * NAV_COLS + nx] === 1 || blockedArr[ny * NAV_COLS + cx] === 1) continue;
      }
      const total = field.integration[nIdx] + costArr[nIdx] * STEP_LEN[d] * 0.5;
      if (total < bestCost) {
        bestCost = total;
        bestDx = sx;
        bestDy = sy;
        found = true;
      }
    }
    if (!found) return null;
    const len = Math.hypot(bestDx, bestDy);
    return { x: bestDx / len, y: bestDy / len };
  }
}
