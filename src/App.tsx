/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArmySetupScreen } from './components/ArmySetupScreen';
import { MapEditorOverlay } from './components/MapEditorOverlay';
import { StatusModal } from './components/StatusModal';
import { TacticalHud } from './components/TacticalHud';
import { TitleScreen } from './components/TitleScreen';
import { combatAudio } from './game/audio';
import { ALL_BUILDING_STYLES } from './game/buildings';
import { buildSandboxSetupFromPreset } from './game/factions';
import { type CameraState, clamp, screenToWorld, worldToIso } from './game/iso';
import { MAP_THEMES, WORLD_H, WORLD_W } from './game/maps';
import { IsometricRenderer, type SelectionMarquee } from './game/renderer';
import {
  computeFormationLineSlots,
  computePolylineMetrics,
  DefiladeSim,
  findPolylineSnapPoint,
} from './game/simulation';
import type {
  BuildingStyle,
  CreepingBarragePreview,
  DrillMode,
  FactionId,
  FormationDragPreview,
  FortificationType,
  GamePhase,
  HudSnapshot,
  LightingMode,
  MapEditorBrush,
  MapId,
  MineKind,
  MortarAmmoMode,
  PolylineDraftPreview,
  PolylineFortKind,
  SandboxSetup,
  SupportPowerId,
  TimeScale,
  Vec2,
} from './game/types';

function shouldAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

const DRONE_HOTKEYS: SupportPowerId[] = [
  'recon_drone',
  'grenade_drone',
  'fpv_drone',
  'fiber_optic_drone',
  'ground_ugv',
];

const EDITOR_BRUSH_HOTKEYS: Record<string, MapEditorBrush> = {
  '1': 'trench',
  '2': 'dugout',
  '3': 'pillbox',
  '4': 'sandbag',
  '5': 'barbed_wire',
  '6': 'dragons_teeth',
  '7': 'building',
  '8': 'tree',
  '9': 'at_mine',
  '0': 'ap_mine',
  n: 'drone_net',
  g: 'rock_ridge',
  m: 'marsh',
  p: 'player_hq',
  o: 'enemy_hq',
  x: 'erase',
};

function isPolylineKind(k: string): k is PolylineFortKind {
  return (
    k === 'trench' ||
    k === 'sandbag' ||
    k === 'barbed_wire' ||
    k === 'dragons_teeth' ||
    k === 'drone_net'
  );
}

function isRotatableType(k: string): boolean {
  return k === 'dugout' || k === 'pillbox' || k === 'mg_nest' || k === 'rock_ridge';
}

function buildCreepingStages(start: Vec2, end: Vec2): Vec2[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const clampedEnd =
    dist < 70
      ? {
          x: start.x + (dist > 4 ? (dx / dist) * 260 : 185),
          y: start.y + (dist > 4 ? (dy / dist) * 260 : -185),
        }
      : dist > 520
        ? { x: start.x + (dx / dist) * 520, y: start.y + (dy / dist) * 520 }
        : end;
  const stages: Vec2[] = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    stages.push({
      x: start.x + (clampedEnd.x - start.x) * t,
      y: start.y + (clampedEnd.y - start.y) * t,
    });
  }
  return stages;
}

const MAX_ISO_X = worldToIso(WORLD_W, 0).x;
const MAX_ISO_Y = worldToIso(WORLD_W, WORLD_H).y;
const CAM_CLAMP_X_MIN = 180;
const CAM_CLAMP_X_MAX = MAX_ISO_X - 180;
const CAM_CLAMP_Y_MIN = 180;
const CAM_CLAMP_Y_MAX = MAX_ISO_Y - 180;
const MIN_ZOOM = 0.14;
const MAX_ZOOM = 1.85;
const STRATEGIC_ZOOM_LEVEL = 0.2;

