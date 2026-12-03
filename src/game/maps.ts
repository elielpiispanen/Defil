import { createBuildingCoverSpec } from './buildings';
import type {
  BridgeSpan,
  BuildingStyle,
  CoverObject,
  CustomMineSeed,
  ElevationHill,
  ForestZone,
  MapId,
  MarshZone,
  RailTrack,
  RiverIsland,
  Sector,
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

export interface MapData {
  theme: MapTheme;
  width: number;
  height: number;
  playerHq: Vec2;
  enemyHq: Vec2;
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
  /** Per-map OPFOR operational frontline lane anchors (North -> South), 5 lanes */
  opforFrontlineLanes: Vec2[];
  /** Per-map rear staging hubs for OPFOR's uncommitted mobile reserve */
  opforReserveHubs: Vec2[];
}

/** Default 5 operational frontline lane anchors spanning OPFOR's NE front belt (North -> South) */
export const DEFAULT_OPFOR_FRONTLINE_LANES: Vec2[] = [
  { x: 2760, y: 1260 }, // Far North Wing
  { x: 3420, y: 1860 }, // North-Center Sector
  { x: 4160, y: 2240 }, // Center Highway Redoubt
  { x: 4480, y: 2940 }, // South-Center Sector
  { x: 5120, y: 3620 }, // Far South Wing
];

/** Default rear staging hubs behind OPFOR's frontline for uncommitted Mobile Reserve units */
export const DEFAULT_OPFOR_RESERVE_HUBS: Vec2[] = [
  { x: 5220, y: 1180 }, // Central Highway Reserve Staging
  { x: 4720, y: 820 }, // Northern Feeder Road Reserve
  { x: 5560, y: 1680 }, // Southern Feeder Road Reserve
];

/** River Crossing lanes anchor on the twin stone bridges — the only armor crossings */
export const RIVER_CROSSING_OPFOR_FRONTLINE_LANES: Vec2[] = [
  { x: 2760, y: 1260 }, // Far North Wing, north of North Bridge
  { x: 2160, y: 2160 }, // North Arched Stone Bridge bridgehead
  { x: 3200, y: 3200 }, // Central Island Stone Bridge bridgehead
  { x: 4480, y: 2940 }, // South-Center Sector
  { x: 5120, y: 3620 }, // Far South Wing, overlooking the ford
];

export function getOpforFrontlineLanes(mapId: MapId): Vec2[] {
  return mapId === 'river_crossing'
    ? RIVER_CROSSING_OPFOR_FRONTLINE_LANES
    : DEFAULT_OPFOR_FRONTLINE_LANES;
}

export function getOpforReserveHubs(mapId: MapId): Vec2[] {
  return DEFAULT_OPFOR_RESERVE_HUBS;
}

export const WORLD_W = 6400;
export const WORLD_H = 6400;
export const DEPLOY_DIAG_THRESHOLD = 1120;

export const MAP_THEMES: Record<MapId, MapTheme> = {
  eastern_trenches: {
    id: 'eastern_trenches',
    name: 'EASTERN TRENCHES',
    subtitle: '6.4km mudfields, zig-zag dugouts & wide open killing fields',
    groundBase: '#4d4a40',
    groundPatchA: '#5f5b4d',
    groundPatchB: '#3c3a32',
    frostTint: 'rgba(218, 224, 226, 0.16)',
    roadColor: '#474642',
    roadBorder: '#302f2b',
    trenchDirt: '#27221b',
    trenchEdge: '#5b5040',
    treeFoliageA: '#3d4c39',
    treeFoliageB: '#2d3a2c',
    buildingWall: '#6f6c62',
    buildingRoof: '#4d4d49',
    ambientSky: '#151918',
  },
  urban_crossroads: {
    id: 'urban_crossroads',
    name: 'URBAN CROSSROADS',
    subtitle: '6.4km shattered districts, fortified basements & highway boulevards',
    groundBase: '#4b4c49',
    groundPatchA: '#5b5b56',
    groundPatchB: '#3a3b39',
    frostTint: null,
    roadColor: '#36383a',
    roadBorder: '#575a5c',
    trenchDirt: '#2c2824',
    trenchEdge: '#665e54',
    treeFoliageA: '#46543d',
    treeFoliageB: '#35402f',
    buildingWall: '#7e7a71',
    buildingRoof: '#52514d',
    ambientSky: '#141618',
  },
  desert_ridge: {
    id: 'desert_ridge',
    name: 'DESERT RIDGE',
    subtitle: '6.4km arid plains, dug-in revetments & long armored highway corridors',
    groundBase: '#9a845d',
    groundPatchA: '#ad966c',
    groundPatchB: '#836f4d',
    frostTint: null,
    roadColor: '#7a684a',
    roadBorder: '#605139',
    trenchDirt: '#54432d',
    trenchEdge: '#b69f73',
    treeFoliageA: '#5c6b42',
    treeFoliageB: '#475534',
    buildingWall: '#b59f79',
    buildingRoof: '#8a7656',
    ambientSky: '#1e1913',
  },
  river_crossing: {
    id: 'river_crossing',
    name: 'RIVER CROSSING',
    subtitle: '6.4km river valley, twin destructible bridges & southern infantry ford',
    groundBase: '#464d3e',
    groundPatchA: '#565e4b',
    groundPatchB: '#363c30',
    frostTint: null,
    roadColor: '#454745',
    roadBorder: '#2e312e',
    trenchDirt: '#29241d',
    trenchEdge: '#5c5243',
    treeFoliageA: '#364b35',
    treeFoliageB: '#263826',
    buildingWall: '#6d7068',
    buildingRoof: '#4a4e49',
    ambientSky: '#12181a',
  },
  rail_yard: {
    id: 'rail_yard',
    name: 'RAIL YARD',
    subtitle: '6.4km freight sidings, steel boxcars & flanked rail approaches',
    groundBase: '#484744',
    groundPatchA: '#56544f',
    groundPatchB: '#383735',
    frostTint: null,
    roadColor: '#3a3c3e',
    roadBorder: '#575856',
    trenchDirt: '#2c2722',
    trenchEdge: '#685e51',
    treeFoliageA: '#434e3a',
    treeFoliageB: '#323c2c',
    buildingWall: '#746c63',
    buildingRoof: '#4e4842',
    ambientSky: '#161515',
  },
};

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function isPointOnIntactBridge(x: number, y: number, bridges: BridgeSpan[]): BridgeSpan | null {
  for (let i = 0; i < bridges.length; i++) {
    const b = bridges[i];
    if (b.destroyed) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    const along = (dx - dy) * 0.7071;
    const across = (dx + dy) * 0.7071;
    if (Math.abs(along) <= b.halfLength && Math.abs(across) <= b.halfWidth) {
      return b;
    }
  }
  return null;
}

export function isPointInShallowFord(x: number, y: number, waterZones: WaterZone[]): boolean {
  const diag = y - x;
  const sum = x + y;
  for (let i = 0; i < waterZones.length; i++) {
    const w = waterZones[i];
    if (diag >= w.minDiag && diag <= w.maxDiag) {
      if (Math.abs(sum - w.fordCenterSum) <= w.fordHalfWidth) {
        return true;
      }
    }
  }
  return false;
}

export function isPointOnRiverIsland(x: number, y: number, islands?: RiverIsland[]): boolean {
  if (!islands || islands.length === 0) return false;
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const dx = x - isl.x;
    const dy = y - isl.y;
    const cos = Math.cos(-isl.rotation);
    const sin = Math.sin(-isl.rotation);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const nx = lx / Math.max(1, isl.rx);
    const ny = ly / Math.max(1, isl.ry);
    if (nx * nx + ny * ny <= 1.0) return true;
  }
  return false;
}

