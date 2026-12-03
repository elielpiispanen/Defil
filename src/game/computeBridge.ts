import type { TerrainBakeData } from './terrainBake';
import { navFlowTargetIndex, type Chassis, type NavBounds } from './navigation';
import type { MapData } from './maps';
import type { BridgeSpan, CoverObject, MarshZone, SmokeCloud, WeatherMode } from './types';

export interface LosFanRequest {
  unitKey: string;
  requestKey: string;
  sceneVersion: number;
  originX: number;
  originY: number;
  range: number;
  facing: number;
  halfAngle: number;
  rayCount: number;
  ignoreCoverId?: string | null;
}

export interface LosFanResult {
  unitKey: string;
  requestKey: string;
  sceneVersion: number;
  seq: number;
  rays: Float32Array;
}

type NavFieldHandler = (chassis: Chassis, targetIdx: number, integration: Float64Array) => void;
type LosFanHandler = (result: LosFanResult) => void;

/**
 * Main-thread facade for the shared compute worker (terrain bake, nav flow fields,
 * LoS fans). Degrades gracefully: `supported` is false in runtimes without
 * Worker/OffscreenCanvas (tests, SSR, old browsers) and callers fall back to
 * synchronous main-thread computation with identical results.
 */
export class ComputeBridge {
  public readonly supported: boolean;
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextReqId = 1;
  private nextLosSeq = 1;
  private navEpoch = 0;
  private syncedSceneVersion = -1;
  private readonly bakeHandlers = new Map<number, (bitmap: ImageBitmap) => void>();
  private readonly pendingNavFields = new Set<string>();
  private navFieldHandler: NavFieldHandler | null = null;
  private losFanHandler: LosFanHandler | null = null;

  constructor() {
    this.supported =
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof ImageBitmap !== 'undefined';
  }

  public get active(): boolean {
    return this.supported && !this.workerBroken;
  }

  private ensureWorker(): Worker | null {
    if (!this.active) return null;
    if (!this.worker) {
      this.worker = new Worker(new URL('./computeWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (msg.type === 'bakeResult') {
          const cb = this.bakeHandlers.get(msg.id);
          if (cb) {
            this.bakeHandlers.delete(msg.id);
            cb(msg.bitmap as ImageBitmap);
          }
        } else if (msg.type === 'navFieldResult') {
          if (msg.epoch !== this.navEpoch) return;
          this.pendingNavFields.delete(`${msg.chassis}:${msg.targetIdx}`);
          this.navFieldHandler?.(msg.chassis, msg.targetIdx, msg.integration as Float64Array);
        } else if (msg.type === 'losFanResult') {
          if (this.syncedSceneVersion >= 0 && msg.sceneVersion < this.syncedSceneVersion) return;
          this.losFanHandler?.({
            unitKey: msg.unitKey,
            requestKey: msg.requestKey,
            sceneVersion: msg.sceneVersion,
            seq: msg.seq,
            rays: msg.rays as Float32Array,
          });
        }
      };
      this.worker.onerror = () => {
        this.pendingNavFields.clear();
        this.bakeHandlers.clear();
        this.worker = null;
        this.workerBroken = true;
      };
    }
    return this.worker;
  }

  public setNavFieldHandler(fn: NavFieldHandler | null): void {
    this.navFieldHandler = fn;
  }

  public setLosFanHandler(fn: LosFanHandler | null): void {
    this.losFanHandler = fn;
  }

  public requestTerrainBake(
    data: TerrainBakeData,
    width: number,
    height: number,
    cb: (bitmap: ImageBitmap) => void
  ): void {
    const w = this.ensureWorker();
    if (!w) return;
    const id = this.nextReqId++;
    this.bakeHandlers.set(id, cb);
    w.postMessage({ type: 'bake', id, width, height, data });
  }

  public buildNavigation(
    map: MapData,
    weather: WeatherMode,
    covers: CoverObject[],
    smokes: SmokeCloud[],
    bridges?: BridgeSpan[],
    marshes?: MarshZone[],
    sceneVersion = 0
  ): void {
    const w = this.ensureWorker();
    if (!w) return;
    this.navEpoch += 1;
    this.syncedSceneVersion = sceneVersion;
    this.pendingNavFields.clear();
    w.postMessage({
      type: 'navBuild',
      epoch: this.navEpoch,
      sceneVersion,
      map,
      weather,
      covers,
      smokes,
      bridges: bridges ?? map.bridges,
      marshes: marshes ?? map.marshes,
    });
  }

  public patchNavigation(
    bounds: NavBounds,
    covers: CoverObject[],
    bridges: BridgeSpan[],
    marshes: MarshZone[],
    sceneVersion?: number
  ): void {
    const w = this.ensureWorker();
    if (!w) return;
    this.navEpoch += 1;
    if (sceneVersion !== undefined) {
      this.syncedSceneVersion = sceneVersion;
    }
    this.pendingNavFields.clear();
    w.postMessage({
      type: 'navPatch',
      epoch: this.navEpoch,
      sceneVersion: this.syncedSceneVersion,
      bounds,
      covers,
      bridges,
      marshes,
    });
  }

  public syncScene(covers: CoverObject[], smokes: SmokeCloud[], sceneVersion = 0): void {
    const w = this.ensureWorker();
    if (!w) return;
    this.syncedSceneVersion = sceneVersion;
    w.postMessage({ type: 'syncScene', sceneVersion, covers, smokes });
  }

  public requestNavField(chassis: Chassis, targetX: number, targetY: number): void {
    const w = this.ensureWorker();
    if (!w) return;
    const targetIdx = navFlowTargetIndex(targetX, targetY);
    const key = `${chassis}:${targetIdx}`;
    if (this.pendingNavFields.has(key)) return;
    this.pendingNavFields.add(key);
    w.postMessage({ type: 'navField', epoch: this.navEpoch, chassis, targetX, targetY });
  }

  public requestLosFan(req: LosFanRequest): number {
    const w = this.ensureWorker();
    if (!w) return 0;
    const seq = this.nextLosSeq++;
    w.postMessage({ type: 'losFan', seq, ...req });
    return seq;
  }
}

export const computeBridge = new ComputeBridge();
