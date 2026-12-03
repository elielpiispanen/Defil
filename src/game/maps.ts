import { createBuildingCoverSpec } from './buildings';
import { clamp, pointToSegment } from './iso';
import type {
  AgriculturalField,
  BridgeSpan,
  BuildingStyle,
  CoverObject,
  CustomMineSeed,
  DeploymentZone,
  ElevationHill,
  ForestZone,
  MapId,
  MarshZone,
  RailTrack,
  RiverIsland,
  Sector,
  ShellScarZone,
  SpawnLayoutId,
  UrbanPlaza,
  Vec2,
  WaterZone,
} from './types';

export interface MapRoad {
  points: Vec2[];
  width: number;
}

export interface MapTheme {
  id: MapId;
  name: string;
  subtitle: string;
  groundBase: string;
  groundPatchA: string;
  groundPatchB: string;
  frostTint: string | null;
  roadColor: string;
  roadBorder: string;
  trenchDirt: string;
  trenchEdge: string;
  treeFoliageA: string;
  treeFoliageB: string;
  buildingWall: string;
  buildingRoof: string;
  ambientSky: string;
}

export interface SpawnLayoutOption {
  id: Exclude<SpawnLayoutId, 'custom'>;
  label: string;
  shortLabel: string;
  description: string;
}

export const SPAWN_LAYOUT_OPTIONS: SpawnLayoutOption[] = [
  {
    id: 'west_east',
    label: 'West → East',
    shortLabel: 'W → E',
    description: 'Advance from Western farmland & urban core across the river into the industrial trench belt',
  },
  {
    id: 'east_west',
    label: 'East → West',
    shortLabel: 'E → W',
    description: 'Attack westward from the Eastern trench ridges across the bridges into town',
  },
  {
    id: 'south_north',
    label: 'South → North',
    shortLabel: 'S → N',
    description: 'Drive northward up both riverbanks simultaneously toward M-03 & the rail yards',
  },
  {
    id: 'north_south',
    label: 'North → South',
    shortLabel: 'N → S',
    description: 'Push southward from the northern highway & industrial quarter onto Monastery Ridge',
  },
  {
    id: 'sw_ne',
    label: 'SW → NE',
    shortLabel: 'SW → NE',
    description: 'Diagonal pincer from the southwest suburbs across Central Square to NE Command Heights',
  },
];

export interface MapSpawnConfig {
  spawnLayout?: SpawnLayoutId;
  customPlayerHq?: Vec2;
  customEnemyHq?: Vec2;
}

export interface MapData {
  theme: MapTheme;
  width: number;
  height: number;
  spawnLayout: SpawnLayoutId;
  playerHq: Vec2;
  enemyHq: Vec2;
  playerDeployZone: DeploymentZone;
  enemyDeployZone: DeploymentZone;
  sectors: Sector[];
  covers: CoverObject[];
  roads: MapRoad[];
  waterZones: WaterZone[];
  bridges: BridgeSpan[];
  railTracks: RailTrack[];
  initialMines: CustomMineSeed[];
  forests: ForestZone[];
  hills: ElevationHill[];
  marshes: MarshZone[];
  riverIslands: RiverIsland[];
  agriculturalFields: AgriculturalField[];
  urbanPlazas: UrbanPlaza[];
  shellScarZones: ShellScarZone[];
  /** Per-map OPFOR operational frontline lane anchors (5 lanes) */
  opforFrontlineLanes: Vec2[];
  /** Per-map rear staging hubs for OPFOR's uncommitted mobile reserve */
  opforReserveHubs: Vec2[];
}

export const WORLD_W = 6400;
export const WORLD_H = 6400;
export const DEPLOY_EDGE_DEPTH = 1380;
export const DEPLOY_DIAG_THRESHOLD = 1120;
export const MIN_HQ_SEPARATION = 1400;

export const MAP_IDS: MapId[] = ['donbas_salient'];

export const MAP_THEMES: Record<MapId, MapTheme> = {
  donbas_salient: {
    id: 'donbas_salient',
    name: 'DONBAS SALIENT',
    subtitle: '6.4km square · Bakhmut-inspired urban core, river bridges, shelterbelts & layered trenches',
    groundBase: '#474338',
    groundPatchA: '#585445',
    groundPatchB: '#38342c',
    frostTint: 'rgba(214, 222, 224, 0.14)',
    roadColor: '#393b3d',
    roadBorder: '#282928',
    trenchDirt: '#27211a',
    trenchEdge: '#5d5140',
    treeFoliageA: '#394a36',
    treeFoliageB: '#293828',
    buildingWall: '#767268',
    buildingRoof: '#4e504c',
    ambientSky: '#141817',
  },
};

export const DEFAULT_OPFOR_FRONTLINE_LANES: Vec2[] = [
  { x: 4320, y: 1020 },
  { x: 4220, y: 2050 },
  { x: 4160, y: 3140 },
  { x: 4340, y: 4180 },
  { x: 4520, y: 5200 },
];

export const DEFAULT_OPFOR_RESERVE_HUBS: Vec2[] = [
  { x: 5420, y: 3120 },
  { x: 5360, y: 1580 },
  { x: 5440, y: 4680 },
];

export function getOpforFrontlineLanes(
  _mapId: MapId,
  spawnLayout: SpawnLayoutId = 'west_east',
  playerHq?: Vec2,
  enemyHq?: Vec2
): Vec2[] {
  return resolveSpawnLayout(spawnLayout, playerHq, enemyHq).opforFrontlineLanes;
}

export function getOpforReserveHubs(
  _mapId: MapId,
  spawnLayout: SpawnLayoutId = 'west_east',
  playerHq?: Vec2,
  enemyHq?: Vec2
): Vec2[] {
  return resolveSpawnLayout(spawnLayout, playerHq, enemyHq).opforReserveHubs;
}

export function isPointInDeploymentZone(
  x: number,
  y: number,
  zone: DeploymentZone,
  margin = 80
): boolean {
  if (x < margin || x > WORLD_W - margin || y < margin || y > WORLD_H - margin) {
    return false;
  }
  switch (zone.kind) {
    case 'edge_west':
      return x <= zone.depth;
    case 'edge_east':
      return x >= WORLD_W - zone.depth;
    case 'edge_north':
      return y <= zone.depth;
    case 'edge_south':
      return y >= WORLD_H - zone.depth;
    case 'corner_sw':
      return y - x >= zone.depth;
    case 'corner_ne':
      return x - y >= zone.depth;
    case 'hq_radius': {
      const c = zone.center ?? { x: 640, y: 3200 };
      return Math.hypot(x - c.x, y - c.y) <= zone.depth;
    }
  }
}

export function clampPointToDeploymentZone(
  x: number,
  y: number,
  zone: DeploymentZone,
  margin = 130
): Vec2 {
  let rx = clamp(x, margin, WORLD_W - margin);
  let ry = clamp(y, margin, WORLD_H - margin);
  switch (zone.kind) {
    case 'edge_west':
      rx = clamp(rx, margin, zone.depth - 40);
      break;
    case 'edge_east':
      rx = clamp(rx, WORLD_W - zone.depth + 40, WORLD_W - margin);
      break;
    case 'edge_north':
      ry = clamp(ry, margin, zone.depth - 40);
      break;
    case 'edge_south':
      ry = clamp(ry, WORLD_H - zone.depth + 40, WORLD_H - margin);
      break;
    case 'corner_sw': {
      const diff = ry - rx;
      if (diff < zone.depth + 40) {
        const shift = (zone.depth + 40 - diff) * 0.5;
        rx = clamp(rx - shift, margin, WORLD_W - margin);
        ry = clamp(ry + shift, margin, WORLD_H - margin);
      }
      break;
    }
    case 'corner_ne': {
      const diff = rx - ry;
      if (diff < zone.depth + 40) {
        const shift = (zone.depth + 40 - diff) * 0.5;
        rx = clamp(rx + shift, margin, WORLD_W - margin);
        ry = clamp(ry - shift, margin, WORLD_H - margin);
      }
      break;
    }
    case 'hq_radius': {
      const c = zone.center ?? { x: 640, y: 3200 };
      const dx = rx - c.x;
      const dy = ry - c.y;
      const d = Math.hypot(dx, dy);
      const maxR = Math.max(120, zone.depth - 40);
      if (d > maxR && d > 1e-4) {
        rx = clamp(c.x + (dx / d) * maxR, margin, WORLD_W - margin);
        ry = clamp(c.y + (dy / d) * maxR, margin, WORLD_H - margin);
      }
      break;
    }
  }
  return { x: rx, y: ry };
}

