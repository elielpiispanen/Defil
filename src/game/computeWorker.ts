import { paintTerrainBake, type TerrainBakeData } from './terrainBake';
import { Navigation, type Chassis } from './navigation';
import { computeLosFan } from './los';
import { CoverSpatialHash } from './spatialHash';
import type { MapData } from './maps';
import type { CoverObject, SmokeCloud, WeatherMode } from './types';

let nav: Navigation | null = null;
let covers: CoverObject[] = [];
let coverHash: CoverSpatialHash | null = null;
let smokes: SmokeCloud[] = [];

interface BakeMsg {
  type: 'bake';
  id: number;
  width: number;
  height: number;
  data: TerrainBakeData;
}

interface NavBuildMsg {
  type: 'navBuild';
  map: MapData;
  weather: WeatherMode;
  covers: CoverObject[];
  smokes: SmokeCloud[];
}

interface SyncSceneMsg {
  type: 'syncScene';
  covers: CoverObject[];
  smokes: SmokeCloud[];
}

interface NavFieldMsg {
  type: 'navField';
  chassis: Chassis;
  targetX: number;
  targetY: number;
}

interface LosFanMsg {
  type: 'losFan';
  unitKey: string;
  originX: number;
  originY: number;
  range: number;
  facing: number;
  halfAngle: number;
  rayCount: number;
  ignoreCoverId?: string | null;
}

type WorkerMsg = BakeMsg | NavBuildMsg | SyncSceneMsg | NavFieldMsg | LosFanMsg;

self.onmessage = (ev: MessageEvent<WorkerMsg>) => {
  const msg = ev.data;
  switch (msg.type) {
    case 'bake': {
      const canvas = new OffscreenCanvas(msg.width, msg.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      paintTerrainBake(ctx, msg.data);
      const bitmap = canvas.transferToImageBitmap();
      (self as unknown as Worker).postMessage(
        { type: 'bakeResult', id: msg.id, bitmap },
        [bitmap]
      );
      break;
    }
    case 'navBuild': {
      nav = new Navigation(msg.map, msg.weather, msg.covers);
      covers = msg.covers;
      smokes = msg.smokes;
      if (!coverHash) coverHash = new CoverSpatialHash();
      coverHash.rebuild(covers);
      break;
    }
    case 'syncScene': {
      covers = msg.covers;
      smokes = msg.smokes;
      if (!coverHash) coverHash = new CoverSpatialHash();
      coverHash.rebuild(covers);
      break;
    }
    case 'navField': {
      if (!nav) break;
      const field = nav.getFlow(msg.chassis, msg.targetX, msg.targetY);
      const copy = field.integration.slice();
      (self as unknown as Worker).postMessage(
        {
          type: 'navFieldResult',
          chassis: msg.chassis,
          targetIdx: nav.cellIndexAt(msg.targetX, msg.targetY),
          integration: copy,
        },
        [copy.buffer]
      );
      break;
    }
    case 'losFan': {
      if (!coverHash) break;
      const rays = computeLosFan(
        msg.originX,
        msg.originY,
        msg.range,
        msg.facing,
        msg.halfAngle,
        msg.rayCount,
        coverHash,
        smokes,
        msg.ignoreCoverId
      );
      const packed = new Float32Array(rays.length * 3);
      for (let i = 0; i < rays.length; i++) {
        packed[i * 3] = rays[i].clearEnd.x;
        packed[i * 3 + 1] = rays[i].clearEnd.y;
        packed[i * 3 + 2] = rays[i].blocked ? 1 : 0;
      }
      (self as unknown as Worker).postMessage(
        { type: 'losFanResult', unitKey: msg.unitKey, rays: packed },
        [packed.buffer]
      );
      break;
    }
  }
};
