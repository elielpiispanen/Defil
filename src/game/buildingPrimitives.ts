import { buildingOffsetToScreen, type CameraState } from './iso';
import type { BuildingDamageStage } from './types';

let activeOrigin: { x: number; y: number } | null = null;

/**
 * Sets the world anchor (c.x, c.y) for compound multi-prism isometric buildings
 * so every sub-wing projects cleanly in the building's local 2:1 isometric basis.
 */
export function setBuildingProjectionOrigin(origin: { x: number; y: number } | null): void {
  activeOrigin = origin;
}

export function projectBuildingPoint(
  wx: number,
  wy: number,
  wz: number,
  camera: CameraState,
  vw: number,
  vh: number
) {
  const ox = activeOrigin ? activeOrigin.x : wx;
  const oy = activeOrigin ? activeOrigin.y : wy;
  return buildingOffsetToScreen(ox, oy, wx - ox, wy - oy, wz, camera, vw, vh);
}

export function drawIsoPrism(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseZ: number,
  height: number,
  camera: CameraState,
  vw: number,
  vh: number,
  leftColor: string,
  rightColor: string,
  roofColor: string,
  strokeColor = 'rgba(18, 19, 17, 0.68)'
) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const z = camera.zoom;
  const ox = activeOrigin ? activeOrigin.x : x;
  const oy = activeOrigin ? activeOrigin.y : y;
  const dx = x - ox;
  const dy = y - oy;
  const b1 = buildingOffsetToScreen(ox, oy, dx - hw, dy - hh, baseZ, camera, vw, vh);
  const b2 = buildingOffsetToScreen(ox, oy, dx + hw, dy - hh, baseZ, camera, vw, vh);
  const b3 = buildingOffsetToScreen(ox, oy, dx + hw, dy + hh, baseZ, camera, vw, vh);
  const b4 = buildingOffsetToScreen(ox, oy, dx - hw, dy + hh, baseZ, camera, vw, vh);
  const hPx = height * z;

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(0.8, 1.05 * z);

  // Left sunlit wall (c4 -> c3)
  ctx.fillStyle = leftColor;
  ctx.beginPath();
  ctx.moveTo(b4.x, b4.y);
  ctx.lineTo(b3.x, b3.y);
  ctx.lineTo(b3.x, b3.y - hPx);
  ctx.lineTo(b4.x, b4.y - hPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right shaded wall (c3 -> c2)
  ctx.fillStyle = rightColor;
  ctx.beginPath();
  ctx.moveTo(b3.x, b3.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b2.x, b2.y - hPx);
  ctx.lineTo(b3.x, b3.y - hPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Roof deck
  ctx.fillStyle = roofColor;
  ctx.beginPath();
  ctx.moveTo(b1.x, b1.y - hPx);
  ctx.lineTo(b2.x, b2.y - hPx);
  ctx.lineTo(b3.x, b3.y - hPx);
  ctx.lineTo(b4.x, b4.y - hPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  return { b1, b2, b3, b4, hPx };
}

export function drawPitchedRoof(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  wallHeight: number,
  ridgeHeight: number,
  camera: CameraState,
  vw: number,
  vh: number,
  sunlitSlope: string,
  shadedSlope: string,
  gableColor: string
) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const z = camera.zoom;
  const hPx = wallHeight * z;
  const rPx = (wallHeight + ridgeHeight) * z;
  const ox = activeOrigin ? activeOrigin.x : x;
  const oy = activeOrigin ? activeOrigin.y : y;
  const dx = x - ox;
  const dy = y - oy;

  const c1 = buildingOffsetToScreen(ox, oy, dx - hw, dy - hh, 0, camera, vw, vh);
  const c2 = buildingOffsetToScreen(ox, oy, dx + hw, dy - hh, 0, camera, vw, vh);
  const c3 = buildingOffsetToScreen(ox, oy, dx + hw, dy + hh, 0, camera, vw, vh);
  const c4 = buildingOffsetToScreen(ox, oy, dx - hw, dy + hh, 0, camera, vw, vh);
  const ridgeA = buildingOffsetToScreen(ox, oy, dx - hw, dy, 0, camera, vw, vh);
  const ridgeB = buildingOffsetToScreen(ox, oy, dx + hw, dy, 0, camera, vw, vh);

  ctx.strokeStyle = 'rgba(20, 18, 16, 0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);

  // Back slope (c1 -> c2 -> ridgeB -> ridgeA)
  ctx.fillStyle = shadedSlope;
  ctx.beginPath();
  ctx.moveTo(c1.x, c1.y - hPx);
  ctx.lineTo(c2.x, c2.y - hPx);
  ctx.lineTo(ridgeB.x, ridgeB.y - rPx);
  ctx.lineTo(ridgeA.x, ridgeA.y - rPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front sunlit slope (c4 -> c3 -> ridgeB -> ridgeA)
  ctx.fillStyle = sunlitSlope;
  ctx.beginPath();
  ctx.moveTo(c4.x, c4.y - hPx);
  ctx.lineTo(c3.x, c3.y - hPx);
  ctx.lineTo(ridgeB.x, ridgeB.y - rPx);
  ctx.lineTo(ridgeA.x, ridgeA.y - rPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right triangular gable end (c3 -> c2 -> ridgeB)
  ctx.fillStyle = gableColor;
  ctx.beginPath();
  ctx.moveTo(c3.x, c3.y - hPx);
  ctx.lineTo(c2.x, c2.y - hPx);
  ctx.lineTo(ridgeB.x, ridgeB.y - rPx);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function drawWallWindows(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number },
  wallHPx: number,
  floors: number,
  cols: number,
  z: number,
  flash: boolean,
  stage: BuildingDamageStage,
  tint = '#1b2024'
) {
  if (z < 0.34) return;
  const rows = Math.max(1, floors);
  const wlen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  for (let r = 0; r < rows; r++) {
    const vFrac = (r + 0.52) / rows;
    for (let col = 0; col < cols; col++) {
      if (stage === 'gutted' && (r + col) % 2 === 0) continue;
      const uFrac = (col + 0.5) / cols;
      const wx = a.x + (b.x - a.x) * uFrac;
      const wy = a.y + (b.y - a.y) * uFrac - wallHPx * vFrac;
      const ww = Math.max(2, 4.4 * z);
      const wh = Math.max(2.2, 5.2 * z);
      const hw = ww * 0.5;
      const ux = ((b.x - a.x) / wlen) * hw;
      const uy = ((b.y - a.y) / wlen) * hw;
      ctx.fillStyle = flash && r === 0 && col === Math.floor(cols / 2) ? '#fde047' : tint;
      ctx.beginPath();
      ctx.moveTo(wx - ux, wy - uy - wh * 0.5);
      ctx.lineTo(wx + ux, wy + uy - wh * 0.5);
      ctx.lineTo(wx + ux, wy + uy + wh * 0.5);
      ctx.lineTo(wx - ux, wy - uy + wh * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }
}

export function drawCylinderTower(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  height: number,
  z: number,
  bodyColor: string,
  shadeColor: string,
  capColor: string
) {
  const rx = radius * z;
  const ry = radius * 0.52 * z;
  const hPx = height * z;

  // Cast shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx + hPx * 0.25, cy + ry * 0.4, rx * 1.05, ry * 0.85, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Cylinder body gradient
  const grad = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
  grad.addColorStop(0, bodyColor);
  grad.addColorStop(0.55, bodyColor);
  grad.addColorStop(1, shadeColor);
  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(18, 19, 17, 0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, cy - hPx);
  ctx.ellipse(cx, cy - hPx, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Top cap ellipse
  ctx.fillStyle = capColor;
  ctx.beginPath();
  ctx.ellipse(cx, cy - hPx, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
