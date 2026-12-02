import type {
  BuildingCategory,
  BuildingDamageStage,
  BuildingStyle,
  CoverObject,
} from './types';

export interface BuildingArchetypeSpec {
  style: BuildingStyle;
  label: string;
  shortLabel: string;
  category: BuildingCategory;
  sizeTier: 'small' | 'medium' | 'large';
  width: number;
  height: number;
  floors: number;
  hp: number;
  capacity: number;
  protection: number;
  visionBonus?: number;
  rangeBonus?: number;
  healAura?: boolean;
  volatileFuel?: boolean;
  startsDamaged?: boolean;
  tacticalNote: string;
}

export const BUILDING_CATEGORIES: Array<{ id: BuildingCategory; label: string }> = [
  { id: 'residential', label: 'Residential' },
  { id: 'civic', label: 'Civic & Town' },
  { id: 'village', label: 'Village' },
  { id: 'overwatch', label: 'Overwatch' },
  { id: 'industrial', label: 'Industrial' },
  { id: 'ruins', label: 'Ruins' },
];

export const BUILDING_SPECS: Record<BuildingStyle, BuildingArchetypeSpec> = {
  // Residential & Urban
  l_apartment: {
    style: 'l_apartment',
    label: 'L-Shaped Apartment',
    shortLabel: 'L-Apt',
    category: 'residential',
    sizeTier: 'large',
    width: 96,
    height: 76,
    floors: 3,
    hp: 1060,
    capacity: 8,
    protection: 0.78,
    tacticalNote: 'Dual-wing residential block · 8 seats',
  },
  courtyard: {
    style: 'courtyard',
    label: 'Courtyard Tenement',
    shortLabel: 'Courtyard',
    category: 'residential',
    sizeTier: 'large',
    width: 104,
    height: 84,
    floors: 3,
    hp: 1120,
    capacity: 9,
    protection: 0.78,
    tacticalNote: 'Enclosed inner-court compound · 9 seats',
  },
  corner_shop: {
    style: 'corner_shop',
    label: 'Corner Shop',
    shortLabel: 'Shop',
    category: 'residential',
    sizeTier: 'medium',
    width: 66,
    height: 50,
    floors: 2,
    hp: 680,
    capacity: 6,
    protection: 0.74,
    tacticalNote: 'Brick storefront with awning · 6 seats',
  },
  office_block: {
    style: 'office_block',
    label: 'High-Rise Office',
    shortLabel: 'Office',
    category: 'residential',
    sizeTier: 'large',
    width: 86,
    height: 74,
    floors: 4,
    hp: 1240,
    capacity: 10,
    protection: 0.8,
    visionBonus: 0.2,
    tacticalNote: '4-story glass tower · +20% Vision · 10 seats',
  },
  slab_block: {
    style: 'slab_block',
    label: 'Slab Apartment Block',
    shortLabel: 'Slab',
    category: 'residential',
    sizeTier: 'large',
    width: 112,
    height: 54,
    floors: 4,
    hp: 1180,
    capacity: 10,
    protection: 0.78,
    tacticalNote: 'Long prefab slab tower · 10 seats',
  },
  tenement: {
    style: 'tenement',
    label: 'Old Tenement',
    shortLabel: 'Tenement',
    category: 'residential',
    sizeTier: 'medium',
    width: 74,
    height: 58,
    floors: 3,
    hp: 820,
    capacity: 7,
    protection: 0.74,
    tacticalNote: 'Weathered walk-up block · 7 seats',
  },

  // Civic & Town Landmarks
  town_hall: {
    style: 'town_hall',
    label: 'Town Hall',
    shortLabel: 'Town Hall',
    category: 'civic',
    sizeTier: 'large',
    width: 102,
    height: 74,
    floors: 3,
    hp: 1180,
    capacity: 9,
    protection: 0.8,
    visionBonus: 0.15,
    tacticalNote: 'Civic portico & cupola · +15% Vision · 9 seats',
  },
  clinic: {
    style: 'clinic',
    label: 'Field Clinic',
    shortLabel: 'Clinic',
    category: 'civic',
    sizeTier: 'medium',
    width: 84,
    height: 60,
    floors: 2,
    hp: 760,
    capacity: 7,
    protection: 0.74,
    healAura: true,
    tacticalNote: 'Boosts infantry healing & morale recovery · 7 seats',
  },
  school: {
    style: 'school',
    label: 'Brick School',
    shortLabel: 'School',
    category: 'civic',
    sizeTier: 'large',
    width: 104,
    height: 66,
    floors: 2,
    hp: 980,
    capacity: 9,
    protection: 0.76,
    tacticalNote: 'Wide H-wing brick campus · 9 seats',
  },
  gas_station: {
    style: 'gas_station',
    label: 'Gas Station',
    shortLabel: 'Gas Stn',
    category: 'civic',
    sizeTier: 'small',
    width: 78,
    height: 52,
    floors: 1,
    hp: 360,
    capacity: 4,
    protection: 0.62,
    volatileFuel: true,
    tacticalNote: 'Volatile fuel pumps detonate when shelled · 4 seats',
  },
  church: {
    style: 'church',
    label: 'Stone Church',
    shortLabel: 'Church',
    category: 'civic',
    sizeTier: 'medium',
    width: 82,
    height: 54,
    floors: 2,
    hp: 880,
    capacity: 6,
    protection: 0.76,
    visionBonus: 0.25,
    tacticalNote: 'Bell-tower overwatch · +25% Vision · 6 seats',
  },
  mosque: {
    style: 'mosque',
    label: 'Mosque',
    shortLabel: 'Mosque',
    category: 'civic',
    sizeTier: 'medium',
    width: 88,
    height: 62,
    floors: 1,
    hp: 960,
    capacity: 7,
    protection: 0.76,
    visionBonus: 0.18,
    tacticalNote: 'Dome & minaret vantage · +18% Vision · 7 seats',
  },
  police_station: {
    style: 'police_station',
    label: 'Police Station',
    shortLabel: 'Police',
    category: 'civic',
    sizeTier: 'medium',
    width: 78,
    height: 56,
    floors: 2,
    hp: 1020,
    capacity: 6,
    protection: 0.78,
    tacticalNote: 'Reinforced precinct strongpoint · 6 seats',
  },
  bazaar: {
    style: 'bazaar',
    label: 'Covered Bazaar',
    shortLabel: 'Bazaar',
    category: 'civic',
    sizeTier: 'large',
    width: 108,
    height: 72,
    floors: 1,
    hp: 720,
    capacity: 8,
    protection: 0.66,
    tacticalNote: 'Awned market arcades · 8 seats',
  },

  // Rural & Village
  village_house: {
    style: 'village_house',
    label: 'Village House',
    shortLabel: 'House',
    category: 'village',
    sizeTier: 'small',
    width: 52,
    height: 42,
    floors: 1,
    hp: 490,
    capacity: 4,
    protection: 0.7,
    tacticalNote: 'Pitched-roof cottage · 4 seats',
  },
  barn: {
    style: 'barn',
    label: 'Timber Barn',
    shortLabel: 'Barn',
    category: 'village',
    sizeTier: 'medium',
    width: 78,
    height: 54,
    floors: 2,
    hp: 560,
    capacity: 6,
    protection: 0.68,
    tacticalNote: 'Broad gambrel farmstead · 6 seats',
  },
  villa: {
    style: 'villa',
    label: 'Walled Villa',
    shortLabel: 'Villa',
    category: 'village',
    sizeTier: 'small',
    width: 56,
    height: 46,
    floors: 2,
    hp: 560,
    capacity: 5,
    protection: 0.72,
    tacticalNote: 'Compounded family villa · 5 seats',
  },
  granary: {
    style: 'granary',
    label: 'Granary',
    shortLabel: 'Granary',
    category: 'village',
    sizeTier: 'medium',
    width: 70,
    height: 54,
    floors: 2,
    hp: 640,
    capacity: 5,
    protection: 0.7,
    tacticalNote: 'Thick-walled grain store · 5 seats',
  },

  // Overwatch & Vertical
  watchtower: {
    style: 'watchtower',
    label: 'Water Tower',
    shortLabel: 'Tower',
    category: 'overwatch',
    sizeTier: 'small',
    width: 44,
    height: 44,
    floors: 3,
    hp: 420,
    capacity: 3,
    protection: 0.64,
    visionBonus: 0.35,
    rangeBonus: 0.12,
    tacticalNote: 'High vantage · +35% Vision · +12% Range · 3 seats',
  },
  silo: {
    style: 'silo',
    label: 'Grain Silos',
    shortLabel: 'Silos',
    category: 'overwatch',
    sizeTier: 'medium',
    width: 68,
    height: 46,
    floors: 3,
    hp: 760,
    capacity: 4,
    protection: 0.72,
    visionBonus: 0.3,
    rangeBonus: 0.1,
    tacticalNote: 'Twin concrete towers · +30% Vision · +10% Range · 4 seats',
  },
  comms_station: {
    style: 'comms_station',
    label: 'Comms Relay',
    shortLabel: 'Comms',
    category: 'overwatch',
    sizeTier: 'small',
    width: 46,
    height: 46,
    floors: 2,
    hp: 480,
    capacity: 3,
    protection: 0.64,
    visionBonus: 0.28,
    rangeBonus: 0.08,
    tacticalNote: 'Mast & dish relay · +28% Vision · +8% Range · 3 seats',
  },

  // Industrial & Transit
  factory: {
    style: 'factory',
    label: 'Sawtooth Factory',
    shortLabel: 'Factory',
    category: 'industrial',
    sizeTier: 'large',
    width: 108,
    height: 76,
    floors: 2,
    hp: 1260,
    capacity: 9,
    protection: 0.8,
    tacticalNote: 'Heavy steel factory + smokestack · 9 seats',
  },
  hangar: {
    style: 'hangar',
    label: 'Steel Hangar',
    shortLabel: 'Hangar',
    category: 'industrial',
    sizeTier: 'large',
    width: 98,
    height: 68,
    floors: 2,
    hp: 1180,
    capacity: 8,
    protection: 0.78,
    tacticalNote: 'Arched corrugated hangar & gantry · 8 seats',
  },
  warehouse: {
    style: 'warehouse',
    label: 'Freight Warehouse',
    shortLabel: 'Warehouse',
    category: 'industrial',
    sizeTier: 'large',
    width: 112,
    height: 70,
    floors: 1,
    hp: 980,
    capacity: 8,
    protection: 0.74,
    tacticalNote: 'Wide freight depot hall · 8 seats',
  },
  train_station: {
    style: 'train_station',
    label: 'Train Station',
    shortLabel: 'Station',
    category: 'industrial',
    sizeTier: 'large',
    width: 106,
    height: 56,
    floors: 2,
    hp: 940,
    capacity: 7,
    protection: 0.75,
    tacticalNote: 'Platform canopy & waiting hall · 7 seats',
  },

  // Pre-Ruined Shells
  ruin_shell: {
    style: 'ruin_shell',
    label: 'Bombed Shell',
    shortLabel: 'Ruin Shell',
    category: 'ruins',
    sizeTier: 'small',
    width: 58,
    height: 48,
    floors: 1,
    hp: 420,
    capacity: 4,
    protection: 0.62,
    startsDamaged: true,
    tacticalNote: 'Pre-ruined ambush masonry · 4 seats',
  },
  ruin_corner: {
    style: 'ruin_corner',
    label: 'Ruined Corner',
    shortLabel: 'Ruin Corner',
    category: 'ruins',
    sizeTier: 'medium',
    width: 72,
    height: 58,
    floors: 2,
    hp: 520,
    capacity: 5,
    protection: 0.65,
    startsDamaged: true,
    tacticalNote: 'Collapsed L-corner facade · 5 seats',
  },
};