export default function App() {
  const simRef = useRef<DefiladeSim>(new DefiladeSim());
  const rendererRef = useRef<IsometricRenderer>(new IsometricRenderer());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<CameraState>({
    x: MAX_ISO_X * 0.5,
    y: MAX_ISO_Y * 0.5,
    zoom: 0.72,
    shakeX: 0,
    shakeY: 0,
    trauma: 0,
  });
  const savedTacticalCamRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const [isStrategicZoom, setIsStrategicZoom] = useState(false);
  const viewportRef = useRef<{ w: number; h: number }>({ w: 1440, h: 900 });
  const keysRef = useRef<Set<string>>(new Set());
  const marqueeRef = useRef<SelectionMarquee>({
    startX: 0,
    startY: 0,
    currX: 0,
    currY: 0,
    active: false,
  });
  const rmbDragRef = useRef<{
    active: boolean;
    startScreenX: number;
    startScreenY: number;
    startWorld: Vec2;
    shiftKey: boolean;
  }>({
    active: false,
    startScreenX: 0,
    startScreenY: 0,
    startWorld: { x: 0, y: 0 },
    shiftKey: false,
  });
  const formationPreviewRef = useRef<FormationDragPreview | null>(null);
  const polylineDraftRef = useRef<{
    active: boolean;
    kind: PolylineFortKind;
    points: Vec2[];
    isDraggingFromStart: boolean;
    startScreenX: number;
    startScreenY: number;
    freeInEditor: boolean;
  }>({
    active: false,
    kind: 'trench',
    points: [],
    isDraggingFromStart: false,
    startScreenX: 0,
    startScreenY: 0,
    freeInEditor: false,
  });
  const polylinePreviewRef = useRef<PolylineDraftPreview | null>(null);
  const creepingDragRef = useRef<{ active: boolean; startWorld: Vec2 }>({
    active: false,
    startWorld: { x: 0, y: 0 },
  });
  const creepingPreviewRef = useRef<CreepingBarragePreview | null>(null);
  const placementFacingRef = useRef<number>(-Math.PI * 0.25);

  const editorPaintDragRef = useRef<{ active: boolean; lastWorld: Vec2 | null }>({
    active: false,
    lastWorld: null,
  });
  const lastGroupRecallRef = useRef<{ group: number; ts: number }>({ group: 0, ts: 0 });
  const hoverWorldRef = useRef<Vec2 | null>(null);
  const middleDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const [sandboxSetup, setSandboxSetup] = useState<SandboxSetup>(() =>
    buildSandboxSetupFromPreset('trench_warfare')
  );
  const setupRef = useRef<SandboxSetup>(sandboxSetup);
  setupRef.current = sandboxSetup;

  const [editorBrush, setEditorBrush] = useState<MapEditorBrush>('trench');
  const editorBrushRef = useRef<MapEditorBrush>('trench');
  editorBrushRef.current = editorBrush;
  const [editorBuildingStyle, setEditorBuildingStyle] = useState<BuildingStyle>('town_hall');
  const editorBuildingStyleRef = useRef<BuildingStyle>('town_hall');
  editorBuildingStyleRef.current = editorBuildingStyle;
  const [polylineVertexCount, setPolylineVertexCount] = useState(0);

  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(() => simRef.current.getHudSnapshot());

  const clearDraftOverlays = useCallback(() => {
    polylineDraftRef.current.active = false;
    polylineDraftRef.current.points = [];
    polylineDraftRef.current.isDraggingFromStart = false;
    polylinePreviewRef.current = null;
    creepingDragRef.current.active = false;
    creepingPreviewRef.current = null;
    setPolylineVertexCount(0);
  }, []);

  const updatePolylinePreview = useCallback((hoverWorld: Vec2) => {
    const draft = polylineDraftRef.current;
    if (!draft.active || draft.points.length === 0) {
      polylinePreviewRef.current = null;
      return;
    }
    const sim = simRef.current;
    const snap = findPolylineSnapPoint(hoverWorld, sim.covers, draft.kind, 34);
    const target = snap ?? hoverWorld;
    const previewPoints = [...draft.points, target];
    const metrics = computePolylineMetrics(previewPoints, draft.kind);
    const hasEnoughCharges =
      draft.freeInEditor || (sim.fortifyCharges[draft.kind] ?? 0) >= metrics.chargeCost;
    polylinePreviewRef.current = {
      active: true,
      kind: draft.kind,
      points: draft.points,
      cursorWorld: target,
      snappedPoint: snap,
      totalLength: metrics.totalLength,
      chargeCost: draft.freeInEditor ? 0 : metrics.chargeCost,
      freeInEditor: draft.freeInEditor,
      valid: metrics.totalLength >= 24 && hasEnoughCharges,
    };
  }, []);

  const commitActivePolyline = useCallback(
    (extraPoint?: Vec2): boolean => {
      const draft = polylineDraftRef.current;
      if (!draft.active) return false;
      const pts = extraPoint ? [...draft.points, extraPoint] : [...draft.points];
      const kind = draft.kind;
      const freeInEditor = draft.freeInEditor;
      clearDraftOverlays();
      if (pts.length < 2) return false;
      const placed = simRef.current.placePolylineFortification(kind, pts, freeInEditor);
      if (placed) {
        rendererRef.current.resetTerrain();
      }
      return placed;
    },
    [clearDraftOverlays]
  );

  const handleSelectEditorBrush = useCallback(
    (brush: MapEditorBrush) => {
      clearDraftOverlays();
      setEditorBrush(brush);
    },
    [clearDraftOverlays]
  );

  const syncHudImmediate = useCallback(() => {
    const snap = simRef.current.getHudSnapshot();
    setHud(snap);
    const bodyState =
      snap.phase === 'victory' || snap.phase === 'defeat' || snap.phase === 'concluded'
        ? snap.phase === 'concluded'
          ? 'concluded'
          : 'gameover'
        : snap.phase;
    document.body.dataset.state = bodyState;
  }, []);

  const centerCameraOnWorld = useCallback((wx: number, wy: number, zoom?: number) => {
    const iso = worldToIso(wx, wy);
    cameraRef.current.x = iso.x;
    cameraRef.current.y = iso.y;
    if (zoom !== undefined) {
      cameraRef.current.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
      setIsStrategicZoom(cameraRef.current.zoom <= 0.36);
    }
  }, []);

  const launchSandboxOperation = useCallback(
    (setup: SandboxSetup, targetPhase: GamePhase) => {
      keysRef.current.clear();
      marqueeRef.current.active = false;
      rmbDragRef.current.active = false;
      formationPreviewRef.current = null;
      savedTacticalCamRef.current = null;
      clearDraftOverlays();
      simRef.current.initSandboxBattle(setup, targetPhase);
      rendererRef.current.resetTerrain();
      const pHq = simRef.current.map.playerHq;
      const eHq = simRef.current.map.enemyHq;
      if (targetPhase === 'deploying') {
        centerCameraOnWorld(
          pHq.x + (eHq.x - pHq.x) * 0.18,
          pHq.y + (eHq.y - pHq.y) * 0.18,
          0.56
        );
      } else if (targetPhase === 'playing') {
        centerCameraOnWorld(
          pHq.x + (eHq.x - pHq.x) * 0.26,
          pHq.y + (eHq.y - pHq.y) * 0.26,
          0.54
        );
      } else if (targetPhase === 'map_editor') {
        centerCameraOnWorld(WORLD_W * 0.5, WORLD_H * 0.5, 0.19);
      } else {
        centerCameraOnWorld(WORLD_W * 0.5, WORLD_H * 0.5, 0.72);
      }
      syncHudImmediate();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (targetPhase === 'deploying' || targetPhase === 'playing' || targetPhase === 'map_editor') {
        canvasRef.current?.focus();
      }
    },
    [centerCameraOnWorld, clearDraftOverlays, syncHudImmediate]
  );

  const handleChangeSetup = useCallback(
    (next: SandboxSetup) => {
      setSandboxSetup(next);
      setupRef.current = next;
      const sim = simRef.current;
      if (sim.phase === 'title') {
        sim.initSandboxBattle(next, 'title');
        rendererRef.current.resetTerrain();
        syncHudImmediate();
      }
    },
    [syncHudImmediate]
  );

  const handleSelectFaction = useCallback(
    (f: FactionId) => {
      const nextEnemy: FactionId =
        f === setupRef.current.enemyFaction
          ? f === 'east'
            ? 'west'
            : 'east'
          : setupRef.current.enemyFaction;
      handleChangeSetup({
        ...setupRef.current,
        playerFaction: f,
        enemyFaction: nextEnemy,
      });
    },
    [handleChangeSetup]
  );

  const handleSelectMap = useCallback(
    (m: MapId) => {
      handleChangeSetup({
        ...setupRef.current,
        mapId: m,
        customCovers: undefined,
        customMines: undefined,
      });
    },
    [handleChangeSetup]
  );

  const handleSelectLighting = useCallback(
    (lighting: LightingMode) => {
      handleChangeSetup({ ...setupRef.current, lighting });
    },
    [handleChangeSetup]
  );

  const handleOpenArmySetup = useCallback(() => {
    keysRef.current.clear();
    marqueeRef.current.active = false;
    rmbDragRef.current.active = false;
    formationPreviewRef.current = null;
    simRef.current.phase = 'army_setup';
    simRef.current.commandMode = { type: 'normal' };
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleOpenMapEditor = useCallback(() => {
    launchSandboxOperation(setupRef.current, 'map_editor');
  }, [launchSandboxOperation]);

  const commitEditorTerrainToSetup = useCallback((): SandboxSetup => {
    const exported = simRef.current.exportCustomTerrain();
    const nextSetup: SandboxSetup = {
      ...setupRef.current,
      customCovers: exported.customCovers,
      customMines: exported.customMines,
      customMarshes: exported.customMarshes,
      spawnLayout: exported.spawnLayout,
      customPlayerHq: exported.customPlayerHq,
      customEnemyHq: exported.customEnemyHq,
    };
    setSandboxSetup(nextSetup);
    setupRef.current = nextSetup;
    return nextSetup;
  }, []);

  const handleExitEditorToSetup = useCallback(() => {
    commitEditorTerrainToSetup();
    handleOpenArmySetup();
  }, [commitEditorTerrainToSetup, handleOpenArmySetup]);

  const handleDeployFromEditor = useCallback(() => {
    const nextSetup = commitEditorTerrainToSetup();
    launchSandboxOperation(nextSetup, 'deploying');
  }, [commitEditorTerrainToSetup, launchSandboxOperation]);

  const handleResetEditorTerrain = useCallback(() => {
    simRef.current.resetCustomTerrain();
    const nextSetup: SandboxSetup = {
      ...setupRef.current,
      customCovers: undefined,
      customMines: undefined,
      customMarshes: undefined,
    };
    setSandboxSetup(nextSetup);
    setupRef.current = nextSetup;
    rendererRef.current.resetTerrain();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleProceedToDeployment = useCallback(() => {
    launchSandboxOperation(setupRef.current, 'deploying');
  }, [launchSandboxOperation]);

  const handleQuickStartBattle = useCallback(() => {
    launchSandboxOperation(setupRef.current, 'playing');
  }, [launchSandboxOperation]);

  const handleBeginBattle = useCallback(() => {
    if (simRef.current.phase === 'deploying') {
      simRef.current.beginBattle();
      syncHudImmediate();
      canvasRef.current?.focus();
    }
  }, [syncHudImmediate]);

  const handleResume = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase === 'paused') {
      sim.phase = 'playing';
      keysRef.current.clear();
      syncHudImmediate();
      canvasRef.current?.focus();
    } else if (sim.phase === 'concluded') {
      sim.resumeFromConcluded();
      keysRef.current.clear();
      syncHudImmediate();
      canvasRef.current?.focus();
    }
  }, [syncHudImmediate]);

  const handleEndBattle = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase === 'playing' || sim.phase === 'paused') {
      clearDraftOverlays();
      sim.concludeBattleManually();
      keysRef.current.clear();
      syncHudImmediate();
    }
  }, [clearDraftOverlays, syncHudImmediate]);

  const handleToggleStrategicZoom = useCallback(() => {
    const cam = cameraRef.current;
    if (cam.zoom > 0.36) {
      savedTacticalCamRef.current = { x: cam.x, y: cam.y, zoom: cam.zoom };
      const centerIso = worldToIso(WORLD_W * 0.5, WORLD_H * 0.5);
      cam.x = centerIso.x;
      cam.y = centerIso.y;
      cam.zoom = STRATEGIC_ZOOM_LEVEL;
      setIsStrategicZoom(true);
    } else {
      const saved = savedTacticalCamRef.current;
      if (saved) {
        cam.x = saved.x;
        cam.y = saved.y;
        cam.zoom = clamp(saved.zoom, 0.52, MAX_ZOOM);
      } else {
        const hq = simRef.current.map.playerHq;
        const ehq = simRef.current.map.enemyHq;
        const dx = ehq.x - hq.x;
        const dy = ehq.y - hq.y;
        const d = Math.hypot(dx, dy) || 1;
        const iso = worldToIso(
          clamp(hq.x + (dx / d) * 900, 320, WORLD_W - 320),
          clamp(hq.y + (dy / d) * 900, 320, WORLD_H - 320)
        );
        cam.x = iso.x;
        cam.y = iso.y;
        cam.zoom = 0.62;
      }
      setIsStrategicZoom(false);
    }
  }, []);

  const handlePauseToggle = useCallback(() => {
    const sim = simRef.current;
    if (polylineDraftRef.current.active || creepingDragRef.current.active) {
      clearDraftOverlays();
      syncHudImmediate();
      return;
    }
    if (sim.phase === 'map_editor') {
      handleExitEditorToSetup();
      return;
    }
    if (sim.phase === 'playing' || sim.phase === 'deploying') {
      if (sim.commandMode.type !== 'normal') {
        sim.commandMode = { type: 'normal' };
        syncHudImmediate();
        return;
      }
      if (sim.phase === 'deploying') {
        sim.phase = 'army_setup';
        keysRef.current.clear();
        syncHudImmediate();
        return;
      }
      sim.phase = 'paused';
      keysRef.current.clear();
      syncHudImmediate();
    } else if (sim.phase === 'paused') {
      sim.phase = 'playing';
      keysRef.current.clear();
      syncHudImmediate();
    }
  }, [clearDraftOverlays, handleExitEditorToSetup, syncHudImmediate]);

  const handleReturnTitle = useCallback(() => {
    launchSandboxOperation(setupRef.current, 'title');
  }, [launchSandboxOperation]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      combatAudio.setMuted(next);
      return next;
    });
  }, []);

  const handleSetTimeScale = useCallback(
    (scale: TimeScale) => {
      simRef.current.setTimeScale(scale);
      syncHudImmediate();
    },
    [syncHudImmediate]
  );

  const handleToggleTacticalPause = useCallback(() => {
    simRef.current.toggleTacticalPause();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleToggleLosOverlay = useCallback(() => {
    simRef.current.toggleLosOverlay();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleToggleDefenseDebug = useCallback(() => {
    simRef.current.toggleDefenseDebug();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleRecallControlGroup = useCallback(
    (group: number) => {
      const center = simRef.current.recallControlGroup(group);
      const now = performance.now();
      const prev = lastGroupRecallRef.current;
      if (center && prev.group === group && now - prev.ts < 450) {
        centerCameraOnWorld(center.x, center.y);
      }
      lastGroupRecallRef.current = { group, ts: now };
      syncHudImmediate();
    },
    [centerCameraOnWorld, syncHudImmediate]
  );

  const handleToggleShake = useCallback(() => {
    simRef.current.toggleShake();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleCenterHq = useCallback(() => {
    const hq = simRef.current.map.playerHq;
    const opp = simRef.current.map.enemyHq;
    const dx = opp.x - hq.x;
    const dy = opp.y - hq.y;
    const len = Math.hypot(dx, dy) || 1;
    centerCameraOnWorld(hq.x + (dx / len) * 420, hq.y + (dy / len) * 420);
  }, [centerCameraOnWorld]);

  const handleStartFortify = useCallback(
    (fortType: FortificationType) => {
      const sim = simRef.current;
      clearDraftOverlays();
      if ((sim.fortifyCharges[fortType] ?? 0) <= 0) {
        sim.setAlert('No fortification charges remaining');
        syncHudImmediate();
        return;
      }
      sim.commandMode =
        sim.commandMode.type === 'fortify' && sim.commandMode.fortType === fortType
          ? { type: 'normal' }
          : { type: 'fortify', fortType };
      syncHudImmediate();
    },
    [clearDraftOverlays, syncHudImmediate]
  );

  const handleStartSupport = useCallback(
    (powerId: SupportPowerId) => {
      const sim = simRef.current;
      if (sim.phase !== 'playing') return;
      clearDraftOverlays();
      if ((sim.supportCharges[powerId] ?? 0) <= 0) {
        sim.setAlert('No support charges remaining');
        syncHudImmediate();
        return;
      }
      sim.commandMode =
        sim.commandMode.type === 'support' && sim.commandMode.powerId === powerId
          ? { type: 'normal' }
          : { type: 'support', powerId };
      syncHudImmediate();
    },
    [clearDraftOverlays, syncHudImmediate]
  );

  const handleStartLayMine = useCallback(
    (mineKind: MineKind) => {
      const sim = simRef.current;
      clearDraftOverlays();
      sim.commandMode =
        sim.commandMode.type === 'lay_mine' && sim.commandMode.mineKind === mineKind
          ? { type: 'normal' }
          : { type: 'lay_mine', mineKind };
      syncHudImmediate();
    },
    [clearDraftOverlays, syncHudImmediate]
  );

  const handleStartForceFire = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase !== 'playing') return;
    clearDraftOverlays();
    const hasArmedSelected = sim.units.some(
      (u) =>
        u.selected &&
        u.team === 'player' &&
        !u.isStructure &&
        u.posture !== 'dead' &&
        u.posture !== 'downed' &&
        u.weaponRange > 0
    );
    if (!hasArmedSelected) {
      sim.setAlert('Select armed unit(s) first to Force Fire');
      syncHudImmediate();
      return;
    }
    sim.commandMode =
      sim.commandMode.type === 'force_fire' ? { type: 'normal' } : { type: 'force_fire' };
    syncHudImmediate();
  }, [clearDraftOverlays, syncHudImmediate]);

  const handleSetMortarMode = useCallback(
    (mode: MortarAmmoMode) => {
      simRef.current.setSelectedMortarMode(mode);
      syncHudImmediate();
    },
    [syncHudImmediate]
  );

  const handleCancelCommand = useCallback(() => {
    clearDraftOverlays();
    simRef.current.commandMode = { type: 'normal' };
    syncHudImmediate();
  }, [clearDraftOverlays, syncHudImmediate]);

  const handleSetDrill = useCallback(
    (drill: DrillMode) => {
      simRef.current.setSelectedDrill(drill);
      syncHudImmediate();
    },
    [syncHudImmediate]
  );

  const handleUnloadSelected = useCallback(() => {
    simRef.current.unloadSelected();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handlePopSmokeSelected = useCallback(() => {
    simRef.current.popSmokeSelected();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleRetreat = useCallback(() => {
    simRef.current.retreatSelected();
    syncHudImmediate();
  }, [syncHudImmediate]);

  const handleSelectAll = useCallback(() => {
    simRef.current.selectAllCombatUnits();
    syncHudImmediate();
  }, [syncHudImmediate]);

  // Keep fresh callback refs for single-mount loop & keyboard listeners
  const callbacksRef = useRef({
    syncHudImmediate,
    handleProceedToDeployment,
    handleBeginBattle,
    handlePauseToggle,
    handleToggleMute,
    handleToggleTacticalPause,
    handleToggleLosOverlay,
    handleToggleDefenseDebug,
    handleToggleStrategicZoom,
    handleRecallControlGroup,
    handleCenterHq,
    handleStartFortify,
    handleStartSupport,
    handleStartForceFire,
    handleSelectAll,
    handleUnloadSelected,
    handlePopSmokeSelected,
    handleSelectEditorBrush,
    clearDraftOverlays,
    commitActivePolyline,
    updatePolylinePreview,
  });
  callbacksRef.current = {
    syncHudImmediate,
    handleProceedToDeployment,
    handleBeginBattle,
    handlePauseToggle,
    handleToggleMute,
    handleToggleTacticalPause,
    handleToggleLosOverlay,
    handleToggleDefenseDebug,
    handleToggleStrategicZoom,
    handleRecallControlGroup,
    handleCenterHq,
    handleStartFortify,
    handleStartSupport,
    handleStartForceFire,
    handleSelectAll,
    handleUnloadSelected,
    handlePopSmokeSelected,
    handleSelectEditorBrush,
    clearDraftOverlays,
    commitActivePolyline,
    updatePolylinePreview,
  };

  // Mount Canvas & simulation loop ONCE
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (shouldAutostart()) {
      simRef.current.initSandboxBattle(setupRef.current, 'playing');
      rendererRef.current.resetTerrain();
      const hq = simRef.current.map.playerHq;
      const ehq = simRef.current.map.enemyHq;
      const dx = ehq.x - hq.x;
      const dy = ehq.y - hq.y;
      const d = Math.hypot(dx, dy) || 1;
      const iso = worldToIso(
        clamp(hq.x + (dx / d) * 900, 320, WORLD_W - 320),
        clamp(hq.y + (dy / d) * 900, 320, WORLD_H - 320)
      );
      cameraRef.current.x = iso.x;
      cameraRef.current.y = iso.y;
      cameraRef.current.zoom = 0.54;
    } else {
      const iso = worldToIso(WORLD_W * 0.5, WORLD_H * 0.5);
      cameraRef.current.x = iso.x;
      cameraRef.current.y = iso.y;
      cameraRef.current.zoom = 0.72;
    }
    callbacksRef.current.syncHudImmediate();

    const updateCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      viewportRef.current = { w, h };
    };

    updateCanvasSize();
    const ro = new ResizeObserver(updateCanvasSize);
    ro.observe(canvas);

    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore keyboard shortcuts when typing in an input/textarea
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const sim = simRef.current;
      const key = e.key.toLowerCase();

      if (sim.phase === 'title') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          callbacksRef.current.handleProceedToDeployment();
        }
        return;
      }

      if (sim.phase === 'army_setup') {
        return;
      }

      if (sim.phase === 'map_editor') {
        keysRef.current.add(key);
        if (e.key === 'Escape') {
          e.preventDefault();
          callbacksRef.current.handlePauseToggle();
          return;
        }
        if (e.key === 'Enter' && polylineDraftRef.current.active) {
          e.preventDefault();
          callbacksRef.current.commitActivePolyline();
          callbacksRef.current.syncHudImmediate();
          return;
        }
        if (e.key === 'Backspace' && polylineDraftRef.current.active) {
          e.preventDefault();
          polylineDraftRef.current.points.pop();
          setPolylineVertexCount(polylineDraftRef.current.points.length);
          if (polylineDraftRef.current.points.length === 0) {
            callbacksRef.current.clearDraftOverlays();
          } else if (hoverWorldRef.current) {
            callbacksRef.current.updatePolylinePreview(hoverWorldRef.current);
          }
          return;
        }
        if (key === 'r' && isRotatableType(editorBrushRef.current)) {
          placementFacingRef.current += Math.PI / 8;
          return;
        }
        if ((key === 'q' || key === 'e') && editorBrushRef.current === 'building') {
          const curIdx = ALL_BUILDING_STYLES.indexOf(editorBuildingStyleRef.current);
          const nextIdx =
            (curIdx + (key === 'e' ? 1 : ALL_BUILDING_STYLES.length - 1)) % ALL_BUILDING_STYLES.length;
          setEditorBuildingStyle(ALL_BUILDING_STYLES[nextIdx]);
          return;
        }
        const mappedBrush = EDITOR_BRUSH_HOTKEYS[key];
        if (mappedBrush) {
          callbacksRef.current.handleSelectEditorBrush(mappedBrush);
        }
        return;
      }

      if (e.key === 'Escape' || key === 'p') {
        e.preventDefault();
        callbacksRef.current.handlePauseToggle();
        return;
      }

      if (e.key === 'Enter' && polylineDraftRef.current.active) {
        e.preventDefault();
        callbacksRef.current.commitActivePolyline();
        callbacksRef.current.syncHudImmediate();
        return;
      }

      if (e.key === 'Backspace' && polylineDraftRef.current.active) {
        e.preventDefault();
        polylineDraftRef.current.points.pop();
        setPolylineVertexCount(polylineDraftRef.current.points.length);
        if (polylineDraftRef.current.points.length === 0) {
          callbacksRef.current.clearDraftOverlays();
        } else if (hoverWorldRef.current) {
          callbacksRef.current.updatePolylinePreview(hoverWorldRef.current);
        }
        return;
      }

      if (sim.phase === 'deploying' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        callbacksRef.current.handleBeginBattle();
        return;
      }

      if (sim.phase !== 'playing' && sim.phase !== 'deploying') return;

      keysRef.current.add(key);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        e.preventDefault();
      }

      // Control group assignment (Ctrl+1..5) and recall (F1..F5)
      if ((e.ctrlKey || e.metaKey) && key >= '1' && key <= '5') {
        e.preventDefault();
        sim.assignControlGroup(Number(key));
        callbacksRef.current.syncHudImmediate();
        return;
      }
      if (/^f[1-5]$/.test(key)) {
        e.preventDefault();
        callbacksRef.current.handleRecallControlGroup(Number(key.slice(1)));
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        callbacksRef.current.handleToggleStrategicZoom();
        return;
      }

      if (key === 'm') callbacksRef.current.handleToggleMute();
      else if (sim.phase === 'playing' && e.key === ' ') {
        callbacksRef.current.handleToggleTacticalPause();
      } else if (key === 'v') {
        callbacksRef.current.handleToggleLosOverlay();
      } else if (key === 'p') {
        callbacksRef.current.handleToggleDefenseDebug();
      } else if (key === 'h') {
        callbacksRef.current.handleCenterHq();
      } else if (key === 'f') callbacksRef.current.handleSelectAll();
      else if (key === 'u') callbacksRef.current.handleUnloadSelected();
      else if (key === 'x' && sim.phase === 'playing') {
        callbacksRef.current.handlePopSmokeSelected();
      } else if (
        key === 'r' &&
        sim.commandMode.type === 'fortify' &&
        isRotatableType(sim.commandMode.fortType)
      ) {
        placementFacingRef.current += Math.PI / 8;
      } else if (key === 't') callbacksRef.current.handleStartFortify('trench');
      else if (key === 'y') callbacksRef.current.handleStartFortify('sandbag');
      else if (key === 'b') callbacksRef.current.handleStartFortify('barbed_wire');
      else if (key === 'k') callbacksRef.current.handleStartFortify('dragons_teeth');
      else if (key === 'j') callbacksRef.current.handleStartFortify('pillbox');
      else if (key === 'l') callbacksRef.current.handleStartFortify('mg_nest');
      else if (key === 'n') callbacksRef.current.handleStartFortify('drone_net');
      else if (key === 'g' && sim.phase === 'playing') {
        callbacksRef.current.handleStartForceFire();
      } else if (sim.phase === 'playing') {
        if (key === 'q') callbacksRef.current.handleStartSupport('illumination_flare');
        else if (key === 'e') callbacksRef.current.handleStartSupport('smoke_screen');
        else if (key === 'r') callbacksRef.current.handleStartSupport('artillery');
        else if (key === 'z') callbacksRef.current.handleStartSupport('artillery_airburst');
        else if (key === 'c') callbacksRef.current.handleStartSupport('artillery_cluster');
        else if (key === 'o') callbacksRef.current.handleStartSupport('creeping_barrage');
        else if (key >= '1' && key <= '5') {
          const power = DRONE_HOTKEYS[Number(key) - 1];
          if (power) callbacksRef.current.handleStartSupport(power);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const clearHeldInputs = () => {
      keysRef.current.clear();
      marqueeRef.current.active = false;
      rmbDragRef.current.active = false;
      formationPreviewRef.current = null;
      editorPaintDragRef.current.active = false;
      middleDragRef.current.active = false;
      callbacksRef.current.clearDraftOverlays();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeldInputs);
    document.addEventListener('visibilitychange', clearHeldInputs);

    let rafId = 0;
    let timeoutId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let hudAccum = 0;

    const isSoftwareRenderer = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const rend = ext ? String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
        return /swiftshader|llvmpipe|software|mesa/i.test(rend);
      } catch {
        return false;
      }
    })();

    const scheduleNext = (drawMs: number) => {
      if (disposed) return;
      if (isSoftwareRenderer || drawMs > 24) {
        timeoutId = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(frame);
        }, 75);
      } else {
        rafId = requestAnimationFrame(frame);
      }
    };

    const frame = (ts: number) => {
      const startMs = performance.now();
      const rawDt = (ts - lastTs) / 1000;
      lastTs = ts;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const sim = simRef.current;
      const cam = cameraRef.current;
      const vp = viewportRef.current;

      if (sim.phase === 'army_setup') {
        timeoutId = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(frame);
        }, 120);
        return;
      }

      // Camera Panning (works during playing, deploying, tactical pause, and map_editor!)
      if (sim.phase === 'title') {
        const center = worldToIso(WORLD_W * 0.5, WORLD_H * 0.5);
        cam.x = center.x + Math.sin(ts * 0.00022) * 320;
        cam.y = center.y + Math.cos(ts * 0.00018) * 140;
        cam.zoom = 0.72;
      } else if (sim.phase === 'playing' || sim.phase === 'deploying' || sim.phase === 'map_editor') {
        const panSpeed = (760 / clamp(cam.zoom, MIN_ZOOM, 1.5)) * dt;
        const keys = keysRef.current;
        if (keys.has('w') || keys.has('arrowup')) cam.y -= panSpeed;
        if (keys.has('s') || keys.has('arrowdown')) cam.y += panSpeed;
        if (keys.has('a') || keys.has('arrowleft')) cam.x -= panSpeed;
        if (keys.has('d') || keys.has('arrowright')) cam.x += panSpeed;
        cam.x = clamp(cam.x, CAM_CLAMP_X_MIN, CAM_CLAMP_X_MAX);
        cam.y = clamp(cam.y, CAM_CLAMP_Y_MIN, CAM_CLAMP_Y_MAX);
      }

      const prevPhase = sim.phase;
      sim.step(dt);

      const shakeMag = sim.shakeEnabled
        ? Math.min(3.2, sim.cameraTrauma * sim.cameraTrauma * 14)
        : 0;
      cam.shakeX = shakeMag > 0.05 ? (Math.random() * 2 - 1) * shakeMag : 0;
      cam.shakeY = shakeMag > 0.05 ? (Math.random() * 2 - 1) * shakeMag : 0;

      rendererRef.current.render(
        ctx,
        sim,
        cam,
        vp.w,
        vp.h,
        marqueeRef.current,
        hoverWorldRef.current,
        formationPreviewRef.current,
        sim.phase === 'map_editor' ? editorBrushRef.current : null,
        polylinePreviewRef.current,
        creepingPreviewRef.current,
        placementFacingRef.current,
        sim.phase === 'map_editor' ? editorBuildingStyleRef.current : null
      );

      hudAccum += dt;
      if (
        prevPhase !== sim.phase ||
        ((sim.phase === 'playing' || sim.phase === 'deploying') && hudAccum >= 0.3)
      ) {
        hudAccum = 0;
        callbacksRef.current.syncHudImmediate();
      }

      scheduleNext(performance.now() - startMs);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeldInputs);
      document.removeEventListener('visibilitychange', clearHeldInputs);
    };
  }, []);

  const getCanvasPoint = (e: React.MouseEvent | React.WheelEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      sx: e.clientX - rect.left,
      sy: e.clientY - rect.top,
      w: rect.width,
      h: rect.height,
    };
  };

  const handlePolylineClick = (
    kind: PolylineFortKind,
    world: Vec2,
    sx: number,
    sy: number,
    freeInEditor: boolean
  ) => {
    const sim = simRef.current;
    const snap = findPolylineSnapPoint(world, sim.covers, kind, 34);
    const pt = snap ?? world;
    const draft = polylineDraftRef.current;

    if (!draft.active || draft.kind !== kind) {
      polylineDraftRef.current = {
        active: true,
        kind,
        points: [pt],
        isDraggingFromStart: true,
        startScreenX: sx,
        startScreenY: sy,
        freeInEditor,
      };
      setPolylineVertexCount(1);
      updatePolylinePreview(pt);
      return;
    }

    const last = draft.points[draft.points.length - 1];
    const distFromLast = Math.hypot(pt.x - last.x, pt.y - last.y);
    if (distFromLast < 22) {
      // Clicking same point finishes multi-point polyline
      if (draft.points.length >= 2) {
        commitActivePolyline();
        syncHudImmediate();
      }
      return;
    }

    draft.points.push(pt);
    draft.isDraggingFromStart = false;
    setPolylineVertexCount(draft.points.length);
    updatePolylinePreview(pt);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const { sx, sy, w, h } = getCanvasPoint(e);
    const world = screenToWorld(sx, sy, cameraRef.current, w, h);

    // Middle mouse drag pan
    if (e.button === 1 && (sim.phase === 'playing' || sim.phase === 'deploying' || sim.phase === 'map_editor')) {
      e.preventDefault();
      middleDragRef.current = { active: true, lastX: sx, lastY: sy };
      return;
    }

    // Map Editor interactions
    if (sim.phase === 'map_editor') {
      if (e.button === 2) {
        e.preventDefault();
        if (polylineDraftRef.current.active) {
          clearDraftOverlays();
        }
        return;
      }
      if (e.button === 0) {
        const brush = editorBrushRef.current;
        if (isPolylineKind(brush)) {
          handlePolylineClick(brush, world, sx, sy, true);
          return;
        }
        sim.applyEditorBrush(
          brush,
          world.x,
          world.y,
          placementFacingRef.current,
          editorBuildingStyleRef.current
        );
        if (
          !isRotatableType(brush) &&
          brush !== 'building' &&
          brush !== 'marsh' &&
          brush !== 'player_hq' &&
          brush !== 'enemy_hq'
        ) {
          editorPaintDragRef.current = { active: true, lastWorld: world };
        }
        syncHudImmediate();
      }
      return;
    }

    if (sim.phase !== 'playing' && sim.phase !== 'deploying') return;

    // Right click: Cancel active polyline/creeping/command mode, Ctrl+RMB Force Fire, OR begin RMB-drag formation
    if (e.button === 2) {
      e.preventDefault();
      if (polylineDraftRef.current.active || creepingDragRef.current.active) {
        clearDraftOverlays();
        syncHudImmediate();
        return;
      }
      if (sim.commandMode.type !== 'normal') {
        sim.commandMode = { type: 'normal' };
        syncHudImmediate();
        return;
      }
      if (sim.phase === 'playing' && (e.ctrlKey || e.metaKey)) {
        sim.issueForceFireOrder(world.x, world.y);
        syncHudImmediate();
        return;
      }
      rmbDragRef.current = {
        active: true,
        startScreenX: sx,
        startScreenY: sy,
        startWorld: world,
        shiftKey: e.shiftKey,
      };
      formationPreviewRef.current = null;
      return;
    }

    // Left click: Execute Fortify / Support / Mine / Force Fire placement OR start selection marquee
    if (e.button === 0) {
      if (sim.commandMode.type === 'force_fire' && sim.phase === 'playing') {
        sim.issueForceFireOrder(world.x, world.y);
        syncHudImmediate();
        return;
      }
      if (sim.commandMode.type === 'fortify') {
        if (isPolylineKind(sim.commandMode.fortType)) {
          handlePolylineClick(sim.commandMode.fortType, world, sx, sy, false);
          return;
        }
        sim.placeFortification(
          sim.commandMode.fortType,
          world.x,
          world.y,
          placementFacingRef.current
        );
        syncHudImmediate();
        return;
      }
      if (sim.commandMode.type === 'support' && sim.phase === 'playing') {
        if (sim.commandMode.powerId === 'creeping_barrage') {
          creepingDragRef.current = { active: true, startWorld: world };
          creepingPreviewRef.current = {
            active: true,
            startWorld: world,
            endWorld: world,
            stages: buildCreepingStages(world, world),
          };
          return;
        }
        sim.triggerSupportPower(sim.commandMode.powerId, world.x, world.y, 'player');
        syncHudImmediate();
        return;
      }
      if (sim.commandMode.type === 'lay_mine') {
        sim.layMineOrder(sim.commandMode.mineKind, world.x, world.y);
        syncHudImmediate();
        return;
      }
      marqueeRef.current = {
        startX: sx,
        startY: sy,
        currX: sx,
        currY: sy,
        active: true,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    const { sx, sy, w, h } = getCanvasPoint(e);
    const world = screenToWorld(sx, sy, cameraRef.current, w, h);
    hoverWorldRef.current = world;

    if (middleDragRef.current.active) {
      const dx = sx - middleDragRef.current.lastX;
      const dy = sy - middleDragRef.current.lastY;
      middleDragRef.current.lastX = sx;
      middleDragRef.current.lastY = sy;
      cameraRef.current.x = clamp(cameraRef.current.x - dx / cameraRef.current.zoom, CAM_CLAMP_X_MIN, CAM_CLAMP_X_MAX);
      cameraRef.current.y = clamp(cameraRef.current.y - dy / cameraRef.current.zoom, CAM_CLAMP_Y_MIN, CAM_CLAMP_Y_MAX);
      return;
    }

    const sim = simRef.current;

    if (polylineDraftRef.current.active) {
      updatePolylinePreview(world);
      return;
    }

    if (creepingDragRef.current.active) {
      const start = creepingDragRef.current.startWorld;
      creepingPreviewRef.current = {
        active: true,
        startWorld: start,
        endWorld: world,
        stages: buildCreepingStages(start, world),
      };
      return;
    }

    if (sim.phase === 'map_editor' && editorPaintDragRef.current.active) {
      const last = editorPaintDragRef.current.lastWorld;
      const minSpacing = editorBrushRef.current === 'erase' ? 28 : 65;
      if (!last || Math.hypot(world.x - last.x, world.y - last.y) >= minSpacing) {
        sim.applyEditorBrush(
          editorBrushRef.current,
          world.x,
          world.y,
          placementFacingRef.current,
          editorBuildingStyleRef.current
        );
        editorPaintDragRef.current.lastWorld = world;
        syncHudImmediate();
      }
      return;
    }

    if (rmbDragRef.current.active) {
      const dragDist = Math.hypot(sx - rmbDragRef.current.startScreenX, sy - rmbDragRef.current.startScreenY);
      if (dragDist >= 18) {
        const selCount = Math.max(
          1,
          sim.units.filter(
            (u) =>
              u.selected &&
              u.team === 'player' &&
              !u.isStructure &&
              !u.mountedInId &&
              !u.garrisonedInId &&
              u.posture !== 'dead' &&
              u.posture !== 'downed'
          ).length
        );
        const { slots, facing } = computeFormationLineSlots(
          rmbDragRef.current.startWorld,
          world,
          selCount
        );
        formationPreviewRef.current = {
          active: true,
          startWorld: rmbDragRef.current.startWorld,
          endWorld: world,
          slots,
          facing,
          appendWaypoint: rmbDragRef.current.shiftKey,
        };
      } else {
        formationPreviewRef.current = null;
      }
      return;
    }

    if (marqueeRef.current.active) {
      marqueeRef.current.currX = sx;
      marqueeRef.current.currY = sy;
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 1) {
      middleDragRef.current.active = false;
      return;
    }

    const sim = simRef.current;

    if (e.button === 0 && creepingDragRef.current.active) {
      const start = creepingDragRef.current.startWorld;
      const { sx, sy, w, h } = getCanvasPoint(e);
      const world = screenToWorld(sx, sy, cameraRef.current, w, h);
      const stages = buildCreepingStages(start, world);
      const finalEnd = stages[stages.length - 1];
      clearDraftOverlays();
      if (sim.phase === 'playing') {
        sim.triggerSupportPower('creeping_barrage', start.x, start.y, 'player', finalEnd.x, finalEnd.y);
        syncHudImmediate();
      }
      return;
    }

    if (e.button === 0 && polylineDraftRef.current.active && polylineDraftRef.current.isDraggingFromStart) {
      const draft = polylineDraftRef.current;
      draft.isDraggingFromStart = false;
      const { sx, sy, w, h } = getCanvasPoint(e);
      const screenDist = Math.hypot(sx - draft.startScreenX, sy - draft.startScreenY);
      if (screenDist >= 26 && draft.points.length === 1) {
        const world = screenToWorld(sx, sy, cameraRef.current, w, h);
        const snap = findPolylineSnapPoint(world, sim.covers, draft.kind, 34);
        const endPt = snap ?? world;
        const worldDist = Math.hypot(endPt.x - draft.points[0].x, endPt.y - draft.points[0].y);
        if (worldDist >= 36) {
          commitActivePolyline(endPt);
          syncHudImmediate();
        }
      }
      return;
    }

    if (e.button === 0 && editorPaintDragRef.current.active) {
      editorPaintDragRef.current.active = false;
      editorPaintDragRef.current.lastWorld = null;
      return;
    }

    // Complete RMB click or RMB-drag line formation
    if (e.button === 2 && rmbDragRef.current.active) {
      const drag = rmbDragRef.current;
      drag.active = false;
      const preview = formationPreviewRef.current;
      formationPreviewRef.current = null;

      if (sim.phase === 'playing' || sim.phase === 'deploying') {
        const { sx, sy, w, h } = getCanvasPoint(e);
        const world = screenToWorld(sx, sy, cameraRef.current, w, h);
        if (preview?.active) {
          sim.issueFormationDragOrder(drag.startWorld, world, drag.shiftKey);
        } else {
          sim.issueRightClickOrder(world.x, world.y, false, drag.shiftKey);
        }
        syncHudImmediate();
      }
      return;
    }

    if (e.button !== 0 || !marqueeRef.current.active) return;

    const m = marqueeRef.current;
    m.active = false;
    if (sim.phase !== 'playing' && sim.phase !== 'deploying') return;

    const { sx, sy, w, h } = getCanvasPoint(e);
    const dragDist = Math.hypot(sx - m.startX, sy - m.startY);

    if (dragDist < 10) {
      const world = screenToWorld(sx, sy, cameraRef.current, w, h);
      sim.selectUnitAtWorld(world.x, world.y, cameraRef.current.zoom);
    } else {
      const cam = cameraRef.current;
      const minX = (Math.min(m.startX, sx) - w * 0.5) / cam.zoom + cam.x;
      const maxX = (Math.max(m.startX, sx) - w * 0.5) / cam.zoom + cam.x;
      const minY = (Math.min(m.startY, sy) - h * 0.5) / cam.zoom + cam.y;
      const maxY = (Math.max(m.startY, sy) - h * 0.5) / cam.zoom + cam.y;
      sim.selectUnitsInBox(minX, minY, maxX, maxY, e.shiftKey);
    }
    syncHudImmediate();
  };

  const handleDoubleClick = () => {
    if (polylineDraftRef.current.active && polylineDraftRef.current.points.length >= 2) {
      commitActivePolyline();
      syncHudImmediate();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const phase = sim.phase;
    if (phase !== 'playing' && phase !== 'deploying' && phase !== 'map_editor') return;

    const rotatingBunker =
      e.shiftKey &&
      ((phase === 'map_editor' && isRotatableType(editorBrushRef.current)) ||
        (sim.commandMode.type === 'fortify' && isRotatableType(sim.commandMode.fortType)));

    if (rotatingBunker) {
      placementFacingRef.current += e.deltaY < 0 ? Math.PI / 12 : -Math.PI / 12;
      return;
    }

    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const prevZoom = cameraRef.current.zoom;
    const nextZoom = clamp(prevZoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (nextZoom !== prevZoom && canvasRef.current) {
      const { sx, sy, w, h } = getCanvasPoint(e);
      const isoX = (sx - w * 0.5) / prevZoom + cameraRef.current.x;
      const isoY = (sy - h * 0.5) / prevZoom + cameraRef.current.y;
      cameraRef.current.zoom = nextZoom;
      cameraRef.current.x = clamp(isoX - (sx - w * 0.5) / nextZoom, CAM_CLAMP_X_MIN, CAM_CLAMP_X_MAX);
      cameraRef.current.y = clamp(isoY - (sy - h * 0.5) / nextZoom, CAM_CLAMP_Y_MIN, CAM_CLAMP_Y_MAX);
      const nextStrategic = nextZoom <= 0.36;
      setIsStrategicZoom((prev) => (prev === nextStrategic ? prev : nextStrategic));
    }
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0e1110]">
      {/* Isolated Battlefield Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="battlefield-canvas"
        tabIndex={0}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className="block w-full h-full outline-none cursor-crosshair"
      />

      {/* Title Screen Shell */}
      {hud.phase === 'title' && (
        <TitleScreen
          setup={sandboxSetup}
          onSelectFaction={handleSelectFaction}
          onSelectMap={handleSelectMap}
          onSelectLighting={handleSelectLighting}
          onOpenArmySetup={handleOpenArmySetup}
          onQuickDeploy={handleProceedToDeployment}
        />
      )}

      {/* Pre-Battle Free Sandbox Army Composer */}
      {hud.phase === 'army_setup' && (
        <ArmySetupScreen
          setup={sandboxSetup}
          onChangeSetup={handleChangeSetup}
          onOpenMapEditor={handleOpenMapEditor}
          onProceedToDeployment={handleProceedToDeployment}
          onQuickStartBattle={handleQuickStartBattle}
          onBackToTitle={handleReturnTitle}
        />
      )}

      {/* Pre-Battle Live Battlefield Terrain & Fortification Painter */}
      {hud.phase === 'map_editor' && (
        <MapEditorOverlay
          mapName={MAP_THEMES[hud.mapId].name}
          activeBrush={editorBrush}
          activeBuildingStyle={editorBuildingStyle}
          customCount={
            simRef.current.covers.length +
            simRef.current.mines.length +
            simRef.current.marshes.length
          }
          polylineVertexCount={polylineVertexCount}
          onSelectBrush={handleSelectEditorBrush}
          onSelectBuildingStyle={setEditorBuildingStyle}
          onResetTerrain={handleResetEditorTerrain}
          onBackToSetup={handleExitEditorToSetup}
          onStartDeploy={handleDeployFromEditor}
        />
      )}

      {/* Pre-Battle Deployment & Active Gameplay Tactical HUD */}
      {(hud.phase === 'deploying' || hud.phase === 'playing') && (
        <TacticalHud
          hud={hud}
          muted={muted}
          isStrategicZoom={isStrategicZoom}
          cameraRef={cameraRef}
          viewportRef={viewportRef}
          onBeginBattle={handleBeginBattle}
          onEndBattle={handleEndBattle}
          onToggleStrategicZoom={handleToggleStrategicZoom}
          onStartFortify={handleStartFortify}
          onStartSupport={handleStartSupport}
          onStartLayMine={handleStartLayMine}
          onStartForceFire={handleStartForceFire}
          onSetMortarMode={handleSetMortarMode}
          onCancelCommand={handleCancelCommand}
          onSetDrill={handleSetDrill}
          onUnloadSelected={handleUnloadSelected}
          onPopSmokeSelected={handlePopSmokeSelected}
          onRetreat={handleRetreat}
          onSelectAll={handleSelectAll}
          onSetTimeScale={handleSetTimeScale}
          onToggleLosOverlay={handleToggleLosOverlay}
          onToggleDefenseDebug={handleToggleDefenseDebug}
          onRecallControlGroup={handleRecallControlGroup}
          onToggleShake={handleToggleShake}
          onToggleMute={handleToggleMute}
          onPause={handlePauseToggle}
          onCenterHq={handleCenterHq}
        />
      )}

      {/* Pause / Battle Concluded / After-Action Status Modal */}
      {(hud.phase === 'paused' ||
        hud.phase === 'concluded' ||
        hud.phase === 'victory' ||
        hud.phase === 'defeat') && (
        <StatusModal
          phase={hud.phase}
          stats={hud.stats}
          aar={hud.aar}
          enemyDoctrine={hud.enemyDoctrine}
          enemyPosture={hud.enemyPosture}
          onResume={handleResume}
          onRestart={handleProceedToDeployment}
          onEditArmies={handleOpenArmySetup}
          onReturnTitle={handleReturnTitle}
        />
      )}
    </div>
  );
}
