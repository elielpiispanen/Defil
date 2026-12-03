export type FactionId = 'west' | 'east' | 'rebels';

export type MapId = 'donbas_salient';

export type SpawnLayoutId =
  | 'west_east'
  | 'east_west'
  | 'south_north'
  | 'north_south'
  | 'sw_ne'
  | 'custom';

export type DeploymentZoneKind =
  | 'edge_west'
  | 'edge_east'
  | 'edge_north'
  | 'edge_south'
  | 'corner_sw'
  | 'corner_ne'
  | 'hq_radius';

export interface DeploymentZone {
  kind: DeploymentZoneKind;
  /** Depth from map edge (for edge_*), diagonal threshold (for corner_*), or radius around HQ (for hq_radius) */
  depth: number;
  /** Anchor center used for hq_radius zones */
  center?: Vec2;
}

export type LightingMode = 'day' | 'night';

export type WeatherMode = 'clear' | 'rain_mud' | 'dense_fog' | 'crosswind';

export type EnemyDoctrine =
  | 'balanced'
  | 'entrenched_defense'
  | 'mechanized_push'
  | 'flanking_ambush';

export type EnemyPosture = 'aggressive' | 'adaptive' | 'defensive' | 'delay';

export type EnemyAiState = 'assault' | 'hold' | 'preserve';

export type TimeScale = 0 | 0.4 | 1 | 2;

export type Team = 'player' | 'enemy';

export type GamePhase =
  | 'title'
  | 'army_setup'
  | 'map_editor'
  | 'deploying'
  | 'playing'
  | 'paused'
  | 'concluded'
  | 'victory'
  | 'defeat';

export type UnitKind =
  | 'rifleman'
  | 'grenadier'
  | 'medic'
  | 'at_trooper'
  | 'mg_gunner'
  | 'hmg_team'
  | 'gmg_team'
  | 'mortar_team'
  | 'ew_specialist'
  | 'engineer'
  | 'sniper'
  | 'observer'
  | 'ranger'
  | 'javelin_team'
  | 'storm_breacher'
  | 'rpo_trooper'
  | 'guerrilla'
  | 'drone_hunter'
  | 'apc_truck'
  | 'technical'
  | 'ifv'
  | 'tank'
  | 'ew_vehicle'
  | 'ammo_truck'
  | 'hq';

export type SandboxUnitEntryId =
  | 'ifv_squad'
  | 'apc_squad'
  | 'rifle_squad'
  | 'grenadier_squad'
  | 'medic_team'
  | 'at_team'
  | 'sapper_team'
  | 'sniper_team'
  | 'ranger_squad'
  | 'javelin_team'
  | 'storm_breachers'
  | 'rpo_thermobaric'
  | 'guerrilla_cell'
  | 'drone_hunters'
  | 'hmg_team'
  | 'gmg_team'
  | 'mortar_team'
  | 'ew_team'
  | 'apc_truck'
  | 'technical'
  | 'ifv'
  | 'tank'
  | 'ew_vehicle'
  | 'ammo_truck';

export type Posture =
  | 'standing'
  | 'crouching'
  | 'prone'
  | 'in_trench'
  | 'dragging'
  | 'mounted'
  | 'garrisoned'
  | 'downed'
  | 'dead';

export type DrillMode = 'auto' | 'bounding' | 'hold' | 'assault';

export type MortarAmmoMode = 'he' | 'airburst' | 'smoke';

export type BuildingCategory =
  | 'residential'
  | 'civic'
  | 'village'
  | 'overwatch'
  | 'industrial'
  | 'ruins'
  | 'military'
  | 'religious'
  | 'transport'
  | 'commercial'
  | 'recreation'
  | 'agricultural'
  | 'heavy_industrial';