export const ALL_BUILDING_STYLES: BuildingStyle[] = Object.keys(
  BUILDING_SPECS
) as BuildingStyle[];

export function getBuildingsByCategory(category: BuildingCategory): BuildingArchetypeSpec[] {
  return ALL_BUILDING_STYLES.map((s) => BUILDING_SPECS[s]).filter((b) => b.category === category);
}

/**
 * Derive live progressive destruction stage from HP ratio:
 * - intact: > 65% HP
 * - breached: 30%..65% HP (torn roof beams, cracked masonry, -8% cover)
 * - gutted: 1%..29% HP (collapsed upper story, embers, -16% cover, overwatch/clinic disabled)
 * - destroyed: 0% HP (collapsed rubble mound, 42% open infantry cover)
 */
export function getBuildingDamageStage(c: Pick<CoverObject, 'hp' | 'maxHp' | 'destroyed'>): BuildingDamageStage {
  if (c.destroyed || c.hp <= 0) return 'destroyed';
  const frac = c.hp / Math.max(1, c.maxHp);
  if (frac <= 0.29) return 'gutted';
  if (frac <= 0.65) return 'breached';
  return 'intact';
}

/**
 * Returns the live garrison/cover protection value accounting for multi-stage structural damage.
 */
export function getEffectiveBuildingCover(
  c: Pick<CoverObject, 'kind' | 'hp' | 'maxHp' | 'destroyed' | 'protection'>
): number {
  if (c.kind === 'pillbox') return c.destroyed ? 0.42 : 0.88;
  if (c.kind === 'dugout') return c.destroyed ? 0.42 : 0.84;
  const stage = getBuildingDamageStage(c);
  const base = Math.max(0.55, c.protection || 0.74);
  if (stage === 'destroyed') return 0.42;
  if (stage === 'gutted') return Math.max(0.46, base - 0.16);
  if (stage === 'breached') return Math.max(0.52, base - 0.08);
  return base;
}

