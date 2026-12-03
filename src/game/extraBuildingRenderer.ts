import {
  drawCylinderTower,
  drawIsoPrism,
  drawPitchedRoof,
  drawWallWindows,
} from './buildingPrimitives';
import { buildingOffsetToScreen, type CameraState } from './iso';
import type { BuildingDamageStage, BuildingStyle, CoverObject } from './types';

const C = {
  concL: '#8a8880',
  concR: '#5f5e57',
  roof: '#5c5f5d',
  brickL: '#96685a',
  brickR: '#6a4a3e',
  woodL: '#8f7350',
  woodR: '#66503a',
  stoneL: '#a09a8e',
  stoneR: '#736e64',
  glassL: '#7d9cb2',
  glassR: '#4d6c82',
  whiteL: '#d6d1c5',
  whiteR: '#a29d92',
  rustL: '#8f5138',
  rustR: '#63382a',
  steel: '#9aa3ab',
  steelD: '#5b646c',
  dark: '#2d2a26',
  grassL: '#77814e',
  grassR: '#525c37',
  sandL: '#c2ac7f',
  gold: '#c8a34e',
  red: '#a03a2e',
};

function drawPole(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number },
  color: string,
  width: number,
  z: number
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.9, width * z);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function drawCrescent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  z: number,
  color: string
): void {
  const R = r * z;
  const a = Math.PI * 0.55;
  const p1x = cx + R * Math.cos(-a);
  const p1y = cy + R * Math.sin(-a);
  const p2x = cx + R * Math.cos(a);
  const p2y = cy + R * Math.sin(a);
  const half = Math.hypot(p2x - p1x, p2y - p1y) / 2;
  const r2 = half * 1.08;
  const mx = (p1x + p2x) / 2;
  const my = (p1y + p2y) / 2;
  const cx2 = mx - Math.sqrt(r2 * r2 - half * half);
  const aTip = Math.atan2(p2y - my, p2x - cx2);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, R, -a, a, false);
  ctx.arc(cx2, my, r2, aTip, -aTip, true);
  ctx.closePath();
  ctx.fill();
}

function drawBarrelRoof(
  ctx: CanvasRenderingContext2D,
  p: {
    b1: { x: number; y: number };
    b2: { x: number; y: number };
    b3: { x: number; y: number };
    b4: { x: number; y: number };
    hPx: number;
  },
  lift: number,
  z: number,
  color: string
): void {
  const N = 18;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const fx = p.b4.x + (p.b3.x - p.b4.x) * t;
    const fy = p.b4.y + (p.b3.y - p.b4.y) * t - p.hPx - Math.sin(Math.PI * t) * lift * z;
    if (i === 0) ctx.moveTo(fx, fy);
    else ctx.lineTo(fx, fy);
  }
  for (let i = N; i >= 0; i--) {
    const t = i / N;
    const bx = p.b1.x + (p.b2.x - p.b1.x) * t;
    const by = p.b1.y + (p.b2.y - p.b1.y) * t - p.hPx - Math.sin(Math.PI * t) * lift * z;
    ctx.lineTo(bx, by);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 18, 16, 0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.stroke();
}

function drawDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  z: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(20,18,16,0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.beginPath();
  ctx.arc(cx, cy, r * z, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * Renders any of the 36 expanded building archetypes (Military, Religious, Transport,
 * Commercial, Recreation, Agricultural, Heavy Industrial) at world position (c.x, c.y).
 * Returns the screen Y coordinate of the building's roof peak if handled, or null if
 * the style belongs to the core 39 styles rendered in buildingRenderer.ts.
 */
export function drawExtraBuildingStyle(
  ctx: CanvasRenderingContext2D,
  style: BuildingStyle,
  c: CoverObject,
  camera: CameraState,
  vw: number,
  vh: number,
  midY: number,
  heightMult: number,
  flash: boolean,
  stage: BuildingDamageStage
): number | null {
  const z = camera.zoom;
  const ox = c.x;
  const oy = c.y;

  const pt = (dx: number, dy: number, wz: number) =>
    buildingOffsetToScreen(ox, oy, dx, dy, wz * heightMult, camera, vw, vh);

  const prism = (
    dx: number,
    dy: number,
    pw: number,
    ph: number,
    baseZ: number,
    ht: number,
    left: string,
    right: string,
    roof: string
  ) =>
    drawIsoPrism(
      ctx,
      ox + dx,
      oy + dy,
      pw,
      ph,
      baseZ * heightMult,
      ht * heightMult,
      camera,
      vw,
      vh,
      left,
      right,
      roof
    );

  const winz = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    hPx: number,
    floors: number,
    cols: number,
    tint = '#1b2024',
    allowFlash = true
  ) => drawWallWindows(ctx, a, b, hPx, floors, cols, z, allowFlash && flash, stage, tint);

  const roofP = (
    dx: number,
    dy: number,
    pw: number,
    ph: number,
    wall: number,
    ridge: number,
    sun: string,
    shade: string,
    gable: string
  ) =>
    drawPitchedRoof(
      ctx,
      ox + dx,
      oy + dy,
      pw,
      ph,
      wall * heightMult,
      ridge * heightMult,
      camera,
      vw,
      vh,
      sun,
      shade,
      gable
    );

  const cyl = (
    cx: number,
    cy: number,
    r: number,
    ht: number,
    body: string,
    shade: string,
    cap: string
  ) => drawCylinderTower(ctx, cx, cy, r, ht * heightMult, z, body, shade, cap);

  const crate = (
    dx: number,
    dy: number,
    size: number,
    ht: number,
    left: string,
    right: string,
    roof: string
  ) =>
    drawIsoPrism(
      ctx,
      ox + dx,
      oy + dy,
      size,
      size * 0.7,
      0,
      ht * heightMult,
      camera,
      vw,
      vh,
      left,
      right,
      roof
    );

  const pyramid = (
    dx: number,
    dy: number,
    pw: number,
    ph: number,
    baseZ: number,
    ht: number,
    left: string,
    right: string,
    back: string
  ) => {
    const b1 = pt(dx - pw * 0.5, dy - ph * 0.5, baseZ);
    const b2 = pt(dx + pw * 0.5, dy - ph * 0.5, baseZ);
    const b3 = pt(dx + pw * 0.5, dy + ph * 0.5, baseZ);
    const b4 = pt(dx - pw * 0.5, dy + ph * 0.5, baseZ);
    const apex = pt(dx, dy, baseZ + ht);
    ctx.lineWidth = Math.max(0.8, 1.05 * z);
    ctx.strokeStyle = 'rgba(18, 19, 17, 0.68)';
    ctx.fillStyle = back;
    ctx.beginPath();
    ctx.moveTo(b1.x, b1.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b1.x, b1.y);
    ctx.lineTo(b4.x, b4.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = left;
    ctx.beginPath();
    ctx.moveTo(b4.x, b4.y);
    ctx.lineTo(b3.x, b3.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = right;
    ctx.beginPath();
    ctx.moveTo(b3.x, b3.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  switch (style) {
    // =========================================================================
    // MILITARY (7)
    // =========================================================================
    case 'barracks': {
      const a = prism(-4, -8, 86, 34, 0, 38, C.concL, C.concR, C.roof);
      const b = prism(8, 14, 56, 26, 0, 38, C.concL, C.concR, C.roof);
      winz(a.b4, a.b3, a.hPx, 2, 6);
      winz(a.b3, a.b2, a.hPx, 2, 4, '#1b2024', false);
      winz(b.b4, b.b3, b.hPx, 2, 4);
      if (stage !== 'gutted') {
        const fp = pt(-42, -26, 38);
        drawPole(ctx, pt(-42, -26, 0), fp, '#6a6a66', 1.4, z);
        ctx.fillStyle = '#8f3a30';
        ctx.beginPath();
        ctx.moveTo(fp.x, fp.y);
        ctx.lineTo(fp.x + 12 * z, fp.y + 3 * z);
        ctx.lineTo(fp.x, fp.y + 7 * z);
        ctx.closePath();
        ctx.fill();
      }
      return midY - 38 * heightMult * z;
    }

    case 'command_post': {
      const p = prism(0, 0, 66, 48, 0, 40, C.concL, C.concR, '#6d6f68');
      winz(p.b4, p.b3, p.hPx, 2, 5, '#3d4a2f');
      winz(p.b3, p.b2, p.hPx, 2, 3, '#33402a', false);
      if (stage !== 'gutted') {
        for (const [ax, ay] of [
          [-14, -12],
          [2, -16],
          [16, -8],
        ] as const) {
          const base = pt(ax, ay, 40);
          const top = pt(ax, ay, 58);
          drawPole(ctx, base, top, '#4a4d4a', 1.3, z);
          drawPole(
            ctx,
            { x: top.x - 4 * z, y: top.y + 4 * z },
            { x: top.x + 4 * z, y: top.y + 4 * z },
            '#4a4d4a',
            1.1,
            z
          );
        }
      }
      for (let i = 0; i < 5; i++) {
        const sx = -26 + i * 12;
        const s = pt(sx, 34 - Math.abs(i - 2) * 2, 0);
        ctx.fillStyle = '#9d9276';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 6 * z, 3.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 46 * heightMult * z;
    }

    case 'armory': {
      const p = prism(0, 0, 56, 42, 0, 34, '#7d7b72', '#54534c', '#4e514f');
      if (stage !== 'gutted') {
        for (const vx of [-16, 0, 16]) {
          prism(vx, -8, 8, 6, 34, 6, '#6a6a62', '#4c4b45', '#5a5d5a');
        }
      }
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      const wdx = p.b3.x - p.b4.x;
      const wdy = p.b3.y - p.b4.y;
      const wlen = Math.hypot(wdx, wdy) || 1;
      const gW = 9 * z;
      const gH = 22 * heightMult * z;
      const ux = (wdx / wlen) * gW;
      const uy = (wdy / wlen) * gW;
      ctx.fillStyle = '#33322e';
      ctx.beginPath();
      ctx.moveTo(gb.x - ux, gb.y - uy);
      ctx.lineTo(gb.x + ux, gb.y + uy);
      ctx.lineTo(gb.x + ux, gb.y + uy - gH);
      ctx.lineTo(gb.x - ux, gb.y - uy - gH);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#55534c';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      for (const gt of [-0.45, 0, 0.45]) {
        ctx.beginPath();
        ctx.moveTo(gb.x + ux * 2 * gt, gb.y + uy * 2 * gt);
        ctx.lineTo(gb.x + ux * 2 * gt, gb.y + uy * 2 * gt - gH);
        ctx.stroke();
      }
      if (flash) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(gb.x, gb.y - gH * 0.6, 3.6 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 38 * heightMult * z;
    }

    case 'ammo_dump': {
      for (const [bx, by] of [
        [-22, -8],
        [2, 6],
        [24, -6],
      ] as const) {
        const b = prism(bx, by, 28, 20, 0, 14, C.grassL, C.grassR, '#5d6740');
        ctx.fillStyle = '#c8a72e';
        ctx.beginPath();
        ctx.moveTo(b.b4.x, b.b4.y - 4 * heightMult * z);
        ctx.lineTo(b.b3.x, b.b3.y - 4 * heightMult * z);
        ctx.lineTo(b.b3.x, b.b3.y - 8 * heightMult * z);
        ctx.lineTo(b.b4.x, b.b4.y - 8 * heightMult * z);
        ctx.closePath();
        ctx.fill();
        crate(bx + 8, by + 14, 8, 7, '#7a6a45', '#5b4e33', '#8a7a50');
      }
      return midY - 16 * heightMult * z;
    }

    case 'checkpoint': {
      const hut = prism(-10, -4, 26, 22, 0, 20, C.concL, C.concR, C.roof);
      winz(hut.b4, hut.b3, hut.hPx, 1, 2);
      const bA = pt(8, 20, 12);
      const bB = pt(30, 12, 12);
      drawPole(ctx, pt(8, 20, 0), bA, '#6a6a66', 1.6, z);
      drawPole(ctx, pt(30, 12, 0), bB, '#6a6a66', 1.6, z);
      drawPole(ctx, bA, bB, '#c9c4b8', 2.2, z);
      ctx.strokeStyle = '#a03a2e';
      ctx.lineWidth = Math.max(1, 2.2 * z);
      ctx.beginPath();
      ctx.moveTo(bA.x + (bB.x - bA.x) * 0.2, bA.y + (bB.y - bA.y) * 0.2);
      ctx.lineTo(bA.x + (bB.x - bA.x) * 0.35, bA.y + (bB.y - bA.y) * 0.35);
      ctx.moveTo(bA.x + (bB.x - bA.x) * 0.55, bA.y + (bB.y - bA.y) * 0.55);
      ctx.lineTo(bA.x + (bB.x - bA.x) * 0.7, bA.y + (bB.y - bA.y) * 0.7);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const s = pt(-24 + i * 10, 22 - (i % 2) * 2, 0);
        ctx.fillStyle = '#9d9276';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 5.4 * z, 3 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 22 * heightMult * z;
    }

    case 'motor_pool': {
      crate(-18, 4, 26, 10, '#4a4d45', '#35372f', '#565a50');
      crate(16, 8, 30, 11, '#5a5d52', '#414439', '#666a5c');
      for (const [px, py] of [
        [-38, -22],
        [38, -22],
        [-38, 22],
        [38, 22],
      ] as const) {
        drawPole(ctx, pt(px, py, 0), pt(px, py, 30), '#7a7a72', 2.4, z);
      }
      prism(0, 0, 84, 52, 30, 8, '#8a8880', '#6a6a62', '#757876');
      for (const [dx, dy] of [
        [-14, 18],
        [22, 22],
      ] as const) {
        const s = pt(dx, dy, 0);
        ctx.fillStyle = '#4a4438';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 4 * z, 2.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 38 * heightMult * z;
    }

    case 'field_hospital': {
      for (const tx of [-24, 2, 28]) {
        roofP(tx, 2, 22, 18, 8, 12, C.whiteL, C.whiteR, C.whiteL);
      }
      const front = pt(2, 12, 6);
      ctx.fillStyle = '#a03a2e';
      ctx.fillRect(front.x - 1.6 * z, front.y - 6 * z, 3.2 * z, 8 * z);
      ctx.fillRect(front.x - 4 * z, front.y - 4 * z, 8 * z, 3.2 * z);
      crate(32, 18, 9, 6, C.whiteL, C.whiteR, C.whiteR);
      return midY - 22 * heightMult * z;
    }

    // =========================================================================
    // RELIGIOUS (4)
    // =========================================================================
    case 'chapel': {
      prism(4, 2, 34, 24, 0, 20, C.stoneL, C.stoneR, '#8a857a');
      roofP(4, 2, 34, 24, 20, 16, '#7d6b52', '#5d4f3c', '#8a7a60');
      prism(-16, -14, 9, 9, 0, 30, C.stoneL, C.stoneR, '#8a857a');
      if (stage !== 'gutted') {
        pyramid(-16, -14, 9, 9, 30, 12, '#7d6b52', '#5d4f3c', '#4e4335');
        const cb = pt(-16, -14, 48);
        drawPole(ctx, cb, { x: cb.x, y: cb.y - 9 * z }, '#4a463e', 1.4, z);
        drawPole(
          ctx,
          { x: cb.x - 3 * z, y: cb.y - 6.5 * z },
          { x: cb.x + 3 * z, y: cb.y - 6.5 * z },
          '#4a463e',
          1.2,
          z
        );
      }
      const w1 = pt(12, 14, 10);
      ctx.fillStyle = flash ? '#fde047' : '#3a4a5c';
      ctx.fillRect(w1.x - 2 * z, w1.y - 5 * z, 4 * z, 9 * z);
      return midY - 46 * heightMult * z;
    }

    case 'minaret': {
      const base = pt(0, 4, 0);
      cyl(base.x, base.y, 9, 72, C.sandL, '#a08a62', '#b8a67c');
      const bal = pt(0, 4, 48);
      prism(0, 4, 13, 13, 44, 4, '#b8a67c', '#9a8560', '#c5b48a');
      ctx.strokeStyle = '#8a744e';
      ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath();
      ctx.ellipse(bal.x, bal.y - 4 * z, 12.5 * z, 6 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (stage !== 'gutted') {
        const tip = pt(0, 4, 74);
        drawPole(ctx, pt(0, 4, 72), tip, '#8a744e', 1.3, z);
        drawCrescent(ctx, tip.x + 2.2 * z, tip.y - 8.5 * z, 6, z, '#c8a34e');
      }
      if (flash) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(bal.x, bal.y - 6 * z, 3.6 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 76 * heightMult * z;
    }

    case 'mausoleum': {
      const p = prism(0, -2, 36, 28, 0, 22, C.stoneL, C.stoneR, '#8a857a');
      const dc = pt(0, -2, 22);
      drawDome(ctx, dc.x, dc.y, 12, z, '#8f887a');
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      ctx.fillStyle = flash ? '#fde047' : '#3a3833';
      ctx.beginPath();
      ctx.arc(gb.x, gb.y - 8 * z, 5 * z, Math.PI, 0);
      ctx.lineTo(gb.x + 5 * z, gb.y);
      ctx.lineTo(gb.x - 5 * z, gb.y);
      ctx.closePath();
      ctx.fill();
      for (const [hx, hy] of [
        [-32, 16],
        [-26, 22],
        [30, 18],
        [36, 12],
        [-2, 28],
        [14, 30],
      ] as const) {
        crate(hx, hy, 9, 9, '#9a948a', '#6e6a61', '#7d786d');
      }
      return midY - 34 * heightMult * z;
    }

    case 'monastery': {
      ctx.fillStyle = '#8b8676';
      ctx.beginPath();
      const c1 = pt(-30, -8, 0);
      const c2 = pt(30, -8, 0);
      const c3 = pt(30, 24, 0);
      const c4 = pt(-30, 24, 0);
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c4.x, c4.y);
      ctx.closePath();
      ctx.fill();
      const back = prism(0, -24, 84, 26, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      const lw = prism(-34, 6, 22, 46, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      const rw = prism(34, 6, 22, 46, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      winz(back.b4, back.b3, back.hPx, 3, 6);
      winz(lw.b4, lw.b3, lw.hPx, 3, 2);
      winz(rw.b4, rw.b3, rw.hPx, 3, 2, '#1b2024', false);
      prism(0, 6, 14, 14, 0, 62, C.stoneL, C.stoneR, '#8a857a');
      if (stage !== 'gutted') {
        roofP(0, 6, 14, 14, 62, 10, '#7d6b52', '#5d4f3c', '#8a7a60');
        const cb = pt(0, 6, 80);
        drawPole(ctx, cb, { x: cb.x, y: cb.y - 8 * z }, '#4a463e', 1.4, z);
        drawPole(
          ctx,
          { x: cb.x - 2.6 * z, y: cb.y - 5.8 * z },
          { x: cb.x + 2.6 * z, y: cb.y - 5.8 * z },
          '#4a463e',
          1.2,
          z
        );
      }
      return midY - 72 * heightMult * z;
    }

    // =========================================================================
    // TRANSPORT (5)
    // =========================================================================
    case 'bus_depot': {
      const shed = prism(0, 0, 84, 50, 0, 24, '#9a968c', '#6e6a61', '#7d7a70');
      drawBarrelRoof(ctx, shed, 13 * heightMult, z, '#6e6a61');
      crate(-18, 6, 30, 11, '#b8b4a8', '#8a867c', '#c5c1b5');
      crate(18, 10, 30, 11, '#9aa8b0', '#6e7c84', '#a8b4bc');
      winz(shed.b4, shed.b3, shed.hPx, 1, 5, '#2e3a44');
      return midY - 37 * heightMult * z;
    }

    case 'parking_garage': {
      const levels = stage === 'gutted' ? 2 : 3;
      for (let lvl = 0; lvl < levels; lvl++) {
        const base = lvl * 17;
        for (const [px, py] of [
          [-34, -26],
          [34, -26],
          [-34, 26],
          [34, 26],
        ] as const) {
          drawPole(ctx, pt(px, py, base), pt(px, py, base + 17), '#8a8880', 2, z);
        }
        prism(0, 0, 78, 60, base + 17, 5, '#9a968c', '#736e64', '#8a867c');
        if (lvl < levels - 1) {
          crate(-14, -8, 16, 7, '#7d5a4a', '#5b4238', '#8a6552');
          crate(16, 6, 16, 7, '#4e6a7d', '#3a4f5c', '#5a7688');
        }
      }
      drawPole(ctx, pt(30, 30, 0), pt(40, 22, 20), '#c8a72e', 2, z);
      return midY - (levels * 17 + 6) * heightMult * z;
    }

    case 'metro_entrance': {
      const can = prism(-2, -4, 30, 20, 0, 16, C.glassL, C.glassR, '#5d7a8c');
      winz(can.b4, can.b3, can.hPx, 1, 3, '#274050');
      for (let s = 0; s < 4; s++) {
        const st = pt(8 + s * 5, 12 + s * 4, -2 - s * 1.5);
        ctx.fillStyle = s % 2 === 0 ? '#8a8880' : '#6e6a61';
        ctx.fillRect(st.x - 6 * z, st.y - 2 * z, 12 * z, 4 * z);
      }
      const sb = pt(-22, 8, 0);
      drawPole(ctx, sb, { x: sb.x, y: sb.y - 18 * z }, '#4a4d4a', 1.4, z);
      ctx.fillStyle = '#2e5a8a';
      ctx.fillRect(sb.x - 6 * z, sb.y - 30 * z, 12 * z, 12 * z);
      return midY - 20 * heightMult * z;
    }

    case 'lighthouse': {
      const base = pt(0, 0, 0);
      const segs = stage === 'gutted' ? 3 : 4;
      for (let s = 0; s < segs; s++) {
        cyl(
          base.x,
          base.y - s * 17 * heightMult * z,
          9 - s * 0.5,
          17,
          s % 2 === 0 ? C.whiteL : C.red,
          s % 2 === 0 ? '#a8a49a' : '#7a2c24',
          s % 2 === 0 ? '#c5c1b5' : '#b8564a'
        );
      }
      const galZ = segs * 17;
      const gal = pt(0, 0, galZ);
      ctx.strokeStyle = '#4a4d4a';
      ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath();
      ctx.ellipse(gal.x, gal.y, 12 * z, 5.6 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (stage !== 'gutted') {
        ctx.fillStyle = '#33322e';
        ctx.fillRect(gal.x - 5 * z, gal.y - 12 * z, 10 * z, 10 * z);
        ctx.fillStyle = '#f5d97a';
        ctx.fillRect(gal.x - 3.4 * z, gal.y - 10.4 * z, 6.8 * z, 6.8 * z);
        ctx.fillStyle = 'rgba(245, 217, 122, 0.22)';
        ctx.beginPath();
        ctx.moveTo(gal.x + 5 * z, gal.y - 7 * z);
        ctx.lineTo(gal.x + 30 * z, gal.y - 22 * z);
        ctx.lineTo(gal.x + 30 * z, gal.y - 4 * z);
        ctx.closePath();
        ctx.fill();
      }
      return midY - (galZ + 12) * heightMult * z;
    }

    case 'control_tower': {
      prism(0, 0, 18, 18, 0, 50, C.concL, C.concR, '#6a6a62');
      const cab = prism(0, 0, 30, 24, 50, 13, '#8a8880', '#5f5e57', '#4d6c82');
      winz(cab.b4, cab.b3, cab.hPx + 2, 1, 4, '#5b8db2');
      if (stage !== 'gutted') {
        const mast = pt(0, 0, 63);
        drawPole(ctx, mast, { x: mast.x, y: mast.y - 12 * z }, '#4a4d4a', 1.3, z);
        drawPole(
          ctx,
          { x: mast.x - 8 * z, y: mast.y - 8 * z },
          { x: mast.x + 8 * z, y: mast.y - 8 * z },
          '#8a5a3a',
          2,
          z
        );
      }
      return midY - 68 * heightMult * z;
    }

    // =========================================================================
    // COMMERCIAL (5)
    // =========================================================================
    case 'hotel': {
      const p = prism(0, 0, 80, 56, 0, 74, C.brickL, C.brickR, '#58534d');
      winz(p.b4, p.b3, p.hPx, 4, 6, '#26303a');
      winz(p.b3, p.b2, p.hPx, 4, 4, '#202830', false);
      for (let f = 1; f <= 3; f++) {
        const y = p.b3.y - (p.hPx * f) / 4;
        drawPole(ctx, { x: p.b4.x, y: p.b4.y - (p.hPx * f) / 4 }, { x: p.b3.x, y }, '#5a463c', 1, z);
      }
      if (stage !== 'gutted') {
        const sign = pt(0, 0, 80);
        ctx.strokeStyle = '#c8a34e';
        ctx.lineWidth = Math.max(0.9, 1.6 * z);
        ctx.strokeRect(sign.x - 16 * z, sign.y - 18 * z, 32 * z, 12 * z);
      }
      return midY - 80 * heightMult * z;
    }

    case 'bank': {
      const p = prism(0, 0, 60, 44, 0, 42, C.stoneL, C.stoneR, '#8a857a');
      for (let i = 0; i < 4; i++) {
        const fx = p.b4.x + ((p.b3.x - p.b4.x) * (i + 0.5)) / 4;
        const fy = p.b4.y + ((p.b3.y - p.b4.y) * (i + 0.5)) / 4;
        drawPole(ctx, { x: fx, y: fy - 1 * z }, { x: fx, y: fy - 34 * heightMult * z }, '#c5c0b4', 3, z);
      }
      const ped = pt(0, 22, 42);
      ctx.fillStyle = '#b0aa9c';
      ctx.beginPath();
      ctx.moveTo(ped.x, ped.y - 10 * z);
      ctx.lineTo(p.b3.x + 2 * z, p.b3.y - p.hPx + 2 * z);
      ctx.lineTo(p.b4.x - 2 * z, p.b4.y - p.hPx + 2 * z);
      ctx.closePath();
      ctx.fill();
      const vb = { x: (p.b3.x + p.b2.x) * 0.5, y: (p.b3.y + p.b2.y) * 0.5 - 14 * heightMult * z };
      ctx.fillStyle = flash ? '#fde047' : '#3a3833';
      ctx.beginPath();
      ctx.ellipse(vb.x, vb.y, 6 * z, 6 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      return midY - 46 * heightMult * z;
    }

    case 'supermarket': {
      const p = prism(0, 0, 90, 58, 0, 26, '#b0aa9c', '#807a6e', '#757876');
      ctx.fillStyle = '#3f6a8a';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 18 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 18 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 26 * heightMult * z);
      ctx.lineTo(p.b4.x, p.b4.y - 26 * heightMult * z);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = flash ? '#fde047' : '#a8c8d8';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 4 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 4 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 14 * heightMult * z);
      ctx.lineTo(p.b4.x, p.b4.y - 14 * heightMult * z);
      ctx.closePath();
      ctx.fill();
      const cc = pt(34, 40, 0);
      ctx.strokeStyle = '#7a7a72';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      ctx.beginPath();
      ctx.moveTo(cc.x - 12 * z, cc.y);
      ctx.lineTo(cc.x + 12 * z, cc.y);
      ctx.moveTo(cc.x - 12 * z, cc.y);
      ctx.lineTo(cc.x - 12 * z, cc.y - 8 * z);
      ctx.moveTo(cc.x + 12 * z, cc.y);
      ctx.lineTo(cc.x + 12 * z, cc.y - 8 * z);
      ctx.stroke();
      return midY - 28 * heightMult * z;
    }

    case 'cafe': {
      const p = prism(-2, -2, 32, 26, 0, 20, C.brickL, C.brickR, '#58534d');
      winz(p.b4, p.b3, p.hPx, 1, 2, '#26303a');
      if (stage !== 'gutted') {
        for (let i = 0; i < 4; i++) {
          const t0 = {
            x: p.b4.x + ((p.b3.x - p.b4.x) * i) / 4,
            y: p.b4.y + ((p.b3.y - p.b4.y) * i) / 4 - 14 * heightMult * z,
          };
          const t1 = {
            x: p.b4.x + ((p.b3.x - p.b4.x) * (i + 1)) / 4,
            y: p.b4.y + ((p.b3.y - p.b4.y) * (i + 1)) / 4 - 14 * heightMult * z,
          };
          const out = { x: (t0.x + t1.x) / 2 + 5 * z, y: (t0.y + t1.y) / 2 + 3 * z };
          ctx.fillStyle = i % 2 === 0 ? '#a03a2e' : '#c9c4b8';
          ctx.beginPath();
          ctx.moveTo(t0.x, t0.y);
          ctx.lineTo(t1.x, t1.y);
          ctx.lineTo(out.x, out.y);
          ctx.closePath();
          ctx.fill();
        }
        const um = pt(22, 18, 0);
        drawPole(ctx, um, { x: um.x, y: um.y - 16 * z }, '#4a4d4a', 1.2, z);
        ctx.strokeStyle = '#3f6a4a';
        ctx.lineWidth = Math.max(0.9, 1.6 * z);
        ctx.beginPath();
        ctx.ellipse(um.x, um.y - 16 * z, 8 * z, 4 * z, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      return midY - 22 * heightMult * z;
    }

    case 'auto_garage': {
      const p = prism(0, 0, 52, 38, 0, 24, '#7d7a70', '#57544c', '#63666a');
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      const doorH = 19 * heightMult * z;
      ctx.fillStyle = '#4a4640';
      ctx.fillRect(gb.x - 11 * z, gb.y - 20 * heightMult * z, 22 * z, doorH);
      ctx.strokeStyle = '#2e2c28';
      ctx.lineWidth = Math.max(0.8, 1 * z);
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(gb.x - 11 * z, gb.y - 20 * heightMult * z + (i * doorH) / 5);
        ctx.lineTo(gb.x + 11 * z, gb.y - 20 * heightMult * z + (i * doorH) / 5);
        ctx.stroke();
      }
      crate(-30, 22, 16, 7, '#4a4438', '#38332a', '#565043');
      for (const [tx, ty] of [
        [34, 20],
        [36, 15],
        [35, 10],
      ] as const) {
        const s = pt(tx, ty, 0);
        ctx.fillStyle = '#2e2c28';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 4 * z, 2.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 26 * heightMult * z;
    }

    // =========================================================================
    // RECREATION (4)
    // =========================================================================
    case 'stadium': {
      const mid = pt(0, 0, 0);
      ctx.fillStyle = '#9a968c';
      ctx.beginPath();
      ctx.ellipse(mid.x, mid.y, 56 * z, 30 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,18,16,0.6)';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      ctx.stroke();
      ctx.fillStyle = '#4e7a4a';
      ctx.beginPath();
      ctx.ellipse(mid.x, mid.y, 36 * z, 17 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const [px, py] of [
        [-52, -14],
        [52, -14],
        [-52, 14],
        [52, 14],
      ] as const) {
        const b = pt(px, py, 0);
        const t = pt(px, py, 40);
        drawPole(ctx, b, t, '#5b646c', 1.6, z);
        if (stage !== 'gutted') {
          ctx.fillStyle = '#e8e4d8';
          ctx.fillRect(t.x - 4 * z, t.y - 3 * z, 8 * z, 4 * z);
        }
      }
      return midY - 36 * heightMult * z;
    }

    case 'gymnasium': {
      const p = prism(0, 0, 72, 46, 0, 30, '#b0aa9c', '#807a6e', '#8a867c');
      drawBarrelRoof(ctx, p, 16 * heightMult, z, '#8f8a7e');
      ctx.fillStyle = flash ? '#fde047' : '#a8c8d8';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 22 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 22 * heightMult * z);
      ctx.lineTo(p.b3.x, p.b3.y - 27 * heightMult * z);
      ctx.lineTo(p.b4.x, p.b4.y - 27 * heightMult * z);
      ctx.closePath();
      ctx.fill();
      return midY - 46 * heightMult * z;
    }

    case 'library': {
      const p = prism(0, 0, 62, 44, 0, 38, C.stoneL, C.stoneR, '#7d786d');
      winz(p.b3, p.b2, p.hPx, 2, 3);
      for (let i = 0; i < 4; i++) {
        const fx = p.b4.x + ((p.b3.x - p.b4.x) * (i + 0.5)) / 4;
        const fy = p.b4.y + ((p.b3.y - p.b4.y) * (i + 0.5)) / 4;
        drawPole(ctx, { x: fx, y: fy - 1 * z }, { x: fx, y: fy - 28 * heightMult * z }, '#c5c0b4', 2.6, z);
      }
      const ped = pt(0, 22, 38);
      ctx.fillStyle = '#b0aa9c';
      ctx.beginPath();
      ctx.moveTo(ped.x, ped.y - 9 * z);
      ctx.lineTo(p.b3.x + 2 * z, p.b3.y - p.hPx + 2 * z);
      ctx.lineTo(p.b4.x - 2 * z, p.b4.y - p.hPx + 2 * z);
      ctx.closePath();
      ctx.fill();
      for (let s = 0; s < 3; s++) {
        const st = pt(0, 26 + s * 3, 0);
        ctx.fillStyle = s % 2 === 0 ? '#a8a296' : '#8f897d';
        ctx.fillRect(st.x - (24 - s * 2) * z, st.y - 2 * z, (48 - s * 4) * z, 3 * z);
      }
      return midY - 44 * heightMult * z;
    }

    case 'bathhouse': {
      prism(0, 2, 44, 32, 0, 20, C.sandL, '#a08a62', '#b3a67e');
      for (const [dx, dy, r] of [
        [-12, -4, 8],
        [4, -8, 6],
        [14, 0, 7],
      ] as const) {
        const dc = pt(dx, dy, 20);
        drawDome(ctx, dc.x, dc.y, r, z, '#c2ac7f');
      }
      const ch = pt(-20, 8, 20);
      drawPole(ctx, ch, { x: ch.x, y: ch.y - 14 * heightMult * z }, '#8a6a52', 2.4, z);
      if (stage !== 'gutted') {
        for (const [sy, r] of [
          [-18, 3],
          [-24, 4],
        ] as const) {
          ctx.fillStyle = 'rgba(220,220,220,0.35)';
          ctx.beginPath();
          ctx.ellipse(ch.x, ch.y + sy * z, r * z, r * 0.7 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return midY - 30 * heightMult * z;
    }

    // =========================================================================
    // AGRICULTURAL (5)
    // =========================================================================
    case 'greenhouse': {
      for (let r = 0; r < 3; r++) {
        const g = pt(-16 + r * 14, 4, 0);
        ctx.fillStyle = '#5e8a4a';
        ctx.fillRect(g.x - 5 * z, g.y - 3 * z, 10 * z, 5 * z);
      }
      const p = prism(0, -4, 60, 34, 0, 14, '#bcd6da', '#8fb4ba', '#a8c8cc');
      roofP(0, -4, 60, 34, 14, 10, '#cde2e6', '#9fc4ca', '#bcd6da');
      winz(p.b4, p.b3, p.hPx, 1, 5, '#4a7a50');
      ctx.strokeStyle = 'rgba(240,244,240,0.85)';
      ctx.lineWidth = Math.max(0.8, 1 * z);
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y);
      ctx.lineTo(p.b3.x, p.b3.y);
      ctx.lineTo(p.b3.x, p.b3.y - p.hPx);
      ctx.lineTo(p.b4.x, p.b4.y - p.hPx);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.b3.x, p.b3.y);
      ctx.lineTo(p.b2.x, p.b2.y);
      ctx.lineTo(p.b2.x, p.b2.y - p.hPx);
      ctx.lineTo(p.b3.x, p.b3.y - p.hPx);
      ctx.closePath();
      ctx.stroke();
      return midY - 24 * heightMult * z;
    }

    case 'stable': {
      prism(0, 0, 46, 32, 0, 18, C.woodL, C.woodR, '#5d4f3c');
      roofP(0, 0, 46, 32, 18, 14, '#7d6b52', '#5d4f3c', '#6e5c46');
      for (let i = 0; i < 4; i++) {
        const fx = -20 + i * 13;
        const b = pt(fx, 26, 0);
        drawPole(ctx, b, { x: b.x, y: b.y - 9 * z }, '#6a5a42', 1.4, z);
      }
      drawPole(ctx, pt(-20, 26, 7), pt(19, 26, 7), '#6a5a42', 1.1, z);
      crate(30, 18, 9, 6, C.gold, '#a8843c', '#d4b060');
      return midY - 32 * heightMult * z;
    }

    case 'tractor_shed': {
      prism(0, -4, 42, 28, 18, 7, C.steel, C.steelD, '#8a939b');
      for (const [px, py] of [
        [-19, -14],
        [19, -14],
        [-19, 8],
        [19, 8],
      ] as const) {
        drawPole(ctx, pt(px, py, 0), pt(px, py, 18), '#6a6a62', 2, z);
      }
      crate(-6, 0, 20, 9, '#5e7a4a', '#465e36', '#6a8a54');
      crate(-6, 0, 10, 7, '#5e7a4a', '#465e36', '#6a8a54');
      const w1 = pt(-14, 6, 0);
      const w2 = pt(6, 8, 0);
      ctx.fillStyle = '#2e2c28';
      ctx.beginPath();
      ctx.ellipse(w1.x, w1.y, 5.4 * z, 3.4 * z, 0, 0, Math.PI * 2);
      ctx.ellipse(w2.x, w2.y, 3.6 * z, 2.4 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      return midY - 25 * heightMult * z;
    }

    case 'water_tower': {
      for (const [lx, ly] of [
        [-10, -6],
        [10, -6],
        [-10, 8],
        [10, 8],
      ] as const) {
        drawPole(ctx, pt(lx, ly, 0), pt(lx * 0.45, ly * 0.45, 30), '#7a6a52', 2, z);
      }
      const tank = pt(0, 0, 30);
      cyl(tank.x, tank.y, 11, 16, '#8f8578', '#665e52', '#a89e90');
      if (stage !== 'gutted') {
        pyramid(0, 0, 20, 20, 46, 7, '#6e6455', '#544c42', '#453e36');
      }
      drawPole(ctx, pt(-8, 6, 0), pt(-8, 6, 34), '#5b646c', 1, z);
      return midY - 53 * heightMult * z;
    }

    case 'haystack': {
      for (const [hx, hy, r] of [
        [-12, 2, 11],
        [10, 6, 9],
        [2, -8, 10],
      ] as const) {
        const m = pt(hx, hy, 0);
        ctx.fillStyle = C.gold;
        ctx.beginPath();
        ctx.ellipse(m.x, m.y - r * 0.7 * heightMult * z, r * z, r * 1.1 * heightMult * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,18,16,0.5)';
        ctx.lineWidth = Math.max(0.8, 1 * z);
        ctx.stroke();
        ctx.fillStyle = '#a8843c';
        ctx.beginPath();
        ctx.ellipse(
          m.x + r * 0.3 * z,
          m.y - r * 0.5 * heightMult * z,
          r * 0.4 * z,
          r * 0.6 * heightMult * z,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      return midY - 18 * heightMult * z;
    }

    // =========================================================================
    // HEAVY INDUSTRIAL (6)
    // =========================================================================
    case 'refinery_tower': {
      const b = pt(0, 6, 0);
      cyl(b.x, b.y, 9, 48, '#9a968c', '#6e6a61', '#a8a49a');
      const b2 = pt(16, -2, 0);
      cyl(b2.x, b2.y, 6, 34, '#8f8a7e', '#635e52', '#9d988c');
      for (let i = 0; i < 3; i++) {
        const py = pt(-24 + i * 8, 22, 0);
        drawPole(ctx, py, { x: py.x, y: py.y - 10 * z }, '#5b646c', 1.4, z);
      }
      drawPole(ctx, pt(-24, 22, 10), pt(0, 22, 10), '#5b646c', 1.6, z);
      const flareB = pt(-22, -14, 0);
      const flareT = pt(-22, -14, 58);
      drawPole(ctx, flareB, flareT, '#5b646c', 1.6, z);
      if (stage !== 'gutted') {
        ctx.fillStyle = '#e08a3a';
        ctx.beginPath();
        ctx.moveTo(flareT.x, flareT.y - 10 * z);
        ctx.lineTo(flareT.x + 4 * z, flareT.y - 1 * z);
        ctx.lineTo(flareT.x - 4 * z, flareT.y - 1 * z);
        ctx.closePath();
        ctx.fill();
      }
      return midY - 62 * heightMult * z;
    }

    case 'brick_kiln': {
      const p = prism(4, 4, 48, 32, 0, 28, C.brickL, C.brickR, '#6a4a3e');
      const chB = pt(-18, -12, 0);
      cyl(chB.x, chB.y, 7, 58, '#8f5a48', '#63402f', '#9a6852');
      for (const mx of [-0.25, 0.25]) {
        const gb = {
          x: p.b4.x + (p.b3.x - p.b4.x) * (0.5 + mx),
          y: p.b4.y + (p.b3.y - p.b4.y) * (0.5 + mx),
        };
        ctx.fillStyle = flash && mx < 0 ? '#fde047' : '#241f1c';
        ctx.beginPath();
        ctx.arc(gb.x, gb.y - 10 * heightMult * z, 5 * z, Math.PI, 0);
        ctx.lineTo(gb.x + 5 * z, gb.y - 1 * z);
        ctx.lineTo(gb.x - 5 * z, gb.y - 1 * z);
        ctx.closePath();
        ctx.fill();
      }
      return midY - 56 * heightMult * z;
    }

    case 'sawmill': {
      const p = prism(-8, -4, 56, 36, 0, 24, C.woodL, C.woodR, '#5d4f3c');
      roofP(-8, -4, 56, 36, 24, 10, '#7d6b52', '#5d4f3c', '#6e5c46');
      const blade = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 - 12 * heightMult * z };
      ctx.strokeStyle = '#8a939b';
      ctx.lineWidth = Math.max(0.9, 1.6 * z);
      ctx.beginPath();
      ctx.arc(blade.x, blade.y, 6 * z, 0, Math.PI * 2);
      ctx.stroke();
      for (const [lx, ly] of [
        [32, 12],
        [36, 6],
        [33, 0],
      ] as const) {
        const l = pt(lx, ly, 0);
        ctx.fillStyle = '#8a6a48';
        ctx.beginPath();
        ctx.ellipse(l.x, l.y, 7 * z, 3.6 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6e5238';
        ctx.beginPath();
        ctx.ellipse(l.x, l.y, 3 * z, 1.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return midY - 34 * heightMult * z;
    }

    case 'scrapyard': {
      crate(-20, -10, 26, 10, '#6e6a61', '#4e4a44', '#5d5952');
      crate(18, 8, 24, 8, '#7a5a48', '#58423a', '#866552');
      const mastB = pt(30, -18, 0);
      const mastT = pt(30, -18, 34);
      drawPole(ctx, mastB, mastT, '#8a5a3a', 2, z);
      drawPole(ctx, mastT, pt(8, -6, 40), '#8a5a3a', 1.6, z);
      drawPole(ctx, pt(8, -6, 40), pt(8, -6, 32), '#5b646c', 1.2, z);
      const j = pt(-6, 20, 0);
      ctx.fillStyle = '#5d5952';
      ctx.beginPath();
      ctx.moveTo(j.x - 14 * z, j.y);
      ctx.lineTo(j.x - 6 * z, j.y - 9 * z);
      ctx.lineTo(j.x + 2 * z, j.y - 5 * z);
      ctx.lineTo(j.x + 10 * z, j.y - 12 * z);
      ctx.lineTo(j.x + 16 * z, j.y);
      ctx.closePath();
      ctx.fill();
      return midY - 36 * heightMult * z;
    }

    case 'container_stack': {
      const colors: Array<[string, string, string]> = [
        [C.rustL, C.rustR, '#9a6046'],
        ['#3f6a8a', '#2d4f68', '#4a7a9a'],
        ['#4e7a4a', '#385c36', '#5a8a56'],
      ];
      const maxLvls = stage === 'gutted' ? 1 : 2;
      for (let col = 0; col < 2; col++) {
        for (let lvl = 0; lvl < maxLvls; lvl++) {
          const [l, r, t] = colors[(col + lvl) % 3];
          const cx = -14 + col * 28;
          const cy = 4 + col * 6 - lvl * 13;
          const p = prism(cx, cy, 26, 14, lvl * 12, 11, l, r, t);
          ctx.strokeStyle = 'rgba(20,18,16,0.4)';
          ctx.lineWidth = Math.max(0.7, 0.8 * z);
          for (let k = 1; k < 4; k++) {
            const fx = p.b4.x + ((p.b3.x - p.b4.x) * k) / 4;
            const fy = p.b4.y + ((p.b3.y - p.b4.y) * k) / 4;
            ctx.beginPath();
            ctx.moveTo(fx, fy);
            ctx.lineTo(fx, fy - p.hPx);
            ctx.stroke();
          }
        }
      }
      return midY - (maxLvls * 12 + 4) * heightMult * z;
    }

    case 'mine_headframe': {
      prism(0, 10, 26, 18, 0, 15, C.woodL, C.woodR, '#5d4f3c');
      const apex = pt(0, -6, 54);
      drawPole(ctx, pt(-18, 12, 0), apex, '#5b646c', 2.4, z);
      drawPole(ctx, pt(18, 12, 0), apex, '#5b646c', 2.4, z);
      drawPole(ctx, pt(-14, 4, 0), apex, '#4a525a', 1.6, z);
      drawPole(ctx, pt(14, 4, 0), apex, '#4a525a', 1.6, z);
      drawPole(ctx, pt(-9, 3, 26), pt(9, 3, 26), '#4a525a', 1.4, z);
      ctx.strokeStyle = '#4a525a';
      ctx.lineWidth = Math.max(1, 1.8 * z);
      ctx.beginPath();
      ctx.arc(apex.x, apex.y - 3 * z, 5 * z, 0, Math.PI * 2);
      ctx.stroke();
      return midY - 58 * heightMult * z;
    }

    default:
      return null;
  }
}
