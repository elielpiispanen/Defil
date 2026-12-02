import React from 'react';
import { FACTIONS, SCENARIO_PRESETS } from '../game/factions';
import { MAP_THEMES } from '../game/maps';
import type { FactionId, LightingMode, MapId, SandboxSetup } from '../game/types';
import { DefiladeEmblem } from './TacticalIcons';

interface TitleScreenProps {
  setup: SandboxSetup;
  onSelectFaction: (f: FactionId) => void;
  onSelectMap: (m: MapId) => void;
  onSelectLighting: (l: LightingMode) => void;
  onOpenArmySetup: () => void;
  onQuickDeploy: () => void;
}

const FACTION_LIST: FactionId[] = ['west', 'east', 'rebels'];
const MAP_LIST: MapId[] = [
  'eastern_trenches',
  'urban_crossroads',
  'desert_ridge',
  'river_crossing',
  'rail_yard',
];

export function TitleScreen({
  setup,
  onSelectFaction,
  onSelectMap,
  onSelectLighting,
  onOpenArmySetup,
  onQuickDeploy,
}: TitleScreenProps) {
  const activeFaction = FACTIONS[setup.playerFaction];
  const activeMap = MAP_THEMES[setup.mapId];
  const defaultPreset = SCENARIO_PRESETS[0];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none">
      {/* Left-third negative-space contrast scrim over live isometric skirmish */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(95deg, rgba(12,15,13,0.94) 0%, rgba(12,15,13,0.8) 38%, rgba(12,15,13,0.22) 70%, rgba(12,15,13,0.08) 100%)',
        }}
      />

      {/* Main Left-Aligned Tactical Briefing & Deploy Lockup */}
      <div className="relative z-10 flex-1 flex items-center px-8 sm:px-14 pt-6 pb-4">
        <div className="w-full max-w-[460px] pointer-events-auto">
          <DefiladeEmblem className="w-[320px] sm:w-[380px] h-auto mb-3" />

          <p className="text-[14px] leading-relaxed text-[#d4d1c7] max-w-[44ch] mb-5 hud-text-stroke">
            Fixed-force 6.4km modern tactical RTS sandbox. Compose custom armies, set OPFOR
            frontline/reserve echelons, move infantry via road transports, and command across
            tactical and NATO strategic zoom.
          </p>

          {/* Command Faction Selector */}
          <div className="mb-4">
            <div className="text-[11px] font-semibold tracking-[0.14em] text-[#a7a99f] uppercase mb-1.5">
              Command Faction
            </div>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Select Faction">
              {FACTION_LIST.map((fid) => {
                const f = FACTIONS[fid];
                const isSelected = fid === setup.playerFaction;
                return (
                  <button
                    key={fid}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onSelectFaction(fid)}
                    className={`px-3 py-2 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e8a84c] ${
                      isSelected ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b9bbb1]'
                    }`}
                  >
                    <div className="font-display text-base font-bold tracking-wider leading-tight whitespace-nowrap">
                      {fid.toUpperCase()}
                    </div>
                    <div className="text-[11px] text-[#9fa399] truncate mt-0.5">{f.doctrine}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#b5b4aa] mt-1.5 leading-snug">{activeFaction.summary}</p>
          </div>

          {/* Theater & Lighting Selector */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold tracking-[0.14em] text-[#a7a99f] uppercase">
                Combat Theater
              </span>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Operations Lighting">
                {(['day', 'night'] as LightingMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={setup.lighting === mode}
                    onClick={() => onSelectLighting(mode)}
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider cursor-pointer ${
                      setup.lighting === mode
                        ? 'bg-[#e8a84c] text-[#111512]'
                        : 'bg-[#222824] text-[#aeb3a8] hover:text-[#efede4]'
                    }`}
                  >
                    {mode === 'day' ? 'Day Ops' : 'Night Ops'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Select Theater">
              {MAP_LIST.map((mid) => {
                const m = MAP_THEMES[mid];
                const isSelected = mid === setup.mapId;
                return (
                  <button
                    key={mid}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onSelectMap(mid)}
                    className={`px-2 py-2 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e8a84c] ${
                      isSelected ? 'tac-slot-active text-[#f7f4ea]' : 'tac-slot text-[#b9bbb1]'
                    }`}
                  >
                    <div className="font-display text-[13px] font-bold tracking-wide leading-tight whitespace-nowrap truncate">
                      {m.name.split(' ')[0]}
                    </div>
                    <div className="text-[9px] text-[#9a9e95] truncate">
                      {m.name.split(' ')[1] || 'Theater'}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#a9aba1] mt-1.5">
              {activeMap.subtitle} · Default force: {defaultPreset.name}
            </p>
          </div>

          {/* Primary Actions: Configure Forces (Sandbox Builder) + Quick Deploy */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="configure-forces-btn"
              onClick={onOpenArmySetup}
              className="px-7 py-3 bg-[#c84b31] hover:bg-[#da563b] active:bg-[#b23f27] text-[#fdfbf7] font-display text-2xl font-bold tracking-[0.1em] uppercase border border-[#f08b6f]/50 shadow-[0_6px_24px_rgba(200,75,49,0.42)] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c77e]"
            >
              Configure Forces
            </button>
            <button
              type="button"
              data-start="true"
              onClick={onQuickDeploy}
              className="px-5 py-3 tac-slot hover:border-[#62d49a]/70 text-[#e7e5dd] font-display text-xl font-bold tracking-[0.08em] uppercase transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#62d49a]"
            >
              Quick Deploy
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Safe-Margin Single Flat Control Hint */}
      <div className="relative z-10 px-8 sm:px-14 pb-5 pt-2">
        <p className="text-xs text-[#b8b7ad]/85 tracking-wide hud-text-stroke truncate">
          LMB Box Select · RMB-Drag Formation · Shift+RMB Waypoints · Tab Strategic View · Space Tactical Pause · V LoS & Range · 1-5 Drones · Esc Menu
        </p>
      </div>
    </div>
  );
}