export type BuildingStyle =
  | 'l_apartment'
  | 'courtyard'
  | 'corner_shop'
  | 'office_block'
  | 'office_glass'
  | 'slab_block'
  | 'point_block'
  | 'tenement'
  | 'town_hall'
  | 'clinic'
  | 'school'
  | 'gas_station'
  | 'church'
  | 'mosque'
  | 'mosque_shrine'
  | 'police_station'
  | 'bazaar'
  | 'market_row'
  | 'hospital'
  | 'prison'
  | 'fire_station'
  | 'village_house'
  | 'house_stone'
  | 'barn'
  | 'barn_red'
  | 'villa'
  | 'granary'
  | 'windmill'
  | 'watchtower'
  | 'silo'
  | 'comms_station'
  | 'factory'
  | 'hangar'
  | 'warehouse'
  | 'power_substation'
  | 'fuel_depot'
  | 'train_station'
  | 'ruin_shell'
  | 'ruin_corner'
  // Military
  | 'barracks'
  | 'command_post'
  | 'armory'
  | 'ammo_dump'
  | 'checkpoint'
  | 'motor_pool'
  | 'field_hospital'
  // Religious
  | 'chapel'
  | 'minaret'
  | 'mausoleum'
  | 'monastery'
  // Transport
  | 'bus_depot'
  | 'parking_garage'
  | 'metro_entrance'
  | 'lighthouse'
  | 'control_tower'
  // Commercial
  | 'hotel'
  | 'bank'
  | 'supermarket'
  | 'cafe'
  | 'auto_garage'
  // Recreation
  | 'stadium'
  | 'gymnasium'
  | 'library'
  | 'bathhouse'
  // Agricultural
  | 'greenhouse'
  | 'stable'
  | 'tractor_shed'
  | 'water_tower'
  | 'haystack'
  // Heavy Industrial
  | 'refinery_tower'
  | 'brick_kiln'
  | 'sawmill'
  | 'scrapyard'
  | 'container_stack'
  | 'mine_headframe';

export type BuildingDamageStage = 'intact' | 'breached' | 'gutted' | 'destroyed';

export type CoverKind =
  | 'trench'
  | 'dugout'
  | 'pillbox'
  | 'sandbag'
  | 'wall'
  | 'building'
  | 'railcar'
  | 'tree'
  | 'fallen_tree'
  | 'crater'
  | 'wreck'
  | 'mg_nest'
  | 'barbed_wire'
  | 'dragons_teeth'
  | 'drone_net'
  | 'hedgerow'
  | 'ditch'
  | 'fuel_tank'
  | 'rock_ridge'
  | 'embankment'
  | 'sunken_road';

export type FortificationType =
  | 'trench'
  | 'sandbag'
  | 'barbed_wire'
  | 'dragons_teeth'
  | 'mg_nest'
  | 'pillbox'
  | 'drone_net';

export type MineKind = 'at_mine' | 'ap_mine';

export type MapEditorBrush =
  | 'trench'
  | 'dugout'
  | 'pillbox'
  | 'sandbag'
  | 'barbed_wire'
  | 'dragons_teeth'
  | 'drone_net'
  | 'building'
  | 'rock_ridge'
  | 'marsh'
  | 'tree'
  | 'at_mine'
  | 'ap_mine'
  | 'player_hq'
  | 'enemy_hq'
  | 'erase';

export type PolylineFortKind = 'trench' | 'sandbag' | 'barbed_wire' | 'dragons_teeth' | 'drone_net';

export type DroneType = 'recon' | 'grenade_dropper' | 'fpv' | 'fiber_optic';

export type SupportPowerId =
  | 'recon_drone'
  | 'grenade_drone'
  | 'fpv_drone'
  | 'fiber_optic_drone'
  | 'ground_ugv'
  | 'artillery'
  | 'artillery_airburst'
  | 'artillery_cluster'
  | 'creeping_barrage'
  | 'smoke_screen'
  | 'illumination_flare';

export type CommandMode =
  | { type: 'normal' }
  | { type: 'attack_move' }
  | { type: 'force_fire' }
  | { type: 'fortify'; fortType: FortificationType }
  | { type: 'support'; powerId: SupportPowerId }
  | { type: 'lay_mine'; mineKind: MineKind };

export interface Vec2 {
  x: number;
  y: number;
}

export interface CustomMineSeed {
  kind: MineKind;
  x: number;
  y: number;
  team: Team;
}

export interface SandboxSetup {
  mapId: MapId;
  spawnLayout?: SpawnLayoutId;
  customPlayerHq?: Vec2;
  customEnemyHq?: Vec2;
  lighting: LightingMode;
  weather: WeatherMode;
  enemyDoctrine: EnemyDoctrine;
  enemyPosture: EnemyPosture;
  /** Fraction of OPFOR held in mobile operational reserve (0..0.6, default 0.35) */
  enemyReserveRatio: number;
  /** Force Composer: how many strongpoint tiers OPFOR garrisons (1 forward only .. 3 full depth, default 2) */
  enemyDefenseDepth?: 1 | 2 | 3;
  /** Force Composer: counterattack willingness modifier (0..1, 0.5 = doctrine default) */
  enemyCaAggression?: number;
  /** Force Composer: pre-battle garrison fraction override (-1 = doctrine-driven, 0..0.9) */
  enemyGarrisonRatio?: number;
  playerFaction: FactionId;
  enemyFaction: FactionId;
  playerArmy: Record<SandboxUnitEntryId, number>;
  enemyArmy: Record<SandboxUnitEntryId, number>;
  supportCharges: Record<SupportPowerId, number>;
  enemySupportCharges?: Record<SupportPowerId, number>;
  fortifyCharges: Record<FortificationType, number>;
  enemyFortifyCharges?: Record<FortificationType, number>;
  customCovers?: CoverObject[];
  customMines?: CustomMineSeed[];
  customMarshes?: MarshZone[];
}

