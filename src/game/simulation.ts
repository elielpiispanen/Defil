import { combatAudio } from './audio';
import {
  areBuildingTraitsActive,
  createBuildingCoverSpec,
  getEffectiveBuildingCover,
} from './buildings';
import {
  distanceToCover,
  evaluateUnitCover,
  findBestCoverSlot,
  getCoverRect,
  isPointBlockedByDragonsTeeth,
  isPointBlockedByRockRidge,
  isSightBlockedBySmoke,
} from './cover';
import {
  buildSandboxSetupFromPreset,
  createDefaultCharges,
  FACTIONS,
  FORTIFY_OPTIONS,
  SANDBOX_CATALOG,
  SUPPORT_OPTIONS,
  UNIT_BLUEPRINTS,
  UNIT_ROLE_LABELS,
} from './factions';
import { FogOfWar, getWeatherVisionMult, isUnitSpottedByFog } from './fog';
import { angleLerp, clamp, dist, lerp, worldToIso } from './iso';
import { hasLineOfSight } from './los';
import {
  bridgeNavBounds,
  coverNavBounds,
  marshNavBounds,
  mergeNavBounds,
  Navigation,
  type NavBounds,
} from './navigation';
import { computeBridge } from './computeBridge';
import {
  clampPointToDeploymentZone,
  generateMap,
  getElevationTierAt,
  isPointInDeepWater,
  isPointInDeploymentZone,
  isPointInForest,
  isPointInMarsh,
  isPointInShallowFord,
  isPointOnIntactBridge,
  isPointOnRoad,
  type MapData,
  MIN_HQ_SEPARATION,
  resolveSpawnLayout,
  WORLD_H,
  WORLD_W,
} from './maps';
import { CoverSpatialHash, UnitSpatialHash } from './spatialHash';
import { buildDefensePlan, roleOfKind, type DefensePlan, type Strongpoint } from './ai/defensePlan';
import {
  StrongpointMonitor,
  type StrongpointSnapshot,
  type StrongpointState,
} from './ai/strongpointState';
import { CounterattackManager, type CounterattackView } from './ai/counterattack';
import {
  GarrisonPicker,
  contactAlignment,
  damageStageOf,
  scoreRuntimeSlot,
} from './ai/garrisonPicker';
import { distPointToSegment } from './ai/defensePlan';
import type {
  AerialDrone,
  AfterActionReport,
  BattleEvent,
  BattleTimelineSample,
  BridgeSpan,
  BuildingStyle,
  CommandMode,
  CoverObject,
  CustomMineSeed,
  DecalEvent,
  DrillMode,
  EnemyAiState,
  EnemyDoctrine,
  EnemyPosture,
  FactionId,
  FortificationType,
  GamePhase,
  GroundPing,
  GroundUgv,
  HudSnapshot,
  IlluminationFlare,
  LightingMode,
  MapEditorBrush,
  MapId,
  MarshZone,
  Mine,
  MineKind,
  MortarAmmoMode,
  Particle,
  PolylineFortKind,
  Projectile,
  RunStats,
  SandboxSetup,
  Sector,
  SmokeCloud,
  SpawnLayoutId,
  StrikeTelegraph,
  SupportPowerId,
  Team,
  TimeScale,
  Unit,
  UnitClassBreakdown,
  UnitKind,
  Vec2,
  WeatherMode,
} from './types';

export function computePolylineMetrics(
  points: Vec2[],
  kind: PolylineFortKind
): { totalLength: number; segmentCount: number; chargeCost: number } {
  if (points.length < 2) return { totalLength: 0, segmentCount: 0, chargeCost: 0 };
  let totalLength = 0;
  for (let i = 0; i < points.length - 1; i++) {
    totalLength += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  const unitLen =
    kind === 'drone_net'
      ? 190
      : kind === 'barbed_wire' || kind === 'sandbag'
        ? 165
        : 150;
  const chargeCost = totalLength < 14 ? 0 : Math.max(1, Math.ceil(totalLength / unitLen));
  return {
    totalLength: Math.round(totalLength),
    segmentCount: points.length - 1,
    chargeCost,
  };
}

export function findPolylineSnapPoint(
  world: Vec2,
  covers: CoverObject[],
  kind: PolylineFortKind,
  snapRadius = 30
): Vec2 | null {
  let best: Vec2 | null = null;
  let bestD = snapRadius;
  for (const c of covers) {
    if (c.hp <= 0 || c.destroyed) continue;
    if (c.kind !== kind) continue;
    if (c.x2 === undefined || c.y2 === undefined) continue;
    const d1 = Math.hypot(world.x - c.x, world.y - c.y);
    if (d1 < bestD) {
      bestD = d1;
      best = { x: c.x, y: c.y };
    }
    const d2 = Math.hypot(world.x - c.x2, world.y - c.y2);
    if (d2 < bestD) {
      bestD = d2;
      best = { x: c.x2, y: c.y2 };
    }
  }
  return best;
}

export function computeFormationLineSlots(
  startWorld: Vec2,
  endWorld: Vec2,
  count: number
): { slots: Vec2[]; facing: number } {
  const dx = endWorld.x - startWorld.x;
  const dy = endWorld.y - startWorld.y;
  const len = Math.hypot(dx, dy);
  if (count <= 1 || len < 14) {
    const facing = len >= 14 ? Math.atan2(dy, dx) : -Math.PI * 0.25;
    return {
      slots: [
        {
          x: clamp(startWorld.x, 70, WORLD_W - 70),
          y: clamp(startWorld.y, 70, WORLD_H - 70),
        },
      ],
      facing,
    };
  }
  // Facing perpendicular to the line (dragging top-to-bottom in iso faces NE toward enemy)
  const facing = Math.atan2(-dx, dy);
  const slots: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    slots.push({
      x: clamp(startWorld.x + dx * t, 70, WORLD_W - 70),
      y: clamp(startWorld.y + dy * t, 70, WORLD_H - 70),
    });
  }
  return { slots, facing };
}

function normalizeAngleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function isWheeledVehicleKind(kind: UnitKind): boolean {
  return (
    kind === 'apc_truck' ||
    kind === 'technical' ||
    kind === 'ew_vehicle' ||
    kind === 'ammo_truck'
  );
}

/**
 * Pure terrain mobility multiplier for 6.4km operational maneuver:
 * - Wheeled vehicles surge on paved roads (+45%) and bog down off-road (-28% / -45% mud)
 * - Tracked armor gains +25% on roads with lighter off-road drag (-12% / -22% mud)
 * - Infantry get a mild road march bonus (+12%) and slow down in mud/fords
 */
export function computeUnitTerrainSpeedMultiplier(
  kind: UnitKind,
  isVehicle: boolean,
  onRoad: boolean,
  weather: WeatherMode,
  inFord: boolean,
  inForest = false,
  inMarsh = false
): { mult: number; label: string | null } {
  const isMud = weather === 'rain_mud';
  if (isVehicle) {
    const wheeled = isWheeledVehicleKind(kind);
    if (onRoad) {
      return wheeled
        ? { mult: 1.45, label: 'Road +45%' }
        : { mult: 1.25, label: 'Road +25%' };
    }
    if (inMarsh) {
      return {
        mult: wheeled ? 0.3 : 0.36,
        label: 'Marsh Bog -65%',
      };
    }
    let mult = wheeled ? (isMud ? 0.55 : 0.72) : isMud ? 0.78 : 0.88;
    let label = wheeled
      ? isMud
        ? 'Mud -45%'
        : 'Off-Road -28%'
      : isMud
        ? 'Mud -22%'
        : 'Off-Road -12%';
    if (inForest) {
      mult *= 0.8;
      label = 'Forest Drag';
    }
    return { mult, label };
  }

  let mult = onRoad ? 1.12 : isMud ? 0.88 : 1.0;
  let label: string | null = onRoad ? 'Road +12%' : isMud ? 'Mud -12%' : null;
  if (inFord) {
    mult *= 0.55;
    label = 'Ford -45%';
  } else if (inMarsh && !onRoad) {
    mult *= 0.68;
    label = 'Marsh -32%';
  }
  return { mult, label };
}

const MAX_PARTICLES = 640;
const DOMINANCE_TARGET_SEC = 28;

export class DefiladeSim {
  public phase: GamePhase = 'title';
  public faction: FactionId = 'west';
  public enemyFaction: FactionId = 'east';
  public mapId: MapId = 'donbas_salient';
  public lighting: LightingMode = 'day';
  public weather: WeatherMode = 'clear';
  public enemyDoctrine: EnemyDoctrine = 'balanced';
  public enemyPosture: EnemyPosture = 'adaptive';
  public enemyReserveRatio = 0.35;
  public enemyAiState: EnemyAiState = 'hold';
  private enemyReserveAlerted = false;
  public map: MapData;
  public currentSetup: SandboxSetup = buildSandboxSetupFromPreset('trench_warfare');

  public units: Unit[] = [];
  public covers: CoverObject[] = [];
  public marshes: MarshZone[] = [];
  public sectors: Sector[] = [];
  public bridges: BridgeSpan[] = [];
  public mines: Mine[] = [];
  public projectiles: Projectile[] = [];
  public drones: AerialDrone[] = [];
  public ugvs: GroundUgv[] = [];
  public flares: IlluminationFlare[] = [];
  public smokes: SmokeCloud[] = [];
  public telegraphs: StrikeTelegraph[] = [];
  public pings: GroundPing[] = [];
  public decalQueue: DecalEvent[] = [];

  public fog = new FogOfWar();
  private fogUpdateTimer = 0;
  private sceneSyncTimer = 0;
  public sceneVersion = 0;
  private sceneSyncDirty = false;
  private unitsRevision = 0;
  private coversRevision = 0;
  private unitByIdRevision = -1;
  private coverByIdRevision = -1;
  private coverHashRevision = -1;
  private unitHashRevision = -1;

  /** Spatial index over this.covers for LoS, cover evaluation, movement and render culling */
  public coverHash = new CoverSpatialHash();
  private coverQueryRing: CoverObject[][] = Array.from({ length: 8 }, () => [] as CoverObject[]);
  private coverQueryCursor = 0;
  private coverHashRebuildNeeded = true;

  /** Spatial index over this.units for target acquisition, rebuilt every tick */
  public unitHash = new UnitSpatialHash();
  private targetScanScratch: Unit[] = [];
  private allyScanScratch: Unit[] = [];
  private unitSepScratch: Unit[] = [];
  private projUnitScratch: Unit[] = [];
  private vehiclesScratch: Unit[] = [];
  private unitByIdCache: Map<string, Unit> | null = null;
  private unitByIdSource: Unit[] | null = null;

  /** Chassis-weighted flow-field navigation over the 32-unit grid (built per battle) */
  public nav: Navigation | null = null;

  /** Deterministic defense plan (strongpoints / sectors / avenues / fort plan), built once per battle */
  public defensePlan: DefensePlan | null = null;
  public spMonitor = new StrongpointMonitor();
  public caManager = new CounterattackManager();
  public garrisonPicker = new GarrisonPicker();
  /** Debug overlay switch for strongpoints / sectors / avenues / slot heatmap / counterattacks */
  public showDefenseDebug = false;
  /** Last-known player contact position (AI-visible only, no fog reading), expires after ~25 s */
  public lastKnownContact: Vec2 | null = null;
  private lastKnownContactTimer = 0;
  private spUpdateTimer = 0;
  private spRelocTimer = 0;
  public enemyDefenseDepth: 1 | 2 | 3 = 2;
  public enemyCaAggression = 0.5;
  public enemyGarrisonRatio = -1;

  /** Per-map OPFOR operational lane anchors (moved out of global constants) */
  public get opforFrontlineLanes(): Vec2[] {
    return this.map.opforFrontlineLanes;
  }

  public get opforReserveHubs(): Vec2[] {
    return this.map.opforReserveHubs;
  }

  // Zero-GC pooled particle ring buffer
  public particles: Particle[] = [];
  private particleCursor = 0;

  // Battle state & finite pre-battle charges (ZERO mid-battle reinforcements!)
  public elapsedSec = 0;
  public timeScale: TimeScale = 1;
  private lastActiveTimeScale: Exclude<TimeScale, 0> = 1;
  public gameSpeed: 1 | 2 = 1;
  public shakeEnabled = true;
  public showLosOverlay = false;
  public frontlinePct = 50;
  public dominanceTimer = 0;
  public dominanceOwner: Team | null = null;
  public commandMode: CommandMode = { type: 'normal' };
  public alertBanner: string | null = null;
  private alertTimer = 0;

  public playerInitialCount = 0;
  public enemyInitialCount = 0;

  // After-Action Report (AAR) telemetry
  public aarSamples: BattleTimelineSample[] = [];
  public aarEvents: BattleEvent[] = [];
  private unitBreakdownMap = new Map<UnitKind, UnitClassBreakdown>();
  private aarSampleTimer = 0;

  public supportCharges: Record<SupportPowerId, number> = createDefaultCharges().supportCharges;
  public enemySupportCharges: Record<SupportPowerId, number> = createDefaultCharges().enemySupportCharges;
  public fortifyCharges: Record<FortificationType, number> = createDefaultCharges().fortifyCharges;
  public enemyFortifyCharges: Record<FortificationType, number> = createDefaultCharges().enemyFortifyCharges;

  public supportCooldowns: Record<SupportPowerId, number> = {
    recon_drone: 0,
    grenade_drone: 0,
    fpv_drone: 0,
    fiber_optic_drone: 0,
    ground_ugv: 0,
    artillery: 0,
    artillery_airburst: 0,
    artillery_cluster: 0,
    creeping_barrage: 0,
    smoke_screen: 0,
    illumination_flare: 0,
  };

  public enemyAiTimer = 3.0;
  private enemySupportTimer = 22;

  // Restrained camera feel
  public hitstopTimer = 0;
  public cameraTrauma = 0;

  public stats: RunStats = {
    elapsedSec: 0,
    enemiesNeutralized: 0,
    soldiersRescued: 0,
    soldiersLost: 0,
    trenchesBuilt: 0,
    dronesIntercepted: 0,
    apsIntercepts: 0,
    minesTriggered: 0,
    minesCleared: 0,
    vehiclesRepaired: 0,
    squadsRouted: 0,
    ammoDelivered: 0,
    sectorsHeld: 1,
    totalSectors: 4,
    frontlinePct: 50,
    playerHqHpPct: 100,
    enemyHqHpPct: 100,
    playerRemainingPct: 100,
    enemyRemainingPct: 100,
  };

  private nextId = 1;
  private nextSquadId = 1;
  private audioEnabled = true;

