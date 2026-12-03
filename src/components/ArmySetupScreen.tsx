import React, { useState } from 'react';
import {
  buildSandboxSetupFromPreset,
  computeArmyStrength,
  createEmptyArmy,
  DOCTRINE_OPTIONS,
  FACTIONS,
  FORTIFY_OPTIONS,
  POSTURE_OPTIONS,
  SANDBOX_CATALOG,
  SCENARIO_PRESETS,
  SUPPORT_OPTIONS,
  WEATHER_OPTIONS,
} from '../game/factions';
import {
  getDeploymentZonePolygon,
  MAP_THEMES,
  resolveSpawnLayout,
  SPAWN_LAYOUT_OPTIONS,
  WORLD_H,
  WORLD_W,
} from '../game/maps';
import {
  deleteCustomPreset,
  exportSetupToJson,
  importSetupFromJson,
  loadSavedPresets,
  saveCustomPreset,
} from '../game/presets';
import type {
  FactionId,
  FortificationType,
  LightingMode,
  MapId,
  SandboxSetup,
  SandboxUnitEntryId,
  SavedSandboxPreset,
  SpawnLayoutId,
  SupportPowerId,
} from '../game/types';
import { TacticalIcon } from './TacticalIcons';

interface ArmySetupScreenProps {
  setup: SandboxSetup;
  onChangeSetup: (next: SandboxSetup) => void;
  onOpenMapEditor: () => void;
  onProceedToDeployment: () => void;
  onQuickStartBattle: () => void;
  onBackToTitle: () => void;
}

const FACTION_LIST: FactionId[] = ['west', 'east', 'rebels'];
const SHORT_MAP_NAMES: Record<MapId, string> = {
  donbas_salient: 'Donbas Salient',
};

function SpawnMiniPreview({
  spawnLayout,
  customPlayerHq,
  customEnemyHq,
}: {
  spawnLayout: SpawnLayoutId;
  customPlayerHq?: { x: number; y: number };
  customEnemyHq?: { x: number; y: number };
}) {
  const resolved = resolveSpawnLayout(spawnLayout, customPlayerHq, customEnemyHq);
  const w = 52;
  const h = 44;
  const pad = 3;
  const iw = w - pad * 2;
  const ih = h - pad * 2;
  const pt = (x: number, y: number) => ({
    x: pad + (x / WORLD_W) * iw,
    y: pad + (y / WORLD_H) * ih,
  });
  const polyStr = (zone: typeof resolved.playerDeployZone) =>
    getDeploymentZonePolygon(zone)
      .map((p) => {
        const m = pt(p.x, p.y);
        return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
      })
      .join(' ');
  const pHq = pt(resolved.playerHq.x, resolved.playerHq.y);
  const eHq = pt(resolved.enemyHq.x, resolved.enemyHq.y);
  const rPts = [
    pt(3680, 0),
    pt(3710, 1480),
    pt(3580, 3220),
    pt(3740, 4880),
    pt(3660, 6400),
  ]
    .map((m) => `${m.x.toFixed(1)},${m.y.toFixed(1)}`)
    .join(' ');

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-label="Starting areas preview"
      className="shrink-0 border border-[#849180]/30 bg-[#141916]"
    >
      <rect x={pad} y={pad} width={iw} height={ih} fill="#232a24" />
      <polyline points={rPts} fill="none" stroke="rgba(64,132,168,0.75)" strokeWidth="2.4" />
      <polygon
        points={polyStr(resolved.playerDeployZone)}
        fill="rgba(74,222,128,0.22)"
        stroke="#4ade80"
        strokeWidth="0.9"
      />
      <polygon
        points={polyStr(resolved.enemyDeployZone)}
        fill="rgba(248,113,113,0.2)"
        stroke="#f87171"
        strokeWidth="0.9"
      />
      <line
        x1={pHq.x}
        y1={pHq.y}
        x2={eHq.x}
        y2={eHq.y}
        stroke="rgba(240,199,110,0.45)"
        strokeWidth="0.9"
        strokeDasharray="2 1.5"
      />
      <circle cx={pHq.x} cy={pHq.y} r="2.6" fill="#4ade80" stroke="#0d1210" strokeWidth="0.7" />
      <circle cx={eHq.x} cy={eHq.y} r="2.6" fill="#f87171" stroke="#0d1210" strokeWidth="0.7" />
    </svg>
  );
}

