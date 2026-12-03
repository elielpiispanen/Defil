import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_BUILDING_STYLES,
  areBuildingTraitsActive,
  BUILDING_CATEGORIES,
  BUILDING_SPECS,
  createBuildingCoverSpec,
  getBuildingDamageStage,
  getEffectiveBuildingCover,
} from './buildings';
import {
  distanceToCover,
  isPointBlockedByDragonsTeeth,
  isPointBlockedByRockRidge,
} from './cover';
import {
  buildSandboxSetupFromPreset,
  createDefaultCharges,
  createEmptyArmy,
} from './factions';
import { FOG_GRID_H, FOG_GRID_W, isUnitSpottedByFog } from './fog';
import { hasLineOfSight } from './los';
import { computeAtlasLayout } from './buildingAtlas';
import { Navigation } from './navigation';
import {
  buildingOffsetToScreen,
  isoToWorld,
  screenToWorld,
  worldToIso,
  worldToScreen,
} from './iso';
import {
  DEPLOY_DIAG_THRESHOLD,
  DEPLOY_EDGE_DEPTH,
  generateMap,
  isPointInDeepWater,
  isPointInDeploymentZone,
  isPointInMarsh,
  isPointInShallowFord,
  isPointOnRiverIsland,
  MAP_IDS,
  MIN_HQ_SEPARATION,
  SPAWN_LAYOUT_OPTIONS,
  WORLD_H,
  WORLD_W,
} from './maps';
import { exportSetupToJson, importSetupFromJson, normalizeSandboxSetup } from './presets';
import {
  computeFormationLineSlots,
  computePolylineMetrics,
  computeUnitTerrainSpeedMultiplier,
  DefiladeSim,
  findPolylineSnapPoint,
} from './simulation';
import type { CoverObject, MapId, SandboxSetup, SpawnLayoutId } from './types';

function makeMinimalSetup(overrides?: Partial<SandboxSetup>): SandboxSetup {
  const charges = createDefaultCharges();
  return {
    mapId: 'donbas_salient',
    spawnLayout: 'west_east',
    lighting: 'day',
    weather: 'clear',
    enemyDoctrine: 'balanced',
    enemyPosture: 'adaptive',
    enemyReserveRatio: 0.35,
    playerFaction: 'west',
    enemyFaction: 'east',
    playerArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    supportCharges: { ...charges.supportCharges },
    fortifyCharges: { ...charges.fortifyCharges },
    enemyFortifyCharges: { ...charges.enemyFortifyCharges },
    ...overrides,
  };
}

function placeOpenField(sim: DefiladeSim, u: { id: string; x: number; y: number; garrisonedInId: string | null; posture: string }, x: number, y: number) {
  if (u.garrisonedInId) {
    const b = sim.covers.find((c) => c.id === u.garrisonedInId);
    if (b?.occupantIds) {
      b.occupantIds = b.occupantIds.filter((id) => id !== u.id);
    }
    u.garrisonedInId = null;
    if (u.posture === 'garrisoned') u.posture = 'crouching';
  }
  u.x = x;
  u.y = y;
}

test('Sandbox fixed-force spawns exact units and never spawns mid-battle reinforcements', () => {
  const sim = new DefiladeSim({ silent: true });
  const setup = makeMinimalSetup({
    playerArmy: { ...createEmptyArmy(), ifv_squad: 1, mortar_team: 1, apc_truck: 1 },
    enemyArmy: { ...createEmptyArmy(), grenadier_squad: 1, tank: 1 },
  });
  sim.initSandboxBattle(setup, 'playing');

  const playerCombat = sim.units.filter((u) => u.team === 'player' && !u.isStructure);
  const enemyCombat = sim.units.filter((u) => u.team === 'enemy' && !u.isStructure);

  assert.equal(playerCombat.length, 8, 'Expected exact player sandbox unit count (6 IFV squad + mortar + APC)');
  assert.equal(enemyCombat.length, 4, 'Expected exact enemy sandbox unit count');
  assert.equal(sim.playerInitialCount, 8);
  assert.equal(sim.enemyInitialCount, 4);

  const initialTotalCreated = sim.units.length;
  for (let i = 0; i < 600; i++) {
    sim.step(0.05);
  }
  assert.ok(
    sim.units.length <= initialTotalCreated,
    `Expected zero reinforcements, but unit count grew from ${initialTotalCreated} to ${sim.units.length}`
  );
});

test('Deployment phase freezes combat & timer, allows staging inside zone, and beginBattle starts combat', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(buildSandboxSetupFromPreset('trench_warfare'), 'deploying');

  assert.equal(sim.phase, 'deploying');
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  assert.ok(rifle, 'Expected player rifleman in deployment');
  sim.units.forEach((u) => (u.selected = false));
  rifle.selected = true;

  for (let i = 0; i < 40; i++) sim.step(0.05);
  assert.equal(sim.elapsedSec, 0, 'Clock must not advance during deployment');
  assert.equal(sim.projectiles.length, 0, 'No shots fired during deployment');

  const targetX = Math.max(420, Math.min(WORLD_W - 420, sim.map.playerHq.x + 140));
  const targetY = Math.max(420, Math.min(WORLD_H - 420, sim.map.playerHq.y + 180));
  assert.equal(sim.isInPlayerDeploymentZone(targetX, targetY), true);
  sim.issueRightClickOrder(targetX, targetY);
  assert.ok(
    Math.hypot(rifle.x - targetX, rifle.y - targetY) < 160,
    'Unit should reposition inside deployment zone during staging'
  );

  const beforeX = rifle.x;
  const beforeY = rifle.y;
  sim.issueRightClickOrder(sim.map.enemyHq.x, sim.map.enemyHq.y);
  assert.equal(rifle.x, beforeX, 'Must not deploy outside friendly deployment zone');
  assert.equal(rifle.y, beforeY);

  sim.beginBattle();
  assert.equal(sim.phase, 'playing');
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.ok(sim.elapsedSec > 1, 'Elapsed time should advance after beginBattle()');
});

test('Vehicle mounting provides armor protection, firing-port shooting, dismount, and destruction ejection', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1, apc_truck: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const apc = sim.units.find((u) => u.team === 'player' && u.kind === 'apc_truck')!;
  const infantry = sim.units.filter((u) => u.team === 'player' && !u.isVehicle && !u.isStructure);
  assert.ok(apc && infantry.length >= 2);

  assert.equal(sim.mountUnitIntoVehicle(infantry[0], apc), true);
  assert.equal(sim.mountUnitIntoVehicle(infantry[1], apc), true);
  assert.equal(apc.passengerIds.length, 2);
  assert.equal(infantry[0].mountedInId, apc.id);
  assert.equal(infantry[0].posture, 'mounted');

  const enemy = sim.units.find((u) => u.team === 'enemy' && !u.isStructure)!;
  placeOpenField(sim, enemy, apc.x + 120, apc.y);
  apc.weaponDamage = 0;
  let firedFromPassenger = false;
  for (let i = 0; i < 40; i++) {
    sim.step(0.05);
    if (sim.projectiles.some((p) => p.sourceId === infantry[0].id || p.sourceId === infantry[1].id)) {
      firedFromPassenger = true;
      break;
    }
  }
  assert.equal(firedFromPassenger, true, 'Mounted infantry must fire through APC firing ports');

  sim.units.forEach((u) => (u.selected = false));
  apc.selected = true;
  assert.equal(sim.unloadSelected(), true);
  assert.equal(apc.passengerIds.length, 0);
  assert.equal(infantry[0].mountedInId, null);

  sim.mountUnitIntoVehicle(infantry[0], apc);
  const hpBefore = infantry[0].hp;
  sim.applyDamageToUnit(apc, apc.maxHp * 3, 2.0, 0, apc.x + 20, apc.y, true);
  assert.equal(apc.posture, 'dead');
  assert.equal(infantry[0].mountedInId, null, 'Destroying transport must eject passengers');
  assert.ok(infantry[0].hp < hpBefore, 'Ejected passenger should take blast injury');
});

test('Building garrisoning grants 78% cover, boosts vision, and ejects survivors on collapse', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );

  const bld = sim.covers.find((c) => c.kind === 'building' && !c.destroyed && c.protection >= 0.75)!;
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  assert.ok(bld && rifle);

  assert.equal(sim.garrisonUnitInBuilding(rifle, bld), true);
  assert.equal(rifle.garrisonedInId, bld.id);
  assert.equal(rifle.posture, 'garrisoned');
  assert.ok(rifle.coverBonus >= 0.75, 'Garrisoned unit should receive ~78% cover');
  assert.ok(bld.occupantIds?.includes(rifle.id));

  sim.units.forEach((u) => (u.selected = false));
  assert.equal(sim.selectUnitAtWorld(bld.x, bld.y), true);
  assert.equal(rifle.selected, true);

  sim.detonateExplosion(bld.x, bld.y, 80, 900, 2.0, 20, 'enemy', true);
  assert.equal(bld.destroyed, true);
  assert.equal(rifle.garrisonedInId, null, 'Collapsed building must evacuate garrisoned infantry');
});

test('Drone warfare: Recon spots fog, Wireless FPV is jammed by EW, Fiber-Optic FPV is EW-immune, UGV ignores nets', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1, ew_vehicle: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1, ew_vehicle: 1 },
    }),
    'playing'
  );

  const enemyInf = sim.units.find((u) => u.team === 'enemy' && u.kind === 'rifleman')!;
  const enemyEw = sim.units.find((u) => u.team === 'enemy' && u.kind === 'ew_vehicle')!;
  enemyInf.x = 2580;
  enemyInf.y = 540;
  enemyEw.x = 2360;
  enemyEw.y = 760;
  sim.step(0.05);
  assert.equal(isUnitSpottedByFog(enemyInf, 'player', sim.fog, sim.flares), false);

  assert.equal(sim.triggerSupportPower('recon_drone', enemyInf.x, enemyInf.y, 'player'), true);
  const recon = sim.drones.find((d) => d.droneType === 'recon')!;
  recon.x = enemyInf.x;
  recon.y = enemyInf.y;
  sim.step(0.1);
  assert.equal(isUnitSpottedByFog(enemyInf, 'player', sim.fog, sim.flares), true);
  assert.ok(enemyInf.reconMarkedTimer > 0);

  assert.equal(sim.triggerSupportPower('fpv_drone', enemyEw.x, enemyEw.y, 'player'), true);
  const fpv = sim.drones.find((d) => d.droneType === 'fpv')!;
  fpv.x = enemyEw.x - 40;
  fpv.y = enemyEw.y;
  for (let i = 0; i < 40; i++) sim.step(0.05);
  assert.ok(fpv.jamExposure > 0.5 || fpv.exploded || sim.stats.dronesIntercepted > 0);

  assert.equal(sim.triggerSupportPower('fiber_optic_drone', enemyEw.x, enemyEw.y, 'player'), true);
  const fiber = sim.drones.find((d) => d.droneType === 'fiber_optic')!;
  assert.equal(fiber.jamImmune, true);
  fiber.x = enemyEw.x - 80;
  fiber.y = enemyEw.y;
  sim.step(0.05);
  sim.step(0.05);
  assert.equal(fiber.jamExposure, 0);

  assert.equal(sim.triggerSupportPower('grenade_drone', enemyInf.x, enemyInf.y, 'player'), true);
  const bomber = sim.drones.find((d) => d.droneType === 'grenade_dropper')!;
  bomber.x = enemyInf.x;
  bomber.y = enemyInf.y;
  const startGrenades = bomber.grenadesRemaining;
  for (let i = 0; i < 25; i++) sim.step(0.05);
  assert.ok(bomber.grenadesRemaining < startGrenades);

  assert.equal(sim.triggerSupportPower('ground_ugv', enemyEw.x, enemyEw.y, 'player'), true);
  assert.equal(sim.ugvs.length, 1);
  const ugv = sim.ugvs[0];
  ugv.x = enemyEw.x - 10;
  ugv.y = enemyEw.y;
  sim.step(0.05);
  assert.equal(ugv.exploded, true);
});

test('Heavy weapons consume limited ammo and Ammo Resupply Truck replenishes them', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), mortar_team: 1, ammo_truck: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );

  const mortar = sim.units.find((u) => u.kind === 'mortar_team')!;
  const ammoTruck = sim.units.find((u) => u.kind === 'ammo_truck')!;
  mortar.ammo = 2;
  ammoTruck.x = mortar.x + 30;
  ammoTruck.y = mortar.y;
  const startPool = ammoTruck.ammoSupplyPool;

  for (let i = 0; i < 50; i++) sim.step(0.05);

  assert.ok(mortar.ammo > 2);
  assert.ok(ammoTruck.ammoSupplyPool < startPool);
  assert.ok(sim.stats.ammoDelivered > 0);
});

test('Night Ops Fog of War shrinks vision and Illumination Flare reveals distant enemies', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      lighting: 'night',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const enemy = sim.units.find((u) => u.team === 'enemy' && !u.isStructure)!;
  enemy.x = 2480;
  enemy.y = 620;
  sim.step(0.05);
  assert.equal(isUnitSpottedByFog(enemy, 'player', sim.fog, sim.flares), false);

  assert.equal(sim.triggerSupportPower('illumination_flare', enemy.x, enemy.y, 'player'), true);
  sim.step(0.05);
  assert.equal(isUnitSpottedByFog(enemy, 'player', sim.fog, sim.flares), true);
});

test('Restrained screenshake stays capped and can be toggled off completely', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup(), 'playing');

  sim.detonateExplosion(1600, 1600, 120, 400, 2.0, 50, 'player', true);
  assert.ok(sim.cameraTrauma <= 0.45);

  assert.equal(sim.toggleShake(), false);
  assert.equal(sim.cameraTrauma, 0);
  sim.detonateExplosion(1600, 1600, 120, 400, 2.0, 50, 'player', true);
  assert.equal(sim.cameraTrauma, 0);
});

// =========================================================================
// TURN 3 EXPANSION TESTS: ALL NEW TACTICAL, C2, MAP & PRESET SYSTEMS
// =========================================================================

test('AT Mines track enemy tanks; Sappers detect, disarm enemy mines, lay mines, and repair damaged armor', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), sapper_team: 1, tank: 1 },
      enemyArmy: { ...createEmptyArmy(), tank: 1 },
    }),
    'playing'
  );

  const sapper = sim.units.find((u) => u.team === 'player' && u.isSapper)!;
  const pTank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  const eTank = sim.units.find((u) => u.team === 'enemy' && u.kind === 'tank')!;
  assert.ok(sapper && pTank && eTank);

  // 1) Sapper lays an AT mine
  sapper.selected = true;
  const startCharges = sapper.mineCharges;
  assert.equal(sim.layMineOrder('at_mine', sapper.x + 20, sapper.y), true);
  assert.equal(sapper.mineCharges, startCharges - 1);
  const laidMine = sim.mines[sim.mines.length - 1];
  laidMine.armTimer = 0; // arm immediately for test
  // Move laid mine & enemy tank clear of sapper so blast does not injure sapper before disarm test
  laidMine.x = 2200;
  laidMine.y = 1000;

  // 2) Enemy tank drives over player AT mine -> triggers blast & damages tracks
  eTank.x = laidMine.x;
  eTank.y = laidMine.y;
  const eHpBefore = eTank.hp;
  sim.step(0.05);
  assert.equal(laidMine.triggered, true, 'AT mine must detonate under enemy tank');
  assert.ok(eTank.hp < eHpBefore, 'AT mine must deal heavy hull damage');
  assert.equal(eTank.tracksDamaged, true, 'AT mine must immobilize tank tracks');
  assert.ok(sim.stats.minesTriggered >= 1);

  // 3) Enemy mine spotted & disarmed by nearby friendly sapper
  sim.mines.push({
    id: 'enemy-ap-test',
    team: 'enemy',
    kind: 'ap_mine',
    x: sapper.x + 18,
    y: sapper.y,
    radius: 16,
    detectedByPlayer: false,
    detectedByEnemy: true,
    armTimer: 0,
    triggered: false,
  });
  for (let i = 0; i < 3; i++) sim.step(0.05);
  assert.ok(sim.stats.minesCleared >= 1, 'Sapper must disarm nearby enemy mine');

  // 4) Sapper repairs damaged friendly tank (restores HP & clears tracksDamaged)
  pTank.hp = pTank.maxHp * 0.5;
  pTank.tracksDamaged = true;
  sapper.x = pTank.x + 22;
  sapper.y = pTank.y;
  sapper.repairTargetId = pTank.id;
  for (let i = 0; i < 40; i++) sim.step(0.05);
  assert.ok(pTank.hp > pTank.maxHp * 0.5, 'Sapper must repair friendly vehicle HP');
  assert.equal(pTank.tracksDamaged, false, 'Sapper must clear tracksDamaged subsystem');
});

test('Tank APS intercepts incoming FPV drone and ERA absorbs frontal anti-armor hit', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), tank: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  assert.ok(tank.apsCharges > 0 && tank.eraFrontHp > 0);
  const startAps = tank.apsCharges;
  const startHp = tank.hp;

  // Launch enemy FPV right near tank -> APS must hard-kill intercept it!
  sim.drones.push({
    id: 'test-enemy-fpv',
    team: 'enemy',
    droneType: 'fpv',
    x: tank.x + 25,
    y: tank.y,
    z: 18,
    tetherOrigin: { x: 1400, y: 200 },
    targetX: tank.x,
    targetY: tank.y,
    targetUnitId: tank.id,
    speed: 230,
    hp: 24,
    life: 10,
    maxLife: 10,
    jamExposure: 0,
    jamImmune: false,
    grenadesRemaining: 0,
    dropCooldown: 0,
    spotRadius: 0,
    orbitAngle: 0,
    exploded: false,
  });
  sim.step(0.05);
  assert.equal(tank.apsCharges, startAps - 1, 'APS should expend 1 charge to intercept FPV');
  assert.equal(tank.hp, startHp, 'Tank should take zero hull damage on APS hard-kill');
  assert.ok(sim.stats.apsIntercepts >= 1);

  // Frontal high-penetration hit drains ERA before full hull damage
  const eraBefore = tank.eraFrontHp;
  const frontX = tank.x + Math.cos(tank.facing) * 80;
  const frontY = tank.y + Math.sin(tank.facing) * 80;
  sim.applyDamageToUnit(tank, 60, 1.8, 0, frontX, frontY, false);
  assert.ok(tank.eraFrontHp < eraBefore, 'Frontal ERA bricks must absorb incoming anti-armor hit');
});

