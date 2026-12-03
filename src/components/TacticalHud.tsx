import React, { useEffect, useState } from 'react';
import { FORTIFY_OPTIONS, SUPPORT_OPTIONS, WEATHER_OPTIONS } from '../game/factions';
import type { CameraState } from '../game/iso';
import type {
  CommandMode,
  DrillMode,
  FortificationType,
  HudSnapshot,
  MineKind,
  MortarAmmoMode,
  SupportPowerId,
  TimeScale,
} from '../game/types';
import { TacticalIcon } from './TacticalIcons';
import { TacticalMinimap } from './TacticalMinimap';

interface TacticalHudProps {
  hud: HudSnapshot;
  muted: boolean;
  isStrategicZoom: boolean;
  cameraRef: React.RefObject<CameraState>;
  viewportRef: React.RefObject<{ w: number; h: number }>;
  onBeginBattle: () => void;
  onEndBattle: () => void;
  onToggleStrategicZoom: () => void;
  onStartFortify: (fortType: FortificationType) => void;
  onStartSupport: (powerId: SupportPowerId) => void;
  onStartLayMine: (mineKind: MineKind) => void;
  onStartForceFire: () => void;
  onSetMortarMode: (mode: MortarAmmoMode) => void;
  onCancelCommand: () => void;
  onSetDrill: (drill: DrillMode) => void;
  onUnloadSelected: () => void;
  onPopSmokeSelected: () => void;
  onRetreat: () => void;
  onSelectAll: () => void;
  onSetTimeScale: (scale: TimeScale) => void;
  onToggleLosOverlay: () => void;
  onToggleDefenseDebug: () => void;
  onRecallControlGroup: (group: number) => void;
  onToggleShake: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onCenterHq: () => void;
}

type DockTab = 'drones' | 'fire_support' | 'fortify';

const DRILLS: Array<{ id: DrillMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'bounding', label: 'Bound' },
  { id: 'hold', label: 'Hold' },
  { id: 'assault', label: 'Assault' },
];

const MORTAR_MODES: Array<{ id: MortarAmmoMode; label: string; title: string }> = [
  { id: 'he', label: 'HE', title: 'High-Explosive 81mm impact shells' },
  { id: 'airburst', label: 'Airburst', title: 'Overhead proximity fuze — bypasses 55% trench cover' },
  { id: 'smoke', label: 'Smoke', title: 'Smoke screening shell — lays drifting obscurant' },
];

const TIME_SCALES: Array<{ scale: TimeScale; label: string; title: string }> = [
  { scale: 0, label: '0x', title: 'Tactical Pause [Space] — Issue orders while frozen' },
  { scale: 0.4, label: '0.4x', title: 'Slow Motion — Precision micro' },
  { scale: 1, label: '1x', title: 'Real Time' },
  { scale: 2, label: '2x', title: 'Fast Forward' },
];