/**
 * Returns ordered world-space vertices describing the deployment zone boundary
 * for canvas tinting, perimeter stripes, and minimap overlays.
 */
export function getDeploymentZonePolygon(zone: DeploymentZone): Vec2[] {
  const d = zone.depth;
  switch (zone.kind) {
    case 'edge_west':
      return [
        { x: 0, y: 0 },
        { x: d, y: 0 },
        { x: d, y: WORLD_H },
        { x: 0, y: WORLD_H },
      ];
    case 'edge_east':
      return [
        { x: WORLD_W - d, y: 0 },
        { x: WORLD_W, y: 0 },
        { x: WORLD_W, y: WORLD_H },
        { x: WORLD_W - d, y: WORLD_H },
      ];
    case 'edge_north':
      return [
        { x: 0, y: 0 },
        { x: WORLD_W, y: 0 },
        { x: WORLD_W, y: d },
        { x: 0, y: d },
      ];
    case 'edge_south':
      return [
        { x: 0, y: WORLD_H - d },
        { x: WORLD_W, y: WORLD_H - d },
        { x: WORLD_W, y: WORLD_H },
        { x: 0, y: WORLD_H },
      ];
    case 'corner_sw':
      return [
        { x: 0, y: d },
        { x: WORLD_W - d, y: WORLD_H },
        { x: 0, y: WORLD_H },
      ];
    case 'corner_ne':
      return [
        { x: d, y: 0 },
        { x: WORLD_W, y: 0 },
        { x: WORLD_W, y: WORLD_H - d },
      ];
    case 'hq_radius': {
      const c = zone.center ?? { x: 640, y: 3200 };
      const pts: Vec2[] = [];
      const N = 24;
      for (let i = 0; i < N; i++) {
        const ang = (i / N) * Math.PI * 2;
        pts.push({
          x: clamp(c.x + Math.cos(ang) * d, 0, WORLD_W),
          y: clamp(c.y + Math.sin(ang) * d, 0, WORLD_H),
        });
      }
      return pts;
    }
  }
}

export interface ResolvedSpawnSetup {
  spawnLayout: SpawnLayoutId;
  playerHq: Vec2;
  enemyHq: Vec2;
  playerDeployZone: DeploymentZone;
  enemyDeployZone: DeploymentZone;
  opforFrontlineLanes: Vec2[];
  opforReserveHubs: Vec2[];
}

function buildDynamicLanesFromHqs(playerHq: Vec2, enemyHq: Vec2): {
  opforFrontlineLanes: Vec2[];
  opforReserveHubs: Vec2[];
} {
  const dx = enemyHq.x - playerHq.x;
  const dy = enemyHq.y - playerHq.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const frontCx = playerHq.x + dx * 0.62;
  const frontCy = playerHq.y + dy * 0.62;
  const laneOffsets = [-1750, -880, 0, 880, 1750];
  const opforFrontlineLanes = laneOffsets.map((off) => ({
    x: clamp(Math.round(frontCx + px * off), 340, WORLD_W - 340),
    y: clamp(Math.round(frontCy + py * off), 340, WORLD_H - 340),
  }));

  const rearCx = enemyHq.x - ux * Math.min(680, len * 0.16);
  const rearCy = enemyHq.y - uy * Math.min(680, len * 0.16);
  const hubOffsets = [0, -960, 960];
  const opforReserveHubs = hubOffsets.map((off) => ({
    x: clamp(Math.round(rearCx + px * off), 320, WORLD_W - 320),
    y: clamp(Math.round(rearCy + py * off), 320, WORLD_H - 320),
  }));

  return { opforFrontlineLanes, opforReserveHubs };
}

export function resolveSpawnLayout(
  spawnLayout: SpawnLayoutId = 'west_east',
  customPlayerHq?: Vec2,
  customEnemyHq?: Vec2
): ResolvedSpawnSetup {
  if (spawnLayout === 'custom' || customPlayerHq || customEnemyHq) {
    const pHq = customPlayerHq
      ? { x: clamp(customPlayerHq.x, 260, WORLD_W - 260), y: clamp(customPlayerHq.y, 260, WORLD_H - 260) }
      : { x: 540, y: 3140 };
    const eHq = customEnemyHq
      ? { x: clamp(customEnemyHq.x, 260, WORLD_W - 260), y: clamp(customEnemyHq.y, 260, WORLD_H - 260) }
      : { x: 5860, y: 3140 };
    const { opforFrontlineLanes, opforReserveHubs } = buildDynamicLanesFromHqs(pHq, eHq);
    return {
      spawnLayout: 'custom',
      playerHq: pHq,
      enemyHq: eHq,
      playerDeployZone: { kind: 'hq_radius', depth: 1120, center: { ...pHq } },
      enemyDeployZone: { kind: 'hq_radius', depth: 1120, center: { ...eHq } },
      opforFrontlineLanes,
      opforReserveHubs,
    };
  }

  switch (spawnLayout) {
    case 'east_west':
      return {
        spawnLayout: 'east_west',
        playerHq: { x: 5840, y: 3140 },
        enemyHq: { x: 560, y: 3140 },
        playerDeployZone: { kind: 'edge_east', depth: DEPLOY_EDGE_DEPTH },
        enemyDeployZone: { kind: 'edge_west', depth: DEPLOY_EDGE_DEPTH },
        opforFrontlineLanes: [
          { x: 2420, y: 1020 },
          { x: 2620, y: 2050 },
          { x: 2680, y: 3140 },
          { x: 2560, y: 4160 },
          { x: 2440, y: 5040 },
        ],
        opforReserveHubs: [
          { x: 1180, y: 3140 },
          { x: 1180, y: 1520 },
          { x: 1220, y: 4720 },
        ],
      };

    case 'south_north':
      return {
        spawnLayout: 'south_north',
        playerHq: { x: 2620, y: 5840 },
        enemyHq: { x: 3180, y: 540 },
        playerDeployZone: { kind: 'edge_south', depth: DEPLOY_EDGE_DEPTH },
        enemyDeployZone: { kind: 'edge_north', depth: DEPLOY_EDGE_DEPTH },
        opforFrontlineLanes: [
          { x: 1260, y: 2140 },
          { x: 2280, y: 2020 },
          { x: 3120, y: 2160 },
          { x: 4380, y: 1960 },
          { x: 5360, y: 2220 },
        ],
        opforReserveHubs: [
          { x: 3140, y: 1020 },
          { x: 1840, y: 1020 },
          { x: 4680, y: 980 },
        ],
      };

    case 'north_south':
      return {
        spawnLayout: 'north_south',
        playerHq: { x: 2620, y: 560 },
        enemyHq: { x: 3180, y: 5840 },
        playerDeployZone: { kind: 'edge_north', depth: DEPLOY_EDGE_DEPTH },
        enemyDeployZone: { kind: 'edge_south', depth: DEPLOY_EDGE_DEPTH },
        opforFrontlineLanes: [
          { x: 1280, y: 4180 },
          { x: 2340, y: 4120 },
          { x: 3160, y: 4220 },
          { x: 4360, y: 4160 },
          { x: 5340, y: 4240 },
        ],
        opforReserveHubs: [
          { x: 3140, y: 5160 },
          { x: 1840, y: 5040 },
          { x: 4780, y: 5120 },
        ],
      };

    case 'sw_ne':
      return {
        spawnLayout: 'sw_ne',
        playerHq: { x: 640, y: 5720 },
        enemyHq: { x: 5740, y: 660 },
        playerDeployZone: { kind: 'corner_sw', depth: DEPLOY_DIAG_THRESHOLD },
        enemyDeployZone: { kind: 'corner_ne', depth: DEPLOY_DIAG_THRESHOLD },
        opforFrontlineLanes: [
          { x: 2560, y: 1320 },
          { x: 3260, y: 2140 },
          { x: 3980, y: 2940 },
          { x: 4540, y: 3680 },
          { x: 5220, y: 4340 },
        ],
        opforReserveHubs: [
          { x: 5140, y: 1240 },
          { x: 4580, y: 840 },
          { x: 5520, y: 1840 },
        ],
      };

    case 'west_east':
    default:
      return {
        spawnLayout: 'west_east',
        playerHq: { x: 560, y: 3140 },
        enemyHq: { x: 5840, y: 3140 },
        playerDeployZone: { kind: 'edge_west', depth: DEPLOY_EDGE_DEPTH },
        enemyDeployZone: { kind: 'edge_east', depth: DEPLOY_EDGE_DEPTH },
        opforFrontlineLanes: [...DEFAULT_OPFOR_FRONTLINE_LANES],
        opforReserveHubs: [...DEFAULT_OPFOR_RESERVE_HUBS],
      };
  }
}

