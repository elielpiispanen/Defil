import type { Vec2 } from './types';

// Screen-aligned square ground projection with gentle 2.5D vertical camera tilt.
// Buildings retain their native 2:1 isometric basis (ISO_BUILD_X / ISO_BUILD_Y)
// anchored at each building's world coordinate so all 75 architectural styles keep
// crisp 3/4 isometric volume while the world edges stay straight N/S/E/W.
export const ISO_TILE_W = 64;
export const ISO_TILE_H = 32;
export const ISO_SCALE_X = 1.0;
export const ISO_SCALE_Y = 0.8;
export const ISO_BUILD_X = 0.86;
export const ISO_BUILD_Y = 0.43;

export interface CameraState {
  x: number; // World-space projected center X
  y: number; // World-space projected center Y
  zoom: number;
  shakeX: number;
  shakeY: number;
  trauma: number;
}

/**
 * Project 2D world coordinates (x, y) into screen-aligned ground plane coordinates (ix, iy).
 * World (0,0) is top-left (NW); +X goes East, +Y goes South.
 */
export function worldToIso(wx: number, wy: number): Vec2 {
  return {
    x: wx * ISO_SCALE_X,
    y: wy * ISO_SCALE_Y,
  };
}

/**
 * Invert ground plane coordinates (ix, iy) back to 2D world coordinates (wx, wy).
 */
export function isoToWorld(ix: number, iy: number): Vec2 {
  return {
    x: ix / ISO_SCALE_X,
    y: iy / ISO_SCALE_Y,
  };
}

/**
 * Project world coordinates (plus optional vertical elevation z) to screen pixel coordinates.
 */
export function worldToScreen(
  wx: number,
  wy: number,
  wz: number,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): Vec2 {
  const iso = worldToIso(wx, wy);
  return {
    x: (iso.x - camera.x) * camera.zoom + viewportW * 0.5 + camera.shakeX,
    y: (iso.y - camera.y - wz) * camera.zoom + viewportH * 0.5 + camera.shakeY,
  };
}

/**
 * Project a building's local 2:1 isometric offset (dx, dy, wz) around a world anchor (originX, originY).
 * Preserves authentic 3/4 isometric architectural geometry on the screen-aligned square battlefield.
 */
export function buildingOffsetToScreen(
  originX: number,
  originY: number,
  dx: number,
  dy: number,
  wz: number,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): Vec2 {
  const anchor = worldToScreen(originX, originY, 0, camera, viewportW, viewportH);
  const z = camera.zoom;
  return {
    x: anchor.x + (dx - dy) * ISO_BUILD_X * z,
    y: anchor.y + ((dx + dy) * ISO_BUILD_Y - wz) * z,
  };
}

/**
 * Project screen pixel coordinates (relative to canvas top-left) back to world ground (z=0).
 */
export function screenToWorld(
  sx: number,
  sy: number,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): Vec2 {
  const ix = (sx - viewportW * 0.5 - camera.shakeX) / camera.zoom + camera.x;
  const iy = (sy - viewportH * 0.5 - camera.shakeY) / camera.zoom + camera.y;
  return isoToWorld(ix, iy);
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function angleLerp(current: number, target: number, t: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

/**
 * Shortest distance and closest point from point P(px, py) to line segment AB.
 */
export function pointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; cx: number; cy: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - ax, py - ay), cx: ax, cy: ay, t: 0 };
  }
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return { dist: Math.hypot(px - cx, py - cy), cx, cy, t };
}