const DRONE_OPTIONS = SUPPORT_OPTIONS.filter((s) => s.category === 'drone');
const FIRE_SUPPORT_OPTIONS = SUPPORT_OPTIONS.filter((s) => s.category === 'fire_support');
const POLYLINE_FORTS = new Set<FortificationType>([
  'trench',
  'sandbag',
  'barbed_wire',
  'dragons_teeth',
  'drone_net',
]);

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TacticalHud({
  hud,
  muted,
  isStrategicZoom,
  cameraRef,
  viewportRef,
  onBeginBattle,
  onEndBattle,
  onToggleStrategicZoom,
  onStartFortify,
  onStartSupport,
  onStartLayMine,
  onStartForceFire,
  onSetMortarMode,
  onCancelCommand,
  onSetDrill,
  onUnloadSelected,
  onPopSmokeSelected,
  onRetreat,
  onSelectAll,
  onSetTimeScale,
  onToggleLosOverlay,
  onToggleDefenseDebug,
  onRecallControlGroup,
  onToggleShake,
  onToggleMute,
  onPause,
  onCenterHq,
}: TacticalHudProps) {
  const isDeploying = hud.phase === 'deploying';
  const isTacticalPaused = hud.phase === 'playing' && hud.timeScale === 0;
  const [activeTab, setActiveTab] = useState<DockTab>(isDeploying ? 'fortify' : 'drones');

  useEffect(() => {
    setActiveTab(isDeploying ? 'fortify' : 'drones');
  }, [isDeploying]);

  const isTargeting =
    hud.commandMode.type === 'fortify' ||
    hud.commandMode.type === 'support' ||
    hud.commandMode.type === 'lay_mine' ||
    hud.commandMode.type === 'force_fire';

  const getTargetingLabel = (cm: CommandMode): string => {
    if (cm.type === 'force_fire') {
      return 'FORCE FIRE · Left-click ground, forest, building, or smoke to suppress · Ctrl+RMB instant · RMB cancels';
    }
    if (cm.type === 'fortify') {
      const f = FORTIFY_OPTIONS.find((x) => x.type === cm.fortType);
      const label = f?.label ?? 'Fortification';
      if (POLYLINE_FORTS.has(cm.fortType)) {
        return isDeploying
          ? `Drag or click corners inside Deployment Zone to draw ${label} · Double-click / Enter builds · Backspace undo · RMB cancels`
          : `Drag or click corners on battlefield to draw ${label} · Double-click / Enter builds · Backspace undo · RMB cancels`;
      }
      if (cm.fortType === 'pillbox' || cm.fortType === 'mg_nest') {
        return `Click to place ${label} · Press R or Shift+Wheel to rotate firing arc · RMB cancels`;
      }
      return isDeploying
        ? `Click inside green Deployment Zone to build ${label} · RMB to cancel`
        : `Click battlefield to build ${label} · Right-click to cancel`;
    }
    if (cm.type === 'support') {
      const s = SUPPORT_OPTIONS.find((x) => x.id === cm.powerId);
      if (cm.powerId === 'creeping_barrage') {
        return `Click and drag start → end line for 4-stage Creeping Barrage · Right-click to cancel`;
      }
      return `Click target coordinates for ${s?.label ?? 'Support'} · Right-click to cancel`;
    }
    if (cm.type === 'lay_mine') {
      return `Click ground for Sapper to plant ${
        cm.mineKind === 'at_mine' ? 'Anti-Tank Mine' : 'Anti-Personnel Mine'
      } · Right-click to cancel`;
    }
    return '';
  };

  // Compute inspector metrics for selected units
  const maxCover =
    hud.selectedUnits.length > 0
      ? Math.max(...hud.selectedUnits.map((u) => u.coverBonus), 0)
      : 0;
  const minMorale =
    hud.selectedUnits.length > 0
      ? Math.min(...hud.selectedUnits.map((u) => u.morale), 100)
      : 100;
  const anyRouted = hud.selectedUnits.some((u) => u.routed);

  const limitedAmmoUnits = hud.selectedUnits.filter((u) => u.usesLimitedAmmo);
  const totalAmmo = limitedAmmoUnits.reduce((acc, u) => acc + u.ammo, 0);
  const totalMaxAmmo = limitedAmmoUnits.reduce((acc, u) => acc + u.maxAmmo, 0);

  const ammoTruckSelected = hud.selectedUnits.find((u) => u.isAmmoResupplier);
  const transportSelected = hud.selectedUnits.find((u) => u.passengerCapacity > 0);
  const armorSelected = hud.selectedUnits.find(
    (u) => u.maxApsCharges > 0 || u.maxEraFrontHp > 0 || u.tracksDamaged || u.turretDamaged || u.engineDamaged
  );
  const sapperSelected = hud.selectedUnits.find((u) => u.isSapper && u.mineCharges > 0);
  const mortarSelected = hud.selectedUnits.find((u) => u.kind === 'mortar_team');

  const canUnload = hud.selectedUnits.some(
    (u) => u.passengerCount > 0 || u.mountedInId !== null || u.garrisonedInId !== null
  );
  const canPopSmoke =
    !isDeploying && hud.selectedUnits.some((u) => u.canPopSmoke && u.smokeCooldown <= 0);
  const canForceFire =
    !isDeploying &&
    hud.selectedUnits.some((u) => u.kind !== 'hq' && u.weaponRange > 0 && u.posture !== 'downed');
  const anyGarrisoned = hud.selectedUnits.some((u) => u.garrisonedInId !== null);
  const anyInForest = hud.selectedUnits.some((u) => u.inForest);
  const anyInMarsh = hud.selectedUnits.some((u) => u.inMarsh);
  const anyInClinicAura = hud.selectedUnits.some((u) => u.inClinicAura);
  const maxGarrisonVisionBonus =
    hud.selectedUnits.length > 0
      ? Math.max(...hud.selectedUnits.map((u) => u.garrisonVisionBonus ?? 0), 0)
      : 0;
  const maxElevationTier =
    hud.selectedUnits.length > 0 ? Math.max(...hud.selectedUnits.map((u) => u.elevationTier), 0) : 0;

  const singleUnit = hud.selectedUnits.length === 1 ? hud.selectedUnits[0] : null;
  const totalSelectedHp = hud.selectedUnits.reduce((acc, u) => acc + u.hp, 0);
  const totalSelectedMaxHp = hud.selectedUnits.reduce((acc, u) => acc + u.maxHp, 0);
  const selectedHpFrac =
    totalSelectedMaxHp > 0 ? Math.max(0, Math.min(1, totalSelectedHp / totalSelectedMaxHp)) : 0;

  const multiClassSummary = (() => {
    if (hud.selectedUnits.length <= 1) return '';
    const counts = new Map<string, number>();
    for (const u of hud.selectedUnits) {
      counts.set(u.displayName, (counts.get(u.displayName) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, c]) => `${c}x ${name}`)
      .join(' · ');
  })();

  const dominantStatusLabel = (() => {
    if (singleUnit) return singleUnit.statusLabel;
    if (hud.selectedUnits.length === 0) return '';
    const priority = [
      'ROUTED',
      'DOWNED',
      'FORCE FIRING',
      'PINNED',
      'SUPPRESSED',
      'ENGAGING',
      'CONCEALED',
      'HIGH GROUND',
      'GARRISONED',
      'MOUNTED',
      'MOVING',
      'READY',
    ];
    for (const label of priority) {
      if (hud.selectedUnits.some((u) => u.statusLabel === label)) return label;
    }
    return 'READY';
  })();

  const statusTextColor = (label: string): string => {
    if (label === 'ROUTED' || label === 'DOWNED' || label === 'PINNED') return 'text-[#f87171]';
    if (label === 'FORCE FIRING' || label === 'SUPPRESSED') return 'text-[#fbbf24]';
    if (label === 'ENGAGING') return 'text-[#fb923c]';
    if (label === 'CONCEALED' || label === 'HIGH GROUND' || label === 'GARRISONED') return 'text-[#5eead4]';
    if (label === 'MOUNTED' || label === 'MOVING') return 'text-[#93c5fd]';
    return 'text-[#62d49a]';
  };

  const weatherLabel = WEATHER_OPTIONS.find((w) => w.id === hud.weather)?.label ?? 'Clear';

  return (
    <div
      className={`fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 ${
        isTacticalPaused ? 'ring-2 ring-inset ring-[#e8a84c]/75' : ''
      }`}
    >
      {/* TOP BAR: Fixed-Force Roster & Contacts + Frontline Bar + Speed/LoS/Utilities */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Fixed Forces Remaining, Contacts & Environment */}
        <div className="tac-panel pointer-events-auto px-3.5 py-2 flex items-center gap-3">
          <div>
            <div className="text-[10px] tracking-[0.14em] uppercase text-[#9ca398]">Friendly</div>
            <div className="font-mono-num text-lg font-semibold text-[#62d49a] leading-none">
              <span data-testid="friendly-alive">{hud.playerAlive}</span>
              <span className="text-xs text-[#8d948a]">/{hud.playerTotal}</span>
            </div>
          </div>

          <div className="w-px h-7 bg-[#849180]/25" />

          <div>
            <div className="text-[10px] tracking-[0.14em] uppercase text-[#9ca398]">
              Spotted
            </div>
            <div className="font-mono-num text-lg font-semibold text-[#e86458] leading-none">
              {hud.enemySpotted}
              <span className="text-xs text-[#9ca398]"> / {hud.enemyAlive}</span>
            </div>
          </div>

          <div className="hidden md:block w-px h-7 bg-[#849180]/25" />

          <div className="hidden md:block">
            <div className="text-[10px] tracking-[0.14em] uppercase text-[#9ca398]">Conditions</div>
            <div
              className={`text-xs font-semibold uppercase tracking-wide leading-tight ${
                hud.lighting === 'night' ? 'text-[#7dd3fc]' : 'text-[#f0c76e]'
              }`}
            >
              {hud.lighting === 'night' ? 'Night' : 'Day'} · {weatherLabel}
            </div>
          </div>
        </div>

        {/* Top-Center: Dynamic Frontline Tug-of-War Meter + Deployment / Tactical Pause Banner */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="tac-panel pointer-events-auto px-4 py-2 min-w-[290px] sm:min-w-[350px]">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="font-display font-bold tracking-wider text-[#62d49a] uppercase">
                {hud.faction} {hud.frontlinePct}%
              </span>
              <span className="font-mono-num text-[#c7c5bc]">
                {isDeploying
                  ? 'STAGING'
                  : isTacticalPaused
                    ? `PAUSED ${formatClock(hud.elapsedSec)}`
                    : formatClock(hud.elapsedSec)}
              </span>
              <span className="font-display font-bold tracking-wider text-[#e86458] uppercase">
                {100 - hud.frontlinePct}% {hud.enemyFaction}
              </span>
            </div>
            <div className="h-2 bg-[#361b18] overflow-hidden relative border border-[#849180]/30">
              <div
                className="h-full bg-[#45a876] origin-left"
                style={{ transform: `scaleX(${hud.frontlinePct / 100})` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#f4d484]"
                style={{ left: `${hud.frontlinePct}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-1 text-[10px] text-[#a5aa9f]">
              <span>
                Strength:{' '}
                <strong className="font-mono-num text-[#62d49a]">{hud.playerCombatPower}</strong>
                {' vs '}
                <strong className="font-mono-num text-[#e86458]">{hud.enemyCombatPower}</strong>
              </span>
              <span>
                Pure Combat · 6.4km
                {hud.enemyReserveTotalCount > 0
                  ? ` · Res ${hud.enemyReserveCommittedCount}/${hud.enemyReserveTotalCount}`
                  : ''}
              </span>
            </div>
          </div>

          {isDeploying && (
            <div className="tac-panel pointer-events-auto px-4 py-2 border-[#5cd69a]/70 flex items-center gap-3.5">
              <div>
                <div className="font-display text-sm font-bold tracking-wider uppercase text-[#7cebb4]">
                  Pre-Battle Deployment
                </div>
                <div className="text-[11px] text-[#c7c9bf]">
                  RMB-drag formation · RMB vehicle to mount · RMB building to garrison
                </div>
              </div>
              <button
                type="button"
                data-testid="begin-battle-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onBeginBattle();
                }}
                className="px-4 py-1.5 bg-[#c84b31] hover:bg-[#da563b] text-[#fdfbf7] font-display text-base font-bold tracking-wider uppercase border border-[#f08b6f]/50 cursor-pointer whitespace-nowrap"
              >
                Begin Battle [Space]
              </button>
            </div>
          )}

          {isTacticalPaused && (
            <div
              data-testid="tactical-pause-banner"
              className="tac-panel pointer-events-auto px-4 py-1.5 border-[#e8a84c]/80 flex items-center gap-3"
            >
              <span className="font-display text-sm font-bold tracking-[0.12em] uppercase text-[#f7d07d]">
                Tactical Pause · Issue Formations, Waypoints & Support
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSetTimeScale(1);
                }}
                className="px-2.5 py-0.5 bg-[#45a876] text-[#0c110e] font-display text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Resume [Space]
              </button>
            </div>
          )}
        </div>

        {/* Top-Right: 4-Step Tactical Pause/Speed Bar + LoS Toggle + Utilities */}
        <div className="pointer-events-auto flex items-center gap-1">
          {/* 4-Step Speed / Tactical Pause Bar */}
          {!isDeploying && (
            <div className="flex items-center border border-[#3a4239] bg-[#121614]" role="group" aria-label="Simulation Speed">
              {TIME_SCALES.map((ts) => {
                const active = hud.timeScale === ts.scale;
                return (
                  <button
                    key={ts.label}
                    type="button"
                    tabIndex={-1}
                    title={ts.title}
                    data-testid={`speed-${ts.label}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSetTimeScale(ts.scale);
                    }}
                    className={`h-9 px-2 font-mono-num text-[11px] font-bold cursor-pointer transition-colors ${
                      active
                        ? ts.scale === 0
                          ? 'bg-[#d97706] text-[#111]'
                          : 'bg-[#45a876] text-[#0c110e]'
                        : 'text-[#c2c6bc] hover:bg-[#1e2521]'
                    }`}
                  >
                    {ts.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* [Tab] Wide Strategic NATO Map Toggle */}
          <button
            type="button"
            tabIndex={-1}
            data-testid="strategic-zoom-btn"
            title="Toggle Wide Strategic Theater Overview & NATO Symbols [Tab]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleStrategicZoom();
            }}
            className={`h-9 px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              isStrategicZoom
                ? 'tac-slot-active text-[#fef08a]'
                : 'tac-slot text-[#c5c9bf]'
            }`}
          >
            <span>Strategic [Tab]</span>
          </button>

          {/* [V] Weapon Range & LoS Overlay Toggle */}
          <button
            type="button"
            tabIndex={-1}
            data-testid="los-toggle-btn"
            title="Toggle Weapon Range & Line-of-Sight Overlay [V]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleLosOverlay();
            }}
            className={`h-9 px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              hud.showLosOverlay
                ? 'tac-slot-active text-[#7cebb4]'
                : 'tac-slot text-[#c5c9bf]'
            }`}
          >
            <TacticalIcon name="los" className="w-3.5 h-3.5" />
            <span>LoS [V]</span>
          </button>

          {/* [P] OPFOR Defense Plan Overlay Toggle */}
          <button
            type="button"
            tabIndex={-1}
            data-testid="defense-plan-toggle-btn"
            title="Toggle OPFOR Defense Plan Overlay (Strongpoints, Avenues & Counterattacks) [P]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDefenseDebug();
            }}
            className={`h-9 px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              hud.showDefenseDebug
                ? 'tac-slot-active text-[#f0c76e]'
                : 'tac-slot text-[#c5c9bf]'
            }`}
          >
            <span>Plan [P]</span>
          </button>

          {!isDeploying && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="end-battle-btn"
              title="Conclude sandbox engagement and open After-Action Report"
              onClick={(e) => {
                e.currentTarget.blur();
                onEndBattle();
              }}
              className="h-9 px-2.5 bg-[#5b2420] hover:bg-[#732e29] border border-[#e86458]/55 text-[11px] font-bold uppercase tracking-wide text-[#fde2df] cursor-pointer whitespace-nowrap"
            >
              End Battle
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="shake-toggle-btn"
            aria-label={hud.shakeEnabled ? 'Screenshake subtle, click to disable' : 'Screenshake off, click to enable subtle'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleShake();
            }}
            className={`tac-slot hidden xl:flex items-center h-9 px-2 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
              hud.shakeEnabled ? 'text-[#d8d7cf]' : 'text-[#8e958a]'
            }`}
          >
            Shake: {hud.shakeEnabled ? 'Low' : 'Off'}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Center camera on HQ [H]"
            onClick={(e) => {
              e.currentTarget.blur();
              onCenterHq();
            }}
            className="tac-slot w-9 h-9 flex items-center justify-center text-[#d8d7cf] cursor-pointer"
          >
            <TacticalIcon name="home" className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="tac-slot w-9 h-9 flex items-center justify-center text-[#d8d7cf] cursor-pointer"
          >
            <TacticalIcon name={muted ? 'mute' : 'volume'} className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Menu [Esc]"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="tac-slot w-9 h-9 flex items-center justify-center text-[#d8d7cf] cursor-pointer"
          >
            <TacticalIcon name="pause" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* CENTER-TOP TARGETING / ALERT BANNER */}
      <div className="flex flex-col items-center gap-1.5 pointer-events-none my-auto">
        {isTargeting && (
          <div className="tac-panel pointer-events-auto px-4 py-1.5 flex items-center gap-3 border-[#e8a84c]/70">
            <span className="text-xs font-medium text-[#f5d896]">
              {getTargetingLabel(hud.commandMode)}
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCancelCommand();
              }}
              className="px-2 py-0.5 text-[11px] font-semibold bg-[#2f3631] hover:bg-[#3f4942] text-[#e7e5dd] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        {hud.alertBanner && !isTargeting && (
          <div className="px-3.5 py-1 bg-[#141816]/92 border border-[#d8a24a]/50 text-xs font-semibold tracking-wide text-[#f2dba0] uppercase">
            {hud.alertBanner}
          </div>
        )}
      </div>

      {/* BOTTOM UNIFIED TACTICAL COMMAND DOCK */}
      <div className="flex items-end justify-between gap-2.5">
        {/* Bottom-Left: Minimap + Control Groups + Squad / Subsystems / Sapper Inspector */}
        <div className="tac-panel pointer-events-auto p-2 flex items-stretch gap-2.5">
          <div className="flex flex-col gap-1">
            <TacticalMinimap hud={hud} cameraRef={cameraRef} viewportRef={viewportRef} />
            {/* Control Groups G1..G5 Strip */}
            <div className="grid grid-cols-5 gap-1" role="group" aria-label="Control Groups">
              {[1, 2, 3, 4, 5].map((g) => {
                const count = hud.controlGroupCounts[g] ?? 0;
                return (
                  <button
                    key={g}
                    type="button"
                    tabIndex={-1}
                    title={`Control Group ${g} (Ctrl+${g} assign · F${g} recall · double-tap centers)`}
                    data-testid={`control-group-${g}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onRecallControlGroup(g);
                    }}
                    className={`py-0.5 text-[10px] font-mono-num font-bold cursor-pointer border transition-colors ${
                      count > 0
                        ? 'border-[#5cd69a]/60 bg-[#192b22] text-[#8be6b6] hover:bg-[#223c2f]'
                        : 'border-[#2c332d] bg-[#141816] text-[#6d756c]'
                    }`}
                  >
                    G{g}
                    {count > 0 ? `:${count}` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="w-[304px] flex flex-col justify-between gap-1 py-0.5">
            <div className="flex flex-col gap-0.5 min-w-0">
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span
                  data-testid="inspector-unit-name"
                  className="font-display text-[15px] font-bold tracking-wider uppercase text-[#f0eee5] truncate leading-none"
                >
                  {singleUnit
                    ? singleUnit.displayName
                    : hud.selectedCount > 0
                      ? `${hud.selectedCount} Selected`
                      : 'No Squad Selected'}
                </span>
                {hud.selectedCount > 0 && (
                  <span
                    data-testid="inspector-unit-status"
                    className={`font-mono text-[10px] font-bold tracking-wider uppercase shrink-0 ${statusTextColor(dominantStatusLabel)}`}
                  >
                    {dominantStatusLabel}
                  </span>
                )}
              </div>
              {hud.selectedCount > 0 && (
                <div
                  data-testid="inspector-unit-role"
                  className="text-[10px] text-[#a4a99e] truncate leading-tight"
                >
                  {singleUnit ? singleUnit.roleLabel : multiClassSummary}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectAll();
                  }}
                  className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#2b332e] hover:bg-[#3a453e] text-[#d5d8cf] cursor-pointer whitespace-nowrap"
                >
                  All [F]
                </button>
                {canForceFire && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="force-fire-btn"
                    title="Force Fire at ground, forest, building, or smoke [G] or Ctrl+Right-Click"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onStartForceFire();
                    }}
                    className={`px-1.5 py-0.5 text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                      hud.commandMode.type === 'force_fire'
                        ? 'bg-[#d97706] text-[#111]'
                        : 'bg-[#3d2d16] hover:bg-[#523c1d] text-[#fcd34d]'
                    }`}
                  >
                    Fire [G]
                  </button>
                )}
                {canUnload && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="unload-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onUnloadSelected();
                    }}
                    className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#233d4d] hover:bg-[#2c4f63] text-[#93c5fd] cursor-pointer whitespace-nowrap"
                  >
                    Unload [U]
                  </button>
                )}
                {canPopSmoke && (
                  <button
                    type="button"
                    tabIndex={-1}
                    data-testid="smoke-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onPopSmokeSelected();
                    }}
                    className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#383d38] hover:bg-[#495049] text-[#e2e5de] cursor-pointer whitespace-nowrap"
                  >
                    Smoke [X]
                  </button>
                )}
                {!isDeploying && hud.selectedCount > 0 && (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Retreat selected units to HQ"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onRetreat();
                    }}
                    className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#472522] hover:bg-[#5c2f2b] text-[#f5b4ad] cursor-pointer whitespace-nowrap"
                  >
                    Retreat
                  </button>
                )}
              </div>
            </div>

            {hud.selectedCount > 0 ? (
              <>
                {/* Compact Unit Health Progress Strip */}
                <div className="flex items-center gap-2 my-0.5">
                  <div className="flex-1 h-1.5 bg-[#1e2420] border border-[#849180]/25 overflow-hidden">
                    <div
                      className={`h-full ${
                        selectedHpFrac > 0.5
                          ? 'bg-[#56d18c]'
                          : selectedHpFrac > 0.25
                            ? 'bg-[#f59e0b]'
                            : 'bg-[#ef4444]'
                      }`}
                      style={{ width: `${Math.round(selectedHpFrac * 100)}%` }}
                    />
                  </div>
                  <span
                    data-testid="inspector-unit-hp"
                    className="font-mono-num text-[10px] font-semibold text-[#c7cbc1] shrink-0"
                  >
                    HP {Math.round(totalSelectedHp)}/{Math.round(totalSelectedMaxHp)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#b4b8ae]">
                  <span>
                    Cover: <strong className="font-mono-num text-[#62d49a]">{maxCover}%</strong>
                  </span>
                  <span>
                    Morale:{' '}
                    <strong
                      className={`font-mono-num ${
                        anyRouted
                          ? 'text-[#f87171]'
                          : minMorale < 50
                            ? 'text-[#f0c76e]'
                            : 'text-[#62d49a]'
                      }`}
                    >
                      {anyRouted ? 'ROUTED' : `${minMorale}%`}
                    </strong>
                  </span>
                  {limitedAmmoUnits.length > 0 && (
                    <span>
                      Ammo:{' '}
                      <strong
                        className={`font-mono-num ${
                          totalAmmo === 0 ? 'text-[#f87171]' : 'text-[#fcd34d]'
                        }`}
                      >
                        {totalAmmo}/{totalMaxAmmo}
                      </strong>
                    </span>
                  )}
                  {ammoTruckSelected && (
                    <span>
                      Supply:{' '}
                      <strong className="font-mono-num text-[#fcd34d]">
                        {Math.round(ammoTruckSelected.ammoSupplyPool)}
                      </strong>
                    </span>
                  )}
                  {transportSelected && (
                    <span>
                      Crew:{' '}
                      <strong className="font-mono-num text-[#7dd3fc]">
                        {transportSelected.passengerCount}/{transportSelected.passengerCapacity}
                      </strong>
                    </span>
                  )}
                  {armorSelected && (
                    <span className="flex items-center gap-1.5">
                      {armorSelected.maxApsCharges > 0 && (
                        <strong className="font-mono-num text-[#7dd3fc]">
                          APS {armorSelected.apsCharges}/{armorSelected.maxApsCharges}
                        </strong>
                      )}
                      {armorSelected.maxEraFrontHp > 0 && (
                        <strong className="font-mono-num text-[#a3c48e]">
                          ERA {Math.round((armorSelected.eraFrontHp / armorSelected.maxEraFrontHp) * 100)}%
                        </strong>
                      )}
                      {armorSelected.tracksDamaged && (
                        <strong className="text-[#fca5a5]">TRACKED</strong>
                      )}
                      {armorSelected.turretDamaged && (
                        <strong className="text-[#fdba74]">TURRET</strong>
                      )}
                      {armorSelected.engineDamaged && (
                        <strong className="text-[#fde68a]">ENGINE</strong>
                      )}
                    </span>
                  )}
                  {anyInForest && (
                    <span className="text-[10px] font-semibold text-[#5eead4] uppercase">
                      Forest
                    </span>
                  )}
                  {anyInMarsh && (
                    <span className="text-[10px] font-semibold text-[#f59e0b] uppercase">
                      Marsh
                    </span>
                  )}
                  {maxElevationTier > 0 && (
                    <span className="text-[10px] font-semibold text-[#fde68a] uppercase">
                      Ridge T{maxElevationTier}
                    </span>
                  )}
                  {maxGarrisonVisionBonus > 0 && (
                    <span className="text-[10px] font-semibold text-[#fde68a] uppercase">
                      Overwatch +{Math.round(maxGarrisonVisionBonus * 100)}%
                    </span>
                  )}
                  {anyInClinicAura && (
                    <span className="text-[10px] font-semibold text-[#f87171] uppercase">
                      Clinic Heal
                    </span>
                  )}
                  {hud.selectedMobilityLabel && (
                    <span
                      data-testid="selected-mobility-label"
                      className={`font-mono-num text-[10px] font-semibold ${
                        hud.selectedMobilityLabel.includes('+')
                          ? 'text-[#62d49a]'
                          : hud.selectedMobilityLabel.includes('-')
                            ? 'text-[#f0c76e]'
                            : 'text-[#a8aea4]'
                      }`}
                    >
                      {hud.selectedMobilityLabel}
                    </span>
                  )}
                  {anyGarrisoned && (
                    <span className="text-[10px] font-semibold text-[#7cebb4] uppercase">
                      Garrisoned
                    </span>
                  )}
                </div>

                {/* Sapper Mine-Laying Quick Controls */}
                {sapperSelected && (
                  <div className="flex items-center gap-1.5 my-0.5">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onStartLayMine('at_mine');
                      }}
                      className={`flex-1 py-1 px-1.5 text-[10px] font-bold uppercase tracking-wide flex items-center justify-center gap-1 cursor-pointer ${
                        hud.commandMode.type === 'lay_mine' && hud.commandMode.mineKind === 'at_mine'
                          ? 'tac-slot-active text-[#fde68a]'
                          : 'tac-slot text-[#f0c76e]'
                      }`}
                    >
                      <TacticalIcon name="at_mine" className="w-3.5 h-3.5" />
                      AT Mine ({sapperSelected.mineCharges})
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onStartLayMine('ap_mine');
                      }}
                      className={`flex-1 py-1 px-1.5 text-[10px] font-bold uppercase tracking-wide flex items-center justify-center gap-1 cursor-pointer ${
                        hud.commandMode.type === 'lay_mine' && hud.commandMode.mineKind === 'ap_mine'
                          ? 'tac-slot-active text-[#fecaca]'
                          : 'tac-slot text-[#fca5a5]'
                      }`}
                    >
                      <TacticalIcon name="ap_mine" className="w-3.5 h-3.5" />
                      AP Mine ({sapperSelected.mineCharges})
                    </button>
                  </div>
                )}

                {/* 81mm Mortar Shell Mode Selector */}
                {mortarSelected && (
                  <div className="my-0.5">
                    <div className="text-[9px] uppercase tracking-wider text-[#f0c76e] mb-0.5">
                      81mm Mortar Shell
                    </div>
                    <div className="grid grid-cols-3 gap-1" role="group" aria-label="Mortar Shell Mode">
                      {MORTAR_MODES.map((m) => {
                        const active = (mortarSelected.mortarAmmoMode ?? 'he') === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            tabIndex={-1}
                            title={m.title}
                            data-testid={`mortar-mode-${m.id}`}
                            onClick={(e) => {
                              e.currentTarget.blur();
                              onSetMortarMode(m.id);
                            }}
                            className={`py-1 text-[10px] font-bold uppercase tracking-wide cursor-pointer whitespace-nowrap ${
                              active ? 'tac-slot-active text-[#fef0c7]' : 'tac-slot text-[#b4b7ad]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#90968c] mb-1">
                    Infantry Drill
                  </div>
                  <div className="grid grid-cols-4 gap-1" role="group" aria-label="Tactical Drill">
                    {DRILLS.map((d) => {
                      const active = hud.activeDrill === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            onSetDrill(d.id);
                          }}
                          className={`py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            active ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b4b7ad]'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-[11px] leading-snug text-[#9da298]">
                RMB-drag forms firing lines · Shift+RMB queues waypoints · Ctrl+RMB or [G] Force Fire ground, forests, or smoke.
              </div>
            )}
          </div>
        </div>

        {/* Bottom-Right: Command Deck (Drones / Fire Support / Fortify — NO Reinforcements!) */}
        <div className="tac-panel pointer-events-auto p-2 flex flex-col gap-1.5">
          {/* Tab Switcher */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="tablist" aria-label="Command Categories">
              {(
                [
                  { id: 'drones', label: 'Drones [1-5]' },
                  { id: 'fire_support', label: 'Artillery & Support [R/Z/C/O]' },
                  { id: 'fortify', label: 'Fortify [T/Y/B/K/J/L/N]' },
                ] as Array<{ id: DockTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  tabIndex={-1}
                  data-testid={`dock-tab-${tab.id}`}
                  aria-selected={activeTab === tab.id}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setActiveTab(tab.id);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-[#c84b31] text-[#fdfbf7]'
                      : 'bg-[#252b27] text-[#adb1a7] hover:text-[#eceae0]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="hidden 2xl:inline text-[11px] text-[#989d93] whitespace-nowrap">
              APS:{' '}
              <strong className="font-mono-num text-[#7dd3fc]">{hud.stats.apsIntercepts}</strong> ·
              Saved:{' '}
              <strong className="font-mono-num text-[#5eead4]">{hud.stats.soldiersRescued}</strong>
            </span>
          </div>

          {/* Active Tab Action Cards */}
          <div className="flex items-stretch gap-1.5">
            {activeTab === 'drones' &&
              DRONE_OPTIONS.map((opt) => {
                const cd = hud.supportCooldowns[opt.id] ?? 0;
                const charges = hud.supportCharges[opt.id] ?? 0;
                const isSelected =
                  hud.commandMode.type === 'support' && hud.commandMode.powerId === opt.id;
                const ready = !isDeploying && cd <= 0 && charges > 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    tabIndex={-1}
                    disabled={!ready}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onStartSupport(opt.id);
                    }}
                    className={`w-[116px] px-2 py-1.5 text-left flex flex-col justify-between transition-colors ${
                      isSelected ? 'tac-slot-active' : 'tac-slot'
                    } ${ready ? 'cursor-pointer opacity-100' : 'opacity-45 cursor-not-allowed'}`}
                  >
                    <div className="flex items-center justify-between">
                      <TacticalIcon name={opt.id} className="w-5 h-5" />
                      <span className="font-mono-num text-[10px] text-[#9da298]">
                        [{opt.hotkey}]
                      </span>
                    </div>
                    <div className="mt-1">
                      <div className="font-display text-sm font-bold text-[#efede4] leading-tight truncate">
                        {opt.shortLabel}
                      </div>
                      <div className="text-[10px] text-[#9aa095] truncate">{opt.role}</div>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span
                        className={`font-mono-num text-[11px] font-semibold ${
                          charges > 0 ? 'text-[#7dd3fc]' : 'text-[#8c9288]'
                        }`}
                      >
                        x{charges} left
                      </span>
                      {cd > 0 && (
                        <span className="font-mono-num text-[11px] font-semibold text-[#fca5a5]">
                          {Math.ceil(cd)}s
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

            {activeTab === 'fire_support' &&
              FIRE_SUPPORT_OPTIONS.map((opt) => {
                const cd = hud.supportCooldowns[opt.id] ?? 0;
                const charges = hud.supportCharges[opt.id] ?? 0;
                const isSelected =
                  hud.commandMode.type === 'support' && hud.commandMode.powerId === opt.id;
                const ready = !isDeploying && cd <= 0 && charges > 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    tabIndex={-1}
                    data-testid={`support-btn-${opt.id}`}
                    disabled={!ready}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onStartSupport(opt.id);
                    }}
                    className={`w-[120px] px-2 py-1.5 text-left flex flex-col justify-between transition-colors ${
                      isSelected ? 'tac-slot-active' : 'tac-slot'
                    } ${ready ? 'cursor-pointer opacity-100' : 'opacity-45 cursor-not-allowed'}`}
                  >
                    <div className="flex items-center justify-between">
                      <TacticalIcon name={opt.id} className="w-5 h-5" />
                      <span className="font-mono-num text-[10px] text-[#9da298]">
                        [{opt.hotkey}]
                      </span>
                    </div>
                    <div className="mt-1">
                      <div className="font-display text-sm font-bold text-[#efede4] leading-tight truncate">
                        {opt.shortLabel}
                      </div>
                      <div className="text-[10px] text-[#9aa095] truncate">{opt.role}</div>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span
                        className={`font-mono-num text-[11px] font-semibold ${
                          charges > 0 ? 'text-[#f0c76e]' : 'text-[#8c9288]'
                        }`}
                      >
                        x{charges} left
                      </span>
                      {cd > 0 && (
                        <span className="font-mono-num text-[11px] font-semibold text-[#fca5a5]">
                          {Math.ceil(cd)}s
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

            {activeTab === 'fortify' &&
              FORTIFY_OPTIONS.map((opt) => {
                const charges = hud.fortifyCharges[opt.type] ?? 0;
                const isSelected =
                  hud.commandMode.type === 'fortify' && hud.commandMode.fortType === opt.type;
                const canPlace = charges > 0;
                return (
                  <button
                    key={opt.type}
                    type="button"
                    tabIndex={-1}
                    data-testid={`fortify-btn-${opt.type}`}
                    disabled={!canPlace}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onStartFortify(opt.type);
                    }}
                    className={`w-[108px] px-2 py-1.5 text-left flex flex-col justify-between transition-colors ${
                      isSelected ? 'tac-slot-active' : 'tac-slot'
                    } ${canPlace ? 'cursor-pointer opacity-100' : 'opacity-45 cursor-not-allowed'}`}
                  >
                    <div className="flex items-center justify-between">
                      <TacticalIcon name={opt.type} className="w-5 h-5" />
                      <span className="font-mono-num text-[10px] text-[#9da298]">
                        [{opt.hotkey}]
                      </span>
                    </div>
                    <div className="mt-1">
                      <div className="font-display text-sm font-bold text-[#efede4] leading-tight truncate">
                        {opt.label}
                      </div>
                      <div className="text-[10px] text-[#9aa095] truncate">{opt.role}</div>
                    </div>
                    <div
                      className={`font-mono-num text-[11px] font-semibold mt-1 ${
                        charges > 0 ? 'text-[#62d49a]' : 'text-[#8c9288]'
                      }`}
                    >
                      x{charges} left
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