export function isPointOnIntactBridge(x: number, y: number, bridges: BridgeSpan[]): BridgeSpan | null {
  for (const b of bridges) {
    if (b.destroyed) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    const cosA = Math.cos(-b.angle);
    const sinA = Math.sin(-b.angle);
    const along = dx * cosA - dy * sinA;
    const perp = dx * sinA + dy * cosA;
    if (Math.abs(along) <= b.halfLength && Math.abs(perp) <= b.halfWidth) {
      return b;
    }
  }
  return null;
}

function distanceToWaterPolyline(x: number, y: number, points: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const seg = pointToSegment(x, y, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y);
    if (seg.dist < best) best = seg.dist;
  }
  return best;
}

export function isPointInShallowFord(x: number, y: number, waterZones: WaterZone[]): boolean {
  for (const w of waterZones) {
    if (distanceToWaterPolyline(x, y, w.points) <= w.halfWidth) {
      for (const f of w.fords) {
        if (Math.hypot(x - f.x, y - f.y) <= f.radius) {
          return true;
        }
      }
    }
  }
  return false;
}

export function isPointOnRiverIsland(x: number, y: number, islands?: RiverIsland[]): boolean {
  if (!islands || islands.length === 0) return false;
  for (const isl of islands) {
    const dx = x - isl.x;
    const dy = y - isl.y;
    const cosR = Math.cos(-isl.rotation);
    const sinR = Math.sin(-isl.rotation);
    const lx = dx * cosR - dy * sinR;
    const ly = dx * sinR + dy * cosR;
    if ((lx * lx) / (isl.rx * isl.rx) + (ly * ly) / (isl.ry * isl.ry) <= 1) {
      return true;
    }
  }
  return false;
}

export function isPointInDeepWater(
  x: number,
  y: number,
  waterZones: WaterZone[],
  bridges: BridgeSpan[],
  isVehicle: boolean,
  islands?: RiverIsland[]
): boolean {
  if (waterZones.length === 0) return false;
  if (isPointOnIntactBridge(x, y, bridges)) return false;
  if (isPointOnRiverIsland(x, y, islands)) return false;
  for (const w of waterZones) {
    if (distanceToWaterPolyline(x, y, w.points) <= w.halfWidth) {
      if (!isVehicle) {
        for (const f of w.fords) {
          if (Math.hypot(x - f.x, y - f.y) <= f.radius) {
            return false;
          }
        }
      }
      return true;
    }
  }
  return false;
}

export function isPointOnRoad(x: number, y: number, roads: MapRoad[]): boolean {
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const seg = pointToSegment(x, y, a.x, a.y, b.x, b.y);
      if (seg.dist <= road.width * 0.56) {
        return true;
      }
    }
  }
  return false;
}

export function isPointInForest(x: number, y: number, forests: ForestZone[]): boolean {
  for (const f of forests) {
    const dx = x - f.x;
    const dy = y - f.y;
    const cosR = Math.cos(-f.rotation);
    const sinR = Math.sin(-f.rotation);
    const lx = dx * cosR - dy * sinR;
    const ly = dx * sinR + dy * cosR;
    if ((lx * lx) / (f.rx * f.rx) + (ly * ly) / (f.ry * f.ry) <= 1) {
      return true;
    }
  }
  return false;
}

export function isPointInMarsh(x: number, y: number, marshes: MarshZone[]): boolean {
  for (const m of marshes) {
    const dx = x - m.x;
    const dy = y - m.y;
    const cosR = Math.cos(-m.rotation);
    const sinR = Math.sin(-m.rotation);
    const lx = dx * cosR - dy * sinR;
    const ly = dx * sinR + dy * cosR;
    if ((lx * lx) / (m.rx * m.rx) + (ly * ly) / (m.ry * m.ry) <= 1) {
      return true;
    }
  }
  return false;
}

