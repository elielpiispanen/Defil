import { drawArchitecturalBuilding } from './buildingRenderer';
import { ALL_BUILDING_STYLES, BUILDING_SPECS, createBuildingCoverSpec } from './buildings';
import { worldToIso } from './iso';
import type { BuildingStyle, CoverObject } from './types';

export interface AtlasEntry {
  style: BuildingStyle;
  label: string;
  category: string;
  sizeTier: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasLayout {
  cellW: number;
  cellH: number;
  columns: number;
  width: number;
  height: number;
  entries: AtlasEntry[];
}

export interface AtlasRenderResult extends AtlasLayout {
  canvas: HTMLCanvasElement;
}

const ISO_W = 0.86;
const ISO_H = 0.43;
const FLOOR_H = 19;

/**
 * Pure grid layout for the atlas sheet: one padded cell per style, sized from the
 * largest iso-projected footprint so every archetype fits without clipping.
 */
export function computeAtlasLayout(styles: BuildingStyle[]): AtlasLayout {
  let isoW = 0;
  let isoH = 0;
  for (const style of styles) {
    const spec = BUILDING_SPECS[style];
    isoW = Math.max(isoW, (spec.width + spec.height) * ISO_W);
    isoH = Math.max(isoH, (spec.width + spec.height) * ISO_H + spec.floors * FLOOR_H * 1.35 + 56);
  }
  const cellW = Math.ceil(isoW) + 32;
  const cellH = Math.ceil(isoH) + 24;
  const columns = Math.ceil(Math.sqrt(styles.length));
  const rows = Math.ceil(styles.length / columns);
  const entries: AtlasEntry[] = styles.map((style, i) => {
    const spec = BUILDING_SPECS[style];
    return {
      style,
      label: spec.label,
      category: spec.category,
      sizeTier: spec.sizeTier,
      x: (i % columns) * cellW,
      y: Math.floor(i / columns) * cellH,
      w: cellW,
      h: cellH,
    };
  });
  return { cellW, cellH, columns, width: columns * cellW, height: rows * cellH, entries };
}

function atlasStubSim(mapId: string): Parameters<typeof drawArchitecturalBuilding>[1] {
  return {
    mapId,
    elapsedSec: 0,
    fog: { isWorldVisible: () => true },
  } as unknown as Parameters<typeof drawArchitecturalBuilding>[1];
}

function drawBuildingInCell(
  ctx: CanvasRenderingContext2D,
  cover: Omit<CoverObject, 'id'>,
  originX: number,
  originY: number,
  cellW: number,
  cellH: number,
  zoom: number,
  mapId: string
): void {
  ctx.save();
  ctx.translate(originX, originY);
  const iso = worldToIso(cover.x, cover.y);
  drawArchitecturalBuilding(
    ctx,
    atlasStubSim(mapId),
    cover as CoverObject,
    { x: iso.x, y: iso.y, zoom, shakeX: 0, shakeY: 0, trauma: 0 },
    cellW,
    cellH,
    false
  );
  ctx.restore();
}

function createAtlasCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === 'undefined') {
    throw new Error('building atlas rendering requires a browser canvas (document)');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function atlasCover(style: BuildingStyle): Omit<CoverObject, 'id'> {
  return createBuildingCoverSpec(style, 4000 + (style.length % 7) * 13, 4000 + (style.length % 5) * 17);
}

/**
 * Renders every building archetype with the in-game architectural renderer onto a
 * single sprite sheet, laid out by computeAtlasLayout.
 */
export function renderBuildingAtlas(options?: {
  zoom?: number;
  mapId?: string;
  styles?: BuildingStyle[];
}): AtlasRenderResult {
  const zoom = options?.zoom ?? 1;
  const mapId = options?.mapId ?? 'donbas_salient';
  const styles = options?.styles ?? ALL_BUILDING_STYLES;
  const layout = computeAtlasLayout(styles);
  const canvas = createAtlasCanvas(Math.ceil(layout.width * zoom), Math.ceil(layout.height * zoom));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  ctx.scale(zoom, zoom);
  ctx.imageSmoothingEnabled = true;
  for (const entry of layout.entries) {
    const cover = atlasCover(entry.style);
    drawBuildingInCell(ctx, cover, entry.x, entry.y, entry.w, entry.h, zoom, mapId);
  }
  return { ...layout, canvas };
}

/** Renders one building archetype into its own tightly-sized canvas. */
export function renderBuildingSprite(
  style: BuildingStyle,
  options?: { zoom?: number; mapId?: string }
): HTMLCanvasElement {
  const zoom = options?.zoom ?? 1;
  const mapId = options?.mapId ?? 'donbas_salient';
  const layout = computeAtlasLayout([style]);
  const canvas = createAtlasCanvas(Math.ceil(layout.cellW * zoom), Math.ceil(layout.cellH * zoom));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  ctx.scale(zoom, zoom);
  drawBuildingInCell(ctx, atlasCover(style), 0, 0, layout.cellW, layout.cellH, zoom, mapId);
  return canvas;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob returned null'))),
      'image/png'
    );
  });
}

/**
 * Downloads the full atlas sheet as `buildings_atlas.png` plus a
 * `buildings_atlas.json` manifest (style, label, category, cell rect per entry).
 */
export async function downloadBuildingAtlas(options?: {
  zoom?: number;
  mapId?: string;
}): Promise<void> {
  const result = renderBuildingAtlas(options);
  const manifest = {
    sheet: 'buildings_atlas.png',
    zoom: options?.zoom ?? 1,
    mapId: options?.mapId ?? 'donbas_salient',
    cellW: result.cellW,
    cellH: result.cellH,
    columns: result.columns,
    width: Math.ceil(result.width * (options?.zoom ?? 1)),
    height: Math.ceil(result.height * (options?.zoom ?? 1)),
    entries: result.entries.map((e) => ({
      style: e.style,
      label: e.label,
      category: e.category,
      sizeTier: e.sizeTier,
      x: Math.ceil(e.x * (options?.zoom ?? 1)),
      y: Math.ceil(e.y * (options?.zoom ?? 1)),
      w: Math.ceil(e.w * (options?.zoom ?? 1)),
      h: Math.ceil(e.h * (options?.zoom ?? 1)),
    })),
  };
  downloadBlob(
    new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
    'buildings_atlas.json'
  );
  downloadBlob(await canvasToPngBlob(result.canvas), 'buildings_atlas.png');
}