export interface SavedSandboxPreset {
  id: string;
  name: string;
  createdAt: number;
  setup: SandboxSetup;
}

export interface Mine {
  id: string;
  team: Team;
  kind: MineKind;
  x: number;
  y: number;
  radius: number;
  detectedByPlayer: boolean;
  detectedByEnemy: boolean;
  armTimer: number;
  triggered: boolean;
}

export interface WaterFord {
  x: number;
  y: number;
  radius: number;
}

export interface WaterZone {
  id: string;
  /** Ordered polyline center points of the river channel */
  points: Vec2[];
  /** Half-width of the deep water channel */
  halfWidth: number;
  /** Shallow crossing areas where infantry can wade slowly */
  fords: WaterFord[];
}

export interface BridgeSpan {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Heading angle in radians along road/rail crossing (0 = horizontal East-West) */
  angle: number;
  halfLength: number;
  halfWidth: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface AgriculturalField {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  tone: 'chernozem' | 'stubble' | 'winter_wheat' | 'fallow';
}

export interface UrbanPlaza {
  x: number;
  y: number;
  w: number;
  h: number;
  tone: 'concrete' | 'asphalt' | 'industrial';
}

export interface ShellScarZone {
  x: number;
  y: number;
  rx: number;
  ry: number;
  intensity: number;
}

export interface RailTrack {
  points: Vec2[];
}

export interface ForestZone {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
  trees: Array<{ x: number; y: number; r: number }>;
}

export interface ElevationHill {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  tier: 1 | 2;
  isPlateau?: boolean;
}

export interface MarshZone {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
}

export interface RiverIsland {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
}

export interface CoverObject {
  id: string;
  kind: CoverKind;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius: number;
  hp: number;
  maxHp: number;
  protection: number;
  directional: boolean;
  blocksSight: boolean;
  ownerTeam?: Team;
  // MG nest auto-fire
  fireCooldown?: number;
  facing?: number;
  // Building / railcar properties & garrisoning
  width?: number;
  height?: number;
  floors?: number;
  sizeTier?: 'small' | 'medium' | 'large';
  buildingStyle?: BuildingStyle;
  visionBonus?: number;
  rangeBonus?: number;
  healAura?: boolean;
  volatileFuel?: boolean;
  isCheckpoint?: boolean;
  destroyed?: boolean;
  garrisonTeam?: Team;
  occupantIds?: string[];
  occupantCapacity?: number;
  windowFlash?: number;
  // Enhanced trench & dugout visual dressings
  hasCamoNet?: boolean;
  hasAmmoCrates?: boolean;
  polylineGroupId?: string;
}

export interface Sector {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
  owner: Team | 'neutral';
  captureProgress: number; // -100 (enemy) .. 0 (neutral) .. +100 (player)
  incomeRate: number;
  orderIndex: number;
}

export interface Unit {
  id: string;
  squadId: string;
  team: Team;
  faction: FactionId;
  kind: UnitKind;
  isVehicle: boolean;
  isStructure: boolean;

  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  turretAngle: number;
  preferredFacing: number | null;
  firingArcHalfAngle: number;

  hp: number;
  maxHp: number;
  armor: number;
  suppression: number;
  morale: number; // 0..100
  routed: boolean;
  rallyTimer: number;
  posture: Posture;
  drill: DrillMode;

  // Smart cover, waypoints & control groups
  coverId: string | null;
  coverBonus: number;
  flanked: boolean;
  targetUnitId: string | null;
  forceFireTarget: Vec2 | null;
  moveTarget: Vec2 | null;
  waypoints: Vec2[];
  attackMoveTarget: Vec2 | null;
  holdPosition: boolean;
  controlGroup: number | null; // 1..5

  // Bounding drill
  boundPhase: number;
  boundTimer: number;

