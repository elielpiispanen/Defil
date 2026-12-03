import { createDefaultCharges, createEmptyArmy } from './factions';
import type { SandboxSetup, SandboxUnitEntryId, SavedSandboxPreset } from './types';

const STORAGE_KEY = 'defilade_saved_presets_v1';

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted sandbox storage errors
  }
  return null;
}

function normalizeArmyCounts(rawArmy?: Partial<Record<SandboxUnitEntryId, number>>) {
  const army = { ...createEmptyArmy(), ...(rawArmy ?? {}) };
  if ((army.rifle_squad || 0) > 0) {
    army.ifv_squad = (army.ifv_squad || 0) + army.rifle_squad;
    army.rifle_squad = 0;
  }
  return army;
}

export function normalizeSandboxSetup(raw: Partial<SandboxSetup>): SandboxSetup {
  const defaults = createDefaultCharges();
  const rawReserve = typeof raw.enemyReserveRatio === 'number' ? raw.enemyReserveRatio : 0.35;
  const enemyReserveRatio = Math.max(0, Math.min(0.6, Math.round(rawReserve * 20) / 20));
  const rawDepth = typeof raw.enemyDefenseDepth === 'number' ? Math.round(raw.enemyDefenseDepth) : 2;
  const enemyDefenseDepth = Math.max(1, Math.min(3, rawDepth)) as 1 | 2 | 3;
  const rawCa = typeof raw.enemyCaAggression === 'number' ? raw.enemyCaAggression : 0.5;
  const enemyCaAggression = Math.max(0, Math.min(1, Math.round(rawCa * 20) / 20));
  const rawGarr = typeof raw.enemyGarrisonRatio === 'number' ? raw.enemyGarrisonRatio : -1;
  const enemyGarrisonRatio =
    rawGarr < 0 ? -1 : Math.max(0, Math.min(0.9, Math.round(rawGarr * 20) / 20));
  const validLayouts = new Set([
    'west_east',
    'east_west',
    'south_north',
    'north_south',
    'sw_ne',
    'custom',
  ]);
  const spawnLayout =
    raw.spawnLayout && validLayouts.has(raw.spawnLayout) ? raw.spawnLayout : 'west_east';
  const customPlayerHq =
    raw.customPlayerHq &&
    typeof raw.customPlayerHq.x === 'number' &&
    typeof raw.customPlayerHq.y === 'number'
      ? { x: raw.customPlayerHq.x, y: raw.customPlayerHq.y }
      : undefined;
  const customEnemyHq =
    raw.customEnemyHq &&
    typeof raw.customEnemyHq.x === 'number' &&
    typeof raw.customEnemyHq.y === 'number'
      ? { x: raw.customEnemyHq.x, y: raw.customEnemyHq.y }
      : undefined;
  return {
    mapId: 'donbas_salient',
    spawnLayout,
    customPlayerHq,
    customEnemyHq,
    lighting: raw.lighting ?? 'day',
    weather: raw.weather ?? 'clear',
    enemyDoctrine: raw.enemyDoctrine ?? 'balanced',
    enemyPosture: raw.enemyPosture ?? 'adaptive',
    enemyReserveRatio,
    enemyDefenseDepth,
    enemyCaAggression,
    enemyGarrisonRatio,
    playerFaction: raw.playerFaction ?? 'west',
    enemyFaction: raw.enemyFaction ?? 'east',
    playerArmy: normalizeArmyCounts(raw.playerArmy),
    enemyArmy: normalizeArmyCounts(raw.enemyArmy),
    supportCharges: { ...defaults.supportCharges, ...(raw.supportCharges ?? {}) },
    enemySupportCharges: {
      ...defaults.enemySupportCharges,
      ...(raw.enemySupportCharges ?? raw.supportCharges ?? {}),
    },
    fortifyCharges: { ...defaults.fortifyCharges, ...(raw.fortifyCharges ?? {}) },
    enemyFortifyCharges: {
      ...defaults.enemyFortifyCharges,
      ...(raw.enemyFortifyCharges ?? {}),
    },
    customCovers: raw.customCovers ? raw.customCovers.map((c) => ({ ...c })) : undefined,
    customMines: raw.customMines ? raw.customMines.map((m) => ({ ...m })) : undefined,
    customMarshes: raw.customMarshes ? raw.customMarshes.map((m) => ({ ...m })) : undefined,
  };
}

export function loadSavedPresets(): SavedSandboxPreset[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string' && item.setup)
      .map((item) => ({
        id: item.id,
        name: item.name,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        setup: normalizeSandboxSetup(item.setup),
      }));
  } catch {
    return [];
  }
}

export function saveCustomPreset(name: string, setup: SandboxSetup): SavedSandboxPreset[] {
  const trimmed = name.trim().slice(0, 36) || 'Custom Task Force';
  const existing = loadSavedPresets();
  const entry: SavedSandboxPreset = {
    id: `preset_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: trimmed,
    createdAt: Date.now(),
    setup: normalizeSandboxSetup(setup),
  };
  const next = [entry, ...existing].slice(0, 16);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Quota exceeded; keep in-memory return
    }
  }
  return next;
}

export function deleteCustomPreset(id: string): SavedSandboxPreset[] {
  const next = loadSavedPresets().filter((p) => p.id !== id);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function exportSetupToJson(setup: SandboxSetup): string {
  return JSON.stringify(normalizeSandboxSetup(setup));
}

export function importSetupFromJson(jsonStr: string): SandboxSetup | null {
  try {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeSandboxSetup(parsed as Partial<SandboxSetup>);
  } catch {
    return null;
  }
}