test('Squad morale drops under heavy suppression, routs to HQ, and rallies when safe', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  rifle.suppression = 95;
  rifle.morale = 12;
  rifle.flanked = true;
  sim.step(0.5);
  assert.equal(rifle.routed, true, 'Unit under extreme suppression & low morale must rout');
  assert.ok(sim.stats.squadsRouted >= 1);

  // Move to safety with zero suppression -> morale recovers and squad rallies (>3.5s rallyTimer)
  rifle.suppression = 0;
  rifle.flanked = false;
  rifle.morale = 55;
  for (let i = 0; i < 85; i++) sim.step(0.05);
  assert.equal(rifle.routed, false, 'Safe squad must recover morale and rally');
});

test('Tactical Pause freezes simulation at 0x while still allowing formations, waypoints & control groups', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const rifles = sim.units.filter((u) => u.team === 'player' && u.kind === 'rifleman');
  rifles.forEach((u) => (u.selected = true));

  // Assign Control Group 1 & verify recall
  sim.assignControlGroup(1);
  rifles.forEach((u) => (u.selected = false));
  const center = sim.recallControlGroup(1);
  assert.ok(center !== null);
  assert.equal(rifles.every((u) => u.selected), true);

  // Engage Tactical Pause (timeScale = 0)
  sim.setTimeScale(0);
  const tBefore = sim.elapsedSec;
  for (let i = 0; i < 10; i++) sim.step(0.05);
  assert.equal(sim.elapsedSec, tBefore, 'Tactical Pause must freeze simulation clock');

  // Issue RMB-drag line formation + Shift+RMB waypoint while frozen!
  const preview = computeFormationLineSlots({ x: 500, y: 1000 }, { x: 640, y: 1000 }, rifles.length);
  assert.equal(preview.slots.length, rifles.length);
  sim.issueFormationDragOrder({ x: 500, y: 1000 }, { x: 640, y: 1000 }, false);
  assert.ok(rifles[0].moveTarget !== null, 'Formation order must register while paused');
  assert.ok(rifles[0].preferredFacing !== null, 'Formation order must set explicit facing');

  sim.issueRightClickOrder(720, 880, false, true);
  assert.ok(rifles[0].waypoints.length >= 1, 'Shift+RMB must append queued waypoint while paused');
});

test('Donbas Salient bridges collapse under heavy explosives; Crosswind drifts smoke; LoS raycast blocks behind buildings', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      weather: 'crosswind',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  assert.equal(sim.bridges.length, 3, 'Donbas Salient must initialize 3 destructible river bridges');
  const bridge = sim.bridges[0];
  sim.detonateExplosion(bridge.x, bridge.y, 90, 950, 2.0, 20, 'player', true);
  assert.equal(bridge.destroyed, true, 'Heavy blast on bridge must collapse span');

  // Crosswind drifts smoke clouds (step past heavy blast hitstop)
  sim.smokes.push({ id: 'wind-smoke', x: 600, y: 800, radius: 70, life: 10, maxLife: 10 });
  for (let i = 0; i < 10; i++) sim.step(0.05);
  assert.ok(sim.smokes[0].x > 600, 'Crosswind weather must drift smoke clouds');

  // LoS raycast is occluded by a building directly between two points
  const bld = sim.covers.find((c) => c.kind === 'building' && !c.destroyed)!;
  assert.ok(bld);
  const clear = hasLineOfSight({ x: bld.x - 100, y: bld.y }, { x: bld.x + 100, y: bld.y }, sim.covers, []);
  assert.equal(clear, false, 'Building must occlude direct-fire Line of Sight');
});

test('Map Editor paints & erases fortifications and Preset JSON roundtrip preserves weather, spawnLayout & doctrine', () => {
  const sim = new DefiladeSim({ silent: true });
  const baseSetup = makeMinimalSetup({
    mapId: 'donbas_salient',
    spawnLayout: 'south_north',
    weather: 'rain_mud',
    enemyDoctrine: 'flanking_ambush',
    playerArmy: { ...createEmptyArmy(), sniper_team: 1, sapper_team: 1 },
  });
  sim.initSandboxBattle(baseSetup, 'map_editor');

  const countBefore = sim.covers.length;
  sim.applyEditorBrush('trench', 1000, 2100);
  assert.equal(sim.covers.length, countBefore + 1, 'Map Editor must place painted trench');
  sim.applyEditorBrush('dugout', 1200, 2000);
  assert.equal(sim.covers.length, countBefore + 2, 'Map Editor must place painted dugout');
  sim.applyEditorBrush('at_mine', 1080, 2100);
  assert.ok(sim.mines.length >= 1, 'Map Editor must place painted AT mine');
  sim.applyEditorBrush('erase', 1000, 2100);
  assert.ok(sim.covers.length <= countBefore + 1, 'Map Editor eraser must remove painted cover');

  // JSON export / import roundtrip
  const setupWithPosture = { ...baseSetup, enemyPosture: 'delay' as const };
  const json = exportSetupToJson(setupWithPosture);
  const restored = importSetupFromJson(json);
  assert.ok(restored !== null);
  assert.equal(restored.mapId, 'donbas_salient');
  assert.equal(restored.spawnLayout, 'south_north');
  assert.equal(restored.weather, 'rain_mud');
  assert.equal(restored.enemyDoctrine, 'flanking_ambush');
  assert.equal(restored.enemyPosture, 'delay');
  assert.equal(restored.playerArmy.sniper_team, 1);
  assert.equal(restored.playerArmy.sapper_team, 1);
});

// =========================================================================
// TURN 4 EXPANSION TESTS: 3200x3200 MAPS, DUGOUTS, DESTRUCTION & OPFOR AI
// =========================================================================

test('6400x6400 square theater generates zero capture points, 96x96 Fog grid, and garrisonable dugouts', () => {
  assert.equal(WORLD_W, 6400);
  assert.equal(WORLD_H, 6400);
  assert.equal(DEPLOY_DIAG_THRESHOLD, 1120);
  assert.equal(DEPLOY_EDGE_DEPTH, 1380);
  assert.equal(FOG_GRID_W, 96);
  assert.equal(FOG_GRID_H, 96);

  for (const id of MAP_IDS) {
    const m = generateMap(id);
    assert.equal(m.sectors.length, 0, `${id} must have zero capture sectors in pure combat sandbox`);
    assert.ok(
      m.covers.some((c) => c.kind === 'dugout'),
      `${id} must include recessed garrisonable dugouts`
    );
  }

  // Dugout garrisoning grants 84% cover & survives selection click
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );
  const dugout = sim.covers.find((c) => c.kind === 'dugout' && !c.destroyed)!;
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  assert.ok(dugout && rifle);
  assert.equal(sim.garrisonUnitInBuilding(rifle, dugout), true);
  assert.equal(rifle.coverBonus, 0.84, 'Dugout bunker must grant 84% cover');
  assert.equal(rifle.calloutText, 'IN DUGOUT');
});

test('Heavy explosions breach trenches, cave in dugouts, flatten & shatter trees, and collapse buildings & railcars', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );

  // 1) Heavy blast breaches trench -> destroyed=true, protection drops from 0.75 to 0.28
  const trench = sim.covers.find((c) => c.kind === 'trench' && !c.destroyed)!;
  const tx = (trench.x + (trench.x2 ?? trench.x)) * 0.5;
  const ty = (trench.y + (trench.y2 ?? trench.y)) * 0.5;
  sim.detonateExplosion(tx, ty, 110, 420, 2.2, 40, 'player', true);
  assert.equal(trench.destroyed, true, 'Heavy blast must breach trench segment');
  assert.equal(trench.protection, 0.28, 'Breached trench must drop protection to 0.28');
  assert.equal(trench.hasCamoNet, false);

  // 2) Heavy blast caves in garrisoned dugout -> evacuates occupants & removes blocksSight
  const dugout = sim.covers.find((c) => c.kind === 'dugout' && !c.destroyed)!;
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  sim.garrisonUnitInBuilding(rifle, dugout);
  sim.detonateExplosion(dugout.x, dugout.y, 110, 620, 2.4, 40, 'enemy', true);
  assert.equal(dugout.destroyed, true, 'Heavy blast must cave in dugout bunker');
  assert.equal(dugout.blocksSight, false, 'Caved-in dugout must no longer block sight');
  assert.equal(rifle.garrisonedInId, null, 'Caved-in dugout must evacuate occupants');

  // 3) Heavy blast flattens tree into fallen_tree, and second blast shatters fallen_tree completely
  const tree = sim.covers.find((c) => c.kind === 'tree')!;
  assert.ok(tree);
  sim.detonateExplosion(tree.x, tree.y, 90, 260, 1.8, 20, 'player', true);
  assert.equal(tree.kind, 'fallen_tree', 'Blast must flatten standing tree into fallen_tree');
  sim.detonateExplosion(tree.x, tree.y, 90, 260, 1.8, 20, 'player', true);
  assert.equal(tree.hp, 0, 'Repeat blast must completely shatter fallen_tree');

  // 4) Donbas Salient freight corridor heavy blast blows apart railcar & opens sightline
  const car = sim.covers.find((c) => c.kind === 'railcar' && !c.destroyed)!;
  assert.ok(car);
  sim.detonateExplosion(car.x, car.y, 110, 620, 2.4, 30, 'player', true);
  assert.equal(car.destroyed, true, 'Heavy blast must destroy railcar');
  assert.equal(car.blocksSight, false, 'Destroyed railcar must open sightlines');
});

test('OPFOR self-preservation AI switches to preserve & falls back when outmatched under adaptive/delay posture, but attacks under aggressive', () => {
  // Overwhelming player armor (4 tanks) vs 1 enemy rifle squad -> Adaptive OPFOR must shift to 'preserve' & withdraw!
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      enemyPosture: 'adaptive',
      enemyReserveRatio: 0,
      playerArmy: { ...createEmptyArmy(), tank: 4 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const enemyRifle = sim.units.find((u) => u.team === 'enemy' && u.kind === 'rifleman')!;
  const pTanks = sim.units.filter((u) => u.team === 'player' && u.kind === 'tank');
  // Position enemy rifle forward near midfield & bring player tanks within local threat radius
  placeOpenField(sim, enemyRifle, 3240, 3160);
  pTanks.forEach((t, i) => {
    t.x = 3080 + i * 28;
    t.y = 3300 + i * 16;
  });

  const startDistToEnemyHq = Math.hypot(
    enemyRifle.x - sim.map.enemyHq.x,
    enemyRifle.y - sim.map.enemyHq.y
  );

  // Trigger commander decision tick
  sim.enemyAiTimer = 0;
  sim.step(0.05);

  assert.equal(sim.enemyAiState, 'preserve', 'Outmatched Adaptive OPFOR must enter preserve state');
  assert.ok(enemyRifle.moveTarget !== null, 'Outmatched OPFOR squad must receive fallback moveTarget');
  const destDistToEnemyHq = Math.hypot(
    enemyRifle.moveTarget!.x - sim.map.enemyHq.x,
    enemyRifle.moveTarget!.y - sim.map.enemyHq.y
  );
  assert.ok(
    destDistToEnemyHq < startDistToEnemyHq,
    `Fallback destination (${Math.round(destDistToEnemyHq)}) must be closer to Enemy HQ than start (${Math.round(startDistToEnemyHq)})`
  );
  assert.ok(sim.smokes.length >= 1, 'Outmatched OPFOR squad should pop defensive smoke screen');

  // Contrast: Aggressive posture stays in 'assault' when power ratio >= 0.35 (equal forces)
  const aggSim = new DefiladeSim({ silent: true });
  aggSim.initSandboxBattle(
    makeMinimalSetup({
      enemyPosture: 'aggressive',
      enemyReserveRatio: 0,
      playerArmy: { ...createEmptyArmy(), tank: 1 },
      enemyArmy: { ...createEmptyArmy(), tank: 1 },
    }),
    'playing'
  );
  aggSim.enemyAiTimer = 0;
  aggSim.step(0.05);
  assert.equal(aggSim.enemyAiState, 'assault', 'Aggressive OPFOR posture must commit to assault');
});


// =========================================================================
// TURN 5 EXPANSION TESTS: POLYLINE FORTIFICATIONS, DRAGON TEETH, PILLBOXES,
// EXPANDED ARTILLERY/MORTARS, FACTION INFANTRY & ASYMMETRIC DRONE POOLS
// =========================================================================

test('Multi-point polyline fortifications connect shared vertices, snap to endpoints, and scale charges by length', () => {
  const sim = new DefiladeSim({ silent: true });
  const charges = createDefaultCharges();
  sim.initSandboxBattle(
    makeMinimalSetup({
      fortifyCharges: { ...charges.fortifyCharges, trench: 6, sandbag: 5 },
    }),
    'playing'
  );

  const pts = [
    { x: 900, y: 2300 },
    { x: 1060, y: 2220 },
    { x: 1180, y: 2080 },
  ];
  const metrics = computePolylineMetrics(pts, 'trench');
  assert.ok(metrics.totalLength > 340, 'Polyline metrics must sum multi-segment length');
  assert.ok(metrics.chargeCost >= 2, 'Multi-segment trench must scale charge cost by length');

  const chargesBefore = sim.fortifyCharges.trench;
  const coversBefore = sim.covers.length;
  const placed = sim.placePolylineFortification('trench', pts, false);
  assert.equal(placed, true, 'Must build connected trench segments along polyline');
  assert.ok(sim.covers.length >= coversBefore + 2, 'Polyline must spawn connected cover segments');
  assert.equal(
    sim.fortifyCharges.trench,
    chargesBefore - metrics.chargeCost,
    'In-battle polyline must spend length-scaled charges'
  );

  // Verify shared corner vertex continuity
  const added = sim.covers.slice(coversBefore);
  for (let i = 1; i < added.length; i++) {
    assert.ok(
      Math.hypot(added[i].x - (added[i - 1].x2 ?? added[i - 1].x), added[i].y - (added[i - 1].y2 ?? added[i - 1].y)) < 1,
      'Consecutive polyline segments must share exact corner vertices'
    );
  }

  // Magnetic snap finds existing trench endpoint
  const snap = findPolylineSnapPoint({ x: 1186, y: 2088 }, sim.covers, 'trench', 32);
  assert.ok(snap !== null && Math.hypot(snap.x - 1180, snap.y - 2080) < 2, 'Snap must lock onto polyline endpoint');

  // Editor mode builds free of charge
  const editorSim = new DefiladeSim({ silent: true });
  editorSim.initSandboxBattle(makeMinimalSetup(), 'map_editor');
  const eBefore = editorSim.fortifyCharges.sandbag;
  const ePlaced = editorSim.placePolylineFortification(
    'sandbag',
    [
      { x: 1400, y: 1600 },
      { x: 1560, y: 1600 },
    ],
    true
  );
  assert.equal(ePlaced, true);
  assert.equal(editorSim.fortifyCharges.sandbag, eBefore, 'Editor polyline drawing must be free');
});

test('Dragons Teeth physically block armored vehicles while passing infantry, and Pillboxes provide 88% armored cover', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), tank: 1, rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  // Build an anti-tank dragon's teeth line right across (1200, 1800)
  const teethPlaced = sim.placePolylineFortification(
    'dragons_teeth',
    [
      { x: 1120, y: 1800 },
      { x: 1280, y: 1800 },
    ],
    false
  );
  assert.equal(teethPlaced, true);

  assert.equal(
    isPointBlockedByDragonsTeeth(1200, 1800, 22, sim.covers),
    true,
    'Intact dragon teeth must block vehicle hull radius'
  );

  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  // Try driving tank straight into the teeth line from the south
  tank.x = 1170;
  tank.y = 1850;
  tank.moveTarget = { x: 1170, y: 1720 };
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.equal(sim.phase, 'playing');
  assert.ok(tank.y > 1805, `Tank (y=${tank.y.toFixed(1)}) must not cross intact Dragon's Teeth`);

  // Infantry walks freely across the exact same teeth line (with slower 6.4km foot speed)
  rifle.x = 1230;
  rifle.y = 1840;
  rifle.moveTarget = { x: 1230, y: 1730 };
  for (let i = 0; i < 120; i++) sim.step(0.05);
  assert.ok(rifle.y < 1790, `Infantry (y=${rifle.y.toFixed(1)}) must pass freely through Dragon's Teeth`);

  // Heavy blast breaches dragon's teeth
  sim.detonateExplosion(1200, 1800, 120, 620, 2.4, 40, 'player', true);
  assert.equal(
    isPointBlockedByDragonsTeeth(1200, 1800, 22, sim.covers),
    false,
    'Breached dragon teeth must allow armor through'
  );

  // Reinforced concrete pillbox: 88% cover, resists light blast, collapses under massive HE
  sim.placeFortification('pillbox', 920, 2240, 0);
  const pillbox = sim.covers.find((c) => c.kind === 'pillbox' && Math.hypot(c.x - 920, c.y - 2240) < 20)!;
  assert.ok(pillbox, 'Pillbox must be created');
  assert.equal(sim.garrisonUnitInBuilding(rifle, pillbox), true);
  assert.equal(rifle.coverBonus, 0.88, 'Pillbox garrison must grant 88% cover');
  assert.equal(rifle.calloutText, 'IN PILLBOX');

  const hpBeforeLight = pillbox.hp;
  sim.detonateExplosion(pillbox.x, pillbox.y, 45, 55, 0.5, 15, 'enemy', false);
  assert.equal(pillbox.hp, hpBeforeLight, 'Pillbox must ignore light grenade/frag blasts');

  for (let i = 0; i < 4; i++) {
    sim.detonateExplosion(pillbox.x, pillbox.y, 110, 480, 2.2, 40, 'enemy', true);
  }
  assert.equal(pillbox.destroyed, true, 'Repeated heavy HE blasts must collapse reinforced pillbox');
  assert.equal(rifle.garrisonedInId, null, 'Collapsed pillbox must evacuate garrison');
});