  constructor(options?: { silent?: boolean }) {
    this.audioEnabled = !(options?.silent ?? false);
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: 'smoke',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 4,
      grow: 0,
      life: 0,
      maxLife: 1,
      color: '#ffffff',
      alpha: 1,
    }));
    this.map = generateMap(this.mapId);
    computeBridge.setNavFieldHandler((chassis, targetIdx, integration) => {
      if (this.nav) this.nav.adoptExternalField(chassis, targetIdx, integration);
    });
    this.initBattle('west', 'donbas_salient', 'title');
  }

  public isInPlayerDeploymentZone(wx: number, wy: number): boolean {
    if (wx < 80 || wx > WORLD_W - 80 || wy < 80 || wy > WORLD_H - 80) return false;
    return isPointInDeploymentZone(wx, wy, this.map.playerDeployZone);
  }

  public isInEnemyDeploymentZone(wx: number, wy: number): boolean {
    if (wx < 80 || wx > WORLD_W - 80 || wy < 80 || wy > WORLD_H - 80) return false;
    return isPointInDeploymentZone(wx, wy, this.map.enemyDeployZone);
  }

  public initBattle(faction: FactionId, mapId: MapId, targetPhase: GamePhase = 'playing') {
    const setup = buildSandboxSetupFromPreset('trench_warfare');
    setup.playerFaction = faction;
    setup.enemyFaction = faction === 'west' ? 'east' : 'west';
    setup.mapId = mapId;
    this.initSandboxBattle(setup, targetPhase);
  }

  public initSandboxBattle(setup: SandboxSetup, targetPhase: GamePhase = 'deploying') {
    const defCharges = createDefaultCharges();
    const mergedSupport = { ...defCharges.supportCharges, ...setup.supportCharges };
    const mergedEnemySupport = {
      ...defCharges.enemySupportCharges,
      ...(setup.enemySupportCharges ?? {}),
    };
    const mergedFortify = { ...defCharges.fortifyCharges, ...setup.fortifyCharges };
    const mergedEnemyFortify = {
      ...defCharges.enemyFortifyCharges,
      ...(setup.enemyFortifyCharges ?? {}),
    };

    this.currentSetup = {
      ...setup,
      playerArmy: { ...setup.playerArmy },
      enemyArmy: { ...setup.enemyArmy },
      supportCharges: mergedSupport,
      enemySupportCharges: mergedEnemySupport,
      fortifyCharges: mergedFortify,
      enemyFortifyCharges: mergedEnemyFortify,
      customCovers: setup.customCovers ? setup.customCovers.map((c) => ({ ...c })) : undefined,
      customMines: setup.customMines ? setup.customMines.map((m) => ({ ...m })) : undefined,
      customMarshes: setup.customMarshes ? setup.customMarshes.map((m) => ({ ...m })) : undefined,
    };
    this.faction = setup.playerFaction;
    this.enemyFaction = setup.enemyFaction;
    this.mapId = setup.mapId;
    this.lighting = setup.lighting;
    this.weather = setup.weather ?? 'clear';
    this.enemyDoctrine = setup.enemyDoctrine ?? 'balanced';
    this.enemyPosture = setup.enemyPosture ?? 'adaptive';
    this.enemyReserveRatio = clamp(setup.enemyReserveRatio ?? 0.35, 0, 0.6);
    this.enemyDefenseDepth = setup.enemyDefenseDepth ?? 2;
    this.enemyCaAggression = clamp(setup.enemyCaAggression ?? 0.5, 0, 1);
    this.enemyGarrisonRatio = setup.enemyGarrisonRatio ?? -1;
    this.enemyReserveAlerted = false;
    this.lastKnownContact = null;
    this.lastKnownContactTimer = 0;
    this.spUpdateTimer = 0;
    this.spRelocTimer = 0;
    this.enemyAiState = this.enemyPosture === 'aggressive' ? 'assault' : 'hold';
    this.phase = targetPhase;

    this.map = generateMap(this.mapId, {
      spawnLayout: setup.spawnLayout,
      customPlayerHq: setup.customPlayerHq,
      customEnemyHq: setup.customEnemyHq,
    });
    const sourceCovers =
      setup.customCovers && setup.customCovers.length > 0 ? setup.customCovers : this.map.covers;
    this.covers = sourceCovers.map((c) => ({
      ...c,
      occupantIds: c.occupantIds ? [...c.occupantIds] : undefined,
    }));
    const sourceMarshes =
      setup.customMarshes && setup.customMarshes.length > 0 ? setup.customMarshes : this.map.marshes;
    this.marshes = sourceMarshes.map((m) => ({ ...m }));
    this.sectors = this.map.sectors.map((s) => ({ ...s }));
    this.bridges = this.map.bridges.map((b) => ({ ...b }));
    this.smokes = [];
    this.markCoversMutated(true);
    this.nav = new Navigation(this.map, this.weather, this.covers, this.bridges, this.marshes);
    this.nav.deferMisses = computeBridge.active;
    if (computeBridge.active) {
      computeBridge.buildNavigation(
        this.map,
        this.weather,
        this.covers,
        this.smokes,
        this.bridges,
        this.marshes,
        this.sceneVersion
      );
      this.sceneSyncDirty = false;
    }
    this.rebuildDefensePlan();
    this.mines = [];

    const seedMines = setup.customMines ?? this.map.initialMines;
    for (const seed of seedMines) {
      this.mines.push({
        id: `mine_${this.nextId++}`,
        team: seed.team,
        kind: seed.kind,
        x: clamp(seed.x, 80, WORLD_W - 80),
        y: clamp(seed.y, 80, WORLD_H - 80),
        radius: seed.kind === 'at_mine' ? 20 : 15,
        detectedByPlayer: seed.team === 'player',
        detectedByEnemy: seed.team === 'enemy',
        armTimer: 0,
        triggered: false,
      });
    }

    this.units = [];
    this.markUnitsMutated();
    this.projectiles = [];
    this.drones = [];
    this.ugvs = [];
    this.flares = [];
    this.smokes = [];
    this.telegraphs = [];
    this.pings = [];
    this.decalQueue = [];
    for (const p of this.particles) p.active = false;

    this.fog.reset();
    this.fogUpdateTimer = 0;

    this.elapsedSec = 0;
    this.timeScale = 1;
    this.lastActiveTimeScale = 1;
    this.gameSpeed = 1;
    this.frontlinePct = 50;
    this.dominanceTimer = 0;
    this.dominanceOwner = null;
    this.commandMode = { type: 'normal' };
    this.alertBanner = null;
    this.alertTimer = 0;
    this.hitstopTimer = 0;
    this.cameraTrauma = 0;

    this.aarSamples = [];
    this.aarEvents = [];
    this.unitBreakdownMap.clear();
    this.aarSampleTimer = 0;

    this.supportCharges = { ...mergedSupport };
    this.fortifyCharges = { ...mergedFortify };
    this.enemyFortifyCharges = { ...mergedEnemyFortify };
    this.enemySupportCharges = { ...mergedEnemySupport };

    this.supportCooldowns = {
      recon_drone: 0,
      grenade_drone: 0,
      fpv_drone: 0,
      fiber_optic_drone: 0,
      ground_ugv: 0,
      artillery: 0,
      artillery_airburst: 0,
      artillery_cluster: 0,
      creeping_barrage: 0,
      smoke_screen: 0,
      illumination_flare: 0,
    };
    this.enemyAiTimer = 2.5;
    this.enemySupportTimer = 20;

    this.stats = {
      elapsedSec: 0,
      enemiesNeutralized: 0,
      soldiersRescued: 0,
      soldiersLost: 0,
      trenchesBuilt: 0,
      dronesIntercepted: 0,
      apsIntercepts: 0,
      minesTriggered: 0,
      minesCleared: 0,
      vehiclesRepaired: 0,
      squadsRouted: 0,
      ammoDelivered: 0,
      sectorsHeld: 1,
      totalSectors: this.sectors.length,
      frontlinePct: 50,
      playerHqHpPct: 100,
      enemyHqHpPct: 100,
      playerRemainingPct: 100,
      enemyRemainingPct: 100,
    };

    // Spawn Command HQs
    this.spawnUnit('player', 'hq', this.map.playerHq.x, this.map.playerHq.y, 'hq_p');
    this.spawnUnit('enemy', 'hq', this.map.enemyHq.x, this.map.enemyHq.y, 'hq_e');

    if (targetPhase === 'map_editor') {
      // Map Editor shows full terrain, fortifications & mines cleanly with no combat
      this.fog.revealAll();
    } else if (targetPhase === 'title') {
      this.spawnArmyFromRoster('player', setup.playerArmy, false);
      this.spawnArmyFromRoster('enemy', setup.enemyArmy, false);
      const pSquad = this.spawnSquad(
        'player',
        ['rifleman', 'grenadier', 'mg_gunner', 'medic'],
        2940,
        3460,
        false
      );
      const eSquad = this.spawnSquad(
        'enemy',
        ['rifleman', 'grenadier', 'mg_gunner', 'medic'],
        3460,
        2940,
        false
      );
      pSquad.forEach((u) => (u.attackMoveTarget = { x: 3260, y: 3140 }));
      eSquad.forEach((u) => (u.attackMoveTarget = { x: 3140, y: 3260 }));
      this.fog.revealAll();
    } else {
      this.spawnArmyFromRoster('player', setup.playerArmy, true);
      this.spawnArmyFromRoster('enemy', setup.enemyArmy, false);
      this.deployOpforForcesAndDefenses();

      this.playerInitialCount = this.getTeamCombatCount('player');
      this.enemyInitialCount = this.getTeamCombatCount('enemy');

      for (const u of this.units) {
        if (u.isStructure) continue;
        this.recordUnitDeployed(u.team, u.kind);
      }

      this.fog.update(
        'player',
        this.units,
        this.drones,
        this.flares,
        this.lighting,
        targetPhase === 'deploying',
        this.weather,
        this.map.playerDeployZone
      );
    }

    this.recomputeFrontline();
    this.syncStats();
    this.recordAarSample();
  }

  private spawnArmyFromRoster(
    team: Team,
    roster: Record<string, number>,
    selectFirstSquad: boolean
  ) {
    const isPlayer = team === 'player';

    // Support legacy rifle_squad entries gracefully even if un-normalized
    const effectiveRoster: Record<string, number> = { ...roster };
    if ((effectiveRoster.rifle_squad || 0) > 0) {
      effectiveRoster.ifv_squad = (effectiveRoster.ifv_squad || 0) + effectiveRoster.rifle_squad;
      effectiveRoster.rifle_squad = 0;
    }

    // Basis vectors pointing from Player HQ toward OPFOR HQ so units stage naturally on ANY starting side
    const dxAxis = this.map.enemyHq.x - this.map.playerHq.x;
    const dyAxis = this.map.enemyHq.y - this.map.playerHq.y;
    const axisLen = Math.hypot(dxAxis, dyAxis) || 1;
    const fwdX = dxAxis / axisLen;
    const fwdY = dyAxis / axisLen;
    const perpX = -fwdY;
    const perpY = fwdX;
    const playerFacing = Math.atan2(fwdY, fwdX);
    const enemyFacing = Math.atan2(-fwdY, -fwdX);

    const safeStagePos = (
      rawX: number,
      rawY: number,
      zone: typeof this.map.playerDeployZone,
      hq: Vec2
    ): Vec2 => {
      let pt = clampPointToDeploymentZone(rawX, rawY, zone, 95);
      // Avoid dropping starting units into deep river water
      if (isPointInDeepWater(pt.x, pt.y, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
        for (let step = 1; step <= 6; step++) {
          const t = step / 6;
          const cx = lerp(pt.x, hq.x, t);
          const cy = lerp(pt.y, hq.y, t);
          if (!isPointInDeepWater(cx, cy, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
            pt = clampPointToDeploymentZone(cx, cy, zone, 95);
            break;
          }
        }
      }
      return pt;
    };

    if (isPlayer) {
      let infIndex = 0;
      let heavyIndex = 0;
      let vehIndex = 0;
      let selectedAny = false;
      const pHq = this.map.playerHq;

      for (const entry of SANDBOX_CATALOG) {
        const count = Math.max(0, Math.floor(effectiveRoster[entry.id] || 0));
        for (let i = 0; i < count; i++) {
          let fwdDist = 360;
          let latDist = 0;
          if (entry.category === 'infantry') {
            const lane = (infIndex % 5) - 2;
            const row = Math.floor(infIndex / 5);
            infIndex++;
            fwdDist = 470 - row * 125;
            latDist = lane * 230;
          } else if (entry.category === 'heavy_weapons') {
            const lane = (heavyIndex % 4) - 1.5;
            const row = Math.floor(heavyIndex / 4);
            heavyIndex++;
            const isMortar = entry.id === 'mortar_team';
            fwdDist = (isMortar ? 110 : 280) - row * 115;
            latDist = lane * 220;
          } else {
            const lane = (vehIndex % 4) - 1.5;
            const row = Math.floor(vehIndex / 4);
            vehIndex++;
            const back = entry.id === 'ammo_truck' || entry.id === 'ew_vehicle' ? 180 : 0;
            fwdDist = 240 - back - row * 125;
            latDist = lane * 240;
          }

          const staged = safeStagePos(
            pHq.x + fwdX * fwdDist + perpX * latDist,
            pHq.y + fwdY * fwdDist + perpY * latDist,
            this.map.playerDeployZone,
            pHq
          );
          const shouldSelect = selectFirstSquad && !selectedAny && entry.category === 'infantry';
          if (shouldSelect) selectedAny = true;
          const squad = this.spawnSquad(team, entry.units, staged.x, staged.y, shouldSelect);
          squad.forEach((u) => {
            u.facing = playerFacing;
            u.turretAngle = playerFacing;
          });
        }
      }

      if (this.getTeamCombatCount(team) === 0) {
        const staged = safeStagePos(
          pHq.x + fwdX * 360,
          pHq.y + fwdY * 360,
          this.map.playerDeployZone,
          pHq
        );
        const squad = this.spawnSquad(
          team,
          ['rifleman', 'rifleman', 'grenadier', 'medic'],
          staged.x,
          staged.y,
          selectFirstSquad
        );
        squad.forEach((u) => {
          u.facing = playerFacing;
          u.turretAngle = playerFacing;
        });
      }
      return;
    }

    // OPFOR Two-Echelon Deployment: partition squads into Distributed Frontline vs. Mobile Reserve
    const enemySquadSpecs: Array<{
      entry: (typeof SANDBOX_CATALOG)[number];
      reservePriority: number;
      isRearSupport: boolean;
    }> = [];

    for (const entry of SANDBOX_CATALOG) {
      const count = Math.max(0, Math.floor(effectiveRoster[entry.id] || 0));
      for (let i = 0; i < count; i++) {
        const isRearSupport = entry.id === 'mortar_team' || entry.id === 'ammo_truck' || entry.id === 'ew_vehicle';
        // Mobile armor, transports & assault squads have highest priority for Operational Reserve
        const reservePriority =
          entry.id === 'tank'
            ? 100
            : entry.id === 'ifv'
              ? 92
              : entry.id === 'apc_truck' || entry.id === 'technical'
                ? 85
                : entry.id === 'storm_breachers' || entry.id === 'ranger_squad' || entry.id === 'guerrilla_cell'
                  ? 72
                  : entry.id === 'ifv_squad' || entry.id === 'apc_squad' || entry.id === 'grenadier_squad'
                    ? 60
                    : entry.id === 'at_team' || entry.id === 'javelin_team' || entry.id === 'rpo_thermobaric'
                      ? 48
                      : isRearSupport
                        ? 10
                        : 25;
        enemySquadSpecs.push({ entry, reservePriority, isRearSupport });
      }
    }

    const eHq = this.map.enemyHq;
    if (enemySquadSpecs.length === 0) {
      const staged = safeStagePos(
        eHq.x - fwdX * 420,
        eHq.y - fwdY * 420,
        this.map.enemyDeployZone,
        eHq
      );
      const squad = this.spawnSquad(team, ['rifleman', 'rifleman', 'grenadier', 'medic'], staged.x, staged.y, false);
      squad.forEach((u) => {
        u.aiEchelon = 'frontline';
        u.aiLaneIndex = 2;
        u.facing = enemyFacing;
        u.turretAngle = enemyFacing;
      });
      return;
    }

    const combatSpecs = enemySquadSpecs.filter((s) => !s.isRearSupport);
    const desiredReserve =
      this.enemyReserveRatio <= 0.001
        ? 0
        : combatSpecs.length <= 1
          ? 0
          : clamp(Math.round(combatSpecs.length * this.enemyReserveRatio), 1, Math.max(1, combatSpecs.length - 1));

    // Pick highest-mobility squads for Mobile Reserve
    const rankedForReserve = [...combatSpecs].sort((a, b) => b.reservePriority - a.reservePriority);
    const reserveSet = new Set(rankedForReserve.slice(0, desiredReserve));

    let frontIdx = 0;
    let reserveIdx = 0;
    let supportIdx = 0;
    // Spread frontline squads across all 5 operational lanes (Center first, then inner flanks, then outer wings)
    const laneOrder = [2, 1, 3, 0, 4];

    for (const spec of enemySquadSpecs) {
      if (spec.isRearSupport) {
        const laneOff = (supportIdx % 3) - 1;
        supportIdx++;
        const staged = safeStagePos(
          eHq.x - fwdX * 360 + perpX * (laneOff * 280),
          eHq.y - fwdY * 360 + perpY * (laneOff * 280),
          this.map.enemyDeployZone,
          eHq
        );
        const squad = this.spawnSquad(team, spec.entry.units, staged.x, staged.y, false);
        squad.forEach((u) => {
          u.aiEchelon = 'frontline';
          u.aiLaneIndex = 2;
          u.facing = enemyFacing;
          u.turretAngle = enemyFacing;
        });
        continue;
      }

      if (reserveSet.has(spec)) {
        const hub = this.opforReserveHubs[reserveIdx % this.opforReserveHubs.length];
        const slotRow = Math.floor(reserveIdx / this.opforReserveHubs.length);
        const latJit = ((reserveIdx % 3) - 1) * 90;
        const depthJit = slotRow * 85;
        reserveIdx++;
        const staged = safeStagePos(
          hub.x + fwdX * depthJit + perpX * latJit,
          hub.y + fwdY * depthJit + perpY * latJit,
          this.map.enemyDeployZone,
          eHq
        );
        const squad = this.spawnSquad(team, spec.entry.units, staged.x, staged.y, false);
        squad.forEach((u) => {
          u.aiEchelon = 'reserve';
          u.aiLaneIndex = reserveIdx % this.opforFrontlineLanes.length;
          u.aiReserveCommitted = false;
          u.aiReserveTarget = null;
          u.facing = enemyFacing;
          u.turretAngle = enemyFacing;
        });
      } else {
        const laneIdx = laneOrder[frontIdx % laneOrder.length];
        const depthRow = Math.floor(frontIdx / laneOrder.length);
        frontIdx++;
        const anchor = this.opforFrontlineLanes[laneIdx];
        // Slight rearward offset toward enemy HQ so heavy weapons sit behind forward infantry screens
        const heavyDepth = spec.entry.category === 'heavy_weapons' ? 140 : 0;
        const backOff = depthRow * 100 + heavyDepth;
        const latOff = ((frontIdx % 3) - 1) * 75;
        const staged = safeStagePos(
          anchor.x + fwdX * backOff + perpX * latOff,
          anchor.y + fwdY * backOff + perpY * latOff,
          this.map.enemyDeployZone,
          eHq
        );
        const squad = this.spawnSquad(team, spec.entry.units, staged.x, staged.y, false);
        squad.forEach((u) => {
          u.aiEchelon = 'frontline';
          u.aiLaneIndex = laneIdx;
          u.aiReserveCommitted = false;
          u.facing = enemyFacing;
          u.turretAngle = enemyFacing;
        });
      }
    }
  }

  /**
   * OPFOR Pre-Battle Deployment Planner:
   * 1. Constructs defensive fortifications inside OPFOR's NE deployment zone using `enemyFortifyCharges`
   *    (overhead road anti-drone nets, dragon's teeth roadblocks, pillboxes, MG nests, trenches, sandbags, wire).
   * 2. Repositions frontline OPFOR units inside the NE zone to take advantage of nearby buildings (garrisoning),
   *    concealing forests, trenches, and elevation hills/ridges.
   */
  public deployOpforForcesAndDefenses() {
    const canBuildAt = (x: number, y: number): boolean => {
      if (!this.isInEnemyDeploymentZone(x, y)) return false;
      if (isPointInDeepWater(x, y, this.map.waterZones, this.bridges, true, this.map.riverIslands)) return false;
      if (dist(x, y, this.map.enemyHq.x, this.map.enemyHq.y) < 180) return false;
      return true;
    };

    const addOpforSegment = (
      kind: PolylineFortKind,
      x1: number,
      y1: number,
      x2: number,
      y2: number
    ): boolean => {
      if (!canBuildAt(x1, y1) || !canBuildAt(x2, y2)) return false;
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      if (!canBuildAt(mx, my)) return false;
      const id = `opfort_${this.nextId++}`;
      const groupId = `oppoly_${this.nextId++}`;
      if (kind === 'drone_net') {
        this.covers.push({
          id,
          kind: 'drone_net',
          x: x1,
          y: y1,
          x2,
          y2,
          radius: 28,
          hp: 420,
          maxHp: 420,
          protection: 0.25,
          directional: false,
          blocksSight: false,
          ownerTeam: 'enemy',
          polylineGroupId: groupId,
        });
      } else if (kind === 'trench') {
        this.covers.push({
          id,
          kind: 'trench',
          x: x1,
          y: y1,
          x2,
          y2,
          radius: 17,
          hp: 460,
          maxHp: 460,
          protection: 0.75,
          directional: false,
          blocksSight: false,
          ownerTeam: 'enemy',
          hasCamoNet: true,
          polylineGroupId: groupId,
        });
      } else if (kind === 'sandbag') {
        this.covers.push({
          id,
          kind: 'sandbag',
          x: x1,
          y: y1,
          x2,
          y2,
          radius: 13,
          hp: 280,
          maxHp: 280,
          protection: 0.65,
          directional: true,
          blocksSight: false,
          ownerTeam: 'enemy',
          polylineGroupId: groupId,
        });
      } else if (kind === 'barbed_wire') {
        this.covers.push({
          id,
          kind: 'barbed_wire',
          x: x1,
          y: y1,
          x2,
          y2,
          radius: 15,
          hp: 260,
          maxHp: 260,
          protection: 0,
          directional: false,
          blocksSight: false,
          ownerTeam: 'enemy',
          polylineGroupId: groupId,
        });
      } else if (kind === 'dragons_teeth') {
        const added: CoverObject = {
          id,
          kind: 'dragons_teeth',
          x: x1,
          y: y1,
          x2,
          y2,
          radius: 16,
          hp: 620,
          maxHp: 620,
          protection: 0.45,
          directional: false,
          blocksSight: false,
          ownerTeam: 'enemy',
          polylineGroupId: groupId,
        };
        this.covers.push(added);
        this.patchNavigationRegion(coverNavBounds(added));
      }
      return true;
    };

    // 1A. Anti-Drone Net corridors over OPFOR NE highway supply segments
    //     Candidates come from the defense plan's fortPlan (drone nets over rear supply roads)
    let droneNetBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.drone_net || 0));
    const roadNetCandidates: Array<[number, number, number, number]> = this.defensePlan
      ? this.defensePlan.fortPlan
          .filter((i) => i.kind === 'drone_net')
          .sort((a, b) => b.priority - a.priority)
          .map((i) => [i.x - 80, i.y - 56, i.x + 80, i.y + 56] as [number, number, number, number])
      : [
          [4380, 2020, 4640, 1760],
          [4760, 1640, 5020, 1380],
          [4020, 2380, 4280, 2120],
          [5120, 1280, 5360, 1040],
          [3520, 1740, 3780, 1480],
        ];
    for (const [x1, y1, x2, y2] of roadNetCandidates) {
      if (droneNetBudget <= 0) break;
      if (addOpforSegment('drone_net', x1, y1, x2, y2)) {
        droneNetBudget--;
      }
    }
    this.enemyFortifyCharges.drone_net = droneNetBudget;

    // 1B. Dragon's Teeth barriers across NE road approaches (armor chokepoints from fortPlan)
    let teethBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.dragons_teeth || 0));
    const teethCandidates: Array<[number, number, number, number]> = this.defensePlan
      ? this.defensePlan.fortPlan
          .filter((i) => i.kind === 'dragons_teeth')
          .sort((a, b) => b.priority - a.priority)
          .map((i) => [i.x, i.y, i.x2 ?? i.x, i.y2 ?? i.y] as [number, number, number, number])
      : [
          [4140, 2120, 4260, 2240],
          [3680, 1700, 3800, 1820],
          [4520, 2660, 4640, 2780],
          [4620, 1620, 4740, 1740],
        ];
    for (const [x1, y1, x2, y2] of teethCandidates) {
      if (teethBudget <= 0) break;
      if (addOpforSegment('dragons_teeth', x1, y1, x2, y2)) {
        teethBudget--;
      }
    }
    this.enemyFortifyCharges.dragons_teeth = teethBudget;

    // Directional basis pointing from Enemy HQ toward Player HQ for dynamic OPFOR fortifications
    const opDx = this.map.playerHq.x - this.map.enemyHq.x;
    const opDy = this.map.playerHq.y - this.map.enemyHq.y;
    const opLen = Math.hypot(opDx, opDy) || 1;
    const toPx = opDx / opLen;
    const toPy = opDy / opLen;
    const latX = -toPy;
    const latY = toPx;
    const threatFacing = Math.atan2(toPy, toPx);

    // 1C. Armored Concrete Pillboxes overlooking OPFOR approaches
    let pillboxBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.pillbox || 0));
    const pillboxCandidates: Vec2[] = [2, 1, 3, 0, 4]
      .filter((i) => i < this.opforFrontlineLanes.length)
      .map((i) => {
        const lane = this.opforFrontlineLanes[i];
        return { x: lane.x - toPx * 110, y: lane.y - toPy * 110 };
      });
    for (const pt of pillboxCandidates) {
      if (pillboxBudget <= 0) break;
      if (!canBuildAt(pt.x, pt.y)) continue;
      if (this.covers.some((c) => (c.kind === 'building' || c.kind === 'pillbox' || c.kind === 'dugout') && dist(c.x, c.y, pt.x, pt.y) < 88)) {
        continue;
      }
      const addedPillbox: CoverObject = {
        id: `opfort_${this.nextId++}`,
        kind: 'pillbox',
        x: pt.x,
        y: pt.y,
        width: 58,
        height: 48,
        radius: 28,
        hp: 1100,
        maxHp: 1100,
        protection: 0.88,
        directional: false,
        blocksSight: true,
        facing: threatFacing,
        ownerTeam: 'enemy',
        destroyed: false,
        occupantIds: [],
        occupantCapacity: 5,
        windowFlash: 0,
      };
      this.covers.push(addedPillbox);
      this.patchNavigationRegion(coverNavBounds(addedPillbox));
      pillboxBudget--;
    }
    this.enemyFortifyCharges.pillbox = pillboxBudget;

    // 1D. Auto-Fire MG Nests facing player approach (at the best-coverage slot per fortPlan)
    let mgBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.mg_nest || 0));
    const mgCandidates: Vec2[] = this.defensePlan
      ? this.defensePlan.fortPlan
          .filter((i) => i.kind === 'mg_nest')
          .sort((a, b) => b.priority - a.priority)
          .map((i) => ({ x: i.x, y: i.y }))
      : this.opforFrontlineLanes.map((l) => ({ x: l.x + toPx * 50, y: l.y + toPy * 50 }));
    for (const pt of mgCandidates) {
      if (mgBudget <= 0) break;
      if (!canBuildAt(pt.x, pt.y)) continue;
      this.covers.push({
        id: `opfort_${this.nextId++}`,
        kind: 'mg_nest',
        x: pt.x,
        y: pt.y,
        radius: 20,
        hp: 340,
        maxHp: 340,
        protection: 0.68,
        directional: false,
        blocksSight: false,
        ownerTeam: 'enemy',
        fireCooldown: 0.5,
        facing: threatFacing,
      });
      mgBudget--;
    }
    this.enemyFortifyCharges.mg_nest = mgBudget;
    this.markCoversMutated(true);

    // 1E. OPFOR Frontline Trenches, Sandbags & Barbed Wire oriented perpendicular to threat axis
    let trenchBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.trench || 0));
    const trenchCandidates: Array<[number, number, number, number]> = [2, 1, 3, 0, 4]
      .filter((i) => i < this.opforFrontlineLanes.length)
      .map((i) => {
        const l = this.opforFrontlineLanes[i];
        return [
          l.x - latX * 105,
          l.y - latY * 105,
          l.x + latX * 105,
          l.y + latY * 105,
        ];
      });
    for (const [x1, y1, x2, y2] of trenchCandidates) {
      if (trenchBudget <= 0) break;
      if (addOpforSegment('trench', x1, y1, x2, y2)) trenchBudget--;
    }
    this.enemyFortifyCharges.trench = trenchBudget;

    let sandbagBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.sandbag || 0));
    const sandbagCandidates: Array<[number, number, number, number]> = [2, 1, 3, 0]
      .filter((i) => i < this.opforFrontlineLanes.length)
      .map((i) => {
        const l = this.opforFrontlineLanes[i];
        const cx = l.x - toPx * 90;
        const cy = l.y - toPy * 90;
        return [
          cx - latX * 85,
          cy - latY * 85,
          cx + latX * 85,
          cy + latY * 85,
        ];
      });
    for (const [x1, y1, x2, y2] of sandbagCandidates) {
      if (sandbagBudget <= 0) break;
      if (addOpforSegment('sandbag', x1, y1, x2, y2)) sandbagBudget--;
    }
    this.enemyFortifyCharges.sandbag = sandbagBudget;

    let wireBudget = Math.max(0, Math.floor(this.enemyFortifyCharges.barbed_wire || 0));
    const wireCandidates: Array<[number, number, number, number]> = this.defensePlan
      ? this.defensePlan.fortPlan
          .filter((i) => i.kind === 'wire')
          .sort((a, b) => b.priority - a.priority)
          .map((i) => [i.x, i.y, i.x2 ?? i.x, i.y2 ?? i.y] as [number, number, number, number])
      : [2, 1, 3, 0]
          .filter((i) => i < this.opforFrontlineLanes.length)
          .map((i) => {
            const l = this.opforFrontlineLanes[i];
            const cx = l.x + toPx * 85;
            const cy = l.y + toPy * 85;
            return [
              cx - latX * 95,
              cy - latY * 95,
              cx + latX * 95,
              cy + latY * 95,
            ];
          });
    for (const [x1, y1, x2, y2] of wireCandidates) {
      if (wireBudget <= 0) break;
      if (addOpforSegment('barbed_wire', x1, y1, x2, y2)) wireBudget--;
    }
    this.enemyFortifyCharges.barbed_wire = wireBudget;

    // 2. Smart OPFOR Tactical Positioning inside OPFOR deployment zone
    const neGarrisons = this.covers.filter(
      (c) =>
        (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox') &&
        !c.destroyed &&
        c.hp > 0 &&
        this.isInEnemyDeploymentZone(c.x, c.y)
    );
    const neHills = this.map.hills.filter((h) => this.isInEnemyDeploymentZone(h.x, h.y));
    const neForests = this.map.forests.filter((f) => this.isInEnemyDeploymentZone(f.x, f.y));
    const occupied: Vec2[] = [];

    const enemyFrontline = this.units.filter(
      (u) =>
        u.team === 'enemy' &&
        !u.isStructure &&
        u.posture !== 'dead' &&
        u.aiEchelon !== 'reserve' &&
        u.kind !== 'mortar_team' &&
        u.kind !== 'ammo_truck' &&
        u.kind !== 'ew_vehicle'
    );

    let garrisonedCount = 0;
    const maxPreGarrison =
      this.enemyGarrisonRatio >= 0
        ? Math.ceil(enemyFrontline.length * this.enemyGarrisonRatio)
        : Math.max(
            2,
            Math.ceil(
              enemyFrontline.length * (this.enemyDoctrine === 'entrenched_defense' ? 0.8 : 0.45)
            )
          );

    for (const u of enemyFrontline) {
      // Ensure unit starts strictly inside OPFOR deployment zone
      if (!this.isInEnemyDeploymentZone(u.x, u.y)) {
        const clamped = clampPointToDeploymentZone(u.x, u.y, this.map.enemyDeployZone, 95);
        u.x = clamped.x;
        u.y = clamped.y;
      }

      if (!u.isVehicle && !u.needsSetup) {
        const maxGarrDist = this.enemyDoctrine === 'entrenched_defense' ? 540 : 340;
        const prefersOverwatch =
          u.kind === 'sniper' || u.kind === 'observer' || u.kind === 'at_trooper' || u.kind === 'mg_gunner';
        let nearBld: CoverObject | undefined;
        if (this.defensePlan && garrisonedCount < maxPreGarrison) {
          const maxDepth = this.enemyDoctrine === 'entrenched_defense' ? this.enemyDefenseDepth : 3;
          const occupancyOf = this.makeOccupancyFn();
          const pick = this.garrisonPicker.pick(
            u,
            this.defensePlan,
            {
              now: 0,
              covers: this.covers,
              contactPos: this.map.playerHq,
              occupancyOf,
              coverById: this.getCoverById(),
              filterSlot: (sp) => sp.tier <= maxDepth,
            },
            maxGarrDist
          );
          if (pick && this.canUnitGarrisonBuilding(u, pick.cover)) {
            nearBld = pick.cover;
            this.garrisonPicker.reserve(u.id, pick.cover.id, 0);
          }
        }
        if (!nearBld && garrisonedCount < maxPreGarrison) {
          nearBld = neGarrisons
            .filter((b) => this.canUnitGarrisonBuilding(u, b) && dist(u.x, u.y, b.x, b.y) <= maxGarrDist)
            .sort((a, b) => {
              const scoreA = dist(u.x, u.y, a.x, a.y) - (prefersOverwatch ? (a.visionBonus ?? 0) * 650 : 0);
              const scoreB = dist(u.x, u.y, b.x, b.y) - (prefersOverwatch ? (b.visionBonus ?? 0) * 650 : 0);
              return scoreA - scoreB;
            })[0];
        }
        if (nearBld) {
          this.garrisonUnitInBuilding(u, nearBld);
          garrisonedCount++;
          continue;
        }

        if (u.kind === 'sniper' || u.kind === 'observer' || u.kind === 'guerrilla' || this.enemyDoctrine === 'flanking_ambush') {
          const nearForest = neForests
            .filter((f) => dist(u.x, u.y, f.x, f.y) <= 580)
            .sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y))[0];
          if (nearForest) {
            const ang = (occupied.length * 2.39996) % (Math.PI * 2);
            const fx = clamp(nearForest.x + Math.cos(ang) * nearForest.rx * 0.45, 160, WORLD_W - 160);
            const fy = clamp(nearForest.y + Math.sin(ang) * nearForest.ry * 0.45, 160, WORLD_H - 160);
            if (canBuildAt(fx, fy)) {
              u.x = fx;
              u.y = fy;
              u.inForest = true;
              u.facing = threatFacing;
              occupied.push({ x: fx, y: fy });
              continue;
            }
          }
        }

        const coverSlot = findBestCoverSlot(u, this.map.playerHq, this.queryCoversNear(u.x, u.y, 340), occupied, 260);
        if (coverSlot && canBuildAt(coverSlot.x, coverSlot.y)) {
          u.x = coverSlot.x;
          u.y = coverSlot.y;
          u.facing = threatFacing;
          occupied.push(coverSlot);
        }
      } else if (u.isVehicle || u.kind === 'at_trooper' || u.kind === 'hmg_team' || u.kind === 'gmg_team') {
        const nearHill = neHills
          .filter((h) => dist(u.x, u.y, h.x, h.y) <= 560 && !isPointInMarsh(h.x, h.y, this.marshes))
          .sort((a, b) => dist(u.x, u.y, a.x, a.y) - dist(u.x, u.y, b.x, b.y))[0];
        if (nearHill) {
          const ang = (occupied.length * 1.9) % (Math.PI * 2);
          const hx = clamp(nearHill.x + Math.cos(ang) * 48, 160, WORLD_W - 160);
          const hy = clamp(nearHill.y + Math.sin(ang) * 48, 160, WORLD_H - 160);
          if (canBuildAt(hx, hy) && (!u.isVehicle || !isPointInMarsh(hx, hy, this.marshes))) {
            u.x = hx;
            u.y = hy;
            u.facing = threatFacing;
            u.turretAngle = threatFacing;
            u.elevationTier = getElevationTierAt(hx, hy, this.map.hills);
            occupied.push({ x: hx, y: hy });
          }
        }
      }
    }
  }

  public beginBattle() {
    if (this.phase !== 'deploying') return;
    this.phase = 'playing';
    this.commandMode = { type: 'normal' };
    this.fog.update('player', this.units, this.drones, this.flares, this.lighting, false, this.weather);
    this.setAlert(
      this.lighting === 'night'
        ? 'Night Operation Live — Launch Flares & Recon Drones!'
        : 'Pure Combat Sandbox Live — Engage Across the 6.4km Front!'
    );
    if (this.audioEnabled) combatAudio.playOrderClick('attack');
  }

  public concludeBattleManually() {
    if (this.phase !== 'playing' && this.phase !== 'paused' && this.phase !== 'deploying') return;
    this.phase = 'concluded';
    this.commandMode = { type: 'normal' };
    this.syncStats();
    this.recordAarSample();
    if (this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public resumeFromConcluded() {
    if (this.phase !== 'concluded') return;
    this.phase = 'playing';
    if (this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public setTimeScale(scale: TimeScale) {
    this.timeScale = scale;
    if (scale === 0.4 || scale === 1 || scale === 2) {
      this.lastActiveTimeScale = scale;
      this.gameSpeed = scale === 2 ? 2 : 1;
    }
    if (this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public toggleTacticalPause(): TimeScale {
    if (this.timeScale === 0) {
      this.timeScale = this.lastActiveTimeScale;
    } else {
      this.lastActiveTimeScale = this.timeScale;
      this.timeScale = 0;
    }
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return this.timeScale;
  }

  public toggleLosOverlay(): boolean {
    this.showLosOverlay = !this.showLosOverlay;
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return this.showLosOverlay;
  }

  public toggleDefenseDebug(): boolean {
    this.showDefenseDebug = !this.showDefenseDebug;
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return this.showDefenseDebug;
  }

  public toggleShake(): boolean {
    this.shakeEnabled = !this.shakeEnabled;
    if (!this.shakeEnabled) this.cameraTrauma = 0;
    return this.shakeEnabled;
  }

  // ===== CONTROL GROUPS (Ctrl+1..5 assign, F1..F5 or HUD G1..G5 recall) =====

  public assignControlGroup(groupNum: number): number {
    if (groupNum < 1 || groupNum > 5) return 0;
    const selected = this.units.filter(
      (u) => u.team === 'player' && u.selected && !u.isStructure && u.posture !== 'dead'
    );
    if (selected.length === 0) return 0;
    for (const u of this.units) {
      if (u.controlGroup === groupNum) u.controlGroup = null;
    }
    for (const u of selected) {
      u.controlGroup = groupNum;
    }
    this.setAlert(`Group ${groupNum} assigned (${selected.length} units)`);
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return selected.length;
  }

  public recallControlGroup(groupNum: number): Vec2 | null {
    if (groupNum < 1 || groupNum > 5) return null;
    const members = this.units.filter(
      (u) =>
        u.team === 'player' &&
        u.controlGroup === groupNum &&
        !u.mountedInId &&
        u.posture !== 'dead' &&
        u.posture !== 'downed'
    );
    if (members.length === 0) return null;
    for (const u of this.units) {
      u.selected = false;
    }
    let sx = 0;
    let sy = 0;
    for (const m of members) {
      m.selected = true;
      sx += m.x;
      sy += m.y;
    }
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return { x: sx / members.length, y: sy / members.length };
  }

  // ===== MAP EDITOR TERRAIN PAINTER =====

  public placePolylineFortification(
    kind: PolylineFortKind,
    rawPoints: Vec2[],
    freeInEditor = false
  ): boolean {
    if (!freeInEditor && this.phase !== 'playing' && this.phase !== 'deploying') return false;
    if (freeInEditor && this.phase !== 'map_editor') return false;
    if (rawPoints.length < 2) return false;

    const points = rawPoints.map((p) => ({
      x: clamp(p.x, 100, WORLD_W - 100),
      y: clamp(p.y, 100, WORLD_H - 100),
    }));

    const metrics = computePolylineMetrics(points, kind);
    if (metrics.totalLength < 22) return false;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!freeInEditor && this.phase === 'deploying' && !this.isInPlayerDeploymentZone(p.x, p.y)) {
        this.setAlert('Keep polyline inside Deployment Zone');
        return false;
      }
      if (freeInEditor) {
        if (dist(p.x, p.y, this.map.playerHq.x, this.map.playerHq.y) < 120) return false;
        if (dist(p.x, p.y, this.map.enemyHq.x, this.map.enemyHq.y) < 120) return false;
      } else if (dist(p.x, p.y, this.map.enemyHq.x, this.map.enemyHq.y) < 320) {
        this.setAlert('Too close to enemy HQ');
        return false;
      }
      if (isPointInDeepWater(p.x, p.y, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
        this.setAlert('Cannot build across deep river water');
        return false;
      }
    }

    if (!freeInEditor) {
      const opt = FORTIFY_OPTIONS.find((f) => f.type === kind);
      const have = this.fortifyCharges[kind] ?? 0;
      if (have < metrics.chargeCost) {
        this.setAlert(`Need ${metrics.chargeCost} ${opt?.label ?? kind} charges (have ${have})`);
        return false;
      }
      this.fortifyCharges[kind] = have - metrics.chargeCost;
    }

    // Subdivide segments longer than 175u so artillery breaches stay localized along the chain
    const subSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 12) continue;
      const pieces = Math.max(1, Math.ceil(segLen / 165));
      for (let k = 0; k < pieces; k++) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        subSegments.push({
          x1: lerp(a.x, b.x, t0),
          y1: lerp(a.y, b.y, t0),
          x2: lerp(a.x, b.x, t1),
          y2: lerp(a.y, b.y, t1),
        });
      }
    }
    if (subSegments.length === 0) return false;

    const groupId = `poly_${this.nextId++}`;
    subSegments.forEach((seg, idx) => {
      const id = `${freeInEditor ? 'edc' : 'fort'}_${this.nextId++}`;
      const ownerTeam: Team | undefined = freeInEditor ? undefined : 'player';
      if (kind === 'trench') {
        this.covers.push({
          id,
          kind: 'trench',
          x: seg.x1,
          y: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          radius: 17,
          hp: 460,
          maxHp: 460,
          protection: 0.75,
          directional: false,
          blocksSight: false,
          ownerTeam,
          hasCamoNet: idx % 2 === 0,
          hasAmmoCrates: idx === 0 || idx === subSegments.length - 1,
          polylineGroupId: groupId,
        });
        this.decalQueue.push({ kind: 'trench', x: seg.x1, y: seg.y1, x2: seg.x2, y2: seg.y2, radius: 18 });
      } else if (kind === 'sandbag') {
        this.covers.push({
          id,
          kind: 'sandbag',
          x: seg.x1,
          y: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          radius: 13,
          hp: 280,
          maxHp: 280,
          protection: 0.65,
          directional: true,
          blocksSight: false,
          ownerTeam,
          hasAmmoCrates: idx % 2 === 0,
          polylineGroupId: groupId,
        });
      } else if (kind === 'barbed_wire') {
        this.covers.push({
          id,
          kind: 'barbed_wire',
          x: seg.x1,
          y: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          radius: 15,
          hp: 260,
          maxHp: 260,
          protection: 0,
          directional: false,
          blocksSight: false,
          ownerTeam,
          polylineGroupId: groupId,
        });
      } else if (kind === 'dragons_teeth') {
        const added: CoverObject = {
          id,
          kind: 'dragons_teeth',
          x: seg.x1,
          y: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          radius: 16,
          hp: 620,
          maxHp: 620,
          protection: 0.45,
          directional: false,
          blocksSight: false,
          ownerTeam,
          polylineGroupId: groupId,
        };
        this.covers.push(added);
        this.patchNavigationRegion(coverNavBounds(added));
      } else if (kind === 'drone_net') {
        this.covers.push({
          id,
          kind: 'drone_net',
          x: seg.x1,
          y: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          radius: 28,
          hp: 420,
          maxHp: 420,
          protection: 0.25,
          directional: false,
          blocksSight: false,
          ownerTeam,
          polylineGroupId: groupId,
        });
      }
      const mx = (seg.x1 + seg.x2) * 0.5;
      const my = (seg.y1 + seg.y2) * 0.5;
      this.spawnBurst(mx, my, 8, 'dirt', 6);
    });
    this.markCoversMutated(true);

    const last = points[points.length - 1];
    this.pings.push({ x: last.x, y: last.y, kind: 'move', life: 0.85, maxLife: 0.85 });
    if (!freeInEditor) {
      this.stats.trenchesBuilt += subSegments.length;
      this.commandMode = { type: 'normal' };
    }
    if (this.audioEnabled) combatAudio.playOrderClick('build');
    return true;
  }

  public applyEditorBrush(
    brush: MapEditorBrush,
    wx: number,
    wy: number,
    facing = -Math.PI * 0.25,
    buildingStyle: BuildingStyle = 'l_apartment'
  ): boolean {
    if (this.phase !== 'map_editor') return false;

    if (brush === 'player_hq' || brush === 'enemy_hq') {
      if (wx < 260 || wx > WORLD_W - 260 || wy < 260 || wy > WORLD_H - 260) {
        this.setAlert('Keep HQ at least 260m inside the map edge');
        return false;
      }
      if (isPointInDeepWater(wx, wy, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
        this.setAlert('Cannot place HQ in deep river water');
        return false;
      }
      const isPlayer = brush === 'player_hq';
      const otherHq = isPlayer ? this.map.enemyHq : this.map.playerHq;
      if (dist(wx, wy, otherHq.x, otherHq.y) < MIN_HQ_SEPARATION) {
        this.setAlert('HQs must remain at least 1.4km apart');
        return false;
      }
      const nextPlayerHq = isPlayer ? { x: Math.round(wx), y: Math.round(wy) } : { ...this.map.playerHq };
      const nextEnemyHq = !isPlayer ? { x: Math.round(wx), y: Math.round(wy) } : { ...this.map.enemyHq };
      const resolved = resolveSpawnLayout('custom', nextPlayerHq, nextEnemyHq);
      this.map.spawnLayout = resolved.spawnLayout;
      this.map.playerHq = resolved.playerHq;
      this.map.enemyHq = resolved.enemyHq;
      this.map.playerDeployZone = resolved.playerDeployZone;
      this.map.enemyDeployZone = resolved.enemyDeployZone;
      this.map.opforFrontlineLanes = resolved.opforFrontlineLanes;
      this.map.opforReserveHubs = resolved.opforReserveHubs;

      const hqUnit = this.units.find((u) => u.id === (isPlayer ? 'hq_p' : 'hq_e'));
      if (hqUnit) {
        hqUnit.x = isPlayer ? resolved.playerHq.x : resolved.enemyHq.x;
        hqUnit.y = isPlayer ? resolved.playerHq.y : resolved.enemyHq.y;
      }
      this.rebuildDefensePlan();
      this.pings.push({ x: wx, y: wy, kind: 'move', life: 0.75, maxLife: 0.75 });
      this.setAlert(isPlayer ? 'Player HQ & staging area moved' : 'OPFOR HQ & staging area moved');
      if (this.audioEnabled) combatAudio.playOrderClick('build');
      return true;
    }

    if (wx < 110 || wx > WORLD_W - 110 || wy < 110 || wy > WORLD_H - 110) return false;
    if (dist(wx, wy, this.map.playerHq.x, this.map.playerHq.y) < 130) return false;
    if (dist(wx, wy, this.map.enemyHq.x, this.map.enemyHq.y) < 130) return false;

    if (brush === 'erase') {
      let removed = false;
      let dirtyBounds: NavBounds | null = null;
      for (let i = this.covers.length - 1; i >= 0; i--) {
        if (distanceToCover(wx, wy, this.covers[i]).dist < 46) {
          dirtyBounds = mergeNavBounds(dirtyBounds, coverNavBounds(this.covers[i]));
          this.covers.splice(i, 1);
          removed = true;
        }
      }
      for (let i = this.mines.length - 1; i >= 0; i--) {
        if (dist(wx, wy, this.mines[i].x, this.mines[i].y) < 42) {
          this.mines.splice(i, 1);
          removed = true;
        }
      }
      for (let i = this.marshes.length - 1; i >= 0; i--) {
        if (dist(wx, wy, this.marshes[i].x, this.marshes[i].y) < Math.max(85, this.marshes[i].rx * 0.55)) {
          dirtyBounds = mergeNavBounds(dirtyBounds, marshNavBounds(this.marshes[i]));
          this.marshes.splice(i, 1);
          removed = true;
        }
      }
      if (removed) {
        this.markCoversMutated(true);
        this.patchNavigationRegion(dirtyBounds);
        this.pings.push({ x: wx, y: wy, kind: 'alert', life: 0.6, maxLife: 0.6 });
        if (this.audioEnabled) combatAudio.playOrderClick('select');
      }
      return removed;
    }

    if (isPointInDeepWater(wx, wy, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
      this.setAlert('Cannot place on deep river water');
      return false;
    }

    if (brush === 'at_mine' || brush === 'ap_mine') {
      const tooClose = this.mines.some((m) => dist(m.x, m.y, wx, wy) < 26);
      if (tooClose) return false;
      const team: Team =
        dist(wx, wy, this.map.playerHq.x, this.map.playerHq.y) <=
        dist(wx, wy, this.map.enemyHq.x, this.map.enemyHq.y)
          ? 'player'
          : 'enemy';
      this.mines.push({
        id: `edmine_${this.nextId++}`,
        team,
        kind: brush,
        x: wx,
        y: wy,
        radius: brush === 'at_mine' ? 20 : 15,
        detectedByPlayer: true,
        detectedByEnemy: team === 'enemy',
        armTimer: 0,
        triggered: false,
      });
      this.pings.push({ x: wx, y: wy, kind: 'mine', life: 0.65, maxLife: 0.65 });
      if (this.audioEnabled) combatAudio.playOrderClick('build');
      return true;
    }

    const id = `edc_${this.nextId++}`;
    if (brush === 'trench') {
      this.covers.push({
        id,
        kind: 'trench',
        x: wx - 56,
        y: wy - 56,
        x2: wx + 56,
        y2: wy + 56,
        radius: 17,
        hp: 460,
        maxHp: 460,
        protection: 0.75,
        directional: false,
        blocksSight: false,
        hasCamoNet: true,
        hasAmmoCrates: true,
      });
    } else if (brush === 'dugout') {
      if (
        this.covers.some(
          (c) =>
            (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox' || c.kind === 'railcar') &&
            dist(c.x, c.y, wx, wy) < 52
        )
      ) {
        return false;
      }
      this.covers.push({
        id,
        kind: 'dugout',
        x: wx,
        y: wy,
        radius: 26,
        width: 52,
        height: 40,
        hp: 580,
        maxHp: 580,
        protection: 0.84,
        directional: false,
        blocksSight: true,
        destroyed: false,
        occupantIds: [],
        occupantCapacity: 6,
        windowFlash: 0,
        hasCamoNet: true,
        hasAmmoCrates: true,
        facing,
      });
    } else if (brush === 'pillbox') {
      if (
        this.covers.some(
          (c) =>
            (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox' || c.kind === 'railcar') &&
            dist(c.x, c.y, wx, wy) < 54
        )
      ) {
        return false;
      }
      this.covers.push({
        id,
        kind: 'pillbox',
        x: wx,
        y: wy,
        radius: 28,
        width: 56,
        height: 48,
        hp: 1100,
        maxHp: 1100,
        protection: 0.88,
        directional: false,
        blocksSight: true,
        destroyed: false,
        occupantIds: [],
        occupantCapacity: 5,
        windowFlash: 0,
        facing,
      });
    } else if (brush === 'sandbag') {
      this.covers.push({
        id,
        kind: 'sandbag',
        x: wx - 38,
        y: wy - 38,
        x2: wx + 38,
        y2: wy + 38,
        radius: 13,
        hp: 280,
        maxHp: 280,
        protection: 0.65,
        directional: true,
        blocksSight: false,
        hasAmmoCrates: true,
      });
    } else if (brush === 'dragons_teeth') {
      this.covers.push({
        id,
        kind: 'dragons_teeth',
        x: wx - 48,
        y: wy - 48,
        x2: wx + 48,
        y2: wy + 48,
        radius: 16,
        hp: 620,
        maxHp: 620,
        protection: 0.45,
        directional: false,
        blocksSight: false,
      });
    } else if (brush === 'building') {
      if (
        this.covers.some(
          (c) =>
            (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox' || c.kind === 'railcar') &&
            dist(c.x, c.y, wx, wy) < 62
        )
      ) {
        return false;
      }
      const spec = createBuildingCoverSpec(buildingStyle, wx, wy);
      this.covers.push({
        ...spec,
        id,
      });
    } else if (brush === 'rock_ridge') {
      const cosF = Math.cos(facing);
      const sinF = Math.sin(facing);
      this.covers.push({
        id,
        kind: 'rock_ridge',
        x: wx - cosF * 58,
        y: wy - sinF * 58,
        x2: wx + cosF * 58,
        y2: wy + sinF * 58,
        radius: 26,
        hp: 99999,
        maxHp: 99999,
        protection: 0.85,
        directional: true,
        blocksSight: true,
        destroyed: false,
      });
    } else if (brush === 'marsh') {
      if (this.marshes.some((m) => dist(m.x, m.y, wx, wy) < 90)) {
        return false;
      }
      this.marshes.push({
        id: `edmarsh_${this.nextId++}`,
        x: wx,
        y: wy,
        rx: 175,
        ry: 112,
        rotation: 0.22,
      });
    } else if (brush === 'tree') {
      this.covers.push({
        id,
        kind: 'tree',
        x: wx,
        y: wy,
        radius: 13,
        hp: 95,
        maxHp: 95,
        protection: 0.44,
        directional: true,
        blocksSight: false,
      });
    } else if (brush === 'barbed_wire') {
      this.covers.push({
        id,
        kind: 'barbed_wire',
        x: wx - 46,
        y: wy - 46,
        x2: wx + 46,
        y2: wy + 46,
        radius: 15,
        hp: 260,
        maxHp: 260,
        protection: 0,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
      });
    } else if (brush === 'drone_net') {
      this.covers.push({
        id,
        kind: 'drone_net',
        x: wx - 56,
        y: wy - 56,
        x2: wx + 56,
        y2: wy + 56,
        radius: 28,
        hp: 420,
        maxHp: 420,
        protection: 0.25,
        directional: false,
        blocksSight: false,
      });
    }

    if (brush === 'dugout' || brush === 'pillbox' || brush === 'dragons_teeth' || brush === 'building' || brush === 'rock_ridge') {
      const lastAdded = this.covers[this.covers.length - 1];
      this.markCoversMutated(true);
      if (lastAdded) this.patchNavigationRegion(coverNavBounds(lastAdded));
    } else if (brush === 'marsh') {
      const lastMarsh = this.marshes[this.marshes.length - 1];
      if (lastMarsh) this.patchNavigationRegion(marshNavBounds(lastMarsh));
    } else {
      this.markCoversMutated(true);
    }

    this.pings.push({ x: wx, y: wy, kind: 'move', life: 0.6, maxLife: 0.6 });
    if (this.audioEnabled) combatAudio.playOrderClick('build');
    return true;
  }

  public resetCustomTerrain() {
    this.covers = this.map.covers.map((c) => ({
      ...c,
      occupantIds: c.occupantIds ? [...c.occupantIds] : undefined,
    }));
    this.marshes = this.map.marshes.map((m) => ({ ...m }));
    this.bridges = this.map.bridges.map((b) => ({ ...b }));
    this.markCoversMutated(true);
    this.nav = new Navigation(this.map, this.weather, this.covers, this.bridges, this.marshes);
    this.nav.deferMisses = computeBridge.active;
    if (computeBridge.active) {
      computeBridge.buildNavigation(
        this.map,
        this.weather,
        this.covers,
        this.smokes,
        this.bridges,
        this.marshes,
        this.sceneVersion
      );
      this.sceneSyncDirty = false;
    }
    this.rebuildDefensePlan();
    this.mines = this.map.initialMines.map((seed) => ({
      id: `mine_${this.nextId++}`,
      team: seed.team,
      kind: seed.kind,
      x: seed.x,
      y: seed.y,
      radius: seed.kind === 'at_mine' ? 20 : 15,
      detectedByPlayer: true,
      detectedByEnemy: seed.team === 'enemy',
      armTimer: 0,
      triggered: false,
    }));
    this.setAlert('Map terrain restored to theater default');
    if (this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public exportCustomTerrain(): {
    customCovers: CoverObject[];
    customMines: CustomMineSeed[];
    customMarshes: MarshZone[];
    spawnLayout: SpawnLayoutId;
    customPlayerHq?: Vec2;
    customEnemyHq?: Vec2;
  } {
    return {
      customCovers: this.covers.map((c) => ({
        ...c,
        occupantIds: c.occupantIds ? [] : undefined,
        garrisonTeam: undefined,
      })),
      customMines: this.mines
        .filter((m) => !m.triggered)
        .map((m) => ({
          kind: m.kind,
          x: Math.round(m.x),
          y: Math.round(m.y),
          team: m.team,
        })),
      customMarshes: this.marshes.map((m) => ({ ...m })),
      spawnLayout: this.map.spawnLayout,
      customPlayerHq: this.map.spawnLayout === 'custom' ? { ...this.map.playerHq } : undefined,
      customEnemyHq: this.map.spawnLayout === 'custom' ? { ...this.map.enemyHq } : undefined,
    };
  }

  // ===== SAPPER MINE LAYING =====

  public layMineOrder(mineKind: MineKind, wx: number, wy: number): boolean {
    if (this.phase !== 'playing' && this.phase !== 'deploying') return false;
    if (this.phase === 'deploying' && !this.isInPlayerDeploymentZone(wx, wy)) {
      this.setAlert('Plant mines inside Deployment Zone before battle');
      return false;
    }
    if (isPointInDeepWater(wx, wy, this.map.waterZones, this.bridges, false, this.map.riverIslands)) {
      this.setAlert('Cannot plant mine in deep water');
      return false;
    }
    const sapper = this.units.find(
      (u) =>
        u.team === 'player' &&
        u.selected &&
        u.isSapper &&
        u.mineCharges > 0 &&
        !u.mountedInId &&
        u.posture !== 'dead' &&
        u.posture !== 'downed'
    );
    if (!sapper) {
      this.setAlert('Select a Sapper with remaining mine charges');
      return false;
    }

    const plantAt = (px: number, py: number) => {
      sapper.mineCharges -= 1;
      this.mines.push({
        id: `mine_${this.nextId++}`,
        team: 'player',
        kind: mineKind,
        x: clamp(px, 80, WORLD_W - 80),
        y: clamp(py, 80, WORLD_H - 80),
        radius: mineKind === 'at_mine' ? 20 : 15,
        detectedByPlayer: true,
        detectedByEnemy: false,
        armTimer: this.phase === 'deploying' ? 0 : 1.8,
        triggered: false,
      });
      sapper.calloutText = mineKind === 'at_mine' ? 'AT MINE SET' : 'AP MINE SET';
      sapper.calloutTimer = 1.4;
      this.pings.push({ x: px, y: py, kind: 'mine', life: 1.0, maxLife: 1.0 });
      if (this.audioEnabled) combatAudio.playOrderClick('build');
    };

    if (this.phase === 'deploying' || dist(sapper.x, sapper.y, wx, wy) <= 135) {
      plantAt(wx, wy);
    } else {
      const ang = Math.atan2(wy - sapper.y, wx - sapper.x);
      const px = sapper.x + Math.cos(ang) * 42;
      const py = sapper.y + Math.sin(ang) * 42;
      sapper.moveTarget = { x: wx, y: wy };
      plantAt(px, py);
    }
    this.commandMode = { type: 'normal' };
    return true;
  }

  // ===== AAR LOGGING =====

  private recordUnitDeployed(team: Team, kind: UnitKind) {
    let row = this.unitBreakdownMap.get(kind);
    if (!row) {
      row = {
        kind,
        label: UNIT_BLUEPRINTS[kind].name,
        playerDeployed: 0,
        playerLost: 0,
        enemyDeployed: 0,
        enemyLost: 0,
      };
      this.unitBreakdownMap.set(kind, row);
    }
    if (team === 'player') row.playerDeployed += 1;
    else row.enemyDeployed += 1;
  }

  private recordUnitLost(team: Team, kind: UnitKind) {
    if (kind === 'hq') return;
    let row = this.unitBreakdownMap.get(kind);
    if (!row) {
      row = {
        kind,
        label: UNIT_BLUEPRINTS[kind].name,
        playerDeployed: 0,
        playerLost: 0,
        enemyDeployed: 0,
        enemyLost: 0,
      };
      this.unitBreakdownMap.set(kind, row);
    }
    if (team === 'player') row.playerLost += 1;
    else row.enemyLost += 1;
  }

  public logBattleEvent(category: BattleEvent['category'], text: string, team?: Team) {
    if (this.phase !== 'playing' && this.phase !== 'victory' && this.phase !== 'defeat') return;
    this.aarEvents.push({
      id: `evt_${this.nextId++}`,
      timeSec: Math.floor(this.elapsedSec),
      category,
      text,
      team,
    });
    if (this.aarEvents.length > 48) {
      this.aarEvents.shift();
    }
  }

  private recordAarSample() {
    this.aarSamples.push({
      timeSec: Math.floor(this.elapsedSec),
      playerPct: this.stats.playerRemainingPct,
      enemyPct: this.stats.enemyRemainingPct,
      frontlinePct: this.frontlinePct,
    });
    if (this.aarSamples.length > 80) {
      this.aarSamples.shift();
    }
  }

  public spawnUnit(
    team: Team,
    kind: UnitKind,
    x: number,
    y: number,
    squadId: string,
    selected = false
  ): Unit {
    const faction = team === 'player' ? this.faction : this.enemyFaction;
    const fCfg = FACTIONS[faction];
    const bp = UNIT_BLUEPRINTS[kind];
    const hpMult = bp.isStructure
      ? 1
      : bp.isVehicle
        ? fCfg.statMultipliers.vehicleHp
        : fCfg.statMultipliers.infantryHp;
    const maxHp = Math.round(bp.maxHp * hpMult);
    const defaultFacing = team === 'player' ? -Math.PI * 0.25 : Math.PI * 0.75;

    const unit: Unit = {
      id: `u_${this.nextId++}`,
      squadId,
      team,
      faction,
      kind,
      isVehicle: bp.isVehicle,
      isStructure: bp.isStructure,
      x: clamp(x, 70, WORLD_W - 70),
      y: clamp(y, 70, WORLD_H - 70),
      vx: 0,
      vy: 0,
      facing: defaultFacing,
      turretAngle: defaultFacing,
      preferredFacing: null,
      firingArcHalfAngle: bp.firingArcHalfAngle,
      hp: maxHp,
      maxHp,
      armor: bp.armor,
      suppression: 0,
      morale: 100,
      routed: false,
      rallyTimer: 0,
      posture: 'standing',
      drill: 'auto',
      coverId: null,
      coverBonus: 0,
      flanked: false,
      targetUnitId: null,
      forceFireTarget: null,
      moveTarget: null,
      waypoints: [],
      attackMoveTarget: null,
      holdPosition: false,
      controlGroup: null,
      boundPhase: this.nextId % 2,
      boundTimer: 1.5 + (this.nextId % 3) * 0.4,
      weaponRange: bp.weaponRange,
      minRange: bp.minRange,
      weaponDamage: bp.weaponDamage,
      fireRate: bp.fireRate,
      fireCooldown: Math.random() * 0.35,
      grenadeCooldown: 5 + Math.random() * 4,
      smokeCooldown: 0,
      canPopSmoke: bp.canPopSmoke,
      ammo: bp.maxAmmo,
      maxAmmo: bp.maxAmmo,
      usesLimitedAmmo: bp.usesLimitedAmmo,
      mortarAmmoMode: 'he',
      antiAirCooldown: 0,
      needsSetup: bp.needsSetup,
      setupProgress: bp.needsSetup ? 1 : 1,
      burstRemaining: 0,
      burstTimer: 0,
      stealthLevel: bp.baseStealth,
      stealthBrokenTimer: 0,
      laserTargetId: null,
      isSapper: bp.isSapper,
      mineCharges: bp.mineCharges,
      repairTargetId: null,
      isRepairing: false,
      repairTickTimer: 0,
      tracksDamaged: false,
      turretDamaged: false,
      engineDamaged: false,
      eraFrontHp: bp.eraFrontHp,
      maxEraFrontHp: bp.eraFrontHp,
      eraSideHp: bp.eraSideHp,
      maxEraSideHp: bp.eraSideHp,
      apsCharges: bp.apsCharges,
      maxApsCharges: bp.apsCharges,
      apsCooldown: 0,
      apsFlashTimer: 0,
      mountedInId: null,
      garrisonedInId: null,
      pendingBoardVehicleId: null,
      pendingGarrisonBuildingId: null,
      passengerIds: [],
      passengerCapacity: bp.passengerCapacity,
      firingPortSlots: bp.firingPortSlots,
      isEwJammer: bp.isEwJammer,
      jamRadius: bp.jamRadius,
      jammingActiveTimer: 0,
      isAmmoResupplier: bp.isAmmoResupplier,
      ammoSupplyPool: bp.ammoSupplyPool,
      resupplyCooldown: 0,
      visionRange: bp.visionRange,
      revealTimer: 0,
      reconMarkedTimer: 0,
      bleedoutTimer: 0,
      rescuerId: null,
      draggingUnitId: null,
      healProgress: 0,
      inForest: isPointInForest(clamp(x, 70, WORLD_W - 70), clamp(y, 70, WORLD_H - 70), this.map.forests),
      inMarsh: isPointInMarsh(clamp(x, 70, WORLD_W - 70), clamp(y, 70, WORLD_H - 70), this.marshes),
      elevationTier: getElevationTierAt(clamp(x, 70, WORLD_W - 70), clamp(y, 70, WORLD_H - 70), this.map.hills),
      garrisonVisionBonus: 0,
      garrisonRangeBonus: 0,
      inClinicAura: false,
      walkCycle: Math.random() * Math.PI * 2,
      hitFlash: 0,
      muzzleFlash: 0,
      recoil: 0,
      koTimer: 0,
      trackTrailTimer: 0,
      calloutText: null,
      calloutTimer: 0,
      selected,
      speed: bp.speed * fCfg.statMultipliers.speed,
      radius: bp.radius,
    };
    this.units.push(unit);
    this.markUnitsMutated();
    return unit;
  }

  public spawnSquad(
    team: Team,
    kinds: UnitKind[],
    cx: number,
    cy: number,
    selectUnits = false
  ): Unit[] {
    const squadId = `sq_${this.nextSquadId++}`;
    const created: Unit[] = [];
    kinds.forEach((kind, idx) => {
      const angle = (idx / Math.max(1, kinds.length)) * Math.PI * 2 + 0.4;
      const spread = kinds.length > 1 ? 22 : 0;
      const ux = cx + Math.cos(angle) * spread;
      const uy = cy + Math.sin(angle) * spread;
      created.push(this.spawnUnit(team, kind, ux, uy, squadId, selectUnits));
    });
    return created;
  }

  public getTeamCombatCount(team: Team): number {
    return this.units.filter(
      (u) => u.team === team && !u.isStructure && u.posture !== 'dead'
    ).length;
  }

  public getPlayerActiveCount(): number {
    return this.getTeamCombatCount('player');
  }

  // ===== VEHICLE MOUNTING & BUILDING GARRISONING =====

  public canUnitMountVehicle(unit: Unit, vehicle: Unit): boolean {
    if (unit.team !== vehicle.team) return false;
    if (unit.isVehicle || unit.isStructure || !vehicle.isVehicle) return false;
    if (unit.posture === 'dead' || unit.posture === 'downed' || vehicle.posture === 'dead') return false;
    if (unit.kind === 'mortar_team') return false; // Heavy mortar tubes cannot fire from vehicle ports
    if (unit.mountedInId || unit.garrisonedInId) return false;
    return vehicle.passengerIds.length < vehicle.passengerCapacity;
  }

  public mountUnitIntoVehicle(unit: Unit, vehicle: Unit): boolean {
    if (!this.canUnitMountVehicle(unit, vehicle)) return false;
    unit.mountedInId = vehicle.id;
    unit.pendingBoardVehicleId = null;
    unit.pendingGarrisonBuildingId = null;
    unit.posture = 'mounted';
    unit.moveTarget = null;
    unit.attackMoveTarget = null;
    unit.vx = 0;
    unit.vy = 0;
    unit.x = vehicle.x;
    unit.y = vehicle.y;
    unit.selected = false;
    vehicle.passengerIds.push(unit.id);
    vehicle.calloutText = `EMBARKED (${vehicle.passengerIds.length}/${vehicle.passengerCapacity})`;
    vehicle.calloutTimer = 1.4;
    if (this.audioEnabled) combatAudio.playMountLatch();
    return true;
  }

  public dismountVehicle(vehicleId: string, damagedEject = false): Unit[] {
    const unitById = this.getUnitById();
    const vehicle = unitById.get(vehicleId);
    if (!vehicle || vehicle.passengerIds.length === 0) return [];
    const ejected: Unit[] = [];
    const ids = [...vehicle.passengerIds];
    vehicle.passengerIds = [];

    ids.forEach((pid, idx) => {
      const candidate = unitById.get(pid);
      const p = candidate && candidate.posture !== 'dead' ? candidate : undefined;
      if (!p) return;
      p.mountedInId = null;
      const ang = vehicle.facing + Math.PI + (idx - (ids.length - 1) * 0.5) * 0.65;
      const rx = clamp(vehicle.x + Math.cos(ang) * (vehicle.radius + 18), 70, WORLD_W - 70);
      const ry = clamp(vehicle.y + Math.sin(ang) * (vehicle.radius + 18), 70, WORLD_H - 70);
      p.x = rx;
      p.y = ry;
      p.posture = 'crouching';
      p.moveTarget = null;
      p.attackMoveTarget = null;
      if (damagedEject) {
        p.suppression = clamp(p.suppression + 55, 0, 100);
        this.applyDamageToUnit(p, p.maxHp * 0.42, 0.5, 45, vehicle.x, vehicle.y, false);
      } else {
        p.calloutText = 'DISMOUNTED!';
        p.calloutTimer = 1.1;
      }
      ejected.push(p);
    });

    if (!damagedEject && ejected.length > 0 && this.audioEnabled) {
      combatAudio.playMountLatch();
    }
    return ejected;
  }

  public canUnitGarrisonBuilding(unit: Unit, building: CoverObject): boolean {
    if (
      (building.kind !== 'building' && building.kind !== 'dugout' && building.kind !== 'pillbox') ||
      building.destroyed ||
      building.hp <= 0
    ) {
      return false;
    }
    if (unit.isVehicle || unit.isStructure || unit.kind === 'mortar_team') return false;
    if (unit.posture === 'dead' || unit.posture === 'downed') return false;
    if (unit.mountedInId || unit.garrisonedInId) return false;
    if (building.garrisonTeam && building.garrisonTeam !== unit.team && (building.occupantIds?.length ?? 0) > 0) {
      return false;
    }
    const cap = building.occupantCapacity ?? 4;
    const count = building.occupantIds?.length ?? 0;
    return count < cap;
  }

  public garrisonUnitInBuilding(unit: Unit, building: CoverObject): boolean {
    if (!this.canUnitGarrisonBuilding(unit, building)) return false;
    if (!building.occupantIds) building.occupantIds = [];
    building.garrisonTeam = unit.team;
    building.occupantIds.push(unit.id);
    unit.garrisonedInId = building.id;
    unit.pendingGarrisonBuildingId = null;
    unit.pendingBoardVehicleId = null;
    unit.posture = 'garrisoned';
    unit.coverId = building.id;
    unit.coverBonus =
      building.kind === 'pillbox'
        ? 0.88
        : building.kind === 'dugout'
          ? 0.84
          : getEffectiveBuildingCover(building);
    const traitsActive = areBuildingTraitsActive(building);
    unit.garrisonVisionBonus = traitsActive ? (building.visionBonus ?? 0) : 0;
    unit.garrisonRangeBonus = traitsActive ? (building.rangeBonus ?? 0) : 0;
    unit.inClinicAura = !!(traitsActive && building.healAura);
    unit.inMarsh = false;
    unit.flanked = false;
    unit.moveTarget = null;
    unit.attackMoveTarget = null;
    unit.vx = 0;
    unit.vy = 0;
    unit.x = building.x;
    unit.y = building.y;
    unit.calloutText =
      building.kind === 'pillbox' ? 'IN PILLBOX' : building.kind === 'dugout' ? 'IN DUGOUT' : 'GARRISONED';
    unit.calloutTimer = 1.2;
    if (this.audioEnabled) combatAudio.playMountLatch();
    return true;
  }

  public evacuateBuilding(buildingId: string, collapsed = false): Unit[] {
    const b = this.getCoverById().get(buildingId);
    if (!b || !b.occupantIds || b.occupantIds.length === 0) return [];
    const ids = [...b.occupantIds];
    b.occupantIds = [];
    b.garrisonTeam = undefined;
    const exited: Unit[] = [];
    const unitById = this.getUnitById();

    ids.forEach((uid, idx) => {
      const candidate = unitById.get(uid);
      const u = candidate && candidate.posture !== 'dead' ? candidate : undefined;
      if (!u) return;
      u.garrisonedInId = null;
      u.garrisonVisionBonus = 0;
      u.garrisonRangeBonus = 0;
      u.inClinicAura = false;
      const ang = (idx / Math.max(1, ids.length)) * Math.PI * 2 + 0.6;
      u.x = clamp(b.x + Math.cos(ang) * (b.radius + 16), 70, WORLD_W - 70);
      u.y = clamp(b.y + Math.sin(ang) * (b.radius + 16), 70, WORLD_H - 70);
      u.posture = 'crouching';
      u.moveTarget = null;
      u.attackMoveTarget = null;
      if (collapsed) {
        u.suppression = clamp(u.suppression + 65, 0, 100);
        this.applyDamageToUnit(u, u.maxHp * 0.5, 0.5, 50, b.x, b.y, false);
      } else {
        u.calloutText = 'EXITED!';
        u.calloutTimer = 1.0;
      }
      exited.push(u);
    });

    if (!collapsed && exited.length > 0 && this.audioEnabled) {
      combatAudio.playMountLatch();
    }
    return exited;
  }

  /**
   * Extracts a single garrisoned unit from its current building without disturbing
   * co-occupants. Clears `garrisonTeam` only when the last occupant exits.
   */
  public evacuateUnitFromBuilding(
    unit: Unit,
    options?: { silent?: boolean; exitIndex?: number }
  ): boolean {
    if (!unit.garrisonedInId) return false;
    const b = this.getCoverById().get(unit.garrisonedInId);
    const prevId = unit.garrisonedInId;
    unit.garrisonedInId = null;
    unit.garrisonVisionBonus = 0;
    unit.garrisonRangeBonus = 0;
    unit.inClinicAura = false;

    if (b && b.occupantIds) {
      const idx = b.occupantIds.indexOf(unit.id);
      if (idx >= 0) b.occupantIds.splice(idx, 1);
      if (b.occupantIds.length === 0) {
        b.garrisonTeam = undefined;
      }
      const slotSeed =
        options?.exitIndex !== undefined
          ? options.exitIndex
          : (unit.id.charCodeAt(unit.id.length - 1) || 0) + (idx >= 0 ? idx : 0);
      const ang = (slotSeed % 8) * (Math.PI / 4) + 0.6;
      unit.x = clamp(b.x + Math.cos(ang) * (b.radius + 16), 70, WORLD_W - 70);
      unit.y = clamp(b.y + Math.sin(ang) * (b.radius + 16), 70, WORLD_H - 70);
    } else if (prevId) {
      const fallback = this.covers.find((c) => c.id === prevId);
      if (fallback && fallback.occupantIds) {
        fallback.occupantIds = fallback.occupantIds.filter((id) => id !== unit.id);
        if (fallback.occupantIds.length === 0) fallback.garrisonTeam = undefined;
      }
    }

    unit.posture = 'crouching';
    unit.moveTarget = null;
    unit.attackMoveTarget = null;
    if (!options?.silent) {
      unit.calloutText = 'EXITED!';
      unit.calloutTimer = 1.0;
      if (this.audioEnabled) combatAudio.playMountLatch();
    }
    return true;
  }

  public unloadSelected(): boolean {
    const selected = this.units.filter((u) => u.team === 'player' && u.selected && u.posture !== 'dead');
    let didAny = false;
    let exitedCount = 0;

    for (const u of selected) {
      if (u.isVehicle && u.passengerIds.length > 0) {
        const dismounted = this.dismountVehicle(u.id, false);
        if (dismounted.length > 0) didAny = true;
      }
      if (u.garrisonedInId) {
        if (this.evacuateUnitFromBuilding(u, { silent: exitedCount > 0, exitIndex: exitedCount })) {
          didAny = true;
          exitedCount++;
        }
      }
    }

    if (didAny) {
      this.fog.update(
        'player',
        this.units,
        this.drones,
        this.flares,
        this.lighting,
        this.phase === 'deploying',
        this.weather,
        this.map.playerDeployZone
      );
    }
    return didAny;
  }

  public popSmokeSelected(): boolean {
    if (this.phase !== 'playing') return false;
    const selected = this.units.filter(
      (u) =>
        u.team === 'player' &&
        u.selected &&
        u.canPopSmoke &&
        u.smokeCooldown <= 0 &&
        u.posture !== 'dead' &&
        u.posture !== 'downed' &&
        !u.mountedInId
    );
    if (selected.length === 0) return false;

    let popped = 0;
    for (const u of selected) {
      if (popped >= 3) break;
      u.smokeCooldown = 18;
      const ang = u.isVehicle ? u.turretAngle : u.facing;
      const sx = clamp(u.x + Math.cos(ang) * 34, 70, WORLD_W - 70);
      const sy = clamp(u.y + Math.sin(ang) * 34, 70, WORLD_H - 70);
      this.smokes.push({
        id: `psmk_${this.nextId++}`,
        x: sx,
        y: sy,
        radius: u.isVehicle ? 72 : 58,
        life: 11,
        maxLife: 11,
      });
      this.markSceneMutated();
      this.spawnBurst(sx, sy, 10, 'smoke', 12);
      u.calloutText = 'SMOKE OUT!';
      u.calloutTimer = 1.3;
      popped++;
    }
    if (popped > 0 && this.audioEnabled) combatAudio.playFlarePop();
    return popped > 0;
  }

  // ===== FORTIFICATIONS & DRONES / FIRE SUPPORT (FINITE CHARGES) =====

  public placeFortification(
    type: FortificationType,
    wx: number,
    wy: number,
    facing = -Math.PI * 0.25
  ): boolean {
    if (this.phase !== 'playing' && this.phase !== 'deploying') return false;
    const opt = FORTIFY_OPTIONS.find((f) => f.type === type);
    if (!opt) return false;
    if (wx < 100 || wx > WORLD_W - 100 || wy < 100 || wy > WORLD_H - 100) return false;

    if (this.phase === 'deploying' && !this.isInPlayerDeploymentZone(wx, wy)) {
      this.setAlert('Place inside Deployment Zone');
      return false;
    }

    if (dist(wx, wy, this.map.enemyHq.x, this.map.enemyHq.y) < 340) {
      this.setAlert('Too close to enemy HQ');
      return false;
    }
    if (isPointInDeepWater(wx, wy, this.map.waterZones, this.bridges, true, this.map.riverIslands)) {
      this.setAlert('Cannot place on deep river water');
      return false;
    }
    if ((this.fortifyCharges[type] ?? 0) <= 0) {
      this.setAlert(`No ${opt.label} charges remaining`);
      return false;
    }

    this.fortifyCharges[type] -= 1;
    const id = `fort_${this.nextId++}`;

    if (type === 'trench') {
      const x1 = wx - 44;
      const y1 = wy - 44;
      const x2 = wx + 44;
      const y2 = wy + 44;
      this.covers.push({
        id,
        kind: 'trench',
        x: x1,
        y: y1,
        x2,
        y2,
        radius: 17,
        hp: 460,
        maxHp: 460,
        protection: 0.75,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
        hasCamoNet: true,
        hasAmmoCrates: true,
      });
      this.decalQueue.push({ kind: 'trench', x: x1, y: y1, x2, y2, radius: 18 });
      this.stats.trenchesBuilt += 1;
      this.spawnBurst(wx, wy, 10, 'dirt', 16);
    } else if (type === 'sandbag') {
      const x1 = wx - 42;
      const y1 = wy - 42;
      const x2 = wx + 42;
      const y2 = wy + 42;
      this.covers.push({
        id,
        kind: 'sandbag',
        x: x1,
        y: y1,
        x2,
        y2,
        radius: 13,
        hp: 280,
        maxHp: 280,
        protection: 0.65,
        directional: true,
        blocksSight: false,
        ownerTeam: 'player',
        hasAmmoCrates: true,
      });
      this.stats.trenchesBuilt += 1;
      this.spawnBurst(wx, wy, 8, 'dirt', 10);
    } else if (type === 'dragons_teeth') {
      const x1 = wx - 48;
      const y1 = wy - 48;
      const x2 = wx + 48;
      const y2 = wy + 48;
      const added: CoverObject = {
        id,
        kind: 'dragons_teeth',
        x: x1,
        y: y1,
        x2,
        y2,
        radius: 16,
        hp: 620,
        maxHp: 620,
        protection: 0.45,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
      };
      this.covers.push(added);
      this.patchNavigationRegion(coverNavBounds(added));
      this.stats.trenchesBuilt += 1;
      this.spawnBurst(wx, wy, 10, 'dirt', 12);
    } else if (type === 'pillbox') {
      const added: CoverObject = {
        id,
        kind: 'pillbox',
        x: wx,
        y: wy,
        radius: 28,
        width: 56,
        height: 48,
        hp: 1100,
        maxHp: 1100,
        protection: 0.88,
        directional: false,
        blocksSight: true,
        destroyed: false,
        occupantIds: [],
        occupantCapacity: 5,
        windowFlash: 0,
        ownerTeam: 'player',
        facing,
      };
      this.covers.push(added);
      this.patchNavigationRegion(coverNavBounds(added));
      this.stats.trenchesBuilt += 1;
      this.spawnBurst(wx, wy, 12, 'dirt', 16);
    } else if (type === 'mg_nest') {
      this.covers.push({
        id,
        kind: 'mg_nest',
        x: wx,
        y: wy,
        radius: 22,
        hp: 540,
        maxHp: 540,
        protection: 0.68,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
        fireCooldown: 0.2,
        facing,
      });
      this.stats.trenchesBuilt += 1;
      this.spawnBurst(wx, wy, 10, 'dirt', 14);
    } else if (type === 'barbed_wire') {
      const x1 = wx - 48;
      const y1 = wy - 48;
      const x2 = wx + 48;
      const y2 = wy + 48;
      this.covers.push({
        id,
        kind: 'barbed_wire',
        x: x1,
        y: y1,
        x2,
        y2,
        radius: 15,
        hp: 260,
        maxHp: 260,
        protection: 0,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
      });
    } else if (type === 'drone_net') {
      this.covers.push({
        id,
        kind: 'drone_net',
        x: wx,
        y: wy,
        radius: 44,
        hp: 380,
        maxHp: 380,
        protection: 0.25,
        directional: false,
        blocksSight: false,
        ownerTeam: 'player',
      });
    }
    this.markCoversMutated(true);

    this.pings.push({ x: wx, y: wy, kind: 'move', life: 0.9, maxLife: 0.9 });
    if (this.audioEnabled) combatAudio.playOrderClick('build');
    this.commandMode = { type: 'normal' };
    return true;
  }

  public triggerSupportPower(
    powerId: SupportPowerId,
    wx: number,
    wy: number,
    team: Team = 'player',
    endX?: number,
    endY?: number
  ): boolean {
    if (team === 'player' && this.phase !== 'playing') {
      if (this.phase === 'deploying') {
        this.setAlert('Begin Battle to launch Drones & Support');
      }
      return false;
    }
    const opt = SUPPORT_OPTIONS.find((s) => s.id === powerId);
    if (!opt) return false;

    if (team === 'player') {
      if (this.supportCooldowns[powerId] > 0) {
        this.setAlert(`${opt.label} recharging`);
        return false;
      }
      if ((this.supportCharges[powerId] ?? 0) <= 0) {
        this.setAlert(`No ${opt.label} charges left`);
        return false;
      }
      this.supportCharges[powerId] -= 1;
      const rebelDiscount =
        this.faction === 'rebels' && opt.category === 'drone' ? 0.78 : 1;
      this.supportCooldowns[powerId] = opt.cooldown * rebelDiscount;
      this.commandMode = { type: 'normal' };
    } else {
      if ((this.enemySupportCharges[powerId] ?? 0) <= 0) return false;
      this.enemySupportCharges[powerId] -= 1;
    }

    const hq = team === 'player' ? this.map.playerHq : this.map.enemyHq;
    const oppHq = team === 'player' ? this.map.enemyHq : this.map.playerHq;
    const launchOrigin: Vec2 = { x: hq.x + (team === 'player' ? 40 : -40), y: hq.y + (team === 'player' ? -40 : 40) };

    if (powerId === 'recon_drone') {
      this.drones.push({
        id: `drn_${this.nextId++}`,
        team,
        droneType: 'recon',
        x: launchOrigin.x,
        y: launchOrigin.y,
        z: 74,
        tetherOrigin: { ...launchOrigin },
        targetX: clamp(wx, 90, WORLD_W - 90),
        targetY: clamp(wy, 90, WORLD_H - 90),
        targetUnitId: null,
        speed: 195,
        hp: 40,
        life: 30,
        maxLife: 30,
        jamExposure: 0,
        jamImmune: false,
        grenadesRemaining: 0,
        dropCooldown: 0,
        spotRadius: 295,
        orbitAngle: 0,
        exploded: false,
      });
      if (this.audioEnabled) combatAudio.playDroneLaunch();
      if (team === 'player') this.setAlert('Recon Spotter UAV airborne');
    } else if (powerId === 'grenade_drone') {
      this.drones.push({
        id: `drn_${this.nextId++}`,
        team,
        droneType: 'grenade_dropper',
        x: launchOrigin.x,
        y: launchOrigin.y,
        z: 62,
        tetherOrigin: { ...launchOrigin },
        targetX: clamp(wx, 90, WORLD_W - 90),
        targetY: clamp(wy, 90, WORLD_H - 90),
        targetUnitId: null,
        speed: 175,
        hp: 32,
        life: 24,
        maxLife: 24,
        jamExposure: 0,
        jamImmune: false,
        grenadesRemaining: 3,
        dropCooldown: 0.4,
        spotRadius: 150,
        orbitAngle: 0,
        exploded: false,
      });
      if (this.audioEnabled) combatAudio.playDroneLaunch();
      if (team === 'player') this.setAlert('Grenade-Dropper Quadcopter airborne');
    } else if (powerId === 'fpv_drone' || powerId === 'fiber_optic_drone') {
      const isFiber = powerId === 'fiber_optic_drone';
      this.drones.push({
        id: `drn_${this.nextId++}`,
        team,
        droneType: isFiber ? 'fiber_optic' : 'fpv',
        x: launchOrigin.x,
        y: launchOrigin.y,
        z: 54,
        tetherOrigin: { ...launchOrigin },
        targetX: clamp(wx, 80, WORLD_W - 80),
        targetY: clamp(wy, 80, WORLD_H - 80),
        targetUnitId: null,
        speed: isFiber ? 225 : 245,
        hp: isFiber ? 38 : 30,
        life: 16,
        maxLife: 16,
        jamExposure: 0,
        jamImmune: isFiber,
        grenadesRemaining: 0,
        dropCooldown: 0,
        spotRadius: 130,
        orbitAngle: 0,
        exploded: false,
      });
      if (this.audioEnabled) combatAudio.playDroneLaunch();
      if (team === 'player') {
        this.setAlert(isFiber ? 'Fiber-Optic FPV launched (EW Immune)' : 'FPV Strike Drone airborne');
      }
    } else if (powerId === 'ground_ugv') {
      this.ugvs.push({
        id: `ugv_${this.nextId++}`,
        team,
        x: launchOrigin.x,
        y: launchOrigin.y,
        facing: Math.atan2(wy - launchOrigin.y, wx - launchOrigin.x),
        targetX: clamp(wx, 80, WORLD_W - 80),
        targetY: clamp(wy, 80, WORLD_H - 80),
        targetUnitId: null,
        speed: 118,
        hp: 135,
        maxHp: 135,
        life: 28,
        exploded: false,
      });
      if (this.audioEnabled) combatAudio.playOrderClick('build');
      if (team === 'player') this.setAlert('Ground UGV Explosive Drone rolling out');
    } else if (powerId === 'artillery' || powerId === 'artillery_airburst') {
      const reconGuided = this.drones.some(
        (d) => d.team === team && d.droneType === 'recon' && dist(d.x, d.y, wx, wy) < d.spotRadius
      );
      const isAirburst = powerId === 'artillery_airburst';
      const baseShells = team === 'player' && this.faction === 'east' ? 7 : 5;
      this.telegraphs.push({
        id: `tel_${this.nextId++}`,
        team,
        kind: powerId,
        x: clamp(wx, 90, WORLD_W - 90),
        y: clamp(wy, 90, WORLD_H - 90),
        radius: reconGuided ? 76 : isAirburst ? 114 : 108,
        delay: 1.45,
        maxDelay: 1.45,
        shellsRemaining: baseShells,
        salvoInterval: 0.34,
        reconGuided,
      });
      if (this.audioEnabled) combatAudio.playOrderClick('attack');
      if (team === 'player') {
        this.setAlert(
          isAirburst
            ? '155mm VT Airburst inbound — trench clearance!'
            : reconGuided
              ? 'Recon-Guided 155mm HE Salvo inbound!'
              : '155mm HE Artillery salvo inbound!'
        );
      } else {
        this.setAlert(isAirburst ? 'WARNING: Incoming enemy Airburst artillery!' : 'WARNING: Incoming enemy artillery!');
      }
    } else if (powerId === 'artillery_cluster') {
      const reconGuided = this.drones.some(
        (d) => d.team === team && d.droneType === 'recon' && dist(d.x, d.y, wx, wy) < d.spotRadius
      );
      this.telegraphs.push({
        id: `tel_${this.nextId++}`,
        team,
        kind: 'artillery_cluster',
        x: clamp(wx, 100, WORLD_W - 100),
        y: clamp(wy, 100, WORLD_H - 100),
        radius: reconGuided ? 115 : 138,
        delay: 1.65,
        maxDelay: 1.65,
        shellsRemaining: 4,
        salvoInterval: 0.42,
        reconGuided,
      });
      if (this.audioEnabled) combatAudio.playOrderClick('attack');
      if (team === 'player') {
        this.setAlert('155mm DPICM Cluster munitions inbound!');
      } else {
        this.setAlert('WARNING: Enemy Cluster bomblets incoming!');
      }
    } else if (powerId === 'creeping_barrage') {
      const sx = clamp(wx, 100, WORLD_W - 100);
      const sy = clamp(wy, 100, WORLD_H - 100);
      let ex = endX !== undefined ? clamp(endX, 100, WORLD_W - 100) : sx;
      let ey = endY !== undefined ? clamp(endY, 100, WORLD_H - 100) : sy;
      if (Math.hypot(ex - sx, ey - sy) < 60) {
        const ang = Math.atan2(oppHq.y - sy, oppHq.x - sx);
        ex = clamp(sx + Math.cos(ang) * 320, 100, WORLD_W - 100);
        ey = clamp(sy + Math.sin(ang) * 320, 100, WORLD_H - 100);
      }
      this.telegraphs.push({
        id: `tel_${this.nextId++}`,
        team,
        kind: 'creeping_barrage',
        x: sx,
        y: sy,
        endX: ex,
        endY: ey,
        stageIndex: 0,
        totalStages: 4,
        radius: 88,
        delay: 1.5,
        maxDelay: 1.5,
        shellsRemaining: 12,
        salvoInterval: 0.48,
      });
      if (this.audioEnabled) combatAudio.playOrderClick('attack');
      if (team === 'player') {
        this.setAlert('Creeping Barrage walking across assault corridor!');
      } else {
        this.setAlert('WARNING: Enemy Creeping Barrage advancing!');
      }
    } else if (powerId === 'smoke_screen') {
      this.telegraphs.push({
        id: `tel_${this.nextId++}`,
        team,
        kind: 'smoke_screen',
        x: wx,
        y: wy,
        radius: 95,
        delay: 0.7,
        maxDelay: 0.7,
        shellsRemaining: 3,
        salvoInterval: 0.2,
      });
      if (this.audioEnabled) combatAudio.playOrderClick('move');
      if (team === 'player') this.setAlert('Smoke barrage deployed');
    } else if (powerId === 'illumination_flare') {
      this.flares.push({
        id: `flr_${this.nextId++}`,
        team,
        x: clamp(wx, 100, WORLD_W - 100),
        y: clamp(wy, 100, WORLD_H - 100),
        z: 185,
        radius: 300,
        life: 24,
        maxLife: 24,
      });
      if (this.audioEnabled) combatAudio.playFlarePop();
      if (team === 'player') this.setAlert('Illumination Flare illuminating sector');
      this.fog.update('player', this.units, this.drones, this.flares, this.lighting, false, this.weather);
    }

    this.pings.push({
      x: wx,
      y: wy,
      kind: powerId === 'smoke_screen' || powerId === 'recon_drone' || powerId === 'illumination_flare' ? 'move' : 'attack',
      life: 1.2,
      maxLife: 1.2,
    });
    return true;
  }

  // ===== SELECTION & PLAYER ORDERS =====

  public setSelectedDrill(drill: DrillMode) {
    let changed = false;
    for (const u of this.units) {
      if (u.team === 'player' && u.selected && !u.isStructure) {
        u.drill = drill;
        u.holdPosition = drill === 'hold';
        if (drill === 'hold') {
          u.moveTarget = null;
          u.attackMoveTarget = null;
        }
        u.calloutText = drill.toUpperCase();
        u.calloutTimer = 1.1;
        changed = true;
      }
    }
    if (changed && this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public setSelectedMortarMode(mode: MortarAmmoMode) {
    let changed = false;
    for (const u of this.units) {
      if (u.team === 'player' && u.selected && u.kind === 'mortar_team' && u.posture !== 'dead') {
        u.mortarAmmoMode = mode;
        u.calloutText = mode === 'he' ? 'MORTAR: HE' : mode === 'airburst' ? 'MORTAR: AIRBURST' : 'MORTAR: SMOKE';
        u.calloutTimer = 1.2;
        changed = true;
      }
    }
    if (changed && this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public selectAllCombatUnits() {
    for (const u of this.units) {
      u.selected =
        u.team === 'player' &&
        !u.isStructure &&
        !u.mountedInId &&
        u.posture !== 'dead' &&
        u.posture !== 'downed';
    }
    if (this.audioEnabled) combatAudio.playOrderClick('select');
  }

  public selectUnitsInBox(
    minIsoX: number,
    minIsoY: number,
    maxIsoX: number,
    maxIsoY: number,
    additive = false
  ): number {
    let count = 0;
    for (const u of this.units) {
      if (u.team !== 'player' || u.isStructure || u.mountedInId || u.posture === 'dead') {
        if (!additive) u.selected = false;
        continue;
      }
      const iso = worldToIso(u.x, u.y);
      const inside =
        iso.x >= minIsoX && iso.x <= maxIsoX && iso.y >= minIsoY && iso.y <= maxIsoY;
      if (inside) {
        u.selected = true;
        count++;
      } else if (!additive) {
        u.selected = false;
      }
    }
    if (count > 0 && this.audioEnabled) combatAudio.playOrderClick('select');
    return count;
  }

  public selectUnitAtWorld(wx: number, wy: number, zoom = 1): boolean {
    let closest: Unit | null = null;
    const hitPad = zoom < 0.55 ? Math.max(36, 26 / Math.max(0.15, zoom)) : 36;
    let bestD = hitPad;
    for (const u of this.units) {
      if (u.team !== 'player' || u.isStructure || u.mountedInId || u.posture === 'dead') {
        continue;
      }
      const d = dist(wx, wy, u.x, u.y);
      if (d < bestD + u.radius) {
        bestD = d;
        closest = u;
      }
    }
    for (const u of this.units) {
      u.selected = false;
    }

    if (!closest) {
      // Check if clicking a player-garrisoned building, dugout, or pillbox to select its occupants!
      const bldg = this.covers.find(
        (c) =>
          (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox') &&
          !c.destroyed &&
          c.garrisonTeam === 'player' &&
          (c.occupantIds?.length ?? 0) > 0 &&
          dist(wx, wy, c.x, c.y) <= c.radius + 18
      );
      if (bldg && bldg.occupantIds) {
        const unitById = this.getUnitById();
        for (const uid of bldg.occupantIds) {
          const occ = unitById.get(uid);
          if (occ && occ.posture !== 'dead') occ.selected = true;
        }
        if (this.audioEnabled) combatAudio.playOrderClick('select');
        return true;
      }
      return false;
    }

    // Select squadmates (excluding mounted units inside another vehicle)
    for (const u of this.units) {
      if (u.squadId === closest.squadId && !u.mountedInId && u.posture !== 'dead') {
        u.selected = true;
      }
    }
    if (this.audioEnabled) combatAudio.playOrderClick('select');
    return true;
  }

  public issueForceFireOrder(wx: number, wy: number): boolean {
    if (this.phase !== 'playing') return false;
    const selected = this.units.filter(
      (u) =>
        u.team === 'player' &&
        u.selected &&
        !u.isStructure &&
        !u.mountedInId &&
        !u.routed &&
        u.posture !== 'dead' &&
        u.posture !== 'downed' &&
        u.weaponRange > 0 &&
        u.weaponDamage > 0
    );
    if (selected.length === 0) {
      this.setAlert('Select armed units to Force Fire');
      return false;
    }

    const tx = clamp(wx, 60, WORLD_W - 60);
    const ty = clamp(wy, 60, WORLD_H - 60);
    for (const u of selected) {
      u.forceFireTarget = { x: tx, y: ty };
      u.targetUnitId = null;
      u.moveTarget = null;
      u.attackMoveTarget = null;
      u.waypoints = [];
      u.pendingBoardVehicleId = null;
      u.pendingGarrisonBuildingId = null;
      u.repairTargetId = null;
      u.preferredFacing = Math.atan2(ty - u.y, tx - u.x);
      u.calloutText = 'FORCE FIRE!';
      u.calloutTimer = 1.2;
    }
    this.pings.push({ x: tx, y: ty, kind: 'force_fire', life: 1.1, maxLife: 1.1 });
    this.commandMode = { type: 'normal' };
    if (this.audioEnabled) combatAudio.playOrderClick('attack');
    return true;
  }

  public issueRightClickOrder(wx: number, wy: number, attackMove = false, appendWaypoint = false) {
    const selected = this.units.filter(
      (u) =>
        u.team === 'player' &&
        u.selected &&
        !u.isStructure &&
        !u.mountedInId &&
        u.posture !== 'dead' &&
        u.posture !== 'downed'
    );
    if (selected.length === 0) return;

    // Any normal right-click maneuver or target order cancels active Force Fire
    for (const u of selected) {
      u.forceFireTarget = null;
    }

    const isDeploying = this.phase === 'deploying';

    // 0. Check if right-clicked a damaged friendly vehicle with a Sapper selected -> REPAIR!
    if (!isDeploying && !appendWaypoint) {
      const clickedDamagedVeh = this.units.find(
        (v) =>
          v.team === 'player' &&
          v.isVehicle &&
          v.posture !== 'dead' &&
          (v.hp < v.maxHp || v.tracksDamaged || v.turretDamaged || v.engineDamaged) &&
          !selected.includes(v) &&
          dist(wx, wy, v.x, v.y) <= v.radius + 24
      );
      if (clickedDamagedVeh) {
        const sappers = selected.filter((u) => u.isSapper);
        if (sappers.length > 0) {
          for (const s of sappers) {
            s.repairTargetId = clickedDamagedVeh.id;
            s.moveTarget = { x: clickedDamagedVeh.x, y: clickedDamagedVeh.y };
            s.waypoints = [];
            s.attackMoveTarget = null;
            s.calloutText = 'REPAIRING';
            s.calloutTimer = 1.2;
          }
          this.pings.push({ x: clickedDamagedVeh.x, y: clickedDamagedVeh.y, kind: 'repair', life: 0.95, maxLife: 0.95 });
          if (this.audioEnabled) combatAudio.playOrderClick('build');
          return;
        }
      }
    }

    // 1. Check if right-clicked a friendly transport vehicle to MOUNT infantry!
    const clickedTransport = this.units.find(
      (v) =>
        v.team === 'player' &&
        v.isVehicle &&
        v.passengerCapacity > 0 &&
        v.posture !== 'dead' &&
        !selected.includes(v) &&
        dist(wx, wy, v.x, v.y) <= v.radius + 24
    );
    if (clickedTransport && !appendWaypoint) {
      const infantry = selected.filter((u) => !u.isVehicle && u.kind !== 'mortar_team');
      if (infantry.length > 0) {
        let mountedOrQueued = 0;
        infantry.forEach((u, idx) => {
          if (u.garrisonedInId) this.evacuateUnitFromBuilding(u, { silent: true, exitIndex: idx });
          if (isDeploying || dist(u.x, u.y, clickedTransport.x, clickedTransport.y) <= clickedTransport.radius + 36) {
            if (this.mountUnitIntoVehicle(u, clickedTransport)) mountedOrQueued++;
          } else {
            u.pendingBoardVehicleId = clickedTransport.id;
            u.pendingGarrisonBuildingId = null;
            u.moveTarget = { x: clickedTransport.x, y: clickedTransport.y };
            u.waypoints = [];
            u.attackMoveTarget = null;
            u.calloutText = 'BOARDING';
            u.calloutTimer = 1.1;
            mountedOrQueued++;
          }
        });
        if (mountedOrQueued > 0) {
          this.pings.push({ x: clickedTransport.x, y: clickedTransport.y, kind: 'board', life: 0.95, maxLife: 0.95 });
          if (this.audioEnabled) combatAudio.playOrderClick('move');
          if (isDeploying) {
            clickedTransport.selected = true;
          }
          return;
        }
      }
    }

    // 2. Check if right-clicked an intact building, dugout, or pillbox to GARRISON infantry!
    const clickedBuilding = this.covers.find(
      (c) =>
        (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox') &&
        !c.destroyed &&
        c.hp > 0 &&
        dist(wx, wy, c.x, c.y) <= c.radius + 18
    );
    if (clickedBuilding && !appendWaypoint) {
      if (!isDeploying || this.isInPlayerDeploymentZone(clickedBuilding.x, clickedBuilding.y)) {
        const infantry = selected.filter((u) => !u.isVehicle && u.kind !== 'mortar_team' && !u.garrisonedInId);
        if (
          infantry.length > 0 &&
          (!clickedBuilding.garrisonTeam ||
            clickedBuilding.garrisonTeam === 'player' ||
            (clickedBuilding.occupantIds?.length ?? 0) === 0)
        ) {
          let queued = 0;
          for (const u of infantry) {
            if (isDeploying || dist(u.x, u.y, clickedBuilding.x, clickedBuilding.y) <= clickedBuilding.radius + 34) {
              if (this.garrisonUnitInBuilding(u, clickedBuilding)) queued++;
            } else {
              u.pendingGarrisonBuildingId = clickedBuilding.id;
              u.pendingBoardVehicleId = null;
              u.moveTarget = { x: clickedBuilding.x, y: clickedBuilding.y };
              u.waypoints = [];
              u.attackMoveTarget = null;
              u.calloutText = 'GARRISONING';
              u.calloutTimer = 1.1;
              queued++;
            }
          }
          if (queued > 0) {
            this.pings.push({ x: clickedBuilding.x, y: clickedBuilding.y, kind: 'board', life: 0.95, maxLife: 0.95 });
            if (this.audioEnabled) combatAudio.playOrderClick('move');
            if (isDeploying) {
              this.fog.update(
                'player',
                this.units,
                this.drones,
                this.flares,
                this.lighting,
                true,
                this.weather,
                this.map.playerDeployZone
              );
            }
            return;
          }
        }
      }
    }

    // If any selected units are currently garrisoned and player clicks elsewhere, extract only those units!
    let movedOutIdx = 0;
    for (const u of selected) {
      if (u.garrisonedInId) {
        this.evacuateUnitFromBuilding(u, { silent: movedOutIdx > 0, exitIndex: movedOutIdx });
        movedOutIdx++;
      }
    }

    // During deployment phase: snap units instantaneously inside deployment zone!
    if (isDeploying) {
      if (!this.isInPlayerDeploymentZone(wx, wy)) {
        this.setAlert('Stay within Friendly Deployment Zone');
        return;
      }
      const occupied: Vec2[] = [];
      const threatHint = this.map.enemyHq;
      selected.forEach((u, idx) => {
        let dest: Vec2 | null = null;
        if (!u.isVehicle) {
          dest = findBestCoverSlot({ x: wx, y: wy }, threatHint, this.queryCoversNear(wx, wy, 160), occupied, 75);
          if (dest && !this.isInPlayerDeploymentZone(dest.x, dest.y)) dest = null;
        }
        if (!dest) {
          const ring = Math.floor(idx / 6);
          const angle = ((idx % 6) / Math.min(6, selected.length)) * Math.PI * 2 + ring * 0.5;
          const spread = selected.length === 1 ? 0 : (u.isVehicle ? 44 : 24) + ring * 24;
          dest = {
            x: clamp(wx + Math.cos(angle) * spread, 85, WORLD_W - 85),
            y: clamp(wy + Math.sin(angle) * spread, 85, WORLD_H - 85),
          };
        }
        occupied.push(dest);
        u.x = dest.x;
        u.y = dest.y;
        u.moveTarget = null;
        u.waypoints = [];
        u.attackMoveTarget = null;
        u.facing = -Math.PI * 0.25;
        u.turretAngle = -Math.PI * 0.25;
        u.setupProgress = 1;
        const unitById = this.getUnitById();
        for (const pid of u.passengerIds) {
          const pass = unitById.get(pid);
          if (pass) {
            pass.x = u.x;
            pass.y = u.y;
          }
        }
      });
      this.pings.push({ x: wx, y: wy, kind: 'move', life: 0.75, maxLife: 0.75 });
      this.fog.update(
        'player',
        this.units,
        this.drones,
        this.flares,
        this.lighting,
        true,
        this.weather,
        this.map.playerDeployZone
      );
      if (this.audioEnabled) combatAudio.playOrderClick('move');
      return;
    }

    // 3. Check if right-clicked a spotted enemy unit
    let clickedEnemy: Unit | null = null;
    if (!appendWaypoint) {
      for (const u of this.units) {
        if (
          u.team === 'enemy' &&
          u.posture !== 'dead' &&
          u.posture !== 'downed' &&
          !u.mountedInId &&
          isUnitSpottedByFog(u, 'player', this.fog, this.flares, this.units)
        ) {
          if (dist(wx, wy, u.x, u.y) < u.radius + 26) {
            clickedEnemy = u;
            break;
          }
        }
      }
    }

    // 4. Check if right-clicked a downed friendly soldier (rescue order!)
    let clickedWounded: Unit | null = null;
    if (!appendWaypoint) {
      for (const u of this.units) {
        if (u.team === 'player' && u.posture === 'downed') {
          if (dist(wx, wy, u.x, u.y) < 32) {
            clickedWounded = u;
            break;
          }
        }
      }
    }

    if (clickedWounded) {
      const medic = selected.find((u) => u.kind === 'medic') || selected.find((u) => !u.isVehicle);
      if (medic) {
        clickedWounded.rescuerId = medic.id;
        medic.moveTarget = { x: clickedWounded.x, y: clickedWounded.y };
        medic.waypoints = [];
        medic.calloutText = 'RESCUING!';
        medic.calloutTimer = 1.4;
        this.pings.push({ x: clickedWounded.x, y: clickedWounded.y, kind: 'rescue', life: 1, maxLife: 1 });
        if (this.audioEnabled) combatAudio.playOrderClick('move');
        return;
      }
    }

    if (clickedEnemy) {
      for (const u of selected) {
        if (u.routed) continue;
        u.pendingBoardVehicleId = null;
        u.pendingGarrisonBuildingId = null;
        u.repairTargetId = null;
        u.targetUnitId = clickedEnemy.id;
        u.preferredFacing = Math.atan2(clickedEnemy.y - u.y, clickedEnemy.x - u.x);
        u.holdPosition = false;
        u.waypoints = [];
        if (u.needsSetup && dist(u.x, u.y, clickedEnemy.x, clickedEnemy.y) <= u.weaponRange) {
          u.moveTarget = null;
          u.attackMoveTarget = null;
        } else {
          u.attackMoveTarget = { x: clickedEnemy.x, y: clickedEnemy.y };
          u.moveTarget = null;
        }
      }
      this.pings.push({ x: clickedEnemy.x, y: clickedEnemy.y, kind: 'attack', life: 0.9, maxLife: 0.9 });
      if (this.audioEnabled) combatAudio.playOrderClick('attack');
      return;
    }

    // 5. Formation + smart cover snap around clicked point (supports Shift+RMB waypoint queueing!)
    const occupied: Vec2[] = [];
    const threatHint = this.findNearestEnemyPos(wx, wy, 'player');

    selected.forEach((u, idx) => {
      if (u.routed) return;
      u.pendingBoardVehicleId = null;
      u.pendingGarrisonBuildingId = null;
      u.repairTargetId = null;
      u.holdPosition = false;
      let dest: Vec2 | null = null;
      if (!u.isVehicle) {
        dest = findBestCoverSlot({ x: wx, y: wy }, threatHint, this.queryCoversNear(wx, wy, 175), occupied, 88);
      }
      if (!dest) {
        const ring = Math.floor(idx / 6);
        const angle = ((idx % 6) / Math.min(6, selected.length)) * Math.PI * 2 + ring * 0.5;
        const spread = selected.length === 1 ? 0 : (u.isVehicle ? 44 : 24) + ring * 24;
        dest = {
          x: clamp(wx + Math.cos(angle) * spread, 70, WORLD_W - 70),
          y: clamp(wy + Math.sin(angle) * spread, 70, WORLD_H - 70),
        };
      }
      occupied.push(dest);

      if (appendWaypoint && (u.moveTarget || u.attackMoveTarget)) {
        if (u.waypoints.length < 6) {
          u.waypoints.push(dest);
        }
      } else {
        u.waypoints = [];
        u.preferredFacing = null;
        if (attackMove) {
          u.attackMoveTarget = dest;
          u.moveTarget = null;
        } else {
          u.moveTarget = dest;
          u.attackMoveTarget = null;
        }
      }
    });

    this.pings.push({
      x: wx,
      y: wy,
      kind: attackMove ? 'attack' : 'move',
      life: 0.85,
      maxLife: 0.85,
    });
    if (this.audioEnabled) combatAudio.playOrderClick(attackMove ? 'attack' : 'move');
  }

  public issueFormationDragOrder(startWorld: Vec2, endWorld: Vec2, appendWaypoint = false) {
    const selected = this.units.filter(
      (u) =>
        u.team === 'player' &&
        u.selected &&
        !u.isStructure &&
        !u.mountedInId &&
        !u.routed &&
        u.posture !== 'dead' &&
        u.posture !== 'downed'
    );
    if (selected.length === 0) return;

    const isDeploying = this.phase === 'deploying';
    if (
      isDeploying &&
      (!this.isInPlayerDeploymentZone(startWorld.x, startWorld.y) ||
        !this.isInPlayerDeploymentZone(endWorld.x, endWorld.y))
    ) {
      this.setAlert('Keep formation line inside Deployment Zone');
      return;
    }

    // Extract only the selected garrisoned units before forming up
    let formOutIdx = 0;
    for (const u of selected) {
      if (u.garrisonedInId) {
        this.evacuateUnitFromBuilding(u, { silent: formOutIdx > 0, exitIndex: formOutIdx });
        formOutIdx++;
      }
    }

    const { slots, facing } = computeFormationLineSlots(startWorld, endWorld, selected.length);
    const occupied: Vec2[] = [];

    selected.forEach((u, idx) => {
      const baseSlot = slots[Math.min(idx, slots.length - 1)];
      let dest: Vec2 = baseSlot;
      if (!u.isVehicle && selected.length > 1) {
        const threatPos = {
          x: baseSlot.x + Math.cos(facing) * 260,
          y: baseSlot.y + Math.sin(facing) * 260,
        };
        const snapped = findBestCoverSlot(baseSlot, threatPos, this.queryCoversNear(baseSlot.x, baseSlot.y, 130), occupied, 42);
        if (snapped && (!isDeploying || this.isInPlayerDeploymentZone(snapped.x, snapped.y))) {
          dest = snapped;
        }
      }
      occupied.push(dest);

      u.pendingBoardVehicleId = null;
      u.pendingGarrisonBuildingId = null;
      u.repairTargetId = null;
      u.forceFireTarget = null;
      u.holdPosition = false;
      u.preferredFacing = facing;

      if (isDeploying) {
        u.x = dest.x;
        u.y = dest.y;
        u.facing = facing;
        u.turretAngle = facing;
        u.moveTarget = null;
        u.attackMoveTarget = null;
        u.waypoints = [];
        u.setupProgress = 1;
        const unitById = this.getUnitById();
        for (const pid of u.passengerIds) {
          const pass = unitById.get(pid);
          if (pass) {
            pass.x = u.x;
            pass.y = u.y;
          }
        }
      } else if (appendWaypoint && (u.moveTarget || u.attackMoveTarget)) {
        if (u.waypoints.length < 6) u.waypoints.push(dest);
      } else {
        u.waypoints = [];
        u.moveTarget = dest;
        u.attackMoveTarget = null;
      }
    });

    if (isDeploying) {
      this.fog.update(
        'player',
        this.units,
        this.drones,
        this.flares,
        this.lighting,
        true,
        this.weather,
        this.map.playerDeployZone
      );
    }
    this.pings.push({
      x: (startWorld.x + endWorld.x) * 0.5,
      y: (startWorld.y + endWorld.y) * 0.5,
      kind: 'move',
      life: 0.9,
      maxLife: 0.9,
    });
    if (this.audioEnabled) combatAudio.playOrderClick('move');
  }

  public retreatSelected() {
    const selected = this.units.filter(
      (u) => u.team === 'player' && u.selected && !u.isStructure && !u.mountedInId && u.posture !== 'dead'
    );
    if (selected.length === 0) return;
    selected.forEach((u, i) => {
      if (u.garrisonedInId) this.evacuateUnitFromBuilding(u, { silent: true, exitIndex: i });
      u.pendingBoardVehicleId = null;
      u.pendingGarrisonBuildingId = null;
      u.moveTarget = {
        x: this.map.playerHq.x + 85 + (i % 4) * 20,
        y: this.map.playerHq.y - 85 - Math.floor(i / 4) * 20,
      };
      u.attackMoveTarget = null;
      u.targetUnitId = null;
      u.forceFireTarget = null;
      u.holdPosition = false;
      u.calloutText = 'FALL BACK!';
      u.calloutTimer = 1.2;
    });
    if (this.audioEnabled) combatAudio.playOrderClick('move');
  }

  public setAlert(msg: string) {
    this.alertBanner = msg;
    this.alertTimer = 3.2;
  }

  // ===== MAIN STEP LOOP =====

  public step(rawDt: number) {
    const dt = Math.min(rawDt, 0.05);
    if (
      this.phase === 'paused' ||
      this.phase === 'victory' ||
      this.phase === 'defeat' ||
      this.phase === 'army_setup'
    ) {
      return;
    }

    // Decay subtle trauma & alert pings even during deployment
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.2);
    this.updateParticles(dt);

    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) this.alertBanner = null;
    }

    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].life -= dt;
      if (this.pings[i].life <= 0) this.pings.splice(i, 1);
    }

    // In DEPLOYING or MAP EDITOR phase, combat & AI timers remain completely frozen!
    if (this.phase === 'deploying' || this.phase === 'map_editor') {
      return;
    }

    // Tactical Pause (timeScale === 0): freeze simulation completely while keeping UI pings/orders active!
    if (this.phase === 'playing' && this.timeScale === 0) {
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    const simDt = dt * (this.phase === 'playing' ? this.timeScale : 1);
    this.elapsedSec += simDt;

    for (const k of Object.keys(this.supportCooldowns) as SupportPowerId[]) {
      if (this.supportCooldowns[k] > 0) {
        this.supportCooldowns[k] = Math.max(0, this.supportCooldowns[k] - simDt);
      }
    }

    for (const c of this.covers) {
      if (c.windowFlash && c.windowFlash > 0) {
        c.windowFlash = Math.max(0, c.windowFlash - simDt * 8);
      }
    }

    // Update smoke clouds (Crosswind physically drifts smoke across the battlefield!)
    const windDriftX = this.weather === 'crosswind' ? 18 : 0;
    const windDriftY = this.weather === 'crosswind' ? 10 : 0;
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= simDt;
      if (windDriftX !== 0 || windDriftY !== 0) {
        s.x = clamp(s.x + windDriftX * simDt, 60, WORLD_W - 60);
        s.y = clamp(s.y + windDriftY * simDt, 60, WORLD_H - 60);
      }
      if (Math.random() < simDt * 7) {
        this.spawnParticle({
          kind: 'smoke',
          x: s.x + (Math.random() - 0.5) * s.radius * 1.1,
          y: s.y + (Math.random() - 0.5) * s.radius * 1.1,
          z: 8 + Math.random() * 16,
          vx: (Math.random() - 0.5) * 14 + windDriftX * 0.7,
          vy: (Math.random() - 0.5) * 14 + windDriftY * 0.7,
          vz: 10 + Math.random() * 14,
          size: 16 + Math.random() * 14,
          grow: 12,
          maxLife: 1.4 + Math.random() * 0.7,
          color: '#cfd5d1',
          alpha: 0.42,
        });
      }
      if (s.life <= 0) {
        this.smokes.splice(i, 1);
        this.markSceneMutated();
      }
    }

    // Update drifting Illumination Flares
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const fl = this.flares[i];
      fl.life -= simDt;
      fl.z = Math.max(18, (fl.life / fl.maxLife) * 185);
      if (Math.random() < simDt * 12) {
        this.spawnParticle({
          kind: 'spark',
          x: fl.x + (Math.random() - 0.5) * 8,
          y: fl.y + (Math.random() - 0.5) * 8,
          z: fl.z,
          vx: (Math.random() - 0.5) * 10,
          vy: (Math.random() - 0.5) * 10,
          vz: -12,
          size: 2.5,
          grow: -1,
          maxLife: 0.45,
          color: '#fef08a',
          alpha: 0.9,
        });
      }
      if (fl.life <= 0) this.flares.splice(i, 1);
    }

    // Update Fog of War at 10 Hz during gameplay
    if (this.phase === 'playing') {
      this.fogUpdateTimer -= simDt;
      if (this.fogUpdateTimer <= 0) {
        this.fogUpdateTimer = 0.1;
        this.fog.update('player', this.units, this.drones, this.flares, this.lighting, false, this.weather);
      }
    }

    // Defense-plan runtime: strongpoint state machine + contact tracking (1 Hz), CA tasks per tick
    if (this.defensePlan) {
      this.spUpdateTimer -= simDt;
      if (this.spUpdateTimer <= 0) {
        this.spUpdateTimer = 1;
        this.updateDefenseState();
      }
      this.caManager.update(this.buildCaView(), simDt, this.defensePlan, this.spStateMap());
    }

    this.rebuildUnitHash();
    this.updateMines(simDt);
    this.updateTelegraphs(simDt);
    this.updateAerialDrones(simDt);
    this.updateGroundUgvs(simDt);
    this.updateMgNests(simDt);
    this.updateUnits(simDt);
    this.rebuildUnitHash();
    this.updateProjectiles(simDt);
    this.updateSectors(simDt);

    // Keep the compute worker's cover/smoke snapshot immediately synchronized on scene changes
    // (and at 2 Hz while crosswind actively drifts smoke clouds).
    if (computeBridge.active) {
      this.sceneSyncTimer -= simDt;
      if (this.sceneSyncDirty) {
        this.sceneSyncDirty = false;
        this.sceneSyncTimer = 0.5;
        computeBridge.syncScene(this.covers, this.smokes, this.sceneVersion);
      } else if (this.weather === 'crosswind' && this.smokes.length > 0 && this.sceneSyncTimer <= 0) {
        this.sceneSyncTimer = 0.5;
        this.sceneVersion += 1;
        computeBridge.syncScene(this.covers, this.smokes, this.sceneVersion);
      }
    }

    if (this.phase === 'playing') {
      this.updateEnemyCommander(simDt);
      this.checkWinLoss();
      this.aarSampleTimer += simDt;
      if (this.aarSampleTimer >= 5) {
        this.aarSampleTimer = 0;
        this.syncStats();
        this.recordAarSample();
      }
    } else if (this.phase === 'title') {
      this.updateAmbientDemo(simDt);
    }

    this.syncStats();
  }

  private updateMines(dt: number) {
    if (this.mines.length === 0) return;

    const sappers = this.units.filter(
      (u) => u.isSapper && u.posture !== 'dead' && u.posture !== 'downed' && !u.mountedInId
    );

    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (m.triggered) {
        this.mines.splice(i, 1);
        continue;
      }
      if (m.armTimer > 0) {
        m.armTimer = Math.max(0, m.armTimer - dt);
        continue;
      }

      // 1. Sapper passive mine detection (135m) and disarming (28m)
      let disarmed = false;
      for (const sap of sappers) {
        if (sap.team === m.team) continue;
        const d = dist(sap.x, sap.y, m.x, m.y);
        if (d <= 135) {
          if (sap.team === 'player' && !m.detectedByPlayer) {
            m.detectedByPlayer = true;
            sap.calloutText = 'MINE SPOTTED!';
            sap.calloutTimer = 1.4;
          } else if (sap.team === 'enemy') {
            m.detectedByEnemy = true;
          }
        }
        if (d <= 28) {
          m.triggered = true;
          disarmed = true;
          sap.calloutText = 'MINE CLEARED';
          sap.calloutTimer = 1.4;
          this.pings.push({ x: m.x, y: m.y, kind: 'repair', life: 0.85, maxLife: 0.85 });
          if (sap.team === 'player') {
            this.stats.minesCleared += 1;
            this.logBattleEvent('mine', `Sapper disarmed ${m.kind === 'at_mine' ? 'AT' : 'AP'} mine`, 'player');
            if (this.audioEnabled) combatAudio.playRepairClick();
          }
          break;
        }
      }
      if (disarmed) {
        this.mines.splice(i, 1);
        continue;
      }

      // 2. Proximity detonation against hostile units (AT mines -> vehicles, AP mines -> infantry)
      for (const u of this.units) {
        if (
          u.team === m.team ||
          u.isStructure ||
          u.posture === 'dead' ||
          u.posture === 'downed' ||
          u.mountedInId ||
          u.garrisonedInId
        ) {
          continue;
        }
        if (m.kind === 'at_mine' && !u.isVehicle) continue;
        if (m.kind === 'ap_mine' && u.isVehicle) continue;
        // Sappers never accidentally trigger mines they are walking up to disarm
        if (u.isSapper) continue;

        if (dist(u.x, u.y, m.x, m.y) <= m.radius + u.radius * 0.65) {
          m.triggered = true;
          this.stats.minesTriggered += 1;
          if (m.kind === 'at_mine') {
            u.tracksDamaged = true;
            u.calloutText = 'TRACKED BY MINE!';
            u.calloutTimer = 2.0;
            this.detonateExplosion(m.x, m.y, 58, 210, 2.4, 75, m.team, true);
            this.logBattleEvent(
              'mine',
              `${u.team === 'player' ? 'Friendly' : 'Hostile'} ${UNIT_BLUEPRINTS[u.kind].name} struck AT mine (TRACKED)`,
              u.team
            );
            if (this.audioEnabled) {
              combatAudio.playMineBlast();
              if (u.team === 'player') combatAudio.playRadioCue('alert');
            }
          } else {
            u.morale = Math.max(0, u.morale - 28);
            this.detonateExplosion(m.x, m.y, 46, 82, 0.35, 72, m.team, false);
            this.logBattleEvent(
              'mine',
              `${u.team === 'player' ? 'Friendly' : 'Hostile'} infantry triggered AP mine`,
              u.team
            );
            if (this.audioEnabled) combatAudio.playMineBlast();
          }
          this.mines.splice(i, 1);
          break;
        }
      }
    }
  }

  private updateAmbientDemo(dt: number) {
    // Only on the Title Screen background: keep a lively skirmish looping near center of 6400x6400 theater
    this.enemyAiTimer -= dt;
    if (this.enemyAiTimer <= 0) {
      this.enemyAiTimer = 6.0;
      const pCount = this.getTeamCombatCount('player');
      const eCount = this.getTeamCombatCount('enemy');
      if (pCount < 8) {
        const sq = this.spawnSquad('player', ['rifleman', 'grenadier', 'medic'], 2920, 3480, false);
        sq.forEach((u) => (u.attackMoveTarget = { x: 3200, y: 3200 }));
      }
      if (eCount < 8) {
        const sq = this.spawnSquad('enemy', ['rifleman', 'grenadier', 'medic'], 3480, 2920, false);
        sq.forEach((u) => (u.attackMoveTarget = { x: 3200, y: 3200 }));
      }
      if (Math.random() < 0.35) {
        this.telegraphs.push({
          id: `demo_art_${this.nextId++}`,
          team: Math.random() < 0.5 ? 'player' : 'enemy',
          kind: 'artillery',
          x: 3060 + Math.random() * 280,
          y: 3060 + Math.random() * 280,
          radius: 95,
          delay: 1.2,
          maxDelay: 1.2,
          shellsRemaining: 3,
          salvoInterval: 0.4,
        });
      }
    }
  }

  private updateTelegraphs(dt: number) {
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const tel = this.telegraphs[i];
      tel.delay -= dt;
      if (tel.delay <= 0 && tel.shellsRemaining > 0) {
        const totalForCreeping = (tel.totalStages ?? 4) * 3;
        const firedSoFar =
          tel.kind === 'creeping_barrage' ? totalForCreeping - tel.shellsRemaining : 0;
        const stageIdx =
          tel.kind === 'creeping_barrage'
            ? clamp(Math.floor(firedSoFar / 3), 0, Math.max(1, (tel.totalStages ?? 4) - 1))
            : 0;
        if (tel.kind === 'creeping_barrage') {
          tel.stageIndex = stageIdx;
        }
        tel.shellsRemaining--;
        tel.delay = tel.salvoInterval;

        const stageT =
          tel.kind === 'creeping_barrage' && tel.totalStages && tel.totalStages > 1
            ? stageIdx / (tel.totalStages - 1)
            : 0;
        const cx =
          tel.kind === 'creeping_barrage' && tel.endX !== undefined
            ? lerp(tel.x, tel.endX, stageT)
            : tel.x;
        const cy =
          tel.kind === 'creeping_barrage' && tel.endY !== undefined
            ? lerp(tel.y, tel.endY, stageT)
            : tel.y;

        const angle = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * tel.radius * 0.85;
        const ix = clamp(cx + Math.cos(angle) * r, 80, WORLD_W - 80);
        const iy = clamp(cy + Math.sin(angle) * r, 80, WORLD_H - 80);

        if (tel.kind === 'smoke_screen') {
          this.smokes.push({
            id: `smk_${this.nextId++}`,
            x: ix,
            y: iy,
            radius: 78,
            life: 14,
            maxLife: 14,
          });
          this.markSceneMutated();
          this.spawnBurst(ix, iy, 14, 'smoke', 14);
        } else if (tel.kind === 'artillery_cluster') {
          // Carrier shell bursts overhead and scatters 5 rapid DPICM submunitions!
          this.spawnBurst(ix, iy, 95, 'fire', 5);
          this.spawnBurst(ix, iy, 95, 'smoke', 5);
          for (let b = 0; b < 5; b++) {
            const ba = Math.random() * Math.PI * 2;
            const br = 12 + Math.random() * 68;
            const bx = clamp(ix + Math.cos(ba) * br, 80, WORLD_W - 80);
            const by = clamp(iy + Math.sin(ba) * br, 80, WORLD_H - 80);
            const flight = 0.24 + Math.random() * 0.22;
            this.projectiles.push({
              id: `clu_${this.nextId++}`,
              team: tel.team,
              kind: 'drop_grenade',
              x: ix,
              y: iy,
              z: 95,
              startX: ix,
              startY: iy,
              targetX: bx,
              targetY: by,
              vx: 0,
              vy: 0,
              vz: 0,
              speed: 320,
              damage: 78,
              splashRadius: 48,
              antiArmor: 1.25,
              suppressionPower: 62,
              life: flight,
              maxLife: flight,
              progress: 0,
              sourceId: tel.id,
              arcHeight: 95,
              ignoreCoverFraction: 0.35,
            });
          }
        } else if (tel.kind === 'artillery_airburst') {
          this.projectiles.push({
            id: `ab_${this.nextId++}`,
            team: tel.team,
            kind: 'mortar',
            x: ix - 55,
            y: iy - 55,
            z: 240,
            startX: ix - 55,
            startY: iy - 55,
            targetX: ix,
            targetY: iy,
            vx: 0,
            vy: 0,
            vz: 0,
            speed: 500,
            damage: 132,
            splashRadius: 84,
            antiArmor: 0.72,
            suppressionPower: 92,
            life: 0.4,
            maxLife: 0.4,
            progress: 0,
            sourceId: tel.id,
            arcHeight: 240,
            airburst: true,
            ignoreCoverFraction: 0.62,
          });
        } else {
          this.projectiles.push({
            id: `sh_${this.nextId++}`,
            team: tel.team,
            kind: 'mortar',
            x: ix - 55,
            y: iy - 55,
            z: 240,
            startX: ix - 55,
            startY: iy - 55,
            targetX: ix,
            targetY: iy,
            vx: 0,
            vy: 0,
            vz: 0,
            speed: 480,
            damage: tel.kind === 'creeping_barrage' ? 138 : 148,
            splashRadius: 74,
            antiArmor: 1.5,
            suppressionPower: 82,
            life: 0.42,
            maxLife: 0.42,
            progress: 0,
            sourceId: tel.id,
            arcHeight: 240,
          });
        }
      }
      if (tel.shellsRemaining <= 0) {
        this.telegraphs.splice(i, 1);
      }
    }
  }

  private updateAerialDrones(dt: number) {
    const jammers = this.units.filter(
      (u) => u.isEwJammer && u.posture !== 'dead' && u.posture !== 'downed' && !u.mountedInId
    );

    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      d.life -= dt;
      if (d.life <= 0 || d.exploded) {
        this.drones.splice(i, 1);
        continue;
      }

      // 1. Electronic Warfare (EW) Jamming check (Fiber-Optic FPV is 100% IMMUNE!)
      if (!d.jamImmune) {
        let jammedBy: Unit | null = null;
        for (const jm of jammers) {
          if (jm.team === d.team) continue;
          if (dist(d.x, d.y, jm.x, jm.y) <= jm.jamRadius) {
            jammedBy = jm;
            break;
          }
        }
        if (jammedBy) {
          jammedBy.jammingActiveTimer = 0.65;
          d.jamExposure += dt * 0.78;
          if (Math.random() < dt * 10) {
            this.spawnParticle({
              kind: 'ew',
              x: d.x,
              y: d.y,
              z: d.z,
              vx: (Math.random() - 0.5) * 30,
              vy: (Math.random() - 0.5) * 30,
              vz: -20,
              size: 4,
              grow: -2,
              maxLife: 0.3,
              color: '#38bdf8',
              alpha: 0.9,
            });
          }
          if (d.jamExposure >= 1) {
            d.exploded = true;
            this.spawnBurst(d.x, d.y, d.z * 0.4, 'spark', 12);
            this.spawnBurst(d.x, d.y, 12, 'smoke', 7);
            if (d.team === 'enemy') {
              this.stats.dronesIntercepted += 1;
              this.setAlert('Hostile Drone downed by EW Jammer!');
            } else {
              this.setAlert('Friendly Wireless Drone jammed! Use Fiber-Optic FPV');
            }
            if (this.audioEnabled) combatAudio.playEwJam();
            this.drones.splice(i, 1);
            continue;
          }
        } else {
          d.jamExposure = Math.max(0, d.jamExposure - dt * 0.35);
        }
      }

      // 2. Anti-Drone Net corridor interception (catches aerial strike/bomber drones along the entire stretched corridor!)
      if (d.droneType !== 'recon') {
        const caughtByNet = this.queryCoversNear(d.x, d.y, 24).find(
          (c) =>
            c.kind === 'drone_net' &&
            c.hp > 0 &&
            !c.destroyed &&
            c.ownerTeam !== d.team &&
            distanceToCover(d.x, d.y, c).dist < 14
        );
        if (caughtByNet) {
          caughtByNet.hp -= 85;
          if (caughtByNet.hp <= 0) {
            caughtByNet.hp = 0;
            caughtByNet.destroyed = true;
          }
          d.exploded = true;
          this.spawnBurst(d.x, d.y, 26, 'spark', 14);
          this.spawnBurst(d.x, d.y, 26, 'smoke', 8);
          if (this.audioEnabled) combatAudio.playExplosion(false);
          if (d.team === 'enemy') this.stats.dronesIntercepted += 1;
          this.setAlert('Drone intercepted by Anti-Drone Net!');
          this.drones.splice(i, 1);
          continue;
        }
      }

      // 3. Drone-specific flight & combat behaviors
      if (d.droneType === 'recon') {
        const dToCenter = dist(d.x, d.y, d.targetX, d.targetY);
        if (dToCenter > 70) {
          const dx = d.targetX - d.x;
          const dy = d.targetY - d.y;
          d.x += (dx / dToCenter) * d.speed * dt;
          d.y += (dy / dToCenter) * d.speed * dt;
        } else {
          // Orbit gently over target zone
          d.orbitAngle += dt * 1.15;
          const ox = d.targetX + Math.cos(d.orbitAngle) * 58;
          const oy = d.targetY + Math.sin(d.orbitAngle) * 58;
          d.x += (ox - d.x) * clamp(dt * 3, 0, 1);
          d.y += (oy - d.y) * clamp(dt * 3, 0, 1);
        }
        d.z = 74 + Math.sin(this.elapsedSec * 5) * 3;

        // Tag hostile units inside Recon spot radius for Mortar/Artillery bonus!
        for (const u of this.units) {
          if (u.team === d.team || u.posture === 'dead') continue;
          if (dist(d.x, d.y, u.x, u.y) <= d.spotRadius) {
            u.reconMarkedTimer = Math.max(u.reconMarkedTimer, 2.8);
          }
        }
        continue;
      }

      if (d.droneType === 'grenade_dropper') {
        d.dropCooldown = Math.max(0, d.dropCooldown - dt);
        // Find nearby enemy (prioritizing entrenched/covered infantry!)
        let target: Unit | null = null;
        let bestScore = -Infinity;
        for (const u of this.units) {
          if (u.team === d.team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
          const dd = dist(u.x, u.y, d.targetX, d.targetY);
          if (dd > 180) continue;
          const score = (!u.isVehicle ? 130 : 75) + u.coverBonus * 90 - dd;
          if (score > bestScore) {
            bestScore = score;
            target = u;
          }
        }
        const tx = target ? target.x : d.targetX;
        const ty = target ? target.y : d.targetY;
        const dd = dist(d.x, d.y, tx, ty);
        if (dd > 14) {
          d.x += ((tx - d.x) / dd) * d.speed * dt;
          d.y += ((ty - d.y) / dd) * d.speed * dt;
        }
        d.z = 60 + Math.sin(this.elapsedSec * 9) * 2.5;

        if (dd <= 26 && d.dropCooldown <= 0 && d.grenadesRemaining > 0) {
          d.grenadesRemaining -= 1;
          d.dropCooldown = 1.45;
          this.projectiles.push({
            id: `drp_${this.nextId++}`,
            team: d.team,
            kind: 'drop_grenade',
            x: d.x,
            y: d.y,
            z: d.z,
            startX: d.x,
            startY: d.y,
            targetX: tx + (Math.random() - 0.5) * 10,
            targetY: ty + (Math.random() - 0.5) * 10,
            vx: 0,
            vy: 0,
            vz: 0,
            speed: 140,
            damage: 86,
            splashRadius: 50,
            antiArmor: 0.75,
            suppressionPower: 60,
            life: 0.45,
            maxLife: 0.45,
            progress: 0,
            sourceId: d.id,
            arcHeight: d.z,
          });
          if (d.grenadesRemaining <= 0) {
            d.life = Math.min(d.life, 0.9);
          }
        }
        continue;
      }

      // Standard FPV & Fiber-Optic FPV kamikaze dive
      let target: Unit | null = null;
      if (d.targetUnitId) {
        const dTarget = this.getUnitById().get(d.targetUnitId);
        target = dTarget && dTarget.posture !== 'dead' && dTarget.posture !== 'downed' && !dTarget.mountedInId ? dTarget : null;
      }
      if (!target) {
        let bestScore = -Infinity;
        for (const u of this.units) {
          if (u.team === d.team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
          const dd = dist(u.x, u.y, d.targetX, d.targetY);
          if (dd > 195) continue;
          const val = (u.isVehicle ? 190 : 90) - dd;
          if (val > bestScore) {
            bestScore = val;
            target = u;
          }
        }
        if (target) d.targetUnitId = target.id;
      }

      const tx = target ? target.x : d.targetX;
      const ty = target ? target.y : d.targetY;
      const distToTarget = dist(d.x, d.y, tx, ty);
      const dx = tx - d.x;
      const dy = ty - d.y;
      const len = Math.hypot(dx, dy) || 1;

      d.x += (dx / len) * d.speed * dt;
      d.y += (dy / len) * d.speed * dt;
      d.z = distToTarget < 110 ? Math.max(4, (distToTarget / 110) * 54) : 54 + Math.sin(this.elapsedSec * 14) * 3;

      // APS Hard-Kill interception against incoming FPV & Fiber-Optic strike drones!
      const apsDefender = this.unitHash
        .queryRect(d.x - 48, d.y - 48, d.x + 48, d.y + 48, this.targetScanScratch)
        .find(
          (u) =>
            u.team !== d.team &&
            u.isVehicle &&
            u.posture !== 'dead' &&
            u.apsCharges > 0 &&
            u.apsCooldown <= 0 &&
            dist(u.x, u.y, d.x, d.y) <= 44
        );
      if (apsDefender) {
        apsDefender.apsCharges -= 1;
        apsDefender.apsCooldown = 5.5;
        apsDefender.apsFlashTimer = 0.5;
        apsDefender.calloutText = 'APS INTERCEPT!';
        apsDefender.calloutTimer = 1.4;
        d.exploded = true;
        this.spawnBurst(d.x, d.y, Math.max(12, d.z), 'aps', 10);
        this.spawnBurst(d.x, d.y, Math.max(12, d.z), 'spark', 8);
        this.stats.apsIntercepts += 1;
        if (d.team === 'enemy') this.stats.dronesIntercepted += 1;
        this.logBattleEvent(
          'aps',
          `${apsDefender.team === 'player' ? 'Friendly' : 'Hostile'} ${UNIT_BLUEPRINTS[apsDefender.kind].name} APS shot down ${d.droneType === 'fiber_optic' ? 'Fiber-Optic' : 'FPV'} drone`,
          apsDefender.team
        );
        if (this.audioEnabled) combatAudio.playApsIntercept();
        this.drones.splice(i, 1);
        continue;
      }

      if (distToTarget < 16) {
        d.exploded = true;
        this.detonateExplosion(d.x, d.y, 64, d.droneType === 'fiber_optic' ? 195 : 175, 2.3, 68, d.team, true);
        this.drones.splice(i, 1);
      }
    }
  }

  private updateGroundUgvs(dt: number) {
    for (let i = this.ugvs.length - 1; i >= 0; i--) {
      const g = this.ugvs[i];
      g.life -= dt;
      if (g.life <= 0 || g.hp <= 0 || g.exploded) {
        if (!g.exploded && g.hp <= 0) {
          this.detonateExplosion(g.x, g.y, 70, 140, 1.8, 55, g.team, true);
        }
        this.ugvs.splice(i, 1);
        continue;
      }

      // Ground UGV ignores EW jammers AND rolls right underneath Anti-Drone Nets!
      let target: Unit | null = null;
      if (g.targetUnitId) {
        const gTarget = this.getUnitById().get(g.targetUnitId);
        target = gTarget && gTarget.posture !== 'dead' && gTarget.posture !== 'downed' && !gTarget.mountedInId ? gTarget : null;
      }
      if (!target) {
        let bestScore = -Infinity;
        for (const u of this.units) {
          if (u.team === g.team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
          const dd = dist(u.x, u.y, g.targetX, g.targetY);
          if (dd > 180) continue;
          const val = (u.isVehicle || u.isStructure ? 200 : 100) - dd;
          if (val > bestScore) {
            bestScore = val;
            target = u;
          }
        }
        if (target) g.targetUnitId = target.id;
      }

      const tx = target ? target.x : g.targetX;
      const ty = target ? target.y : g.targetY;
      const d = dist(g.x, g.y, tx, ty);
      const dx = tx - g.x;
      const dy = ty - g.y;
      const len = Math.hypot(dx, dy) || 1;
      g.facing = angleLerp(g.facing, Math.atan2(dy, dx), clamp(dt * 8, 0, 1));
      g.x = clamp(g.x + (dx / len) * g.speed * dt, 65, WORLD_W - 65);
      g.y = clamp(g.y + (dy / len) * g.speed * dt, 65, WORLD_H - 65);

      if (Math.random() < dt * 8) {
        this.spawnParticle({
          kind: 'dirt',
          x: g.x,
          y: g.y,
          z: 2,
          vx: (Math.random() - 0.5) * 12,
          vy: (Math.random() - 0.5) * 12,
          vz: 8,
          size: 3.5,
          grow: 2,
          maxLife: 0.35,
          color: '#7d7261',
          alpha: 0.45,
        });
      }

      // Detonate heavy demolition charge on arrival or proximity to target/enemy building
      const nearEnemyBldg = this.queryCoversNear(g.x, g.y, 72).find(
        (c) =>
          c.kind === 'building' &&
          !c.destroyed &&
          c.garrisonTeam &&
          c.garrisonTeam !== g.team &&
          dist(g.x, g.y, c.x, c.y) <= c.radius + 18
      );
      if (d <= (target ? target.radius + 14 : 18) || nearEnemyBldg) {
        g.exploded = true;
        this.detonateExplosion(g.x, g.y, 84, 240, 2.5, 85, g.team, true);
        this.ugvs.splice(i, 1);
      }
    }
  }

  private updateMgNests(dt: number) {
    for (const c of this.covers) {
      if (c.kind !== 'mg_nest' || c.hp <= 0 || !c.ownerTeam) continue;
      c.fireCooldown = Math.max(0, (c.fireCooldown ?? 0) - dt);
      if (c.fireCooldown > 0) continue;

      let target: Unit | null = null;
      let bestD = 275;
      const nestCandidates = this.unitHash.queryRect(
        c.x - 280,
        c.y - 280,
        c.x + 280,
        c.y + 280,
        this.targetScanScratch
      );
      for (const u of nestCandidates) {
        if (u.team === c.ownerTeam || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
        const d = dist(c.x, c.y, u.x, u.y);
        if (d < bestD && !isSightBlockedBySmoke(c, u, this.smokes)) {
          bestD = d;
          target = u;
        }
      }
      if (target) {
        c.facing = Math.atan2(target.y - c.y, target.x - c.x);
        c.fireCooldown = 0.22;
        this.fireProjectileFrom(
          c.ownerTeam,
          c.id,
          c.x,
          c.y,
          target.x + (Math.random() - 0.5) * 14,
          target.y + (Math.random() - 0.5) * 14,
          'bullet',
          11,
          0.18,
          20,
          0
        );
      }
    }
  }

  private updateUnits(dt: number) {
    this.ensureUnitHash();
    const vehicles = this.vehiclesScratch;
    vehicles.length = 0;
    for (const u of this.units) {
      if (u.isVehicle && u.posture !== 'dead' && u.hp > 0) vehicles.push(u);
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      u.hitFlash = Math.max(0, u.hitFlash - dt * 5);
      u.muzzleFlash = Math.max(0, u.muzzleFlash - dt * 14);
      u.recoil = Math.max(0, u.recoil - dt * 8);
      u.revealTimer = Math.max(0, u.revealTimer - dt);
      u.reconMarkedTimer = Math.max(0, u.reconMarkedTimer - dt);
      u.jammingActiveTimer = Math.max(0, u.jammingActiveTimer - dt);
      u.resupplyCooldown = Math.max(0, u.resupplyCooldown - dt);
      u.stealthBrokenTimer = Math.max(0, u.stealthBrokenTimer - dt);
      u.apsCooldown = Math.max(0, u.apsCooldown - dt);
      u.apsFlashTimer = Math.max(0, u.apsFlashTimer - dt);
      u.repairTickTimer = Math.max(0, u.repairTickTimer - dt);
      u.antiAirCooldown = Math.max(0, (u.antiAirCooldown ?? 0) - dt);
      u.laserTargetId = null;
      u.isRepairing = false;
      if (u.calloutTimer > 0) {
        u.calloutTimer -= dt;
        if (u.calloutTimer <= 0) u.calloutText = null;
      }

      if (u.posture === 'dead') {
        u.koTimer -= dt;
        if (u.koTimer <= 0) {
          this.units.splice(i, 1);
          this.markUnitsMutated();
        }
        continue;
      }

      if (u.posture === 'downed') {
        u.vx = 0;
        u.vy = 0;
        u.bleedoutTimer -= dt;
        if (u.rescuerId) {
          const r = this.getUnitById().get(u.rescuerId);
          if (!r || r.posture === 'dead' || r.posture === 'downed') {
            u.rescuerId = null;
          }
        }
        if (u.bleedoutTimer <= 0) {
          this.killUnitPermanently(u);
        }
        continue;
      }

      // Mounted passengers stay synced to their vehicle and fire through firing ports!
      if (u.mountedInId) {
        const hostFound = this.getUnitById().get(u.mountedInId);
        const host = hostFound && hostFound.posture !== 'dead' ? hostFound : undefined;
        if (!host) {
          u.mountedInId = null;
          u.posture = 'crouching';
          continue;
        }
        u.x = host.x;
        u.y = host.y;
        u.vx = host.vx;
        u.vy = host.vy;
        u.suppression = Math.max(0, u.suppression - 24 * dt);
        u.morale = Math.min(100, u.morale + 14 * dt);
        u.routed = false;
        u.fireCooldown = Math.max(0, u.fireCooldown - dt);

        const slotIndex = host.passengerIds.indexOf(u.id);
        if (slotIndex >= 0 && slotIndex < host.firingPortSlots) {
          const threat = this.acquireTarget(u);
          if (threat) {
            const dToThreat = dist(u.x, u.y, threat.x, threat.y);
            if (
              dToThreat <= u.weaponRange * 0.95 &&
              dToThreat >= u.minRange &&
              !isSightBlockedBySmoke(u, threat, this.smokes)
            ) {
              this.tryFireUnitWeapon(u, threat, host.x + (slotIndex - 1) * 7, host.y - 4);
              if (u.muzzleFlash > 0.8) host.muzzleFlash = Math.max(host.muzzleFlash, 0.75);
            }
          }
        }
        continue;
      }

      // Garrisoned infantry stay protected inside intact building and fire from windows!
      if (u.garrisonedInId) {
        const bFound = this.getCoverById().get(u.garrisonedInId);
        const b = bFound && !bFound.destroyed && bFound.hp > 0 ? bFound : undefined;
        if (!b) {
          u.garrisonedInId = null;
          u.garrisonVisionBonus = 0;
          u.garrisonRangeBonus = 0;
          u.inClinicAura = false;
          u.posture = 'crouching';
          continue;
        }
        u.x = b.x;
        u.y = b.y;
        u.vx = 0;
        u.vy = 0;
        u.coverId = b.id;
        u.coverBonus =
          b.kind === 'pillbox'
            ? 0.88
            : b.kind === 'dugout'
              ? 0.84
              : getEffectiveBuildingCover(b);
        const traitsActive = areBuildingTraitsActive(b);
        u.garrisonVisionBonus = traitsActive ? (b.visionBonus ?? 0) : 0;
        u.garrisonRangeBonus = traitsActive ? (b.rangeBonus ?? 0) : 0;
        u.inMarsh = false;
        u.inClinicAura = !!(traitsActive && b.healAura);
        u.flanked = false;
        u.posture = 'garrisoned';
        u.suppression = Math.max(0, u.suppression - (u.inClinicAura ? 32 : 24) * dt);
        u.morale = Math.min(100, u.morale + (u.inClinicAura ? 20 : 12) * dt);
        if (u.inClinicAura && u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + 4.5 * dt);
        }
        u.routed = false;
        u.fireCooldown = Math.max(0, u.fireCooldown - dt);
        u.setupProgress = 1;

        const garrRange = u.weaponRange * (1.08 + (u.garrisonRangeBonus ?? 0));

        const forcePt = u.forceFireTarget;
        if (forcePt) {
          const dToForce = dist(u.x, u.y, forcePt.x, forcePt.y);
          u.facing = Math.atan2(forcePt.y - u.y, forcePt.x - u.x);
          if (dToForce <= garrRange && dToForce >= u.minRange) {
            const fired = this.tryFireAtPoint(u, forcePt, b.x, b.y);
            if (fired) b.windowFlash = 1;
          }
          continue;
        }

        const threat = this.acquireTarget(u);
        if (threat) {
          const dToThreat = dist(u.x, u.y, threat.x, threat.y);
          u.facing = Math.atan2(threat.y - u.y, threat.x - u.x);
          if (
            dToThreat <= garrRange &&
            dToThreat >= u.minRange &&
            !isSightBlockedBySmoke(u, threat, this.smokes)
          ) {
            const fired = this.tryFireUnitWeapon(u, threat, b.x, b.y);
            if (fired) b.windowFlash = 1;
          }
        }
        continue;
      }

      // Engine-damaged vehicle smoke puffs
      if (u.isVehicle && u.engineDamaged && Math.random() < dt * 5) {
        this.spawnParticle({
          kind: 'smoke',
          x: u.x,
          y: u.y,
          z: 14,
          vx: (Math.random() - 0.5) * 10,
          vy: (Math.random() - 0.5) * 10,
          vz: 16,
          size: 7,
          grow: 6,
          maxLife: 0.9,
          color: '#323436',
          alpha: 0.65,
        });
      }

      // Ammo Resupply Truck logistics
      if (u.isAmmoResupplier) {
        this.updateAmmoResupplyTruck(u, dt);
      }

      // Update live Forest Concealment, Marsh Bogging, Clinic Aura & Elevation Hill/Ridge tier
      u.garrisonVisionBonus = 0;
      u.garrisonRangeBonus = 0;
      u.inForest = isPointInForest(u.x, u.y, this.map.forests);
      u.inMarsh = !isPointOnRoad(u.x, u.y, this.map.roads) && isPointInMarsh(u.x, u.y, this.marshes);
      u.elevationTier = getElevationTierAt(u.x, u.y, this.map.hills);
      if (!u.isVehicle && !u.isStructure) {
        const nearClinic = this.queryCoversNear(u.x, u.y, 110).some(
          (c) =>
            c.kind === 'building' &&
            c.healAura &&
            areBuildingTraitsActive(c) &&
            dist(u.x, u.y, c.x, c.y) <= 105
        );
        u.inClinicAura = nearClinic;
        if (nearClinic) {
          u.morale = Math.min(100, u.morale + 6 * dt);
          if (u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + 2.5 * dt);
          }
        }
      } else {
        u.inClinicAura = false;
      }

      const supDecay = (u.coverBonus > 0.4 ? 19 : 11) * dt;
      u.suppression = Math.max(0, u.suppression - supDecay);
      u.fireCooldown = Math.max(0, u.fireCooldown - dt);
      u.grenadeCooldown = Math.max(0, u.grenadeCooldown - dt);
      u.smokeCooldown = Math.max(0, u.smokeCooldown - dt);

      const threat = this.acquireTarget(u);
      const threatPos = threat ? { x: threat.x, y: threat.y } : null;

      const coverEval = evaluateUnitCover(u, threatPos, this.queryCoversNear(u.x, u.y, 72), vehicles);
      u.coverId = coverEval.coverId;
      u.coverBonus = coverEval.protection;
      u.flanked = coverEval.flanked;

      // Dynamic Camouflage & Forest/Hedgerow Concealment Stealth
      const bp = UNIT_BLUEPRINTS[u.kind];
      const isMovingFast = Math.hypot(u.vx, u.vy) > 16;
      const nearHedgerow =
        !u.isVehicle &&
        !u.isStructure &&
        this.queryCoversNear(u.x, u.y, 32).some(
          (c) => c.kind === 'hedgerow' && !c.destroyed && c.hp > 0 && distanceToCover(u.x, u.y, c).dist < 24
        );
      if (bp.baseStealth > 0) {
        const nearTree =
          u.inForest ||
          nearHedgerow ||
          this.queryCoversNear(u.x, u.y, 44).some(
            (c) => (c.kind === 'tree' || c.kind === 'trench') && c.hp > 0 && dist(u.x, u.y, c.x, c.y) < 38
          );
        const camoBonus =
          (u.coverBonus >= 0.35 || nearTree || u.posture === 'prone' ? 0.16 : 0) - (isMovingFast ? 0.3 : 0);
        u.stealthLevel = clamp(bp.baseStealth + camoBonus, 0.12, 0.94);
      } else if (!u.isVehicle && !u.isStructure && (u.inForest || nearHedgerow)) {
        // Real forest & hedgerow infantry concealment (~55% spotting distance reduction until firing)
        u.stealthLevel = isMovingFast ? 0.46 : u.inForest ? 0.64 : 0.56;
      } else {
        u.stealthLevel = 0;
      }

      // Forward Observer continuous Laser Designation (marks targets for high-precision Mortar/Artillery!)
      if (u.kind === 'observer' && !u.routed) {
        let bestMark: Unit | null = null;
        let bestMarkScore = -Infinity;
        const obsCandidates = this.unitHash.queryRect(
          u.x - 380,
          u.y - 380,
          u.x + 380,
          u.y + 380,
          this.targetScanScratch
        );
        const coverHash = this.getCoverHash();
        for (const other of obsCandidates) {
          if (other.team === u.team || other.posture === 'dead' || other.posture === 'downed' || other.mountedInId) {
            continue;
          }
          const d = dist(u.x, u.y, other.x, other.y);
          if (d > 380) continue;
          if (!hasLineOfSight(u, other, coverHash, this.smokes)) continue;
          const sc = (other.isVehicle ? 140 : other.needsSetup ? 105 : 60) - d;
          if (sc > bestMarkScore) {
            bestMarkScore = sc;
            bestMark = other;
          }
        }
        if (bestMark) {
          u.laserTargetId = bestMark.id;
          bestMark.reconMarkedTimer = Math.max(bestMark.reconMarkedTimer, 3.2);
          if (Math.hypot(u.vx, u.vy) < 10) {
            u.facing = angleLerp(u.facing, Math.atan2(bestMark.y - u.y, bestMark.x - u.x), clamp(dt * 8, 0, 1));
          }
        }
      }

      // Rebel Drone-Hunter Active Anti-Drone Flak Interception!
      if (u.kind === 'drone_hunter' && !u.routed && u.antiAirCooldown <= 0) {
        let nearestDrone: AerialDrone | null = null;
        let bestDroneD = 275;
        for (const dr of this.drones) {
          if (dr.team === u.team || dr.exploded) continue;
          const dd = dist(u.x, u.y, dr.x, dr.y);
          if (dd < bestDroneD) {
            bestDroneD = dd;
            nearestDrone = dr;
          }
        }
        if (nearestDrone) {
          u.antiAirCooldown = 0.85;
          u.muzzleFlash = 1;
          u.facing = Math.atan2(nearestDrone.y - u.y, nearestDrone.x - u.x);
          nearestDrone.hp -= 22;
          this.spawnBurst(nearestDrone.x, nearestDrone.y, nearestDrone.z, 'spark', 6);
          if (this.audioEnabled) combatAudio.playRifle();
          if (nearestDrone.hp <= 0) {
            nearestDrone.exploded = true;
            this.spawnBurst(nearestDrone.x, nearestDrone.y, nearestDrone.z, 'fire', 8);
            this.spawnBurst(nearestDrone.x, nearestDrone.y, nearestDrone.z, 'smoke', 6);
            u.calloutText = 'DRONE DOWN!';
            u.calloutTimer = 1.6;
            if (nearestDrone.team === 'enemy') {
              this.stats.dronesIntercepted += 1;
              this.setAlert('Drone-Hunter flak shot down hostile UAV!');
            } else {
              this.setAlert('Friendly UAV shot down by hostile Drone-Hunter!');
            }
            if (this.audioEnabled) combatAudio.playExplosion(false);
          } else if (!u.calloutText) {
            u.calloutText = 'ENGAGING UAV!';
            u.calloutTimer = 1.0;
          }
        }
      }

      // Squad Morale, Pinning & Rout Mechanics (infantry only)
      if (!u.isVehicle && !u.isStructure) {
        const hq = u.team === 'player' ? this.map.playerHq : this.map.enemyHq;
        let moraleDelta = 0;
        if (u.suppression >= 65) moraleDelta -= 9.5;
        if (u.flanked && u.suppression >= 25) moraleDelta -= 7.5;
        if (u.hp < u.maxHp * 0.45) moraleDelta -= 3.0;
        if (u.suppression < 28 && !u.flanked) {
          const nearHq = dist(u.x, u.y, hq.x, hq.y) < 300;
          moraleDelta += nearHq ? 14 : 7.5;
        }
        u.morale = clamp(u.morale + moraleDelta * dt, 0, 100);

        if (!u.routed && u.morale <= 18) {
          u.routed = true;
          u.rallyTimer = 3.5;
          u.targetUnitId = null;
          u.forceFireTarget = null;
          u.attackMoveTarget = null;
          u.waypoints = [];
          u.holdPosition = false;
          u.moveTarget = {
            x: clamp(hq.x + (u.team === 'player' ? 110 : -110), 90, WORLD_W - 90),
            y: clamp(hq.y + (u.team === 'player' ? -110 : 110), 90, WORLD_H - 90),
          };
          u.calloutText = 'ROUTED!';
          u.calloutTimer = 2.0;
          this.stats.squadsRouted += 1;
          this.logBattleEvent(
            'rout',
            `${u.team === 'player' ? 'Friendly' : 'Hostile'} ${bp.name} broke morale and routed`,
            u.team
          );
          if (this.audioEnabled && u.team === 'player') combatAudio.playRadioCue('rout');
        } else if (u.routed) {
          u.rallyTimer = Math.max(0, u.rallyTimer - dt);
          if (u.morale >= 48 && u.rallyTimer <= 0) {
            u.routed = false;
            u.calloutText = 'RALLIED!';
            u.calloutTimer = 1.4;
          }
        }
      }

      // Sapper Vehicle Field Repair behavior
      if (u.isSapper && !u.routed) {
        const handledRepair = this.updateSapperRepair(u, dt);
        if (handledRepair) continue;
      }

      // Smart Medic & Squadmate Rescue behavior
      if (!u.isVehicle && !u.isStructure && !u.needsSetup && !u.routed) {
        const handledRescue = this.updateRescueBehavior(u, dt, threatPos);
        if (handledRescue) continue;
      }

      // Check pending board / garrison arrival
      if (u.pendingBoardVehicleId) {
        const vehFound = this.getUnitById().get(u.pendingBoardVehicleId);
        const veh = vehFound && vehFound.posture !== 'dead' ? vehFound : undefined;
        if (!veh || !this.canUnitMountVehicle(u, veh)) {
          u.pendingBoardVehicleId = null;
        } else {
          u.moveTarget = { x: veh.x, y: veh.y };
          if (dist(u.x, u.y, veh.x, veh.y) <= veh.radius + 26) {
            this.mountUnitIntoVehicle(u, veh);
            continue;
          }
        }
      }
      if (u.pendingGarrisonBuildingId) {
        const bPending = this.getCoverById().get(u.pendingGarrisonBuildingId);
        const b = bPending && !bPending.destroyed && bPending.hp > 0 ? bPending : undefined;
        if (!b || !this.canUnitGarrisonBuilding(u, b)) {
          u.pendingGarrisonBuildingId = null;
        } else {
          u.moveTarget = { x: b.x, y: b.y };
          if (dist(u.x, u.y, b.x, b.y) <= b.radius + 26) {
            this.garrisonUnitInBuilding(u, b);
            continue;
          }
        }
      }

      if (!u.isVehicle && !u.isStructure) {
        if (u.routed) u.posture = 'standing';
        else if (coverEval.inTrench) u.posture = 'in_trench';
        else if (u.suppression >= 60) u.posture = 'prone';
        else if (u.coverBonus >= 0.3 || u.suppression >= 25) u.posture = 'crouching';
        else u.posture = 'standing';
      }

      if (!u.isStructure) {
        this.updateUnitMovement(u, dt, threat, coverEval.inTrench);
      }

      // Crew-served weapon setup progress (HMG / GMG / Mortar)
      if (u.needsSetup) {
        if (Math.hypot(u.vx, u.vy) > 6) {
          u.setupProgress = 0;
        } else if (u.setupProgress < 1) {
          u.setupProgress = Math.min(1, u.setupProgress + dt * 0.72);
        }
      }

      // Routed soldiers focus solely on retreating to safety
      if (u.routed) continue;

      // Continue active GMG multi-round burst
      if (u.burstRemaining > 0 && (u.forceFireTarget || threat)) {
        u.burstTimer -= dt;
        if (u.burstTimer <= 0) {
          u.burstTimer = 0.16;
          u.burstRemaining -= 1;
          if (u.forceFireTarget) {
            this.fireUnitShotAtPoint(u, u.forceFireTarget.x, u.forceFireTarget.y, u.x, u.y, false, true);
          } else if (threat) {
            this.fireUnitShot(u, threat, u.x, u.y);
          }
        }
      }

      const rangeBoost = u.elevationTier === 2 ? 1.15 : u.elevationTier === 1 ? 1.1 : 1.0;
      const effectiveRange = u.weaponRange * rangeBoost;

      // Universal Force Fire (Attack Ground) takes priority over passive target acquisition
      if (u.forceFireTarget) {
        const ft = u.forceFireTarget;
        const dToForce = dist(u.x, u.y, ft.x, ft.y);
        const angleToForce = Math.atan2(ft.y - u.y, ft.x - u.x);
        let inForceArc = true;

        if (u.isVehicle || u.isStructure) {
          const traverseSpeed = u.turretDamaged ? 2.2 : 5.5;
          u.turretAngle = angleLerp(u.turretAngle, angleToForce, clamp(dt * traverseSpeed, 0, 1));
          if (u.isVehicle && Math.abs(normalizeAngleDelta(angleToForce, u.turretAngle)) > 0.36) {
            inForceArc = false;
          }
        } else if (u.firingArcHalfAngle < Math.PI - 0.05) {
          const arcErr = Math.abs(normalizeAngleDelta(angleToForce, u.facing));
          if (arcErr > u.firingArcHalfAngle) {
            inForceArc = false;
            if (Math.hypot(u.vx, u.vy) < 8) {
              u.facing = angleLerp(u.facing, angleToForce, clamp(dt * 1.8, 0, 1));
            }
          }
        } else if (Math.hypot(u.vx, u.vy) < 12) {
          u.facing = angleLerp(u.facing, angleToForce, clamp(dt * 10, 0, 1));
        }

        if (dToForce <= effectiveRange && dToForce >= u.minRange && inForceArc) {
          if ((!u.needsSetup || u.setupProgress >= 1) && (u.posture !== 'prone' || u.suppression < 88)) {
            this.tryFireAtPoint(u, ft, u.x, u.y);
          }
        }
      } else if (threat) {
        const dToThreat = dist(u.x, u.y, threat.x, threat.y);
        const angleToThreat = Math.atan2(threat.y - u.y, threat.x - u.x);
        const hasDirectionalArc = u.firingArcHalfAngle < Math.PI - 0.05;
        let inFiringArc = true;

        if (u.isVehicle || u.isStructure) {
          const traverseSpeed = u.turretDamaged ? 2.2 : 5.5;
          u.turretAngle = angleLerp(u.turretAngle, angleToThreat, clamp(dt * traverseSpeed, 0, 1));
          if (u.isVehicle && Math.abs(normalizeAngleDelta(angleToThreat, u.turretAngle)) > 0.36) {
            inFiringArc = false;
          }
        } else if (hasDirectionalArc) {
          // Crew-served HMG/GMG respects directional tripod cone; slowly re-lays if target is outside cone
          const arcErr = Math.abs(normalizeAngleDelta(angleToThreat, u.facing));
          if (arcErr > u.firingArcHalfAngle) {
            inFiringArc = false;
            if (Math.hypot(u.vx, u.vy) < 8 && u.preferredFacing === null) {
              u.facing = angleLerp(u.facing, angleToThreat, clamp(dt * 1.25, 0, 1));
            }
          }
        } else if (Math.hypot(u.vx, u.vy) < 12) {
          u.facing = angleLerp(u.facing, angleToThreat, clamp(dt * 10, 0, 1));
        }

        const isIndirect = u.kind === 'mortar_team';
        const sightClear =
          isIndirect || hasLineOfSight(u, threat, this.getCoverHash(), this.smokes, u.garrisonedInId);

        if (dToThreat <= effectiveRange && dToThreat >= u.minRange && sightClear && inFiringArc) {
          // Vehicle auto defensive smoke when damaged
          if (u.isVehicle && u.canPopSmoke && u.hp < u.maxHp * 0.55 && u.smokeCooldown <= 0) {
            u.smokeCooldown = 22;
            this.smokes.push({
              id: `vsmk_${this.nextId++}`,
              x: u.x + Math.cos(angleToThreat) * 28,
              y: u.y + Math.sin(angleToThreat) * 28,
              radius: 64,
              life: 9,
              maxLife: 9,
            });
            this.markSceneMutated();
            u.calloutText = 'POPPING SMOKE';
            u.calloutTimer = 1.4;
          }

          // Assault drill frag grenades
          if (
            !u.isVehicle &&
            !u.isStructure &&
            !u.needsSetup &&
            u.kind !== 'grenadier' &&
            u.kind !== 'sniper' &&
            u.kind !== 'observer' &&
            (u.drill === 'assault' || (u.drill === 'auto' && threat.coverBonus >= 0.45)) &&
            dToThreat < 145 &&
            dToThreat > 45 &&
            u.grenadeCooldown <= 0
          ) {
            u.grenadeCooldown = 11;
            u.calloutText = 'FRAG OUT!';
            u.calloutTimer = 1.1;
            this.projectiles.push({
              id: `gr_${this.nextId++}`,
              team: u.team,
              kind: 'grenade',
              x: u.x,
              y: u.y,
              z: 10,
              startX: u.x,
              startY: u.y,
              targetX: threat.x + (Math.random() - 0.5) * 14,
              targetY: threat.y + (Math.random() - 0.5) * 14,
              vx: 0,
              vy: 0,
              vz: 0,
              speed: 195,
              damage: 78,
              splashRadius: 48,
              antiArmor: 0.4,
              suppressionPower: 55,
              life: dToThreat / 195,
              maxLife: dToThreat / 195,
              progress: 0,
              sourceId: u.id,
              arcHeight: 46,
            });
          }

          if ((!u.needsSetup || u.setupProgress >= 1) && (u.posture !== 'prone' || u.suppression < 88)) {
            this.tryFireUnitWeapon(u, threat, u.x, u.y);
          }
        }
      } else if (u.preferredFacing !== null && Math.hypot(u.vx, u.vy) < 6) {
        u.facing = angleLerp(u.facing, u.preferredFacing, clamp(dt * 4.5, 0, 1));
        if (u.isVehicle) {
          u.turretAngle = angleLerp(u.turretAngle, u.preferredFacing, clamp(dt * 4, 0, 1));
        }
      }
    }
  }

  private updateSapperRepair(sapper: Unit, dt: number): boolean {
    let targetVeh: Unit | null = null;
    if (sapper.repairTargetId) {
      const repair = this.getUnitById().get(sapper.repairTargetId);
      targetVeh =
        repair &&
        repair.team === sapper.team &&
        repair.isVehicle &&
        repair.posture !== 'dead' &&
        (repair.hp < repair.maxHp || repair.tracksDamaged || repair.turretDamaged || repair.engineDamaged)
          ? repair
          : null;
      if (!targetVeh) sapper.repairTargetId = null;
    }

    if (!targetVeh && !sapper.moveTarget && !sapper.attackMoveTarget && !sapper.holdPosition) {
      let bestD = 155;
      for (const v of this.units) {
        if (
          v.team !== sapper.team ||
          !v.isVehicle ||
          v.posture === 'dead' ||
          (v.hp >= v.maxHp && !v.tracksDamaged && !v.turretDamaged && !v.engineDamaged)
        ) {
          continue;
        }
        const d = dist(sapper.x, sapper.y, v.x, v.y);
        if (d < bestD) {
          bestD = d;
          targetVeh = v;
        }
      }
    }

    if (!targetVeh) return false;

    const d = dist(sapper.x, sapper.y, targetVeh.x, targetVeh.y);
    if (d <= targetVeh.radius + 32) {
      sapper.isRepairing = true;
      sapper.moveTarget = null;
      sapper.vx = 0;
      sapper.vy = 0;
      sapper.posture = 'crouching';
      sapper.facing = Math.atan2(targetVeh.y - sapper.y, targetVeh.x - sapper.x);

      const hadSubsystemDmg =
        targetVeh.tracksDamaged || targetVeh.turretDamaged || targetVeh.engineDamaged;
      targetVeh.hp = Math.min(targetVeh.maxHp, targetVeh.hp + 38 * dt);

      if (sapper.repairTickTimer <= 0) {
        sapper.repairTickTimer = 0.75;
        this.spawnBurst(targetVeh.x, targetVeh.y, 12, 'spark', 4);
        if (this.audioEnabled && sapper.team === 'player') combatAudio.playRepairClick();

        if (hadSubsystemDmg && targetVeh.hp >= targetVeh.maxHp * 0.45) {
          targetVeh.tracksDamaged = false;
          targetVeh.turretDamaged = false;
          targetVeh.engineDamaged = false;
          targetVeh.calloutText = 'SYSTEMS REPAIRED';
          targetVeh.calloutTimer = 1.5;
          if (sapper.team === 'player') {
            this.stats.vehiclesRepaired += 1;
            this.logBattleEvent(
              'repair',
              `Sapper repaired ${UNIT_BLUEPRINTS[targetVeh.kind].name} subsystems`,
              'player'
            );
          }
        }
      }

      if (
        targetVeh.hp >= targetVeh.maxHp &&
        !targetVeh.tracksDamaged &&
        !targetVeh.turretDamaged &&
        !targetVeh.engineDamaged
      ) {
        sapper.repairTargetId = null;
        sapper.calloutText = 'REPAIR DONE';
        sapper.calloutTimer = 1.2;
        if (!hadSubsystemDmg && sapper.team === 'player') {
          this.stats.vehiclesRepaired += 1;
        }
      }
      return true;
    }

    if (sapper.repairTargetId) {
      const dx = targetVeh.x - sapper.x;
      const dy = targetVeh.y - sapper.y;
      const len = Math.hypot(dx, dy) || 1;
      sapper.vx = (dx / len) * sapper.speed;
      sapper.vy = (dy / len) * sapper.speed;
      sapper.x = clamp(sapper.x + sapper.vx * dt, 65, WORLD_W - 65);
      sapper.y = clamp(sapper.y + sapper.vy * dt, 65, WORLD_H - 65);
      sapper.facing = Math.atan2(dy, dx);
      sapper.walkCycle += sapper.speed * dt * 0.14;
      return true;
    }

    return false;
  }

  private tryFireAtPoint(u: Unit, pt: Vec2, sx: number, sy: number): boolean {
    if (u.weaponRange <= 0 || u.weaponDamage <= 0 || u.fireCooldown > 0) return false;
    if (u.usesLimitedAmmo && u.ammo <= 0) {
      if (!u.calloutText) {
        u.calloutText = 'OUT OF AMMO!';
        u.calloutTimer = 1.6;
      }
      return false;
    }

    const bp = UNIT_BLUEPRINTS[u.kind];
    const supPenalty = 1 + (u.suppression / 100) * 1.05;
    const turretPenalty = u.turretDamaged ? 1.65 : 1.0;
    u.fireCooldown = (1 / Math.max(0.18, u.fireRate)) * supPenalty * turretPenalty;

    this.fireUnitShotAtPoint(u, pt.x, pt.y, sx, sy, false, true);

    if (bp.burstCount > 1 && (!u.usesLimitedAmmo || u.ammo > 0)) {
      u.burstRemaining = Math.min(bp.burstCount - 1, u.usesLimitedAmmo ? u.ammo : bp.burstCount - 1);
      u.burstTimer = 0.15;
    }
    return true;
  }

  private tryFireUnitWeapon(u: Unit, threat: Unit, sx: number, sy: number): boolean {
    if (u.weaponRange <= 0 || u.fireCooldown > 0) return false;
    if (u.usesLimitedAmmo && u.ammo <= 0) {
      if (!u.calloutText) {
        u.calloutText = 'OUT OF AMMO!';
        u.calloutTimer = 1.6;
      }
      return false;
    }

    const bp = UNIT_BLUEPRINTS[u.kind];
    const supPenalty = 1 + (u.suppression / 100) * 1.05;
    const turretPenalty = u.turretDamaged ? 1.65 : 1.0;
    u.fireCooldown = (1 / Math.max(0.18, u.fireRate)) * supPenalty * turretPenalty;

    this.fireUnitShot(u, threat, sx, sy);

    // GMG fires 3-round rapid bursts!
    if (bp.burstCount > 1 && (!u.usesLimitedAmmo || u.ammo > 0)) {
      u.burstRemaining = Math.min(bp.burstCount - 1, u.usesLimitedAmmo ? u.ammo : bp.burstCount - 1);
      u.burstTimer = 0.15;
    }
    return true;
  }

  private fireUnitShot(u: Unit, threat: Unit, sx: number, sy: number) {
    this.fireUnitShotAtPoint(u, threat.x, threat.y, sx, sy, threat.reconMarkedTimer > 0, false);
  }

  private fireUnitShotAtPoint(
    u: Unit,
    targetX: number,
    targetY: number,
    sx: number,
    sy: number,
    reconMarked: boolean,
    isForceFire: boolean
  ) {
    if (u.usesLimitedAmmo) {
      if (u.ammo <= 0) return;
      u.ammo -= 1;
    }
    u.muzzleFlash = 1;
    u.recoil = 1;
    u.revealTimer = Math.max(u.revealTimer, u.kind === 'sniper' ? 1.5 : 2.2);
    u.stealthBrokenTimer = Math.max(u.stealthBrokenTimer, u.kind === 'sniper' ? 1.6 : 2.6);

    const bp = UNIT_BLUEPRINTS[u.kind];
    const fAcc = FACTIONS[u.faction].statMultipliers.accuracy;
    const isMoving = Math.hypot(u.vx, u.vy) > 10;

    if (
      bp.projectileKind === 'mortar' ||
      bp.projectileKind === 'gl_grenade' ||
      bp.projectileKind === 'gmg_grenade' ||
      bp.projectileKind === 'javelin'
    ) {
      const isMortar = bp.projectileKind === 'mortar';
      const isJavelin = bp.projectileKind === 'javelin';
      const reconBonus = reconMarked && isMortar ? 0.45 : 1.0;
      const baseScatter = isJavelin
        ? 6
        : isMortar
          ? 44 * reconBonus
          : bp.projectileKind === 'gmg_grenade'
            ? 24
            : 18;
      const tx = targetX + (Math.random() - 0.5) * baseScatter;
      const ty = targetY + (Math.random() - 0.5) * baseScatter;
      const d = dist(sx, sy, tx, ty);
      const spd = isJavelin ? 280 : isMortar ? 245 : bp.projectileKind === 'gmg_grenade' ? 255 : 225;
      const flight = clamp(d / spd, 0.32, isMortar ? 1.85 : isJavelin ? 1.35 : 1.15);

      if (isMortar && reconMarked && !u.calloutText) {
        u.calloutText = 'LASER LOCK';
        u.calloutTimer = 1.2;
      } else if (isJavelin) {
        u.calloutText = 'JAVELIN AWAY!';
        u.calloutTimer = 1.4;
      }

      const mortarMode = isMortar ? u.mortarAmmoMode : 'he';
      const projKind = isMortar && mortarMode === 'smoke' ? 'smoke_canister' : bp.projectileKind;

      this.projectiles.push({
        id: `arc_${this.nextId++}`,
        team: u.team,
        kind: projKind,
        x: sx,
        y: sy,
        z: 10,
        startX: sx,
        startY: sy,
        targetX: tx,
        targetY: ty,
        vx: 0,
        vy: 0,
        vz: 0,
        speed: spd,
        damage: projKind === 'smoke_canister' ? 0 : u.weaponDamage,
        splashRadius: projKind === 'smoke_canister' ? 0 : bp.splashRadius,
        antiArmor: bp.antiArmor,
        suppressionPower: projKind === 'smoke_canister' ? 18 : bp.suppressionPower,
        life: flight,
        maxLife: flight,
        progress: 0,
        sourceId: u.id,
        arcHeight: isJavelin ? 128 : isMortar ? 185 : bp.projectileKind === 'gmg_grenade' ? 58 : 50,
        topAttack: isJavelin,
        airburst: isMortar && mortarMode === 'airburst',
        ignoreCoverFraction: isMortar && mortarMode === 'airburst' ? 0.58 : undefined,
        forceFire: isForceFire,
      });

      if (this.audioEnabled) {
        if (isMortar) combatAudio.playMortarThump();
        else if (isJavelin) combatAudio.playAutocannon();
        else combatAudio.playGrenadeLauncher();
      }
      return;
    }

    // Eject brass shell casing particle for firearms & autocannons
    if (
      (bp.projectileKind === 'bullet' ||
        bp.projectileKind === 'sniper_round' ||
        bp.projectileKind === 'autocannon') &&
      Math.random() < 0.72
    ) {
      const ejectAng = (u.isVehicle ? u.turretAngle : u.facing) + Math.PI * 0.55 + (Math.random() - 0.5) * 0.4;
      this.spawnParticle({
        kind: 'casing',
        x: sx,
        y: sy,
        z: 11,
        vx: Math.cos(ejectAng) * (24 + Math.random() * 14),
        vy: Math.sin(ejectAng) * (24 + Math.random() * 14),
        vz: 34 + Math.random() * 18,
        size: bp.projectileKind === 'autocannon' ? 2.6 : 1.8,
        grow: 0,
        maxLife: 0.55,
        color: '#eab308',
        alpha: 0.92,
      });
    }

    const turretErr = u.turretDamaged ? 1.8 : 1.0;
    const sniperTight = bp.projectileKind === 'sniper_round' ? 0.25 : 1.0;
    const spread =
      ((u.suppression * 0.25 + (isMoving ? 14 : 5)) / fAcc) *
      (bp.projectileKind === 'shell' ? 0.5 : 1) *
      turretErr *
      sniperTight;
    this.fireProjectileFrom(
      u.team,
      u.id,
      sx,
      sy,
      targetX + (Math.random() - 0.5) * spread,
      targetY + (Math.random() - 0.5) * spread,
      bp.projectileKind as 'bullet' | 'sniper_round' | 'autocannon' | 'shell' | 'rpg' | 'thermobaric',
      u.weaponDamage,
      bp.antiArmor,
      bp.suppressionPower,
      bp.splashRadius,
      isForceFire
    );
  }

  private updateAmmoResupplyTruck(truck: Unit, dt: number) {
    if (truck.ammoSupplyPool <= 0) return;

    // Resupply nearby friendly limited-ammo units within 110 world units
    if (truck.resupplyCooldown <= 0) {
      let resuppliedAny = false;
      for (const ally of this.units) {
        if (
          ally.team !== truck.team ||
          ally.id === truck.id ||
          ally.posture === 'dead' ||
          ally.posture === 'downed' ||
          !ally.usesLimitedAmmo ||
          ally.ammo >= ally.maxAmmo
        ) {
          continue;
        }
        if (dist(truck.x, truck.y, ally.x, ally.y) <= 112) {
          const refill = Math.max(3, Math.ceil(ally.maxAmmo * 0.35));
          const actual = Math.min(ally.maxAmmo - ally.ammo, refill, truck.ammoSupplyPool);
          if (actual > 0) {
            ally.ammo += actual;
            truck.ammoSupplyPool -= actual;
            ally.calloutText = '+AMMO';
            ally.calloutTimer = 1.2;
            resuppliedAny = true;
            if (truck.team === 'player') {
              this.stats.ammoDelivered += actual;
            }
          }
        }
      }
      if (resuppliedAny) {
        truck.resupplyCooldown = 1.05;
        truck.calloutText = 'RESUPPLYING';
        truck.calloutTimer = 1.1;
        this.pings.push({ x: truck.x, y: truck.y, kind: 'resupply', life: 0.75, maxLife: 0.75 });
        if (this.audioEnabled && truck.team === 'player') combatAudio.playOrderClick('build');
      }
    }

    // Autonomous ferrying when idle: drive near the lowest-ammo friendly heavy weapon!
    if (!truck.moveTarget && !truck.attackMoveTarget && !truck.holdPosition) {
      let needy: Unit | null = null;
      let lowestRatio = 0.65;
      for (const ally of this.units) {
        if (
          ally.team !== truck.team ||
          ally.posture === 'dead' ||
          ally.posture === 'downed' ||
          !ally.usesLimitedAmmo
        ) {
          continue;
        }
        const ratio = ally.ammo / Math.max(1, ally.maxAmmo);
        if (ratio < lowestRatio) {
          lowestRatio = ratio;
          needy = ally;
        }
      }
      if (needy && dist(truck.x, truck.y, needy.x, needy.y) > 90) {
        const ang = Math.atan2(truck.y - needy.y, truck.x - needy.x);
        truck.moveTarget = {
          x: clamp(needy.x + Math.cos(ang) * 58, 80, WORLD_W - 80),
          y: clamp(needy.y + Math.sin(ang) * 58, 80, WORLD_H - 80),
        };
      }
    }
    void dt;
  }

  private updateRescueBehavior(u: Unit, dt: number, threatPos: Vec2 | null): boolean {
    if (u.draggingUnitId) {
      const patientFound = this.getUnitById().get(u.draggingUnitId);
      const patient = patientFound && patientFound.posture === 'downed' ? patientFound : undefined;
      if (!patient) {
        u.draggingUnitId = null;
        return false;
      }

      u.posture = 'dragging';
      patient.bleedoutTimer = Math.min(26, patient.bleedoutTimer + dt * 0.85);

      const hq = u.team === 'player' ? this.map.playerHq : this.map.enemyHq;
      const inSafeSpot =
        u.coverBonus >= 0.4 ||
        dist(u.x, u.y, hq.x, hq.y) < 220 ||
        !threatPos ||
        dist(u.x, u.y, threatPos.x, threatPos.y) > 280;

      if (!inSafeSpot) {
        const coverSpot = findBestCoverSlot(u, threatPos, this.queryCoversNear(u.x, u.y, 240), [], 150) || {
          x: u.x + (hq.x - u.x) * 0.25,
          y: u.y + (hq.y - u.y) * 0.25,
        };
        const dx = coverSpot.x - u.x;
        const dy = coverSpot.y - u.y;
        const d = Math.hypot(dx, dy) || 1;
        const dragSpeed = u.speed * 0.62;
        u.x = clamp(u.x + (dx / d) * dragSpeed * dt, 65, WORLD_W - 65);
        u.y = clamp(u.y + (dy / d) * dragSpeed * dt, 65, WORLD_H - 65);
        u.facing = Math.atan2(dy, dx);
        u.walkCycle += dragSpeed * dt * 0.14;
        patient.x = u.x - (dx / d) * 14;
        patient.y = u.y - (dy / d) * 14;
      }

      const healRate = (u.kind === 'medic' ? 0.44 : 0.24) * (inSafeSpot ? 1.35 : 0.72);
      patient.healProgress += healRate * dt;
      if (Math.random() < dt * 4) {
        this.spawnParticle({
          kind: 'heal',
          x: patient.x + (Math.random() - 0.5) * 10,
          y: patient.y + (Math.random() - 0.5) * 10,
          z: 10,
          vx: 0,
          vy: 0,
          vz: 18,
          size: 4,
          grow: 0,
          maxLife: 0.7,
          color: '#5eead4',
          alpha: 0.9,
        });
      }

      if (patient.healProgress >= 1) {
        patient.posture = 'crouching';
        patient.hp = Math.round(patient.maxHp * 0.72);
        patient.suppression = 15;
        patient.rescuerId = null;
        patient.healProgress = 0;
        patient.calloutText = 'PATCHED UP!';
        patient.calloutTimer = 1.4;
        u.draggingUnitId = null;
        if (u.team === 'player') {
          this.stats.soldiersRescued += 1;
          if (this.audioEnabled) combatAudio.playMedicRevive();
        }
      }
      return true;
    }

    const canRescue = u.kind === 'medic' || (!u.moveTarget && u.suppression < 40 && u.drill !== 'assault');
    if (!canRescue) return false;

    const searchRange = u.kind === 'medic' ? 330 : 120;
    let targetPatient: Unit | null = null;
    let bestD = searchRange;

    for (const ally of this.units) {
      if (ally.team !== u.team || ally.posture !== 'downed') continue;
      if (ally.rescuerId && ally.rescuerId !== u.id) continue;
      const d = dist(u.x, u.y, ally.x, ally.y);
      if (d < bestD) {
        bestD = d;
        targetPatient = ally;
      }
    }

    if (!targetPatient) return false;

    targetPatient.rescuerId = u.id;
    if (bestD < 18) {
      u.draggingUnitId = targetPatient.id;
      u.calloutText = 'GOT HIM!';
      u.calloutTimer = 1.2;
      return true;
    }

    const dx = targetPatient.x - u.x;
    const dy = targetPatient.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    const sprintSpeed = u.speed * (u.kind === 'medic' ? 1.18 : 0.95);
    u.vx = (dx / d) * sprintSpeed;
    u.vy = (dy / d) * sprintSpeed;
    u.x = clamp(u.x + u.vx * dt, 65, WORLD_W - 65);
    u.y = clamp(u.y + u.vy * dt, 65, WORLD_H - 65);
    u.facing = Math.atan2(dy, dx);
    u.walkCycle += sprintSpeed * dt * 0.16;
    u.posture = 'standing';
    return true;
  }

  public markUnitsMutated(): void {
    this.unitsRevision += 1;
  }

  public markCoversMutated(bumpScene = true): void {
    this.coversRevision += 1;
    this.coverHashRebuildNeeded = true;
    if (bumpScene) this.markSceneMutated();
  }

  public markSceneMutated(): void {
    this.sceneVersion += 1;
    this.sceneSyncDirty = true;
  }

  private rebuildUnitHash(): void {
    this.unitHash.rebuild(this.units);
    this.unitHashRevision = this.unitsRevision;
  }

  private ensureUnitHash(): void {
    if (this.unitHashRevision !== this.unitsRevision || this.unitHash.size !== this.units.length) {
      this.rebuildUnitHash();
    }
  }

  private patchNavigationRegion(bounds: NavBounds | null): void {
    if (!bounds || !this.nav) return;
    this.nav.patchRegion(bounds, this.covers, this.bridges, this.marshes);
    this.markCoversMutated(true);
    if (computeBridge.active) {
      computeBridge.patchNavigation(bounds, this.covers, this.bridges, this.marshes, this.sceneVersion);
    }
  }

  private ensureCoverHash(): void {
    if (
      this.coverHashRebuildNeeded ||
      this.coverHashRevision !== this.coversRevision ||
      this.coverHash.size !== this.covers.length
    ) {
      this.coverHash.rebuild(this.covers);
      this.coverHashRevision = this.coversRevision;
      this.coverHashRebuildNeeded = false;
    }
  }

  public getCoverHash(): CoverSpatialHash {
    this.ensureCoverHash();
    return this.coverHash;
  }

  /** Region query into the cover spatial hash; returns a recycled scratch buffer */
  public queryCoversRect(x0: number, y0: number, x1: number, y1: number): CoverObject[] {
    this.ensureCoverHash();
    const buf = this.coverQueryRing[this.coverQueryCursor % this.coverQueryRing.length];
    this.coverQueryCursor += 1;
    return this.coverHash.queryRect(x0, y0, x1, y1, buf);
  }

  public queryCoversNear(x: number, y: number, radius: number): CoverObject[] {
    return this.queryCoversRect(x - radius, y - radius, x + radius, y + radius);
  }

  private updateUnitMovement(u: Unit, dt: number, threat: Unit | null, inTrench: boolean) {
    // Tracked vehicles are immobilized until repaired by a Sapper!
    if (u.isVehicle && u.tracksDamaged) {
      u.vx = 0;
      u.vy = 0;
      return;
    }

    let dest: Vec2 | null = u.moveTarget;

    if (!dest && u.waypoints.length > 0) {
      u.moveTarget = u.waypoints.shift() || null;
      dest = u.moveTarget;
    }

    if (!dest && u.forceFireTarget) {
      const rangeBoost = u.elevationTier === 2 ? 1.15 : u.elevationTier === 1 ? 1.1 : 1.0;
      const effRange = u.weaponRange * rangeBoost;
      const dForce = dist(u.x, u.y, u.forceFireTarget.x, u.forceFireTarget.y);
      if (dForce > effRange * 0.92) {
        dest = u.forceFireTarget;
      }
    }

    if (!dest && !u.forceFireTarget && u.attackMoveTarget) {
      const rangeBoost = u.elevationTier === 2 ? 1.15 : u.elevationTier === 1 ? 1.1 : 1.0;
      const enemyInRange =
        threat &&
        dist(u.x, u.y, threat.x, threat.y) <= u.weaponRange * rangeBoost * 0.92 &&
        dist(u.x, u.y, threat.x, threat.y) >= u.minRange;
      if (!enemyInRange) {
        dest = u.attackMoveTarget;
      } else if (!u.isVehicle && !u.needsSetup && (u.drill === 'bounding' || u.drill === 'auto')) {
        u.boundTimer -= dt;
        if (u.boundTimer <= 0) {
          u.boundPhase = 1 - u.boundPhase;
          u.boundTimer = 2.4;
        }
        if (u.boundPhase === 1 && u.suppression < 45) {
          dest = u.attackMoveTarget;
        }
      }
    }

    if (!dest && !u.isVehicle && !u.holdPosition && !u.needsSetup && !u.routed && threat) {
      const needsBetterCover =
        (u.coverBonus < 0.35 || u.flanked) &&
        (u.suppression > 12 || dist(u.x, u.y, threat.x, threat.y) < u.weaponRange * 1.15);
      if (needsBetterCover && !inTrench) {
        const occupied = this.units
          .filter((o) => o.id !== u.id && o.team === u.team && !o.isVehicle && !o.mountedInId && o.posture !== 'dead')
          .map((o) => ({ x: o.x, y: o.y }));
        const slot = findBestCoverSlot(u, threat, this.queryCoversNear(u.x, u.y, 185), occupied, 95);
        if (slot && dist(u.x, u.y, slot.x, slot.y) > 10) {
          u.moveTarget = slot;
          dest = slot;
          if (!u.calloutText) {
            u.calloutText = u.flanked ? 'FLANKED!' : 'TAKING COVER';
            u.calloutTimer = 1.0;
          }
        }
      }
    }

    if (!dest) {
      u.vx = 0;
      u.vy = 0;
      return;
    }

    // If river separates unit from destination, automatically route via nearest intact bridge (or ford for infantry)!
    if (this.map.waterZones.length > 0) {
      const w = this.map.waterZones[0];
      if (w.points.length >= 2) {
        const sampleRiverX = (wy: number): number => {
          const pts = w.points;
          if (wy <= pts[0].y) return pts[0].x;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            if ((wy >= a.y && wy <= b.y) || (wy <= a.y && wy >= b.y)) {
              const span = b.y - a.y;
              const t = Math.abs(span) < 1e-4 ? 0 : (wy - a.y) / span;
              return a.x + (b.x - a.x) * t;
            }
          }
          return pts[pts.length - 1].x;
        };
        const uRiverX = sampleRiverX(u.y);
        const dRiverX = sampleRiverX(dest.y);
        const uSide = u.x < uRiverX - w.halfWidth ? -1 : u.x > uRiverX + w.halfWidth ? 1 : 0;
        const dSide = dest.x < dRiverX - w.halfWidth ? -1 : dest.x > dRiverX + w.halfWidth ? 1 : 0;
        if (uSide !== 0 && dSide !== 0 && uSide !== dSide) {
          let bestCrossing: Vec2 | null = null;
          let bestScore = Infinity;
          for (const b of this.bridges) {
            if (b.destroyed) continue;
            const sc = dist(u.x, u.y, b.x, b.y) + dist(b.x, b.y, dest.x, dest.y);
            if (sc < bestScore) {
              bestScore = sc;
              bestCrossing = { x: b.x, y: b.y };
            }
          }
          if (!u.isVehicle) {
            for (const ford of w.fords) {
              const fordSc = dist(u.x, u.y, ford.x, ford.y) + dist(ford.x, ford.y, dest.x, dest.y) + 90;
              if (fordSc < bestScore) {
                bestScore = fordSc;
                bestCrossing = { x: ford.x, y: ford.y };
              }
            }
          }
          if (bestCrossing && dist(u.x, u.y, bestCrossing.x, bestCrossing.y) > 48) {
            dest = bestCrossing;
          }
        }
      }
    }

    const dx = dest.x - u.x;
    const dy = dest.y - u.y;
    const d = Math.hypot(dx, dy);

    if (d < 10) {
      if (u.moveTarget && dist(u.moveTarget.x, u.moveTarget.y, dest.x, dest.y) < 12) {
        u.moveTarget = u.waypoints.shift() || null;
      }
      if (u.attackMoveTarget && dist(u.attackMoveTarget.x, u.attackMoveTarget.y, dest.x, dest.y) < 18) {
        u.attackMoveTarget = null;
      }
      u.vx = 0;
      u.vy = 0;
      return;
    }

    let wireFactor = 1;
    for (const c of this.queryCoversNear(u.x, u.y, 48)) {
      if (c.kind !== 'barbed_wire' || c.hp <= 0 || c.ownerTeam === u.team) continue;
      if (distanceToCover(u.x, u.y, c).dist >= 10) continue;
      if (!u.isVehicle) {
        wireFactor = 0.32;
        u.hp -= 5 * dt;
        u.suppression = Math.min(100, u.suppression + 14 * dt);
      } else if (!isWheeledVehicleKind(u.kind)) {
        // Tracked vehicles crush enemy wire under their treads
        c.hp -= 420 * dt;
        if (c.hp <= 0) {
          this.spawnBurst((c.x + (c.x2 ?? c.x)) * 0.5, (c.y + (c.y2 ?? c.y)) * 0.5, 8, 'debris', 9);
          if (!u.calloutText) {
            u.calloutText = 'WIRE CRUSHED';
            u.calloutTimer = 1.2;
          }
        }
      }
      break;
    }

    const onRoad = isPointOnRoad(u.x, u.y, this.map.roads);
    const inFord = !u.isVehicle && isPointInShallowFord(u.x, u.y, this.map.waterZones);
    const inMarsh = !onRoad && isPointInMarsh(u.x, u.y, this.marshes);
    u.inMarsh = inMarsh;
    const terrainMob = computeUnitTerrainSpeedMultiplier(
      u.kind,
      u.isVehicle,
      onRoad,
      this.weather,
      inFord,
      u.inForest,
      inMarsh
    );
    const onEmbankment =
      u.isVehicle &&
      !onRoad &&
      this.queryCoversNear(u.x, u.y, u.radius + 48).some(
        (c) => c.kind === 'embankment' && !c.destroyed && distanceToCover(u.x, u.y, c).dist < c.radius + u.radius
      );
    const embankmentMult = onEmbankment ? 0.65 : 1.0;
    u.onRoad = onRoad;
    u.terrainSpeedMult = terrainMob.mult * embankmentMult;

    if (inFord && Math.random() < dt * 7) {
      this.spawnParticle({
        kind: 'water',
        x: u.x,
        y: u.y,
        z: 2,
        vx: (Math.random() - 0.5) * 18,
        vy: (Math.random() - 0.5) * 18,
        vz: 16,
        size: 3.5,
        grow: 2,
        maxLife: 0.4,
        color: '#93c5fd',
        alpha: 0.65,
      });
    } else if (inMarsh && Math.random() < dt * 7) {
      this.spawnParticle({
        kind: 'dirt',
        x: u.x,
        y: u.y,
        z: 2,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        vz: 12,
        size: u.isVehicle ? 4.8 : 3.2,
        grow: 2.2,
        maxLife: 0.44,
        color: '#2d3b2c',
        alpha: 0.68,
      });
    } else if (u.isVehicle && !onRoad && Math.random() < dt * (this.weather === 'rain_mud' ? 6.5 : 3.5)) {
      // Subtle dust or mud wake behind vehicles churning off-road
      this.spawnParticle({
        kind: 'dirt',
        x: u.x - Math.cos(u.facing) * (u.radius * 0.8),
        y: u.y - Math.sin(u.facing) * (u.radius * 0.8),
        z: 2,
        vx: (Math.random() - 0.5) * 14,
        vy: (Math.random() - 0.5) * 14,
        vz: 10 + Math.random() * 12,
        size: this.weather === 'rain_mud' ? 4.2 : 3.2,
        grow: 2.4,
        maxLife: 0.42,
        color: this.weather === 'rain_mud' ? '#3d3124' : '#7b6f58',
        alpha: 0.55,
      });
    }

    const engineFactor = u.isVehicle && u.engineDamaged ? 0.52 : 1.0;
    const routBoost = u.routed ? 1.15 : 1.0;
    const postureSpeed = u.posture === 'prone' ? 0.35 : u.posture === 'crouching' ? 0.78 : 1.0;
    const moveSpeed = u.speed * postureSpeed * wireFactor * terrainMob.mult * embankmentMult * engineFactor * routBoost;

    let steerX = dx / d;
    let steerY = dy / d;

    // Flow-field navigation: follow the terrain-weighted grid path toward the destination
    // beyond close range, so units route around buildings and along roads automatically.
    if (this.nav && d > 140) {
      const navChassis = this.nav.chassisOf(u.isVehicle, isWheeledVehicleKind(u.kind));
      if (computeBridge.active && !this.nav.hasFlow(navChassis, dest.x, dest.y)) {
        computeBridge.requestNavField(navChassis, dest.x, dest.y);
      }
      const flowDir = this.nav.flowDirection(
        navChassis,
        u.x,
        u.y,
        dest.x,
        dest.y
      );
      if (flowDir) {
        steerX = flowDir.x;
        steerY = flowDir.y;
      }
    }

    const nearbySepUnits = this.unitHash.queryRect(
      u.x - 68,
      u.y - 68,
      u.x + 68,
      u.y + 68,
      this.unitSepScratch
    );
    for (const other of nearbySepUnits) {
      if (other.id === u.id || other.posture === 'dead' || other.mountedInId || other.garrisonedInId) continue;
      if (u.pendingBoardVehicleId === other.id) continue;
      const minGap = u.radius + other.radius + 5;
      const odx = u.x - other.x;
      const ody = u.y - other.y;
      const od = Math.hypot(odx, ody);
      if (od > 0.1 && od < minGap) {
        const push = (minGap - od) / minGap;
        steerX += (odx / od) * push * 1.15;
        steerY += (ody / od) * push * 1.15;
      }
    }

    for (const c of this.queryCoversNear(u.x, u.y, 140)) {
      if ((c.kind !== 'building' && c.kind !== 'railcar' && c.kind !== 'pillbox') || c.destroyed || c.hp <= 0) continue;
      if (u.pendingGarrisonBuildingId === c.id) continue;
      const rect = getCoverRect(c);
      if (rect) {
        const gap = u.radius + 4;
        const nx = clamp(u.x, rect.minX, rect.maxX);
        const ny = clamp(u.y, rect.minY, rect.maxY);
        let bdx = u.x - nx;
        let bdy = u.y - ny;
        const bd = Math.hypot(bdx, bdy);
        let push = 0;
        if (bd < 1e-4) {
          const left = u.x - rect.minX;
          const right = rect.maxX - u.x;
          const top = u.y - rect.minY;
          const bottom = rect.maxY - u.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) {
            bdx = -1;
            bdy = 0;
          } else if (m === right) {
            bdx = 1;
            bdy = 0;
          } else if (m === top) {
            bdx = 0;
            bdy = -1;
          } else {
            bdx = 0;
            bdy = 1;
          }
          push = 1;
        } else if (bd < gap) {
          bdx /= bd;
          bdy /= bd;
          push = (gap - bd) / gap;
        }
        if (push > 0) {
          steerX += bdx * push * 2.2;
          steerY += bdy * push * 2.2;
        }
      } else {
        const bGap = c.radius + u.radius + 4;
        const bdx = u.x - c.x;
        const bdy = u.y - c.y;
        const bd = Math.hypot(bdx, bdy);
        if (bd > 0.1 && bd < bGap) {
          const push = (bGap - bd) / bGap;
          steerX += (bdx / bd) * push * 2.2;
          steerY += (bdy / bd) * push * 2.2;
        }
      }
    }

    const sLen = Math.hypot(steerX, steerY) || 1;
    let vx = (steerX / sLen) * moveSpeed;
    let vy = (steerY / sLen) * moveSpeed;
    let nextX = clamp(u.x + vx * dt, 65, WORLD_W - 65);
    let nextY = clamp(u.y + vy * dt, 65, WORLD_H - 65);

    if (
      this.map.waterZones.length > 0 &&
      isPointInDeepWater(nextX, nextY, this.map.waterZones, this.bridges, u.isVehicle, this.map.riverIslands)
    ) {
      u.vx = 0;
      u.vy = 0;
      return;
    }

    // Steep rock ridges physically block both infantry and vehicles (with smooth perpendicular slide deflection)
    const coverHash = this.getCoverHash();
    if (isPointBlockedByRockRidge(nextX, nextY, u.radius, coverHash)) {
      const slideA = { x: clamp(u.x - vy * dt, 65, WORLD_W - 65), y: clamp(u.y + vx * dt, 65, WORLD_H - 65) };
      const slideB = { x: clamp(u.x + vy * dt, 65, WORLD_W - 65), y: clamp(u.y - vx * dt, 65, WORLD_H - 65) };
      const okA = !isPointBlockedByRockRidge(slideA.x, slideA.y, u.radius, coverHash);
      const okB = !isPointBlockedByRockRidge(slideB.x, slideB.y, u.radius, coverHash);
      if (okA || okB) {
        const goalX = u.x + dx;
        const goalY = u.y + dy;
        const pick =
          okA && okB
            ? dist(slideA.x, slideA.y, goalX, goalY) <= dist(slideB.x, slideB.y, goalX, goalY)
              ? slideA
              : slideB
            : okA
              ? slideA
              : slideB;
        vx = (pick.x - u.x) / Math.max(0.001, dt);
        vy = (pick.y - u.y) / Math.max(0.001, dt);
        nextX = pick.x;
        nextY = pick.y;
      } else {
        u.vx = 0;
        u.vy = 0;
        return;
      }
    }

    // Intact Anti-Tank Dragon's Teeth physically block vehicles (infantry weave right through!)
    if (u.isVehicle && isPointBlockedByDragonsTeeth(nextX, nextY, u.radius, coverHash)) {
      u.vx = 0;
      u.vy = 0;
      if (!u.calloutText) {
        u.calloutText = 'BLOCKED: TEETH';
        u.calloutTimer = 1.3;
      }
      return;
    }

    u.vx = vx;
    u.vy = vy;
    u.x = nextX;
    u.y = nextY;

    const targetFace = Math.atan2(u.vy, u.vx);
    u.facing = angleLerp(u.facing, targetFace, clamp(dt * (u.isVehicle ? 4.5 : 10), 0, 1));
    u.walkCycle += moveSpeed * dt * 0.14;

    if (u.isVehicle) {
      u.trackTrailTimer -= dt;
      if (u.trackTrailTimer <= 0) {
        u.trackTrailTimer = this.weather === 'rain_mud' ? 0.12 : 0.18;
        this.decalQueue.push({ kind: 'track', x: u.x, y: u.y, radius: u.radius * 0.65, angle: u.facing });
        this.spawnParticle({
          kind: 'dirt',
          x: u.x - Math.cos(u.facing) * 14,
          y: u.y - Math.sin(u.facing) * 14,
          z: 2,
          vx: (Math.random() - 0.5) * 14,
          vy: (Math.random() - 0.5) * 14,
          vz: 8 + Math.random() * 8,
          size: 5,
          grow: 4,
          maxLife: 0.45,
          color: this.weather === 'rain_mud' ? '#4a3f30' : '#8f8470',
          alpha: 0.48,
        });
      }
    }
  }

  private acquireTarget(u: Unit): Unit | null {
    if (u.weaponRange <= 0) return null;
    const isIndirect = u.kind === 'mortar_team';

    const canSee = (other: Unit): boolean => {
      if (other.mountedInId) return false;
      if (this.phase === 'playing' && u.team === 'player') {
        if (!isUnitSpottedByFog(other, 'player', this.fog, this.flares, this.units)) return false;
      } else if (this.phase === 'playing' && u.team === 'enemy') {
        const visionMult = (this.lighting === 'night' ? 0.58 : 1.0) * getWeatherVisionMult(this.weather);
        const d = dist(u.x, u.y, other.x, other.y);
        const litByFlare = this.flares.some((f) => dist(f.x, f.y, other.x, other.y) <= f.radius);
        // Respect sniper/observer camouflage against enemy AI too!
        const stealthRangeCap =
          other.stealthLevel > 0.35 && other.stealthBrokenTimer <= 0 && !litByFlare && other.reconMarkedTimer <= 0
            ? Math.max(95, 235 * (1 - other.stealthLevel * 0.58))
            : Infinity;
        // Ally-spotting relay via the unit spatial hash: effective ally vision is bounded
        // by the stealth cap, and max blueprint vision (410) bounds the uncapped case.
        const allyScanRadius = stealthRangeCap === Infinity ? 460 : stealthRangeCap;
        const nearbyAllies = this.unitHash.queryRect(
          other.x - allyScanRadius,
          other.y - allyScanRadius,
          other.x + allyScanRadius,
          other.y + allyScanRadius,
          this.allyScanScratch
        );
        const enemySpotted =
          (d <= Math.min(u.visionRange * visionMult + 55, stealthRangeCap)) ||
          other.revealTimer > 0 ||
          other.reconMarkedTimer > 0 ||
          litByFlare ||
          nearbyAllies.some(
            (ally) =>
              ally.team === 'enemy' &&
              ally.posture !== 'dead' &&
              dist(ally.x, ally.y, other.x, other.y) <= Math.min(ally.visionRange * visionMult, stealthRangeCap)
          );
        if (!enemySpotted) return false;
      }
      if (!isIndirect && !hasLineOfSight(u, other, this.getCoverHash(), this.smokes, u.garrisonedInId)) {
        return false;
      }
      return true;
    };

    if (u.targetUnitId) {
      const found = this.getUnitById().get(u.targetUnitId);
      const locked = found && found.posture !== 'dead' && found.posture !== 'downed' ? found : undefined;
      if (
        locked &&
        dist(u.x, u.y, locked.x, locked.y) <= u.weaponRange * 1.15 &&
        dist(u.x, u.y, locked.x, locked.y) >= u.minRange &&
        canSee(locked)
      ) {
        return locked;
      }
      u.targetUnitId = null;
    }

    let best: Unit | null = null;
    let bestScore = -Infinity;
    const scanRange = u.weaponRange * (isIndirect ? 1.0 : 1.22);
    const candidates = this.unitHash.queryRect(
      u.x - scanRange,
      u.y - scanRange,
      u.x + scanRange,
      u.y + scanRange,
      this.targetScanScratch
    );

    for (const other of candidates) {
      if (other.team === u.team || other.posture === 'dead' || other.posture === 'downed') continue;
      const d = dist(u.x, u.y, other.x, other.y);
      if (d > scanRange || d < u.minRange) continue;
      if (!canSee(other)) continue;

      let priority = 0;
      if ((u.kind === 'at_trooper' || u.kind === 'tank') && other.isVehicle) priority += 125;
      if (u.kind === 'sniper' && !other.isVehicle) priority += 90;
      if (isIndirect && other.reconMarkedTimer > 0) priority += 110;
      if (isIndirect && (other.needsSetup || other.coverBonus >= 0.45)) priority += 65;
      if ((u.kind === 'gmg_team' || u.kind === 'grenadier') && (other.coverBonus >= 0.4 || other.garrisonedInId)) {
        priority += 70;
      }
      if (u.firingArcHalfAngle < Math.PI - 0.05) {
        const ang = Math.atan2(other.y - u.y, other.x - u.x);
        if (Math.abs(normalizeAngleDelta(ang, u.facing)) <= u.firingArcHalfAngle) {
          priority += 140;
        }
      }
      if (other.isStructure) priority -= 30;
      const score = priority - d;
      if (score > bestScore) {
        bestScore = score;
        best = other;
      }
    }
    return best;
  }

  private findNearestEnemyPos(x: number, y: number, team: Team): Vec2 | null {
    let best: Vec2 | null = null;
    let bestD = 540;
    for (const u of this.units) {
      if (u.team === team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
      if (team === 'player' && this.phase === 'playing' && !isUnitSpottedByFog(u, 'player', this.fog, this.flares)) {
        continue;
      }
      const d = dist(x, y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        best = { x: u.x, y: u.y };
      }
    }
    if (!best) {
      return team === 'player' ? this.map.enemyHq : this.map.playerHq;
    }
    return best;
  }

  private fireProjectileFrom(
    team: Team,
    sourceId: string,
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    kind: 'bullet' | 'sniper_round' | 'autocannon' | 'shell' | 'rpg' | 'thermobaric',
    damage: number,
    antiArmor: number,
    suppressionPower: number,
    splashRadius: number,
    forceFire = false
  ) {
    const dx = tx - sx;
    const dy = ty - sy;
    const d = Math.hypot(dx, dy) || 1;
    const speed =
      kind === 'sniper_round'
        ? 860
        : kind === 'bullet'
          ? 680
          : kind === 'autocannon'
            ? 540
            : kind === 'shell'
              ? 490
              : kind === 'thermobaric'
                ? 300
                : 320;
    const maxLife = Math.max(0.08, (d / speed) * 1.08);

    this.projectiles.push({
      id: `p_${this.nextId++}`,
      team,
      kind,
      x: sx,
      y: sy,
      z: 10,
      startX: sx,
      startY: sy,
      targetX: tx,
      targetY: ty,
      vx: (dx / d) * speed,
      vy: (dy / d) * speed,
      vz: 0,
      speed,
      damage,
      splashRadius,
      antiArmor,
      suppressionPower,
      life: maxLife,
      maxLife,
      progress: 0,
      sourceId,
      apsInterceptable: kind === 'rpg',
      ignoreCoverFraction: kind === 'thermobaric' ? 0.72 : undefined,
      forceFire,
    });

    if (this.audioEnabled) {
      if (kind === 'sniper_round') combatAudio.playSniperCrack();
      else if (kind === 'bullet') combatAudio.playRifle();
      else if (kind === 'autocannon') combatAudio.playAutocannon();
      else if (kind === 'shell') combatAudio.playTankCannon();
      else combatAudio.playAutocannon();
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.progress = clamp(1 - p.life / p.maxLife, 0, 1);

      const isArcing =
        p.kind === 'grenade' ||
        p.kind === 'gl_grenade' ||
        p.kind === 'gmg_grenade' ||
        p.kind === 'drop_grenade' ||
        p.kind === 'mortar' ||
        p.kind === 'javelin' ||
        p.kind === 'smoke_canister';

      if (isArcing) {
        p.x = p.startX + (p.targetX - p.startX) * p.progress;
        p.y = p.startY + (p.targetY - p.startY) * p.progress;
        if (p.kind === 'drop_grenade') {
          p.z = (1 - p.progress * p.progress) * (p.arcHeight ?? 60);
        } else if (p.kind === 'mortar' && p.sourceId.startsWith('tel_')) {
          p.z = (1 - p.progress) * 240;
        } else if (p.kind === 'javelin') {
          // Steep top-attack loft profile that plunges onto vehicle roof!
          p.z = Math.sin(Math.pow(p.progress, 0.78) * Math.PI) * (p.arcHeight ?? 128) + 6;
          if (Math.random() < 0.8) {
            this.spawnParticle({
              kind: 'smoke',
              x: p.x,
              y: p.y,
              z: p.z,
              vx: (Math.random() - 0.5) * 8,
              vy: (Math.random() - 0.5) * 8,
              vz: 4,
              size: 4.5,
              grow: 5,
              maxLife: 0.42,
              color: '#e2e8f0',
              alpha: 0.65,
            });
          }
        } else {
          p.z = Math.sin(p.progress * Math.PI) * (p.arcHeight ?? 52) + 4;
        }
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if ((p.kind === 'rpg' || p.kind === 'thermobaric') && Math.random() < 0.72) {
          this.spawnParticle({
            kind: p.kind === 'thermobaric' ? 'ember' : 'smoke',
            x: p.x,
            y: p.y,
            z: 10,
            vx: (Math.random() - 0.5) * 12,
            vy: (Math.random() - 0.5) * 12,
            vz: 6,
            size: p.kind === 'thermobaric' ? 4 : 5,
            grow: p.kind === 'thermobaric' ? -1 : 5,
            maxLife: 0.42,
            color: p.kind === 'thermobaric' ? '#fb923c' : '#d4cec4',
            alpha: 0.78,
          });
        }
      }

      // APS Hard-Kill interception on incoming RPG rockets!
      if (p.apsInterceptable) {
        const apsCandidates = this.unitHash.queryRect(p.x - 42, p.y - 42, p.x + 42, p.y + 42, this.targetScanScratch);
        const apsVeh = apsCandidates.find(
          (u) =>
            u.team !== p.team &&
            u.isVehicle &&
            u.posture !== 'dead' &&
            u.apsCharges > 0 &&
            u.apsCooldown <= 0 &&
            dist(u.x, u.y, p.x, p.y) <= 42
        );
        if (apsVeh) {
          apsVeh.apsCharges -= 1;
          apsVeh.apsCooldown = 5.5;
          apsVeh.apsFlashTimer = 0.5;
          apsVeh.calloutText = 'APS INTERCEPT!';
          apsVeh.calloutTimer = 1.4;
          this.spawnBurst(p.x, p.y, 12, 'aps', 10);
          this.spawnBurst(p.x, p.y, 12, 'spark', 6);
          this.stats.apsIntercepts += 1;
          this.logBattleEvent(
            'aps',
            `${apsVeh.team === 'player' ? 'Friendly' : 'Hostile'} ${UNIT_BLUEPRINTS[apsVeh.kind].name} APS intercepted AT rocket`,
            apsVeh.team
          );
          if (this.audioEnabled) combatAudio.playApsIntercept();
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      if (!isArcing) {
        let hit = false;
        for (const ugv of this.ugvs) {
          if (ugv.team === p.team || ugv.exploded) continue;
          if (dist(p.x, p.y, ugv.x, ugv.y) <= 15) {
            ugv.hp -= p.damage * (p.antiArmor >= 1 ? 1.5 : 0.85);
            this.spawnBurst(p.x, p.y, 6, 'spark', 4);
            hit = true;
            break;
          }
        }
        if (!hit) {
          const hitCandidates = this.unitHash.queryRect(
            p.x - 48,
            p.y - 48,
            p.x + 48,
            p.y + 48,
            this.projUnitScratch
          );
          for (const u of hitCandidates) {
            if (u.team === p.team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
            if (dist(p.x, p.y, u.x, u.y) <= u.radius + 7) {
              if (p.splashRadius > 0) {
                this.detonateExplosion(
                  p.x,
                  p.y,
                  p.splashRadius,
                  p.damage,
                  p.antiArmor,
                  p.suppressionPower,
                  p.team,
                  p.kind === 'shell' || p.kind === 'thermobaric',
                  {
                    ignoreCoverFraction: p.ignoreCoverFraction,
                    thermobaric: p.kind === 'thermobaric',
                  }
                );
              } else {
                this.applyDamageToUnit(u, p.damage, p.antiArmor, p.suppressionPower, p.startX, p.startY, false);
                this.spawnBurst(p.x, p.y, 10, u.isVehicle ? 'spark' : 'tracer_hit', 4);
              }
              hit = true;
              break;
            }
          }
        }
        if (!hit) {
          for (const c of this.queryCoversNear(p.x, p.y, 36)) {
            if (c.kind !== 'fuel_tank' || c.destroyed || c.hp <= 0) continue;
            if (dist(p.x, p.y, c.x, c.y) <= c.radius + 5) {
              c.hp -= p.damage * (p.antiArmor >= 0.8 ? 1.5 : 1.0);
              this.spawnBurst(p.x, p.y, 12, 'spark', 5);
              if (c.hp <= 0 && !c.destroyed) {
                this.triggerFuelTankExplosion(c, p.team, 0);
              }
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      if (p.life <= 0) {
        if (p.kind === 'smoke_canister') {
          this.smokes.push({
            id: `msmk_${this.nextId++}`,
            x: p.x,
            y: p.y,
            radius: 76,
            life: 13,
            maxLife: 13,
          });
          this.markSceneMutated();
          this.spawnBurst(p.x, p.y, 10, 'smoke', 12);
          if (this.audioEnabled) combatAudio.playFlarePop();
        } else if (p.splashRadius > 0) {
          this.detonateExplosion(
            p.x,
            p.y,
            p.splashRadius,
            p.damage,
            p.antiArmor,
            p.suppressionPower,
            p.team,
            p.kind === 'mortar' || p.kind === 'shell' || p.kind === 'javelin' || p.kind === 'thermobaric',
            {
              airburst: p.airburst,
              ignoreCoverFraction: p.ignoreCoverFraction,
              topAttack: p.topAttack,
              thermobaric: p.kind === 'thermobaric',
              noCrater: !!p.airburst,
            }
          );
        } else {
          // Force Fire direct-fire rounds suppress unseen enemies in smoke/forests & damage cover/fuel tanks
          if (p.forceFire) {
            const ffUnits = this.unitHash.queryRect(
              p.x - 72,
              p.y - 72,
              p.x + 72,
              p.y + 72,
              this.projUnitScratch
            );
            for (const u of ffUnits) {
              if (u.team === p.team || u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
              const d = dist(p.x, p.y, u.x, u.y);
              if (d <= 36 + u.radius) {
                const factor = clamp(1 - d / (40 + u.radius), 0.3, 1);
                this.applyDamageToUnit(
                  u,
                  p.damage * 0.45 * factor,
                  p.antiArmor,
                  p.suppressionPower * 1.15 * factor,
                  p.startX,
                  p.startY,
                  false
                );
              }
            }
            for (const c of this.queryCoversNear(p.x, p.y, 36)) {
              if (c.destroyed || c.hp <= 0 || c.kind === 'crater' || c.kind === 'ditch') continue;
              if (distanceToCover(p.x, p.y, c).dist <= 26) {
                const mult = c.kind === 'fuel_tank' ? 1.4 : c.kind === 'hedgerow' ? 0.85 : 0.45;
                c.hp -= p.damage * mult;
                if (c.hp <= 0) {
                  if (c.kind === 'fuel_tank') {
                    this.triggerFuelTankExplosion(c, p.team, 0);
                  } else if (c.kind === 'hedgerow') {
                    c.hp = 0;
                    c.destroyed = true;
                    c.blocksSight = false;
                    this.markSceneMutated();
                  } else if (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox') {
                    this.evacuateBuilding(c.id, true);
                    c.destroyed = true;
                    c.hp = 9999;
                    c.protection = 0.4;
                    c.blocksSight = false;
                    this.patchNavigationRegion(coverNavBounds(c));
                  } else {
                    c.hp = 0;
                    c.destroyed = true;
                    this.patchNavigationRegion(coverNavBounds(c));
                  }
                }
                break;
              }
            }
          }
          this.spawnBurst(p.x, p.y, 2, 'dirt', 3);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private triggerFuelTankExplosion(c: CoverObject, sourceTeam: Team, chainDepth: number) {
    if (c.destroyed) return;
    c.destroyed = true;
    c.hp = 0;
    c.blocksSight = false;
    c.protection = 0.18;
    this.markSceneMutated();
    this.decalQueue.push({ kind: 'crater', x: c.x, y: c.y, radius: 34 });
    this.spawnBurst(c.x, c.y, 22, 'fire', 26);
    this.spawnBurst(c.x, c.y, 26, 'smoke', 20);
    this.spawnBurst(c.x, c.y, 18, 'debris', 18);
    if (chainDepth === 0) {
      this.setAlert('FUEL DEPOT DETONATED!');
    }
    if (chainDepth < 6) {
      this.detonateExplosion(c.x, c.y, 128, 285, 2.0, 92, sourceTeam, true, {
        chainDepth: chainDepth + 1,
      });
    }
  }

  public detonateExplosion(
    wx: number,
    wy: number,
    radius: number,
    damage: number,
    antiArmor: number,
    suppression: number,
    sourceTeam: Team,
    heavy: boolean,
    options?: {
      airburst?: boolean;
      ignoreCoverFraction?: number;
      topAttack?: boolean;
      thermobaric?: boolean;
      noCrater?: boolean;
      chainDepth?: number;
    }
  ) {
    const isAirburst = !!options?.airburst;
    const isThermobaric = !!options?.thermobaric;
    const isTopAttack = !!options?.topAttack;
    const ignoreCoverFraction = options?.ignoreCoverFraction ?? 0;

    this.rebuildUnitHash();
    const blastUnits: Unit[] = [];
    this.unitHash.queryRect(wx - radius - 40, wy - radius - 40, wx + radius + 40, wy + radius + 40, blastUnits);
    for (const u of blastUnits) {
      if (u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
      const d = dist(wx, wy, u.x, u.y);
      if (d > radius + u.radius) continue;
      const falloff = clamp(1 - d / (radius + u.radius), 0.25, 1);
      const ff = u.team === sourceTeam ? 0.18 : 1.0;
      this.applyDamageToUnit(
        u,
        damage * falloff * ff,
        antiArmor,
        suppression * falloff * (isThermobaric ? 1.35 : 1),
        wx,
        wy,
        heavy,
        {
          ignoreCoverFraction,
          topAttack: isTopAttack,
          thermobaric: isThermobaric,
        }
      );
    }

    // Heavy explosives can damage and collapse destructible bridges on River Crossing!
    if ((heavy || antiArmor >= 1.2) && !isAirburst) {
      for (const b of this.bridges) {
        if (b.destroyed) continue;
        if (dist(wx, wy, b.x, b.y) <= b.halfLength + radius * 0.7) {
          b.hp -= damage * 1.15;
          if (b.hp <= 0) {
            b.hp = 0;
            b.destroyed = true;
            this.patchNavigationRegion(bridgeNavBounds(b));
            this.spawnBurst(b.x, b.y, 14, 'debris', 18);
            this.spawnBurst(b.x, b.y, 6, 'water', 16);
            this.setAlert(`${b.name} COLLAPSED!`);
            this.logBattleEvent('bridge', `${b.name} destroyed by heavy ordnance!`);
            if (this.audioEnabled) combatAudio.playBridgeCollapse();
            for (const u of this.units) {
              if (u.posture === 'dead' || u.mountedInId) continue;
              if (dist(u.x, u.y, b.x, b.y) <= b.halfLength * 0.85) {
                this.killUnitPermanently(u);
              }
            }
          }
        }
      }
    }

    // Large ground blasts physically breach trenches, cave in dugouts & pillboxes, shatter dragon's teeth,
    // flatten trees, collapse buildings & railcars into rubble! (Airbursts spare terrain/trenches!)
    if (!isAirburst) {
      const structuralMult = heavy ? 1.85 : antiArmor >= 1.2 ? 1.35 : 0.42;
      const blastCoverRadius = heavy ? radius * 1.25 : radius;
      let navDirtyBounds: NavBounds | null = null;
      const blastCovers: CoverObject[] = [];
      this.getCoverHash().queryRect(
        wx - blastCoverRadius - 48,
        wy - blastCoverRadius - 48,
        wx + blastCoverRadius + 48,
        wy + blastCoverRadius + 48,
        blastCovers
      );

      for (const c of blastCovers) {
        if (
          c.hp <= 0 ||
          c.kind === 'crater' ||
          c.kind === 'ditch' ||
          c.kind === 'rock_ridge' ||
          c.kind === 'embankment' ||
          c.kind === 'sunken_road'
        ) {
          continue;
        }
        if (
          c.destroyed &&
          (c.kind === 'trench' ||
            c.kind === 'dugout' ||
            c.kind === 'pillbox' ||
            c.kind === 'building' ||
            c.kind === 'railcar' ||
            c.kind === 'fuel_tank' ||
            c.kind === 'hedgerow')
        ) {
          continue;
        }
        const d = distanceToCover(wx, wy, c).dist;
        if (d > blastCoverRadius) continue;
        const falloff = clamp(1 - d / blastCoverRadius, 0.32, 1);

        // Reinforced Pillboxes shrug off light grenades/shrapnel — require heavy HE, ATGM, or Thermobaric!
        if (c.kind === 'pillbox' && !heavy && antiArmor < 1.25 && !isThermobaric) {
          continue;
        }
        // Concrete Dragon's Teeth require heavy HE or strong anti-armor blasts to breach
        if (c.kind === 'dragons_teeth' && !heavy && antiArmor < 1.35) {
          c.hp -= damage * 0.12 * falloff;
          continue;
        }

        const kindResist =
          c.kind === 'fuel_tank'
            ? 1.35
            : c.kind === 'pillbox'
              ? isThermobaric
                ? 1.15
                : 0.72
              : !heavy &&
                  antiArmor < 1.2 &&
                  (c.kind === 'trench' || c.kind === 'dugout' || c.kind === 'building' || c.kind === 'railcar')
                ? 0.25
                : 1.0;
        c.hp -= damage * structuralMult * kindResist * falloff;

        if (c.hp <= 0) {
          const cx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
          const cy = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
          if (c.kind === 'fuel_tank') {
            this.triggerFuelTankExplosion(c, sourceTeam, options?.chainDepth ?? 0);
          } else if (c.kind === 'hedgerow') {
            c.hp = 0;
            c.destroyed = true;
            c.blocksSight = false;
            this.markSceneMutated();
            this.spawnBurst(cx, cy, 10, 'debris', 12);
          } else if (c.kind === 'tree') {
            c.kind = 'fallen_tree';
            c.hp = 190;
            c.maxHp = 190;
            c.protection = 0.4;
            c.radius = 12;
            c.x2 = c.x + (Math.random() - 0.5) * 38;
            c.y2 = c.y + (Math.random() - 0.5) * 38;
            this.markCoversMutated(true);
            this.spawnBurst(c.x, c.y, 12, 'debris', 12);
          } else if (c.kind === 'fallen_tree') {
            c.hp = 0;
            c.destroyed = true;
            this.spawnBurst(cx, cy, 8, 'debris', 10);
          } else if (c.kind === 'trench') {
            c.destroyed = true;
            c.hp = 9999;
            c.protection = 0.28;
            c.hasCamoNet = false;
            c.hasAmmoCrates = false;
            this.decalQueue.push({ kind: 'crater', x: cx, y: cy, radius: 26 });
            this.spawnBurst(cx, cy, 12, 'dirt', 18);
            this.spawnBurst(cx, cy, 14, 'debris', 16);
            this.spawnBurst(cx, cy, 16, 'smoke', 12);
            if (this.audioEnabled) combatAudio.playBridgeCollapse();
          } else if (c.kind === 'dugout' || c.kind === 'pillbox') {
            this.evacuateBuilding(c.id, true);
            c.destroyed = true;
            c.hp = 9999;
            c.protection = 0.34;
            c.blocksSight = false;
            c.hasCamoNet = false;
            c.hasAmmoCrates = false;
            navDirtyBounds = mergeNavBounds(navDirtyBounds, coverNavBounds(c));
            this.decalQueue.push({ kind: 'crater', x: c.x, y: c.y, radius: 30 });
            this.spawnBurst(c.x, c.y, 18, 'debris', 24);
            this.spawnBurst(c.x, c.y, 14, 'dirt', 18);
            this.spawnBurst(c.x, c.y, 20, 'smoke', 16);
            if (this.audioEnabled) combatAudio.playBridgeCollapse();
          } else if (c.kind === 'building') {
            this.evacuateBuilding(c.id, true);
            c.destroyed = true;
            c.hp = 9999;
            c.protection = 0.42;
            c.blocksSight = false;
            navDirtyBounds = mergeNavBounds(navDirtyBounds, coverNavBounds(c));
            this.spawnBurst(c.x, c.y, 24, 'debris', 24);
            this.spawnBurst(c.x, c.y, 22, 'smoke', 18);
            if (this.audioEnabled) combatAudio.playBridgeCollapse();
            if (c.volatileFuel) {
              this.spawnBurst(c.x, c.y, 22, 'fire', 26);
              this.setAlert('GAS STATION FUEL PUMPS DETONATED!');
              this.logBattleEvent('mine', 'Gas station fuel pumps detonated in secondary blast', sourceTeam);
              if ((options?.chainDepth ?? 0) < 4) {
                this.detonateExplosion(c.x, c.y, 118, 220, 1.5, 78, sourceTeam, true, {
                  chainDepth: (options?.chainDepth ?? 0) + 1,
                });
              }
            }
          } else if (c.kind === 'railcar') {
            c.destroyed = true;
            c.hp = 9999;
            c.protection = 0.42;
            c.blocksSight = false;
            navDirtyBounds = mergeNavBounds(navDirtyBounds, coverNavBounds(c));
            this.spawnBurst(c.x, c.y, 18, 'fire', 14);
            this.spawnBurst(c.x, c.y, 18, 'debris', 20);
            this.spawnBurst(c.x, c.y, 20, 'smoke', 16);
            if (this.audioEnabled) combatAudio.playBridgeCollapse();
          } else if (c.kind === 'dragons_teeth') {
            c.hp = 0;
            c.destroyed = true;
            navDirtyBounds = mergeNavBounds(navDirtyBounds, coverNavBounds(c));
            this.spawnBurst(cx, cy, 12, 'debris', 16);
            this.spawnBurst(cx, cy, 8, 'smoke', 10);
          } else if (c.kind === 'sandbag' || c.kind === 'wall') {
            if (!c.destroyed) {
              c.destroyed = true;
              c.hp = 180;
              c.protection = 0.24;
              c.hasAmmoCrates = false;
              this.spawnBurst(cx, cy, 10, 'debris', 12);
            } else {
              c.hp = 0;
              this.spawnBurst(cx, cy, 8, 'dirt', 10);
            }
          } else {
            c.hp = 0;
            c.destroyed = true;
            this.spawnBurst(cx, cy, 12, 'debris', 14);
          }
        }
      }
      if (navDirtyBounds) {
        this.patchNavigationRegion(navDirtyBounds);
      }
    }

    if (heavy && !isAirburst && !options?.noCrater) {
      this.decalQueue.push({ kind: 'crater', x: wx, y: wy, radius: Math.min(34, radius * 0.46) });
      const nearCrater = this.queryCoversNear(wx, wy, 40).some(
        (c) => (c.kind === 'crater' || c.kind === 'trench') && dist(c.x, c.y, wx, wy) < 34
      );
      if (!nearCrater && !isPointInDeepWater(wx, wy, this.map.waterZones, this.bridges, false, this.map.riverIslands)) {
        this.covers.push({
          id: `crt_${this.nextId++}`,
          kind: 'crater',
          x: wx,
          y: wy,
          radius: 20,
          hp: 9999,
          maxHp: 9999,
          protection: 0.5,
          directional: false,
          blocksSight: false,
        });
        this.markCoversMutated(false);
      }
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.018);
      if (this.shakeEnabled) {
        this.cameraTrauma = Math.min(0.42, this.cameraTrauma + 0.14);
      }
    } else if (!isAirburst) {
      this.decalQueue.push({ kind: 'scorch', x: wx, y: wy, radius: radius * 0.4 });
      if (this.shakeEnabled) {
        this.cameraTrauma = Math.min(0.32, this.cameraTrauma + 0.05);
      }
    } else if (this.shakeEnabled) {
      this.cameraTrauma = Math.min(0.36, this.cameraTrauma + 0.08);
    }

    const burstZ = isAirburst ? 44 : 8;
    this.spawnBurst(wx, wy, burstZ, 'fire', heavy || isThermobaric ? 14 : 7);
    this.spawnBurst(wx, wy, burstZ + 4, 'smoke', heavy ? 15 : 8);
    if (heavy || isThermobaric || isAirburst) {
      this.spawnBurst(wx, wy, burstZ + 6, 'ember', isThermobaric ? 16 : 10);
    }
    if (isAirburst) {
      this.spawnBurst(wx, wy, burstZ, 'aps', 10);
    } else {
      this.spawnBurst(wx, wy, 4, 'dirt', heavy ? 14 : 8);
    }
    if (this.audioEnabled) combatAudio.playExplosion(heavy);
  }

  public applyDamageToUnit(
    u: Unit,
    rawDamage: number,
    antiArmor: number,
    suppression: number,
    srcX: number,
    srcY: number,
    isHeavyExplosive: boolean,
    options?: {
      ignoreCoverFraction?: number;
      topAttack?: boolean;
      thermobaric?: boolean;
    }
  ) {
    if (u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) return;

    let dmg = rawDamage;
    if (u.isVehicle || u.isStructure) {
      const incomingAngle = Math.atan2(srcY - u.y, srcX - u.x);
      let angleDiff = Math.abs(incomingAngle - u.facing);
      if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
      const isFrontHit = !options?.topAttack && angleDiff < Math.PI * 0.38;
      const isRearHit = !options?.topAttack && angleDiff > Math.PI * 0.72;

      // Top-Attack ATGMs (Javelin) plunge onto thin roof armor and BYPASS frontal/side ERA!
      if (options?.topAttack && u.isVehicle) {
        u.calloutText = 'TOP-ATTACK HIT!';
        u.calloutTimer = 1.4;
      } else if (u.isVehicle && antiArmor >= 1.2) {
        // Directional Explosive Reactive Armor (ERA) absorbs shaped-charge / AT hits!
        if (isFrontHit && u.eraFrontHp > 0) {
          const absorbed = Math.min(u.eraFrontHp, rawDamage * 0.65);
          u.eraFrontHp = Math.max(0, u.eraFrontHp - absorbed);
          rawDamage -= absorbed;
          u.calloutText = 'ERA DEFLECT!';
          u.calloutTimer = 1.2;
          this.spawnBurst(u.x, u.y, 14, 'spark', 8);
        } else if (!isFrontHit && !isRearHit && u.eraSideHp > 0) {
          const absorbed = Math.min(u.eraSideHp, rawDamage * 0.6);
          u.eraSideHp = Math.max(0, u.eraSideHp - absorbed);
          rawDamage -= absorbed;
          u.calloutText = 'SIDE ERA!';
          u.calloutTimer = 1.2;
          this.spawnBurst(u.x, u.y, 14, 'spark', 8);
        }
      }

      const aspectMult = options?.topAttack ? 0.28 : isFrontHit ? 1 : isRearHit ? 0.38 : 0.55;
      const effectiveArmor = clamp((u.armor * aspectMult) / Math.max(0.35, antiArmor), 0, 0.85);
      dmg = rawDamage * (1 - effectiveArmor);

      // Vehicle subsystem damage on penetrating AT/heavy hits
      if (u.isVehicle && antiArmor >= 1.15 && dmg >= 36) {
        const roll = Math.random();
        if (!isFrontHit && !u.tracksDamaged && roll < 0.32) {
          u.tracksDamaged = true;
          u.calloutText = 'TRACKED!';
          u.calloutTimer = 1.8;
          if (this.audioEnabled && u.team === 'player') combatAudio.playRadioCue('alert');
        } else if (isRearHit && !u.engineDamaged && roll < 0.65) {
          u.engineDamaged = true;
          u.calloutText = 'ENGINE HIT!';
          u.calloutTimer = 1.8;
        } else if (!u.turretDamaged && roll < 0.22) {
          u.turretDamaged = true;
          u.calloutText = 'TURRET JAMMED!';
          u.calloutTimer = 1.8;
        }
      }
    } else {
      const ignoreFrac = clamp(options?.ignoreCoverFraction ?? 0, 0, 0.9);
      const effectiveCoverBonus = u.coverBonus * (1 - ignoreFrac);
      const coverEff = isHeavyExplosive ? effectiveCoverBonus * 0.52 : effectiveCoverBonus;
      const proneEff = u.posture === 'prone' ? 0.18 : 0;
      const bodyArmor = u.armor > 0 ? clamp(u.armor * (1 / Math.max(0.5, antiArmor)), 0, 0.45) : 0;
      dmg = rawDamage * (1 - Math.min(0.86, coverEff + proneEff)) * (1 - bodyArmor);
      const supMitigation = 1 - effectiveCoverBonus * 0.55;
      const supGain = suppression * supMitigation;
      u.suppression = clamp(u.suppression + supGain, 0, 100);
      const flankShock = (u.flanked ? 1.6 : 1.0) * (options?.thermobaric ? 1.45 : 1.0);
      u.morale = clamp(u.morale - supGain * 0.2 * flankShock, 0, 100);
    }

    u.hp -= Math.max(1, dmg);
    u.hitFlash = 1;

    if (u.hp <= 0) {
      if (u.garrisonedInId) {
        const b = this.getCoverById().get(u.garrisonedInId);
        if (b && b.occupantIds) {
          b.occupantIds = b.occupantIds.filter((id) => id !== u.id);
          if (b.occupantIds.length === 0) b.garrisonTeam = undefined;
        }
        u.garrisonedInId = null;
      }

      if (!u.isVehicle && !u.isStructure && (!isHeavyExplosive || rawDamage < 115)) {
        u.hp = 0;
        u.posture = 'downed';
        u.bleedoutTimer = 26;
        u.healProgress = 0;
        u.moveTarget = null;
        u.attackMoveTarget = null;
        u.waypoints = [];
        u.selected = false;
        u.calloutText = 'MEDIC!';
        u.calloutTimer = 2.6;
        this.decalQueue.push({ kind: 'blood', x: u.x, y: u.y, radius: 7 });
      } else {
        this.killUnitPermanently(u);
      }
    }
  }

  private killUnitPermanently(u: Unit) {
    u.hp = 0;
    u.posture = 'dead';
    u.selected = false;
    u.koTimer = 0.45;
    if (u.draggingUnitId) {
      const p = this.getUnitById().get(u.draggingUnitId);
      if (p) p.rescuerId = null;
      u.draggingUnitId = null;
    }

    if (u.isVehicle && u.passengerIds.length > 0) {
      this.dismountVehicle(u.id, true);
    }

    if (u.garrisonedInId) {
      const b = this.getCoverById().get(u.garrisonedInId);
      if (b && b.occupantIds) {
        b.occupantIds = b.occupantIds.filter((id) => id !== u.id);
        if (b.occupantIds.length === 0) b.garrisonTeam = undefined;
      }
      u.garrisonedInId = null;
    }

    this.recordUnitLost(u.team, u.kind);

    // Nearby friendly infantry suffer morale shock when a comrade falls
    for (const ally of this.units) {
      if (
        ally.team === u.team &&
        ally.id !== u.id &&
        !ally.isVehicle &&
        !ally.isStructure &&
        ally.posture !== 'dead' &&
        dist(ally.x, ally.y, u.x, u.y) <= 115
      ) {
        ally.morale = Math.max(0, ally.morale - 14);
      }
    }

    if (u.team === 'enemy') {
      this.stats.enemiesNeutralized += 1;
    } else if (!u.isStructure) {
      this.stats.soldiersLost += 1;
    }

    if (u.isVehicle) {
      this.logBattleEvent(
        'kill',
        `${u.team === 'player' ? 'Friendly' : 'Hostile'} ${UNIT_BLUEPRINTS[u.kind].name} destroyed`,
        u.team === 'player' ? 'enemy' : 'player'
      );
      this.covers.push({
        id: `wrk_${this.nextId++}`,
        kind: 'wreck',
        x: u.x,
        y: u.y,
        radius: u.radius,
        hp: 850,
        maxHp: 850,
        protection: 0.62,
        directional: true,
        blocksSight: false,
      });
      this.markCoversMutated(false);
      this.decalQueue.push({ kind: 'scorch', x: u.x, y: u.y, radius: 26 });
      this.spawnBurst(u.x, u.y, 10, 'fire', 16);
      this.spawnBurst(u.x, u.y, 16, 'smoke', 18);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.024);
      if (this.shakeEnabled) {
        this.cameraTrauma = Math.min(0.45, this.cameraTrauma + 0.16);
      }
      if (this.audioEnabled) combatAudio.playExplosion(true);
    }
  }

  private updateSectors(_dt: number) {
    // Pure Combat Sandbox: capture points removed; frontline bar reflects live combat strength balance
    this.dominanceOwner = null;
    this.dominanceTimer = 0;
    this.recomputeFrontline();
  }

  private recomputeFrontline() {
    const pPower = this.computeTeamCombatPower('player');
    const ePower = this.computeTeamCombatPower('enemy');
    const total = pPower + ePower;
    this.frontlinePct =
      total <= 0.01 ? 50 : clamp(Math.round((pPower / total) * 100), 0, 100);
  }

  /** Computes weighted combat power for a team (armor, heavy weapons, infantry HP). */
  private computeTeamCombatPower(team: Team): number {
    let power = 0;
    for (const u of this.units) {
      if (u.team !== team || u.isStructure || u.posture === 'dead' || u.posture === 'downed') continue;
      const hpFrac = clamp(u.hp / Math.max(1, u.maxHp), 0.15, 1);
      const baseWeight =
        u.kind === 'tank'
          ? 9.5
          : u.kind === 'ifv'
            ? 6.2
            : u.kind === 'apc_truck' || u.kind === 'technical'
              ? 3.4
              : u.kind === 'mortar_team' || u.kind === 'gmg_team' || u.kind === 'hmg_team'
                ? 2.8
                : u.kind === 'at_trooper' || u.kind === 'sniper'
                  ? 2.2
                  : 1.4;
      power += baseWeight * hpFrac;
    }
    return power;
  }

  /** Computes local enemy-vs-player combat strength ratio around a unit within `radius`. */
  private computeLocalForceRatio(u: Unit, radius = 380): { ratio: number; nearestThreat: Unit | null } {
    let friendly = 0;
    let hostile = 0;
    let nearestThreat: Unit | null = null;
    let nearestDist = Infinity;

    this.ensureUnitHash();
    const forceCandidates = this.unitHash.queryRect(
      u.x - radius,
      u.y - radius,
      u.x + radius,
      u.y + radius,
      this.targetScanScratch
    );
    for (const other of forceCandidates) {
      if (other.isStructure || other.posture === 'dead' || other.posture === 'downed' || other.mountedInId) {
        continue;
      }
      const d = dist(u.x, u.y, other.x, other.y);
      if (d > radius) continue;
      const w =
        other.kind === 'tank'
          ? 9
          : other.kind === 'ifv'
            ? 6
            : other.isVehicle
              ? 3.2
              : other.kind === 'hmg_team' || other.kind === 'gmg_team'
                ? 2.5
                : 1.4;
      const val = w * clamp(other.hp / Math.max(1, other.maxHp), 0.2, 1);
      if (other.team === u.team) {
        friendly += val;
      } else {
        hostile += val;
        if (d < nearestDist) {
          nearestDist = d;
          nearestThreat = other;
        }
      }
    }
    if (hostile <= 0.01) return { ratio: 99, nearestThreat: null };
    return { ratio: friendly / hostile, nearestThreat };
  }

  /** Finds an intact fallback trench, dugout, or building positioned closer to Enemy HQ than `u`. */
  private findEnemyFallbackCover(u: Unit, minStepBack = 70): CoverObject | null {
    const chained = this.findFallbackChainCover(u, minStepBack);
    if (chained) return chained;
    const hq = this.map.enemyHq;
    const curDistHq = dist(u.x, u.y, hq.x, hq.y);
    let best: CoverObject | null = null;
    let bestScore = -Infinity;

    for (const c of this.covers) {
      if (c.destroyed || c.hp <= 0) continue;
      if (c.kind !== 'dugout' && c.kind !== 'pillbox' && c.kind !== 'building' && c.kind !== 'trench') continue;
      if (u.isVehicle && c.kind !== 'trench') continue;
      if (!u.isVehicle && (c.kind === 'building' || c.kind === 'dugout' || c.kind === 'pillbox')) {
        if (!this.canUnitGarrisonBuilding(u, c)) continue;
      }
      const cx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
      const cy = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
      const dHq = dist(cx, cy, hq.x, hq.y);
      if (dHq > curDistHq - minStepBack) continue;
      const dFromUnit = dist(u.x, u.y, cx, cy);
      if (dFromUnit > 920) continue;
      const typeBonus = c.kind === 'pillbox' ? 165 : c.kind === 'dugout' ? 140 : c.kind === 'building' ? 115 : 85;
      const score = typeBonus - dFromUnit * 0.22 - Math.abs(dFromUnit - 320) * 0.12;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  private popEnemyDefensiveSmoke(u: Unit) {
    if (!u.canPopSmoke || u.smokeCooldown > 0) return;
    u.smokeCooldown = 26;
    this.smokes.push({
      id: `esmoke_${this.nextId++}`,
      x: u.x - 18,
      y: u.y + 18,
      radius: 78,
      life: 13,
      maxLife: 13,
    });
    this.markSceneMutated();
    u.calloutText = 'SMOKE & FALLBACK';
    u.calloutTimer = 1.6;
  }

  public rebuildDefensePlan(): void {
    this.defensePlan = buildDefensePlan(this.map, this.covers);
    this.spMonitor.reset(this.defensePlan);
    this.caManager.reset();
    this.garrisonPicker.clear();
    this.caView = null;
  }

  private coverByIdCache: Map<string, CoverObject> | null = null;
  private coverByIdSource: CoverObject[] | null = null;

  /** Revision-safe id→unit index; rebuilt lazily on array replacement, mutation revision, or size/endpoint drift. */
  public getUnitById(): Map<string, Unit> {
    const len = this.units.length;
    if (
      !this.unitByIdCache ||
      this.unitByIdSource !== this.units ||
      this.unitByIdRevision !== this.unitsRevision ||
      this.unitByIdCache.size !== len ||
      (len > 0 && (!this.unitByIdCache.has(this.units[0].id) || !this.unitByIdCache.has(this.units[len - 1].id)))
    ) {
      const map = new Map<string, Unit>();
      for (const u of this.units) map.set(u.id, u);
      this.unitByIdCache = map;
      this.unitByIdSource = this.units;
      this.unitByIdRevision = this.unitsRevision;
    }
    return this.unitByIdCache;
  }

  /** Revision-safe id→cover index; rebuilt lazily on array replacement, mutation revision, or size/endpoint drift. */
  public getCoverById(): Map<string, CoverObject> {
    const len = this.covers.length;
    if (
      !this.coverByIdCache ||
      this.coverByIdSource !== this.covers ||
      this.coverByIdRevision !== this.coversRevision ||
      this.coverByIdCache.size !== len ||
      (len > 0 && (!this.coverByIdCache.has(this.covers[0].id) || !this.coverByIdCache.has(this.covers[len - 1].id)))
    ) {
      const map = new Map<string, CoverObject>();
      for (const c of this.covers) map.set(c.id, c);
      this.coverByIdCache = map;
      this.coverByIdSource = this.covers;
      this.coverByIdRevision = this.coversRevision;
    }
    return this.coverByIdCache;
  }

  private caView: CounterattackView | null = null;

  private spStateMap(): Map<string, StrongpointState> {
    const states = new Map<string, StrongpointState>();
    for (const [id, entry] of this.spMonitor.states) states.set(id, entry.state);
    return states;
  }

  private makeOccupancyFn(): (coverId: string) => number {
    const occupancy = new Map<string, number>();
    for (const c of this.covers) {
      const n = c.occupantIds?.length ?? 0;
      if (n > 0) occupancy.set(c.id, n);
    }
    return (coverId: string) => occupancy.get(coverId) ?? 0;
  }

  private buildCaView(): CounterattackView {
    if (this.caView && this.caView.units === this.units && this.caView.covers === this.covers) return this.caView;
    const sim = this;
    this.caView = {
      units: this.units,
      covers: this.covers,
      get playing() {
        return sim.phase === 'playing';
      },
      get posture() {
        return sim.enemyPosture;
      },
      get caAggression() {
        return sim.enemyCaAggression;
      },
      localPower: (team, x, y, radius) => {
        let pw = 0;
        for (const u of this.units) {
          if (u.team !== team || u.isStructure || u.posture === 'dead' || u.posture === 'downed') continue;
          if (dist(u.x, u.y, x, y) > radius) continue;
          pw += Math.max(20, u.hp) * (u.isVehicle ? 2.2 : 1) * (u.routed ? 0.2 : 1);
        }
        return pw;
      },
      popSmoke: (u) => this.popEnemyDefensiveSmoke(u),
      fireMortar: (x, y) => {
        this.triggerSupportPower('artillery', x, y, 'enemy');
      },
      log: (text) => this.logBattleEvent('position', text, 'enemy'),
      alert: (text) => this.setAlert(text),
    };
    return this.caView;
  }

  private strongpointSnapshot(sp: Strongpoint): StrongpointSnapshot {
    const playerInf = this.units.filter(
      (u) => u.team === 'player' && !u.isStructure && !u.isVehicle && u.posture !== 'dead' && u.posture !== 'downed'
    );
    let weightedLost = 0;
    let weightedTotal = 0;
    let hasDefender = false;

    const coverById = this.getCoverById();
    for (const coverId of sp.keyCoverIds) {
      const c = coverById.get(coverId);
      if (!c || c.destroyed || c.hp <= 0) continue;
      const isTrench = c.kind === 'trench';
      const weight = isTrench
        ? Math.max(24, c.x2 !== undefined ? Math.hypot(c.x2 - c.x, (c.y2 ?? c.y) - c.y) : c.radius * 2)
        : 40;
      weightedTotal += weight;

      let playerOn = false;
      if (isTrench && c.x2 !== undefined && c.y2 !== undefined) {
        for (const p of playerInf) {
          if (dist(p.x, p.y, sp.x, sp.y) > sp.radius + 80) continue;
          if (distPointToSegment(p.x, p.y, c.x, c.y, c.x2, c.y2) <= 24) {
            playerOn = true;
            break;
          }
        }
      } else {
        for (const p of playerInf) {
          if (dist(p.x, p.y, c.x, c.y) <= 24) {
            playerOn = true;
            break;
          }
        }
        if (!playerOn && c.garrisonTeam === 'player' && (c.occupantIds?.length ?? 0) > 0) playerOn = true;
      }
      if (playerOn) weightedLost += weight;
      if (!isTrench && c.garrisonTeam === 'enemy' && (c.occupantIds?.length ?? 0) > 0) hasDefender = true;
    }

    let hostilePower = 0;
    let defenderPower = 0;
    for (const u of this.units) {
      if (u.isStructure || u.posture === 'dead' || u.posture === 'downed') continue;
      if (dist(u.x, u.y, sp.x, sp.y) > sp.radius + 24) continue;
      const pw = Math.max(20, u.hp) * (u.isVehicle ? 2.2 : 1);
      if (u.team === 'player') {
        hostilePower += pw;
      } else if (!u.routed) {
        defenderPower += pw;
        if (dist(u.x, u.y, sp.x, sp.y) <= 90 || u.garrisonedInId) hasDefender = true;
      }
    }

    return {
      id: sp.id,
      lossFraction: weightedTotal > 0 ? weightedLost / weightedTotal : 0,
      hasDefender,
      hostilePower,
      defenderPower,
    };
  }

  private updateDefenseState(): void {
    const plan = this.defensePlan;
    if (!plan) return;

    let cx = 0;
    let cy = 0;
    let contactCount = 0;
    for (const p of this.units) {
      if (p.team !== 'player' || p.isStructure || p.posture === 'dead' || p.posture === 'downed') continue;
      for (const e of this.units) {
        if (e.team !== 'enemy' || e.isStructure || e.posture === 'dead') continue;
        if (dist(p.x, p.y, e.x, e.y) <= Math.max(p.weaponRange, 320)) {
          cx += p.x;
          cy += p.y;
          contactCount++;
          break;
        }
      }
    }
    if (contactCount > 0) {
      this.lastKnownContact = { x: cx / contactCount, y: cy / contactCount };
      this.lastKnownContactTimer = 25;
    } else {
      this.lastKnownContactTimer -= 1;
      if (this.lastKnownContactTimer <= 0) this.lastKnownContact = null;
    }

    const snapshots = plan.strongpoints.map((sp) => this.strongpointSnapshot(sp));
    const events = this.spMonitor.update(snapshots, 1);
    for (const ev of events) {
      const sp = plan.strongpoints.find((s) => s.id === ev.id);
      if (!sp) continue;
      if (ev.to === 'lost') {
        this.logBattleEvent('position', `Strongpoint ${sp.label} lost`, 'enemy');
        this.setAlert(`Strongpoint ${sp.label} lost`);
      } else if (ev.retaken) {
        this.logBattleEvent('position', `Strongpoint ${sp.label} retaken`, 'enemy');
        this.setAlert(`Strongpoint ${sp.label} retaken`);
      }
    }

    this.spRelocTimer -= 1;
    if (this.spRelocTimer <= 0) {
      this.spRelocTimer = 4;
      this.relocateStaleGarrisons();
    }
  }

  private relocateStaleGarrisons(): void {
    const plan = this.defensePlan;
    if (!plan || !this.lastKnownContact) return;
    const occupancyOf = this.makeOccupancyFn();
    const coverById = this.getCoverById();
    for (const u of this.units) {
      if (u.team !== 'enemy' || !u.garrisonedInId || u.routed || u.posture !== 'garrisoned') continue;
      const staggerKey = u.id.charCodeAt(u.id.length - 1) || 0;
      if ((staggerKey + Math.floor(this.elapsedSec)) % 2 !== 0) continue;
      const b = coverById.get(u.garrisonedInId);
      if (!b || b.hp < b.maxHp * 0.35) continue;

      let slot = null;
      let sp = null;
      for (const s of plan.strongpoints) {
        const sl = s.garrisonSlots.find((g) => g.coverId === b.id);
        if (sl) {
          slot = sl;
          sp = s;
          break;
        }
      }
      if (!slot || !sp) continue;

      const align = contactAlignment(slot, sp.expectedThreatBearing, this.lastKnownContact);
      if (align >= 0.5) continue;
      const currentScore = scoreRuntimeSlot(
        slot,
        sp.expectedThreatBearing,
        roleOfKind(u.kind),
        occupancyOf(b.id),
        b.occupantCapacity ?? 4,
        this.lastKnownContact,
        u,
        damageStageOf(b)
      );
      const pick = this.garrisonPicker.pick(
        u,
        plan,
        {
          now: this.elapsedSec,
          covers: this.covers,
          contactPos: this.lastKnownContact,
          occupancyOf,
          coverById,
        },
        700
      );
      if (pick && pick.score > currentScore * 1.25) {
        this.evacuateUnitFromBuilding(u, { silent: true });
        this.garrisonPicker.reserve(u.id, pick.cover.id, this.elapsedSec);
        u.pendingGarrisonBuildingId = pick.cover.id;
        u.moveTarget = { x: pick.slot.x, y: pick.slot.y };
        u.calloutText = 'RELOCATING';
        u.calloutTimer = 1.4;
      }
    }
  }

  private findFallbackChainCover(u: Unit, minStepBack: number): CoverObject | null {
    const plan = this.defensePlan;
    if (!plan) return null;

    let sp: Strongpoint | null = null;
    let bestD = Infinity;
    for (const s of plan.strongpoints) {
      const d = dist(u.x, u.y, s.x, s.y) - s.radius;
      if (d <= 0 && d < bestD) {
        bestD = d;
        sp = s;
      }
    }
    if (!sp) return null;

    const curDistHq = dist(u.x, u.y, this.map.enemyHq.x, this.map.enemyHq.y);
    const visited = new Set<string>();
    let cur: Strongpoint | null = sp;
    while (cur?.fallbackTo && !visited.has(cur.id)) {
      visited.add(cur.id);
      const next = plan.strongpoints.find((s) => s.id === cur!.fallbackTo);
      if (!next) break;
      const candidates = this.covers.filter(
        (c) =>
          next.keyCoverIds.includes(c.id) &&
          !c.destroyed &&
          c.hp > 0 &&
          (c.kind === 'trench' || c.kind === 'dugout' || c.kind === 'pillbox' || c.kind === 'building')
      );
      let bestCover: CoverObject | null = null;
      let bestScore = -Infinity;
      for (const c of candidates) {
        const ccx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
        const ccy = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
        const dHq = dist(ccx, ccy, this.map.enemyHq.x, this.map.enemyHq.y);
        if (dHq > curDistHq - minStepBack) continue;
        const dUnit = dist(u.x, u.y, ccx, ccy);
        if (dUnit > 920) continue;
        if (!u.isVehicle && c.kind !== 'trench' && !this.canUnitGarrisonBuilding(u, c)) continue;
        const score = -dUnit;
        if (score > bestScore) {
          bestScore = score;
          bestCover = c;
        }
      }
      if (bestCover) return bestCover;
      cur = next;
    }
    return null;
  }

  private updateEnemyCommander(dt: number) {
    // ZERO REINFORCEMENTS! OPFOR runs a Two-Echelon Frontline + Mobile Reserve command system on the 6.4km theater.
    this.enemyAiTimer -= dt;
    this.enemySupportTimer -= dt;

    if (this.enemyAiTimer <= 0) {
      this.enemyAiTimer =
        this.enemyPosture === 'delay' ? 3.2 : this.enemyDoctrine === 'mechanized_push' ? 3.8 : 4.4;

      const enemyPower = this.computeTeamCombatPower('enemy');
      const playerPower = this.computeTeamCombatPower('player');
      const powerRatio = enemyPower / Math.max(1, playerPower);

      // Determine theater-level AI state from Pre-Battle Posture + real-time force ratio
      if (this.enemyPosture === 'aggressive') {
        this.enemyAiState = powerRatio >= 0.35 ? 'assault' : 'hold';
      } else if (this.enemyPosture === 'adaptive') {
        if (powerRatio >= 0.88) this.enemyAiState = 'assault';
        else if (powerRatio >= 0.62) this.enemyAiState = 'hold';
        else this.enemyAiState = 'preserve';
      } else if (this.enemyPosture === 'defensive') {
        this.enemyAiState = powerRatio >= 0.55 ? 'hold' : 'preserve';
      } else {
        this.enemyAiState = powerRatio >= 1.15 ? 'hold' : 'preserve';
      }

      const enemyCombat = this.units.filter(
        (u) =>
          u.team === 'enemy' &&
          !u.isStructure &&
          !u.mountedInId &&
          !u.routed &&
          u.posture !== 'dead' &&
          u.posture !== 'downed'
      );
      const playerCombat = this.units.filter(
        (u) =>
          u.team === 'player' &&
          !u.isStructure &&
          !u.mountedInId &&
          u.posture !== 'dead' &&
          u.posture !== 'downed'
      );

      // Evaluate each of the 5 operational frontline lanes for pressure, breaches, and flank opportunities
      const laneThreat: number[] = this.opforFrontlineLanes.map(() => 0);
      const laneDefenders: number[] = this.opforFrontlineLanes.map(() => 0);
      let breachedLane = -1;
      let highestThreatScore = 0;
      let deepestBreachUnit: Unit | null = null;

      for (const e of enemyCombat) {
        if (e.aiEchelon !== 'reserve') {
          const li = clamp(e.aiLaneIndex ?? 2, 0, this.opforFrontlineLanes.length - 1);
          laneDefenders[li]++;
        }
      }

      for (const p of playerCombat) {
        // Player penetration axis: p.x - p.y grows as player pushes NE toward OPFOR's front
        const advAxis = p.x - p.y;
        let nearestLane = 2;
        let nearestLaneDist = Infinity;
        for (let i = 0; i < this.opforFrontlineLanes.length; i++) {
          const d = dist(p.x, p.y, this.opforFrontlineLanes[i].x, this.opforFrontlineLanes[i].y);
          if (d < nearestLaneDist) {
            nearestLaneDist = d;
            nearestLane = i;
          }
        }
        if (nearestLaneDist < 1450 || advAxis >= 600) {
          const threatWeight = (p.isVehicle ? 2.4 : 1) * (advAxis >= 1000 ? 1.8 : 1.0);
          laneThreat[nearestLane] += threatWeight;
          if (advAxis >= 1000 && (!deepestBreachUnit || advAxis > deepestBreachUnit.x - deepestBreachUnit.y)) {
            deepestBreachUnit = p;
          }
        }
      }

      for (let i = 0; i < this.opforFrontlineLanes.length; i++) {
        const deficit = laneThreat[i] - laneDefenders[i] * 0.75;
        if (laneThreat[i] >= 1.5 && (deficit > 0.5 || laneDefenders[i] <= 1)) {
          const score = laneThreat[i] + Math.max(0, deficit) * 1.4;
          if (score > highestThreatScore) {
            highestThreatScore = score;
            breachedLane = i;
          }
        }
      }

      // Check Reserve Commitment Triggers:
      // 1) Frontline lane breached or heavily outnumbered
      // 2) Deep player penetration past OPFOR front axis (x - y >= 1000)
      // 3) Overall OPFOR frontline casualties > 28%
      // 4) Reserve unit directly engaged within 680u
      // 5) Aggressive counterattack window after 42s of battle
      const frontlineAliveCount = enemyCombat.filter((u) => u.aiEchelon !== 'reserve').length;
      const reserveUnits = enemyCombat.filter((u) => u.aiEchelon === 'reserve');
      const uncommittedReserves = reserveUnits.filter((u) => !u.aiReserveCommitted);
      const expectedInitialFrontline = Math.max(1, Math.round(this.enemyInitialCount * (1 - this.enemyReserveRatio)));
      const frontlineDepleted = frontlineAliveCount < expectedInitialFrontline * 0.72;
      const reserveUnderDirectAttack = uncommittedReserves.some((r) =>
        playerCombat.some((p) => dist(r.x, r.y, p.x, p.y) < 680)
      );

      let commitTarget: Vec2 | null = null;
      let commitReason: 'reinforce' | 'counterattack' | null = null;

      if (uncommittedReserves.length > 0) {
        if (deepestBreachUnit) {
          commitTarget = { x: deepestBreachUnit.x, y: deepestBreachUnit.y };
          commitReason = 'reinforce';
        } else if (breachedLane >= 0) {
          commitTarget = { ...this.opforFrontlineLanes[breachedLane] };
          commitReason = 'reinforce';
        } else if (reserveUnderDirectAttack) {
          const threatened = uncommittedReserves.find((r) =>
            playerCombat.some((p) => dist(r.x, r.y, p.x, p.y) < 680)
          );
          if (threatened) {
            commitTarget = { x: threatened.x, y: threatened.y };
            commitReason = 'counterattack';
          }
        } else if (
          frontlineDepleted ||
          (this.enemyAiState === 'assault' && this.elapsedSec > 42 && playerCombat.length > 0)
        ) {
          // Counterattack weakest player flank or main exposed spearhead
          const northThreat = laneThreat[0] + laneThreat[1];
          const southThreat = laneThreat[3] + laneThreat[4];
          const flankIdx = northThreat <= southThreat ? 1 : 3;
          commitTarget =
            this.enemyDoctrine === 'flanking_ambush'
              ? { ...this.opforFrontlineLanes[flankIdx] }
              : playerCombat[0]
                ? { x: playerCombat[0].x, y: playerCombat[0].y }
                : { ...this.opforFrontlineLanes[2] };
          commitReason = 'counterattack';
        }

        if (commitTarget && commitReason) {
          // Commit half of remaining reserves on first localized breach, or all on deep breach/depletion
          const commitQuota =
            frontlineDepleted || deepestBreachUnit || uncommittedReserves.length <= 2
              ? uncommittedReserves.length
              : Math.max(1, Math.ceil(uncommittedReserves.length * 0.6));
          for (let i = 0; i < commitQuota; i++) {
            const r = uncommittedReserves[i];
            r.aiReserveCommitted = true;
            r.aiReserveTarget = {
              x: clamp(commitTarget.x + (Math.random() - 0.5) * 180, 180, WORLD_W - 180),
              y: clamp(commitTarget.y + (Math.random() - 0.5) * 180, 180, WORLD_H - 180),
            };
            r.attackMoveTarget = { ...r.aiReserveTarget };
            r.calloutText = commitReason === 'reinforce' ? 'REINFORCING' : 'COUNTERATTACK';
            r.calloutTimer = 2.0;
          }
          if (!this.enemyReserveAlerted) {
            this.enemyReserveAlerted = true;
            this.setAlert(
              commitReason === 'reinforce'
                ? 'INTEL: OPFOR Mobile Reserve deploying to reinforce breached frontline!'
                : 'INTEL: OPFOR Armored Reserve launching flank counterattack!'
            );
            if (this.audioEnabled) combatAudio.playRadioCue('alert');
          }
        }
      }

      const hq = this.map.enemyHq;
      const pHq = this.map.playerHq;
      const aiDx = pHq.x - hq.x;
      const aiDy = pHq.y - hq.y;
      const aiLen = Math.hypot(aiDx, aiDy) || 1;
      const toPx = aiDx / aiLen;
      const toPy = aiDy / aiLen;
      const latX = -toPy;
      const latY = toPx;

      enemyCombat.forEach((u) => {
        const local = this.computeLocalForceRatio(u, 520);
        const distFromHq = dist(u.x, u.y, hq.x, hq.y);
        const hpRatio = u.hp / Math.max(1, u.maxHp);
        const laneIdx = clamp(u.aiLaneIndex ?? 2, 0, this.opforFrontlineLanes.length - 1);
        const laneAnchor = this.opforFrontlineLanes[laneIdx];

        // 1. Protect rear logistics & mortars
        if (u.isAmmoResupplier || u.kind === 'mortar_team') {
          if (local.nearestThreat && dist(u.x, u.y, local.nearestThreat.x, local.nearestThreat.y) < 560) {
            u.moveTarget = {
              x: clamp(hq.x + toPx * 280 + (Math.random() - 0.5) * 160, 160, WORLD_W - 160),
              y: clamp(hq.y + toPy * 280 + (Math.random() - 0.5) * 160, 160, WORLD_H - 160),
            };
            u.attackMoveTarget = null;
            return;
          }
          if (u.kind === 'mortar_team' && distFromHq > 1800) {
            u.moveTarget = {
              x: clamp(hq.x + toPx * 520, 180, WORLD_W - 180),
              y: clamp(hq.y + toPy * 520, 180, WORLD_H - 180),
            };
            u.attackMoveTarget = null;
          }
          return;
        }

        if (u.isEwJammer && !u.moveTarget && !u.attackMoveTarget) {
          u.moveTarget = {
            x: (laneAnchor.x + hq.x) * 0.5,
            y: (laneAnchor.y + hq.y) * 0.5,
          };
          return;
        }

        // 2. Uncommitted Reserve Echelon: stay staged in rear defilade/road staging hub until triggered
        if (u.aiEchelon === 'reserve' && !u.aiReserveCommitted) {
          const hub = this.opforReserveHubs[laneIdx % this.opforReserveHubs.length];
          if (dist(u.x, u.y, hub.x, hub.y) > 420 && !u.moveTarget) {
            u.moveTarget = {
              x: clamp(hub.x + (Math.random() - 0.5) * 140, 180, WORLD_W - 180),
              y: clamp(hub.y + (Math.random() - 0.5) * 140, 180, WORLD_H - 180),
            };
          }
          return;
        }

        // 3. Self-Preservation & Fighting Withdrawal check
        const locallyOutmatched =
          this.enemyPosture !== 'aggressive' &&
          ((this.enemyAiState === 'preserve' && local.ratio < 0.92) ||
            (this.enemyAiState === 'hold' && local.ratio < 0.62) ||
            (this.enemyPosture === 'delay' && local.ratio < 1.05 && local.nearestThreat !== null) ||
            (u.isVehicle && hpRatio < 0.42 && local.nearestThreat !== null));

        if (locallyOutmatched && distFromHq > 460) {
          this.popEnemyDefensiveSmoke(u);

          if (u.garrisonedInId) {
            const gCover = this.getCoverById().get(u.garrisonedInId);
            if (gCover && gCover.hp < gCover.maxHp * 0.35) {
              this.evacuateBuilding(gCover.id, false);
            } else {
              return;
            }
          }

          const fallback = this.findEnemyFallbackCover(u, 110);
          u.attackMoveTarget = null;
          if (fallback) {
            const fx = fallback.x2 !== undefined ? (fallback.x + fallback.x2) * 0.5 : fallback.x;
            const fy = fallback.y2 !== undefined ? (fallback.y + fallback.y2) * 0.5 : fallback.y;
            if (!u.isVehicle && (fallback.kind === 'dugout' || fallback.kind === 'pillbox' || fallback.kind === 'building')) {
              u.pendingGarrisonBuildingId = fallback.id;
            }
            u.moveTarget = { x: fx, y: fy };
            u.calloutText = 'FALLING BACK';
            u.calloutTimer = 1.4;
          } else {
            const pullX = clamp(lerp(u.x, hq.x + toPx * 240, 0.42), 160, WORLD_W - 160);
            const pullY = clamp(lerp(u.y, hq.y + toPy * 240, 0.42), 160, WORLD_H - 160);
            u.moveTarget = { x: pullX, y: pullY };
            u.calloutText = 'REFORMING LINE';
            u.calloutTimer = 1.4;
          }
          return;
        }

        // 4. Committed Reserve Task Force: press counterattack / reinforcement toward threat
        if (u.aiEchelon === 'reserve' && u.aiReserveCommitted) {
          if (!u.moveTarget && !u.attackMoveTarget && !u.garrisonedInId) {
            const targetP = deepestBreachUnit || this.findNearestHostileForAi(u, playerCombat);
            if (targetP) {
              u.attackMoveTarget = {
                x: clamp(targetP.x + (Math.random() - 0.5) * 160, 160, WORLD_W - 160),
                y: clamp(targetP.y + (Math.random() - 0.5) * 160, 160, WORLD_H - 160),
              };
            } else if (u.aiReserveTarget) {
              u.attackMoveTarget = { ...u.aiReserveTarget };
            }
          }
          return;
        }

        // 5. Frontline Hold / Preserve Posture: spread along assigned lane trenches, pillboxes, dugouts & buildings
        if (this.enemyAiState === 'hold' || this.enemyAiState === 'preserve') {
          if (u.garrisonedInId) return;
          if (!u.moveTarget && !u.attackMoveTarget) {
            const nearDefCover = this.covers.find((c) => {
              if (c.destroyed || c.hp <= 0) return false;
              const cx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
              const cy = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
              if (dist(cx, cy, laneAnchor.x, laneAnchor.y) > 900) return false;
              if (!u.isVehicle && (c.kind === 'pillbox' || c.kind === 'dugout' || c.kind === 'building')) {
                return this.canUnitGarrisonBuilding(u, c) && dist(u.x, u.y, cx, cy) < 820;
              }
              return c.kind === 'trench' && dist(u.x, u.y, cx, cy) < 760 && dist(u.x, u.y, cx, cy) > 42;
            });

            if (nearDefCover) {
              const cx = nearDefCover.x2 !== undefined ? (nearDefCover.x + nearDefCover.x2) * 0.5 : nearDefCover.x;
              const cy = nearDefCover.y2 !== undefined ? (nearDefCover.y + nearDefCover.y2) * 0.5 : nearDefCover.y;
              if (
                !u.isVehicle &&
                (nearDefCover.kind === 'pillbox' || nearDefCover.kind === 'dugout' || nearDefCover.kind === 'building')
              ) {
                u.pendingGarrisonBuildingId = nearDefCover.id;
                u.moveTarget = { x: cx, y: cy };
              } else {
                u.attackMoveTarget = { x: cx, y: cy };
              }
              return;
            }

            const targetAnchor =
              this.enemyAiState === 'preserve'
                ? { x: lerp(laneAnchor.x, hq.x, 0.35), y: lerp(laneAnchor.y, hq.y, 0.35) }
                : laneAnchor;
            if (dist(u.x, u.y, targetAnchor.x, targetAnchor.y) > 320) {
              u.attackMoveTarget = {
                x: clamp(targetAnchor.x + (Math.random() - 0.5) * 220, 160, WORLD_W - 160),
                y: clamp(targetAnchor.y + (Math.random() - 0.5) * 220, 160, WORLD_H - 160),
              };
            }
          }
          return;
        }

        // 6. Frontline Assault Posture: push along assigned lane corridor toward opposing forces
        if (!u.moveTarget && !u.attackMoveTarget && !u.garrisonedInId) {
          if (this.enemyDoctrine === 'entrenched_defense') {
            const midAnchor = {
              x: clamp(laneAnchor.x + toPx * 640, 400, WORLD_W - 400),
              y: clamp(laneAnchor.y + toPy * 640, 400, WORLD_H - 400),
            };
            if (dist(u.x, u.y, midAnchor.x, midAnchor.y) > 320) {
              u.attackMoveTarget = {
                x: midAnchor.x + (Math.random() - 0.5) * 180,
                y: midAnchor.y + (Math.random() - 0.5) * 180,
              };
            }
          } else if (this.enemyDoctrine === 'mechanized_push') {
            const nearestP = this.findNearestHostileForAi(u, playerCombat);
            const dest = u.isVehicle && nearestP ? nearestP : { x: lerp(laneAnchor.x, pHq.x, 0.55), y: lerp(laneAnchor.y, pHq.y, 0.55) };
            u.attackMoveTarget = {
              x: clamp(dest.x + (Math.random() - 0.5) * 160, 180, WORLD_W - 180),
              y: clamp(dest.y + (Math.random() - 0.5) * 160, 180, WORLD_H - 180),
            };
          } else if (this.enemyDoctrine === 'flanking_ambush') {
            const midX = (hq.x + pHq.x) * 0.5;
            const midY = (hq.y + pHq.y) * 0.5;
            const wingSign = laneIdx <= 1 ? -1 : laneIdx >= 3 ? 1 : 0;
            const flankDest = {
              x: clamp(midX + latX * wingSign * 1350, 380, WORLD_W - 380),
              y: clamp(midY + latY * wingSign * 1350, 380, WORLD_H - 380),
            };
            u.attackMoveTarget = {
              x: clamp(flankDest.x + (Math.random() - 0.5) * 220, 220, WORLD_W - 220),
              y: clamp(flankDest.y + (Math.random() - 0.5) * 220, 220, WORLD_H - 220),
            };
          } else {
            const nearestP = this.findNearestHostileForAi(u, playerCombat);
            const laneMid = {
              x: clamp(laneAnchor.x + toPx * 1050, 360, WORLD_W - 360),
              y: clamp(laneAnchor.y + toPy * 1050, 360, WORLD_H - 360),
            };
            const dest = nearestP && dist(u.x, u.y, nearestP.x, nearestP.y) < 2200 ? nearestP : laneMid;
            u.attackMoveTarget = {
              x: clamp(dest.x + (Math.random() - 0.5) * 200, 180, WORLD_W - 180),
              y: clamp(dest.y + (Math.random() - 0.5) * 200, 180, WORLD_H - 180),
            };
          }
        }
      });
    }

    // Finite enemy tactical drones / flares / artillery — prioritize high-value player spearheads!
    if (this.enemySupportTimer <= 0 && this.elapsedSec > 18) {
      this.enemySupportTimer = this.enemyAiState === 'preserve' ? 19 + Math.random() * 8 : 24 + Math.random() * 10;
      const pUnits = this.units.filter(
        (u) => u.team === 'player' && !u.isStructure && !u.mountedInId && u.posture !== 'dead'
      );
      if (pUnits.length >= 2) {
        const sortedTargets = [...pUnits].sort((a, b) => {
          const scoreA =
            (a.kind === 'tank' ? 80 : a.kind === 'ifv' ? 55 : a.isVehicle ? 30 : 10) -
            dist(a.x, a.y, this.map.enemyHq.x, this.map.enemyHq.y) * 0.015;
          const scoreB =
            (b.kind === 'tank' ? 80 : b.kind === 'ifv' ? 55 : b.isVehicle ? 30 : 10) -
            dist(b.x, b.y, this.map.enemyHq.x, this.map.enemyHq.y) * 0.015;
          return scoreB - scoreA;
        });
        const pick = sortedTargets[0];

        if (this.lighting === 'night' && this.enemySupportCharges.illumination_flare > 0 && Math.random() < 0.35) {
          this.triggerSupportPower('illumination_flare', pick.x, pick.y, 'enemy');
        } else if (this.enemySupportCharges.recon_drone > 0 && Math.random() < 0.28) {
          this.triggerSupportPower('recon_drone', pick.x, pick.y, 'enemy');
        } else if (pick.isVehicle && this.enemySupportCharges.fiber_optic_drone > 0) {
          this.triggerSupportPower('fiber_optic_drone', pick.x, pick.y, 'enemy');
          this.setAlert('WARNING: Enemy Fiber-Optic Drone targeting armor!');
          if (this.audioEnabled) combatAudio.playRadioCue('alert');
        } else if (pick.isVehicle && this.enemySupportCharges.fpv_drone > 0) {
          this.triggerSupportPower('fpv_drone', pick.x, pick.y, 'enemy');
          this.setAlert('WARNING: Enemy FPV Drone spotted!');
          if (this.audioEnabled) combatAudio.playRadioCue('alert');
        } else if (!pick.isVehicle && pick.coverBonus >= 0.45 && this.enemySupportCharges.artillery_airburst > 0) {
          this.triggerSupportPower('artillery_airburst', pick.x, pick.y, 'enemy');
        } else if (this.enemySupportCharges.artillery_cluster > 0 && pUnits.length >= 4 && Math.random() < 0.45) {
          this.triggerSupportPower('artillery_cluster', pick.x, pick.y, 'enemy');
        } else if (this.enemySupportCharges.grenade_drone > 0 && Math.random() < 0.45) {
          this.triggerSupportPower('grenade_drone', pick.x, pick.y, 'enemy');
          this.setAlert('WARNING: Enemy Grenade-Dropper Drone inbound!');
          if (this.audioEnabled) combatAudio.playRadioCue('alert');
        } else if (this.enemySupportCharges.ground_ugv > 0) {
          this.triggerSupportPower('ground_ugv', pick.x, pick.y, 'enemy');
          this.setAlert('WARNING: Enemy Explosive Ground UGV spotted!');
        } else if (this.enemyAiState === 'assault' && this.enemySupportCharges.creeping_barrage > 0) {
          this.triggerSupportPower('creeping_barrage', pick.x, pick.y, 'enemy');
        } else if (this.enemySupportCharges.artillery > 0) {
          this.triggerSupportPower('artillery', pick.x, pick.y, 'enemy');
        }
      }
    }
  }

  private findNearestHostileForAi(u: Unit, hostiles: Unit[]): Unit | null {
    let best: Unit | null = null;
    let bestD = Infinity;
    for (let i = 0; i < hostiles.length; i++) {
      const d = dist(u.x, u.y, hostiles[i].x, hostiles[i].y);
      if (d < bestD) {
        bestD = d;
        best = hostiles[i];
      }
    }
    return best;
  }

  private checkWinLoss() {
    // Pure Combat Sandbox: battles never auto-end; commander concludes manually via "End Battle"
  }

  private syncStats() {
    const pHq = this.units.find((u) => u.team === 'player' && u.kind === 'hq');
    const eHq = this.units.find((u) => u.team === 'enemy' && u.kind === 'hq');
    const pAlive = this.getTeamCombatCount('player');
    const eAlive = this.getTeamCombatCount('enemy');
    this.stats.elapsedSec = Math.floor(this.elapsedSec);
    this.stats.sectorsHeld = this.sectors.filter((s) => s.owner === 'player').length;
    this.stats.totalSectors = this.sectors.length;
    this.stats.frontlinePct = this.frontlinePct;
    this.stats.playerHqHpPct = pHq ? clamp(Math.round((pHq.hp / pHq.maxHp) * 100), 0, 100) : 0;
    this.stats.enemyHqHpPct = eHq ? clamp(Math.round((eHq.hp / eHq.maxHp) * 100), 0, 100) : 0;
    this.stats.playerRemainingPct = clamp(
      Math.round((pAlive / Math.max(1, this.playerInitialCount)) * 100),
      0,
      100
    );
    this.stats.enemyRemainingPct = clamp(
      Math.round((eAlive / Math.max(1, this.enemyInitialCount)) * 100),
      0,
      100
    );
  }

  public spawnParticle(cfg: Omit<Particle, 'active' | 'life'>) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.kind = cfg.kind;
    p.x = cfg.x;
    p.y = cfg.y;
    p.z = cfg.z;
    p.vx = cfg.vx;
    p.vy = cfg.vy;
    p.vz = cfg.vz;
    p.size = cfg.size;
    p.grow = cfg.grow;
    p.life = cfg.maxLife;
    p.maxLife = cfg.maxLife;
    p.color = cfg.color;
    p.alpha = cfg.alpha;
  }

  private spawnBurst(wx: number, wy: number, wz: number, kind: Particle['kind'], count: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd =
        (kind === 'smoke' ? 22 : kind === 'fire' ? 45 : kind === 'ember' ? 68 : kind === 'aps' ? 88 : 70) *
        (0.4 + Math.random() * 0.9);
      const color =
        kind === 'fire'
          ? Math.random() < 0.5
            ? '#f59e0b'
            : '#ef4444'
          : kind === 'ember'
            ? Math.random() < 0.5
              ? '#fbbf24'
              : '#fb923c'
            : kind === 'smoke'
              ? Math.random() < 0.5
                ? '#4b4d4a'
                : '#787770'
              : kind === 'spark'
                ? '#fde047'
                : kind === 'aps'
                  ? '#e0f2fe'
                  : kind === 'water'
                    ? '#93c5fd'
                    : kind === 'debris'
                      ? '#574a3a'
                      : kind === 'tracer_hit'
                        ? '#fca5a5'
                        : kind === 'ew'
                          ? '#38bdf8'
                          : '#6d5e48';
      this.spawnParticle({
        kind,
        x: wx + (Math.random() - 0.5) * 10,
        y: wy + (Math.random() - 0.5) * 10,
        z: wz,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: (kind === 'smoke' ? 28 : kind === 'ember' ? 78 : 55) * (0.5 + Math.random()),
        size:
          kind === 'smoke'
            ? 10 + Math.random() * 10
            : kind === 'fire'
              ? 8 + Math.random() * 8
              : kind === 'ember'
                ? 2.2 + Math.random() * 2.2
                : kind === 'aps'
                  ? 5
                  : 3 + Math.random() * 3,
        grow: kind === 'smoke' ? 14 : kind === 'fire' ? 4 : kind === 'aps' ? 10 : -1,
        maxLife:
          kind === 'smoke'
            ? 1.1 + Math.random() * 0.9
            : kind === 'ember'
              ? 0.75 + Math.random() * 0.65
              : kind === 'aps'
                ? 0.28
                : 0.35 + Math.random() * 0.35,
        color,
        alpha: kind === 'smoke' ? 0.65 : 0.95,
      });
    }
  }

  private updateParticles(dt: number) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      if (
        p.kind === 'dirt' ||
        p.kind === 'debris' ||
        p.kind === 'spark' ||
        p.kind === 'casing' ||
        p.kind === 'water'
      ) {
        p.vz -= 160 * dt;
      } else if (p.kind === 'ember') {
        p.vz -= 68 * dt;
        p.vx *= 0.985;
        p.vy *= 0.985;
      } else if (p.kind === 'smoke') {
        p.vx *= 0.96;
        p.vy *= 0.96;
      }
      p.size = Math.max(1, p.size + p.grow * dt);
    }
  }

  public getAfterActionReport(): AfterActionReport {
    return {
      samples: this.aarSamples.slice(),
      events: this.aarEvents.slice(-30),
      breakdown: Array.from(this.unitBreakdownMap.values()),
    };
  }

  public getHudSnapshot(): HudSnapshot {
    const selected = this.units.filter(
      (u) => u.team === 'player' && u.selected && u.posture !== 'dead'
    );
    const enemyAliveUnits = this.units.filter(
      (u) => u.team === 'enemy' && !u.isStructure && u.posture !== 'dead'
    );
    const enemySpotted = enemyAliveUnits.filter(
      (u) => !u.mountedInId && isUnitSpottedByFog(u, 'player', this.fog, this.flares, this.units)
    ).length;

    const supportMaxCooldowns = {} as Record<SupportPowerId, number>;
    for (const s of SUPPORT_OPTIONS) {
      supportMaxCooldowns[s.id] = s.cooldown;
    }

    const controlGroupCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const u of this.units) {
      if (u.team === 'player' && u.controlGroup && u.posture !== 'dead' && !u.mountedInId) {
        controlGroupCounts[u.controlGroup] = (controlGroupCounts[u.controlGroup] || 0) + 1;
      }
    }

    const enemyReserves = enemyAliveUnits.filter((u) => u.aiEchelon === 'reserve');
    const enemyReserveCommittedCount = enemyReserves.filter((u) => u.aiReserveCommitted).length;
    const playerCombatPower = Math.round(this.computeTeamCombatPower('player'));
    const enemyCombatPower = Math.round(this.computeTeamCombatPower('enemy'));

    // Mobility readout for selected unit (prioritize selected vehicle or first selected unit)
    const primarySel = selected.find((u) => u.isVehicle) ?? selected[0] ?? null;
    let selectedMobilityLabel: string | null = null;
    if (primarySel) {
      const selOnRoad = isPointOnRoad(primarySel.x, primarySel.y, this.map.roads);
      const selInFord = !primarySel.isVehicle && isPointInShallowFord(primarySel.x, primarySel.y, this.map.waterZones);
      selectedMobilityLabel = computeUnitTerrainSpeedMultiplier(
        primarySel.kind,
        primarySel.isVehicle,
        selOnRoad,
        this.weather,
        selInFord,
        primarySel.inForest,
        primarySel.inMarsh
      ).label;
    }

    return {
      phase: this.phase,
      faction: this.faction,
      enemyFaction: this.enemyFaction,
      mapId: this.mapId,
      lighting: this.lighting,
      weather: this.weather,
      enemyDoctrine: this.enemyDoctrine,
      enemyPosture: this.enemyPosture,
      enemyReserveRatio: this.enemyReserveRatio,
      enemyReserveCommittedCount,
      enemyReserveTotalCount: enemyReserves.length,
      enemyAiState: this.enemyAiState,
      playerAlive: this.getTeamCombatCount('player'),
      playerTotal: Math.max(1, this.playerInitialCount),
      enemyAlive: enemyAliveUnits.length,
      enemyTotal: Math.max(1, this.enemyInitialCount),
      enemySpotted,
      playerCombatPower,
      enemyCombatPower,
      frontlinePct: this.frontlinePct,
      dominanceTimer: 0,
      dominanceOwner: null,
      elapsedSec: Math.floor(this.elapsedSec),
      timeScale: this.timeScale,
      gameSpeed: this.gameSpeed,
      shakeEnabled: this.shakeEnabled,
      showLosOverlay: this.showLosOverlay,
      showDefenseDebug: this.showDefenseDebug,
      selectedCount: selected.length,
      selectedUnits: selected.slice(0, 24).map((u) => {
        const speed = Math.hypot(u.vx, u.vy);
        const statusLabel = u.routed
          ? 'ROUTED'
          : u.posture === 'downed'
            ? 'DOWNED'
            : u.forceFireTarget
              ? 'FORCE FIRING'
              : u.isRepairing
                ? 'REPAIRING'
                : u.suppression >= 60
                  ? 'PINNED'
                  : u.suppression >= 25
                    ? 'SUPPRESSED'
                    : u.usesLimitedAmmo && u.ammo <= 0
                      ? 'OUT OF AMMO'
                      : u.muzzleFlash > 0.1 || u.targetUnitId
                        ? 'ENGAGING'
                        : u.needsSetup && u.setupProgress < 0.99
                          ? 'DEPLOYING'
                          : u.garrisonedInId
                            ? 'GARRISONED'
                            : u.mountedInId
                              ? 'MOUNTED'
                              : u.inForest && u.stealthLevel > 0.35 && u.stealthBrokenTimer <= 0
                                ? 'CONCEALED'
                                : u.elevationTier > 0
                                  ? 'HIGH GROUND'
                                  : speed > 8 || u.moveTarget || u.attackMoveTarget
                                    ? 'MOVING'
                                    : 'READY';
        return {
          id: u.id,
          kind: u.kind,
          displayName: UNIT_BLUEPRINTS[u.kind].name,
          roleLabel: UNIT_ROLE_LABELS[u.kind],
          statusLabel,
          hp: Math.round(u.hp),
          maxHp: u.maxHp,
          posture: u.posture,
          suppression: Math.round(u.suppression),
          morale: Math.round(u.morale),
          routed: u.routed,
          coverBonus: Math.round(u.coverBonus * 100),
          drill: u.drill,
          isVehicle: u.isVehicle,
          ammo: u.ammo,
          maxAmmo: u.maxAmmo,
          usesLimitedAmmo: u.usesLimitedAmmo,
          mortarAmmoMode: u.mortarAmmoMode,
          mountedInId: u.mountedInId,
          garrisonedInId: u.garrisonedInId,
          passengerCount: u.passengerIds.length,
          passengerCapacity: u.passengerCapacity,
          firingPortSlots: u.firingPortSlots,
          isEwJammer: u.isEwJammer,
          isAmmoResupplier: u.isAmmoResupplier,
          ammoSupplyPool: u.ammoSupplyPool,
          canPopSmoke: u.canPopSmoke,
          smokeCooldown: Math.ceil(u.smokeCooldown),
          tracksDamaged: u.tracksDamaged,
          turretDamaged: u.turretDamaged,
          engineDamaged: u.engineDamaged,
          apsCharges: u.apsCharges,
          maxApsCharges: u.maxApsCharges,
          eraFrontHp: Math.round(u.eraFrontHp),
          maxEraFrontHp: u.maxEraFrontHp,
          isSapper: u.isSapper,
          mineCharges: u.mineCharges,
          stealthLevel: Math.round(u.stealthLevel * 100),
          controlGroup: u.controlGroup,
          waypointCount: u.waypoints.length,
          onRoad: !!u.onRoad,
          terrainSpeedMult: u.terrainSpeedMult ?? 1,
          inForest: u.inForest,
          inMarsh: u.inMarsh,
          elevationTier: u.elevationTier,
          garrisonVisionBonus: u.garrisonVisionBonus ?? 0,
          inClinicAura: !!u.inClinicAura,
          forceFiring: !!u.forceFireTarget,
          weaponRange: u.weaponRange,
        };
      }),
      selectedMobilityLabel,
      controlGroupCounts,
      activeDrill: selected[0]?.drill ?? 'auto',
      supportCharges: { ...this.supportCharges },
      enemySupportCharges: { ...this.enemySupportCharges },
      supportCooldowns: { ...this.supportCooldowns },
      supportMaxCooldowns,
      fortifyCharges: { ...this.fortifyCharges },
      enemyFortifyCharges: { ...this.enemyFortifyCharges },
      commandMode: this.commandMode,
      alertBanner: this.alertBanner,
      stats: { ...this.stats },
      aar: this.getAfterActionReport(),
      sectors: [],
      minimapUnits: this.units
        .filter((u) => {
          if (u.posture === 'dead' || u.mountedInId) return false;
          if (u.team === 'player') return true;
          return this.phase === 'title' || isUnitSpottedByFog(u, 'player', this.fog, this.flares, this.units);
        })
        .map((u) => ({
          id: u.id,
          x: u.x,
          y: u.y,
          team: u.team,
          selected: u.selected,
          downed: u.posture === 'downed',
          routed: u.routed,
          isStructure: u.isStructure,
          isVehicle: u.isVehicle,
          isEwJammer: u.isEwJammer,
        })),
      minimapTrenches: this.covers
        .filter((c) => c.kind === 'trench' && c.hp > 0 && c.x2 !== undefined && c.y2 !== undefined)
        .map((c) => ({
          id: c.id,
          x1: c.x,
          y1: c.y,
          x2: c.x2!,
          y2: c.y2!,
          destroyed: !!c.destroyed,
        })),
      minimapDugouts: this.covers
        .filter((c) => c.kind === 'dugout' && c.hp > 0)
        .map((c) => ({
          id: c.id,
          x: c.x,
          y: c.y,
          destroyed: !!c.destroyed,
        })),
      minimapPillboxes: this.covers
        .filter((c) => c.kind === 'pillbox' && c.hp > 0)
        .map((c) => ({
          id: c.id,
          x: c.x,
          y: c.y,
          destroyed: !!c.destroyed,
        })),
      minimapDrones: [
        ...this.drones
          .filter((d) => d.team === 'player' || this.fog.isWorldVisible(d.x, d.y))
          .map((d) => ({
            id: d.id,
            x: d.x,
            y: d.y,
            team: d.team,
            kind: d.droneType as AerialDrone['droneType'] | 'ground_ugv',
          })),
        ...this.ugvs
          .filter((g) => g.team === 'player' || this.fog.isWorldVisible(g.x, g.y))
          .map((g) => ({
            id: g.id,
            x: g.x,
            y: g.y,
            team: g.team,
            kind: 'ground_ugv' as const,
          })),
      ],
      minimapFlares: this.flares.map((fl) => ({
        id: fl.id,
        x: fl.x,
        y: fl.y,
        radius: fl.radius,
      })),
      minimapMines: this.mines
        .filter((m) => !m.triggered && (m.detectedByPlayer || this.phase === 'map_editor'))
        .map((m) => ({
          id: m.id,
          x: m.x,
          y: m.y,
          kind: m.kind,
          team: m.team,
        })),
      minimapBridges: this.bridges.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        destroyed: b.destroyed,
      })),
      minimapForests: this.map.forests.map((f) => ({
        x: f.x,
        y: f.y,
        rx: f.rx,
        ry: f.ry,
      })),
      minimapHills: this.map.hills.map((h) => ({
        x: h.x,
        y: h.y,
        rx: h.rx,
        ry: h.ry,
        tier: h.tier,
      })),
      minimapMarshes: this.marshes.map((m) => ({
        x: m.x,
        y: m.y,
        rx: m.rx,
        ry: m.ry,
      })),
      minimapRidges: this.covers
        .filter((c) => c.kind === 'rock_ridge' && c.hp > 0 && c.x2 !== undefined && c.y2 !== undefined)
        .map((c) => ({
          id: c.id,
          x1: c.x,
          y1: c.y,
          x2: c.x2!,
          y2: c.y2!,
        })),
      minimapIslands: this.map.riverIslands.map((isl) => ({
        x: isl.x,
        y: isl.y,
        rx: isl.rx,
        ry: isl.ry,
      })),
      minimapWater: this.map.waterZones.map((w) => ({
        points: w.points,
        halfWidth: w.halfWidth,
        fords: w.fords,
      })),
      minimapRoads: this.map.roads.map((r) => ({
        points: r.points,
        width: r.width,
      })),
      minimapRails: (this.map.railTracks ?? []).map((t) => ({
        points: t.points,
      })),
      minimapBuildings: this.covers
        .filter((c) => c.kind === 'building' && !c.destroyed && c.hp > 0)
        .map((c) => ({
          x: c.x,
          y: c.y,
          w: c.width ?? 64,
          h: c.height ?? 50,
          destroyed: !!c.destroyed,
        })),
      playerDeployZone: this.map.playerDeployZone,
      enemyDeployZone: this.map.enemyDeployZone,
      spawnLayout: this.map.spawnLayout,
      playerHq: { ...this.map.playerHq },
      enemyHq: { ...this.map.enemyHq },
      hasRiver: this.map.waterZones.length > 0,
    };
  }
}
