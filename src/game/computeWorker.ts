import { paintTerrainBake, type TerrainBakeData } from './terrainBake';
import { Navigation, type Chassis, type NavBounds } from './navigation';
import { computeLosFan } from './los';
import { CoverSpatialHash } from './spatialHash';
import type { MapData } from './maps';
import type { BridgeSpan, CoverObject, MarshZone, SmokeCloud, WeatherMode } from './types';

let nav: Navigation | null = null;
let navEpoch = 0;
let sceneVersion = 0;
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
  epoch: number;
  sceneVersion: number;
  map: MapData;
  weather: WeatherMode;
  covers: CoverObject[];
  smokes: SmokeCloud[];
  bridges: BridgeSpan[];
  marshes: MarshZone[];
}

interface NavPatchMsg {
  type: 'navPatch';
  epoch: number;
  sceneVersion: number;
  bounds: NavBounds;
  covers: CoverObject[];
  bridges: BridgeSpan[];
  marshes: MarshZone[];
}

interface SyncSceneMsg {
  type: 'syncScene';
  sceneVersion: number;
  covers: CoverObject[];
  smokes: SmokeCloud[];
}

interface NavFieldMsg {
  type: 'navField';
  epoch: number;
  chassis: Chassis;
  targetX: number;
  targetY: number;
}

interface LosFanMsg {
  type: 'losFan';
  seq: number;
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

type WorkerMsg = BakeMsg | NavBuildMsg | NavPatchMsg | SyncSceneMsg | NavFieldMsg | LosFanMsg;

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
      navEpoch = msg.epoch;
      sceneVersion = msg.sceneVersion;
      nav = new Navigation(msg.map, msg.weather, msg.covers, msg.bridges, msg.marshes);
      covers = msg.covers;
      smokes = msg.smokes;
      if (!coverHash) coverHash = new CoverSpatialHash();
      coverHash.rebuild(covers);
      break;
    }
    case 'navPatch': {
      navEpoch = msg.epoch;
      sceneVersion = msg.sceneVersion;
      covers = msg.covers;
      if (!coverHash) coverHash = new CoverSpatialHash();
      coverHash.rebuild(covers);
      if (nav) {
        nav.patchRegion(msg.bounds, covers, msg.bridges, msg.marshes);
      }
      break;
    }
    case 'syncScene': {
      sceneVersion = msg.sceneVersion;
      covers = msg.covers;
      smokes = msg.smokes;
      if (!coverHash) coverHash = new CoverSpatialHash();
      coverHash.rebuild(covers);
      break;
    }
    case 'navField': {
      if (!nav || msg.epoch !== navEpoch) break;
      const field = nav.getFlow(msg.chassis, msg.targetX, msg.targetY);
      const copy = field.integration.slice();
      (self as unknown as Worker).postMessage(
        {
          type: 'navFieldResult',
          epoch: navEpoch,
          chassis: msg.chassis,
          targetIdx: nav.flowTargetIndexAt(msg.targetX, msg.targetY),
          integration: copy,
        },
        [copy.buffer]
      );
      break;
    }
    case 'losFan': {
      if (!coverHash) break;
      if (msg.sceneVersion < sceneVersion) break;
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
        {
          type: 'losFanResult',
          unitKey: msg.unitKey,
          requestKey: msg.requestKey,
          sceneVersion,
          seq: msg.seq,
          rays: packed,
        },
        [packed.buffer]
      );
      break;
    }
  }
};