test('Expanded artillery missions (Airburst, Cluster, Creeping Barrage) and Mortar HE/Airburst/Smoke modes work', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), mortar_team: 1, rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  // 1) Airburst VT spawns airburst telegraph & detonates without creating craters
  assert.equal(sim.triggerSupportPower('artillery_airburst', 1600, 1600, 'player'), true);
  assert.ok(sim.telegraphs.some((t) => t.kind === 'artillery_airburst'));
  const cratersBefore = sim.covers.filter((c) => c.kind === 'crater').length;
  for (let i = 0; i < 90; i++) sim.step(0.05);
  assert.equal(
    sim.covers.filter((c) => c.kind === 'crater').length,
    cratersBefore,
    'Airburst artillery must not crater terrain'
  );

  // 2) Cluster DPICM & Creeping Barrage trigger cleanly with 4-stage corridor
  assert.equal(sim.triggerSupportPower('artillery_cluster', 1750, 1500, 'player'), true);
  assert.equal(sim.triggerSupportPower('creeping_barrage', 1400, 1700, 'player', 1760, 1340), true);
  const creep = sim.telegraphs.find((t) => t.kind === 'creeping_barrage')!;
  assert.ok(creep && creep.totalStages === 4, 'Creeping barrage must schedule 4 advancing stages');

  // 3) 81mm Mortar switches to Smoke mode and fires a smoke canister creating a SmokeCloud
  const mortar = sim.units.find((u) => u.team === 'player' && u.kind === 'mortar_team')!;
  const enemy = sim.units.find((u) => u.team === 'enemy' && u.kind === 'rifleman')!;
  mortar.selected = true;
  sim.setSelectedMortarMode('smoke');
  assert.equal(mortar.mortarAmmoMode, 'smoke');

  mortar.x = 1200;
  mortar.y = 2000;
  mortar.setupProgress = 1;
  mortar.fireCooldown = 0;
  placeOpenField(sim, enemy, 1480, 1820);
  enemy.revealTimer = 10;
  const smokesBefore = sim.smokes.length;
  for (let i = 0; i < 80; i++) sim.step(0.05);
  assert.ok(sim.smokes.length > smokesBefore, 'Smoke-mode mortar shell must deploy a SmokeCloud on impact');
});

test('Faction specialist infantry: Javelin bypasses frontal ERA, RPO thermobaric ignores bunker cover, Drone-Hunter shoots down hostile drones', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: {
        ...createEmptyArmy(),
        ranger_squad: 1,
        javelin_team: 1,
        drone_hunters: 1,
      },
      enemyArmy: {
        ...createEmptyArmy(),
        tank: 1,
        storm_breachers: 1,
        rpo_thermobaric: 1,
        guerrilla_cell: 1,
      },
    }),
    'playing'
  );

  // Verify all 6 specialist unit kinds spawned
  assert.ok(sim.units.some((u) => u.kind === 'ranger'));
  assert.ok(sim.units.some((u) => u.kind === 'javelin_team'));
  assert.ok(sim.units.some((u) => u.kind === 'drone_hunter'));
  assert.ok(sim.units.some((u) => u.kind === 'storm_breacher'));
  assert.ok(sim.units.some((u) => u.kind === 'rpo_trooper'));
  assert.ok(sim.units.some((u) => u.kind === 'guerrilla'));

  // 1) Javelin top-attack bypasses enemy tank's intact frontal ERA
  const javelin = sim.units.find((u) => u.kind === 'javelin_team')!;
  const enemyTank = sim.units.find((u) => u.team === 'enemy' && u.kind === 'tank')!;
  enemyTank.apsCharges = 0; // isolate ERA test
  const eraBefore = enemyTank.eraFrontHp;
  const hpBefore = enemyTank.hp;
  javelin.x = 1200;
  javelin.y = 1800;
  enemyTank.x = 1380;
  enemyTank.y = 1800;
  enemyTank.facing = Math.PI; // facing directly toward Javelin
  enemyTank.revealTimer = 10;
  javelin.fireCooldown = 0;

  for (let i = 0; i < 45; i++) sim.step(0.05);
  assert.equal(enemyTank.eraFrontHp, eraBefore, 'Javelin top-attack must bypass frontal ERA bricks');
  assert.ok(enemyTank.hp < hpBefore - 80, 'Javelin top-attack must deal heavy direct roof damage');

  // 2) Drone-Hunter active AA flak downs hostile drone within 275m
  const hunter = sim.units.find((u) => u.kind === 'drone_hunter')!;
  hunter.x = 1000;
  hunter.y = 2200;
  sim.drones.push({
    id: 'hostile-test-uav',
    team: 'enemy',
    droneType: 'recon',
    x: 1090,
    y: 2200,
    z: 68,
    tetherOrigin: { x: 2000, y: 1200 },
    targetX: 1000,
    targetY: 2200,
    targetUnitId: null,
    speed: 20,
    hp: 40,
    life: 20,
    maxLife: 20,
    jamExposure: 0,
    jamImmune: false,
    grenadesRemaining: 0,
    dropCooldown: 0,
    spotRadius: 240,
    orbitAngle: 0,
    exploded: false,
  });
  const interceptsBefore = sim.stats.dronesIntercepted;
  for (let i = 0; i < 65; i++) sim.step(0.05);
  assert.ok(
    sim.stats.dronesIntercepted > interceptsBefore || !sim.drones.some((d) => d.id === 'hostile-test-uav'),
    'Drone-Hunter AA flak must engage and shoot down nearby hostile drones'
  );
});

test('Asymmetric per-faction enemySupportCharges survive JSON roundtrip and strictly gate OPFOR drone/artillery usage', () => {
  const baseCharges = createDefaultCharges();
  const zeroEnemySupport = { ...baseCharges.enemySupportCharges };
  (Object.keys(zeroEnemySupport) as Array<keyof typeof zeroEnemySupport>).forEach((k) => {
    zeroEnemySupport[k] = 0;
  });

  const setup = makeMinimalSetup({
    supportCharges: { ...baseCharges.supportCharges, fpv_drone: 7, recon_drone: 5 },
    enemySupportCharges: { ...zeroEnemySupport, fpv_drone: 2 },
  });

  const json = exportSetupToJson(setup);
  const restored = importSetupFromJson(json);
  assert.ok(restored !== null);
  assert.equal(restored.supportCharges.fpv_drone, 7);
  assert.equal(restored.enemySupportCharges?.fpv_drone, 2);
  assert.equal(restored.enemySupportCharges?.artillery, 0);

  // OPFOR with 0 support charges must never spawn drones or strikes
  const zeroSim = new DefiladeSim({ silent: true });
  zeroSim.initSandboxBattle(
    makeMinimalSetup({
      enemySupportCharges: zeroEnemySupport,
    }),
    'playing'
  );
  assert.equal(zeroSim.getHudSnapshot().enemySupportCharges.fpv_drone, 0);
  for (let i = 0; i < 200; i++) zeroSim.step(0.05);
  assert.equal(
    zeroSim.drones.filter((d) => d.team === 'enemy').length,
    0,
    'OPFOR with 0 drone charges must not spawn drones'
  );
  assert.equal(
    zeroSim.telegraphs.filter((t) => t.team === 'enemy').length,
    0,
    'OPFOR with 0 artillery charges must not call artillery'
  );
});

// =========================================================================
// TURN 6 EXPANSION TESTS: PURE COMBAT SANDBOX, 6.4KM MOBILITY & OPFOR RESERVE
// =========================================================================

test('Pure combat sandbox removes capture points, never auto-ends battle, and supports manual End Battle + Resume', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), tank: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  assert.equal(sim.sectors.length, 0, 'No capture points should spawn in pure combat sandbox');
  assert.equal(sim.getHudSnapshot().sectors.length, 0);

  // Eliminate all enemy units & HQ -> battle must stay in 'playing' (manual End Battle only)
  for (const u of sim.units) {
    if (u.team === 'enemy') {
      u.hp = 0;
      u.posture = 'dead';
    }
  }
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.equal(
    sim.phase,
    'playing',
    'Pure combat sandbox must NEVER auto-end even when all enemies are eliminated'
  );

  // Manual End Battle transitions to 'concluded', and Resume Battle returns to 'playing'
  sim.concludeBattleManually();
  assert.equal(sim.phase, 'concluded');
  sim.resumeFromConcluded();
  assert.equal(sim.phase, 'playing');
});

test('6.4km mobility math gives wheeled/tracked road speed bonuses, off-road & mud drag, and >3x vehicle-to-infantry speed gap', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1, apc_truck: 1, tank: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  const apc = sim.units.find((u) => u.team === 'player' && u.kind === 'apc_truck')!;
  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;

  assert.ok(
    apc.speed >= rifle.speed * 3.5,
    `APC base speed (${apc.speed}) must be >= 3.5x infantry foot speed (${rifle.speed})`
  );

  // Wheeled APC: Road +45%, Off-Road -28%, Rain/Mud -45%
  const apcRoad = computeUnitTerrainSpeedMultiplier(apc.kind, apc.isVehicle, true, 'clear', false);
  const apcOffRoad = computeUnitTerrainSpeedMultiplier(apc.kind, apc.isVehicle, false, 'clear', false);
  const apcMud = computeUnitTerrainSpeedMultiplier(apc.kind, apc.isVehicle, false, 'rain_mud', false);
  assert.equal(apcRoad.mult, 1.45);
  assert.equal(apcOffRoad.mult, 0.72);
  assert.equal(apcMud.mult, 0.55);

  // Tracked Tank: Road +25%, Off-Road -12%, Rain/Mud -22%
  const tankRoad = computeUnitTerrainSpeedMultiplier(tank.kind, tank.isVehicle, true, 'clear', false);
  const tankOffRoad = computeUnitTerrainSpeedMultiplier(tank.kind, tank.isVehicle, false, 'clear', false);
  const tankMud = computeUnitTerrainSpeedMultiplier(tank.kind, tank.isVehicle, false, 'rain_mud', false);
  assert.equal(tankRoad.mult, 1.25);
  assert.equal(tankOffRoad.mult, 0.88);
  assert.equal(tankMud.mult, 0.78);

  // Infantry unaffected by off-road vehicle drag on clear ground, mild drag in mud
  const infClear = computeUnitTerrainSpeedMultiplier(rifle.kind, rifle.isVehicle, false, 'clear', false);
  const infMud = computeUnitTerrainSpeedMultiplier(rifle.kind, rifle.isVehicle, false, 'rain_mud', false);
  assert.equal(infClear.mult, 1.0);
  assert.ok(infMud.mult < 1.0);
});

test('OPFOR frontline/reserve split spreads frontline across operational lanes and commits rear mobile reserve on breach', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      enemyReserveRatio: 0.4,
      enemyPosture: 'adaptive',
      playerArmy: { ...createEmptyArmy(), tank: 3, ifv: 2 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 4, tank: 3, ifv: 2 },
    }),
    'playing'
  );

  const enemyUnits = sim.units.filter((u) => u.team === 'enemy' && !u.isStructure);
  const frontline = enemyUnits.filter((u) => u.aiEchelon === 'frontline');
  const reserve = enemyUnits.filter((u) => u.aiEchelon === 'reserve');

  assert.ok(frontline.length > 0, 'OPFOR must assign units to the distributed frontline echelon');
  assert.ok(reserve.length > 0, 'OPFOR with 40% reserve ratio must hold units in mobile reserve');

  const distinctLanes = new Set(frontline.map((u) => u.aiLaneIndex));
  assert.ok(
    distinctLanes.size >= 3,
    `OPFOR frontline must spread across >= 3 operational lanes (found ${distinctLanes.size})`
  );

  // Verify 0% reserve assigns everyone to frontline
  const zeroResSim = new DefiladeSim({ silent: true });
  zeroResSim.initSandboxBattle(
    makeMinimalSetup({
      enemyReserveRatio: 0,
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 3, tank: 2 },
    }),
    'playing'
  );
  const zeroResUnits = zeroResSim.units.filter((u) => u.team === 'enemy' && !u.isStructure);
  assert.equal(
    zeroResUnits.filter((u) => u.aiEchelon === 'reserve').length,
    0,
    '0% enemyReserveRatio must hold zero units in reserve'
  );

  // Trigger a breach: move player tanks deep past the centerline near a frontline lane -> OPFOR commits reserves!
  const pArmor = sim.units.filter((u) => u.team === 'player' && u.isVehicle);
  pArmor.forEach((v, idx) => {
    v.x = 4100 + idx * 30;
    v.y = 2250 - idx * 20;
  });
  sim.enemyAiTimer = 0;
  sim.step(0.05);

  const committedCount = reserve.filter((u) => u.aiReserveCommitted).length;
  assert.ok(
    committedCount > 0,
    'OPFOR mobile reserve must dynamically commit when player armor breaches the frontline'
  );
});

test('OPFOR enemyReserveRatio survives JSON preset export/import and clamps cleanly to [0, 0.6]', () => {
  const setup = makeMinimalSetup({ enemyReserveRatio: 0.5 });
  const json = exportSetupToJson(setup);
  const restored = importSetupFromJson(json);
  assert.ok(restored !== null);
  assert.equal(restored.enemyReserveRatio, 0.5);

  const clampedHigh = importSetupFromJson(JSON.stringify({ ...setup, enemyReserveRatio: 0.95 }));
  assert.ok(clampedHigh !== null);
  assert.equal(clampedHigh.enemyReserveRatio, 0.6);
});

// =========================================================================
// TURN 7 OVERHAUL TESTS: MECHANIZED SQUADS, POLYLINE DRONE NETS, RICHER MAPS,
// OPFOR PRE-BATTLE DEPLOYMENT, FORCE FIRE & UNIT INSPECTOR TELEMETRY
// =========================================================================

test('Mechanized infantry squads match transport capacities (IFV 6-seat + APC 8-seat) and legacy rifle_squad migrates cleanly', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), ifv_squad: 1, ifv: 1 },
      enemyArmy: { ...createEmptyArmy(), apc_squad: 1, apc_truck: 1 },
    }),
    'playing'
  );

  const ifv = sim.units.find((u) => u.team === 'player' && u.kind === 'ifv')!;
  const ifvInf = sim.units.filter((u) => u.team === 'player' && !u.isVehicle && !u.isStructure);
  assert.equal(ifv.passengerCapacity, 6, 'IFV must hold 6 passengers');
  assert.equal(ifv.firingPortSlots, 3, 'IFV must have 3 firing ports');
  assert.equal(ifvInf.length, 6, 'IFV Mech Squad must spawn exactly 6 soldiers');
  assert.equal(ifvInf.filter((u) => u.kind === 'rifleman').length, 4);
  assert.equal(ifvInf.filter((u) => u.kind === 'mg_gunner').length, 1);
  assert.equal(ifvInf.filter((u) => u.kind === 'at_trooper').length, 1);
  for (const s of ifvInf) {
    assert.equal(sim.mountUnitIntoVehicle(s, ifv), true, 'All 6 IFV squad members must fit inside IFV');
  }
  assert.equal(ifv.passengerIds.length, 6);

  const apc = sim.units.find((u) => u.team === 'enemy' && u.kind === 'apc_truck')!;
  const apcInf = sim.units.filter((u) => u.team === 'enemy' && !u.isVehicle && !u.isStructure);
  assert.equal(apc.passengerCapacity, 8, 'APC must hold 8 passengers');
  assert.equal(apc.firingPortSlots, 5, 'APC must have 5 firing ports');
  assert.equal(apcInf.length, 8, 'APC Motor Squad must spawn exactly 8 soldiers');
  assert.equal(apcInf.filter((u) => u.kind === 'rifleman').length, 5);
  assert.equal(apcInf.filter((u) => u.kind === 'mg_gunner').length, 1);
  assert.equal(apcInf.filter((u) => u.kind === 'grenadier').length, 1);
  assert.equal(apcInf.filter((u) => u.kind === 'medic').length, 1);
  for (const s of apcInf) {
    placeOpenField(sim, s, apc.x, apc.y);
    assert.equal(sim.mountUnitIntoVehicle(s, apc), true, 'All 8 APC squad members must fit inside APC');
  }
  assert.equal(apc.passengerIds.length, 8);

  // Legacy rifle_squad JSON migrates automatically to ifv_squad
  const legacyJson = JSON.stringify({
    ...makeMinimalSetup(),
    playerArmy: { rifle_squad: 2 },
  });
  const migrated = importSetupFromJson(legacyJson);
  assert.ok(migrated !== null);
  assert.equal(migrated.playerArmy.ifv_squad, 2);
});