export function getElevationTierAt(x: number, y: number, hills: ElevationHill[]): 0 | 1 | 2 {
  let best: 0 | 1 | 2 = 0;
  for (const h of hills) {
    const norm =
      ((x - h.x) * (x - h.x)) / (h.rx * h.rx) + ((y - h.y) * (y - h.y)) / (h.ry * h.ry);
    if (norm <= 1) {
      const t: 1 | 2 = h.tier === 2 && norm <= 0.45 ? 2 : 1;
      if (t > best) best = t;
    }
  }
  return best;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateMap(mapId: MapId = 'donbas_salient', spawnConfig?: MapSpawnConfig): MapData {
  const resolvedId: MapId = mapId === 'donbas_salient' ? 'donbas_salient' : 'donbas_salient';
  const theme = MAP_THEMES[resolvedId];
  const rand = makeRng(20240520);

  const spawn = resolveSpawnLayout(
    spawnConfig?.spawnLayout ?? 'west_east',
    spawnConfig?.customPlayerHq,
    spawnConfig?.customEnemyHq
  );

  let coverIdx = 1;
  const covers: CoverObject[] = [];
  const initialMines: CustomMineSeed[] = [];
  const forests: ForestZone[] = [];
  const hills: ElevationHill[] = [];
  const marshes: MarshZone[] = [];
  const riverIslands: RiverIsland[] = [];
  const agriculturalFields: AgriculturalField[] = [];
  const urbanPlazas: UrbanPlaza[] = [];
  const shellScarZones: ShellScarZone[] = [];

  // =========================================================================
  // 1. BAKHMUTKA RIVER VALLEY, 3 DESTRUCTIBLE BRIDGES & 2 INFANTRY FORDS
  // =========================================================================
  const waterZones: WaterZone[] = [
    {
      id: 'bakhmutka_river',
      points: [
        { x: 3630, y: -120 },
        { x: 3685, y: 520 },
        { x: 3625, y: 1020 },
        { x: 3560, y: 1620 },
        { x: 3610, y: 2120 },
        { x: 3715, y: 2680 },
        { x: 3735, y: 3140 },
        { x: 3745, y: 3680 },
        { x: 3665, y: 4320 },
        { x: 3605, y: 4920 },
        { x: 3680, y: 5640 },
        { x: 3725, y: 6520 },
      ],
      halfWidth: 96,
      fords: [
        { x: 3595, y: 2040, radius: 132 },
        { x: 3682, y: 5720, radius: 136 },
      ],
    },
  ];

  const bridges: BridgeSpan[] = [
    {
      id: 'br_north_m03',
      name: 'M-03 North Highway Bridge',
      x: 3625,
      y: 1020,
      angle: 0.04,
      halfLength: 165,
      halfWidth: 66,
      hp: 920,
      maxHp: 920,
      destroyed: false,
    },
    {
      id: 'br_central_town',
      name: 'Central Boulevard Bridge',
      x: 3735,
      y: 3140,
      angle: -0.02,
      halfLength: 168,
      halfWidth: 72,
      hp: 940,
      maxHp: 940,
      destroyed: false,
    },
    {
      id: 'br_south_supply',
      name: 'Southern Supply Bridge',
      x: 3605,
      y: 4920,
      angle: 0.03,
      halfLength: 165,
      halfWidth: 66,
      hp: 900,
      maxHp: 900,
      destroyed: false,
    },
  ];

  // Small fortified reed island south of the Central Bridge
  riverIslands.push({
    id: 'isl_river_sandbar',
    x: 3745,
    y: 3680,
    rx: 76,
    ry: 135,
    rotation: 0.08,
  });

  // =========================================================================
  // 2. ROAD NETWORK & DUAL FREIGHT RAIL CORRIDOR
  // =========================================================================
  const roads: MapRoad[] = [
    // M-03 Northern Highway (East-West)
    {
      points: [
        { x: 0, y: 1040 },
        { x: 1460, y: 1020 },
        { x: 2620, y: 1010 },
        { x: 3625, y: 1020 },
        { x: 4920, y: 990 },
        { x: 6400, y: 1020 },
      ],
      width: 96,
    },
    // Central Independence Boulevard (East-West)
    {
      points: [
        { x: 0, y: 3150 },
        { x: 1460, y: 3140 },
        { x: 2620, y: 3140 },
        { x: 3735, y: 3140 },
        { x: 4940, y: 3130 },
        { x: 6400, y: 3140 },
      ],
      width: 104,
    },
    // Southern Supply Highway (East-West)
    {
      points: [
        { x: 0, y: 4960 },
        { x: 1480, y: 4920 },
        { x: 2620, y: 4910 },
        { x: 3605, y: 4920 },
        { x: 4900, y: 4940 },
        { x: 6400, y: 4920 },
      ],
      width: 88,
    },
    // Western Ring & Farm Road (North-South)
    {
      points: [
        { x: 1460, y: 0 },
        { x: 1460, y: 1020 },
        { x: 1460, y: 2080 },
        { x: 1460, y: 3140 },
        { x: 1480, y: 4920 },
        { x: 1480, y: 6400 },
      ],
      width: 78,
    },
    // Central Civic Avenue (North-South through Western Town Core)
    {
      points: [
        { x: 2620, y: 0 },
        { x: 2620, y: 1010 },
        { x: 2620, y: 2060 },
        { x: 2620, y: 3140 },
        { x: 2620, y: 4120 },
        { x: 2620, y: 4910 },
        { x: 2620, y: 6400 },
      ],
      width: 84,
    },
    // Eastern Industrial & Suburb Lateral Avenue (North-South)
    {
      points: [
        { x: 4920, y: 0 },
        { x: 4920, y: 990 },
        { x: 4940, y: 2060 },
        { x: 4940, y: 3130 },
        { x: 4920, y: 4120 },
        { x: 4900, y: 4940 },
        { x: 4900, y: 6400 },
      ],
      width: 76,
    },
    // Northern Urban Cross-Street (y = 2060)
    {
      points: [
        { x: 1460, y: 2080 },
        { x: 2620, y: 2060 },
        { x: 3320, y: 2060 },
      ],
      width: 62,
    },
    // Southern Urban Cross-Street (y = 4120)
    {
      points: [
        { x: 1475, y: 4120 },
        { x: 2620, y: 4120 },
        { x: 3380, y: 4120 },
      ],
      width: 62,
    },
    // Eastern Industrial Feeder (x = 4080..4940 at y = 2060)
    {
      points: [
        { x: 4060, y: 2060 },
        { x: 4940, y: 2060 },
        { x: 5680, y: 2060 },
      ],
      width: 58,
    },
    // Eastern Suburb Feeder (x = 4080..5720 at y = 4120)
    {
      points: [
        { x: 4060, y: 4120 },
        { x: 4920, y: 4120 },
        { x: 5720, y: 4120 },
      ],
      width: 56,
    },
    // Western Farmland Dirt Track (North-South at x = 760)
    {
      points: [
        { x: 760, y: 1030 },
        { x: 760, y: 3145 },
        { x: 760, y: 4950 },
      ],
      width: 48,
    },
  ];

  const railTracks: RailTrack[] = [
    // Main Eastern Donbas Freight Line (double track N->S)
    {
      points: [
        { x: 4260, y: 0 },
        { x: 4260, y: 6400 },
      ],
    },
    {
      points: [
        { x: 4322, y: 0 },
        { x: 4322, y: 6400 },
      ],
    },
    // Industrial Yard Siding Spur (AZOM / Container Yard)
    {
      points: [
        { x: 4390, y: 1180 },
        { x: 4390, y: 2940 },
      ],
    },
  ];

  // =========================================================================
  // 3. GROUND SCENERY LAYERS (AGRICULTURAL FIELDS, URBAN PLAZAS, SHELL SCARS)
  // =========================================================================
  const fieldDefs: Array<[number, number, number, number, number, AgriculturalField['tone']]> = [
    // NW Farmland grid
    [400, 460, 560, 620, 0.02, 'chernozem'],
    [1080, 460, 520, 620, -0.01, 'stubble'],
    [380, 1560, 580, 740, 0.01, 'winter_wheat'],
    [1100, 1560, 480, 740, -0.02, 'fallow'],
    [380, 2560, 580, 720, 0.0, 'stubble'],
    [1100, 2560, 460, 700, 0.01, 'chernozem'],
    // SW Farmland grid
    [380, 3680, 580, 720, -0.01, 'fallow'],
    [1100, 3680, 480, 700, 0.02, 'winter_wheat'],
    [380, 4460, 580, 560, 0.01, 'chernozem'],
    [1100, 4460, 480, 560, -0.01, 'stubble'],
    [460, 5640, 760, 860, 0.02, 'winter_wheat'],
    [1140, 5660, 440, 840, 0.0, 'fallow'],
    // North & South border fields
    [2040, 420, 820, 560, 0.0, 'stubble'],
    [3140, 420, 640, 560, -0.02, 'chernozem'],
    [2040, 5680, 820, 820, 0.01, 'chernozem'],
    [3120, 5680, 620, 820, -0.01, 'winter_wheat'],
    [5720, 5660, 880, 840, 0.02, 'fallow'],
    [5720, 440, 880, 580, -0.02, 'stubble'],
  ];
  for (const [x, y, w, h, angle, tone] of fieldDefs) {
    agriculturalFields.push({ x, y, w, h, angle, tone });
  }

  const plazaDefs: Array<[number, number, number, number, UrbanPlaza['tone']]> = [
    // Western Town Micro-districts & Civic Square
    [2040, 1540, 820, 760, 'concrete'],
    [3020, 1540, 540, 740, 'concrete'],
    [2040, 2600, 820, 740, 'asphalt'],
    [3040, 2600, 540, 740, 'concrete'],
    [2620, 3140, 440, 360, 'concrete'], // Central Civic Square
    [2040, 3620, 820, 680, 'concrete'],
    [3060, 3620, 560, 680, 'asphalt'],
    [2040, 4520, 820, 520, 'concrete'],
    [3040, 4520, 540, 520, 'concrete'],
    // Eastern AZOM Heavy Industrial & Rail Yard Pads
    [4600, 1540, 480, 760, 'industrial'],
    [4600, 2580, 480, 760, 'industrial'],
    [4020, 1560, 340, 720, 'industrial'],
    [4040, 2580, 320, 720, 'industrial'],
    // Eastern Suburbs & Command Compound
    [5460, 1540, 540, 520, 'asphalt'],
  ];
  for (const [x, y, w, h, tone] of plazaDefs) {
    urbanPlazas.push({ x, y, w, h, tone });
  }

  const scarDefs: Array<[number, number, number, number, number]> = [
    [5360, 2620, 360, 420, 0.85],
    [5420, 3580, 380, 440, 0.9],
    [5380, 4540, 360, 420, 0.85],
    [4560, 3560, 320, 340, 0.72],
    [3980, 3140, 240, 320, 0.78],
    [3380, 2480, 220, 280, 0.65],
    [3420, 3840, 240, 300, 0.7],
    [1220, 2640, 260, 300, 0.58],
    [1240, 3640, 260, 300, 0.58],
    [4520, 1520, 300, 280, 0.62],
  ];
  for (const [x, y, rx, ry, intensity] of scarDefs) {
    shellScarZones.push({ x, y, rx, ry, intensity });
  }

  // =========================================================================
  // 4. TOPOGRAPHY: COMMANDING RIDGES, PLATEAUS & FLOODPLAIN MARSHES
  // =========================================================================
  hills.push(
    // NE Command Heights (overlooking AZOM & M-03)
    { id: 'hill_ne_heights', x: 5620, y: 1460, rx: 520, ry: 400, tier: 2, isPlateau: true },
    // SE Monastery Ridge (overlooking eastern trench belt & southern bridge)
    { id: 'hill_se_monastery', x: 5520, y: 4580, rx: 520, ry: 420, tier: 2, isPlateau: true },
    // NW Farm Overlook (western high ground overlooking Ivanivske)
    { id: 'hill_nw_overlook', x: 960, y: 1580, rx: 430, ry: 340, tier: 2, isPlateau: true },
    // SW Wooded Knoll
    { id: 'hill_sw_knoll', x: 1020, y: 4540, rx: 410, ry: 330, tier: 1 },
    // Central-North Ridge (west of northern bridge)
    { id: 'hill_n_bridge', x: 3120, y: 660, rx: 340, ry: 240, tier: 1 },
    // Eastern Center Trench Rise
    { id: 'hill_e_center', x: 5560, y: 3120, rx: 380, ry: 360, tier: 1 }
  );

  // Armor-trapping wetlands & river floodplains
  marshes.push(
    { id: 'marsh_n_floodplain', x: 3890, y: 1480, rx: 170, ry: 230, rotation: 0.12 },
    { id: 'marsh_c_west_bank', x: 3450, y: 2660, rx: 145, ry: 210, rotation: -0.08 },
    { id: 'marsh_s_floodplain', x: 3920, y: 4380, rx: 175, ry: 240, rotation: 0.15 },
    { id: 'marsh_s_ford_bog', x: 3430, y: 5540, rx: 190, ry: 220, rotation: -0.1 },
    { id: 'marsh_nw_lowland', x: 520, y: 2140, rx: 170, ry: 150, rotation: 0.2 },
    { id: 'marsh_se_hollow', x: 4620, y: 5660, rx: 200, ry: 165, rotation: -0.15 }
  );

  // =========================================================================
  // 5. HELPER FUNCTIONS FOR SAFE, NON-OVERLAPPING STRUCTURAL PLACEMENT
  // =========================================================================
  const nearImportantHq = (x: number, y: number, pad = 200) => {
    const reservedHqs: Vec2[] = [
      spawn.playerHq,
      spawn.enemyHq,
      { x: 560, y: 3140 },
      { x: 5840, y: 3140 },
      { x: 2620, y: 560 },
      { x: 2620, y: 5840 },
      { x: 3180, y: 540 },
      { x: 3180, y: 5840 },
    ];
    return reservedHqs.some((h) => Math.hypot(x - h.x, y - h.y) < pad);
  };

  const addCover = (c: Omit<CoverObject, 'id'>) => {
    covers.push({ id: `cov_${coverIdx++}`, ...c });
  };

  const addTrench = (x1: number, y1: number, x2: number, y2: number, hp = 460) => {
    addCover({
      kind: 'trench',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 22,
      hp,
      maxHp: hp,
      protection: 0.75,
      directional: true,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addZigZagTrenchLine = (pts: Vec2[]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      addTrench(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    }
  };

  const addDugout = (x: number, y: number, facing = Math.PI) => {
    addCover({
      kind: 'dugout',
      x,
      y,
      radius: 34,
      facing,
      hp: 760,
      maxHp: 760,
      protection: 0.84,
      directional: false,
      blocksSight: false,
      destroyed: false,
      occupantIds: [],
      occupantCapacity: 5,
    });
  };

  const addPillbox = (x: number, y: number, facing = Math.PI) => {
    addCover({
      kind: 'pillbox',
      x,
      y,
      radius: 38,
      facing,
      hp: 2100,
      maxHp: 2100,
      protection: 0.88,
      directional: false,
      blocksSight: true,
      destroyed: false,
      occupantIds: [],
      occupantCapacity: 4,
    });
  };

  const addSandbag = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'sandbag',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 16,
      hp: 460,
      maxHp: 460,
      protection: 0.66,
      directional: true,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addWall = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'wall',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 15,
      hp: 760,
      maxHp: 760,
      protection: 0.74,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  };

  const addWire = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'barbed_wire',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 18,
      hp: 360,
      maxHp: 360,
      protection: 0.08,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addDragonsTeeth = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'dragons_teeth',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 22,
      hp: 1500,
      maxHp: 1500,
      protection: 0.36,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addDroneNet = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'drone_net',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 24,
      hp: 420,
      maxHp: 420,
      protection: 0.14,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addMgNest = (x: number, y: number, facing = Math.PI) => {
    addCover({
      kind: 'mg_nest',
      x,
      y,
      radius: 24,
      facing,
      hp: 780,
      maxHp: 780,
      protection: 0.74,
      directional: false,
      blocksSight: false,
      destroyed: false,
      fireCooldown: 0,
    });
  };

  const addHedgerow = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'hedgerow',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 18,
      hp: 420,
      maxHp: 420,
      protection: 0.56,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  };

  const addRockRidge = (x1: number, y1: number, x2: number, y2: number) => {
    addCover({
      kind: 'rock_ridge',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 26,
      hp: 99999,
      maxHp: 99999,
      protection: 0.85,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  };

  const addEmbankment = (x1: number, y1: number, x2: number, y2: number, sunken = false) => {
    addCover({
      kind: sunken ? 'sunken_road' : 'embankment',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 24,
      hp: 99999,
      maxHp: 99999,
      protection: sunken ? 0.62 : 0.66,
      directional: true,
      blocksSight: false,
      destroyed: false,
    });
  };

  const addRailcar = (x: number, y: number) => {
    addCover({
      kind: 'railcar',
      x,
      y,
      radius: 34,
      width: 30,
      height: 82,
      hp: 620,
      maxHp: 620,
      protection: 0.74,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  };

  const addFuelTank = (x: number, y: number) => {
    addCover({
      kind: 'fuel_tank',
      x,
      y,
      radius: 24,
      hp: 260,
      maxHp: 260,
      protection: 0.52,
      directional: false,
      blocksSight: true,
      destroyed: false,
      volatileFuel: true,
    });
  };

  const addCrater = (x: number, y: number, radius = 26) => {
    addCover({
      kind: 'crater',
      x,
      y,
      radius,
      hp: 99999,
      maxHp: 99999,
      protection: 0.56,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  };

  const placeBuilding = (
    style: BuildingStyle,
    x: number,
    y: number,
    overrides?: Partial<Omit<CoverObject, 'id' | 'kind'>>
  ) => {
    if (x < 200 || x > WORLD_W - 200 || y < 200 || y > WORLD_H - 200) return;
    if (nearImportantHq(x, y, 170)) return;
    if (isPointInDeepWater(x, y, waterZones, bridges, true, riverIslands)) return;
    // Avoid overlapping already placed buildings
    const spec = createBuildingCoverSpec(style, x, y, overrides);
    const minSep = Math.max(spec.width ?? 64, spec.height ?? 56) * 0.55;
    for (const c of covers) {
      if (c.kind === 'building') {
        const cSep = Math.max(c.width ?? 64, c.height ?? 56) * 0.55;
        if (Math.hypot(c.x - x, c.y - y) < (minSep + cSep) * 0.88) return;
      }
    }
    addCover(spec);
  };

  // =========================================================================
  // 6. DENSE PRE-PLACED ARCHITECTURE (~120 BUILDINGS ACROSS 6 DISTRICTS)
  //    Showcases all 39 core + 36 newly rendered archetypes naturally!
  // =========================================================================

  // --- A. Western Hamlet (Ivanivske Outskirts) & Logistics Staging (x: 420..1360) ---
  placeBuilding('checkpoint', 1350, 3040, { isCheckpoint: true });
  placeBuilding('checkpoint', 1350, 920, { isCheckpoint: true });
  placeBuilding('field_hospital', 1020, 2940);
  placeBuilding('motor_pool', 1040, 3360);
  placeBuilding('ammo_dump', 980, 3620);
  placeBuilding('fuel_depot', 1120, 2660);
  placeBuilding('gas_station', 1320, 3260);
  placeBuilding('cafe', 1310, 2860);
  placeBuilding('corner_shop', 1310, 3440);
  placeBuilding('village_house', 1180, 2420);
  placeBuilding('house_stone', 1290, 2340);
  placeBuilding('barn_red', 1020, 2240);
  placeBuilding('barn', 880, 1980);
  placeBuilding('stable', 1140, 1880);
  placeBuilding('tractor_shed', 920, 1740);
  placeBuilding('greenhouse', 1240, 1680);
  placeBuilding('granary', 860, 1280);
  placeBuilding('water_tower', 1180, 1260);
  placeBuilding('windmill', 1020, 1460);
  placeBuilding('haystack', 680, 1820);
  placeBuilding('haystack', 640, 2360);
  placeBuilding('chapel', 1240, 3860);
  placeBuilding('village_house', 1120, 3980);
  placeBuilding('house_stone', 1280, 4120);
  placeBuilding('villa', 1120, 4280);
  placeBuilding('barn_red', 920, 4440);
  placeBuilding('stable', 1220, 4660);
  placeBuilding('tractor_shed', 1040, 4740);
  placeBuilding('village_house', 1260, 5140);
  placeBuilding('house_stone', 1080, 5260);
  placeBuilding('silo', 1260, 680);
  placeBuilding('granary', 1060, 740);

  // --- B. North Urban Micro-District (Soviet Slab High-Rises, x: 1620..3360, y: 1180..1940) ---
  placeBuilding('slab_block', 1780, 1340);
  placeBuilding('slab_block', 2080, 1340);
  placeBuilding('point_block', 2360, 1320);
  placeBuilding('l_apartment', 1780, 1620);
  placeBuilding('courtyard', 2120, 1640);
  placeBuilding('school', 2380, 1640);
  placeBuilding('tenement', 1780, 1880);
  placeBuilding('supermarket', 2120, 1900);
  placeBuilding('parking_garage', 2400, 1900);
  // NE urban pocket near M-03 bridge
  placeBuilding('office_block', 2840, 1320);
  placeBuilding('office_glass', 3120, 1340);
  placeBuilding('slab_block', 2860, 1640);
  placeBuilding('ruin_corner', 3180, 1640);
  placeBuilding('tenement', 2860, 1880);
  placeBuilding('ruin_shell', 3220, 1880);
  placeBuilding('gas_station', 3320, 1180);
  // North highway fringe
  placeBuilding('auto_garage', 1840, 820);
  placeBuilding('warehouse', 2140, 800);
  placeBuilding('bus_depot', 2980, 820);

  // --- C. Central Civic Core & Downtown Bakhmut (x: 1620..3380, y: 2220..3960) ---
  // North of Central Boulevard (y: 2240..2980)
  placeBuilding('hotel', 1780, 2360);
  placeBuilding('l_apartment', 2100, 2360);
  placeBuilding('hospital', 2400, 2380);
  placeBuilding('fire_station', 1760, 2660);
  placeBuilding('bank', 2040, 2680);
  placeBuilding('library', 2360, 2700);
  placeBuilding('police_station', 1780, 2940);
  placeBuilding('town_hall', 2140, 2940);
  placeBuilding('metro_entrance', 2460, 2980);
  // East of Civic Avenue (Central Square to Riverbank)
  placeBuilding('church', 2880, 2360);
  placeBuilding('bazaar', 3160, 2380);
  placeBuilding('market_row', 2880, 2680);
  placeBuilding('courtyard', 3180, 2700);
  placeBuilding('office_glass', 2880, 2960);
  placeBuilding('corner_shop', 3180, 2980);
  placeBuilding('ruin_corner', 3390, 2960);
  // South of Central Boulevard (y: 3300..3980)
  placeBuilding('stadium', 1860, 3480);
  placeBuilding('gymnasium', 2220, 3420);
  placeBuilding('clinic', 2440, 3420);
  placeBuilding('point_block', 2200, 3720);
  placeBuilding('l_apartment', 2440, 3740);
  placeBuilding('bathhouse', 1760, 3860);
  placeBuilding('cafe', 2020, 3920);
  placeBuilding('tenement', 2880, 3360);
  placeBuilding('slab_block', 3200, 3380);
  placeBuilding('mosque', 2900, 3660);
  placeBuilding('ruin_shell', 3240, 3680);
  placeBuilding('prison', 2880, 3940);
  placeBuilding('ruin_corner', 3240, 3940);

  // --- D. Southern Residential & Rail Approach Quarter (x: 1620..3360, y: 4260..5400) ---
  placeBuilding('courtyard', 1800, 4360);
  placeBuilding('slab_block', 2140, 4360);
  placeBuilding('school', 2420, 4380);
  placeBuilding('tenement', 1820, 4680);
  placeBuilding('corner_shop', 2120, 4680);
  placeBuilding('auto_garage', 2400, 4680);
  placeBuilding('l_apartment', 2880, 4360);
  placeBuilding('point_block', 3180, 4360);
  placeBuilding('villa', 2880, 4680);
  placeBuilding('mosque_shrine', 3180, 4680);
  placeBuilding('ruin_shell', 3360, 4740);
  placeBuilding('warehouse', 1940, 5140);
  placeBuilding('bus_depot', 2320, 5160);
  placeBuilding('village_house', 2920, 5160);
  placeBuilding('house_stone', 3180, 5180);

  // --- E. Eastern Heavy Industrial, AZOM Metalworks & Rail Yard (x: 3960..4840, y: 760..3020) ---
  placeBuilding('lighthouse', 3840, 620); // River navigation beacon
  placeBuilding('watchtower', 4020, 820);
  placeBuilding('silo', 4560, 780);
  placeBuilding('factory', 4620, 1280);
  placeBuilding('mine_headframe', 4640, 1620);
  placeBuilding('brick_kiln', 4620, 1900);
  placeBuilding('refinery_tower', 4060, 1340);
  placeBuilding('fuel_depot', 4060, 1680);
  placeBuilding('power_substation', 4060, 1940);
  placeBuilding('train_station', 4130, 2320);
  placeBuilding('warehouse', 4600, 2320);
  placeBuilding('hangar', 4620, 2660);
  placeBuilding('container_stack', 4540, 2940);
  placeBuilding('scrapyard', 4060, 2660);
  placeBuilding('sawmill', 4060, 2940);
  placeBuilding('comms_station', 4760, 2960);

  // --- F. Eastern Suburbs, Monastery Ridge & Military Command Heights (x: 4020..5920) ---
  // NE Command Heights (fortified military complex)
  placeBuilding('command_post', 5540, 1340);
  placeBuilding('barracks', 5340, 1520);
  placeBuilding('armory', 5720, 1540);
  placeBuilding('control_tower', 5540, 1680);
  placeBuilding('ammo_dump', 5240, 1220);
  placeBuilding('motor_pool', 5200, 1780);
  placeBuilding('watchtower', 5060, 1120);
  // Eastern Suburbs (Zabakhmutka private sector, y: 3260..4820)
  placeBuilding('ruin_corner', 4040, 3320);
  placeBuilding('ruin_shell', 4040, 3620);
  placeBuilding('village_house', 4540, 3360);
  placeBuilding('house_stone', 4740, 3380);
  placeBuilding('villa', 4540, 3640);
  placeBuilding('clinic', 4760, 3680);
  placeBuilding('ruin_shell', 4520, 3920);
  placeBuilding('corner_shop', 4740, 3940);
  placeBuilding('village_house', 4080, 4340);
  placeBuilding('ruin_corner', 4080, 4660);
  placeBuilding('minaret', 4560, 4380);
  placeBuilding('mausoleum', 4740, 4440);
  placeBuilding('village_house', 4560, 4700);
  placeBuilding('house_stone', 4760, 4720);
  // SE Monastery Ridge & Southern Bastion
  placeBuilding('monastery', 5480, 4540);
  placeBuilding('barracks', 5320, 5200);
  placeBuilding('field_hospital', 5620, 5240);
  placeBuilding('armory', 5140, 5360);
  placeBuilding('checkpoint', 5060, 3040, { isCheckpoint: true });
  placeBuilding('checkpoint', 5060, 4840, { isCheckpoint: true });
  placeBuilding('comms_station', 5580, 2940);
  placeBuilding('watchtower', 5620, 3320);

  // =========================================================================
  // 7. RAILCARS, FUEL TANKS, QUARRY CLIFFS & EMBANKMENTS
  // =========================================================================
  for (const ry of [1340, 1520, 1760, 2140, 2480, 2740, 3440, 3860, 4460]) {
    addRailcar(4260, ry);
  }
  for (const ry of [1440, 1980, 2600]) {
    addRailcar(4390, ry);
  }
  addFuelTank(4120, 1520);
  addFuelTank(4150, 1760);
  addFuelTank(4180, 1520);
  addFuelTank(4210, 1760);
  addFuelTank(4720, 2140);
  addFuelTank(4785, 2140);
  addFuelTank(1180, 2560);
  addFuelTank(1380, 3340);

  // Quarry rock ridges flanking NE heights, SE Monastery Ridge & NW overlook
  addRockRidge(5780, 1140, 6020, 1340);
  addRockRidge(5780, 4280, 6020, 4520);
  addRockRidge(5180, 4780, 5420, 4840);
  addRockRidge(720, 1380, 960, 1280);
  addRockRidge(2920, 540, 3220, 560);

  // Rail & road sunken cuts / embankments
  addEmbankment(4200, 1120, 4200, 1940, false);
  addEmbankment(4200, 3280, 4200, 4040, false);
  addEmbankment(1560, 3050, 1980, 3050, true);
  addEmbankment(3460, 1140, 3460, 1840, false);

  // =========================================================================
  // 8. LAYERED EASTERN FRONT TRENCH NETWORKS, WIRE, TEETH & BARRICADES
  // =========================================================================
  // Primary Eastern Zig-Zag Trench Belt (North -> South along x: 5160..5420)
  addZigZagTrenchLine([
    { x: 5160, y: 1220 },
    { x: 5260, y: 1460 },
    { x: 5140, y: 1720 },
    { x: 5280, y: 1960 },
  ]);
  addZigZagTrenchLine([
    { x: 5240, y: 2220 },
    { x: 5360, y: 2480 },
    { x: 5200, y: 2740 },
    { x: 5340, y: 2980 },
  ]);
  addZigZagTrenchLine([
    { x: 5260, y: 3280 },
    { x: 5390, y: 3540 },
    { x: 5220, y: 3800 },
    { x: 5360, y: 4040 },
  ]);
  addZigZagTrenchLine([
    { x: 5180, y: 4280 },
    { x: 5310, y: 4540 },
    { x: 5160, y: 4780 },
  ]);

  // Secondary Eastern Support Trench Line (x: 5540..5680)
  addZigZagTrenchLine([
    { x: 5560, y: 2340 },
    { x: 5660, y: 2660 },
    { x: 5540, y: 2940 },
  ]);
  addZigZagTrenchLine([
    { x: 5560, y: 3360 },
    { x: 5680, y: 3680 },
    { x: 5560, y: 3980 },
  ]);

  // Western Shelterbelt Defensive Trenches (facing East along farmland tree rows)
  addZigZagTrenchLine([
    { x: 1320, y: 1340 },
    { x: 1240, y: 1620 },
    { x: 1340, y: 1880 },
  ]);
  addZigZagTrenchLine([
    { x: 1320, y: 2320 },
    { x: 1220, y: 2600 },
    { x: 1320, y: 2840 },
  ]);
  addZigZagTrenchLine([
    { x: 1320, y: 3440 },
    { x: 1220, y: 3720 },
    { x: 1320, y: 3980 },
  ]);

  // Riverbank Bridgehead Trenches (both East & West sides)
  addTrench(3410, 900, 3410, 1140);
  addTrench(3860, 900, 3860, 1140);
  addTrench(3470, 3000, 3470, 3280);
  addTrench(3960, 3000, 3960, 3280);
  addTrench(3410, 4780, 3410, 5040);
  addTrench(3860, 4780, 3860, 5040);

  // Dugouts, Pillboxes, MG Nests & Drone Nets
  addDugout(5290, 1580, Math.PI);
  addDugout(5340, 2600, Math.PI);
  addDugout(5360, 3660, Math.PI);
  addDugout(5290, 4640, Math.PI);
  addDugout(1260, 1620, 0);
  addDugout(1240, 2600, 0);
  addDugout(1240, 3720, 0);

  addPillbox(5100, 1080, Math.PI);
  addPillbox(5120, 3220, Math.PI);
  addPillbox(5100, 4840, Math.PI);
  addPillbox(3920, 3220, Math.PI);
  addPillbox(3450, 3040, 0);
  addPillbox(1560, 3040, 0);

  addMgNest(5180, 2360, Math.PI);
  addMgNest(5180, 3440, Math.PI);
  addMgNest(3940, 2040, Math.PI);
  addMgNest(3460, 2040, 0);
  addMgNest(1560, 1100, 0);

  addDroneNet(5260, 2500, 5360, 2680);
  addDroneNet(5260, 3560, 5360, 3740);
  addDroneNet(1220, 2520, 1300, 2680);

  // Barbed wire & Surovikin-style Dragon's Teeth anti-tank lines
  addWire(5040, 1320, 5040, 1920);
  addWire(5080, 2240, 5080, 2960);
  addWire(5080, 3320, 5080, 4000);
  addWire(5040, 4320, 5040, 4820);
  addDragonsTeeth(5020, 2120, 5020, 2920);
  addDragonsTeeth(5020, 3340, 5020, 4020);
  addDragonsTeeth(1560, 2180, 1560, 2860);
  addDragonsTeeth(1560, 3340, 1560, 3980);

  // Urban street sandbag barricades & industrial compound walls
  addSandbag(2540, 3060, 2700, 3060);
  addSandbag(2540, 3220, 2700, 3220);
  addSandbag(2540, 1980, 2700, 1980);
  addSandbag(2540, 4200, 2700, 4200);
  addSandbag(3480, 3060, 3540, 3220);
  addSandbag(3920, 3060, 3980, 3220);
  addWall(4460, 1140, 4820, 1140);
  addWall(4460, 2980, 4820, 2980);
  addWall(1960, 2840, 2320, 2840);
  addWall(1680, 3260, 2060, 3260);
  addWall(5320, 4380, 5660, 4380);

  // Pre-laid defensive mine belts in no-man's-land (never on HQ or bridges)
  const mineCoords: Array<[number, number, 'at_mine' | 'ap_mine', 'enemy' | 'player']> = [
    [5000, 2320, 'at_mine', 'enemy'],
    [5000, 2580, 'at_mine', 'enemy'],
    [5000, 2840, 'ap_mine', 'enemy'],
    [5000, 3440, 'at_mine', 'enemy'],
    [5000, 3720, 'ap_mine', 'enemy'],
    [5000, 3940, 'at_mine', 'enemy'],
    [5000, 4460, 'at_mine', 'enemy'],
    [3920, 1980, 'ap_mine', 'enemy'],
    [3920, 5680, 'ap_mine', 'enemy'],
    [1540, 2440, 'at_mine', 'player'],
    [1540, 3620, 'at_mine', 'player'],
  ];
  for (const [mx, my, kind, team] of mineCoords) {
    initialMines.push({ kind, x: mx, y: my, team });
  }

  // =========================================================================
  // 9. SIGNATURE DONBAS TREE SHELTERBELTS, GROVES, HEDGEROWS & SHELL CRATERS
  // =========================================================================
  const addForestBelt = (
    id: string,
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    treeCount: number
  ) => {
    const trees: Array<{ x: number; y: number; r: number }> = [];
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    for (let i = 0; i < treeCount; i++) {
      const a = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * 0.88;
      const lx = Math.cos(a) * rx * rad;
      const ly = Math.sin(a) * ry * rad;
      const tx = x + lx * cosR - ly * sinR;
      const ty = y + lx * sinR + ly * cosR;
      if (isPointInDeepWater(tx, ty, waterZones, bridges, true, riverIslands)) continue;
      if (isPointOnRoad(tx, ty, roads)) continue;
      trees.push({ x: tx, y: ty, r: 16 + rand() * 14 });
    }
    forests.push({ id, x, y, rx, ry, rotation, trees });
  };

  // Western Agricultural Poplar/Pine Shelterbelts (iconic linear field dividers!)
  addForestBelt('belt_nw_h1', 740, 820, 420, 52, 0.01, 22);
  addForestBelt('belt_nw_h2', 740, 1960, 420, 50, -0.01, 22);
  addForestBelt('belt_nw_v1', 740, 1460, 54, 340, 0.0, 20);
  addForestBelt('belt_w_h3', 660, 2940, 360, 48, 0.0, 18);
  addForestBelt('belt_sw_h1', 740, 3360, 420, 50, 0.01, 20);
  addForestBelt('belt_sw_h2', 740, 4120, 420, 52, -0.01, 22);
  addForestBelt('belt_sw_v1', 760, 4560, 56, 320, 0.0, 18);
  addForestBelt('belt_sw_woods', 560, 5440, 280, 220, 0.14, 24);
  addForestBelt('belt_nw_woods', 440, 480, 260, 200, -0.1, 22);

  // Urban Central Park & River Riparian Woods
  addForestBelt('grove_central_park', 2460, 2680, 150, 130, 0.05, 14);
  addForestBelt('grove_n_river_w', 3430, 1520, 95, 290, 0.06, 20);
  addForestBelt('grove_n_river_e', 3850, 740, 110, 240, -0.05, 18);
  addForestBelt('grove_c_river_e', 3910, 2620, 95, 280, 0.04, 18);
  addForestBelt('grove_s_river_w', 3440, 4340, 105, 280, -0.06, 18);
  addForestBelt('grove_s_river_e', 3880, 5340, 130, 290, 0.08, 22);

  // Eastern Trench-Line Treelines & Ridge Copses
  addForestBelt('belt_ne_woods', 5720, 620, 310, 220, -0.08, 26);
  addForestBelt('belt_e_shelter_n', 5780, 2120, 340, 54, 0.02, 18);
  addForestBelt('belt_e_shelter_s', 5780, 3960, 340, 54, -0.02, 18);
  addForestBelt('belt_se_woods', 5820, 5680, 320, 240, 0.12, 26);
  addForestBelt('belt_n_highway', 2220, 420, 380, 60, 0.0, 20);
  addForestBelt('belt_s_fields', 2240, 5680, 380, 64, 0.01, 20);

  // Farm & Suburb Hedgerows
  addHedgerow(340, 1220, 640, 1220);
  addHedgerow(340, 2260, 640, 2260);
  addHedgerow(340, 3780, 640, 3780);
  addHedgerow(4460, 3240, 4820, 3240);
  addHedgerow(4460, 4220, 4820, 4220);

  // Destructible standing trees along the 21 shelterbelts, parks, and riverbanks
  for (const belt of forests) {
    const count = 4;
    for (let ti = 0; ti < count; ti++) {
      const ang = rand() * Math.PI * 2;
      const distR = Math.sqrt(rand()) * 0.78;
      const tx = belt.x + Math.cos(ang) * belt.rx * distR;
      const ty = belt.y + Math.sin(ang) * belt.ry * distR;
      if (tx < 220 || tx > WORLD_W - 220 || ty < 220 || ty > WORLD_H - 220) continue;
      if (isPointInDeepWater(tx, ty, waterZones, bridges, true, riverIslands)) continue;
      if (isPointOnRoad(tx, ty, roads)) continue;
      if (nearImportantHq(tx, ty, 240)) continue;
      if (covers.some((c) => c.kind === 'building' && Math.hypot(c.x - tx, c.y - ty) < 85)) continue;
      addCover({
        kind: 'tree',
        x: tx,
        y: ty,
        radius: 17 + rand() * 5,
        hp: 210,
        maxHp: 210,
        protection: 0.36,
        directional: false,
        blocksSight: false,
        destroyed: false,
      });
    }
  }

  // Splintered fallen trees & artillery craters along active frontline corridors
  for (let i = 0; i < 42; i++) {
    const scar = shellScarZones[i % shellScarZones.length];
    const ang = rand() * Math.PI * 2;
    const distR = Math.sqrt(rand()) * 0.85;
    const cx = scar.x + Math.cos(ang) * scar.rx * distR;
    const cy = scar.y + Math.sin(ang) * scar.ry * distR;
    if (isPointInDeepWater(cx, cy, waterZones, bridges, true, riverIslands)) continue;
    if (isPointOnRoad(cx, cy, roads)) continue;
    if (nearImportantHq(cx, cy, 240)) continue;
    addCrater(cx, cy, 22 + rand() * 18);
    if (i % 5 === 0) {
      addCover({
        kind: 'fallen_tree',
        x: cx + 24,
        y: cy - 12,
        x2: cx + 68,
        y2: cy + 14,
        radius: 14,
        hp: 260,
        maxHp: 260,
        protection: 0.44,
        directional: true,
        blocksSight: false,
        destroyed: false,
      });
    }
  }

  // Roadside sunken drainage ditches along highways and rural causeways
  const roadsideDitches: Array<[number, number, number, number]> = [
    [980, 955, 1340, 955],
    [1860, 1085, 2240, 1085],
    [4380, 960, 4760, 960],
    [1040, 3060, 1380, 3060],
    [1540, 4860, 1920, 4860],
    [4120, 4990, 4520, 4990],
  ];
  for (const [x1, y1, x2, y2] of roadsideDitches) {
    addCover({
      kind: 'ditch',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 18,
      hp: 99999,
      maxHp: 99999,
      protection: 0.58,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  }

  // Pure combat sandbox uses zero capture sectors
  const sectors: Sector[] = [];

  return {
    theme,
    width: WORLD_W,
    height: WORLD_H,
    spawnLayout: spawn.spawnLayout,
    playerHq: spawn.playerHq,
    enemyHq: spawn.enemyHq,
    playerDeployZone: spawn.playerDeployZone,
    enemyDeployZone: spawn.enemyDeployZone,
    sectors,
    covers,
    roads,
    waterZones,
    bridges,
    railTracks,
    initialMines,
    forests,
    hills,
    marshes,
    riverIslands,
    agriculturalFields,
    urbanPlazas,
    shellScarZones,
    opforFrontlineLanes: spawn.opforFrontlineLanes,
    opforReserveHubs: spawn.opforReserveHubs,
  };
}
