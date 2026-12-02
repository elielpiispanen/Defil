import type { TerrainBakeData } from './terrainBake';
import { navCellIndex, type Chassis } from './navigation';
import type { MapData } from './maps';
import type { CoverObject, SmokeCloud, WeatherMode } from './types';

export interface LosFanRequest {
  unitKey: string;
  originX: number;
  originY: number;
  range: number;
  facing: number;
  halfAngle: number;
  rayCount: number;
  ignoreCoverId?: string | null;
}

type NavFieldHandler = (chassis: Chassis, targetIdx: number, integration: Float64Array) => void;
type LosFanHandler = (unitKey: string, rays: Float32Array) => void;

/**
 * Main-thread facade for the shared compute worker (terrain bake, nav flow fields,
 * LoS fans). Degrades gracefully: `supported` is false in runtimes without
 * Worker/OffscreenCanvas (tests, SSR, old browsers) and callers fall back to
 * synchronous main-thread computation with identical results.
 */
export class ComputeBridge {
  public readonly supported: boolean;
  private worker: Worker | null = null;
  private nextReqId = 1;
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

  private ensureWorker(): Worker | null {
    if (!this.supported) return null;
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
          this.pendingNavFields.delete(`${msg.chassis}:${msg.targetIdx}`);
          this.navFieldHandler?.(msg.chassis, msg.targetIdx, msg.integration as Float64Array);
        } else if (msg.type === 'losFanResult') {
          this.losFanHandler?.(msg.unitKey, msg.rays as Float32Array);
        }
      };
      this.worker.onerror = () => {
        this.pendingNavFields.clear();
        this.bakeHandlers.clear();
        this.worker = null;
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

  public buildNavigation(map: MapData, weather: WeatherMode, covers: CoverObject[], smokes: SmokeCloud[]): void {
    const w = this.ensureWorker();
    if (!w) return;
    this.pendingNavFields.clear();
    w.postMessage({ type: 'navBuild', map, weather, covers, smokes });
  }

  public syncScene(covers: CoverObject[], smokes: SmokeCloud[]): void {
    const w = this.ensureWorker();
    if (!w) return;
    w.postMessage({ type: 'syncScene', covers, smokes });
  }

  public requestNavField(chassis: Chassis, targetX: number, targetY: number): void {
    const w = this.ensureWorker();
    if (!w) return;
    const targetIdx = navCellIndex(targetX, targetY);
    const key = `${chassis}:${targetIdx}`;
    if (this.pendingNavFields.has(key)) return;
    this.pendingNavFields.add(key);
    w.postMessage({ type: 'navField', chassis, targetX, targetY });
  }

  public requestLosFan(req: LosFanRequest): void {
    const w = this.ensureWorker();
    if (!w) return;
    w.postMessage({ type: 'losFan', ...req });
  }
}

export const computeBridge = new ComputeBridge();