  // Weapons & Ammunition
  weaponRange: number;
  minRange: number;
  weaponDamage: number;
  fireRate: number;
  fireCooldown: number;
  grenadeCooldown: number;
  smokeCooldown: number;
  canPopSmoke: boolean;
  ammo: number;
  maxAmmo: number;
  usesLimitedAmmo: boolean;
  needsSetup: boolean;
  setupProgress: number; // 0..1
  burstRemaining: number;
  burstTimer: number;
  mortarAmmoMode?: MortarAmmoMode;
  antiAirCooldown?: number;

  // Stealth, Recon & Sapper engineering
  stealthLevel: number; // 0..1 (sniper / observer camo)
  stealthBrokenTimer: number;
  laserTargetId: string | null;
  isSapper: boolean;
  mineCharges: number;
  repairTargetId: string | null;
  isRepairing: boolean;
  repairTickTimer: number;

  // Vehicle Subsystems, ERA & APS
  tracksDamaged: boolean;
  turretDamaged: boolean;
  engineDamaged: boolean;
  eraFrontHp: number;
  maxEraFrontHp: number;
  eraSideHp: number;
  maxEraSideHp: number;
  apsCharges: number;
  maxApsCharges: number;
  apsCooldown: number;
  apsFlashTimer: number;

  // Embarkation (Vehicle Mounting & Building Garrisoning)
  mountedInId: string | null;
  garrisonedInId: string | null;
  pendingBoardVehicleId: string | null;
  pendingGarrisonBuildingId: string | null;
  passengerIds: string[];
  passengerCapacity: number;
  firingPortSlots: number;

  // Electronic Warfare & Logistics
  isEwJammer: boolean;
  jamRadius: number;
  jammingActiveTimer: number;
  isAmmoResupplier: boolean;
  ammoSupplyPool: number;
  resupplyCooldown: number;

  // Vision & Fog of War
  visionRange: number;
  revealTimer: number;
  reconMarkedTimer: number;

  // Wounded / Medic Rescue
  bleedoutTimer: number;
  rescuerId: string | null;
  draggingUnitId: string | null;
  healProgress: number;

  // Operational AI echelon & terrain mobility telemetry
  aiEchelon?: 'frontline' | 'reserve';
  aiLaneIndex?: number;
  aiReserveCommitted?: boolean;
  aiReserveTarget?: Vec2 | null;
  onRoad?: boolean;
  terrainSpeedMult?: number;
  inForest: boolean;
  inMarsh: boolean;
  elevationTier: 0 | 1 | 2;
  garrisonVisionBonus?: number;
  garrisonRangeBonus?: number;
  inClinicAura?: boolean;

