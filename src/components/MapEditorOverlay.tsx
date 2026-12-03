import React from 'react';
import {
  ALL_BUILDING_STYLES,
  BUILDING_CATEGORIES,
  BUILDING_SPECS,
  getBuildingsByCategory,
} from '../game/buildings';
import type { BuildingCategory, BuildingStyle, MapEditorBrush } from '../game/types';
import { TacticalIcon, type TacticalIconName } from './TacticalIcons';

interface MapEditorOverlayProps {
  mapName: string;
  activeBrush: MapEditorBrush;
  activeBuildingStyle: BuildingStyle;
  customCount: number;
  polylineVertexCount?: number;
  onSelectBrush: (brush: MapEditorBrush) => void;
  onSelectBuildingStyle: (style: BuildingStyle) => void;
  onResetTerrain: () => void;
  onBackToSetup: () => void;
  onStartDeploy: () => void;
}

const BRUSHES: Array<{
  id: MapEditorBrush;
  label: string;
  hotkey: string;
  icon?: TacticalIconName;
}> = [
  { id: 'trench', label: 'Trench', hotkey: '1', icon: 'trench' },
  { id: 'dugout', label: 'Dugout', hotkey: '2', icon: 'dugout' },
  { id: 'pillbox', label: 'Pillbox', hotkey: '3', icon: 'pillbox' },
  { id: 'sandbag', label: 'Sandbag', hotkey: '4', icon: 'sandbag' },
  { id: 'barbed_wire', label: 'Wire', hotkey: '5', icon: 'barbed_wire' },
  { id: 'dragons_teeth', label: 'Teeth', hotkey: '6', icon: 'dragons_teeth' },
  { id: 'drone_net', label: 'Net', hotkey: 'N', icon: 'drone_net' },
  { id: 'building', label: 'Building', hotkey: '7', icon: 'home' },
  { id: 'rock_ridge', label: 'Rock', hotkey: 'G' },
  { id: 'marsh', label: 'Marsh', hotkey: 'M' },
  { id: 'tree', label: 'Trees', hotkey: '8' },
  { id: 'at_mine', label: 'AT Mine', hotkey: '9', icon: 'at_mine' },
  { id: 'ap_mine', label: 'AP Mine', hotkey: '0', icon: 'ap_mine' },
  { id: 'player_hq', label: 'Player HQ', hotkey: 'P' },
  { id: 'enemy_hq', label: 'OPFOR HQ', hotkey: 'O' },
  { id: 'erase', label: 'Erase', hotkey: 'X' },
];

const POLYLINE_BRUSHES = new Set<MapEditorBrush>([
  'trench',
  'sandbag',
  'barbed_wire',
  'dragons_teeth',
  'drone_net',
]);