export function ArmySetupScreen({
  setup,
  onChangeSetup,
  onOpenMapEditor,
  onProceedToDeployment,
  onQuickStartBattle,
  onBackToTitle,
}: ArmySetupScreenProps) {
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'infantry' | 'heavy_weapons' | 'vehicles'
  >('all');
  const [activeDrawer, setActiveDrawer] = useState<'roster' | 'assets' | 'presets'>('roster');
  const [savedPresets, setSavedPresets] = useState<SavedSandboxPreset[]>(() => loadSavedPresets());
  const [presetName, setPresetName] = useState('');
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);

  const playerSummary = computeArmyStrength(setup.playerArmy);
  const enemySummary = computeArmyStrength(setup.enemyArmy);

  const updateArmyUnit = (side: 'playerArmy' | 'enemyArmy', id: SandboxUnitEntryId, delta: number) => {
    const nextVal = Math.max(0, Math.min(12, (setup[side][id] || 0) + delta));
    onChangeSetup({
      ...setup,
      [side]: {
        ...setup[side],
        [id]: nextVal,
      },
    });
  };

  const updateSupportCharge = (id: SupportPowerId, delta: number) => {
    const nextVal = Math.max(0, Math.min(12, (setup.supportCharges[id] || 0) + delta));
    onChangeSetup({
      ...setup,
      supportCharges: {
        ...setup.supportCharges,
        [id]: nextVal,
      },
    });
  };

  const updateEnemySupportCharge = (id: SupportPowerId, delta: number) => {
    const baseEnemy = setup.enemySupportCharges ?? setup.supportCharges;
    const nextVal = Math.max(0, Math.min(12, (baseEnemy[id] || 0) + delta));
    onChangeSetup({
      ...setup,
      enemySupportCharges: {
        ...baseEnemy,
        [id]: nextVal,
      },
    });
  };

  const handleMirrorSupportToEnemy = () => {
    onChangeSetup({
      ...setup,
      enemySupportCharges: { ...setup.supportCharges },
    });
  };

  const updateFortifyCharge = (id: FortificationType, delta: number) => {
    const nextVal = Math.max(0, Math.min(12, (setup.fortifyCharges[id] || 0) + delta));
    onChangeSetup({
      ...setup,
      fortifyCharges: {
        ...setup.fortifyCharges,
        [id]: nextVal,
      },
    });
  };

  const updateEnemyFortifyCharge = (id: FortificationType, delta: number) => {
    const baseEnemy = setup.enemyFortifyCharges ?? setup.fortifyCharges;
    const nextVal = Math.max(0, Math.min(12, (baseEnemy[id] || 0) + delta));
    onChangeSetup({
      ...setup,
      enemyFortifyCharges: {
        ...baseEnemy,
        [id]: nextVal,
      },
    });
  };

  const handleMirrorFortifyToEnemy = () => {
    onChangeSetup({
      ...setup,
      enemyFortifyCharges: { ...setup.fortifyCharges },
    });
  };

  const handleApplyPreset = (presetId: string) => {
    onChangeSetup(buildSandboxSetupFromPreset(presetId));
  };

  const handleClearSide = (side: 'playerArmy' | 'enemyArmy') => {
    onChangeSetup({
      ...setup,
      [side]: createEmptyArmy(),
    });
  };

  const handleMirrorToEnemy = () => {
    onChangeSetup({
      ...setup,
      enemyArmy: { ...setup.playerArmy },
    });
  };

  const handleSaveCustomPreset = () => {
    const cleanName = presetName.trim() || `${SHORT_MAP_NAMES[setup.mapId]} Task Force`;
    const next = saveCustomPreset(cleanName, setup);
    setSavedPresets(next);
    setPresetName('');
    setPresetFeedback(`Saved "${cleanName}"`);
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = deleteCustomPreset(id);
    setSavedPresets(next);
    setPresetFeedback('Deleted preset');
  };

  const handleExportJson = () => {
    setJsonBuffer(exportSetupToJson(setup));
    setPresetFeedback('Exported current setup JSON below');
  };

  const handleImportJson = () => {
    const parsed = importSetupFromJson(jsonBuffer);
    if (!parsed) {
      setPresetFeedback('Invalid setup JSON');
      return;
    }
    onChangeSetup(parsed);
    setPresetFeedback('Imported custom setup');
  };

  const filteredCatalog = SANDBOX_CATALOG.filter(
    (entry) => categoryFilter === 'all' || entry.category === categoryFilter
  );

  const canDeploy = playerSummary.unitCount > 0 && enemySummary.unitCount > 0;
  const activeSpawnLayout: SpawnLayoutId = setup.spawnLayout ?? 'west_east';
  const hasCustomTerrain =
    (setup.customCovers && setup.customCovers.length > 0) ||
    (setup.customMines && setup.customMines.length > 0) ||
    (activeSpawnLayout === 'custom' && !!setup.customPlayerHq && !!setup.customEnemyHq);

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col p-3 sm:p-4 overflow-hidden"
      style={{ backgroundColor: 'rgba(11, 14, 13, 0.95)' }}
    >
      {/* Top Header Strip */}
      <div className="tac-panel px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToTitle}
            className="tac-slot px-2.5 py-1.5 text-xs font-semibold text-[#c5c7be] hover:text-[#f7f4ea] cursor-pointer whitespace-nowrap"
          >
            Back
          </button>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-[0.08em] text-[#f3f1e8] uppercase leading-none">
              Pre-Battle Force Composer
            </h1>
            <p className="text-xs text-[#9ea399] mt-0.5">
              6.4km pure combat sandbox · Zero reinforcements · Configure terrain, weather, OPFOR doctrine & frontline/reserve split
            </p>
          </div>
        </div>

        {/* Scenario Presets */}
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Scenario Presets">
          {SCENARIO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className="tac-slot px-2 py-1 text-[11px] font-semibold text-[#d9dcd3] hover:text-[#f7f4ea] cursor-pointer whitespace-nowrap"
              title={preset.summary}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      {/* Theater, Weather, Doctrine & Factions Bar */}
      <div className="mt-2 grid grid-cols-1 xl:grid-cols-12 gap-2 shrink-0">
        {/* Theater, Starting Areas, Lighting & Weather */}
        <div className="tac-panel xl:col-span-6 px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <SpawnMiniPreview
              spawnLayout={activeSpawnLayout}
              customPlayerHq={setup.customPlayerHq}
              customEnemyHq={setup.customEnemyHq}
            />
            <div>
              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-[10px] uppercase tracking-[0.14em] text-[#e8a84c] font-semibold whitespace-nowrap">
                  {MAP_THEMES[setup.mapId]?.name ?? 'Donbas Salient'}
                </span>
                <span className="text-[10px] uppercase tracking-[0.12em] text-[#969c92] whitespace-nowrap">
                  · Starting Areas
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Select Starting Areas">
                {SPAWN_LAYOUT_OPTIONS.map((opt) => {
                  const active = activeSpawnLayout === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={`${opt.label} — ${opt.description}`}
                      onClick={() =>
                        onChangeSetup({
                          ...setup,
                          spawnLayout: opt.id,
                          customPlayerHq: undefined,
                          customEnemyHq: undefined,
                        })
                      }
                      className={`px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b0b4aa]'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
                {activeSpawnLayout === 'custom' && (
                  <span className="px-2 py-1 text-[11px] font-semibold tac-slot-active text-[#86efac] whitespace-nowrap">
                    Custom HQ
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#969c92] mb-1">
                Lighting
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Select Lighting">
                {(['day', 'night'] as LightingMode[]).map((mode) => {
                  const active = setup.lighting === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onChangeSetup({ ...setup, lighting: mode })}
                      className={`px-2 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b0b4aa]'
                      }`}
                    >
                      {mode === 'day' ? 'Day' : 'Night'}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#969c92] mb-1">
                Weather
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Select Weather">
                {WEATHER_OPTIONS.map((w) => {
                  const active = setup.weather === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={w.effect}
                      onClick={() => onChangeSetup({ ...setup, weather: w.id })}
                      className={`px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b0b4aa]'
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Friendly & Enemy Factions + Enemy AI Behavior Controls */}
        <div className="tac-panel xl:col-span-6 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#62d49a] mb-1">
              Your Force ({playerSummary.unitCount} · {playerSummary.strength}pt)
            </div>
            <div className="flex items-center gap-1">
              {FACTION_LIST.map((fid) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => onChangeSetup({ ...setup, playerFaction: fid })}
                  className={`px-2 py-1 text-[11px] font-bold tracking-wide uppercase cursor-pointer whitespace-nowrap ${
                    setup.playerFaction === fid
                      ? 'tac-slot-active text-[#f7f4ea]'
                      : 'tac-slot text-[#adb1a7]'
                  }`}
                >
                  {FACTIONS[fid].id}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleClearSide('playerArmy')}
                className="px-2 py-1 text-[11px] bg-[#2a2f2b] hover:bg-[#383f3a] text-[#b5b8ae] cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#e86458] mb-1">
              Enemy ({enemySummary.unitCount} · {enemySummary.strength}pt)
            </div>
            <div className="flex items-center gap-1">
              {FACTION_LIST.map((fid) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => onChangeSetup({ ...setup, enemyFaction: fid })}
                  className={`px-2 py-1 text-[11px] font-bold tracking-wide uppercase cursor-pointer whitespace-nowrap ${
                    setup.enemyFaction === fid
                      ? 'tac-slot-active text-[#f7f4ea]'
                      : 'tac-slot text-[#adb1a7]'
                  }`}
                >
                  {FACTIONS[fid].id}
                </button>
              ))}
              <button
                type="button"
                onClick={handleMirrorToEnemy}
                className="px-2 py-1 text-[11px] bg-[#2a2f2b] hover:bg-[#383f3a] text-[#f0c76e] cursor-pointer whitespace-nowrap"
              >
                Mirror
              </button>
              <button
                type="button"
                onClick={() => handleClearSide('enemyArmy')}
                className="px-2 py-1 text-[11px] bg-[#2a2f2b] hover:bg-[#383f3a] text-[#b5b8ae] cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="w-full pt-1.5 border-t border-[#849180]/20 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#f0c76e] mb-1">
                OPFOR Doctrine
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Enemy AI Doctrine">
                {DOCTRINE_OPTIONS.map((d) => {
                  const active = setup.enemyDoctrine === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={d.summary}
                      onClick={() => onChangeSetup({ ...setup, enemyDoctrine: d.id })}
                      className={`px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'tac-slot-active text-[#fef0c7]' : 'tac-slot text-[#adb1a7]'
                      }`}
                    >
                      {d.label.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#7dd3fc] mb-1">
                OPFOR Posture (Force Preservation)
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="OPFOR AI Posture">
                {POSTURE_OPTIONS.map((p) => {
                  const active = (setup.enemyPosture ?? 'adaptive') === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`posture-${p.id}`}
                      title={p.summary}
                      onClick={() => onChangeSetup({ ...setup, enemyPosture: p.id })}
                      className={`px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'tac-slot-active text-[#e0f2fe]' : 'tac-slot text-[#adb1a7]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-w-[230px]">
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.12em] text-[#f0c76e] mb-1">
                <label htmlFor="enemy-reserve-slider">OPFOR Echelon Split</label>
                <span
                  data-testid="enemy-reserve-readout"
                  className="font-mono-num text-[11px] font-semibold text-[#e7e5dd] normal-case tracking-normal"
                >
                  Front {Math.round((1 - (setup.enemyReserveRatio ?? 0.35)) * 100)}% · Res{' '}
                  {Math.round((setup.enemyReserveRatio ?? 0.35) * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="enemy-reserve-slider"
                  data-testid="enemy-reserve-slider"
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={Math.round((setup.enemyReserveRatio ?? 0.35) * 100)}
                  onChange={(e) =>
                    onChangeSetup({
                      ...setup,
                      enemyReserveRatio: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full accent-[#e8a84c] cursor-pointer h-2 bg-[#232924]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
            <div className="min-w-[200px]">
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.12em] text-[#f0c76e] mb-1">
                <label htmlFor="enemy-defense-depth-slider">OPFOR Defense Depth</label>
                <span
                  data-testid="enemy-defense-depth-readout"
                  className="font-mono-num text-[11px] font-semibold text-[#e7e5dd] normal-case tracking-normal"
                >
                  {setup.enemyDefenseDepth ?? 2} tier{(setup.enemyDefenseDepth ?? 2) > 1 ? 's' : ''}
                </span>
              </div>
              <input
                id="enemy-defense-depth-slider"
                data-testid="enemy-defense-depth-slider"
                type="range"
                min={1}
                max={3}
                step={1}
                value={setup.enemyDefenseDepth ?? 2}
                onChange={(e) =>
                  onChangeSetup({
                    ...setup,
                    enemyDefenseDepth: Number(e.target.value) as 1 | 2 | 3,
                  })
                }
                className="w-full accent-[#e8a84c] cursor-pointer h-2 bg-[#232924]"
              />
            </div>
            <div className="min-w-[200px]">
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.12em] text-[#f0c76e] mb-1">
                <label htmlFor="enemy-ca-aggression-slider">OPFOR CA Aggression</label>
                <span
                  data-testid="enemy-ca-aggression-readout"
                  className="font-mono-num text-[11px] font-semibold text-[#e7e5dd] normal-case tracking-normal"
                >
                  {Math.round((setup.enemyCaAggression ?? 0.5) * 100)}%
                </span>
              </div>
              <input
                id="enemy-ca-aggression-slider"
                data-testid="enemy-ca-aggression-slider"
                type="range"
                min={0}
                max={100}
                step={10}
                value={Math.round((setup.enemyCaAggression ?? 0.5) * 100)}
                onChange={(e) =>
                  onChangeSetup({
                    ...setup,
                    enemyCaAggression: Number(e.target.value) / 100,
                  })
                }
                className="w-full accent-[#e8a84c] cursor-pointer h-2 bg-[#232924]"
              />
            </div>
            <div className="min-w-[200px]">
              <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.12em] text-[#f0c76e] mb-1">
                <label htmlFor="enemy-garrison-ratio-slider">OPFOR Garrison Ratio</label>
                <span
                  data-testid="enemy-garrison-ratio-readout"
                  className="font-mono-num text-[11px] font-semibold text-[#e7e5dd] normal-case tracking-normal"
                >
                  {(setup.enemyGarrisonRatio ?? -1) < 0
                    ? 'Doctrine'
                    : `${Math.round((setup.enemyGarrisonRatio ?? 0) * 100)}%`}
                </span>
              </div>
              <input
                id="enemy-garrison-ratio-slider"
                data-testid="enemy-garrison-ratio-slider"
                type="range"
                min={-5}
                max={90}
                step={5}
                value={
                  (setup.enemyGarrisonRatio ?? -1) < 0
                    ? -5
                    : Math.round((setup.enemyGarrisonRatio ?? 0) * 100)
                }
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onChangeSetup({
                    ...setup,
                    enemyGarrisonRatio: val < 0 ? -1 : val / 100,
                  });
                }}
                className="w-full accent-[#e8a84c] cursor-pointer h-2 bg-[#232924]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Category Filter + Support Assets / Saved Presets Toggles */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Unit Categories">
          {(
            [
              { id: 'all', label: `All Units (${SANDBOX_CATALOG.length})` },
              { id: 'infantry', label: 'Infantry, Specialists & Snipers' },
              { id: 'heavy_weapons', label: 'Heavy Weapons' },
              { id: 'vehicles', label: 'Armor, Transports & Logistics' },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeDrawer === 'roster' && categoryFilter === cat.id}
              onClick={() => {
                setActiveDrawer('roster');
                setCategoryFilter(cat.id);
              }}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                activeDrawer === 'roster' && categoryFilter === cat.id
                  ? 'bg-[#c84b31] text-[#fdfbf7]'
                  : 'tac-slot text-[#b8bbb1]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="assets-drawer-btn"
            onClick={() => setActiveDrawer(activeDrawer === 'assets' ? 'roster' : 'assets')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              activeDrawer === 'assets' ? 'bg-[#3b82f6] text-[#fdfbf7]' : 'tac-slot text-[#d5d8cf]'
            }`}
          >
            {activeDrawer === 'assets' ? 'Back to Roster' : 'Drones, Artillery & Fortify'}
          </button>
          <button
            type="button"
            data-testid="saved-presets-tab"
            onClick={() => setActiveDrawer(activeDrawer === 'presets' ? 'roster' : 'presets')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
              activeDrawer === 'presets'
                ? 'bg-[#d97706] text-[#fdfbf7]'
                : 'tac-slot text-[#f0c76e]'
            }`}
          >
            Saved Presets ({savedPresets.length})
          </button>
        </div>
      </div>

      {/* Scrollable Main Roster, Assets, or Saved Presets Drawer */}
      <div className="mt-2 flex-1 min-h-0 overflow-y-auto pr-1">
        {activeDrawer === 'roster' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {filteredCatalog.map((entry) => {
              const pCount = setup.playerArmy[entry.id] || 0;
              const eCount = setup.enemyArmy[entry.id] || 0;
              const factionColor =
                entry.factionTag === 'west'
                  ? 'text-[#60a5fa]'
                  : entry.factionTag === 'east'
                    ? 'text-[#f87171]'
                    : entry.factionTag === 'rebels'
                      ? 'text-[#f0c76e]'
                      : '';
              return (
                <div
                  key={entry.id}
                  className="tac-panel px-3 py-2 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 tac-slot flex items-center justify-center shrink-0">
                      <TacticalIcon name={entry.icon} className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-base font-bold text-[#f0eee5] tracking-wide truncate">
                          {entry.label}
                        </span>
                        {entry.factionTag && (
                          <span
                            className={`font-mono text-[10px] font-bold tracking-wider uppercase shrink-0 ${factionColor}`}
                          >
                            {entry.factionTag}
                          </span>
                        )}
                        <span className="font-mono-num text-[10px] text-[#969c92] shrink-0">
                          {entry.strength}pt
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9ea399] truncate">{entry.role}</div>
                    </div>
                  </div>

                  {/* Friendly vs Enemy Steppers */}
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="flex flex-col items-center">
                      <span className="text-[9px] uppercase tracking-wider text-[#62d49a]">You</span>
                      <div className="flex items-center gap-1 mt-0.5">
                        <button
                          type="button"
                          aria-label={`Remove friendly ${entry.label}`}
                          onClick={() => updateArmyUnit('playerArmy', entry.id, -1)}
                          className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                        >
                          -
                        </button>
                        <span className="font-mono-num w-5 text-center text-xs font-bold text-[#62d49a]">
                          {pCount}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add friendly ${entry.label}`}
                          onClick={() => updateArmyUnit('playerArmy', entry.id, 1)}
                          className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="w-px h-7 bg-[#849180]/25" />

                    <div className="flex flex-col items-center">
                      <span className="text-[9px] uppercase tracking-wider text-[#e86458]">
                        Enemy
                      </span>
                      <div className="flex items-center gap-1 mt-0.5">
                        <button
                          type="button"
                          aria-label={`Remove enemy ${entry.label}`}
                          onClick={() => updateArmyUnit('enemyArmy', entry.id, -1)}
                          className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                        >
                          -
                        </button>
                        <span className="font-mono-num w-5 text-center text-xs font-bold text-[#e86458]">
                          {eCount}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add enemy ${entry.label}`}
                          onClick={() => updateArmyUnit('enemyArmy', entry.id, 1)}
                          className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeDrawer === 'assets' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            {/* Asymmetric Drones & Artillery Pools (You vs OPFOR) */}
            <div className="tac-panel xl:col-span-7 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div>
                  <div className="font-display text-lg font-bold tracking-wider uppercase text-[#f0eee5] leading-none">
                    Drones & Artillery Pools (You vs OPFOR)
                  </div>
                  <div className="text-[11px] text-[#989d93] mt-0.5">
                    Assign asymmetric drone swarms and off-map fire missions independently per side
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="mirror-support-btn"
                  onClick={handleMirrorSupportToEnemy}
                  className="tac-slot px-2.5 py-1 text-[11px] font-semibold text-[#f0c76e] hover:border-[#f0c76e]/70 cursor-pointer whitespace-nowrap"
                >
                  Mirror You → OPFOR
                </button>
              </div>
              <div className="space-y-1.5">
                {SUPPORT_OPTIONS.map((opt) => {
                  const pCharge = setup.supportCharges[opt.id] ?? 0;
                  const eCharge = setup.enemySupportCharges?.[opt.id] ?? pCharge;
                  return (
                    <div
                      key={opt.id}
                      className="tac-slot px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TacticalIcon name={opt.id} className="w-5 h-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#efede4] truncate">
                              {opt.label}
                            </span>
                            <span className="font-mono text-[9px] uppercase text-[#889186] shrink-0">
                              {opt.category === 'drone' ? 'UAV' : 'ARTY'}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#989d93] truncate">{opt.role}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[#62d49a] mr-0.5">
                            You
                          </span>
                          <button
                            type="button"
                            data-testid={`player-support-dec-${opt.id}`}
                            aria-label={`Decrease friendly ${opt.label} charges`}
                            onClick={() => updateSupportCharge(opt.id, -1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            -
                          </button>
                          <span
                            data-testid={`player-support-val-${opt.id}`}
                            className="font-mono-num w-5 text-center text-xs font-bold text-[#62d49a]"
                          >
                            {pCharge}
                          </span>
                          <button
                            type="button"
                            data-testid={`player-support-inc-${opt.id}`}
                            aria-label={`Increase friendly ${opt.label} charges`}
                            onClick={() => updateSupportCharge(opt.id, 1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            +
                          </button>
                        </div>

                        <div className="w-px h-5 bg-[#849180]/25" />

                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[#e86458] mr-0.5">
                            OPFOR
                          </span>
                          <button
                            type="button"
                            data-testid={`enemy-support-dec-${opt.id}`}
                            aria-label={`Decrease enemy ${opt.label} charges`}
                            onClick={() => updateEnemySupportCharge(opt.id, -1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            -
                          </button>
                          <span
                            data-testid={`enemy-support-val-${opt.id}`}
                            className="font-mono-num w-5 text-center text-xs font-bold text-[#e86458]"
                          >
                            {eCharge}
                          </span>
                          <button
                            type="button"
                            data-testid={`enemy-support-inc-${opt.id}`}
                            aria-label={`Increase enemy ${opt.label} charges`}
                            onClick={() => updateEnemySupportCharge(opt.id, 1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Engineering / Fortification Charges (You vs OPFOR) */}
            <div className="tac-panel xl:col-span-5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div>
                  <div className="font-display text-lg font-bold tracking-wider uppercase text-[#f0eee5] leading-none">
                    Fortification Budget (You vs OPFOR)
                  </div>
                  <div className="text-[11px] text-[#989d93] mt-0.5">
                    OPFOR AI builds NE defenses &amp; road drone nets from its budget · Drawn lines scale by length
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="mirror-fortify-btn"
                  onClick={handleMirrorFortifyToEnemy}
                  className="tac-slot px-2.5 py-1 text-[11px] font-semibold text-[#f0c76e] hover:border-[#f0c76e]/70 cursor-pointer whitespace-nowrap"
                >
                  Mirror You → OPFOR
                </button>
              </div>
              <div className="space-y-1.5">
                {FORTIFY_OPTIONS.map((opt) => {
                  const pFort = setup.fortifyCharges[opt.type] ?? 0;
                  const eFort = setup.enemyFortifyCharges?.[opt.type] ?? pFort;
                  return (
                    <div
                      key={opt.type}
                      className="tac-slot px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TacticalIcon name={opt.type} className="w-5 h-5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#efede4] truncate">
                            {opt.label}
                          </div>
                          <div className="text-[10px] text-[#989d93] truncate">{opt.role}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[#62d49a] mr-0.5">
                            You
                          </span>
                          <button
                            type="button"
                            data-testid={`player-fortify-dec-${opt.type}`}
                            aria-label={`Decrease friendly ${opt.label} charges`}
                            onClick={() => updateFortifyCharge(opt.type, -1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            -
                          </button>
                          <span
                            data-testid={`player-fortify-val-${opt.type}`}
                            className="font-mono-num w-5 text-center text-xs font-bold text-[#62d49a]"
                          >
                            {pFort}
                          </span>
                          <button
                            type="button"
                            data-testid={`player-fortify-inc-${opt.type}`}
                            aria-label={`Increase friendly ${opt.label} charges`}
                            onClick={() => updateFortifyCharge(opt.type, 1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            +
                          </button>
                        </div>

                        <div className="w-px h-5 bg-[#849180]/25" />

                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[#e86458] mr-0.5">
                            OPFOR
                          </span>
                          <button
                            type="button"
                            data-testid={`enemy-fortify-dec-${opt.type}`}
                            aria-label={`Decrease enemy ${opt.label} charges`}
                            onClick={() => updateEnemyFortifyCharge(opt.type, -1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            -
                          </button>
                          <span
                            data-testid={`enemy-fortify-val-${opt.type}`}
                            className="font-mono-num w-5 text-center text-xs font-bold text-[#e86458]"
                          >
                            {eFort}
                          </span>
                          <button
                            type="button"
                            data-testid={`enemy-fortify-inc-${opt.type}`}
                            aria-label={`Increase enemy ${opt.label} charges`}
                            onClick={() => updateEnemyFortifyCharge(opt.type, 1)}
                            className="tac-slot w-6 h-6 text-xs font-bold text-[#e7e5dd] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeDrawer === 'presets' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* LocalStorage Saved Presets */}
            <div className="tac-panel p-3 flex flex-col gap-2.5">
              <div className="font-display text-lg font-bold tracking-wider uppercase text-[#f0eee5]">
                Saved Sandbox Armies
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Preset name (e.g. River Mechanized Assault)"
                  className="flex-1 bg-[#141916] border border-[#3a4239] px-2.5 py-1.5 text-xs text-[#f0eee5] placeholder:text-[#7c847a] focus:outline-none focus:border-[#f0c76e]"
                />
                <button
                  type="button"
                  data-testid="save-preset-btn"
                  onClick={handleSaveCustomPreset}
                  className="px-3 py-1.5 bg-[#45a876] hover:bg-[#50bd86] text-[#0c110e] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Save Current
                </button>
              </div>
              {presetFeedback && (
                <div className="text-[11px] font-mono text-[#7cebb4]">{presetFeedback}</div>
              )}
              {savedPresets.length === 0 ? (
                <div className="text-xs text-[#989d93] py-4 text-center border border-dashed border-[#3a4239]">
                  No custom presets saved yet. Configure armies and click Save Current.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {savedPresets.map((p) => {
                    const pStr = computeArmyStrength(p.setup.playerArmy);
                    const eStr = computeArmyStrength(p.setup.enemyArmy);
                    return (
                      <div
                        key={p.id}
                        className="tac-slot px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#f0eee5] truncate">{p.name}</div>
                          <div className="text-[10px] text-[#989d93] font-mono">
                            {SHORT_MAP_NAMES[p.setup.mapId]} · {pStr.unitCount}v{eStr.unitCount} ·{' '}
                            {p.setup.weather} · {p.setup.enemyDoctrine} · {p.setup.enemyPosture ?? 'adaptive'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onChangeSetup(p.setup);
                              setPresetFeedback(`Loaded "${p.name}"`);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold bg-[#223b2e] hover:bg-[#2c4e3c] text-[#7cebb4] cursor-pointer"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomPreset(p.id)}
                            className="px-2 py-1 text-[11px] font-semibold bg-[#3d1f1c] hover:bg-[#542925] text-[#fca5a5] cursor-pointer"
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* JSON Share / Import / Export */}
            <div className="tac-panel p-3 flex flex-col gap-2">
              <div className="font-display text-lg font-bold tracking-wider uppercase text-[#f0eee5]">
                Export / Import Setup JSON
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="tac-slot px-3 py-1.5 text-xs font-semibold text-[#f0c76e] cursor-pointer"
                >
                  Generate JSON
                </button>
                <button
                  type="button"
                  onClick={handleImportJson}
                  className="tac-slot px-3 py-1.5 text-xs font-semibold text-[#7cebb4] cursor-pointer"
                >
                  Apply JSON
                </button>
              </div>
              <textarea
                value={jsonBuffer}
                onChange={(e) => setJsonBuffer(e.target.value)}
                rows={9}
                placeholder="Click Generate JSON to export your army + painted terrain, or paste JSON here and click Apply JSON."
                className="w-full bg-[#121614] border border-[#3a4239] p-2 font-mono text-[10px] text-[#cfd4ca] focus:outline-none focus:border-[#f0c76e]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Launch Bar */}
      <div className="mt-2 tac-panel px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="text-xs text-[#b5b8ae]">
          {canDeploy ? (
            <>
              <span className="text-[#62d49a] font-semibold font-mono-num">
                {playerSummary.unitCount} Friendly
              </span>{' '}
              vs{' '}
              <span className="text-[#e86458] font-semibold font-mono-num">
                {enemySummary.unitCount} Enemy
              </span>{' '}
              · {MAP_THEMES[setup.mapId].name} (6.4km) · {setup.lighting === 'night' ? 'Night Ops' : 'Day'} ·{' '}
              {WEATHER_OPTIONS.find((w) => w.id === setup.weather)?.label ?? 'Clear'} ·{' '}
              {DOCTRINE_OPTIONS.find((d) => d.id === setup.enemyDoctrine)?.label ?? 'Combined Arms'} ·{' '}
              {POSTURE_OPTIONS.find((p) => p.id === (setup.enemyPosture ?? 'adaptive'))?.label ?? 'Adaptive'} ·{' '}
              {Math.round((setup.enemyReserveRatio ?? 0.35) * 100)}% OPFOR Reserve
            </>
          ) : (
            <span className="text-[#fca5a5]">
              Add at least 1 Friendly and 1 Enemy unit to launch the battle.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="paint-battlefield-btn"
            onClick={onOpenMapEditor}
            className="tac-slot px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#f0c76e] hover:border-[#f0c76e]/70 cursor-pointer whitespace-nowrap flex items-center gap-1.5"
          >
            <TacticalIcon name="map_editor" className="w-4 h-4" />
            Paint Battlefield{hasCustomTerrain ? ' (Edited)' : ''}
          </button>
          <button
            type="button"
            disabled={!canDeploy}
            onClick={onQuickStartBattle}
            className="tac-slot px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#d9dcd3] hover:text-[#f7f4ea] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Skip Deployment
          </button>
          <button
            type="button"
            disabled={!canDeploy}
            onClick={onProceedToDeployment}
            className="px-6 py-2 bg-[#c84b31] hover:bg-[#dc563b] disabled:opacity-40 text-[#fdfbf7] font-display text-lg font-bold tracking-[0.1em] uppercase border border-[#f08b6f]/50 cursor-pointer whitespace-nowrap"
          >
            Proceed to Deployment
          </button>
        </div>
      </div>
    </div>
  );
}