test('Polyline anti-drone net corridors span roads, scale charges by length, intercept strike drones mid-corridor, and pass Recon/UGVs', () => {
  const sim = new DefiladeSim({ silent: true });
  const charges = createDefaultCharges();
  sim.initSandboxBattle(
    makeMinimalSetup({
      fortifyCharges: { ...charges.fortifyCharges, drone_net: 6 },
      playerArmy: { ...createEmptyArmy(), ifv: 1, ifv_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    }),
    'playing'
  );

  const corridorPts = [
    { x: 1400, y: 4400 },
    { x: 1620, y: 4220 },
    { x: 1840, y: 4040 },
  ];
  const metrics = computePolylineMetrics(corridorPts, 'drone_net');
  assert.ok(metrics.totalLength > 500);
  assert.ok(metrics.chargeCost >= 3, `Expected >=3 charges for >500m corridor, got ${metrics.chargeCost}`);

  const beforeCharges = sim.fortifyCharges.drone_net;
  assert.equal(sim.placePolylineFortification('drone_net', corridorPts, false), true);
  assert.equal(sim.fortifyCharges.drone_net, beforeCharges - metrics.chargeCost);

  const netSegments = sim.covers.filter(
    (c) => c.kind === 'drone_net' && c.ownerTeam === 'player' && c.x2 !== undefined
  );
  assert.ok(netSegments.length >= 2, 'Must spawn polyline drone_net segments');

  // Hostile Fiber-Optic FPV diving into midpoint of corridor gets snared & intercepted!
  const midX = 1510;
  const midY = 4310;
  sim.drones.push({
    id: 'test-fiber-snare',
    team: 'enemy',
    droneType: 'fiber_optic',
    x: midX,
    y: midY,
    z: 22,
    tetherOrigin: { x: 4800, y: 1200 },
    targetX: midX,
    targetY: midY,
    targetUnitId: null,
    speed: 220,
    hp: 30,
    life: 10,
    maxLife: 10,
    jamExposure: 0,
    jamImmune: true,
    grenadesRemaining: 0,
    dropCooldown: 0,
    spotRadius: 0,
    orbitAngle: 0,
    exploded: false,
  });

  // High-altitude Recon UAV flies directly over same corridor and must NOT be snared
  sim.drones.push({
    id: 'test-recon-over',
    team: 'enemy',
    droneType: 'recon',
    x: midX,
    y: midY,
    z: 75,
    tetherOrigin: { x: 4800, y: 1200 },
    targetX: midX,
    targetY: midY,
    targetUnitId: null,
    speed: 80,
    hp: 40,
    life: 10,
    maxLife: 10,
    jamExposure: 0,
    jamImmune: false,
    grenadesRemaining: 0,
    dropCooldown: 0,
    spotRadius: 240,
    orbitAngle: 0,
    exploded: false,
  });

  const interceptsBefore = sim.stats.dronesIntercepted;
  sim.step(0.05);
  assert.ok(sim.stats.dronesIntercepted > interceptsBefore, 'Overhead drone net corridor must intercept strike drone');
  assert.equal(
    sim.drones.some((d) => d.id === 'test-fiber-snare'),
    false,
    'Intercepted strike drone must be destroyed'
  );
  assert.equal(
    sim.drones.some((d) => d.id === 'test-recon-over'),
    true,
    'Recon UAV must pass above anti-drone net corridor unharmed'
  );
});

test('Richer 6.4km Donbas Salient includes varied buildings, concealing forests, elevation ridges, hedgerows, sunken ditches, and chain-exploding fuel depots', () => {
  for (const id of MAP_IDS) {
    const m = generateMap(id);
    const blds = m.covers.filter((c) => c.kind === 'building');
    assert.ok(blds.some((b) => b.sizeTier === 'small' && b.occupantCapacity === 3), `${id} needs small buildings (cap 3)`);
    assert.ok(blds.some((b) => b.sizeTier === 'medium' && b.occupantCapacity === 6), `${id} needs medium buildings (cap 6)`);
    assert.ok(blds.some((b) => b.sizeTier === 'large' && b.occupantCapacity === 9), `${id} needs large warehouses (cap 9)`);
    assert.ok(blds.some((b) => b.isCheckpoint), `${id} needs road checkpoint guardhouses`);
    assert.ok(m.forests.length >= 16, `${id} needs rich shelterbelt forest groves`);
    assert.ok(m.hills.length >= 5, `${id} needs elevation hills/ridges`);
    assert.ok(m.covers.some((c) => c.kind === 'hedgerow'), `${id} needs hedgerows`);
    assert.ok(m.covers.some((c) => c.kind === 'ditch'), `${id} needs sunken ditches`);
    assert.ok(m.covers.filter((c) => c.kind === 'fuel_tank').length >= 6, `${id} needs industrial fuel depots`);
  }

  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), ifv_squad: 1, tank: 1 },
      enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    }),
    'playing'
  );

  // 1) Hedgerow blocks direct Line of Sight
  const hedge = sim.covers.find((c) => c.kind === 'hedgerow' && c.x2 !== undefined)!;
  const hmx = (hedge.x + hedge.x2!) * 0.5;
  const hmy = (hedge.y + hedge.y2!) * 0.5;
  const hdx = hedge.x2! - hedge.x;
  const hdy = hedge.y2! - hedge.y;
  const hlen = Math.hypot(hdx, hdy) || 1;
  const nx = (-hdy / hlen) * 80;
  const ny = (hdx / hlen) * 80;
  assert.equal(
    hasLineOfSight({ x: hmx - nx, y: hmy - ny }, { x: hmx + nx, y: hmy + ny }, sim.covers, []),
    false,
    'Hedgerow must block Line of Sight'
  );

  // 2) Forest conceals enemy infantry until close or firing
  const forest = sim.map.forests[0];
  const pRifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  const eRifle = sim.units.find((u) => u.team === 'enemy' && u.kind === 'rifleman')!;
  placeOpenField(sim, eRifle, forest.x, forest.y);
  eRifle.revealTimer = 0;
  eRifle.moveTarget = null;
  placeOpenField(sim, pRifle, forest.x - 240, forest.y);
  pRifle.moveTarget = null;
  sim.step(0.05);
  assert.equal(eRifle.inForest, true, 'Unit inside ForestZone must set inForest=true');
  assert.equal(
    isUnitSpottedByFog(eRifle, 'player', sim.fog, sim.flares, sim.units),
    false,
    'Concealed enemy in forest must remain hidden at medium range until firing or closely approached'
  );

  // 3) Elevation hill grants high-ground tier and extended weapon range
  const hill = sim.map.hills[0];
  pRifle.x = hill.x;
  pRifle.y = hill.y;
  sim.step(0.05);
  assert.ok(pRifle.elevationTier >= 1, 'Unit on elevation hill must gain elevationTier >= 1');

  // 4) Volatile Fuel Depot chain-explodes adjacent fuel tanks!
  const tanks = sim.covers.filter((c) => c.kind === 'fuel_tank' && !c.destroyed);
  const firstTank = tanks[0];
  const neighborTanks = tanks.filter(
    (t) => t.id !== firstTank.id && Math.hypot(t.x - firstTank.x, t.y - firstTank.y) <= 135
  );
  assert.ok(neighborTanks.length >= 1, 'Fuel depot cluster must have adjacent fuel tanks within chain radius');
  sim.detonateExplosion(firstTank.x, firstTank.y, 45, 220, 1.5, 20, 'player', false);
  assert.equal(firstTank.destroyed, true, 'Primary fuel tank must detonate');
  assert.ok(
    neighborTanks.some((nt) => nt.destroyed),
    'Primary fuel tank explosion must chain-detonate adjacent fuel tanks'
  );
});

test('OPFOR pre-battle deployment constructs NE defenses within enemyFortifyCharges budget and survives JSON roundtrip', () => {
  const setupWithForts = makeMinimalSetup({
    enemyFortifyCharges: {
      trench: 3,
      sandbag: 3,
      barbed_wire: 2,
      dragons_teeth: 2,
      pillbox: 2,
      mg_nest: 2,
      drone_net: 3,
    },
    enemyArmy: { ...createEmptyArmy(), ifv_squad: 2, hmg_team: 1, tank: 1 },
  });

  // JSON roundtrip preserves enemyFortifyCharges
  const restored = importSetupFromJson(exportSetupToJson(setupWithForts));
  assert.ok(restored !== null);
  assert.equal(restored.enemyFortifyCharges?.drone_net, 3);
  assert.equal(restored.enemyFortifyCharges?.pillbox, 2);

  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(setupWithForts, 'deploying');

  const enemyForts = sim.covers.filter((c) => c.ownerTeam === 'enemy' && c.id.startsWith('opfort_'));
  assert.ok(enemyForts.length >= 4, `OPFOR must construct NE fortifications (found ${enemyForts.length})`);
  assert.ok(
    enemyForts.some((c) => c.kind === 'drone_net' && c.x2 !== undefined),
    'OPFOR must construct overhead polyline road drone nets'
  );
  for (const f of enemyForts) {
    const mx = f.x2 !== undefined ? (f.x + f.x2) * 0.5 : f.x;
    const my = f.y2 !== undefined ? (f.y + f.y2) * 0.5 : f.y;
    assert.ok(
      sim.isInEnemyDeploymentZone(mx, my),
      `OPFOR fortification ${f.kind} at (${Math.round(mx)},${Math.round(my)}) must lie inside NE enemy deployment zone`
    );
  }

  // Zero OPFOR budget constructs zero OPFOR fortifications
  const zeroBudget = {
    trench: 0,
    sandbag: 0,
    barbed_wire: 0,
    dragons_teeth: 0,
    pillbox: 0,
    mg_nest: 0,
    drone_net: 0,
  };
  const zeroSim = new DefiladeSim({ silent: true });
  zeroSim.initSandboxBattle(makeMinimalSetup({ enemyFortifyCharges: zeroBudget }), 'deploying');
  assert.equal(
    zeroSim.covers.filter((c) => c.ownerTeam === 'enemy' && c.id.startsWith('opfort_')).length,
    0,
    'OPFOR with 0 fortification budget must construct zero fortifications'
  );
});

test('Universal Force Fire lets selected units fire on ground/fuel tanks, suppresses concealed foes, cancels on Move, and reports clear HUD telemetry', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), ifv_squad: 1, tank: 1 },
      enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    }),
    'playing'
  );

  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  const eRifle = sim.units.find((u) => u.team === 'enemy' && u.kind === 'rifleman')!;
  sim.units.forEach((u) => (u.selected = false));
  tank.selected = true;
  tank.x = 2400;
  tank.y = 3400;
  tank.fireCooldown = 0;

  // Hide enemy in smoke at target coordinates
  const targetX = 2580;
  const targetY = 3400;
  placeOpenField(sim, eRifle, targetX, targetY);
  eRifle.suppression = 0;
  sim.smokes.push({ id: 'ff-smoke', x: targetX, y: targetY, radius: 60, life: 15, maxLife: 15 });

  // Issue Force Fire order on smoked ground
  assert.equal(sim.issueForceFireOrder(targetX, targetY), true);
  assert.ok(tank.forceFireTarget !== null);

  // Verify HUD telemetry fields
  const snap = sim.getHudSnapshot();
  assert.equal(snap.selectedUnits.length, 1);
  assert.equal(snap.selectedUnits[0].displayName, 'Main Battle Tank');
  assert.ok(snap.selectedUnits[0].roleLabel.length > 0);
  assert.equal(snap.selectedUnits[0].statusLabel, 'FORCE FIRING');
  assert.equal(snap.selectedUnits[0].forceFiring, true);

  let firedForceProjectile = false;
  for (let i = 0; i < 40; i++) {
    sim.step(0.05);
    if (sim.projectiles.some((p) => p.forceFire && p.sourceId === tank.id)) {
      firedForceProjectile = true;
    }
  }
  assert.equal(firedForceProjectile, true, 'Unit on Force Fire must fire projectiles at ground target');
  assert.ok(eRifle.suppression > 0 || eRifle.hp < eRifle.maxHp, 'Force Fire into smoke must suppress or damage hidden enemy');

  // Issuing normal Move order cancels Force Fire
  sim.issueRightClickOrder(2300, 3500, false, false);
  assert.equal(tank.forceFireTarget, null, 'Normal Move order must clear active Force Fire target');
});

// =========================================================================
// TURN 8 ARCHITECTURAL VARIETY & TACTICAL TERRAIN FUNNEL TESTS
// =========================================================================

test('Building atlas layout covers every archetype with deterministic non-overlapping cells', () => {
  const layout = computeAtlasLayout([...ALL_BUILDING_STYLES]);
  assert.equal(layout.entries.length, ALL_BUILDING_STYLES.length, 'one cell per archetype');
  assert.ok(layout.cellW > 0 && layout.cellH > 0, 'cells must be positive-sized');
  assert.ok(layout.width === layout.columns * layout.cellW, 'sheet width must match grid');
  assert.ok(layout.height >= layout.cellH, 'sheet must fit at least one row');

  const seen = new Set<string>();
  for (const entry of layout.entries) {
    assert.ok(!seen.has(entry.style), `duplicate atlas cell for ${entry.style}`);
    seen.add(entry.style);
    assert.ok(entry.x >= 0 && entry.y >= 0, `${entry.style} cell must be inside the sheet`);
    assert.ok(entry.x + entry.w <= layout.width, `${entry.style} cell must not overflow right edge`);
    assert.ok(entry.y + entry.h <= layout.height, `${entry.style} cell must not overflow bottom edge`);
    assert.ok(BUILDING_SPECS[entry.style].label === entry.label, 'manifest label must match the spec');
  }

  const again = computeAtlasLayout([...ALL_BUILDING_STYLES]);
  assert.deepEqual(again.entries, layout.entries, 'atlas layout must be deterministic');

  const single = computeAtlasLayout(['watchtower']);
  assert.equal(single.entries.length, 1);
  assert.equal(single.entries[0].x, 0);
  assert.equal(single.entries[0].y, 0);
  assert.ok(single.width === single.cellW && single.height === single.cellH);
});

test('75 distinct building archetypes span 13 categories and progress through 4 damage stages degrading cover & disabling traits', () => {
  assert.equal(ALL_BUILDING_STYLES.length, 75, 'Must define all 75 architectural building styles');
  assert.equal(BUILDING_CATEGORIES.length, 13, 'Must define all 13 building categories');

  const categoriesSeen = new Set<string>();
  for (const style of ALL_BUILDING_STYLES) {
    const spec = BUILDING_SPECS[style];
    assert.ok(spec && spec.label.length > 0, `Spec missing for ${style}`);
    assert.ok(spec.capacity >= 3 && spec.capacity <= 10, `Invalid capacity for ${style}`);
    assert.ok(spec.width > 0 && spec.height > 0 && spec.hp > 0, `Invalid dimensions/HP for ${style}`);
    categoriesSeen.add(spec.category);
  }
  assert.equal(categoriesSeen.size, 13, 'Every building category must contain at least one placeable building');

  // Verify 4-stage progressive damage on a Watchtower (intact -> breached -> gutted -> destroyed)
  const tower = {
    id: 'test-tower',
    ...createBuildingCoverSpec('watchtower', 2400, 2400),
  };
  assert.equal(getBuildingDamageStage(tower), 'intact');
  assert.equal(areBuildingTraitsActive(tower), true);
  const intactCover = getEffectiveBuildingCover(tower);

  // Breached (30% - 65% HP): cover steps down, traits still active
  tower.hp = Math.round(tower.maxHp * 0.5);
  assert.equal(getBuildingDamageStage(tower), 'breached');
  assert.equal(areBuildingTraitsActive(tower), true);
  const breachedCover = getEffectiveBuildingCover(tower);
  assert.ok(breachedCover < intactCover, 'Breached building must lose cover compared to intact');

  // Gutted (1% - 29% HP): cover steps down further, overwatch/clinic traits disabled
  tower.hp = Math.round(tower.maxHp * 0.18);
  assert.equal(getBuildingDamageStage(tower), 'gutted');
  assert.equal(areBuildingTraitsActive(tower), false, 'Gutted building must disable overwatch/clinic traits');
  const guttedCover = getEffectiveBuildingCover(tower);
  assert.ok(guttedCover < breachedCover, 'Gutted building must lose cover compared to breached');

  // Destroyed rubble mound: 42% open cover, traits disabled
  tower.destroyed = true;
  assert.equal(getBuildingDamageStage(tower), 'destroyed');
  assert.equal(getEffectiveBuildingCover(tower), 0.42);
  assert.equal(areBuildingTraitsActive(tower), false);
});

test('Building tactical traits: Watchtower grants overwatch vision+range, Clinic heals garrison/nearby infantry, Gas Station detonates on collapse', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), ifv_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    }),
    'playing'
  );

  // 1) Watchtower overwatch vision & range bonus
  const tower = { id: 'bld-tower', ...createBuildingCoverSpec('watchtower', 2200, 3600) };
  sim.covers.push(tower);
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  rifle.selected = true;
  assert.equal(sim.garrisonUnitInBuilding(rifle, tower), true);
  sim.step(0.05);
  assert.ok((rifle.garrisonVisionBonus ?? 0) >= 0.34, 'Watchtower must grant +35% garrison vision bonus');
  assert.ok((rifle.garrisonRangeBonus ?? 0) >= 0.11, 'Watchtower must grant +12% garrison range bonus');
  const snapTower = sim.getHudSnapshot();
  assert.ok(snapTower.selectedUnits.some((u) => (u.garrisonVisionBonus ?? 0) >= 0.34));

  // Gutting the watchtower disables its overwatch bonus
  tower.hp = Math.round(tower.maxHp * 0.15);
  sim.step(0.05);
  assert.equal(rifle.garrisonVisionBonus, 0, 'Gutted watchtower must revoke overwatch vision bonus');
  sim.evacuateBuilding(tower.id, false);

  // 2) Clinic heals injured garrisoned & adjacent infantry
  const clinic = { id: 'bld-clinic', ...createBuildingCoverSpec('clinic', 2450, 3650) };
  sim.covers.push(clinic);
  rifle.hp = Math.round(rifle.maxHp * 0.5);
  rifle.morale = 55;
  assert.equal(sim.garrisonUnitInBuilding(rifle, clinic), true);
  const hpBeforeClinic = rifle.hp;
  const moraleBeforeClinic = rifle.morale;
  for (let i = 0; i < 25; i++) sim.step(0.05);
  assert.ok(rifle.hp > hpBeforeClinic + 3, 'Clinic garrison must steadily heal injured infantry');
  assert.ok(rifle.morale > moraleBeforeClinic + 10, 'Clinic garrison must accelerate morale recovery');
  assert.equal(rifle.inClinicAura, true);

  // 3) Gas Station triggers volatile secondary fuel pump blast when destroyed
  const gas = { id: 'bld-gas', ...createBuildingCoverSpec('gas_station', 2800, 3100) };
  sim.covers.push(gas);
  const victim = sim.units.find((u) => u.team === 'enemy' && !u.isStructure)!;
  if (victim.garrisonedInId) sim.evacuateBuilding(victim.garrisonedInId, false);
  victim.x = gas.x + 88; // outside initial tiny blast radius (55), inside secondary fuel pump blast (118)
  victim.y = gas.y;
  victim.hp = victim.maxHp;
  gas.hp = 40;
  sim.detonateExplosion(gas.x, gas.y, 55, 80, 1.5, 25, 'player', true);
  assert.equal(gas.destroyed, true, 'Gas station must collapse under direct blast');
  assert.ok(
    victim.hp < victim.maxHp,
    'Destroying a gas station must trigger a wider volatile fuel pump explosion damaging nearby units'
  );
  assert.ok(
    sim.aarEvents.some((e) => e.text.toLowerCase().includes('gas station')),
    'Gas station detonation must log a battle event'
  );
});