/**
 * Returns active vision/range/clinic traits — disabled once a building is heavily gutted or destroyed.
 */
export function areBuildingTraitsActive(c: Pick<CoverObject, 'hp' | 'maxHp' | 'destroyed'>): boolean {
  const stage = getBuildingDamageStage(c);
  return stage === 'intact' || stage === 'breached';
}

export function createBuildingCoverSpec(
  style: BuildingStyle,
  x: number,
  y: number,
  overrides?: Partial<Omit<CoverObject, 'id' | 'kind'>>
): Omit<CoverObject, 'id'> {
  const spec = BUILDING_SPECS[style];
  const w = overrides?.width ?? spec.width;
  const h = overrides?.height ?? spec.height;
  return {
    kind: 'building',
    x,
    y,
    radius: Math.max(w, h) * 0.44,
    width: w,
    height: h,
    floors: spec.floors,
    sizeTier: spec.sizeTier,
    buildingStyle: style,
    visionBonus: spec.visionBonus,
    rangeBonus: spec.rangeBonus,
    healAura: spec.healAura,
    volatileFuel: spec.volatileFuel,
    hp: spec.hp,
    maxHp: spec.hp,
    protection: spec.protection,
    directional: true,
    blocksSight: true,
    destroyed: false,
    occupantIds: [],
    occupantCapacity: spec.capacity,
    windowFlash: 0,
    ...overrides,
  };
}