export function isPointInDeepWater(
  x: number,
  y: number,
  waterZones: WaterZone[],
  bridges: BridgeSpan[],
  isVehicle: boolean,
  riverIslands?: RiverIsland[]
): boolean {
  if (waterZones.length === 0) return false;
  if (isPointOnIntactBridge(x, y, bridges)) return false;
  if (isPointOnRiverIsland(x, y, riverIslands)) return false;

  const diag = y - x;
  const sum = x + y;
  for (let i = 0; i < waterZones.length; i++) {
    const w = waterZones[i];
    if (diag >= w.minDiag && diag <= w.maxDiag) {
      if (!isVehicle && Math.abs(sum - w.fordCenterSum) <= w.fordHalfWidth) {
        return false;
      }
      return true;
    }
  }
  return false;
}

export function isPointOnRoad(x: number, y: number, roads: MapRoad[]): boolean {
  for (const r of roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1) continue;
      let t = ((x - a.x) * dx + (y - a.y) * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if (Math.hypot(x - px, y - py) <= r.width * 0.65) return true;
    }
  }
  return false;
}

export function isPointInForest(x: number, y: number, forests: ForestZone[]): boolean {
  for (let i = 0; i < forests.length; i++) {
    const f = forests[i];
    const dx = x - f.x;
    const dy = y - f.y;
    const cos = Math.cos(-f.rotation);
    const sin = Math.sin(-f.rotation);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const nx = lx / Math.max(1, f.rx);
    const ny = ly / Math.max(1, f.ry);
    if (nx * nx + ny * ny <= 1.0) return true;
  }
  return false;
}

export function isPointInMarsh(x: number, y: number, marshes: MarshZone[]): boolean {
  for (let i = 0; i < marshes.length; i++) {
    const m = marshes[i];
    const dx = x - m.x;
    const dy = y - m.y;
    const cos = Math.cos(-m.rotation);
    const sin = Math.sin(-m.rotation);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const nx = lx / Math.max(1, m.rx);
    const ny = ly / Math.max(1, m.ry);
    if (nx * nx + ny * ny <= 1.0) return true;
  }
  return false;
}

export function getElevationTierAt(x: number, y: number, hills: ElevationHill[]): 0 | 1 | 2 {
  let best: 0 | 1 | 2 = 0;
  for (let i = 0; i < hills.length; i++) {
    const h = hills[i];
    const nx = (x - h.x) / Math.max(1, h.rx);
    const ny = (y - h.y) / Math.max(1, h.ry);
    const dSq = nx * nx + ny * ny;
    if (dSq <= 1.0) {
      if (h.tier === 2 && dSq <= (h.isPlateau ? 0.62 : 0.42)) {
        return 2;
      }
      if (best < 1) best = 1;
    }
  }
  return best;
}