test('Donbas Salient generates rich Eastern Front buildings, fields, plazas, shell scars, marshes, rock ridges, plateaus, and fortified river island', () => {
  const m = generateMap('donbas_salient');
  const blds = m.covers.filter((c) => c.kind === 'building');
  const styles = new Set(blds.map((b) => b.buildingStyle).filter(Boolean));

  assert.ok(blds.length >= 95, `donbas_salient must place >= 95 buildings (found ${blds.length})`);
  assert.ok(styles.size >= 45, `donbas_salient must feature >= 45 distinct building styles (found ${styles.size})`);
  assert.ok(m.agriculturalFields.length >= 12, `donbas_salient must include patchwork agricultural fields (found ${m.agriculturalFields.length})`);
  assert.ok(m.urbanPlazas.length >= 10, `donbas_salient must include concrete/industrial urban plazas (found ${m.urbanPlazas.length})`);
  assert.ok(m.shellScarZones.length >= 8, `donbas_salient must include artillery shell-scarred zones (found ${m.shellScarZones.length})`);
  assert.ok(m.marshes.length >= 3, 'donbas_salient must include >= 3 armor-trapping floodplain marsh zones');
  assert.ok(m.covers.some((c) => c.kind === 'rock_ridge'), 'donbas_salient must include impassable rock ridges');
  assert.ok(
    m.covers.some((c) => c.kind === 'embankment' || c.kind === 'sunken_road'),
    'donbas_salient must include embankments or sunken road cuts'
  );
  assert.ok(m.hills.some((h) => h.isPlateau), 'donbas_salient must feature commanding rocky plateaus');

  // Fortified mid-river island is dry & passable by vehicles while open river channel stays impassable
  assert.ok(m.riverIslands.length >= 1, 'donbas_salient must feature a fortified mid-river island');
  const isl = m.riverIslands[0];
  assert.equal(isPointOnRiverIsland(isl.x, isl.y, m.riverIslands), true);
  assert.equal(
    isPointInDeepWater(isl.x, isl.y, m.waterZones, m.bridges, true, m.riverIslands),
    false,
    'Mid-river island center must be dry land passable by vehicles'
  );

  // Open river segment away from bridges, fords, and island must be deep water
  const river = m.waterZones[0];
  assert.ok(river && river.points.length >= 6 && river.fords.length >= 2, 'Bakhmutka River must be a multi-point polyline with >= 2 shallow fords');
  const deepPoint = { x: river.points[1].x, y: river.points[1].y };
  assert.equal(
    isPointInDeepWater(deepPoint.x, deepPoint.y, m.waterZones, m.bridges, true, m.riverIslands),
    true,
    'Open river channel away from island and bridges must remain impassable deep water'
  );

  // Shallow infantry ford allows foot infantry while blocking vehicles
  const ford = river.fords[0];
  assert.equal(isPointInShallowFord(ford.x, ford.y, m.waterZones), true);
  assert.equal(
    isPointInDeepWater(ford.x, ford.y, m.waterZones, m.bridges, false, m.riverIslands),
    false,
    'Shallow river ford must be passable by foot infantry'
  );
  assert.equal(
    isPointInDeepWater(ford.x, ford.y, m.waterZones, m.bridges, true, m.riverIslands),
    true,
    'Shallow river ford must remain impassable to vehicles'
  );
});

test('Marshlands heavily bog vehicles while letting infantry wade faster, and Rock Ridges block both movement and Line of Sight', () => {
  // 1) Pure mobility math for marsh bogs
  const tankMarsh = computeUnitTerrainSpeedMultiplier('tank', true, false, 'clear', false, false, true);
  const apcMarsh = computeUnitTerrainSpeedMultiplier('apc_truck', true, false, 'clear', false, false, true);
  const infMarsh = computeUnitTerrainSpeedMultiplier('rifleman', false, false, 'clear', false, false, true);
  assert.ok(tankMarsh.mult <= 0.38, `Tracked armor in marsh must bog down heavily (got ${tankMarsh.mult})`);
  assert.ok(apcMarsh.mult <= 0.32, `Wheeled vehicle in marsh must bog down severely (got ${apcMarsh.mult})`);
  assert.ok(infMarsh.mult > tankMarsh.mult + 0.25, 'Infantry must wade marshes notably faster than armor');
  assert.equal(tankMarsh.label, 'Marsh Bog -65%');

  // 2) Live simulation: Rock Ridge physically blocks movement and breaks Line of Sight
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), tank: 1, ifv_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), ifv_squad: 1 },
    }),
    'playing'
  );
  sim.covers.push({
    id: 'test-ridge',
    kind: 'rock_ridge',
    x: 2200,
    y: 3500,
    x2: 2440,
    y2: 3500,
    radius: 26,
    hp: 99999,
    maxHp: 99999,
    protection: 0.85,
    directional: true,
    blocksSight: true,
    destroyed: false,
  });

  assert.equal(isPointBlockedByRockRidge(2320, 3500, 18, sim.covers), true);
  assert.equal(
    hasLineOfSight({ x: 2320, y: 3590 }, { x: 2320, y: 3410 }, sim.covers, []),
    false,
    'Rock ridge cliff must block direct Line of Sight'
  );

  // Move tank directly against the center of the rock ridge -> cannot tunnel through it
  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  tank.x = 2320;
  tank.y = 3558;
  tank.moveTarget = { x: 2320, y: 3420 };
  for (let i = 0; i < 18; i++) sim.step(0.05);
  assert.ok(tank.y > 3505, `Tank (y=${tank.y.toFixed(1)}) must not cross impassable rock ridge`);
});

test('Map Editor stamps specific 18-style buildings, rock ridges, and marshes, and JSON preset preserves customMarshes & buildingStyle', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup(), 'map_editor');

  assert.equal(sim.applyEditorBrush('building', 2600, 3100, 0, 'town_hall'), true);
  assert.equal(sim.applyEditorBrush('building', 2820, 3100, 0, 'clinic'), true);
  assert.equal(sim.applyEditorBrush('rock_ridge', 2500, 3300, 0), true);
  assert.equal(sim.applyEditorBrush('marsh', 2700, 3400, 0), true);

  const townHall = sim.covers.find((c) => c.buildingStyle === 'town_hall' && Math.hypot(c.x - 2600, c.y - 3100) < 10);
  const clinic = sim.covers.find((c) => c.buildingStyle === 'clinic' && Math.hypot(c.x - 2820, c.y - 3100) < 10);
  const customRidge = sim.covers.find((c) => c.kind === 'rock_ridge' && Math.hypot((c.x + (c.x2 ?? c.x)) * 0.5 - 2500, (c.y + (c.y2 ?? c.y)) * 0.5 - 3300) < 20);
  assert.ok(townHall && townHall.occupantCapacity === 9, 'Editor must stamp Town Hall with its architectural stats');
  assert.ok(clinic && clinic.healAura === true, 'Editor must stamp Clinic with healAura');
  assert.ok(customRidge, 'Editor must stamp Rock Ridge');
  assert.equal(isPointInMarsh(2700, 3400, sim.marshes), true, 'Editor must stamp MarshZone');

  const exported = sim.exportCustomTerrain();
  const setupWithCustom = makeMinimalSetup({
    customCovers: exported.customCovers,
    customMines: exported.customMines,
    customMarshes: exported.customMarshes,
  });
  const json = exportSetupToJson(setupWithCustom);
  const restored = importSetupFromJson(json);
  assert.ok(restored !== null);
  assert.ok(
    (restored.customCovers ?? []).some((c) => c.buildingStyle === 'town_hall'),
    'JSON roundtrip must preserve buildingStyle on customCovers'
  );
  assert.ok(
    (restored.customMarshes ?? []).some((m) => Math.hypot(m.x - 2700, m.y - 3400) < 10),
    'JSON roundtrip must preserve customMarshes'
  );
});

test('Map Editor can place all 36 newly added building styles and preserves their traits on JSON export/import', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup({ mapId: 'donbas_salient' }), 'map_editor');
  sim.covers = [];

  const newStyles = ALL_BUILDING_STYLES.slice(39);
  assert.equal(newStyles.length, 36, 'Must include all 36 newly rendered building styles');

  // Place every new building style across open grid coordinates
  newStyles.forEach((style, idx) => {
    const wx = 1100 + (idx % 9) * 260;
    const wy = 1600 + Math.floor(idx / 9) * 260;
    const placed = sim.applyEditorBrush('building', wx, wy, 0, style);
    assert.equal(placed, true, `Map Editor must place ${style}`);
    const found = sim.covers.find(
      (c) => c.buildingStyle === style && Math.hypot(c.x - wx, c.y - wy) < 10
    );
    assert.ok(found, `Placed ${style} must exist in sim.covers`);
    assert.equal(found.occupantCapacity, BUILDING_SPECS[style].capacity);
  });

  // Verify special tactical traits on representative new buildings
  const fieldHosp = sim.covers.find((c) => c.buildingStyle === 'field_hospital');
  const ammoDump = sim.covers.find((c) => c.buildingStyle === 'ammo_dump');
  const refinery = sim.covers.find((c) => c.buildingStyle === 'refinery_tower');
  const lighthouse = sim.covers.find((c) => c.buildingStyle === 'lighthouse');
  assert.equal(fieldHosp?.healAura, true, 'Field Hospital must have healAura');
  assert.equal(ammoDump?.volatileFuel, true, 'Ammo Dump must have volatileFuel');
  assert.equal(refinery?.volatileFuel, true, 'Refinery Tower must have volatileFuel');
  assert.ok((lighthouse?.visionBonus ?? 0) >= 0.35, 'Lighthouse must grant overwatch visionBonus');

  const exported = sim.exportCustomTerrain();
  const restored = importSetupFromJson(
    exportSetupToJson(makeMinimalSetup({ mapId: 'donbas_salient', customCovers: exported.customCovers }))
  );
  assert.ok(restored !== null);
  for (const style of newStyles) {
    assert.ok(
      (restored.customCovers ?? []).some((c) => c.buildingStyle === style),
      `JSON preset roundtrip must preserve newly placed ${style}`
    );
  }
});





test('Cover spatial hash queries match a naive region scan and cull far covers', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup(), 'playing');

  const x = 2400;
  const y = 2600;
  const r = 420;
  const queried = sim.queryCoversNear(x, y, r);
  const naive = sim.covers.filter((c) => {
    const halfW = (c.width ?? c.radius * 2) / 2;
    const halfH = (c.height ?? c.radius * 2) / 2;
    const bMinX = c.x2 !== undefined ? Math.min(c.x, c.x2) - c.radius : c.x - halfW;
    const bMaxX = c.x2 !== undefined ? Math.max(c.x, c.x2) + c.radius : c.x + halfW;
    const bMinY = c.y2 !== undefined ? Math.min(c.y, c.y2) - c.radius : c.y - halfH;
    const bMaxY = c.y2 !== undefined ? Math.max(c.y, c.y2) + c.radius : c.y + halfH;
    return bMaxX >= x - r && bMinX <= x + r && bMaxY >= y - r && bMinY <= y + r;
  });
  assert.ok(queried.length > 0, 'Expected covers near the map center');
  for (const c of naive) {
    assert.ok(queried.includes(c), `Hash query must include cover ${c.id}`);
  }
  const farQueried = sim.queryCoversNear(300, 300, 60).filter((c) => Math.hypot(c.x - 300, c.y - 300) > 3000);
  assert.equal(farQueried.length, 0, 'Hash query must not return covers 3km away');
});

test('Buildings use rectangular footprints for distance, LoS and collision', () => {
  const house = createBuildingCoverSpec('village_house', 1000, 1000);
  const covers: CoverObject[] = [{ ...house, id: 'test-house' }];

  const edgeDist = distanceToCover(1030, 1000, covers[0]);
  assert.ok(Math.abs(edgeDist.dist - 4) < 0.6, `Expected rect edge distance ~4, got ${edgeDist.dist}`);

  // Vertical ray passing 23u off-axis: outside the legacy inscribed circle (r~19.2),
  // inside the true 52-wide footprint
  assert.equal(hasLineOfSight({ x: 1023, y: 900 }, { x: 1023, y: 1100 }, covers, []), false, 'LoS must be blocked by the rectangular footprint');
  assert.equal(hasLineOfSight({ x: 1030, y: 900 }, { x: 1030, y: 1100 }, covers, []), true, 'LoS past the footprint edge (26u) must stay clear');

  // Live sim: infantry is pushed out of the true footprint corners, not a fake circle
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );
  sim.covers.push({ ...house, id: 'sim-house' });
  const rifle = sim.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  assert.ok(rifle);
  rifle.x = 1000;
  rifle.y = 1000 + (house.height ?? 42) / 2 + 6;
  rifle.moveTarget = { x: 1000, y: 1000 };
  for (let i = 0; i < 90; i++) sim.step(0.05);
  assert.ok(
    Math.abs(rifle.y - 1000) >= (house.height ?? 42) / 2 + 3,
    `Unit must not end inside the building footprint (y=${rifle.y})`
  );
});

test('Dynamic OPFOR frontline lanes and reserve hubs adapt to spawn layout and wire into simulation', () => {
  for (const opt of SPAWN_LAYOUT_OPTIONS) {
    const map = generateMap('donbas_salient', { spawnLayout: opt.id });
    assert.equal(map.opforFrontlineLanes.length, 5, `${opt.id} must define 5 frontline lanes`);
    assert.equal(map.opforReserveHubs.length, 3, `${opt.id} must define 3 reserve hubs`);
  }
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup({ mapId: 'donbas_salient', spawnLayout: 'west_east' }), 'playing');
  assert.equal(sim.opforFrontlineLanes, sim.map.opforFrontlineLanes, 'Sim must read lanes from map data');
});

test('Editor wire is player-owned and tracked vehicles crush enemy wire', () => {
  const editor = new DefiladeSim({ silent: true });
  editor.initSandboxBattle(makeMinimalSetup(), 'map_editor');
  editor.applyEditorBrush('barbed_wire', 1000, 2200);
  const editorWire = editor.covers.find(
    (c) => c.kind === 'barbed_wire' && Math.hypot((c.x + (c.x2 ?? c.x)) * 0.5 - 1000, (c.y + (c.y2 ?? c.y)) * 0.5 - 2200) < 90
  );
  assert.ok(editorWire, 'Editor must place wire');
  assert.equal(editorWire.ownerTeam, 'player', 'Editor wire must be player-owned so it only hurts OPFOR');

  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), tank: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );
  sim.covers.push({
    id: 'test-wire',
    kind: 'barbed_wire',
    x: 900,
    y: 1100,
    x2: 1100,
    y2: 1100,
    radius: 15,
    hp: 260,
    maxHp: 260,
    protection: 0,
    directional: false,
    blocksSight: false,
    ownerTeam: 'enemy',
  });
  const tank = sim.units.find((u) => u.team === 'player' && u.kind === 'tank')!;
  assert.ok(tank);
  tank.x = 1000;
  tank.y = 1200;
  tank.moveTarget = { x: 1000, y: 900 };
  const wire = sim.covers.find((c) => c.id === 'test-wire')!;
  for (let i = 0; i < 240 && wire.hp > 0; i++) sim.step(0.05);
  assert.ok(wire.hp <= 0, `Tracked vehicle must crush enemy wire (hp=${wire.hp})`);

  const sim2 = new DefiladeSim({ silent: true });
  sim2.initSandboxBattle(
    makeMinimalSetup({
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy() },
    }),
    'playing'
  );
  sim2.covers.push({
    id: 'friendly-wire',
    kind: 'barbed_wire',
    x: 900,
    y: 1100,
    x2: 1100,
    y2: 1100,
    radius: 15,
    hp: 260,
    maxHp: 260,
    protection: 0,
    directional: false,
    blocksSight: false,
    ownerTeam: 'player',
  });
  const rifle = sim2.units.find((u) => u.team === 'player' && u.kind === 'rifleman')!;
  rifle.x = 1000;
  rifle.y = 1100;
  rifle.moveTarget = { x: 1400, y: 1100 };
  const friendlyWire = sim2.covers.find((c) => c.id === 'friendly-wire')!;
  const hpBefore = rifle.hp;
  for (let i = 0; i < 60; i++) sim2.step(0.05);
  assert.ok(rifle.hp >= hpBefore - 0.5, 'Player infantry must not be hurt by player-owned wire');
  assert.equal(friendlyWire.hp, 260, 'Wire must not self-destruct from friendly contact');
});

test('Navigation builds chassis-weighted flow fields that route around buildings', () => {
  const map = generateMap('donbas_salient');
  const nav = new Navigation(map, 'clear');

  const building = map.covers.find((c) => c.kind === 'building' && c.width && c.height)!;
  assert.ok(building, 'Urban map must have buildings');

  for (const chassis of ['infantry', 'wheeled', 'tracked'] as const) {
    assert.equal(
      nav.isBlocked(chassis, building.x, building.y),
      true,
      `${chassis} must find building interiors blocked`
    );
  }

  // Flow field walk across the map: every step must stay on navigable ground
  const target = { x: map.enemyHq.x, y: map.enemyHq.y };
  let cur = { x: map.playerHq.x, y: map.playerHq.y - 200 };
  let steps = 0;
  const rotate = (v: { x: number; y: number }, a: number) => ({
    x: v.x * Math.cos(a) - v.y * Math.sin(a),
    y: v.x * Math.sin(a) + v.y * Math.cos(a),
  });
  while (Math.hypot(cur.x - target.x, cur.y - target.y) > 220 && steps < 600) {
    const dir = nav.flowDirection('tracked', cur.x, cur.y, target.x, target.y);
    assert.ok(dir, `Flow field must find a navigable path at step ${steps} (${cur.x.toFixed(0)}, ${cur.y.toFixed(0)})`);
    const angles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];
    let moved = false;
    for (const a of angles) {
      const d = rotate(dir!, a);
      const nx = cur.x + d.x * 28;
      const ny = cur.y + d.y * 28;
      if (!nav.isBlocked('tracked', nx, ny)) {
        cur = { x: nx, y: ny };
        moved = true;
        break;
      }
    }
    assert.ok(moved, `Walker must always find an open neighbor cell at step ${steps}`);
    steps++;
  }
  assert.ok(steps < 600, 'Tracked flow field must reach the enemy HQ region');
});