  // Visual / animation feedback
  walkCycle: number;
  hitFlash: number;
  muzzleFlash: number;
  recoil: number;
  koTimer: number;
  trackTrailTimer: number;
  calloutText: string | null;
  calloutTimer: number;
  selected: boolean;
  speed: number;
  radius: number;
}

export interface Projectile {
  id: string;
  team: Team;
  kind:
    | 'bullet'
    | 'sniper_round'
    | 'autocannon'
    | 'shell'
    | 'rpg'
    | 'javelin'
    | 'thermobaric'
    | 'grenade'
    | 'gl_grenade'
    | 'gmg_grenade'
    | 'drop_grenade'
    | 'mortar'
    | 'smoke_canister';
  x: number;
  y: number;
  z: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  damage: number;
  splashRadius: number;
  antiArmor: number;
  suppressionPower: number;
  life: number;
  maxLife: number;
  progress: number;
  sourceId: string;
  arcHeight?: number;
  apsInterceptable?: boolean;
  topAttack?: boolean;
  ignoreCoverFraction?: number;
  airburst?: boolean;
  forceFire?: boolean;
}

export interface AerialDrone {
  id: string;
  team: Team;
  droneType: DroneType;
  x: number;
  y: number;
  z: number;
  tetherOrigin: Vec2;
  targetX: number;
  targetY: number;
  targetUnitId: string | null;
  speed: number;
  hp: number;
  life: number;
  maxLife: number;
  jamExposure: number;
  jamImmune: boolean;
  grenadesRemaining: number;
  dropCooldown: number;
  spotRadius: number;
  orbitAngle: number;
  exploded: boolean;
}

export interface GroundUgv {
  id: string;
  team: Team;
  x: number;
  y: number;
  facing: number;
  targetX: number;
  targetY: number;
  targetUnitId: string | null;
  speed: number;
  hp: number;
  maxHp: number;
  life: number;
  exploded: boolean;
}

export interface IlluminationFlare {
  id: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface SmokeCloud {
  id: string;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface StrikeTelegraph {
  id: string;
  team: Team;
  kind:
    | 'artillery'
    | 'artillery_airburst'
    | 'artillery_cluster'
    | 'creeping_barrage'
    | 'smoke_screen';
  x: number;
  y: number;
  endX?: number;
  endY?: number;
  stageIndex?: number;
  totalStages?: number;
  radius: number;
  delay: number;
  maxDelay: number;
  shellsRemaining: number;
  salvoInterval: number;
  reconGuided?: boolean;
}

export interface GroundPing {
  x: number;
  y: number;
  kind: 'move' | 'attack' | 'force_fire' | 'alert' | 'rescue' | 'board' | 'resupply' | 'repair' | 'mine';
  life: number;
  maxLife: number;
}

export interface Particle {
  active: boolean;
  kind:
    | 'smoke'
    | 'fire'
    | 'dirt'
    | 'spark'
    | 'ember'
    | 'tracer_hit'
    | 'blood'
    | 'heal'
    | 'debris'
    | 'ew'
    | 'casing'
    | 'aps'
    | 'water';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
}

export interface DecalEvent {
  kind: 'crater' | 'scorch' | 'trench' | 'track' | 'blood';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius: number;
  angle?: number;
}

export interface BattleTimelineSample {
  timeSec: number;
  playerPct: number;
  enemyPct: number;
  frontlinePct: number;
}

export interface BattleEvent {
  id: string;
  timeSec: number;
  category: 'kill' | 'mine' | 'aps' | 'rout' | 'bridge' | 'repair' | 'sector' | 'drone' | 'position';
  text: string;
  team?: Team;
}

export interface UnitClassBreakdown {
  kind: UnitKind;
  label: string;
  playerDeployed: number;
  playerLost: number;
  enemyDeployed: number;
  enemyLost: number;
}

export interface AfterActionReport {
  samples: BattleTimelineSample[];
  events: BattleEvent[];
  breakdown: UnitClassBreakdown[];
}

export interface RunStats {
  elapsedSec: number;
  enemiesNeutralized: number;
  soldiersRescued: number;
  soldiersLost: number;
  trenchesBuilt: number;
  dronesIntercepted: number;
  apsIntercepts: number;
  minesTriggered: number;
  minesCleared: number;
  vehiclesRepaired: number;
  squadsRouted: number;
  ammoDelivered: number;
  sectorsHeld: number;
  totalSectors: number;
  frontlinePct: number;
  playerHqHpPct: number;
  enemyHqHpPct: number;
  playerRemainingPct: number;
  enemyRemainingPct: number;
}

export interface FormationDragPreview {
  active: boolean;
  startWorld: Vec2;
  endWorld: Vec2;
  slots: Vec2[];
  facing: number;
  appendWaypoint: boolean;
}

export interface PolylineDraftPreview {
  active: boolean;
  kind: PolylineFortKind;
  points: Vec2[];
  cursorWorld: Vec2;
  snappedPoint: Vec2 | null;
  totalLength: number;
  chargeCost: number;
  freeInEditor: boolean;
  valid: boolean;
}

export interface CreepingBarragePreview {
  active: boolean;
  startWorld: Vec2;
  endWorld: Vec2;
  stages: Vec2[];
}

export interface HudSelectedUnit {
  id: string;
  kind: UnitKind;
  displayName: string;
  roleLabel: string;
  statusLabel: string;
  hp: number;
  maxHp: number;
  posture: Posture;
  suppression: number;
  morale: number;
  routed: boolean;
  coverBonus: number;
  drill: DrillMode;
  isVehicle: boolean;
  ammo: number;
  maxAmmo: number;
  usesLimitedAmmo: boolean;
  mortarAmmoMode?: MortarAmmoMode;
  mountedInId: string | null;
  garrisonedInId: string | null;
  passengerCount: number;
  passengerCapacity: number;
  firingPortSlots: number;
  isEwJammer: boolean;
  isAmmoResupplier: boolean;
  ammoSupplyPool: number;
  canPopSmoke: boolean;
  smokeCooldown: number;
  tracksDamaged: boolean;
  turretDamaged: boolean;
  engineDamaged: boolean;
  apsCharges: number;
  maxApsCharges: number;
  eraFrontHp: number;
  maxEraFrontHp: number;
  isSapper: boolean;
  mineCharges: number;
  stealthLevel: number;
  controlGroup: number | null;
  waypointCount: number;
  onRoad: boolean;
  terrainSpeedMult: number;
  inForest: boolean;
  inMarsh: boolean;
  elevationTier: 0 | 1 | 2;
  garrisonVisionBonus: number;
  inClinicAura: boolean;
  forceFiring: boolean;
  weaponRange: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  faction: FactionId;
  enemyFaction: FactionId;
  mapId: MapId;
  lighting: LightingMode;
  weather: WeatherMode;
  enemyDoctrine: EnemyDoctrine;
  enemyPosture: EnemyPosture;
  enemyReserveRatio: number;
  enemyReserveCommittedCount: number;
  enemyReserveTotalCount: number;
  enemyAiState: EnemyAiState;
  playerAlive: number;
  playerTotal: number;
  enemyAlive: number;
  enemyTotal: number;
  enemySpotted: number;
  playerCombatPower: number;
  enemyCombatPower: number;
  frontlinePct: number;
  dominanceTimer: number;
  dominanceOwner: Team | null;
  elapsedSec: number;
  timeScale: TimeScale;
  gameSpeed: 1 | 2;
  shakeEnabled: boolean;
  showLosOverlay: boolean;
  showDefenseDebug: boolean;
  selectedCount: number;
  selectedUnits: HudSelectedUnit[];
  selectedMobilityLabel: string | null;
  controlGroupCounts: Record<number, number>;
  activeDrill: DrillMode;
  supportCharges: Record<SupportPowerId, number>;
  enemySupportCharges: Record<SupportPowerId, number>;
  supportCooldowns: Record<SupportPowerId, number>;
  supportMaxCooldowns: Record<SupportPowerId, number>;
  fortifyCharges: Record<FortificationType, number>;
  enemyFortifyCharges: Record<FortificationType, number>;
  commandMode: CommandMode;
  alertBanner: string | null;
  stats: RunStats;
  aar: AfterActionReport;
  sectors: Array<{
    id: string;
    name: string;
    x: number;
    y: number;
    owner: Team | 'neutral';
    captureProgress: number;
  }>;
  minimapUnits: Array<{
    id: string;
    x: number;
    y: number;
    team: Team;
    selected: boolean;
    downed: boolean;
    routed: boolean;
    isStructure: boolean;
    isVehicle: boolean;
    isEwJammer: boolean;
  }>;
  minimapTrenches: Array<{
    id: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    destroyed: boolean;
  }>;
  minimapDugouts: Array<{
    id: string;
    x: number;
    y: number;
    destroyed: boolean;
  }>;
  minimapPillboxes: Array<{
    id: string;
    x: number;
    y: number;
    destroyed: boolean;
  }>;
  minimapDrones: Array<{
    id: string;
    x: number;
    y: number;
    team: Team;
    kind: DroneType | 'ground_ugv';
  }>;
  minimapFlares: Array<{
    id: string;
    x: number;
    y: number;
    radius: number;
  }>;
  minimapMines: Array<{
    id: string;
    x: number;
    y: number;
    kind: MineKind;
    team: Team;
  }>;
  minimapBridges: Array<{
    id: string;
    x: number;
    y: number;
    destroyed: boolean;
  }>;
  minimapForests?: Array<{
    x: number;
    y: number;
    rx: number;
    ry: number;
  }>;
  minimapHills?: Array<{
    x: number;
    y: number;
    rx: number;
    ry: number;
    tier: 1 | 2;
    isPlateau?: boolean;
  }>;
  minimapMarshes?: Array<{
    x: number;
    y: number;
    rx: number;
    ry: number;
  }>;
  minimapRidges?: Array<{
    id: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }>;
  minimapIslands?: Array<{
    x: number;
    y: number;
    rx: number;
    ry: number;
  }>;
  minimapWater?: Array<{
    points: Vec2[];
    halfWidth: number;
    fords: WaterFord[];
  }>;
  minimapRoads?: Array<{
    points: Vec2[];
    width: number;
  }>;
  minimapRails?: Array<{
    points: Vec2[];
  }>;
  minimapBuildings?: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    destroyed: boolean;
  }>;
  playerDeployZone?: DeploymentZone;
  enemyDeployZone?: DeploymentZone;
  spawnLayout?: SpawnLayoutId;
  playerHq?: Vec2;
  enemyHq?: Vec2;
  hasRiver: boolean;
}