export function generateMap(mapId: MapId): MapData {
  const theme = MAP_THEMES[mapId];
  const seed =
    mapId === 'eastern_trenches'
      ? 52467
      : mapId === 'urban_crossroads'
        ? 88123
        : mapId === 'desert_ridge'
          ? 41907
          : mapId === 'river_crossing'
            ? 73319
            : 61942;
  const rand = seededRandom(seed);

  const S = 2; // Operational 6.4km scale factor over original 3.2km base layout
  const playerHq: Vec2 = { x: 380 * S, y: 2820 * S };
  const enemyHq: Vec2 = { x: 2820 * S, y: 380 * S };

  const waterZones: WaterZone[] = [];
  const bridges: BridgeSpan[] = [];
  const railTracks: RailTrack[] = [];
  const initialMines: CustomMineSeed[] = [];
  const riverIslands: RiverIsland[] = [];

  if (mapId === 'river_crossing') {
    // Wide diagonal river splitting SW (wy - wx > 230) from NE (wy - wx < -230)
    // with a central fortified river island town splitting the highway into twin stone bridges!
    waterZones.push({
      id: 'riv_main',
      minDiag: -230,
      maxDiag: 230,
      fordCenterSum: 4060 * S, // South-east shallow infantry ford near (4060, 4060)
      fordHalfWidth: 230,
    });
    riverIslands.push({
      id: 'island_central',
      x: 1600 * S,
      y: 1600 * S,
      rx: 430,
      ry: 210,
      rotation: Math.PI * 0.25,
    });
    bridges.push(
      {
        id: 'bridge_center',
        name: 'Central Island Stone Bridge',
        x: 1600 * S,
        y: 1600 * S,
        halfLength: 275,
        halfWidth: 64,
        hp: 980,
        maxHp: 980,
        destroyed: false,
      },
      {
        id: 'bridge_north',
        name: 'North Arched Stone Bridge',
        x: 1080 * S,
        y: 1080 * S,
        halfLength: 255,
        halfWidth: 52,
        hp: 840,
        maxHp: 840,
        destroyed: false,
      }
    );
  }

  if (mapId === 'rail_yard') {
    // 4 parallel industrial rail lines running across the 6.4km theater
    for (const offset of [-360 * S, -110 * S, 130 * S, 380 * S]) {
      railTracks.push({
        points: [
          {
            x: Math.max(200, Math.min(WORLD_W - 200, 360 * S + offset)),
            y: Math.max(200, Math.min(WORLD_H - 200, 360 * S - offset)),
          },
          {
            x: Math.max(200, Math.min(WORLD_W - 200, 2840 * S + offset)),
            y: Math.max(200, Math.min(WORLD_H - 200, 2840 * S - offset)),
          },
        ],
      });
    }
  }

  // Pure Combat Sandbox: zero capture points
  const sectors: Sector[] = [];

  // Operational highway & lateral road network (fast vehicle maneuver corridors)
  const roads: MapRoad[] = [
    {
      width: 76,
      points: [
        { x: 180 * S, y: 3020 * S },
        { x: 920 * S, y: 2280 * S },
        { x: 1600 * S, y: 1600 * S },
        { x: 2280 * S, y: 920 * S },
        { x: 3020 * S, y: 180 * S },
      ],
    },
    ...(mapId === 'river_crossing'
      ? [
          {
            width: 56,
            points: [
              { x: 640 * S, y: 1520 * S },
              { x: 1080 * S, y: 1080 * S },
              { x: 1520 * S, y: 640 * S },
            ],
          },
          {
            width: 48,
            points: [
              { x: 1580 * S, y: 2480 * S },
              { x: 2030 * S, y: 2030 * S },
              { x: 2480 * S, y: 1580 * S },
            ],
          },
          // Lateral rear feeder roads on both riverbanks for reserve redeployment
          {
            width: 48,
            points: [
              { x: 1200 * S, y: 400 * S },
              { x: 1900 * S, y: 1100 * S },
              { x: 2600 * S, y: 1800 * S },
            ],
          },
        ]
      : [
          {
            width: 58,
            points: [
              { x: 560 * S, y: 560 * S },
              { x: 1120 * S, y: 1120 * S },
              { x: 1600 * S, y: 1600 * S },
              { x: 2080 * S, y: 2080 * S },
              { x: 2640 * S, y: 2640 * S },
            ],
          },
          // Parallel northern & southern flanking dirt/asphalt tracks for armored convoys
          {
            width: 46,
            points: [
              { x: 460 * S, y: 2200 * S },
              { x: 1120 * S, y: 1120 * S },
              { x: 2200 * S, y: 460 * S },
            ],
          },
          {
            width: 46,
            points: [
              { x: 1000 * S, y: 2740 * S },
              { x: 2080 * S, y: 2080 * S },
              { x: 2740 * S, y: 1000 * S },
            ],
          },
        ]),
  ];

  const covers: CoverObject[] = [];
  let cid = 1;
  const addCover = (c: Omit<CoverObject, 'id'>) => {
    covers.push({ id: `cov_${cid++}`, ...c });
  };

  const addDugout = (x: number, y: number, ownerTeam?: 'player' | 'enemy') => {
    addCover({
      kind: 'dugout',
      x,
      y,
      width: 54,
      height: 42,
      radius: 26,
      hp: 580,
      maxHp: 580,
      protection: 0.84,
      directional: false,
      blocksSight: true,
      ownerTeam,
      destroyed: false,
      occupantIds: [],
      occupantCapacity: 6,
      windowFlash: 0,
      hasCamoNet: true,
      hasAmmoCrates: true,
    });
  };

  const addZigZagTrench = (
    cx: number,
    cy: number,
    ownerTeam?: 'player' | 'enemy',
    withDugout = true
  ) => {
    // 3 connected sawtooth zig-zag earthwork bays with revetments, duckboards & parapet berms
    const p0 = { x: cx - 114, y: cy - 86 };
    const p1 = { x: cx - 18, y: cy - 42 };
    const p2 = { x: cx + 18, y: cy + 42 };
    const p3 = { x: cx + 114, y: cy + 86 };

    addCover({
      kind: 'trench',
      x: p0.x,
      y: p0.y,
      x2: p1.x,
      y2: p1.y,
      radius: 18,
      hp: 460,
      maxHp: 460,
      protection: 0.75,
      directional: false,
      blocksSight: false,
      ownerTeam,
      destroyed: false,
      hasCamoNet: true,
      hasAmmoCrates: false,
    });
    addCover({
      kind: 'trench',
      x: p1.x,
      y: p1.y,
      x2: p2.x,
      y2: p2.y,
      radius: 18,
      hp: 460,
      maxHp: 460,
      protection: 0.75,
      directional: false,
      blocksSight: false,
      ownerTeam,
      destroyed: false,
      hasCamoNet: false,
      hasAmmoCrates: true,
    });
    addCover({
      kind: 'trench',
      x: p2.x,
      y: p2.y,
      x2: p3.x,
      y2: p3.y,
      radius: 18,
      hp: 460,
      maxHp: 460,
      protection: 0.75,
      directional: false,
      blocksSight: false,
      ownerTeam,
      destroyed: false,
      hasCamoNet: ownerTeam !== undefined,
      hasAmmoCrates: true,
    });

    if (withDugout) {
      // Recessed timber-roofed dugout bunker tucked behind the traverse shoulder (off road centerline)
      const dir = ownerTeam === 'enemy' ? 1 : -1;
      const shoulder = ownerTeam === 'enemy' ? 54 : -54;
      addDugout(cx + dir * 44 + shoulder, cy - dir * 44 + shoulder, ownerTeam);
    }
  };

  const addPillbox = (x: number, y: number, facing: number, ownerTeam?: 'player' | 'enemy') => {
    addCover({
      kind: 'pillbox',
      x,
      y,
      width: 58,
      height: 48,
      radius: 28,
      hp: 1100,
      maxHp: 1100,
      protection: 0.88,
      directional: false,
      blocksSight: true,
      facing,
      ownerTeam,
      destroyed: false,
      occupantIds: [],
      occupantCapacity: 5,
      windowFlash: 0,
    });
  };

  const addDragonsTeethLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ownerTeam?: 'player' | 'enemy'
  ) => {
    addCover({
      kind: 'dragons_teeth',
      x: x1,
      y: y1,
      x2,
      y2,
      radius: 13,
      hp: 520,
      maxHp: 520,
      protection: 0.45,
      directional: true,
      blocksSight: false,
      ownerTeam,
      destroyed: false,
    });
  };

  // Player SW Alpha Trenchlines, Flank Pickets & Dugouts (6.4km operational positions)
  addZigZagTrench(1055 * S, 2145 * S, 'player', true);
  addZigZagTrench(790 * S, 2410 * S, 'player', true);
  addZigZagTrench(1275 * S, 1985 * S, 'player', false);
  addZigZagTrench(690 * S, 1840 * S, 'player', false);
  addZigZagTrench(1460 * S, 2560 * S, 'player', false);
  addPillbox(880 * S, 2320 * S, -Math.PI * 0.25, 'player');

  // Enemy NE Bravo Redoubt Trenchlines, Wide Frontline Belt & Concrete Pillboxes
  addZigZagTrench(2145 * S, 1055 * S, 'enemy', true);
  addZigZagTrench(2410 * S, 790 * S, 'enemy', true);
  addZigZagTrench(1925 * S, 1215 * S, 'enemy', true);
  addZigZagTrench(1560 * S, 780 * S, 'enemy', true);
  addZigZagTrench(2420 * S, 1640 * S, 'enemy', true);
  addPillbox(2320 * S, 880 * S, Math.PI * 0.75, 'enemy');
  addPillbox(1640 * S, 860 * S, Math.PI * 0.75, 'enemy');
  addPillbox(2340 * S, 1560 * S, Math.PI * 0.75, 'enemy');
  addDragonsTeethLine(2015 * S, 1020 * S, 2150 * S, 1155 * S, 'enemy');
  addDragonsTeethLine(1040 * S, 2045 * S, 1175 * S, 2180 * S, 'player');

  // Theater-specific central fortifications, dugouts, pillboxes, dragon's teeth & minefields
  if (mapId === 'eastern_trenches') {
    addZigZagTrench(1560 * S, 1560 * S, undefined, true);
    addZigZagTrench(1170 * S, 1185 * S, undefined, true);
    addZigZagTrench(2030 * S, 2015 * S, undefined, true);
    addZigZagTrench(1755 * S, 1395 * S, 'enemy', true);
    addZigZagTrench(1425 * S, 1785 * S, 'player', false);
    addPillbox(1810 * S, 1295 * S, Math.PI * 0.75, 'enemy');
    addDragonsTeethLine(1690 * S, 1320 * S, 1815 * S, 1445 * S, 'enemy');
    initialMines.push(
      { kind: 'at_mine', x: 1860 * S, y: 1340 * S, team: 'enemy' },
      { kind: 'ap_mine', x: 1715 * S, y: 1470 * S, team: 'enemy' },
      { kind: 'at_mine', x: 2040 * S, y: 1160 * S, team: 'enemy' },
      { kind: 'at_mine', x: 1460 * S, y: 940 * S, team: 'enemy' },
      { kind: 'at_mine', x: 2240 * S, y: 1740 * S, team: 'enemy' }
    );
  } else if (mapId === 'desert_ridge') {
    addZigZagTrench(1470 * S, 1690 * S, undefined, true);
    addZigZagTrench(1745 * S, 1485 * S, 'enemy', true);
    addZigZagTrench(1165 * S, 1165 * S, undefined, true);
    addZigZagTrench(2065 * S, 2065 * S, undefined, true);
    addPillbox(1795 * S, 1390 * S, Math.PI * 0.75, 'enemy');
    addDragonsTeethLine(1655 * S, 1365 * S, 1820 * S, 1530 * S, 'enemy');
    initialMines.push(
      { kind: 'at_mine', x: 1780 * S, y: 1420 * S, team: 'enemy' },
      { kind: 'at_mine', x: 1940 * S, y: 1260 * S, team: 'enemy' },
      { kind: 'ap_mine', x: 1680 * S, y: 1540 * S, team: 'enemy' }
    );
  } else if (mapId === 'river_crossing') {
    // Reinforced bank earthworks, pillboxes & dragon's teeth overlooking both bridges
    addZigZagTrench(1275 * S, 1925 * S, 'player', true);
    addZigZagTrench(1925 * S, 1275 * S, 'enemy', true);
    addZigZagTrench(1335 * S, 845 * S, 'enemy', true);
    addZigZagTrench(2265 * S, 1795 * S, 'enemy', true);
    addPillbox(1790 * S, 1410 * S, Math.PI * 0.75, 'enemy');
    addPillbox(1235 * S, 925 * S, Math.PI * 0.75, 'enemy');
    addDragonsTeethLine(1760 * S, 1315 * S, 1885 * S, 1440 * S, 'enemy');
    initialMines.push(
      { kind: 'at_mine', x: 1810 * S, y: 1390 * S, team: 'enemy' },
      { kind: 'at_mine', x: 1260 * S, y: 900 * S, team: 'enemy' },
      { kind: 'ap_mine', x: 2150 * S, y: 1910 * S, team: 'enemy' },
      { kind: 'ap_mine', x: 1920 * S, y: 1440 * S, team: 'enemy' },
      { kind: 'at_mine', x: 2060 * S, y: 1140 * S, team: 'enemy' }
    );
  } else if (mapId === 'rail_yard') {
    addDugout(1365 * S, 1835 * S, 'player');
    addDugout(1835 * S, 1365 * S, 'enemy');
    addDugout(1180 * S, 1180 * S, undefined);
    addDugout(2020 * S, 2020 * S, undefined);
    const railcars: Array<{ x: number; y: number }> = [
      { x: 1080 * S, y: 1080 * S },
      { x: 1260 * S, y: 1260 * S },
      { x: 1490 * S, y: 1490 * S },
      { x: 1720 * S, y: 1720 * S },
      { x: 1940 * S, y: 1940 * S },
      { x: 2140 * S, y: 2140 * S },
      { x: 1040 * S, y: 1420 * S },
      { x: 1240 * S, y: 1620 * S },
      { x: 1460 * S, y: 1840 * S },
      { x: 1680 * S, y: 2060 * S },
      { x: 1420 * S, y: 1040 * S },
      { x: 1620 * S, y: 1240 * S },
      { x: 1840 * S, y: 1460 * S },
      { x: 2060 * S, y: 1680 * S },
      { x: 1760 * S, y: 1010 * S },
      { x: 1010 * S, y: 1760 * S },
    ];
    for (const rc of railcars) {
      addCover({
        kind: 'railcar',
        x: rc.x,
        y: rc.y,
        radius: 28,
        width: 66,
        height: 28,
        floors: 1,
        hp: 620,
        maxHp: 620,
        protection: 0.72,
        directional: true,
        blocksSight: true,
        destroyed: false,
      });
    }
    initialMines.push(
      { kind: 'at_mine', x: 1690 * S, y: 1510 * S, team: 'enemy' },
      { kind: 'ap_mine', x: 1450 * S, y: 1450 * S, team: 'enemy' },
      { kind: 'at_mine', x: 1960 * S, y: 1240 * S, team: 'enemy' }
    );
  } else {
    addDugout(1450 * S, 1750 * S, 'player');
    addDugout(1750 * S, 1450 * S, 'enemy');
  }

  // Handcrafted Architectural Landmarks & Common City/Town Buildings tailored per theater
  const buildingSpecs: Array<{
    x: number;
    y: number;
    style: BuildingStyle;
    isCheckpoint?: boolean;
    capOverride?: number;
  }> =
    mapId === 'urban_crossroads'
      ? [
          // Civic Town Center & Boulevard Blocks (Men of War micro-cover + CoH boulevard chokes)
          { x: 1470, y: 1520, style: 'town_hall' },
          { x: 1750, y: 1690, style: 'office_block' },
          { x: 1320, y: 1020, style: 'l_apartment' },
          { x: 2180, y: 1840, style: 'courtyard' },
          { x: 1040, y: 1360, style: 'school' },
          { x: 1880, y: 2180, style: 'clinic' },
          { x: 840, y: 2040, style: 'corner_shop' },
          { x: 2340, y: 1120, style: 'corner_shop' },
          { x: 1580, y: 1180, style: 'church' },
          { x: 1620, y: 2020, style: 'gas_station' },
          { x: 1180, y: 1620, style: 'ruin_corner' },
          { x: 2010, y: 1540, style: 'ruin_shell' },
          { x: 2480, y: 740, style: 'l_apartment' },
          { x: 720, y: 2460, style: 'courtyard' },
          { x: 1180, y: 740, style: 'watchtower' },
          { x: 2460, y: 1960, style: 'train_station' },
          { x: 2470, y: 1400, style: 'slab_block' },
          { x: 1690, y: 1830, style: 'police_station' },
          { x: 1350, y: 1330, style: 'bazaar' },
          { x: 980, y: 1760, style: 'tenement' },
          { x: 2620, y: 1680, style: 'office_glass' },
          { x: 2180, y: 1520, style: 'point_block' },
          { x: 1140, y: 1180, style: 'market_row' },
          { x: 860, y: 1780, style: 'hospital' },
          { x: 2120, y: 1140, style: 'fire_station' },
          { x: 1300, y: 1940, style: 'village_house', isCheckpoint: true, capOverride: 3 },
          { x: 1900, y: 1260, style: 'village_house', isCheckpoint: true, capOverride: 3 },
        ]
      : mapId === 'desert_ridge'
        ? [
            // Canyon Outposts, Refinery Hangars & Watchtowers overlooking plateau passes (Broken Arrow combined arms)
            { x: 1480, y: 1410, style: 'hangar' },
            { x: 1740, y: 1810, style: 'factory' },
            { x: 1060, y: 1280, style: 'watchtower' },
            { x: 2140, y: 1920, style: 'watchtower' },
            { x: 1390, y: 1580, style: 'ruin_shell' },
            { x: 1810, y: 1610, style: 'silo' },
            { x: 860, y: 2240, style: 'clinic' },
            { x: 2340, y: 960, style: 'corner_shop' },
            { x: 1540, y: 1880, style: 'gas_station' },
            { x: 2560, y: 760, style: 'courtyard' },
            { x: 640, y: 2440, style: 'l_apartment' },
            { x: 2200, y: 1150, style: 'mosque' },
            { x: 880, y: 1560, style: 'granary' },
            { x: 2320, y: 1560, style: 'warehouse' },
            { x: 2360, y: 2040, style: 'comms_station' },
            { x: 760, y: 1520, style: 'villa' },
            { x: 1240, y: 1080, style: 'mosque_shrine' },
            { x: 760, y: 1180, style: 'windmill' },
            { x: 1960, y: 1560, style: 'fuel_depot' },
            { x: 660, y: 1300, style: 'house_stone' },
            { x: 1240, y: 1990, style: 'village_house', isCheckpoint: true, capOverride: 3 },
            { x: 1960, y: 1210, style: 'village_house', isCheckpoint: true, capOverride: 3 },
          ]
        : mapId === 'river_crossing'
          ? [
              // Fortified River Island Town + Twin Bank Villages & Riverside Train Depot (CoH multi-stage bridgehead)
              { x: 1560, y: 1545, style: 'church' },
              { x: 1655, y: 1645, style: 'corner_shop' },
              { x: 1530, y: 1650, style: 'ruin_shell' },
              { x: 1320, y: 1760, style: 'courtyard' },
              { x: 1880, y: 1440, style: 'town_hall' },
              { x: 920, y: 1340, style: 'village_house' },
              { x: 1360, y: 920, style: 'barn' },
              { x: 860, y: 2220, style: 'train_station' },
              { x: 2340, y: 980, style: 'school' },
              { x: 2460, y: 740, style: 'clinic' },
              { x: 740, y: 2460, style: 'gas_station' },
              { x: 1120, y: 1880, style: 'watchtower' },
              { x: 2080, y: 1310, style: 'silo' },
              { x: 940, y: 1560, style: 'villa' },
              { x: 1010, y: 1120, style: 'granary' },
              { x: 2220, y: 1620, style: 'warehouse' },
              { x: 2160, y: 1120, style: 'hospital' },
              { x: 1200, y: 1000, style: 'barn_red' },
              { x: 1760, y: 1900, style: 'market_row' },
              { x: 1410, y: 1710, style: 'village_house', isCheckpoint: true, capOverride: 3 },
              { x: 1790, y: 1490, style: 'village_house', isCheckpoint: true, capOverride: 3 },
            ]
          : mapId === 'rail_yard'
            ? [
                // Parallel Industrial Freight Lanes, Central Train Station, Factories, Hangars & Silos
                { x: 1540, y: 1540, style: 'train_station' },
                { x: 1120, y: 1090, style: 'factory' },
                { x: 2080, y: 2110, style: 'hangar' },
                { x: 1360, y: 1210, style: 'silo' },
                { x: 1840, y: 1990, style: 'silo' },
                { x: 860, y: 2190, style: 'office_block' },
                { x: 2340, y: 1010, style: 'clinic' },
                { x: 1700, y: 1360, style: 'ruin_corner' },
                { x: 1450, y: 1890, style: 'gas_station' },
                { x: 1180, y: 1580, style: 'corner_shop' },
                { x: 2540, y: 740, style: 'factory' },
                { x: 660, y: 2460, style: 'hangar' },
                { x: 960, y: 1360, style: 'warehouse' },
                { x: 2400, y: 1350, style: 'tenement' },
                { x: 1900, y: 1120, style: 'comms_station' },
                { x: 2220, y: 1680, style: 'power_substation' },
                { x: 1240, y: 1900, style: 'fuel_depot' },
                { x: 760, y: 1080, style: 'house_stone' },
                { x: 2600, y: 1700, style: 'point_block' },
                { x: 1290, y: 1950, style: 'village_house', isCheckpoint: true, capOverride: 3 },
                { x: 1910, y: 1250, style: 'village_house', isCheckpoint: true, capOverride: 3 },
              ]
            : [
                // Eastern Trenches: Northern Peasant Village + Southern Industrial Ruins + Silos & Roadside Gas Station
                { x: 1160, y: 1030, style: 'church' },
                { x: 1040, y: 1120, style: 'village_house' },
                { x: 1270, y: 950, style: 'barn' },
                { x: 960, y: 1250, style: 'clinic' },
                { x: 1460, y: 1730, style: 'corner_shop' },
                { x: 1740, y: 1470, style: 'ruin_corner' },
                { x: 2110, y: 2160, style: 'factory' },
                { x: 1960, y: 2050, style: 'silo' },
                { x: 2220, y: 1940, style: 'ruin_shell' },
                { x: 1520, y: 1930, style: 'gas_station' },
                { x: 860, y: 2210, style: 'village_house' },
                { x: 2340, y: 990, style: 'l_apartment' },
                { x: 2540, y: 740, style: 'school' },
                { x: 660, y: 2460, style: 'barn' },
                { x: 1620, y: 740, style: 'watchtower' },
                { x: 2460, y: 1660, style: 'watchtower' },
                { x: 1420, y: 1140, style: 'mosque' },
                { x: 880, y: 1050, style: 'granary' },
                { x: 2340, y: 1800, style: 'warehouse' },
                { x: 1080, y: 2000, style: 'tenement' },
                { x: 2000, y: 760, style: 'comms_station' },
                { x: 1700, y: 1180, style: 'prison' },
                { x: 700, y: 1500, style: 'windmill' },
                { x: 2320, y: 1400, style: 'office_glass' },
                { x: 700, y: 1900, style: 'house_stone' },
                { x: 1560, y: 1560, style: 'market_row' },
                { x: 1230, y: 2010, style: 'village_house', isCheckpoint: true, capOverride: 3 },
                { x: 1970, y: 1190, style: 'village_house', isCheckpoint: true, capOverride: 3 },
              ];

  for (const b of buildingSpecs) {
    const spec = createBuildingCoverSpec(b.style, b.x * S, b.y * S, {
      isCheckpoint: b.isCheckpoint,
      ...(b.capOverride !== undefined ? { occupantCapacity: b.capOverride } : {}),
      ...(b.isCheckpoint ? { sizeTier: 'small', width: 46, height: 38, floors: 1 } : {}),
    });
    addCover(spec);
  }

  // Fortified Industrial Yards with perimeter walls, sawtooth factory warehouse & chain-detonating Fuel Depots
  const addIndustrialYard = (cx: number, cy: number) => {
    const wx = cx * S;
    const wy = cy * S;
    if (isPointInDeepWater(wx, wy, waterZones, [], true, riverIslands)) return;
    addCover(
      createBuildingCoverSpec('factory', wx - 70, wy - 45, {
        hp: 1080,
        maxHp: 1080,
        occupantCapacity: 9,
        sizeTier: 'large',
      })
    );
    // 3 clustered volatile fuel storage tanks spaced ~64u apart for dramatic chain explosions
    const tankOffsets: Array<[number, number]> = [
      [56, -24],
      [118, 6],
      [68, 42],
    ];
    for (const [ox, oy] of tankOffsets) {
      addCover({
        kind: 'fuel_tank',
        x: wx + ox,
        y: wy + oy,
        radius: 22,
        hp: 160,
        maxHp: 160,
        protection: 0.45,
        directional: true,
        blocksSight: true,
        destroyed: false,
      });
    }
    // Perimeter compound walls enclosing the yard (with entry gaps on SW & NE sides)
    const wallSegs: Array<[number, number, number, number]> = [
      [-150, -110, 155, -110],
      [155, -110, 155, 110],
      [-150, 110, 75, 110],
      [-150, -110, -150, 30],
    ];
    for (const [ax, ay, bx, by] of wallSegs) {
      addCover({
        kind: 'wall',
        x: wx + ax,
        y: wy + ay,
        x2: wx + bx,
        y2: wy + by,
        radius: 10,
        hp: 340,
        maxHp: 340,
        protection: 0.68,
        directional: true,
        blocksSight: false,
        destroyed: false,
      });
    }
  };

  if (mapId === 'river_crossing') {
    addIndustrialYard(1050, 1980);
    addIndustrialYard(2160, 1180);
  } else if (mapId === 'desert_ridge') {
    addIndustrialYard(1340, 1220);
    addIndustrialYard(1980, 1860);
  } else {
    addIndustrialYard(1180, 1460);
    addIndustrialYard(2040, 1680);
  }

  // Steep Faceted Rock Ridges & Narrow Mountain Passes (impassable cliff walls & LoS blockers)
  const rockRidgeSegs: Array<[number, number, number, number]> =
    mapId === 'desert_ridge'
      ? [
          // Twin canyon cliff walls pinching the central pass + steep plateau cliffs (leaving clear armored ramps!)
          [1430, 1340, 1535, 1445],
          [1665, 1755, 1775, 1865],
          [1250, 1650, 1390, 1730],
          [1810, 1470, 1955, 1550],
          [870, 1530, 1020, 1580],
          [2170, 1630, 2320, 1680],
        ]
      : mapId === 'eastern_trenches'
        ? [
            // Rocky glacial outcrops pinching the northern village flank & southern quarry approach
            [1280, 1320, 1390, 1380],
            [1890, 1790, 2005, 1860],
          ]
        : mapId === 'river_crossing'
          ? [
              // Steep rocky bluffs guarding north & south riverbank overlooks
              [960, 1680, 1085, 1740],
              [2090, 1450, 2220, 1520],
            ]
          : mapId === 'rail_yard'
            ? [
                // Quarry cut rock retaining ledges on outer flanks
                [980, 1490, 1110, 1575],
                [2080, 1610, 2210, 1695],
              ]
            : [
                // Urban concrete overpass abutment / rocky park bluff
                [1220, 1760, 1335, 1825],
                [1890, 1360, 2005, 1425],
              ];
  for (const [x1, y1, x2, y2] of rockRidgeSegs) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    if (isPointInDeepWater(mx, my, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'rock_ridge',
      x: x1 * S,
      y: y1 * S,
      x2: x2 * S,
      y2: y2 * S,
      radius: 26,
      hp: 99999,
      maxHp: 99999,
      protection: 0.85,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  }

  // Elevated Rail Embankments & Sunken Road Cuts (funneling armor to graded crossings & offering defilade)
  const embankmentSegs: Array<[number, number, number, number]> =
    mapId === 'rail_yard'
      ? [
          [740, 1100, 1280, 1640],
          [1480, 1840, 2120, 2480],
          [1100, 740, 1640, 1280],
          [1840, 1480, 2480, 2120],
        ]
      : mapId === 'eastern_trenches'
        ? [
            [1380, 1340, 1520, 1480],
            [1720, 1680, 1860, 1820],
          ]
        : [
            [1320, 1520, 1440, 1640],
            [1760, 1560, 1880, 1680],
          ];
  for (const [x1, y1, x2, y2] of embankmentSegs) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    if (isPointInDeepWater(mx, my, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'embankment',
      x: x1 * S,
      y: y1 * S,
      x2: x2 * S,
      y2: y2 * S,
      radius: 18,
      hp: 9999,
      maxHp: 9999,
      protection: 0.68,
      directional: true,
      blocksSight: false,
      destroyed: false,
    });
  }

  const sunkenRoadSegs: Array<[number, number, number, number]> =
    mapId === 'desert_ridge'
      ? [
          // Sunken desert wadi cut along central highway approach
          [1240, 1960, 1420, 1780],
          [1780, 1420, 1960, 1240],
        ]
      : [
          [1140, 2060, 1310, 1890],
          [1890, 1310, 2060, 1140],
        ];
  for (const [x1, y1, x2, y2] of sunkenRoadSegs) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    if (isPointInDeepWater(mx, my, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'sunken_road',
      x: x1 * S,
      y: y1 * S,
      x2: x2 * S,
      y2: y2 * S,
      radius: 22,
      hp: 9999,
      maxHp: 9999,
      protection: 0.58,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  }

  // Linear Hedgerows (concealing & sight-blocking) & Sunken Ditches (recessed vehicle-passable ground cover)
  const hedgerowSegs: Array<[number, number, number, number]> =
    mapId === 'desert_ridge'
      ? [
          [920, 1680, 1100, 1560],
          [2080, 1480, 2260, 1360],
          [1480, 1960, 1660, 1840],
        ]
      : [
          [900, 1740, 1080, 1600],
          [1160, 2320, 1360, 2180],
          [1980, 920, 2160, 1060],
          [2140, 1480, 2320, 1340],
          [1440, 1160, 1600, 1040],
          [1640, 2220, 1820, 2100],
        ];
  for (const [x1, y1, x2, y2] of hedgerowSegs) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    if (isPointInDeepWater(mx, my, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'hedgerow',
      x: x1 * S,
      y: y1 * S,
      x2: x2 * S,
      y2: y2 * S,
      radius: 14,
      hp: 210,
      maxHp: 210,
      protection: 0.54,
      directional: true,
      blocksSight: true,
      destroyed: false,
    });
  }

  const ditchSegs: Array<[number, number, number, number]> = [
    [1360, 1880, 1520, 1720],
    [1700, 1420, 1860, 1260],
    [1040, 1120, 1180, 980],
    [2020, 2180, 2160, 2040],
    [1560, 1660, 1690, 1530],
  ];
  for (const [x1, y1, x2, y2] of ditchSegs) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    if (isPointInDeepWater(mx, my, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'ditch',
      x: x1 * S,
      y: y1 * S,
      x2: x2 * S,
      y2: y2 * S,
      radius: 17,
      hp: 9999,
      maxHp: 9999,
      protection: 0.62,
      directional: false,
      blocksSight: false,
      destroyed: false,
    });
  }

  // Armor-Trapping Marshlands & Deep Mud Bogs (slow heavy vehicles to ~0.35x while infantry wade at ~0.68x)
  const marshSpecs: Array<{ x: number; y: number; rx: number; ry: number; rot: number }> =
    mapId === 'eastern_trenches'
      ? [
          // Wide central marsh bog forcing armor onto N/S causeways while infantry wade flanks
          { x: 1580, y: 1360, rx: 310, ry: 185, rot: 0.35 },
          { x: 1640, y: 1840, rx: 280, ry: 170, rot: -0.3 },
          { x: 1080, y: 1760, rx: 230, ry: 145, rot: 0.25 },
          { x: 2140, y: 1420, rx: 235, ry: 150, rot: -0.25 },
        ]
      : mapId === 'river_crossing'
        ? [
            // Floodplain reed marshes flanking both approaches & southern infantry ford
            { x: 1320, y: 2040, rx: 260, ry: 165, rot: 0.4 },
            { x: 1880, y: 1140, rx: 265, ry: 165, rot: -0.35 },
            { x: 1960, y: 2180, rx: 250, ry: 155, rot: 0.2 },
          ]
        : mapId === 'desert_ridge'
          ? [
              // Salt-flat mud alkali basin off the southern wadi
              { x: 1660, y: 2080, rx: 230, ry: 140, rot: -0.2 },
              { x: 1520, y: 1100, rx: 220, ry: 135, rot: 0.2 },
            ]
          : mapId === 'rail_yard'
            ? [
                // Flooded industrial drainage retention basins outside the freight embankments
                { x: 1320, y: 2160, rx: 225, ry: 145, rot: 0.3 },
                { x: 1920, y: 1040, rx: 225, ry: 145, rot: -0.3 },
              ]
            : [
                // Flooded park retention pond & low drainage marsh on urban outskirts
                { x: 1340, y: 2240, rx: 215, ry: 135, rot: 0.25 },
                { x: 1920, y: 980, rx: 215, ry: 135, rot: -0.25 },
              ];
  const marshes: MarshZone[] = marshSpecs.map((m, idx) => ({
    id: `marsh_${idx + 1}`,
    x: m.x * S,
    y: m.y * S,
    rx: m.rx,
    ry: m.ry,
    rotation: m.rot,
  }));

  // Elevation Hills & Commanding Rocky Plateaus (vision +20%/+30%, weapon range +10%/+15%, hull-down cover)
  const hillSpecs: Array<{
    x: number;
    y: number;
    rx: number;
    ry: number;
    tier: 1 | 2;
    isPlateau?: boolean;
  }> =
    mapId === 'desert_ridge'
      ? [
          { x: 1380, y: 1580, rx: 330, ry: 235, tier: 2, isPlateau: true },
          { x: 1820, y: 1620, rx: 340, ry: 240, tier: 2, isPlateau: true },
          { x: 960, y: 1440, rx: 290, ry: 210, tier: 2, isPlateau: true },
          { x: 2220, y: 1760, rx: 290, ry: 215, tier: 2, isPlateau: true },
          { x: 2160, y: 780, rx: 260, ry: 190, tier: 2, isPlateau: true },
          { x: 980, y: 2420, rx: 260, ry: 190, tier: 1 },
        ]
      : mapId === 'river_crossing'
        ? [
            { x: 1080, y: 1780, rx: 280, ry: 200, tier: 2, isPlateau: true },
            { x: 2060, y: 1380, rx: 290, ry: 210, tier: 2, isPlateau: true },
            { x: 1460, y: 780, rx: 250, ry: 190, tier: 1 },
            { x: 1780, y: 2360, rx: 260, ry: 195, tier: 1 },
            { x: 2360, y: 840, rx: 240, ry: 185, tier: 2 },
          ]
        : [
            { x: 1320, y: 1360, rx: 280, ry: 200, tier: 2, isPlateau: true },
            { x: 1880, y: 1840, rx: 290, ry: 210, tier: 2, isPlateau: true },
            { x: 920, y: 1920, rx: 250, ry: 185, tier: 1 },
            { x: 2260, y: 1240, rx: 260, ry: 190, tier: 2 },
            { x: 2380, y: 680, rx: 240, ry: 180, tier: 1 },
            { x: 820, y: 2520, rx: 240, ry: 180, tier: 1 },
          ];
  const hills: ElevationHill[] = hillSpecs.map((h, idx) => ({
    id: `hill_${idx + 1}`,
    x: h.x * S,
    y: h.y * S,
    rx: h.rx,
    ry: h.ry,
    tier: h.tier,
    isPlateau: h.isPlateau,
  }));

  // Real Concealing Forest Groves (multi-tree canopy clusters granting infantry stealth & soft cover)
  const forestSpecs: Array<{ x: number; y: number; rx: number; ry: number; rot: number }> =
    mapId === 'eastern_trenches'
      ? [
          { x: 920, y: 1580, rx: 240, ry: 165, rot: 0.4 },
          { x: 1360, y: 1180, rx: 230, ry: 160, rot: -0.3 },
          { x: 1840, y: 2020, rx: 250, ry: 175, rot: 0.5 },
          { x: 2240, y: 1420, rx: 240, ry: 170, rot: -0.45 },
          { x: 1620, y: 1020, rx: 215, ry: 150, rot: 0.2 },
          { x: 1560, y: 2260, rx: 225, ry: 155, rot: -0.25 },
          { x: 2420, y: 1060, rx: 230, ry: 165, rot: 0.35 },
          { x: 780, y: 2120, rx: 220, ry: 155, rot: -0.35 },
        ]
      : mapId === 'river_crossing'
        ? [
            { x: 840, y: 1820, rx: 240, ry: 165, rot: 0.3 },
            { x: 1220, y: 2180, rx: 230, ry: 160, rot: -0.35 },
            { x: 1960, y: 980, rx: 245, ry: 170, rot: 0.4 },
            { x: 2360, y: 1480, rx: 235, ry: 165, rot: -0.25 },
            { x: 1520, y: 2380, rx: 220, ry: 150, rot: 0.2 },
            { x: 1660, y: 820, rx: 225, ry: 155, rot: -0.4 },
          ]
        : mapId === 'desert_ridge'
          ? [
              { x: 1120, y: 1660, rx: 190, ry: 135, rot: 0.25 },
              { x: 2080, y: 1520, rx: 195, ry: 140, rot: -0.3 },
              { x: 1560, y: 2160, rx: 185, ry: 130, rot: 0.4 },
              { x: 1680, y: 1040, rx: 185, ry: 130, rot: -0.2 },
              { x: 2320, y: 1120, rx: 190, ry: 135, rot: 0.15 },
            ]
          : [
              { x: 960, y: 1640, rx: 215, ry: 150, rot: 0.3 },
              { x: 1420, y: 1240, rx: 205, ry: 145, rot: -0.3 },
              { x: 1860, y: 2040, rx: 215, ry: 150, rot: 0.45 },
              { x: 2280, y: 1440, rx: 215, ry: 155, rot: -0.35 },
              { x: 2380, y: 940, rx: 200, ry: 140, rot: 0.2 },
              { x: 820, y: 2280, rx: 200, ry: 140, rot: -0.2 },
            ];

  const forests: ForestZone[] = [];
  for (let fi = 0; fi < forestSpecs.length; fi++) {
    const fs = forestSpecs[fi];
    const fx = fs.x * S;
    const fy = fs.y * S;
    if (isPointInDeepWater(fx, fy, waterZones, [], true, riverIslands)) continue;
    const trees: Array<{ x: number; y: number; r: number }> = [];
    const targetTrees = mapId === 'desert_ridge' ? 14 : 22;
    const cosR = Math.cos(fs.rot);
    const sinR = Math.sin(fs.rot);
    for (let t = 0; t < targetTrees; t++) {
      const ang = rand() * Math.PI * 2;
      const radFrac = Math.sqrt(rand()) * 0.86;
      const lx = Math.cos(ang) * fs.rx * radFrac;
      const ly = Math.sin(ang) * fs.ry * radFrac;
      const tx = fx + lx * cosR - ly * sinR;
      const ty = fy + lx * sinR + ly * cosR;
      if (isPointOnRoad(tx, ty, roads) || isPointInDeepWater(tx, ty, waterZones, [], true, riverIslands)) continue;
      trees.push({ x: tx, y: ty, r: 17 + rand() * 9 });
    }
    forests.push({
      id: `forest_${fi + 1}`,
      x: fx,
      y: fy,
      rx: fs.rx,
      ry: fs.ry,
      rotation: fs.rot,
      trees,
    });
  }

  // Sandbag walls / concrete barricades along road & approach lines
  const sandbags: Array<[number, number, number, number]> =
    mapId === 'river_crossing'
      ? [
          [940, 2260, 995, 2315],
          [1390, 1790, 1440, 1840],
          [1760, 1360, 1810, 1410],
          [2210, 910, 2265, 965],
          [900, 1280, 955, 1335],
          [1280, 900, 1335, 955],
          [2140, 1850, 2195, 1905],
          [1900, 2130, 1955, 2185],
        ]
      : [
          [940, 2260, 995, 2315],
          [1180, 1990, 1235, 2045],
          [2020, 1180, 2075, 1235],
          [2210, 910, 2265, 965],
          [1080, 1080, 1135, 1045],
          [1240, 1220, 1285, 1170],
          [1960, 1980, 2015, 1935],
          [2080, 2130, 2135, 2080],
          [1510, 1630, 1565, 1680],
          [1635, 1510, 1690, 1560],
          [2510, 680, 2565, 735],
          [660, 2490, 715, 2545],
        ];

  for (const [x1, y1, x2, y2] of sandbags) {
    const mx = ((x1 + x2) * 0.5) * S;
    const my = ((y1 + y2) * 0.5) * S;
    const dx = (x2 - x1) * 0.5;
    const dy = (y2 - y1) * 0.5;
    addCover({
      kind: mapId === 'urban_crossroads' || mapId === 'rail_yard' ? 'wall' : 'sandbag',
      x: mx - dx * 1.3,
      y: my - dy * 1.3,
      x2: mx + dx * 1.3,
      y2: my + dy * 1.3,
      radius: 11,
      hp: 260,
      maxHp: 260,
      protection: 0.64,
      directional: true,
      blocksSight: false,
      destroyed: false,
    });
  }

  // Pre-existing shell craters across the 6.4km No Man's Land
  const craterCount = mapId === 'eastern_trenches' ? 76 : mapId === 'rail_yard' ? 28 : 44;
  for (let i = 0; i < craterCount; i++) {
    const cx = 720 * S + rand() * (1760 * S);
    const cy = 720 * S + rand() * (1760 * S);
    if (Math.hypot(cx - playerHq.x, cy - playerHq.y) < 420) continue;
    if (Math.hypot(cx - enemyHq.x, cy - enemyHq.y) < 420) continue;
    if (isPointInDeepWater(cx, cy, waterZones, [], true, riverIslands)) continue;
    addCover({
      kind: 'crater',
      x: cx,
      y: cy,
      radius: 22 + rand() * 18,
      hp: 9999,
      maxHp: 9999,
      protection: 0.52,
      directional: false,
      blocksSight: false,
    });
  }

  // Trees & timberlines across 6.4km theater (camouflage for Snipers & Observers; flattened by heavy blasts!)
  const treeCount =
    mapId === 'eastern_trenches'
      ? 230
      : mapId === 'river_crossing'
        ? 190
        : mapId === 'urban_crossroads'
          ? 96
          : mapId === 'rail_yard'
            ? 64
            : 78;
  for (let i = 0; i < treeCount; i++) {
    const tx = 240 * S + rand() * (2720 * S);
    const ty = 240 * S + rand() * (2720 * S);
    if (Math.hypot(tx - playerHq.x, ty - playerHq.y) < 340) continue;
    if (Math.hypot(tx - enemyHq.x, ty - enemyHq.y) < 340) continue;
    if (Math.abs(tx + ty - WORLD_W) < 96) continue;
    if (isPointOnRoad(tx, ty, roads)) continue;
    if (isPointInDeepWater(tx, ty, waterZones, [], true, riverIslands)) continue;
    if (
      covers.some(
        (c) =>
          (c.kind === 'building' || c.kind === 'railcar' || c.kind === 'dugout' || c.kind === 'pillbox') &&
          Math.hypot(tx - c.x, ty - c.y) < 92
      )
    ) {
      continue;
    }
    addCover({
      kind: 'tree',
      x: tx,
      y: ty,
      radius: 14,
      hp: 95,
      maxHp: 95,
      protection: 0.44,
      directional: true,
      blocksSight: false,
    });
  }

  // Destroyed armored wrecks along the main highway
  if (mapId !== 'river_crossing') {
    const wrecks: Array<[number, number]> = [
      [1610 * S, 1570 * S],
      [1340 * S, 1860 * S],
      [1880 * S, 1320 * S],
      [1120 * S, 1140 * S],
      [2080 * S, 2060 * S],
    ];
    for (const [wx, wy] of wrecks) {
      addCover({
        kind: 'wreck',
        x: wx,
        y: wy,
        radius: 22,
        hp: 900,
        maxHp: 900,
        protection: 0.62,
        directional: true,
        blocksSight: false,
      });
    }
  }

  return {
    theme,
    width: WORLD_W,
    height: WORLD_H,
    playerHq,
    enemyHq,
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
    opforFrontlineLanes: getOpforFrontlineLanes(mapId),
    opforReserveHubs: getOpforReserveHubs(mapId),
  };
}