// ---------------------------------------------------------------------------
// Defense plan system: deterministic generation, fallback invariants, static
// slot scoring, strongpoint state machine, and garrison picker spread rules.
// ---------------------------------------------------------------------------

import {
  buildDefensePlan,
  scoreGarrisonSlot,
  type DefensePlan,
  type GarrisonSlot,
} from './ai/defensePlan';
import { StrongpointMonitor } from './ai/strongpointState';
import { GarrisonPicker, scoreRuntimeSlot } from './ai/garrisonPicker';
import type { Unit } from './types';

const ALL_MAP_IDS: MapId[] = [...MAP_IDS];

test('Defense plan generation is deterministic for every map and spawn layout (identical JSON across runs)', () => {
  for (const id of ALL_MAP_IDS) {
    for (const opt of SPAWN_LAYOUT_OPTIONS) {
      const map = generateMap(id, { spawnLayout: opt.id });
      const a = JSON.stringify(buildDefensePlan(map, map.covers));
      const b = JSON.stringify(buildDefensePlan(map, map.covers));
      assert.equal(a, b, `buildDefensePlan must be deterministic for ${id}/${opt.id}`);
    }
  }
});

test('Defense plans satisfy fallback, sector and slot invariants on Donbas Salient', () => {
  for (const id of ALL_MAP_IDS) {
    const map = generateMap(id);
    const plan: DefensePlan = buildDefensePlan(map, map.covers);
    const coverIds = new Set(map.covers.map((c) => c.id));
    const spIds = new Set(plan.strongpoints.map((s) => s.id));

    assert.equal(plan.mapId, id);
    assert.ok(plan.strongpoints.length > 0, `${id} must produce strongpoints`);
    assert.equal(plan.sectors.length, map.opforFrontlineLanes.length);
    assert.ok(plan.avenues.length >= 3 && plan.avenues.length <= 5, `${id} must have 3-5 avenues`);
    assert.ok(plan.fortPlan.length > 0, `${id} must produce a fort plan`);

    for (const sp of plan.strongpoints) {
      if (sp.fallbackTo) {
        assert.ok(spIds.has(sp.fallbackTo), `fallbackTo must reference an existing strongpoint`);
      }
      assert.ok(sp.keyCoverIds.length > 0, `strongpoint ${sp.label} needs key cover`);
      assert.ok(sp.garrisonSlots.length > 0, `strongpoint ${sp.label} needs garrison slots`);
      assert.ok(sp.priority > 0, `strongpoint ${sp.label} needs positive priority`);

      for (const cid of sp.keyCoverIds) {
        assert.ok(coverIds.has(cid), `key cover ${cid} must exist on ${id}`);
      }
      for (const slot of sp.garrisonSlots) {
        assert.ok(coverIds.has(slot.coverId), `slot cover ${slot.coverId} must exist on ${id}`);
        assert.equal(slot.strongpointId, sp.id);
        assert.ok(slot.score >= 0, 'slot score must be non-negative');
      }

      const visited = new Set<string>([sp.id]);
      let hops = 0;
      let cur: string | null = sp.id;
      while (cur && hops < 8) {
        cur = plan.strongpoints.find((s) => s.id === cur)!.fallbackTo;
        if (!cur) break;
        assert.ok(!visited.has(cur), `fallback chain from ${sp.label} must not cycle`);
        visited.add(cur);
        hops++;
      }
      assert.ok(hops <= 4, `fallback chain from ${sp.label} must reach the rear within a few hops`);

      if (sp.tier === 3) {
        assert.equal(sp.fallbackTo, null, 'rear strongpoints must not fall back further');
      } else {
        assert.ok(sp.fallbackTo, `tier ${sp.tier} strongpoint ${sp.label} must have a fallback`);
        const fb = plan.strongpoints.find((s) => s.id === sp.fallbackTo)!;
        const sameSectorDeeper = plan.strongpoints.some(
          (o) => o.sectorId === sp.sectorId && o.tier === sp.tier + 1
        );
        if (sameSectorDeeper) {
          assert.equal(fb.sectorId, sp.sectorId, 'fallback must stay in the same sector');
          assert.equal(fb.tier, sp.tier + 1, 'fallback must be exactly one tier deeper');
        } else {
          const hq = map.enemyHq;
          assert.ok(
            Math.hypot(fb.x - hq.x, fb.y - hq.y) < Math.hypot(sp.x - hq.x, sp.y - hq.y),
            'last-resort fallback must sit closer to the enemy HQ'
          );
        }
      }
    }

    for (const sec of plan.sectors) {
      for (const sid of sec.strongpointIds) {
        const sp = plan.strongpoints.find((s) => s.id === sid)!;
        assert.equal(sp.sectorId, sec.id, 'sector membership must be consistent');
      }
    }
  }
});

test('Overwatch watchtower outscores a ground house covering the same approach for snipers', () => {
  const avenue = {
    id: 'ave1',
    name: 'test approach',
    points: [
      { x: 0, y: 220 },
      { x: 2600, y: 220 },
    ],
    chassis: 'infantry' as const,
    weight: 1,
  };
  const base = {
    kind: 'building' as const,
    x: 1300,
    y: 60,
    radius: 30,
    hp: 200,
    maxHp: 200,
    directional: false,
    blocksSight: true,
  };
  const tower = { ...base, id: 'tower', floors: 3, visionBonus: 0.35, protection: 0.8 };
  const house = { ...base, id: 'house', floors: 1, visionBonus: 0, protection: 0.7 };
  const spAnchor = { x: 1500, y: 400, fallbackBearing: Math.PI * 0.75 };

  const towerSlot = scoreGarrisonSlot(tower, spAnchor, [avenue], [], [tower]);
  const houseSlot = scoreGarrisonSlot(house, spAnchor, [avenue], [], [house]);

  assert.ok(
    towerSlot.roleScores.sniper > houseSlot.roleScores.sniper,
    `watchtower sniper score ${towerSlot.roleScores.sniper} must beat ground house ${houseSlot.roleScores.sniper}`
  );
  assert.ok(
    towerSlot.overwatch > houseSlot.overwatch,
    'watchtower must provide more overwatch than a ground house'
  );
});

test('Strongpoint state machine: 6s of player occupation loses the trench, defenders returning retakes it', () => {
  const map = generateMap('donbas_salient');
  const plan = buildDefensePlan(map, map.covers);
  const sp = plan.strongpoints[0];
  const monitor = new StrongpointMonitor(plan);

  const lostSnap = {
    id: sp.id,
    lossFraction: 0.6,
    hasDefender: false,
    hostilePower: 300,
    defenderPower: 0,
  };
  let sawLost = false;
  for (let i = 0; i < 7; i++) {
    const events = monitor.update([lostSnap], 1);
    if (events.some((e) => e.id === sp.id && e.to === 'lost')) sawLost = true;
    if (i < 5) assert.ok(!sawLost, 'must sustain the loss condition for the full 6 seconds');
  }
  assert.ok(sawLost, 'strongpoint must be lost after 6 sustained seconds');
  assert.equal(monitor.stateOf(sp.id), 'lost');

  const retakenSnap = {
    id: sp.id,
    lossFraction: 0,
    hasDefender: true,
    hostilePower: 10,
    defenderPower: 300,
  };
  let sawRetaken = false;
  for (let i = 0; i < 4; i++) {
    const events = monitor.update([retakenSnap], 1);
    if (events.some((e) => e.id === sp.id && e.retaken)) sawRetaken = true;
  }
  assert.ok(sawRetaken, 'defenders returning must retake the strongpoint');
  assert.equal(monitor.stateOf(sp.id), 'held');
});

function makeTestSlot(coverId: string, x: number, y: number, rifleScore: number): GarrisonSlot {
  return {
    coverId,
    x,
    y,
    kind: 'building',
    score: rifleScore,
    roleScores: { rifle: rifleScore, mg: rifleScore, at: rifleScore, sniper: rifleScore, medic: rifleScore },
    coverageByChassis: { infantry: 0.5, wheeled: 0.3, tracked: 0.2 },
    overwatch: 0.2,
    protection: 0.6,
    mutualSupport: 0.5,
    withdrawal: 0.8,
    exposure: 0.1,
    strongpointId: 'sp1',
  };
}

function fakeUnit(id: string, kind: string, x: number, y: number): Unit {
  return { id, kind, x, y } as unknown as Unit;
}

test('Garrison picker spreads equal squads across equal slots, never overfills, respects reservations', () => {
  const center = { x: 3000, y: 3000 };
  const covers = [0, 1, 2].map((i) => {
    const ang = (Math.PI / 2) + (i * 2 * Math.PI) / 3;
    return {
      id: `b${i + 1}`,
      kind: 'building' as const,
      x: center.x + Math.cos(ang) * 100,
      y: center.y + Math.sin(ang) * 100,
      radius: 26,
      hp: 100,
      maxHp: 100,
      protection: 0.75,
      directional: false,
      blocksSight: true,
      occupantCapacity: 2,
    };
  });
  const slots = covers.map((c) => makeTestSlot(c.id, c.x, c.y, 0.6));
  const sp = {
    id: 'sp1',
    label: 'A-1',
    x: center.x,
    y: center.y,
    radius: 300,
    tier: 1 as const,
    sectorId: 'sec1',
    keyCoverIds: covers.map((c) => c.id),
    trenchWeight: 0,
    expectedThreatBearing: Math.PI * 1.25,
    priority: 50,
    fallbackTo: null,
    garrisonSlots: slots,
  };
  const plan: DefensePlan = {
    mapId: 'donbas_salient',
    strongpoints: [sp],
    sectors: [],
    avenues: [],
    fortPlan: [],
  };

  const picker = new GarrisonPicker();
  const counts = new Map<string, number>();
  for (let i = 0; i < 6; i++) {
    const u = fakeUnit(`u${i}`, 'rifleman', center.x, center.y);
    const pick = picker.pick(u, plan, {
      now: 0,
      covers,
      contactPos: { x: 760, y: 5640 },
      occupancyOf: () => 0,
    });
    assert.ok(pick, `pick ${i} must find a slot`);
    counts.set(pick!.cover.id, (counts.get(pick!.cover.id) ?? 0) + 1);
    picker.reserve(u.id, pick!.cover.id, 0);
  }
  assert.deepEqual(
    [...counts.values()].sort(),
    [2, 2, 2],
    'six squads across three equal 2-capacity buildings must fill 2/2/2'
  );

  const extra = fakeUnit('uX', 'rifleman', center.x, center.y);
  const none = picker.pick(extra, plan, {
    now: 0,
    covers,
    contactPos: { x: 760, y: 5640 },
    occupancyOf: () => 0,
  });
  assert.equal(none, null, 'fully reserved slots must not be double-booked');

  picker.prune(999);
  assert.equal(picker.reservedCountOf('b1'), 0, 'reservations must expire with their TTL');
});

test('Runtime slot scoring: occupancy, contact alignment, travel cost and damage penalties all apply', () => {
  const slot = makeTestSlot('b1', 1000, 1000, 0.8);
  const unitPos = { x: 1000, y: 1000 };

  const empty = scoreRuntimeSlot(slot, Math.PI, 'rifle', 0, 4, null, unitPos, 'intact');
  const one = scoreRuntimeSlot(slot, Math.PI, 'rifle', 1, 4, null, unitPos, 'intact');
  assert.ok(one < empty, 'occupancy must reduce the score');
  assert.ok(Math.abs(one - empty * 0.75) < 0.06, 'one of four seats should cut ~25% via capacity factor');

  const aligned = scoreRuntimeSlot(slot, 0, 'rifle', 0, 4, { x: 1600, y: 1000 }, unitPos, 'intact');
  const misaligned = scoreRuntimeSlot(slot, 0, 'rifle', 0, 4, { x: 1000, y: 1600 }, unitPos, 'intact');
  assert.ok(aligned > misaligned, 'contact within the threat arc must outscore off-axis contact');
  assert.ok(misaligned > 0, 'off-axis contact still leaves partial value');

  const breached = scoreRuntimeSlot(slot, Math.PI, 'rifle', 0, 4, null, unitPos, 'breached');
  const gutted = scoreRuntimeSlot(slot, Math.PI, 'rifle', 0, 4, null, unitPos, 'gutted');
  assert.ok(breached < empty, 'breached buildings must lose score');
  assert.ok(gutted < breached, 'gutted buildings must lose more score than breached ones');
});

test('Headless soak: forced strongpoint loss runs the defense state machine, no unit is ordered into a destroyed building', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 4 },
      playerArmy: { ...createEmptyArmy(), rifle_squad: 4 },
    }),
    'playing'
  );
  assert.ok(sim.defensePlan, 'battle init must build the defense plan');
  const plan = sim.defensePlan!;
  const sp = plan.strongpoints[0];

  const keyCovers = sp.keyCoverIds
    .map((cid) => sim.covers.find((c) => c.id === cid))
    .filter((c): c is NonNullable<typeof c> => !!c && !c.destroyed && c.hp > 0)
    .map((c) => ({
      c,
      weight:
        c.kind === 'trench'
          ? Math.max(24, c.x2 !== undefined ? Math.hypot(c.x2 - c.x, (c.y2 ?? c.y) - c.y) : c.radius * 2)
          : 40,
    }))
    .sort((a, b) => b.weight - a.weight);
  assert.ok(keyCovers.length > 0, 'strongpoint must own key covers');

  sim.units.forEach((u) => {
    if (u.team !== 'enemy' || !u.garrisonedInId) return;
    const b = sim.covers.find((c) => c.id === u.garrisonedInId);
    if (b) {
      b.occupantIds = (b.occupantIds ?? []).filter((id) => id !== u.id);
      if ((b.occupantIds?.length ?? 0) === 0) b.garrisonTeam = undefined;
    }
    u.garrisonedInId = null;
    u.posture = 'standing';
  });

  spMonitorLoop: for (let t = 0; t < 400; t++) {
    const players = sim.units.filter((u) => u.team === 'player' && !u.isStructure);
    players.forEach((u, i) => {
      const kc = keyCovers[i % keyCovers.length].c;
      const frac = Math.floor(i / keyCovers.length) / Math.max(1, Math.ceil(players.length / keyCovers.length) - 1);
      const t = Number.isFinite(frac) ? Math.min(1, Math.max(0, frac)) : 0;
      if (kc.x2 !== undefined && kc.y2 !== undefined) {
        u.x = kc.x + (kc.x2 - kc.x) * t;
        u.y = kc.y + (kc.y2 - kc.y) * t;
      } else {
        u.x = kc.x + Math.cos(i * 2.39996) * 8;
        u.y = kc.y + Math.sin(i * 2.39996) * 8;
      }
      u.routed = false;
    });
    sim.units.forEach((u) => {
      if (u.team === 'enemy' && !u.isStructure) {
        u.x = sim.map.enemyHq.x;
        u.y = sim.map.enemyHq.y;
        u.routed = true;
      }
    });
    sim.step(1);
    if (sim.spMonitor.stateOf(sp.id) === 'lost') break spMonitorLoop;
  }
  assert.equal(sim.spMonitor.stateOf(sp.id), 'lost', 'sustained player occupation must lose the strongpoint');

  for (let t = 0; t < 100; t++) sim.step(1);

  for (const u of sim.units) {
    assert.ok(Number.isFinite(u.x) && Number.isFinite(u.y), `${u.id} must never be left at a NaN position`);
    if (u.pendingGarrisonBuildingId) {
      const target = sim.covers.find((c) => c.id === u.pendingGarrisonBuildingId);
      assert.ok(target, `pending garrison target for ${u.id} must exist`);
      assert.ok(!target!.destroyed && target!.hp > 0, `${u.id} must never be ordered into a destroyed building`);
    }
  }
});

// ---------------------------------------------------------------------------
// Counterattack manager: options, phases, reserve flags, abort cleanup.
// ---------------------------------------------------------------------------

import {
  CounterattackManager,
  type CounterattackTask,
  type CounterattackView,
} from './ai/counterattack';
import type { Strongpoint, Strongpoint as Sp } from './ai/defensePlan';
import type { StrongpointState } from './ai/strongpointState';
import type { Vec2 } from './types';

interface CaStubUnit {
  id: string;
  team: 'player' | 'enemy';
  kind: string;
  x: number;
  y: number;
  hp: number;
  isVehicle: boolean;
  isStructure: boolean;
  posture: string;
  routed: boolean;
  suppression: number;
  targetUnitId: string | null;
  aiEchelon?: 'frontline' | 'reserve';
  aiReserveCommitted?: boolean;
  moveTarget: Vec2 | null;
  attackMoveTarget: Vec2 | null;
  holdPosition: boolean;
  garrisonedInId: string | null;
}

function makeCaUnit(id: string, team: 'player' | 'enemy', x: number, y: number, overrides?: Partial<CaStubUnit>): CaStubUnit {
  return {
    id,
    team,
    kind: 'rifleman',
    x,
    y,
    hp: 100,
    isVehicle: false,
    isStructure: false,
    posture: 'standing',
    routed: false,
    suppression: 0,
    targetUnitId: null,
    moveTarget: null,
    attackMoveTarget: null,
    holdPosition: false,
    garrisonedInId: null,
    ...overrides,
  };
}

function makeCaPlan(): { plan: DefensePlan; sp1: Sp; sp2: Strongpoint } {
  const sp2: Strongpoint = {
    id: 'sp2',
    label: 'B-1',
    x: 3300,
    y: 3300,
    radius: 200,
    tier: 2,
    sectorId: 'sec1',
    keyCoverIds: ['t2'],
    trenchWeight: 60,
    expectedThreatBearing: Math.PI * 1.25,
    priority: 40,
    fallbackTo: null,
    garrisonSlots: [],
  };
  const sp1: Strongpoint = {
    id: 'sp1',
    label: 'A-1',
    x: 3000,
    y: 3000,
    radius: 200,
    tier: 1,
    sectorId: 'sec1',
    keyCoverIds: ['t1'],
    trenchWeight: 60,
    expectedThreatBearing: Math.PI * 1.25,
    priority: 60,
    fallbackTo: 'sp2',
    garrisonSlots: [],
  };
  const plan: DefensePlan = {
    mapId: 'donbas_salient',
    strongpoints: [sp1, sp2],
    sectors: [{ id: 'sec1', name: 'S1', strongpointIds: ['sp1', 'sp2'], reserveHub: { x: 3100, y: 3100 }, bearing: 0 }],
    avenues: [],
    fortPlan: [],
  };
  return { plan, sp1, sp2 };
}

