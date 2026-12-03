import { getBuildingDamageStage } from './buildings';
import { worldToScreen, type CameraState } from './iso';
import type { DefiladeSim } from './simulation';
import type { BuildingDamageStage, CoverObject } from './types';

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
  const b1 = worldToScreen(x - hw, y - hh, baseZ, camera, vw, vh);
  const b2 = worldToScreen(x + hw, y - hh, baseZ, camera, vw, vh);
  const b3 = worldToScreen(x + hw, y + hh, baseZ, camera, vw, vh);
  const b4 = worldToScreen(x - hw, y + hh, baseZ, camera, vw, vh);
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

  const c1 = worldToScreen(x - hw, y - hh, 0, camera, vw, vh);
  const c2 = worldToScreen(x + hw, y - hh, 0, camera, vw, vh);
  const c3 = worldToScreen(x + hw, y + hh, 0, camera, vw, vh);
  const c4 = worldToScreen(x - hw, y + hh, 0, camera, vw, vh);
  const ridgeA = worldToScreen(x - hw, y, 0, camera, vw, vh);
  const ridgeB = worldToScreen(x + hw, y, 0, camera, vw, vh);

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
  for (let r = 0; r < rows; r++) {
    const vFrac = (r + 0.52) / rows;
    for (let col = 0; col < cols; col++) {
      if (stage === 'gutted' && (r + col) % 2 === 0) continue;
      const uFrac = (col + 0.5) / cols;
      const wx = a.x + (b.x - a.x) * uFrac;
      const wy = a.y + (b.y - a.y) * uFrac - wallHPx * vFrac;
      const ww = Math.max(2, 4.4 * z);
      const wh = Math.max(2.2, 5.2 * z);
      const wlen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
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

function drawDamageOverlay(
  ctx: CanvasRenderingContext2D,
  midX: number,
  midY: number,
  roofY: number,
  w: number,
  z: number,
  stage: BuildingDamageStage,
  elapsedSec: number
) {
  if (stage === 'intact' || stage === 'destroyed') return;

  // Torn roof scorch & exposed timber/steel joists
  const holeR = (stage === 'gutted' ? w * 0.26 : w * 0.16) * z;
  ctx.fillStyle = stage === 'gutted' ? 'rgba(18, 14, 12, 0.85)' : 'rgba(22, 19, 16, 0.64)';
  ctx.beginPath();
  ctx.ellipse(midX, roofY, holeR, holeR * 0.54, 0, 0, Math.PI * 2);
  ctx.fill();

  // Exposed interior joists / steel rafters across breached hole
  ctx.strokeStyle = stage === 'gutted' ? '#5c4b3a' : '#73614d';
  ctx.lineWidth = Math.max(0.9, 1.5 * z);
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(midX - holeR * 0.75, roofY + i * holeR * 0.24);
    ctx.lineTo(midX + holeR * 0.75, roofY - i * holeR * 0.18);
    ctx.stroke();
  }

  // Wall fracture zig-zag crack
  ctx.strokeStyle = '#181614';
  ctx.lineWidth = Math.max(1, 1.5 * z);
  ctx.beginPath();
  ctx.moveTo(midX - 5 * z, roofY + 3 * z);
  ctx.lineTo(midX + 2 * z, (roofY + midY) * 0.5);
  ctx.lineTo(midX - 4 * z, midY - 4 * z);
  ctx.stroke();

  // Heavily gutted stage: subtle flickering amber embers & dark rubble collar
  if (stage === 'gutted') {
    const pulse = 0.55 + 0.35 * Math.sin(elapsedSec * 7.5 + midX * 0.1);
    ctx.fillStyle = `rgba(245, 130, 32, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(midX - holeR * 0.28, roofY + 1 * z, 2.4 * z, 0, Math.PI * 2);
    ctx.arc(midX + holeR * 0.32, roofY - 1.5 * z, 1.9 * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawArchitecturalBuilding(
  ctx: CanvasRenderingContext2D,
  sim: DefiladeSim,
  c: CoverObject,
  camera: CameraState,
  vw: number,
  vh: number,
  useFog: boolean
) {
  const z = camera.zoom;
  const w = c.width || 64;
  const h = c.height || 50;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const stage = getBuildingDamageStage(c);
  const style = c.buildingStyle ?? 'corner_shop';
  const isDesert = sim.mapId === 'desert_ridge';

  const c1 = worldToScreen(c.x - hw, c.y - hh, 0, camera, vw, vh);
  const c2 = worldToScreen(c.x + hw, c.y - hh, 0, camera, vw, vh);
  const c3 = worldToScreen(c.x + hw, c.y + hh, 0, camera, vw, vh);
  const c4 = worldToScreen(c.x - hw, c.y + hh, 0, camera, vw, vh);
  const midX = (c1.x + c3.x) * 0.5;
  const midY = (c1.y + c3.y) * 0.5;

  const occCount = c.occupantIds?.length ?? 0;
  const showGarrison =
    occCount > 0 &&
    (c.garrisonTeam === 'player' ||
      !useFog ||
      sim.fog.isWorldVisible(c.x, c.y) ||
      (c.windowFlash ?? 0) > 0.1);
  const flash = showGarrison && (c.windowFlash ?? 0) > 0.2;

  // Stage 4: Collapsed Rubble Mound (0% HP)
  if (stage === 'destroyed') {
    const rubbleH = 11 * z;
    ctx.fillStyle = 'rgba(24, 22, 19, 0.56)';
    ctx.beginPath();
    ctx.ellipse(midX, midY + 2 * z, hw * 0.96 * z, hh * 0.55 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isDesert ? '#8d7a5b' : '#4f4a43';
    ctx.strokeStyle = '#252320';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(c4.x, c4.y);
    ctx.lineTo(c3.x, c3.y);
    ctx.lineTo(c3.x, c3.y - rubbleH * 0.72);
    ctx.lineTo((c4.x + c3.x) * 0.5, (c4.y + c3.y) * 0.5 - rubbleH * 1.12);
    ctx.lineTo(c4.x, c4.y - rubbleH * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isDesert ? '#6c5d45' : '#3a3631';
    ctx.beginPath();
    ctx.moveTo(c3.x, c3.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.lineTo(c2.x, c2.y - rubbleH * 0.58);
    ctx.lineTo(c3.x, c3.y - rubbleH * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#2d2925';
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y - 4 * z);
    ctx.lineTo(c2.x, c2.y - 6 * z);
    ctx.lineTo(c3.x, c3.y - 8 * z);
    ctx.lineTo(c4.x, c4.y - 5 * z);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isDesert ? '#a79370' : '#6c655c';
    for (let r = -2; r <= 2; r++) {
      ctx.fillRect(midX + r * 8 * z, midY - 6 * z + (r % 2) * 4 * z, 5.2 * z, 3.6 * z);
    }
    return;
  }

  // Height compression when heavily gutted (collapsed upper story)
  const heightMult = stage === 'gutted' ? 0.72 : stage === 'breached' ? 0.94 : 1.0;
  const baseWallH = Math.max(16, (c.floors || 2) * 19 * heightMult);

  // Soft SE ground cast shadow beneath structure
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.moveTo(c2.x, c2.y);
  ctx.lineTo(c2.x + Math.min(26, baseWallH * 0.45) * z, c2.y + 10 * z);
  ctx.lineTo(c3.x + Math.min(26, baseWallH * 0.45) * z, c3.y + 10 * z);
  ctx.lineTo(c3.x, c3.y);
  ctx.closePath();
  ctx.fill();

  let topRoofY = midY - baseWallH * z;

  if (style === 'l_apartment') {
    // Dual-wing L-shaped concrete residential apartment block with roof stairwell & balconies
    const wallL = isDesert ? '#b59d78' : '#7b7970';
    const wallR = isDesert ? '#8d7858' : '#56554e';
    const roofC = isDesert ? '#9c8663' : '#575a58';
    const wingA = drawIsoPrism(ctx, c.x - w * 0.12, c.y - h * 0.22, w * 0.76, h * 0.46, 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    const wingB = drawIsoPrism(ctx, c.x - w * 0.26, c.y + h * 0.14, w * 0.42, h * 0.56, 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    drawWallWindows(ctx, wingA.b4, wingA.b3, wingA.hPx, c.floors || 3, 4, z, flash, stage);
    drawWallWindows(ctx, wingB.b4, wingB.b3, wingB.hPx, c.floors || 3, 2, z, flash, stage);
    drawWallWindows(ctx, wingB.b3, wingB.b2, wingB.hPx, c.floors || 3, 3, z, false, stage);
    // Rooftop stairwell box
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x - w * 0.24, c.y - h * 0.16, 16, 14, baseWallH, 9, camera, vw, vh, '#686a66', '#4a4c49', '#7d807b');
    }
    topRoofY = midY - (baseWallH + 6) * z;
  } else if (style === 'courtyard') {
    // U-shaped urban tenement compound enclosing recessed inner courtyard
    const wallL = isDesert ? '#ad946f' : '#85776b';
    const wallR = isDesert ? '#867152' : '#5c5249';
    const roofC = isDesert ? '#947e5c' : '#635349';
    // Paved inner courtyard floor
    ctx.fillStyle = '#3f403c';
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.lineTo(c3.x, c3.y);
    ctx.lineTo(c4.x, c4.y);
    ctx.closePath();
    ctx.fill();
    drawIsoPrism(ctx, c.x, c.y - h * 0.32, w, h * 0.34, 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    const leftW = drawIsoPrism(ctx, c.x - w * 0.35, c.y + h * 0.1, w * 0.3, h * 0.6, 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    const rightW = drawIsoPrism(ctx, c.x + w * 0.35, c.y + h * 0.1, w * 0.3, h * 0.6, 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    drawWallWindows(ctx, leftW.b4, leftW.b3, leftW.hPx, c.floors || 3, 2, z, flash, stage);
    drawWallWindows(ctx, rightW.b3, rightW.b2, rightW.hPx, c.floors || 3, 3, z, false, stage);
    topRoofY = midY - baseWallH * z;
  } else if (style === 'corner_shop') {
    // Terraced brick corner storefront with colored striped awning & 2nd-floor apartments
    const p = drawIsoPrism(
      ctx,
      c.x,
      c.y,
      w,
      h,
      0,
      baseWallH,
      camera,
      vw,
      vh,
      isDesert ? '#b5936b' : '#8d6250',
      isDesert ? '#8c6f4d' : '#654639',
      '#58534d'
    );
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 3, z, flash, stage, '#263038');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 2, 2, z, false, stage, '#202830');
    // Striped shopfront awning along SW street wall
    if (z > 0.32 && stage !== 'gutted') {
      const awnY = p.hPx * 0.36;
      ctx.fillStyle = ((Math.round(c.x) + Math.round(c.y)) % 2 === 0) ? '#7c3f38' : '#3b5c6b';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - awnY);
      ctx.lineTo(p.b3.x, p.b3.y - awnY);
      ctx.lineTo(p.b3.x - 4 * z, p.b3.y - awnY + 7 * z);
      ctx.lineTo(p.b4.x - 4 * z, p.b4.y - awnY + 7 * z);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(235, 232, 222, 0.55)';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      ctx.setLineDash([3 * z, 3 * z]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    topRoofY = midY - baseWallH * z;
  } else if (style === 'office_block' || style === 'office_glass') {
    // Tall 4-story glass-and-concrete grid high-rise tower + rooftop HVAC penthouse
    const isGlass = style === 'office_glass';
    const towerH = baseWallH * (isGlass ? 1.24 : 1.12);
    const p = drawIsoPrism(
      ctx,
      c.x,
      c.y,
      w,
      h,
      0,
      towerH,
      camera,
      vw,
      vh,
      isGlass ? '#7d9cb2' : '#767d82',
      isGlass ? '#4d6c82' : '#52585d',
      isGlass ? '#48626f' : '#495054'
    );
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 4, 5, z, flash, stage, isGlass ? '#5b8db2' : '#334d5c');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 4, 4, z, false, stage, isGlass ? '#43667e' : '#263b47');
    // Rooftop mechanical penthouse + comms mast
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x - 8, c.y - 6, w * 0.42, h * 0.36, towerH, 10, camera, vw, vh, '#636a6e', '#464b4f', '#72797d');
      const mast = worldToScreen(c.x + 12, c.y - 8, towerH, camera, vw, vh);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1, 1.5 * z);
      ctx.beginPath();
      ctx.moveTo(mast.x, mast.y);
      ctx.lineTo(mast.x, mast.y - 18 * z);
      ctx.stroke();
    }
    topRoofY = midY - (towerH + 10) * z;
  } else if (style === 'town_hall') {
    // Neoclassical civic Town Hall with wide stone wings, columned portico & domed clock cupola
    const p = drawIsoPrism(ctx, c.x, c.y, w, h * 0.88, 0, baseWallH, camera, vw, vh, '#9b9687', '#747064', '#5c6662');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 5, z, flash, stage, '#1f2629');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 2, 3, z, false, stage, '#1a2024');
    // Front columned portico stripes
    if (z > 0.32) {
      ctx.strokeStyle = '#cfc9b8';
      ctx.lineWidth = Math.max(1.2, 2.2 * z);
      for (let col = 0.25; col <= 0.75; col += 0.16) {
        const px = p.b4.x + (p.b3.x - p.b4.x) * col;
        const py = p.b4.y + (p.b3.y - p.b4.y) * col;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - p.hPx * 0.72);
        ctx.stroke();
      }
    }
    // Central clock cupola & oxidized copper dome
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x, c.y, 26, 24, baseWallH, 14, camera, vw, vh, '#aba595', '#7d786b', '#6d736f');
      const dome = worldToScreen(c.x, c.y, baseWallH + 14, camera, vw, vh);
      ctx.fillStyle = '#4e7567';
      ctx.strokeStyle = '#24352f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(dome.x, dome.y, 11 * z, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    topRoofY = midY - (baseWallH + 22) * z;
  } else if (style === 'clinic') {
    // Crisp white-plaster Field Clinic with prominent red-cross roof marker & entrance awning
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, '#b4b3aa', '#898880', '#969790');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 4, z, flash, stage, '#273842');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 2, 3, z, false, stage, '#203038');
    // Red-cross medical roof insignia
    if (z > 0.28) {
      const rx = midX;
      const ry = midY - p.hPx;
      ctx.fillStyle = '#edece6';
      ctx.beginPath();
      ctx.ellipse(rx, ry, 13 * z, 7.2 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c83a34';
      ctx.fillRect(rx - 7 * z, ry - 2.1 * z, 14 * z, 4.2 * z);
      ctx.fillRect(rx - 2.2 * z, ry - 5.2 * z, 4.4 * z, 10.4 * z);
    }
    topRoofY = midY - baseWallH * z;
  } else if (style === 'school') {
    // Long H-shaped red-brick schoolhouse with pitched slate roof & bright classroom window bays
    const brickL = isDesert ? '#ad7e5c' : '#8b4e3e';
    const brickR = isDesert ? '#866146' : '#64382c';
    const p = drawIsoPrism(ctx, c.x, c.y, w, h * 0.72, 0, baseWallH, camera, vw, vh, brickL, brickR, '#4a545c');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 6, z, flash, stage, '#243038');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 2, 3, z, false, stage, '#1d272e');
    if (stage !== 'gutted') {
      drawPitchedRoof(ctx, c.x, c.y, w + 4, h * 0.74, baseWallH, 13, camera, vw, vh, '#55616a', '#3d464d', '#734235');
    }
    topRoofY = midY - (baseWallH + 12) * z;
  } else if (style === 'gas_station') {
    // Roadside Gas Station: rear kiosk + tall pillared steel canopy over red fuel pump islands
    const kiosk = drawIsoPrism(ctx, c.x - w * 0.22, c.y - h * 0.2, w * 0.44, h * 0.44, 0, 18 * heightMult, camera, vw, vh, '#9b9a92', '#73736c', '#5c5f61');
    drawWallWindows(ctx, kiosk.b4, kiosk.b3, kiosk.hPx, 1, 2, z, flash, stage, '#2c424d');
    // Fuel pump islands under canopy
    const pump1 = worldToScreen(c.x + w * 0.14, c.y + h * 0.12, 0, camera, vw, vh);
    const pump2 = worldToScreen(c.x + w * 0.28, c.y - h * 0.04, 0, camera, vw, vh);
    ctx.fillStyle = '#c83e32';
    ctx.fillRect(pump1.x - 3 * z, pump1.y - 8 * z, 6 * z, 8 * z);
    ctx.fillRect(pump2.x - 3 * z, pump2.y - 8 * z, 6 * z, 8 * z);
    // Steel canopy pillars + overhanging flat awning with hazard trim
    const canH = 22 * heightMult;
    const pilOffsets: Array<[number, number]> = [
      [w * 0.02, h * 0.3],
      [w * 0.38, h * 0.3],
      [w * 0.38, -h * 0.14],
    ];
    ctx.strokeStyle = '#cbd2d6';
    ctx.lineWidth = Math.max(1.2, 2.2 * z);
    for (const [ox, oy] of pilOffsets) {
      const pb = worldToScreen(c.x + ox, c.y + oy, 0, camera, vw, vh);
      ctx.beginPath();
      ctx.moveTo(pb.x, pb.y);
      ctx.lineTo(pb.x, pb.y - canH * z);
      ctx.stroke();
    }
    drawIsoPrism(ctx, c.x + w * 0.2, c.y + h * 0.08, w * 0.48, h * 0.56, canH, 4, camera, vw, vh, '#c94335', '#963126', '#777e82');
    topRoofY = midY - (canH + 4) * z;
  } else if (style === 'church') {
    // Stone Church with pitched slate nave + tall stone bell steeple (+25% vision)
    const nave = drawIsoPrism(ctx, c.x - 8, c.y, w * 0.72, h * 0.82, 0, baseWallH * 0.85, camera, vw, vh, '#8c897e', '#66645b', '#4d565e');
    drawWallWindows(ctx, nave.b4, nave.b3, nave.hPx, 1, 3, z, flash, stage, '#263442');
    if (stage !== 'gutted') {
      drawPitchedRoof(ctx, c.x - 8, c.y, w * 0.76, h * 0.86, baseWallH * 0.85, 16, camera, vw, vh, '#535f69', '#3b444c', '#77746a');
    }
    // Tall bell tower & spire on east end
    const bellH = baseWallH * 1.45;
    drawIsoPrism(ctx, c.x + w * 0.28, c.y - 2, 24, 24, 0, bellH, camera, vw, vh, '#949186', '#69675e', '#4c555c');
    if (stage !== 'gutted') {
      const s1 = worldToScreen(c.x + w * 0.28 - 12, c.y - 14, bellH, camera, vw, vh);
      const s2 = worldToScreen(c.x + w * 0.28 + 12, c.y - 14, bellH, camera, vw, vh);
      const s3 = worldToScreen(c.x + w * 0.28 + 12, c.y + 10, bellH, camera, vw, vh);
      const s4 = worldToScreen(c.x + w * 0.28 - 12, c.y + 10, bellH, camera, vw, vh);
      const tip = worldToScreen(c.x + w * 0.28, c.y - 2, bellH + 26, camera, vw, vh);
      ctx.fillStyle = '#485963';
      ctx.strokeStyle = '#1f262b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(s4.x, s4.y);
      ctx.lineTo(s3.x, s3.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#36434b';
      ctx.beginPath();
      ctx.moveTo(s3.x, s3.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    topRoofY = midY - (bellH + 18) * z;
  } else if (style === 'village_house' || style === 'house_stone') {
    // Pitched terracotta/slate gabled cottage with brick chimney (or checkpoint guardhouse)
    const isStone = style === 'house_stone';
    const wallL = isStone ? (isDesert ? '#b3a896' : '#9a988f') : isDesert ? '#b69e78' : '#9c9482';
    const wallR = isStone ? (isDesert ? '#8b7f6c' : '#726f66') : isDesert ? '#8d7858' : '#736c5e';
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, wallL, wallR, isStone ? '#565b60' : '#6e4c3d');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, isStone ? 2 : 1, 2, z, flash, stage, '#22282d');
    if (!c.isCheckpoint && stage !== 'gutted') {
      const roofSun = isStone ? '#6d737a' : isDesert ? '#9c7853' : '#8c4f3b';
      const roofShd = isStone ? '#4e5359' : isDesert ? '#7a5c3e' : '#683929';
      drawPitchedRoof(ctx, c.x, c.y, w + 4, h + 4, baseWallH, 14, camera, vw, vh, roofSun, roofShd, wallR);
      // Brick chimney
      drawIsoPrism(ctx, c.x - w * 0.22, c.y - h * 0.12, 8, 8, baseWallH + 6, 12, camera, vw, vh, '#7c483b', '#59332a', '#352520');
    }
    topRoofY = midY - (baseWallH + (c.isCheckpoint ? 0 : 14)) * z;
  } else if (style === 'barn' || style === 'barn_red') {
    // Broad timber-framed gambrel barn with wide dark double barn doors
    const isRed = style === 'barn_red';
    const p = drawIsoPrism(
      ctx,
      c.x,
      c.y,
      w,
      h,
      0,
      baseWallH * 0.76,
      camera,
      vw,
      vh,
      isRed ? '#96412f' : '#7c5339',
      isRed ? '#6d2e20' : '#5a3b28',
      isRed ? '#5d332c' : '#524438'
    );
    // Wide double timber barn doors on front face
    if (z > 0.32) {
      const dx = (p.b4.x + p.b3.x) * 0.5;
      const dy = (p.b4.y + p.b3.y) * 0.5;
      ctx.fillStyle = '#332419';
      ctx.fillRect(dx - 8 * z, dy - 13 * z, 16 * z, 13 * z);
      ctx.strokeStyle = '#997253';
      ctx.lineWidth = Math.max(0.8, 1.1 * z);
      ctx.strokeRect(dx - 8 * z, dy - 13 * z, 16 * z, 13 * z);
    }
    if (stage !== 'gutted') {
      drawPitchedRoof(
        ctx,
        c.x,
        c.y,
        w + 5,
        h + 5,
        baseWallH * 0.76,
        18,
        camera,
        vw,
        vh,
        isRed ? '#7a4a3a' : '#615043',
        isRed ? '#57352a' : '#45382f',
        isRed ? '#96412f' : '#6b4730'
      );
    }
    topRoofY = midY - (baseWallH * 0.76 + 18) * z;
  } else if (style === 'watchtower') {
    // Stilted Steel Water Tower on cross-braced legs with perimeter catwalk (+35% vision, +12% range)
    const legH = 44 * heightMult;
    const legOff = 13;
    const legs: Array<[number, number]> = [
      [-legOff, -legOff],
      [legOff, -legOff],
      [legOff, legOff],
      [-legOff, legOff],
    ];
    ctx.strokeStyle = '#5a6366';
    ctx.lineWidth = Math.max(1.4, 2.5 * z);
    for (const [ox, oy] of legs) {
      const lb = worldToScreen(c.x + ox, c.y + oy, 0, camera, vw, vh);
      const lt = worldToScreen(c.x + ox * 0.7, c.y + oy * 0.7, legH, camera, vw, vh);
      ctx.beginPath();
      ctx.moveTo(lb.x, lb.y);
      ctx.lineTo(lt.x, lt.y);
      ctx.stroke();
    }
    // Cross-bracing X struts
    const lbA = worldToScreen(c.x - legOff, c.y + legOff, 0, camera, vw, vh);
    const lbB = worldToScreen(c.x + legOff, c.y + legOff, 0, camera, vw, vh);
    const ltA = worldToScreen(c.x - legOff * 0.7, c.y + legOff * 0.7, legH, camera, vw, vh);
    const ltB = worldToScreen(c.x + legOff * 0.7, c.y + legOff * 0.7, legH, camera, vw, vh);
    ctx.lineWidth = Math.max(0.8, 1.2 * z);
    ctx.beginPath();
    ctx.moveTo(lbA.x, lbA.y);
    ctx.lineTo(ltB.x, ltB.y);
    ctx.moveTo(lbB.x, lbB.y);
    ctx.lineTo(ltA.x, ltA.y);
    ctx.stroke();

    // Cylindrical steel water tank + conical roof cap
    const tankBase = worldToScreen(c.x, c.y, legH, camera, vw, vh);
    drawCylinderTower(ctx, tankBase.x, tankBase.y, 18, 22 * heightMult, z, '#7d8a8e', '#4f595c', '#637175');
    if (flash) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(tankBase.x - 8 * z, tankBase.y - 6 * z, 4 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    topRoofY = tankBase.y - 26 * heightMult * z;
  } else if (style === 'silo') {
    // Twin Cylindrical Concrete Grain Silos with overhead steel catwalk (+30% vision, +10% range)
    const siloH = 54 * heightMult;
    const leftP = worldToScreen(c.x - 16, c.y + 4, 0, camera, vw, vh);
    const rightP = worldToScreen(c.x + 16, c.y - 4, 0, camera, vw, vh);
    drawCylinderTower(ctx, rightP.x, rightP.y, 17, siloH, z, '#97958b', '#6d6b63', '#828078');
    drawCylinderTower(ctx, leftP.x, leftP.y, 17, siloH, z, '#9e9c92', '#706e66', '#86847c');
    // Top conveyor bridge connecting twin silos
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x, c.y, 38, 10, siloH, 7, camera, vw, vh, '#5b6366', '#3f4547', '#6c7578');
    }
    if (flash) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(leftP.x, leftP.y - siloH * z, 4.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    topRoofY = midY - (siloH + 9) * z;
  } else if (style === 'factory') {
    // Multi-bay Sawtooth Industrial Factory + tall brick smokestack
    const p = drawIsoPrism(ctx, c.x - 6, c.y, w * 0.9, h, 0, baseWallH, camera, vw, vh, '#6c6860', '#4c4943', '#4b5357');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 5, z, flash, stage, '#263338');
    // Sawtooth skylight roof ridges
    if (z > 0.32 && stage !== 'gutted') {
      for (let bay = 0; bay < 3; bay++) {
        const bx = c.x - 6 + (bay - 1) * (w * 0.27);
        drawPitchedRoof(ctx, bx, c.y, w * 0.26, h * 0.96, baseWallH, 10, camera, vw, vh, '#61717a', '#3c4347', '#555859');
      }
    }
    // Tall brick factory smokestack on NE corner
    const stackP = worldToScreen(c.x + w * 0.4, c.y - h * 0.26, 0, camera, vw, vh);
    drawCylinderTower(ctx, stackP.x, stackP.y, 7.5, 62 * heightMult, z, '#804c3e', '#593328', '#2a2422');
    topRoofY = midY - (baseWallH + 14) * z;
  } else if (style === 'hangar') {
    // Arched Corrugated Quonset Steel Hangar + sliding bay doors & side gantry beam
    const wallH = baseWallH * 0.65;
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, wallH, camera, vw, vh, '#6c7478', '#4f5659', '#616a6e');
    // Curved steel arch crown across roof
    if (stage !== 'gutted') {
      const archA = worldToScreen(c.x - hw, c.y, wallH, camera, vw, vh);
      const archB = worldToScreen(c.x + hw, c.y, wallH, camera, vw, vh);
      const archH = 18 * z;
      ctx.fillStyle = '#6d787d';
      ctx.strokeStyle = '#252a2d';
      ctx.lineWidth = Math.max(0.8, 1.1 * z);
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - p.hPx);
      ctx.quadraticCurveTo(archA.x, archA.y - archH, p.b1.x, p.b1.y - p.hPx);
      ctx.lineTo(p.b2.x, p.b2.y - p.hPx);
      ctx.quadraticCurveTo(archB.x, archB.y - archH, p.b3.x, p.b3.y - p.hPx);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Corrugated steel ribs
      ctx.strokeStyle = 'rgba(28, 33, 36, 0.42)';
      for (let t = 0.2; t <= 0.8; t += 0.2) {
        const rx1 = p.b4.x + (p.b3.x - p.b4.x) * t;
        const ry1 = p.b4.y + (p.b3.y - p.b4.y) * t - p.hPx;
        const rx2 = p.b1.x + (p.b2.x - p.b1.x) * t;
        const ry2 = p.b1.y + (p.b2.y - p.b1.y) * t - p.hPx;
        const rmx = (rx1 + rx2) * 0.5;
        const rmy = (ry1 + ry2) * 0.5 - archH * 0.9;
        ctx.beginPath();
        ctx.moveTo(rx1, ry1);
        ctx.quadraticCurveTo(rmx, rmy, rx2, ry2);
        ctx.stroke();
      }
    }
    // Wide dark hangar bay door on front wall
    const doorX = (p.b4.x + p.b3.x) * 0.5;
    const doorY = (p.b4.y + p.b3.y) * 0.5;
    ctx.fillStyle = flash ? '#fde047' : '#212629';
    ctx.fillRect(doorX - 14 * z, doorY - 14 * z, 28 * z, 14 * z);
    topRoofY = midY - (wallH + 16) * z;
  } else if (style === 'train_station') {
    // Long Freight/Passenger Train Station with pitched waiting hall + cantilevered platform canopy
    const hall = drawIsoPrism(ctx, c.x, c.y - h * 0.14, w * 0.88, h * 0.56, 0, baseWallH, camera, vw, vh, '#8c7e6c', '#665c4e', '#4c555a');
    drawWallWindows(ctx, hall.b4, hall.b3, hall.hPx, 2, 5, z, flash, stage, '#273138');
    if (stage !== 'gutted') {
      drawPitchedRoof(ctx, c.x, c.y - h * 0.14, w * 0.92, h * 0.6, baseWallH, 13, camera, vw, vh, '#556168', '#3c454a', '#736758');
    }
    // Cantilevered steel platform canopy along SW trackside
    drawIsoPrism(ctx, c.x, c.y + h * 0.28, w * 0.96, h * 0.28, 15 * heightMult, 3.5, camera, vw, vh, '#6a7276', '#4d5457', '#7b8387');
    topRoofY = midY - (baseWallH + 12) * z;
  } else if (style === 'slab_block' || style === 'point_block') {
    // Long prefab concrete slab apartment block with repeating window bands & roof bulkhead
    const isPoint = style === 'point_block';
    const wallL = isDesert ? '#b29c78' : '#7e7c74';
    const wallR = isDesert ? '#8b7756' : '#57554e';
    const roofC = isDesert ? '#9a8562' : '#5c5f5d';
    const p = drawIsoPrism(ctx, c.x, c.y, w * (isPoint ? 0.92 : 1), h * (isPoint ? 0.92 : 0.86), 0, baseWallH, camera, vw, vh, wallL, wallR, roofC);
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, c.floors || 4, isPoint ? 4 : 7, z, flash, stage);
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, c.floors || 4, isPoint ? 3 : 2, z, false, stage);
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x + (isPoint ? 0 : w * 0.18), c.y, 18, 14, baseWallH, 9, camera, vw, vh, '#6a6c68', '#4c4e4b', '#7b7e79');
    }
    topRoofY = midY - (baseWallH + 6) * z;
  } else if (style === 'tenement') {
    // Weathered old tenement walk-up with sagging balconies & laundry lines
    const wallL = isDesert ? '#a98f6a' : '#8a7a68';
    const wallR = isDesert ? '#83704f' : '#635548';
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, wallL, wallR, '#5e564c');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, c.floors || 3, 4, z, flash, stage, '#2a2a26');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, c.floors || 3, 3, z, false, stage, '#232320');
    // Projecting balcony ledges on the sunlit wall
    if (z > 0.3 && stage !== 'gutted') {
      ctx.fillStyle = '#4f463c';
      for (let f = 1; f < (c.floors || 3); f++) {
        const by = p.b4.y - p.hPx * (f / (c.floors || 3));
        ctx.fillRect(p.b4.x + 2 * z, by, (p.b3.x - p.b4.x) * 0.72, 3 * z);
      }
    }
    topRoofY = midY - baseWallH * z;
  } else if (style === 'mosque' || style === 'mosque_shrine') {
    // Mosque: low prayer hall, ribbed dome on drum & slender minaret (+18% vision)
    const isShrine = style === 'mosque_shrine';
    const wallL = isDesert ? '#c3ab84' : '#a29a8a';
    const wallR = isDesert ? '#967f5c' : '#787164';
    const hall = drawIsoPrism(ctx, c.x - w * 0.08, c.y + h * 0.06, w * 0.78, h * 0.78, 0, baseWallH, camera, vw, vh, wallL, wallR, '#5d5a52');
    drawWallWindows(ctx, hall.b4, hall.b3, hall.hPx, 1, isShrine ? 3 : 4, z, flash, stage, '#2c3038');
    if (stage !== 'gutted') {
      const domeC = worldToScreen(c.x - w * 0.08, c.y + h * 0.06, baseWallH + 6, camera, vw, vh);
      ctx.fillStyle = isDesert ? '#3f7a6d' : '#3a6a60';
      ctx.strokeStyle = '#20413a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(domeC.x, domeC.y, (isShrine ? 10 : 14) * z, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (!isShrine) {
      const minBase = worldToScreen(c.x + w * 0.34, c.y - h * 0.24, 0, camera, vw, vh);
      drawCylinderTower(ctx, minBase.x, minBase.y, 6, (baseWallH + 34) * heightMult, z, '#b5a480', '#867558', '#8d7a5c');
      if (stage !== 'gutted') {
        ctx.fillStyle = isDesert ? '#3f7a6d' : '#3a6a60';
        ctx.beginPath();
        ctx.arc(minBase.x, minBase.y - (baseWallH + 36) * heightMult * z, 3.4 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      topRoofY = midY - (baseWallH + 34) * heightMult * z;
    } else {
      topRoofY = midY - (baseWallH + 10) * z;
    }
  } else if (style === 'police_station') {
    // Reinforced two-story precinct strongpoint with barred windows & rooftop aerial
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, '#8f8d85', '#68665f', '#565c5e');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 4, z, flash, stage, '#20313c');
    drawWallWindows(ctx, p.b3, p.b2, p.hPx, 2, 3, z, false, stage, '#1b2830');
    // Roof perimeter parapet + aerial mast
    if (stage !== 'gutted') {
      const mast = worldToScreen(c.x - w * 0.2, c.y + h * 0.1, baseWallH, camera, vw, vh);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath();
      ctx.moveTo(mast.x, mast.y);
      ctx.lineTo(mast.x, mast.y - 16 * z);
      ctx.stroke();
      ctx.fillStyle = '#3b4a52';
      ctx.fillRect(mast.x - 1.6 * z, mast.y - 19 * z, 3.2 * z, 3.2 * z);
    }
    topRoofY = midY - (baseWallH + 6) * z;
  } else if (style === 'bazaar' || style === 'market_row') {
    // Covered bazaar: low market hall with striped awning arcades & colonnade front
    const isRow = style === 'market_row';
    const p = drawIsoPrism(
      ctx,
      c.x,
      c.y - (isRow ? h * 0.16 : 0),
      w,
      h * (isRow ? 0.52 : 1),
      0,
      baseWallH * (isRow ? 0.5 : 0.8),
      camera,
      vw,
      vh,
      isDesert ? '#b09268' : '#8a6f56',
      isDesert ? '#866e4c' : '#64503d',
      '#5a564e'
    );
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 1, 5, z, flash, stage, '#2e2a24');
    // Awning stalls along the sunlit arcade
    if (z > 0.3 && stage !== 'gutted') {
      const awnH = p.hPx * 0.55;
      for (let t = 0.14; t <= 0.87; t += isRow ? 0.24 : 0.32) {
        const ax = p.b4.x + (p.b3.x - p.b4.x) * t;
        const ay = p.b4.y + (p.b3.y - p.b4.y) * t;
        ctx.fillStyle = t < 0.5 ? '#7c3f38' : '#3b5c6b';
        ctx.beginPath();
        ctx.moveTo(ax - 12 * z, ay - awnH);
        ctx.lineTo(ax + 12 * z, ay - awnH);
        ctx.lineTo(ax + 10 * z, ay - awnH + 8 * z);
        ctx.lineTo(ax - 10 * z, ay - awnH + 8 * z);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(235, 232, 222, 0.4)';
        ctx.lineWidth = Math.max(0.7, 1 * z);
        ctx.setLineDash([3 * z, 3 * z]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    topRoofY = midY - (baseWallH * (isRow ? 0.5 : 0.8) + 8) * z;
  } else if (style === 'villa') {
    // Walled family villa: perimeter compound wall around a two-story house core
    ctx.strokeStyle = isDesert ? '#a38c66' : '#77705f';
    ctx.lineWidth = Math.max(1.4, 2.6 * z);
    ctx.strokeRect(c1.x, c1.y, c2.x - c1.x, c3.y - c1.y);
    const core = drawIsoPrism(ctx, c.x, c.y - h * 0.08, w * 0.62, h * 0.58, 0, baseWallH, camera, vw, vh, isDesert ? '#bd9f74' : '#9b9182', isDesert ? '#977f59' : '#736a5c', '#5e564c');
    drawWallWindows(ctx, core.b4, core.b3, core.hPx, 2, 3, z, flash, stage, '#262c30');
    if (stage !== 'gutted') {
      drawPitchedRoof(ctx, c.x, c.y - h * 0.08, w * 0.66, h * 0.62, baseWallH, 11, camera, vw, vh, isDesert ? '#9c7853' : '#8c5a44', isDesert ? '#7a5c3e' : '#6a4232', '#8a7a68');
    }
    topRoofY = midY - (baseWallH + 11) * z;
  } else if (style === 'granary') {
    // Thick-walled village granary with corner buttresses & ventilation slots
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, isDesert ? '#ac9570' : '#948a76', isDesert ? '#84714f' : '#6d6555', '#615c50');
    if (z > 0.3) {
      ctx.fillStyle = '#2a2620';
      for (let v = 0; v < 3; v++) {
        const vx = p.b4.x + (p.b3.x - p.b4.x) * (0.3 + v * 0.2);
        const vy = p.b4.y + (p.b3.y - p.b4.y) * (0.3 + v * 0.2) - p.hPx * 0.68;
        ctx.fillRect(vx - 2 * z, vy - 2.4 * z, 4 * z, 4.8 * z);
      }
    }
    if (stage !== 'gutted') {
      drawPitchedRoof(ctx, c.x, c.y, w + 3, h + 3, baseWallH, 10, camera, vw, vh, '#6b5a44', '#4c3f30', '#948a76');
    }
    topRoofY = midY - (baseWallH + 10) * z;
  } else if (style === 'warehouse') {
    // Wide freight depot hall with corrugated roof ribs & roller shutter doors
    const wallH = baseWallH * 0.72;
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, wallH, camera, vw, vh, '#7d7f7a', '#5a5c58', '#586064');
    // Corrugated roof rib lines
    if (z > 0.3 && stage !== 'gutted') {
      ctx.strokeStyle = 'rgba(28, 33, 36, 0.4)';
      ctx.lineWidth = Math.max(0.7, 1 * z);
      for (let t = 0.12; t <= 0.92; t += 0.13) {
        const rx1 = p.b1.x + (p.b2.x - p.b1.x) * t;
        const ry1 = p.b1.y + (p.b2.y - p.b1.y) * t - p.hPx;
        const rx2 = p.b4.x + (p.b3.x - p.b4.x) * t;
        const ry2 = p.b4.y + (p.b3.y - p.b4.y) * t - p.hPx;
        ctx.beginPath();
        ctx.moveTo(rx1, ry1);
        ctx.lineTo(rx2, ry2);
        ctx.stroke();
      }
    }
    // Roller shutter doors on the sunlit wall
    if (z > 0.3) {
      ctx.fillStyle = flash ? '#fde047' : '#2b3033';
      for (const t of [0.3, 0.7]) {
        const dx = p.b4.x + (p.b3.x - p.b4.x) * t;
        const dy = p.b4.y + (p.b3.y - p.b4.y) * t;
        ctx.fillRect(dx - 9 * z, dy - wallH * z * 0.6, 18 * z, wallH * z * 0.6);
      }
    }
    topRoofY = midY - wallH * z;
  } else if (style === 'comms_station') {
    // Small comms relay bunker with lattice antenna mast & parabolic dish (+28% vision, +8% range)
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH * 0.8, camera, vw, vh, '#8b9194', '#646a6d', '#5c666a');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 1, 2, z, flash, stage, '#22323c');
    const mastBase = worldToScreen(c.x + w * 0.22, c.y - h * 0.2, 0, camera, vw, vh);
    const mastTop = 46 * heightMult;
    ctx.strokeStyle = '#9aa5aa';
    ctx.lineWidth = Math.max(1, 1.6 * z);
    ctx.beginPath();
    ctx.moveTo(mastBase.x, mastBase.y);
    ctx.lineTo(mastBase.x, mastBase.y - mastTop * z);
    ctx.moveTo(mastBase.x - 5 * z, mastBase.y);
    ctx.lineTo(mastBase.x, mastBase.y - mastTop * 0.5 * z);
    ctx.moveTo(mastBase.x + 5 * z, mastBase.y);
    ctx.lineTo(mastBase.x, mastBase.y - mastTop * 0.5 * z);
    ctx.stroke();
    if (stage !== 'gutted') {
      const dishY = mastBase.y - mastTop * 0.72 * z;
      ctx.fillStyle = '#d6dde1';
      ctx.strokeStyle = '#39454b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(mastBase.x - 6 * z, dishY, 6.5 * z, 4.2 * z, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    topRoofY = mastBase.y - mastTop * z;
  } else if (style === 'hospital') {
    // White multi-wing general hospital with red-cross roof markers & ambulance awning
    const wingC = drawIsoPrism(ctx, c.x - w * 0.28, c.y, w * 0.36, h * 0.9, 0, baseWallH, camera, vw, vh, '#c9cac3', '#9a9b93', '#aeafb5');
    const wingE = drawIsoPrism(ctx, c.x + w * 0.28, c.y, w * 0.36, h * 0.9, 0, baseWallH, camera, vw, vh, '#c9cac3', '#9a9b93', '#aeafb5');
    const link = drawIsoPrism(ctx, c.x, c.y - h * 0.26, w * 0.26, h * 0.36, 0, baseWallH * 1.15, camera, vw, vh, '#d3d4cd', '#a3a49c', '#b8b9bf');
    drawWallWindows(ctx, wingC.b4, wingC.b3, wingC.hPx, 2, 3, z, flash, stage, '#2c3a44');
    drawWallWindows(ctx, wingE.b4, wingE.b3, wingE.hPx, 2, 3, z, flash, stage, '#2c3a44');
    drawWallWindows(ctx, link.b4, link.b3, link.hPx, 2, 2, z, false, stage, '#26343e');
    // Red-cross roof markers on both wings
    if (z > 0.28 && stage !== 'gutted') {
      for (const wing of [wingC, wingE]) {
        const rx = (wing.b1.x + wing.b2.x) * 0.5;
        const ry = (wing.b1.y + wing.b2.y) * 0.5 - wing.hPx;
        ctx.fillStyle = '#edece6';
        ctx.beginPath();
        ctx.ellipse(rx, ry, 8 * z, 4.6 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c83a34';
        ctx.fillRect(rx - 4.4 * z, ry - 1.4 * z, 8.8 * z, 2.8 * z);
        ctx.fillRect(rx - 1.4 * z, ry - 3.4 * z, 2.8 * z, 6.8 * z);
      }
    }
    topRoofY = midY - (baseWallH * 1.15 + 4) * z;
  } else if (style === 'prison') {
    // Walled prison cell-block: dark concrete block behind razor-wire perimeter with corner turret
    ctx.strokeStyle = '#4c4f52';
    ctx.lineWidth = Math.max(1.6, 3 * z);
    ctx.strokeRect(c1.x, c1.y, c2.x - c1.x, c3.y - c1.y);
    ctx.strokeStyle = 'rgba(160, 165, 170, 0.5)';
    ctx.lineWidth = Math.max(0.7, 1 * z);
    ctx.strokeRect(c1.x + 2 * z, c1.y + 2 * z, c2.x - c1.x - 4 * z, c3.y - c1.y - 4 * z);
    const block = drawIsoPrism(ctx, c.x, c.y, w * 0.58, h * 0.58, 0, baseWallH, camera, vw, vh, '#74746e', '#4f4f4a', '#55565a');
    drawWallWindows(ctx, block.b4, block.b3, block.hPx, 2, 5, z, flash, stage, '#14171b');
    drawWallWindows(ctx, block.b3, block.b2, block.hPx, 2, 4, z, false, stage, '#101317');
    if (stage !== 'gutted') {
      const turBase = worldToScreen(c.x + w * 0.36, c.y + h * 0.34, 0, camera, vw, vh);
      drawCylinderTower(ctx, turBase.x, turBase.y, 6, baseWallH + 14, z, '#7d7d76', '#54544e', '#8a8a82');
    }
    topRoofY = midY - (baseWallH + 14) * z;
  } else if (style === 'fire_station') {
    // Red-brick fire station with twin tall apparatus doors & hose-dryer tower
    const p = drawIsoPrism(ctx, c.x, c.y, w, h, 0, baseWallH, camera, vw, vh, '#a45348', '#7a3b33', '#5d5b57');
    drawWallWindows(ctx, p.b4, p.b3, p.hPx, 2, 3, z, flash, stage, '#2b2f36');
    if (z > 0.3) {
      ctx.fillStyle = flash ? '#fde047' : '#23282e';
      for (const t of [0.34, 0.66]) {
        const dx = p.b4.x + (p.b3.x - p.b4.x) * t;
        const dy = p.b4.y + (p.b3.y - p.b4.y) * t;
        ctx.fillRect(dx - 8 * z, dy - p.hPx * 0.62, 16 * z, p.hPx * 0.62);
      }
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = Math.max(0.8, 1.1 * z);
      for (const t of [0.34, 0.66]) {
        const dx = p.b4.x + (p.b3.x - p.b4.x) * t;
        const dy = p.b4.y + (p.b3.y - p.b4.y) * t;
        ctx.strokeRect(dx - 8 * z, dy - p.hPx * 0.62, 16 * z, p.hPx * 0.62);
      }
    }
    if (stage !== 'gutted') {
      drawIsoPrism(ctx, c.x - w * 0.34, c.y + h * 0.3, 13, 13, 0, baseWallH + 14, camera, vw, vh, '#9a9a92', '#70706a', '#7e7e78');
    }
    topRoofY = midY - (baseWallH + 14) * z;
  } else if (style === 'power_substation') {
    // Fenced transformer yard: transformer drums, lattice gantry & insulator stacks (volatile)
    ctx.strokeStyle = '#8b9196';
    ctx.lineWidth = Math.max(1, 1.6 * z);
    ctx.strokeRect(c1.x, c1.y, c2.x - c1.x, c3.y - c1.y);
    drawIsoPrism(ctx, c.x - w * 0.18, c.y + h * 0.14, w * 0.3, h * 0.3, 0, 12, camera, vw, vh, '#5f6b64', '#414a45', '#6d7972');
    drawIsoPrism(ctx, c.x + w * 0.2, c.y - h * 0.1, w * 0.26, h * 0.26, 0, 10, camera, vw, vh, '#67736c', '#47514b', '#75817a');
    const gA = worldToScreen(c.x - w * 0.36, c.y - h * 0.3, 0, camera, vw, vh);
    const gB = worldToScreen(c.x + w * 0.36, c.y - h * 0.3, 0, camera, vw, vh);
    const gT = 30 * heightMult;
    ctx.strokeStyle = '#7c848a';
    ctx.lineWidth = Math.max(1.2, 2 * z);
    ctx.beginPath();
    ctx.moveTo(gA.x, gA.y);
    ctx.lineTo(gA.x, gA.y - gT * z);
    ctx.lineTo(gB.x, gB.y - gT * z);
    ctx.lineTo(gB.x, gB.y);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.7, 1 * z);
    for (const gx of [0.25, 0.5, 0.75]) {
      const ix = gA.x + (gB.x - gA.x) * gx;
      const iy = gA.y + (gB.y - gA.y) * gx - gT * z;
      ctx.beginPath();
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix, iy - 5 * z);
      ctx.stroke();
      ctx.fillStyle = '#d6dde1';
      ctx.fillRect(ix - 1.6 * z, iy - 8 * z, 3.2 * z, 3.2 * z);
    }
    topRoofY = midY - (gT + 8) * z;
  } else if (style === 'fuel_depot') {
    // Fuel tank farm: three cylindrical tanks inside a low bund wall (volatile)
    ctx.strokeStyle = 'rgba(46, 42, 38, 0.7)';
    ctx.lineWidth = Math.max(1.2, 2.2 * z);
    ctx.beginPath();
    ctx.ellipse(midX, midY, hw * 0.94 * z, hh * 0.88 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    const t1 = worldToScreen(c.x - w * 0.24, c.y + h * 0.08, 0, camera, vw, vh);
    const t2 = worldToScreen(c.x + w * 0.06, c.y - h * 0.16, 0, camera, vw, vh);
    const t3 = worldToScreen(c.x + w * 0.24, c.y + h * 0.2, 0, camera, vw, vh);
    drawCylinderTower(ctx, t2.x, t2.y, 14, 24 * heightMult, z, '#7e8890', '#565f66', '#8f99a1');
    drawCylinderTower(ctx, t1.x, t1.y, 16, 28 * heightMult, z, '#8a5a48', '#5e3b30', '#96604e');
    drawCylinderTower(ctx, t3.x, t3.y, 12, 20 * heightMult, z, '#8a5a48', '#5e3b30', '#96604e');
    if (stage !== 'gutted') {
      ctx.strokeStyle = '#3a3f44';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      ctx.beginPath();
      ctx.moveTo(t1.x, t1.y - 10 * z);
      ctx.lineTo(t2.x, t2.y - 8 * z);
      ctx.lineTo(t3.x, t3.y - 7 * z);
      ctx.stroke();
    }
    topRoofY = midY - 32 * heightMult * z;
  } else if (style === 'windmill') {
    // Tapered windmill tower with cross sails & cap (+22% vision)
    const millBase = worldToScreen(c.x, c.y, 0, camera, vw, vh);
    const millH = 42 * heightMult;
    drawCylinderTower(ctx, millBase.x, millBase.y, 14, millH, z, '#a99e8b', '#7b7264', '#8e8474');
    const cap = worldToScreen(c.x, c.y, millH + 4, camera, vw, vh);
    ctx.fillStyle = isDesert ? '#6e5138' : '#5d4436';
    ctx.strokeStyle = '#2a221c';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cap.x, cap.y, 8 * z, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (stage !== 'gutted') {
      const hubX = cap.x;
      const hubY = cap.y + 2 * z;
      ctx.strokeStyle = '#4a3f30';
      ctx.lineWidth = Math.max(1.2, 2 * z);
      for (let s = 0; s < 4; s++) {
        const ang = (Math.PI / 2) * s + Math.PI / 4;
        const sx = hubX + Math.cos(ang) * 19 * z;
        const sy = hubY + Math.sin(ang) * 15 * z;
        ctx.beginPath();
        ctx.moveTo(hubX, hubY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.fillStyle = 'rgba(214, 205, 188, 0.85)';
        ctx.save();
        ctx.translate((hubX + sx) * 0.5, (hubY + sy) * 0.5);
        ctx.rotate(ang);
        ctx.fillRect(0, -2.4 * z, 9 * z, 4.8 * z);
        ctx.restore();
      }
      ctx.fillStyle = '#3a3026';
      ctx.beginPath();
      ctx.arc(hubX, hubY, 2.4 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    topRoofY = cap.y - 6 * z;
  } else {
    // Pre-Ruined Masonry Shell & Collapsed Corner Facade (ruin_shell / ruin_corner)
    const wallH = (style === 'ruin_corner' ? 28 : 20) * heightMult * z;
    // Exposed interior rubble slab floor
    ctx.fillStyle = '#38342f';
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.lineTo(c3.x, c3.y);
    ctx.lineTo(c4.x, c4.y);
    ctx.closePath();
    ctx.fill();

    // Jagged standing SW wall
    ctx.fillStyle = isDesert ? '#9d8968' : '#6c665d';
    ctx.strokeStyle = '#24211d';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(c4.x, c4.y);
    ctx.lineTo(c3.x, c3.y);
    ctx.lineTo(c3.x, c3.y - wallH * 0.95);
    ctx.lineTo(c4.x + (c3.x - c4.x) * 0.65, c4.y + (c3.y - c4.y) * 0.65 - wallH * 1.1);
    ctx.lineTo(c4.x + (c3.x - c4.x) * 0.3, c4.y + (c3.y - c4.y) * 0.3 - wallH * 0.55);
    ctx.lineTo(c4.x, c4.y - wallH * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Jagged standing SE corner wall
    ctx.fillStyle = isDesert ? '#7a694e' : '#524d46';
    ctx.beginPath();
    ctx.moveTo(c3.x, c3.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.lineTo(c2.x, c2.y - wallH * (style === 'ruin_corner' ? 0.72 : 0.42));
    ctx.lineTo(c3.x + (c2.x - c3.x) * 0.45, c3.y + (c2.y - c3.y) * 0.45 - wallH * 0.9);
    ctx.lineTo(c3.x, c3.y - wallH * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Scattered masonry blocks inside shell
    ctx.fillStyle = isDesert ? '#b29d79' : '#7b746a';
    for (let r = -1; r <= 1; r++) {
      ctx.fillRect(midX + r * 9 * z, midY - 4 * z + (r % 2) * 3 * z, 5 * z, 3.4 * z);
    }
    if (flash) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc((c4.x + c3.x) * 0.5, (c4.y + c3.y) * 0.5 - wallH * 0.5, 4 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    topRoofY = midY - wallH;
  }

  // Road checkpoint red-and-white striped drop-arm barrier beside checkpoint guardhouse
  if (c.isCheckpoint) {
    const postX = c3.x + 8 * z;
    const postY = c3.y + 4 * z;
    ctx.fillStyle = '#252624';
    ctx.fillRect(postX - 2.5 * z, postY - 9 * z, 5 * z, 10 * z);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3.2 * z;
    ctx.beginPath();
    ctx.moveTo(postX, postY - 7 * z);
    ctx.lineTo(postX + 26 * z, postY - 12 * z);
    ctx.stroke();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3.2 * z;
    ctx.setLineDash([5 * z, 5 * z]);
    ctx.beginPath();
    ctx.moveTo(postX, postY - 7 * z);
    ctx.lineTo(postX + 26 * z, postY - 12 * z);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Multi-stage progressive destruction overlay (Stage 2 Breached / Stage 3 Gutted)
  drawDamageOverlay(ctx, midX, midY, topRoofY, w, z, stage, sim.elapsedSec);

  // Garrison occupant pip strip above roof
  if (showGarrison) {
    const cap = c.occupantCapacity ?? 6;
    const barY = topRoofY - 12 * z;
    const totalW = cap * 6.0 * z;
    ctx.fillStyle = 'rgba(10, 14, 12, 0.9)';
    ctx.fillRect(midX - totalW * 0.5 - 3, barY - 5 * z, totalW + 6, 9 * z);
    for (let k = 0; k < cap; k++) {
      ctx.fillStyle =
        k < occCount
          ? c.garrisonTeam === 'player'
            ? '#5cd69a'
            : '#ef6054'
          : 'rgba(160, 165, 155, 0.25)';
      ctx.fillRect(midX - totalW * 0.5 + k * 6.0 * z, barY - 3 * z, 4.4 * z, 5 * z);
    }
  }
}
