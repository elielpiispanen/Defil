import type { Vec2 } from './types';

// Classic 2:1 isometric projection constants
export const ISO_TILE_W = 64;
export const ISO_TILE_H = 32;
export const ISO_SCALE_X = 0.86;
export const ISO_SCALE_Y = 0.43;

export interface CameraState {
  x: number; // World-space iso-projected center X
  y: number; // World-space iso-projected center Y
  zoom: number;
  shakeX: number;
  shakeY: number;
  trauma: number;
}

/**
 * Project 2D world coordinates (x, y) into isometric plane coordinates (ix, iy).
 * World (0,0) is top corner; +X goes south-east, +Y goes south-west.
 */
export function worldToIso(wx: number, wy: number): Vec2 {
  return {
    x: (wx - wy) * ISO_SCALE_X,
    y: (wx + wy) * ISO_SCALE_Y,
  };
}

/**
 * Invert isometric plane coordinates (ix, iy) back to 2D world coordinates (wx, wy).
 */
export function isoToWorld(ix: number, iy: number): Vec2 {
  const a = ix / ISO_SCALE_X; // wx - wy
  const b = iy / ISO_SCALE_Y; // wx + wy
  return {
    x: (a + b) * 0.5,
    y: (b - a) * 0.5,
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