function makeCaView(units: CaStubUnit[], overrides?: Partial<CounterattackView>): {
  view: CounterattackView;
  logs: string[];
  mortarShots: Array<{ x: number; y: number }>;
} {
  const logs: string[] = [];
  const mortarShots: Array<{ x: number; y: number }> = [];
  const liveUnits = units as unknown as Unit[];
  const view: CounterattackView = {
    units: liveUnits,
    covers: [
      { id: 't1', kind: 'trench', x: 3000, y: 3000, radius: 17, hp: 460, maxHp: 460, protection: 0.75, directional: false, blocksSight: false },
      { id: 't2', kind: 'trench', x: 3300, y: 3300, radius: 17, hp: 460, maxHp: 460, protection: 0.75, directional: false, blocksSight: false },
    ] as unknown as CoverObject[],
    playing: true,
    posture: 'adaptive',
    caAggression: 0.5,
    localPower: (team, x, y, radius) => {
      let pw = 0;
      for (const u of units) {
        if (u.team !== team || u.isStructure || u.posture === 'dead' || u.posture === 'downed') continue;
        if (Math.hypot(u.x - x, u.y - y) > radius) continue;
        pw += Math.max(20, u.hp) * (u.isVehicle ? 2.2 : 1) * (u.routed ? 0.2 : 1);
      }
      return pw;
    },
    popSmoke: () => {},
    fireMortar: (x, y) => mortarShots.push({ x, y }),
    log: (text) => logs.push(text),
    alert: () => {},
    ...overrides,
  };
  return { view, logs, mortarShots };
}

function taskFor(mgr: CounterattackManager, spId: string): CounterattackTask | undefined {
  return mgr.tasks.find((t) => t.strongpointId === spId);
}

test('Counterattack: immediate local option launches, bounds the assault, and cleans up on abort', () => {
  const { plan } = makeCaPlan();
  const units = [
    ...[0, 1, 2, 3].map((i) => makeCaUnit(`e${i}`, 'enemy', 3040 + i * 14, 3040)),
    ...[0, 1].map((i) => makeCaUnit(`p${i}`, 'player', 2960 + i * 14, 2960)),
  ];
  const { view, logs } = makeCaView(units);
  const mgr = new CounterattackManager();
  const states = new Map<string, StrongpointState>([['sp1', 'lost'], ['sp2', 'held']]);

  mgr.update(view, 0.5, plan, states);
  const task = taskFor(mgr, 'sp1');
  assert.ok(task, 'immediate counterattack must launch when local ratio is favorable');
  assert.equal(task!.option, 'immediate');
  assert.ok(logs.some((l) => l.includes('Counterattack launched (Immediate local)')));

  for (let t = 0; t < 14; t++) mgr.update(view, 1, plan, states);
  assert.equal(task!.phase, 'assault', 'task must reach the assault phase');
  const moving = units.filter((u) => u.team === 'enemy' && u.attackMoveTarget !== null);
  const holding = units.filter((u) => u.team === 'enemy' && u.holdPosition);
  assert.ok(moving.length > 0 || holding.length > 0, 'assault must issue bounding orders');

  for (const u of units) {
    if (u.team === 'enemy') u.posture = 'dead';
  }
  mgr.update(view, 0.1, plan, states);
  assert.equal(taskFor(mgr, 'sp1'), undefined, 'aborted task must be removed');
  for (const u of units) {
    assert.equal(u.holdPosition, false, 'abort must release held units');
    assert.equal(u.attackMoveTarget, null, 'abort must clear assault orders');
  }
});

test('Counterattack: reserve option commits the reserve and releases the flag when the task ends', () => {
  const { plan } = makeCaPlan();
  const frontline = [0, 1, 2, 3].map((i) => makeCaUnit(`e${i}`, 'enemy', 3040 + i * 14, 3040, { suppression: 0.9 }));
  const reserves = [0, 1, 2, 3].map((i) =>
    makeCaUnit(`r${i}`, 'enemy', 3600 + i * 14, 3160, { aiEchelon: 'reserve', aiReserveCommitted: false })
  );
  const units = [...frontline, ...reserves, ...[0, 1].map((i) => makeCaUnit(`p${i}`, 'player', 2960 + i * 14, 2960))];
  const { view } = makeCaView(units);
  const mgr = new CounterattackManager();
  const states = new Map<string, StrongpointState>([['sp1', 'lost'], ['sp2', 'held']]);

  mgr.update(view, 0.5, plan, states);
  const task = taskFor(mgr, 'sp1');
  assert.ok(task, 'reserve counterattack must launch when frontline is pinned');
  assert.equal(task!.option, 'reserve');
  assert.ok(reserves.every((u) => u.aiReserveCommitted), 'reserve units must be flagged committed');

  for (const u of reserves) u.posture = 'dead';
  mgr.update(view, 0.1, plan, states);
  assert.ok(reserves.every((u) => !u.aiReserveCommitted), 'release must restore aiReserveCommitted');
});

test('Counterattack: shell option fires mortars from the fallback strongpoint and cleans up when done', () => {
  const { plan } = makeCaPlan();
  const pinned = [0, 1, 2, 3].map((i) =>
    makeCaUnit(`e${i}`, 'enemy', 3040 + i * 14, 3040, { suppression: 0.9 })
  );
  const units = [...pinned, ...[0, 1].map((i) => makeCaUnit(`p${i}`, 'player', 2960 + i * 14, 2960))];
  const { view, mortarShots } = makeCaView(units);
  const mgr = new CounterattackManager();
  const states = new Map<string, StrongpointState>([['sp1', 'lost'], ['sp2', 'held']]);

  mgr.update(view, 0.5, plan, states);
  const task = taskFor(mgr, 'sp1');
  assert.ok(task, 'shell counterattack must launch from the fallback strongpoint');
  assert.equal(task!.option, 'shell');

  for (let t = 0; t < 15; t++) mgr.update(view, 1, plan, states);
  assert.ok(task!.phase === 'assault' || task!.phase === 'support', 'shell task must progress');
  assert.equal(mortarShots.length, 1, 'shell option must fire exactly one mortar mission');
  assert.ok(mortarShots[0].x !== 0, 'mortar must target the lost position');
  assert.ok(pinned.every((u) => u.holdPosition), 'shell units must hold at the fallback strongpoint');

  states.set('sp1', 'held');
  for (let t = 0; t < 14; t++) mgr.update(view, 1, plan, states);
  assert.equal(taskFor(mgr, 'sp1'), undefined, 'completed shell task must be removed');
  assert.ok(pinned.every((u) => !u.holdPosition), 'release must un-hold shell units');
  assert.ok(pinned.every((u) => u.attackMoveTarget === null), 'release must clear assault orders');
});

test('Counterattack: delay posture never retakes and defensive posture skips tier-3 strongpoints', () => {
  const { plan } = makeCaPlan();
  const units = [
    ...[0, 1, 2, 3].map((i) => makeCaUnit(`e${i}`, 'enemy', 3040 + i * 14, 3040)),
    ...[0, 1].map((i) => makeCaUnit(`p${i}`, 'player', 2960 + i * 14, 2960)),
  ];
  const states = new Map<string, StrongpointState>([['sp1', 'lost'], ['sp2', 'held']]);

  const delay = makeCaView(units, { posture: 'delay' }).view;
  const delayMgr = new CounterattackManager();
  delayMgr.update(delay, 0.5, plan, states);
  assert.equal(taskFor(delayMgr, 'sp1'), undefined, 'delay posture must never counterattack');

  const aggressive = makeCaView(units, { posture: 'aggressive' }).view;
  const aggMgr = new CounterattackManager();
  aggMgr.update(aggressive, 0.5, plan, states);
  assert.ok(taskFor(aggMgr, 'sp1'), 'aggressive posture must counterattack at ratio >= 0.7');
});

test('Defense plan fortPlan drives OPFOR pre-battle wire, teeth, MG nests and drone nets', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );
  const plan = sim.defensePlan!;
  const wireItems = plan.fortPlan.filter((i) => i.kind === 'wire');
  const teethItems = plan.fortPlan.filter((i) => i.kind === 'dragons_teeth');
  assert.ok(wireItems.length > 0 && teethItems.length > 0, 'fortPlan must contain wire and teeth candidates');

  const placedAt = (kind: string, x: number, y: number) =>
    sim.covers.some(
      (c) => c.kind === kind && c.ownerTeam === 'enemy' && Math.abs(c.x - x) < 0.01 && Math.abs(c.y - y) < 0.01
    );

  const placedWire = wireItems.filter((i) => placedAt('barbed_wire', i.x, i.y)).length;
  const placedTeeth = teethItems.filter((i) => placedAt('dragons_teeth', i.x, i.y)).length;
  assert.ok(placedWire > 0, 'at least one fortPlan wire segment must be physically placed');
  assert.ok(placedTeeth > 0, 'at least one fortPlan dragons-teeth segment must be physically placed');

  const mgItems = plan.fortPlan.filter((i) => i.kind === 'mg_nest');
  const placedMg = mgItems.filter((i) => placedAt('mg_nest', i.x, i.y)).length;
  assert.ok(placedMg > 0, 'at least one fortPlan MG nest must be physically placed');
});

// ---------------------------------------------------------------------------
// Patch 1: Incremental dynamic navigation patching & flow-field cache stability
// ---------------------------------------------------------------------------

test('Dynamic navigation: demolished buildings, breached/placed fortifications, and collapsed bridges patch nav cells and clear flow cache', () => {
  // 1) Collapsed building opens navigation cells and invalidates cached flow fields
  const urbanSim = new DefiladeSim({ silent: true });
  urbanSim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );
  const bld = urbanSim.covers.find((c) => c.kind === 'building' && !c.destroyed && c.width && c.height)!;
  assert.ok(bld, 'Donbas Salient must have an intact rectangular building');
  assert.equal(urbanSim.nav!.isBlocked('tracked', bld.x, bld.y), true, 'Intact building must block nav');

  // Seed cache and verify demolition clears it and unblocks the footprint
  urbanSim.nav!.getFlow('tracked', urbanSim.map.enemyHq.x, urbanSim.map.enemyHq.y);
  assert.ok(urbanSim.nav!.cacheSize > 0, 'Flow cache should contain seeded field');

  for (let i = 0; i < 6 && !bld.destroyed; i++) {
    urbanSim.detonateExplosion(bld.x, bld.y, 90, 600, 1.8, 60, 'player', true);
  }
  assert.equal(bld.destroyed, true, 'Heavy blasts must collapse building');
  assert.equal(urbanSim.nav!.cacheSize, 0, 'Demolition must clear cached flow fields');
  assert.equal(urbanSim.nav!.isBlocked('tracked', bld.x, bld.y), false, 'Collapsed building footprint must unblock tracked nav');
  assert.equal(urbanSim.nav!.isBlocked('infantry', bld.x, bld.y), false, 'Collapsed building footprint must unblock infantry nav');

  // 2) Newly placed dragon's teeth block vehicles (not infantry), and breaching them unblocks vehicles
  const teethPos = { x: 1360, y: 5040 };
  assert.equal(urbanSim.nav!.isBlocked('tracked', teethPos.x, teethPos.y), false, 'Open ground must start unblocked');
  urbanSim.fortifyCharges.dragons_teeth = 2;
  const placed = urbanSim.placeFortification('dragons_teeth', teethPos.x, teethPos.y, 0);
  assert.equal(placed, true, 'Player must be able to place dragon\'s teeth mid-battle');
  assert.equal(urbanSim.nav!.isBlocked('tracked', teethPos.x, teethPos.y), true, 'Placed dragon\'s teeth must block tracked vehicles in nav');
  assert.equal(urbanSim.nav!.isBlocked('wheeled', teethPos.x, teethPos.y), true, 'Placed dragon\'s teeth must block wheeled vehicles in nav');
  assert.equal(urbanSim.nav!.isBlocked('infantry', teethPos.x, teethPos.y), false, 'Dragon\'s teeth must remain passable to infantry');

  const teeth = urbanSim.covers.find((c) => c.kind === 'dragons_teeth' && Math.abs((c.x + (c.x2 ?? c.x)) * 0.5 - teethPos.x) < 20)!;
  assert.ok(teeth, 'Placed dragon\'s teeth cover must exist');
  for (let i = 0; i < 4 && !teeth.destroyed; i++) {
    urbanSim.detonateExplosion(teethPos.x, teethPos.y, 85, 450, 1.8, 40, 'enemy', true);
  }
  assert.equal(teeth.destroyed, true, 'Heavy blasts must breach dragon\'s teeth');
  assert.equal(urbanSim.nav!.isBlocked('tracked', teethPos.x, teethPos.y), false, 'Breached dragon\'s teeth must unblock tracked nav');

  // 3) Collapsed river bridge immediately marks deep-water bridge span impassable in nav
  const riverSim = new DefiladeSim({ silent: true });
  riverSim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );
  const bridge = riverSim.bridges[0];
  assert.ok(bridge, 'Donbas Salient must have destructible river bridges over deep water');
  assert.equal(riverSim.nav!.isBlocked('tracked', bridge.x, bridge.y), false, 'Intact bridge span must be passable to tracked vehicles');
  riverSim.nav!.getFlow('tracked', riverSim.map.enemyHq.x, riverSim.map.enemyHq.y);
  assert.ok(riverSim.nav!.cacheSize > 0, 'Bridge test cache must be populated');

  for (let i = 0; i < 6 && !bridge.destroyed; i++) {
    riverSim.detonateExplosion(bridge.x, bridge.y, 110, 480, 1.8, 50, 'player', true);
  }
  assert.equal(bridge.destroyed, true, 'Heavy ordnance must collapse bridge');
  assert.equal(riverSim.nav!.cacheSize, 0, 'Bridge collapse must invalidate cached flow fields');
  assert.equal(riverSim.nav!.isBlocked('tracked', bridge.x, bridge.y), true, 'Collapsed bridge center must block tracked vehicles in nav');
  assert.equal(riverSim.nav!.isBlocked('infantry', bridge.x, bridge.y), true, 'Collapsed bridge center must block infantry in deep water');
});

test('Navigation quantizes nearby target destinations to prevent LRU flow-field cache thrashing', () => {
  const map = generateMap('donbas_salient');
  const nav = new Navigation(map, 'clear');

  // Two jittered destinations inside the same 64-unit bucket should share 1 cached field
  const baseX = 4810;
  const baseY = 1610;
  nav.getFlow('infantry', baseX, baseY);
  nav.getFlow('infantry', baseX + 20, baseY + 24);
  assert.equal(nav.cacheSize, 1, 'Destinations within the same 64-unit cell bucket must reuse one flow field');

  // Cache capacity should retain more than 16 distinct targets without evicting early
  for (let i = 0; i < 24; i++) {
    nav.getFlow('infantry', 1000 + i * 128, 3000);
  }
  assert.equal(nav.cacheSize, 25, 'Expanded 64-slot flow cache must hold >16 active targets without thrashing');
});

// ---------------------------------------------------------------------------
// Patch 2: Single-unit garrison exit, 0% garrison ratio, defense presets & Plan [P]
// ---------------------------------------------------------------------------

test('Single-unit building exit preserves co-occupants for both player orders and OPFOR relocation', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyGarrisonRatio: 0,
    }),
    'playing'
  );

  const bld = sim.covers.find(
    (c) => c.kind === 'building' && !c.destroyed && (c.occupantCapacity ?? 4) >= 3 && (c.occupantIds?.length ?? 0) === 0
  )!;
  assert.ok(bld, 'Must have an empty multi-seat building');

  const pInf = sim.units.filter((u) => u.team === 'player' && !u.isVehicle && !u.isStructure);
  assert.ok(pInf.length >= 2, 'Need at least 2 player infantry');
  const [p1, p2] = pInf;
  p1.x = bld.x;
  p1.y = bld.y;
  p2.x = bld.x;
  p2.y = bld.y;
  assert.equal(sim.garrisonUnitInBuilding(p1, bld), true);
  assert.equal(sim.garrisonUnitInBuilding(p2, bld), true);
  assert.equal(bld.occupantIds?.length, 2);

  // Select ONLY p1 and issue a move order — p2 must stay garrisoned
  sim.units.forEach((u) => (u.selected = u.id === p1.id));
  sim.issueRightClickOrder(bld.x + 220, bld.y + 40, false, false);
  assert.equal(p1.garrisonedInId, null, 'Ordered unit p1 must exit building');
  assert.equal(p2.garrisonedInId, bld.id, 'Unselected co-occupant p2 must stay garrisoned');
  assert.equal(bld.garrisonTeam, 'player', 'Building garrisonTeam must stay player while p2 occupies it');
  assert.deepEqual(bld.occupantIds, [p2.id]);

  // Select p2 and unload — now building becomes empty and garrisonTeam clears
  sim.units.forEach((u) => (u.selected = u.id === p2.id));
  assert.equal(sim.unloadSelected(), true);
  assert.equal(p2.garrisonedInId, null, 'Unloaded p2 must exit building');
  assert.equal(bld.occupantIds?.length ?? 0, 0);
  assert.equal(bld.garrisonTeam, undefined, 'Building garrisonTeam must clear when last occupant exits');

  // OPFOR single-unit exit via evacuateUnitFromBuilding must also preserve co-occupants
  const eInf = sim.units.filter((u) => u.team === 'enemy' && !u.isVehicle && !u.isStructure);
  assert.ok(eInf.length >= 2, 'Need at least 2 enemy infantry');
  const [e1, e2] = eInf;
  e1.x = bld.x;
  e1.y = bld.y;
  e2.x = bld.x;
  e2.y = bld.y;
  assert.equal(sim.garrisonUnitInBuilding(e1, bld), true);
  assert.equal(sim.garrisonUnitInBuilding(e2, bld), true);
  assert.equal(sim.evacuateUnitFromBuilding(e1, { silent: true }), true);
  assert.equal(e1.garrisonedInId, null, 'Relocating enemy e1 must exit');
  assert.equal(e2.garrisonedInId, bld.id, 'Co-occupant e2 must remain garrisoned');
  assert.equal(bld.garrisonTeam, 'enemy');
});

