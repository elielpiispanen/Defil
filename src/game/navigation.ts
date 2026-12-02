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
import type { WeatherMode } from './types';

export type Chassis = 'infantry' | 'wheeled' | 'tracked';

export const NAV_CELL = 32;
const NAV_COLS = Math.floor(WORLD_W / NAV_CELL);
const NAV_ROWS = Math.floor(WORLD_H / NAV_CELL);
const SQRT2 = Math.SQRT2;
const MAX_CACHED_FIELDS = 16;

const DIAGONAL_STEPS: Array<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

export function navCellIndex(x: number, y: number): number {
  const cx = Math.max(0, Math.min(NAV_COLS - 1, Math.floor(x / NAV_CELL)));
  const cy = Math.max(0, Math.min(NAV_ROWS - 1, Math.floor(y / NAV_CELL)));
  return cy * NAV_COLS + cx;
}

export class FlowField {
  public readonly integration: Float64Array;

  constructor(size: number) {
    this.integration = new Float64Array(size).fill(Infinity);
  }
}

const EMPTY_FIELD = new FlowField(NAV_COLS * NAV_ROWS);

function markCellsOverlappingRect(
  blocked: Uint8Array,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): void {
  const cx0 = Math.max(0, Math.floor(minX / NAV_CELL));
  const cx1 = Math.min(NAV_COLS - 1, Math.floor(maxX / NAV_CELL));
  const cy0 = Math.max(0, Math.floor(minY / NAV_CELL));
  const cy1 = Math.min(NAV_ROWS - 1, Math.floor(maxY / NAV_CELL));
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
  radius: number
): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len / (NAV_CELL * 0.5)));
  const markRadius = radius + NAV_CELL * 0.5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    const cx0 = Math.max(0, Math.floor((px - markRadius) / NAV_CELL));
    const cx1 = Math.min(NAV_COLS - 1, Math.floor((px + markRadius) / NAV_CELL));
    const cy0 = Math.max(0, Math.floor((py - markRadius) / NAV_CELL));
    const cy1 = Math.min(NAV_ROWS - 1, Math.floor((py + markRadius) / NAV_CELL));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const wx = cx * NAV_CELL + NAV_CELL * 0.5;
        const wy = cy * NAV_CELL + NAV_CELL * 0.5;
        if (Math.hypot(wx - px, wy - py) <= markRadius) {
          blocked[cy * NAV_COLS + cx] = 1;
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
 * Flow fields are Dijkstra-integrated per (chassis, target cell) and LRU-cached.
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
  private readonly blocked: Record<Chassis, Uint8Array>;
  private readonly cost: Record<Chassis, Float32Array>;
  private readonly flowCache = new Map<string, FlowField>();

  constructor(map: MapData, weather: WeatherMode, extraCovers: MapData['covers'] = []) {
    const size = NAV_COLS * NAV_ROWS;
    const blockAll = new Uint8Array(size);
    const blockVehicles = new Uint8Array(size);
    this.blocked = {
      infantry: blockAll,
      wheeled: new Uint8Array(size),
      tracked: new Uint8Array(size),
    };
    this.cost = {
      infantry: new Float32Array(size).fill(1),
      wheeled: new Float32Array(size).fill(1),
      tracked: new Float32Array(size).fill(1),
    };

    const covers = extraCovers.length > 0 ? extraCovers : map.covers;
    const isMud = weather === 'rain_mud';

    for (const c of covers) {
      if (c.kind === 'building' || c.kind === 'pillbox' || c.kind === 'dugout') {
        const rect = getCoverRect(c);
        if (rect) {
          markCellsOverlappingRect(
            blockAll,
            rect.minX - 6,
            rect.minY - 6,
            rect.maxX + 6,
            rect.maxY + 6
          );
        }
        continue;
      }
      if (c.kind === 'railcar') {
        markCellsAlongSegment(blockAll, c.x, c.y, c.x2 ?? c.x, c.y2 ?? c.y, c.radius);
        continue;
      }
      if (c.kind === 'rock_ridge' && !c.destroyed && c.hp > 0) {
        markCellsAlongSegment(blockAll, c.x, c.y, c.x2 ?? c.x, c.y2 ?? c.y, c.radius);
        continue;
      }
      if (c.kind === 'dragons_teeth' && !c.destroyed && c.hp > 0) {
        markCellsAlongSegment(blockVehicles, c.x, c.y, c.x2 ?? c.x, c.y2 ?? c.y, c.radius);
        continue;
      }
    }

    for (let i = 0; i < size; i++) {
      this.blocked.wheeled[i] = blockAll[i] | blockVehicles[i];
      this.blocked.tracked[i] = this.blocked.wheeled[i];
    }

    for (let cy = 0; cy < NAV_ROWS; cy++) {
      for (let cx = 0; cx < NAV_COLS; cx++) {
        const idx = cy * NAV_COLS + cx;
        const wx = cx * NAV_CELL + NAV_CELL * 0.5;
        const wy = cy * NAV_CELL + NAV_CELL * 0.5;
        const onBridge = isPointOnIntactBridge(wx, wy, map.bridges) !== null;
        const onRoad = onBridge || isPointOnRoad(wx, wy, map.roads);
        const inForest = isPointInForest(wx, wy, map.forests);
        const inMarsh = !onRoad && isPointInMarsh(wx, wy, map.marshes);
        const inFord = isPointInShallowFord(wx, wy, map.waterZones);
        const inDeepWaterInf = isPointInDeepWater(
          wx,
          wy,
          map.waterZones,
          map.bridges,
          false,
          map.riverIslands
        );
        const inDeepWaterVeh = isPointInDeepWater(
          wx,
          wy,
          map.waterZones,
          map.bridges,
          true,
          map.riverIslands
        );

        if (inDeepWaterInf && !inFord) this.blocked.infantry[idx] = 1;
        if (inDeepWaterVeh) {
          this.blocked.wheeled[idx] = 1;
          this.blocked.tracked[idx] = 1;
        }

        if (onRoad) {
          this.cost.infantry[idx] = 1 / 1.12;
          this.cost.wheeled[idx] = 1 / 1.45;
          this.cost.tracked[idx] = 1 / 1.25;
        } else {
          this.cost.infantry[idx] = 1 / terrainMultiplier('infantry', false, inMarsh, inForest, inFord, isMud);
          this.cost.wheeled[idx] = 1 / terrainMultiplier('wheeled', false, inMarsh, inForest, false, isMud);
          this.cost.tracked[idx] = 1 / terrainMultiplier('tracked', false, inMarsh, inForest, false, isMud);
        }
      }
    }
  }

  public chassisOf(isVehicle: boolean, isWheeled: boolean): Chassis {
    if (!isVehicle) return 'infantry';
    return isWheeled ? 'wheeled' : 'tracked';
  }

  public cellIndexAt(x: number, y: number): number {
    return navCellIndex(x, y);
  }

  public isBlocked(chassis: Chassis, x: number, y: number): boolean {
    return this.blocked[chassis][this.cellIndexAt(x, y)] === 1;
  }

  public hasFlow(chassis: Chassis, targetX: number, targetY: number): boolean {
    return this.flowCache.has(`${chassis}:${this.cellIndexAt(targetX, targetY)}`);
  }

  public clearCache(): void {
    this.flowCache.clear();
  }

  /**
   * Build (or fetch) the Dijkstra-integrated flow field toward the target cell.
   */
  public getFlow(chassis: Chassis, targetX: number, targetY: number): FlowField {
    const targetIdx = this.cellIndexAt(targetX, targetY);
    const key = `${chassis}:${targetIdx}`;
    const cached = this.flowCache.get(key);
    if (cached) {
      this.flowCache.delete(key);
      this.flowCache.set(key, cached);
      return cached;
    }
    if (this.deferMisses) return EMPTY_FIELD;

    const field = new FlowField(NAV_COLS * NAV_ROWS);
    const blockedArr = this.blocked[chassis];
    const costArr = this.cost[chassis];
    const integration = field.integration;

    const heapIdx: number[] = [];
    const heapCost: number[] = [];
    const push = (idx: number, cost: number): void => {
      heapIdx.push(idx);
      heapCost.push(cost);
      let i = heapIdx.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heapCost[parent] <= heapCost[i]) break;
        const ti = heapIdx[parent];
        const tc = heapCost[parent];
        heapIdx[parent] = heapIdx[i];
        heapCost[parent] = heapCost[i];
        heapIdx[i] = ti;
        heapCost[i] = tc;
        i = parent;
      }
    };
    const pop = (): number => {
      const top = heapIdx[0];
      const lastIdx = heapIdx.pop() as number;
      const lastCost = heapCost.pop() as number;
      if (heapIdx.length > 0) {
        heapIdx[0] = lastIdx;
        heapCost[0] = lastCost;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heapIdx.length && heapCost[l] < heapCost[m]) m = l;
          if (r < heapIdx.length && heapCost[r] < heapCost[m]) m = r;
          if (m === i) break;
          const ti = heapIdx[m];
          const tc = heapCost[m];
          heapIdx[m] = heapIdx[i];
          heapCost[m] = heapCost[i];
          heapIdx[i] = ti;
          heapCost[i] = tc;
          i = m;
        }
      }
      return top;
    };

    if (blockedArr[targetIdx] !== 1) {
      integration[targetIdx] = 0;
      push(targetIdx, 0);
    }

    while (heapIdx.length > 0) {
      const cur = pop();
      const curCost = integration[cur];
      if (!isFinite(curCost)) continue;
      const cx = cur % NAV_COLS;
      const cy = (cur - cx) / NAV_COLS;
      for (const [sx, sy, stepLen] of DIAGONAL_STEPS) {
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
        const stepCost = ((costArr[cur] + costArr[nIdx]) * 0.5) * stepLen;
        const newCost = curCost + stepCost;
        if (newCost < integration[nIdx]) {
          integration[nIdx] = newCost;
          push(nIdx, newCost);
        }
      }
    }

    this.cacheField(key, field);
    return field;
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
    if (integration.length !== NAV_COLS * NAV_ROWS) return;
    const field = new FlowField(NAV_COLS * NAV_ROWS);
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
    const targetIdx = this.cellIndexAt(targetX, targetY);
    if (fromIdx === targetIdx) return null;

    const cx = fromIdx % NAV_COLS;
    const cy = (fromIdx - cx) / NAV_COLS;
    let bestCost = fromInt;
    let bestDx = 0;
    let bestDy = 0;
    let found = false;
    for (const [sx, sy, stepLen] of DIAGONAL_STEPS) {
      const nx = cx + sx;
      const ny = cy + sy;
      if (nx < 0 || nx >= NAV_COLS || ny < 0 || ny >= NAV_ROWS) continue;
      const nIdx = ny * NAV_COLS + nx;
      if (blockedArr[nIdx] === 1) continue;
      if (sx !== 0 && sy !== 0) {
        if (blockedArr[cy * NAV_COLS + nx] === 1 || blockedArr[ny * NAV_COLS + cx] === 1) continue;
      }
      const total = field.integration[nIdx] + costArr[nIdx] * stepLen * 0.5;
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