export function MapEditorOverlay({
  mapName,
  activeBrush,
  activeBuildingStyle,
  customCount,
  polylineVertexCount = 0,
  onSelectBrush,
  onSelectBuildingStyle,
  onResetTerrain,
  onBackToSetup,
  onStartDeploy,
}: MapEditorOverlayProps) {
  const isPolyline = POLYLINE_BRUSHES.has(activeBrush);
  const isRotatable =
    activeBrush === 'dugout' || activeBrush === 'pillbox' || activeBrush === 'rock_ridge';
  const activeSpec = BUILDING_SPECS[activeBuildingStyle];
  const activeCategory: BuildingCategory = activeSpec.category;
  const categoryStyles = getBuildingsByCategory(activeCategory);

  const hintText =
    activeBrush === 'player_hq'
      ? 'LMB on dry land to relocate Player HQ & starting staging zone · Min 1.4km from OPFOR HQ · WASD / MMB pan'
      : activeBrush === 'enemy_hq'
        ? 'LMB on dry land to relocate OPFOR HQ & defense plan anchor · Min 1.4km from Player HQ · WASD / MMB pan'
        : isPolyline
          ? polylineVertexCount > 0
            ? `Drawing ${activeBrush.replace('_', ' ')} (${polylineVertexCount} pts) · Click next corner · Double-click / Enter to build · Backspace undo · RMB cancel`
            : `Click-drag a line OR click multi-point corners to draw ${activeBrush.replace('_', ' ')} · Endpoints auto-snap · ${customCount} features`
          : activeBrush === 'building'
            ? `LMB to place ${activeSpec.label} · Q/E cycle ${ALL_BUILDING_STYLES.length} building styles · ${activeSpec.tacticalNote}`
            : isRotatable
              ? `LMB to place ${activeBrush.replace('_', ' ')} · Press R or Shift+Wheel to rotate · WASD / MMB pan · ${customCount} features`
              : `LMB click/drag to place ${activeBrush.replace('_', ' ')} · WASD / MMB pan · Scroll zoom · ${customCount} features on map`;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 select-none">
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-3">
        <div className="pointer-events-auto border border-[#3a4239] bg-[#101412]/95 px-3.5 py-2 shadow-xl">
          <div className="flex items-center gap-2.5">
            <TacticalIcon name="map_editor" className="w-4 h-4 text-[#f0c76e]" />
            <span className="font-display text-lg font-bold tracking-[0.14em] uppercase text-[#ede8dc]">
              BATTLEFIELD TERRAIN PAINTER
            </span>
            <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#9eb09b]">
              · {mapName}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#a7b0a5]">{hintText}</p>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onResetTerrain}
            className="border border-[#4c3932] bg-[#1a1412]/95 px-3 py-2 font-display text-xs font-bold tracking-[0.12em] uppercase text-[#f0a594] hover:border-[#d94d42] transition cursor-pointer whitespace-nowrap"
          >
            Reset Base Map
          </button>
          <button
            type="button"
            onClick={onBackToSetup}
            className="border border-[#3a4239] bg-[#141916]/95 px-3 py-2 font-display text-xs font-bold tracking-[0.12em] uppercase text-[#d8d3c5] hover:border-[#6a7667] transition cursor-pointer whitespace-nowrap"
          >
            Back to Forces
          </button>
          <button
            type="button"
            onClick={onStartDeploy}
            className="border border-[#49b882] bg-[#183828] px-4 py-2 font-display text-sm font-bold tracking-[0.14em] uppercase text-[#e6f7ee] hover:bg-[#1f4934] transition cursor-pointer whitespace-nowrap"
          >
            Deploy Forces →
          </button>
        </div>
      </div>

      {/* Bottom Brush Dock + Categorized Building Picker */}
      <div className="flex flex-col items-center gap-1.5">
        {activeBrush === 'building' && (
          <div
            data-testid="building-style-picker"
            className="pointer-events-auto border border-[#3a4239] bg-[#101412]/95 px-2.5 py-2 shadow-2xl max-w-[96vw]"
          >
            {/* Category Tabs + Active Tactical Readout */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#293029] pb-1.5 mb-1.5">
              <div className="flex flex-wrap items-center gap-1">
                {BUILDING_CATEGORIES.map((cat) => {
                  const isCatActive = cat.id === activeCategory;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`building-cat-${cat.id}`}
                      onClick={() => {
                        const first = getBuildingsByCategory(cat.id)[0];
                        if (first) onSelectBuildingStyle(first.style);
                      }}
                      className={`px-2 py-0.5 font-display text-[11px] font-bold tracking-[0.1em] uppercase border transition cursor-pointer whitespace-nowrap ${
                        isCatActive
                          ? 'border-[#f0c76e] bg-[#2a2416] text-[#fef0c7]'
                          : 'border-transparent text-[#8c968b] hover:text-[#d6ddd4]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#9eb09b]">
                <span className="text-[#f0c76e] font-semibold uppercase">{activeSpec.label}</span>
                <span>· {Math.round(activeSpec.protection * 100)}% cover</span>
                <span>· {activeSpec.tacticalNote}</span>
                <span className="text-[#788378]">[Q/E]</span>
              </div>
            </div>

            {/* Building Styles inside Selected Category */}
            <div className="flex flex-wrap items-center gap-1">
              {categoryStyles.map((spec) => {
                const selected = spec.style === activeBuildingStyle;
                return (
                  <button
                    key={spec.style}
                    type="button"
                    data-testid={`building-style-${spec.style}`}
                    onClick={() => onSelectBuildingStyle(spec.style)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 border text-left transition cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'border-[#5cd69a] bg-[#162d22] text-[#e6f7ee]'
                        : 'border-[#2c332d] bg-[#161b18] text-[#b4bcb1] hover:border-[#525e50]'
                    }`}
                  >
                    <span className="font-display text-xs font-bold tracking-[0.06em] uppercase">
                      {spec.label}
                    </span>
                    <span className="font-mono text-[9px] text-[#8d9a8b] tabular-nums">
                      {spec.capacity}p
                    </span>
                    {spec.visionBonus ? (
                      <span className="font-mono text-[9px] text-[#fde68a]">
                        +{Math.round(spec.visionBonus * 100)}%v
                      </span>
                    ) : null}
                    {spec.healAura ? (
                      <span className="font-mono text-[9px] text-[#f87171]">+MED</span>
                    ) : null}
                    {spec.volatileFuel ? (
                      <span className="font-mono text-[9px] text-[#fb923c]">FUEL</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 border border-[#3a4239] bg-[#101412]/95 p-1.5 shadow-2xl">
          {BRUSHES.map((b) => {
            const active = activeBrush === b.id;
            return (
              <button
                key={b.id}
                type="button"
                data-testid={`editor-brush-${b.id}`}
                onClick={() => onSelectBrush(b.id)}
                className={`relative flex items-center gap-1.5 px-2 py-1.5 border transition cursor-pointer whitespace-nowrap ${
                  active
                    ? b.id === 'erase'
                      ? 'border-[#ef4444] bg-[#361816] text-[#fecaca]'
                      : 'border-[#f0c76e] bg-[#2a2416] text-[#fef0c7]'
                    : 'border-[#2c332d] bg-[#161b18] text-[#b4bcb1] hover:border-[#525e50]'
                }`}
              >
                <span className="font-mono text-[9px] text-[#7c877a]">{b.hotkey}</span>
                {b.icon ? (
                  <TacticalIcon name={b.icon} className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="font-mono text-[10px] font-bold">
                    {b.id === 'tree'
                      ? '▲'
                      : b.id === 'rock_ridge'
                        ? '◆'
                        : b.id === 'marsh'
                          ? '≈'
                          : '✕'}
                  </span>
                )}
                <span className="font-display text-xs font-bold tracking-[0.08em] uppercase">
                  {b.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