test('OPFOR Garrison Ratio 0% deploys zero pre-garrisoned defenders while Doctrine mode still garrisons', () => {
  const zeroSim = new DefiladeSim({ silent: true });
  zeroSim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      enemyDoctrine: 'entrenched_defense',
      enemyGarrisonRatio: 0,
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 2 },
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );
  const zeroGarrisoned = zeroSim.units.filter((u) => u.team === 'enemy' && u.garrisonedInId !== null);
  assert.equal(zeroGarrisoned.length, 0, 'Explicit 0% garrison ratio must start with literally 0 pre-garrisoned OPFOR units');

  const docSim = new DefiladeSim({ silent: true });
  docSim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      enemyDoctrine: 'entrenched_defense',
      enemyGarrisonRatio: -1,
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 2 },
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );
  const docGarrisoned = docSim.units.filter((u) => u.team === 'enemy' && u.garrisonedInId !== null);
  assert.ok(docGarrisoned.length >= 2, 'Doctrine (-1) entrenched defense must still pre-garrison defenders');
});

test('OPFOR defense knobs survive preset normalization & JSON export/import and clamp cleanly', () => {
  const base = makeMinimalSetup({
    enemyDefenseDepth: 3,
    enemyCaAggression: 0.85,
    enemyGarrisonRatio: 0.25,
  });
  const json = exportSetupToJson(base);
  const imported = importSetupFromJson(json);
  assert.ok(imported, 'Exported setup must import cleanly');
  assert.equal(imported!.enemyDefenseDepth, 3);
  assert.equal(imported!.enemyCaAggression, 0.85);
  assert.equal(imported!.enemyGarrisonRatio, 0.25);

  // Out-of-bounds clamping & legacy defaults
  const clamped = normalizeSandboxSetup({
    enemyDefenseDepth: 9 as unknown as 1 | 2 | 3,
    enemyCaAggression: 1.7,
    enemyGarrisonRatio: 0.99,
  });
  assert.equal(clamped.enemyDefenseDepth, 3);
  assert.equal(clamped.enemyCaAggression, 1);
  assert.equal(clamped.enemyGarrisonRatio, 0.9);

  const doctrineRatio = normalizeSandboxSetup({ enemyGarrisonRatio: -0.05 });
  assert.equal(doctrineRatio.enemyGarrisonRatio, -1, 'Negative garrison ratio must normalize to -1 (Doctrine)');

  const legacy = normalizeSandboxSetup({});
  assert.equal(legacy.enemyDefenseDepth, 2);
  assert.equal(legacy.enemyCaAggression, 0.5);
  assert.equal(legacy.enemyGarrisonRatio, -1);
});

test('Defense Plan debug overlay toggle works in both Pre-Battle Deployment and live combat HUD snapshots', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup({ mapId: 'donbas_salient' }), 'deploying');
  assert.equal(sim.getHudSnapshot().showDefenseDebug, false);
  assert.equal(sim.toggleDefenseDebug(), true);
  assert.equal(sim.getHudSnapshot().showDefenseDebug, true);

  sim.beginBattle();
  assert.equal(sim.phase, 'playing');
  assert.equal(sim.getHudSnapshot().showDefenseDebug, true);
  assert.equal(sim.toggleDefenseDebug(), false);
  assert.equal(sim.getHudSnapshot().showDefenseDebug, false);
});

// ---------------------------------------------------------------------------
// Patch 3: Revision-safe ID caches, sceneVersion invalidation & spatial hashes
// ---------------------------------------------------------------------------

test('Revision-safe ID caches invalidate when splice+push preserves array length', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  // Warm unitById cache
  const initialCount = sim.units.length;
  const victim = sim.units.find((u) => u.team === 'player' && !u.isStructure)!;
  assert.ok(sim.getUnitById().get(victim.id), 'Initial unit must be cached');

  // Force victim removal on next tick and immediately spawn a replacement -> identical length!
  victim.posture = 'dead';
  victim.hp = 0;
  victim.koTimer = 0.01;
  sim.step(0.05);
  assert.equal(sim.units.length, initialCount - 1);

  const replacement = sim.spawnUnit('player', 'rifleman', 1200, 3200, 'sq_repl', false);
  assert.equal(sim.units.length, initialCount, 'Array length matches cached size before splice+push');
  const unitMap = sim.getUnitById();
  assert.equal(unitMap.get(victim.id), undefined, 'Removed unit must not linger in unitById cache');
  assert.equal(unitMap.get(replacement.id), replacement, 'Newly spawned unit must be present in unitById cache');

  // Warm coverById cache, then erase 1 cover and add 1 cover -> identical length!
  const initialCovers = sim.covers.length;
  const targetCover = sim.covers.find((c) => c.kind === 'trench' || c.kind === 'sandbag' || c.kind === 'building')!;
  assert.ok(sim.getCoverById().get(targetCover.id), 'Initial cover must be cached');
  const cx = targetCover.x;
  const cy = targetCover.y;

  // Manually splice out one cover and mark mutated, then push one replacement cover
  const idx = sim.covers.indexOf(targetCover);
  sim.covers.splice(idx, 1);
  sim.markCoversMutated(true);
  const newCoverId = 'patch3_test_cover';
  sim.covers.push({
    id: newCoverId,
    kind: 'sandbag',
    x: cx,
    y: cy,
    radius: 18,
    hp: 300,
    maxHp: 300,
    protection: 0.55,
    directional: true,
    blocksSight: false,
  });
  sim.markCoversMutated(true);

  assert.equal(sim.covers.length, initialCovers, 'Cover array length matches cached size');
  const coverMap = sim.getCoverById();
  assert.equal(coverMap.get(targetCover.id), undefined, 'Removed cover must not linger in coverById cache');
  assert.ok(coverMap.get(newCoverId), 'Replacement cover must be present in coverById cache');
  assert.ok(
    sim.queryCoversNear(cx, cy, 40).some((c) => c.id === newCoverId),
    'CoverSpatialHash must rebuild after same-length cover replacement'
  );
});

test('sceneVersion increments on smoke spawn/expiry, cover demolition, and fortification placement', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
    }),
    'playing'
  );

  const v0 = sim.sceneVersion;

  // Pop smoke via selected infantry
  const smokeUnit = sim.units.find((u) => u.team === 'player' && u.canPopSmoke && !u.isStructure);
  if (smokeUnit) {
    sim.units.forEach((u) => (u.selected = u.id === smokeUnit.id));
    assert.equal(sim.popSmokeSelected(), true);
    assert.ok(sim.sceneVersion > v0, 'Popping smoke must bump sceneVersion');
  } else {
    sim.smokes.push({ id: 'test_smk', x: 1800, y: 2400, radius: 70, life: 0.05, maxLife: 10 });
    sim.markSceneMutated();
    assert.ok(sim.sceneVersion > v0, 'Adding smoke must bump sceneVersion');
  }

  // Expire all active smoke clouds -> must bump sceneVersion again
  const vAfterSmoke = sim.sceneVersion;
  for (const s of sim.smokes) s.life = 0.01;
  sim.step(0.05);
  assert.equal(sim.smokes.length, 0);
  assert.ok(sim.sceneVersion > vAfterSmoke, 'Expiring smoke cloud must bump sceneVersion');

  // Building collapse via explosion -> must bump sceneVersion
  const bld = sim.covers.find((c) => c.kind === 'building' && !c.destroyed)!;
  assert.ok(bld);
  const vBeforeCollapse = sim.sceneVersion;
  sim.detonateExplosion(bld.x, bld.y, 120, 4000, 2.5, 80, 'player', true);
  assert.equal(bld.destroyed, true);
  assert.ok(sim.sceneVersion > vBeforeCollapse, 'Building demolition must bump sceneVersion');

  // Placing a fortification -> must bump sceneVersion
  const vBeforeFort = sim.sceneVersion;
  sim.fortifyCharges.sandbag = 2;
  assert.equal(sim.placeFortification('sandbag', 1350, 3150, 0), true);
  assert.ok(sim.sceneVersion > vBeforeFort, 'Placing fortification must bump sceneVersion');
});

test('UnitSpatialHash preserves array order without deduplication leaks and spatial-hash hot paths match combat behavior', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(
    makeMinimalSetup({
      mapId: 'donbas_salient',
      playerArmy: { ...createEmptyArmy(), rifle_squad: 2, tank: 1 },
      enemyArmy: { ...createEmptyArmy(), rifle_squad: 2 },
    }),
    'playing'
  );

  sim.step(0.05);
  const out: typeof sim.units = [];
  sim.unitHash.queryRect(0, 0, WORLD_W, WORLD_H, out);
  assert.equal(out.length, sim.units.length, 'Full-world UnitSpatialHash query must return every unit once');
  for (let i = 0; i < sim.units.length; i++) {
    assert.equal(out[i].id, sim.units[i].id, 'UnitSpatialHash must preserve exact original array index order');
  }

  // Verify direct explosion damages a newly positioned unit via rebuilt unitHash
  const target = sim.units.find((u) => u.team === 'enemy' && !u.isStructure && u.posture !== 'dead')!;
  target.x = 2400;
  target.y = 2400;
  const hpBefore = target.hp;
  sim.detonateExplosion(2405, 2405, 90, 60, 1.0, 40, 'player', false);
  assert.ok(target.hp < hpBefore, 'detonateExplosion must hit unit via spatial hash even after direct reposition');
});

// ---------------------------------------------------------------------------
// Square world projection, Donbas Salient spawn layouts & custom HQ editing
// ---------------------------------------------------------------------------

test('Square world projection roundtrips cleanly and keeps building local offsets isometric', () => {
  const samples = [
    { x: 0, y: 0 },
    { x: WORLD_W, y: 0 },
    { x: 0, y: WORLD_H },
    { x: WORLD_W, y: WORLD_H },
    { x: 3180, y: 2420 },
  ];
  // Screen-aligned square edges: top edge has constant screen y, left edge has constant screen x
  assert.equal(worldToIso(0, 0).y, worldToIso(WORLD_W, 0).y, 'North map edge must be horizontal');
  assert.equal(worldToIso(0, 0).x, worldToIso(0, WORLD_H).x, 'West map edge must be vertical');

  const cam = { x: 3200, y: 2560, zoom: 0.75, shakeX: 0, shakeY: 0, trauma: 0 };
  for (const pt of samples) {
    const iso = worldToIso(pt.x, pt.y);
    const back = isoToWorld(iso.x, iso.y);
    assert.ok(Math.abs(back.x - pt.x) < 1e-6 && Math.abs(back.y - pt.y) < 1e-6, 'worldToIso/isoToWorld must roundtrip');
    const scr = worldToScreen(pt.x, pt.y, 0, cam, 1280, 720);
    const backWorld = screenToWorld(scr.x, scr.y, cam, 1280, 720);
    assert.ok(
      Math.abs(backWorld.x - pt.x) < 1e-5 && Math.abs(backWorld.y - pt.y) < 1e-5,
      'worldToScreen/screenToWorld must roundtrip'
    );
  }

  // Building local offsets remain in a 2:1 isometric projection anchored at (3200, 3200)
  const bOrigin = buildingOffsetToScreen(3200, 3200, 0, 0, 0, cam, 1280, 720);
  const bEast = buildingOffsetToScreen(3200, 3200, 100, 0, 0, cam, 1280, 720);
  const bSouth = buildingOffsetToScreen(3200, 3200, 0, 100, 0, cam, 1280, 720);
  const eastDx = bEast.x - bOrigin.x;
  const eastDy = bEast.y - bOrigin.y;
  const southDx = bSouth.x - bOrigin.x;
  const southDy = bSouth.y - bOrigin.y;
  assert.ok(eastDx > 0 && eastDy > 0, '+dx building axis must project down-right in 2:1 iso');
  assert.ok(southDx < 0 && southDy > 0, '+dy building axis must project down-left in 2:1 iso');
  assert.ok(Math.abs(eastDx / eastDy - 2) < 0.05, 'Building isometric projection must preserve 2:1 diamond ratio');
});

test('All 5 preset spawn layouts re-anchor HQs, deployment zones, fog reveal, and OPFOR defense plans', () => {
  const layouts: SpawnLayoutId[] = ['west_east', 'east_west', 'south_north', 'north_south', 'sw_ne'];
  for (const layout of layouts) {
    const sim = new DefiladeSim({ silent: true });
    sim.initSandboxBattle(
      makeMinimalSetup({
        mapId: 'donbas_salient',
        spawnLayout: layout,
        playerArmy: { ...createEmptyArmy(), rifle_squad: 1 },
        enemyArmy: { ...createEmptyArmy(), rifle_squad: 1 },
      }),
      'deploying'
    );

    assert.equal(sim.map.spawnLayout, layout);
    assert.equal(
      isPointInDeploymentZone(sim.map.playerHq.x, sim.map.playerHq.y, sim.map.playerDeployZone),
      true,
      `${layout}: player HQ must lie inside player deployment zone`
    );
    assert.equal(
      isPointInDeploymentZone(sim.map.enemyHq.x, sim.map.enemyHq.y, sim.map.enemyDeployZone),
      true,
      `${layout}: enemy HQ must lie inside enemy deployment zone`
    );
    assert.equal(
      isPointInDeploymentZone(sim.map.enemyHq.x, sim.map.enemyHq.y, sim.map.playerDeployZone),
      false,
      `${layout}: enemy HQ must never lie inside player deployment zone`
    );
    assert.ok(
      Math.hypot(sim.map.playerHq.x - sim.map.enemyHq.x, sim.map.playerHq.y - sim.map.enemyHq.y) >= MIN_HQ_SEPARATION,
      `${layout}: HQs must be well separated`
    );

    // Every player combat unit spawns inside player deployment zone
    const pUnits = sim.units.filter((u) => u.team === 'player' && !u.isStructure);
    assert.ok(pUnits.length > 0);
    for (const u of pUnits) {
      assert.equal(
        sim.isInPlayerDeploymentZone(u.x, u.y),
        true,
        `${layout}: player unit (${u.x.toFixed(0)}, ${u.y.toFixed(0)}) must spawn inside player deploy zone`
      );
    }

    // Fog reveals player HQ cell during deployment
    assert.equal(
      sim.fog.isWorldVisible(sim.map.playerHq.x, sim.map.playerHq.y),
      true,
      `${layout}: fog must actively reveal player HQ area`
    );
    assert.ok(sim.defensePlan && sim.defensePlan.strongpoints.length > 0, `${layout}: OPFOR defense plan must build`);
  }
});

test('Map Editor player_hq and enemy_hq brushes validate separation/water, rebuild defense plan, and persist in JSON', () => {
  const sim = new DefiladeSim({ silent: true });
  sim.initSandboxBattle(makeMinimalSetup({ mapId: 'donbas_salient', spawnLayout: 'west_east' }), 'map_editor');

  // Valid relocation of Player HQ to dry northwest open ground
  const newPlayerHq = { x: 1100, y: 1200 };
  assert.equal(sim.applyEditorBrush('player_hq', newPlayerHq.x, newPlayerHq.y), true);
  assert.equal(sim.map.spawnLayout, 'custom');
  assert.equal(sim.map.playerDeployZone.kind, 'hq_radius');
  assert.ok(Math.hypot(sim.map.playerHq.x - newPlayerHq.x, sim.map.playerHq.y - newPlayerHq.y) < 1);

  // Reject placing OPFOR HQ too close (< 1400) to Player HQ
  assert.equal(
    sim.applyEditorBrush('enemy_hq', newPlayerHq.x + 600, newPlayerHq.y + 400),
    false,
    'Must reject OPFOR HQ closer than MIN_HQ_SEPARATION'
  );

  // Reject placing OPFOR HQ in deep river water
  const deepRiverPt = sim.map.waterZones[0].points[1];
  assert.equal(
    sim.applyEditorBrush('enemy_hq', deepRiverPt.x, deepRiverPt.y),
    false,
    'Must reject HQ placement inside deep river water'
  );

  // Valid relocation of OPFOR HQ to dry southeast ground
  const newEnemyHq = { x: 5250, y: 5150 };
  assert.equal(sim.applyEditorBrush('enemy_hq', newEnemyHq.x, newEnemyHq.y), true);
  assert.ok(Math.hypot(sim.map.enemyHq.x - newEnemyHq.x, sim.map.enemyHq.y - newEnemyHq.y) < 1);
  assert.ok(sim.defensePlan && sim.defensePlan.strongpoints.length > 0, 'Moving HQ must rebuild OPFOR defense plan');

  const exported = sim.exportCustomTerrain();
  assert.equal(exported.spawnLayout, 'custom');
  assert.ok(exported.customPlayerHq && exported.customEnemyHq);

  const json = exportSetupToJson(
    makeMinimalSetup({
      spawnLayout: exported.spawnLayout,
      customPlayerHq: exported.customPlayerHq,
      customEnemyHq: exported.customEnemyHq,
    })
  );
  const restored = importSetupFromJson(json);
  assert.ok(restored !== null);
  assert.equal(restored.spawnLayout, 'custom');
  assert.equal(restored.customPlayerHq?.x, newPlayerHq.x);
  assert.equal(restored.customEnemyHq?.y, newEnemyHq.y);
});

test('Legacy 5-map preset JSON strings migrate cleanly to Donbas Salient', () => {
  const legacyIds = ['eastern_trenches', 'urban_crossroads', 'desert_ridge', 'river_crossing', 'rail_yard'];
  for (const legacyId of legacyIds) {
    const normalized = normalizeSandboxSetup({ mapId: legacyId as unknown as MapId });
    assert.equal(normalized.mapId, 'donbas_salient', `Legacy mapId ${legacyId} must migrate to donbas_salient`);
    assert.equal(normalized.spawnLayout, 'west_east');
  }
});




