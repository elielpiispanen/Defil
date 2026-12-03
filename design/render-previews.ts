import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  drawCylinderTower,
  drawIsoPrism,
  drawPitchedRoof,
  drawWallWindows,
} from '../src/game/buildingRenderer';
import { worldToIso, worldToScreen, type CameraState } from '../src/game/iso';
import { MiniCtx, blit, downsample2x, encodePng } from './miniCanvas';

type Ctx = CanvasRenderingContext2D;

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

interface Design {
  slug: string;
  label: string;
  category: string;
  w: number;
  h: number;
  floors: number;
  draw: (ctx: Ctx, cam: CameraState, vw: number, vh: number, z: number) => void;
}

function pt(x: number, y: number, wz: number, cam: CameraState, vw: number, vh: number) {
  return worldToScreen(x, y, wz, cam, vw, vh);
}

function shadow(ctx: Ctx, cam: CameraState, vw: number, vh: number, z: number, w: number, h: number): void {
  const mid = pt(0, 0, 0, cam, vw, vh);
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.beginPath();
  ctx.ellipse(mid.x + 6 * z, mid.y + 3 * z, (w * 0.62 + 10) * z, (h * 0.4 + 6) * z, 0, 0, Math.PI * 2);
  ctx.fill();
}

function prism(
  ctx: Ctx,
  cam: CameraState,
  vw: number,
  vh: number,
  z: number,
  x: number,
  y: number,
  w: number,
  h: number,
  baseZ: number,
  ht: number,
  left: string,
  right: string,
  roof: string
) {
  return drawIsoPrism(ctx, x, y, w, h, baseZ, ht, cam, vw, vh, left, right, roof);
}

function winz(
  ctx: Ctx,
  a: { x: number; y: number },
  b: { x: number; y: number },
  hPx: number,
  floors: number,
  cols: number,
  z: number,
  tint = '#1b2024'
): void {
  drawWallWindows(ctx, a, b, hPx, floors, cols, z, false, 'intact', tint);
}

function roofP(
  ctx: Ctx,
  cam: CameraState,
  vw: number,
  vh: number,
  z: number,
  x: number,
  y: number,
  w: number,
  h: number,
  wall: number,
  ridge: number,
  sun: string,
  shade: string,
  gable: string
): void {
  drawPitchedRoof(ctx, x, y, w, h, wall, ridge, cam, vw, vh, sun, shade, gable);
}

function cyl(
  ctx: Ctx,
  cx: number,
  cy: number,
  r: number,
  ht: number,
  z: number,
  body: string,
  shade: string,
  cap: string
): void {
  drawCylinderTower(ctx, cx, cy, r, ht, z, body, shade, cap);
}

function pole(
  ctx: Ctx,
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

/** 4-face pyramid cap on top of a prism footprint (proper iso faces, no hollow back). */
function pyramid(
  ctx: Ctx,
  cam: CameraState,
  vw: number,
  vh: number,
  z: number,
  x: number,
  y: number,
  w: number,
  h: number,
  baseZ: number,
  ht: number,
  left: string,
  right: string,
  back: string
): void {
  const b1 = pt(x - w * 0.5, y - h * 0.5, baseZ, cam, vw, vh);
  const b2 = pt(x + w * 0.5, y - h * 0.5, baseZ, cam, vw, vh);
  const b3 = pt(x + w * 0.5, y + h * 0.5, baseZ, cam, vw, vh);
  const b4 = pt(x - w * 0.5, y + h * 0.5, baseZ, cam, vw, vh);
  const apex = pt(x, y, baseZ + ht, cam, vw, vh);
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
}

/** Crescent (filled, opening away from the offset side). */
function crescent(ctx: Ctx, cx: number, cy: number, r: number, z: number, color: string): void {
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

/** Barrel vault roof exactly spanning a prism's roof deck corners (p from drawIsoPrism). */
function barrelRoof(
  ctx: Ctx,
  p: { b1: { x: number; y: number }; b2: { x: number; y: number }; b3: { x: number; y: number }; b4: { x: number; y: number } },
  lift: number,
  z: number,
  color: string
): void {
  const N = 18;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const fx = p.b4.x + (p.b3.x - p.b4.x) * t;
    const fy = p.b4.y + (p.b3.y - p.b4.y) * t - Math.sin(Math.PI * t) * lift * z;
    if (i === 0) ctx.moveTo(fx, fy);
    else ctx.lineTo(fx, fy);
  }
  for (let i = N; i >= 0; i--) {
    const t = i / N;
    const bx = p.b1.x + (p.b2.x - p.b1.x) * t;
    const by = p.b1.y + (p.b2.y - p.b1.y) * t - Math.sin(Math.PI * t) * lift * z;
    ctx.lineTo(bx, by);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 18, 16, 0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.stroke();
}

function dome(ctx: Ctx, cx: number, cy: number, r: number, z: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(20,18,16,0.72)';
  ctx.lineWidth = Math.max(0.8, 1.1 * z);
  ctx.beginPath();
  ctx.arc(cx, cy, r * z, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function crate(
  ctx: Ctx,
  cam: CameraState,
  vw: number,
  vh: number,
  z: number,
  x: number,
  y: number,
  size: number,
  ht: number,
  left: string,
  right: string,
  roof: string
): void {
  drawIsoPrism(ctx, x, y, size, size * 0.7, 0, ht, cam, vw, vh, left, right, roof);
}

const designs: Design[] = [
  {
    slug: 'barracks',
    label: 'Barracks',
    category: 'military',
    w: 92,
    h: 64,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 92, 64);
      const a = prism(ctx, cam, vw, vh, z, -4, -8, 86, 34, 0, 38, C.concL, C.concR, C.roof);
      const b = prism(ctx, cam, vw, vh, z, 8, 14, 56, 26, 0, 38, C.concL, C.concR, C.roof);
      winz(ctx, a.b4, a.b3, a.hPx, 2, 6, z);
      winz(ctx, a.b3, a.b2, a.hPx, 2, 4, z);
      winz(ctx, b.b4, b.b3, b.hPx, 2, 4, z);
      const fp = pt(-42, -26, 38, cam, vw, vh);
      pole(ctx, pt(-42, -26, 0, cam, vw, vh), fp, '#6a6a66', 1.4, z);
      ctx.fillStyle = '#8f3a30';
      ctx.beginPath();
      ctx.moveTo(fp.x, fp.y);
      ctx.lineTo(fp.x + 12 * z, fp.y + 3 * z);
      ctx.lineTo(fp.x, fp.y + 7 * z);
      ctx.closePath();
      ctx.fill();
    },
  },
  {
    slug: 'command-post',
    label: 'Command Post',
    category: 'military',
    w: 76,
    h: 60,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 76, 60);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 66, 48, 0, 40, C.concL, C.concR, '#6d6f68');
      winz(ctx, p.b4, p.b3, p.hPx, 2, 5, z, '#3d4a2f');
      winz(ctx, p.b3, p.b2, p.hPx, 2, 3, z, '#33402a');
      for (const [ax, ay] of [[-14, -12], [2, -16], [16, -8]] as const) {
        const base = pt(ax, ay, 40, cam, vw, vh);
        const top = pt(ax, ay, 58, cam, vw, vh);
        pole(ctx, base, top, '#4a4d4a', 1.3, z);
        pole(ctx, { x: top.x - 4 * z, y: top.y + 4 * z }, { x: top.x + 4 * z, y: top.y + 4 * z }, '#4a4d4a', 1.1, z);
      }
      for (let i = 0; i < 5; i++) {
        const sx = -26 + i * 12;
        const s = pt(sx, 34 - Math.abs(i - 2) * 2, 0, cam, vw, vh);
        ctx.fillStyle = '#9d9276';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 6 * z, 3.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'armory',
    label: 'Armory',
    category: 'military',
    w: 64,
    h: 52,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 64, 52);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 56, 42, 0, 34, '#7d7b72', '#54534c', '#4e514f');
      for (const vx of [-16, 0, 16]) {
        prism(ctx, cam, vw, vh, z, vx, -8, 8, 6, 34, 6, '#6a6a62', '#4c4b45', '#5a5d5a');
      }
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      const wdx = p.b3.x - p.b4.x;
      const wdy = p.b3.y - p.b4.y;
      const wlen = Math.hypot(wdx, wdy) || 1;
      const gW = 9 * z;
      const gH = 22 * z;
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
      ctx.lineWidth = 1.2 * z;
      for (const gt of [-0.45, 0, 0.45]) {
        ctx.beginPath();
        ctx.moveTo(gb.x + ux * 2 * gt, gb.y + uy * 2 * gt);
        ctx.lineTo(gb.x + ux * 2 * gt, gb.y + uy * 2 * gt - gH);
        ctx.stroke();
      }
    },
  },
  {
    slug: 'ammo-dump',
    label: 'Ammo Dump',
    category: 'military',
    w: 72,
    h: 56,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 72, 56);
      for (const [bx, by] of [[-22, -8], [2, 6], [24, -6]] as const) {
        const b = prism(ctx, cam, vw, vh, z, bx, by, 28, 20, 0, 14, C.grassL, C.grassR, '#5d6740');
        ctx.fillStyle = '#c8a72e';
        ctx.beginPath();
        ctx.moveTo(b.b4.x, b.b4.y - 4 * z);
        ctx.lineTo(b.b3.x, b.b3.y - 4 * z);
        ctx.lineTo(b.b3.x, b.b3.y - 8 * z);
        ctx.lineTo(b.b4.x, b.b4.y - 8 * z);
        ctx.closePath();
        ctx.fill();
        crate(ctx, cam, vw, vh, z, bx + 8, by + 14, 8, 7, '#7a6a45', '#5b4e33', '#8a7a50');
      }
    },
  },
  {
    slug: 'checkpoint',
    label: 'Checkpoint',
    category: 'military',
    w: 56,
    h: 40,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 56, 40);
      const hut = prism(ctx, cam, vw, vh, z, -10, -4, 26, 22, 0, 20, C.concL, C.concR, C.roof);
      winz(ctx, hut.b4, hut.b3, hut.hPx, 1, 2, z);
      const bA = pt(8, 20, 12, cam, vw, vh);
      const bB = pt(30, 12, 12, cam, vw, vh);
      pole(ctx, pt(8, 20, 0, cam, vw, vh), bA, '#6a6a66', 1.6, z);
      pole(ctx, pt(30, 12, 0, cam, vw, vh), bB, '#6a6a66', 1.6, z);
      pole(ctx, bA, bB, '#c9c4b8', 2.2, z);
      ctx.strokeStyle = '#a03a2e';
      ctx.lineWidth = 2.2 * z;
      ctx.beginPath();
      ctx.moveTo(bA.x + (bB.x - bA.x) * 0.2, bA.y + (bB.y - bA.y) * 0.2);
      ctx.lineTo(bA.x + (bB.x - bA.x) * 0.35, bA.y + (bB.y - bA.y) * 0.35);
      ctx.moveTo(bA.x + (bB.x - bA.x) * 0.55, bA.y + (bB.y - bA.y) * 0.55);
      ctx.lineTo(bA.x + (bB.x - bA.x) * 0.7, bA.y + (bB.y - bA.y) * 0.7);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const s = pt(-24 + i * 10, 22 - (i % 2) * 2, 0, cam, vw, vh);
        ctx.fillStyle = '#9d9276';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 5.4 * z, 3 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'motor-pool',
    label: 'Motor Pool',
    category: 'military',
    w: 96,
    h: 72,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 96, 72);
      crate(ctx, cam, vw, vh, z, -18, 4, 26, 10, '#4a4d45', '#35372f', '#565a50');
      crate(ctx, cam, vw, vh, z, 16, 8, 30, 11, '#5a5d52', '#414439', '#666a5c');
      for (const [px, py] of [[-38, -22], [38, -22], [-38, 22], [38, 22]] as const) {
        pole(ctx, pt(px, py, 0, cam, vw, vh), pt(px, py, 30, cam, vw, vh), '#7a7a72', 2.4, z);
      }
      prism(ctx, cam, vw, vh, z, 0, 0, 84, 52, 30, 8, '#8a8880', '#6a6a62', '#757876');
      for (const [dx, dy] of [[-14, 18], [22, 22]] as const) {
        const s = pt(dx, dy, 0, cam, vw, vh);
        ctx.fillStyle = '#4a4438';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 4 * z, 2.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'field-hospital',
    label: 'Field Hospital',
    category: 'military',
    w: 78,
    h: 56,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 78, 56);
      for (const tx of [-24, 2, 28]) {
        roofP(ctx, cam, vw, vh, z, tx, 2, 22, 18, 8, 12, C.whiteL, C.whiteR, C.whiteL);
      }
      const front = pt(2, 12, 6, cam, vw, vh);
      ctx.fillStyle = '#a03a2e';
      ctx.fillRect(front.x - 1.6 * z, front.y - 6 * z, 3.2 * z, 8 * z);
      ctx.fillRect(front.x - 4 * z, front.y - 4 * z, 8 * z, 3.2 * z);
      crate(ctx, cam, vw, vh, z, 32, 18, 9, 6, C.whiteL, C.whiteR, C.whiteR);
    },
  },
  {
    slug: 'chapel',
    label: 'Chapel',
    category: 'religious',
    w: 48,
    h: 44,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 48, 44);
      prism(ctx, cam, vw, vh, z, 4, 2, 34, 24, 0, 20, C.stoneL, C.stoneR, '#8a857a');
      roofP(ctx, cam, vw, vh, z, 4, 2, 34, 24, 20, 16, '#7d6b52', '#5d4f3c', '#8a7a60');
      prism(ctx, cam, vw, vh, z, -16, -14, 9, 9, 0, 30, C.stoneL, C.stoneR, '#8a857a');
      pyramid(ctx, cam, vw, vh, z, -16, -14, 9, 9, 30, 12, '#7d6b52', '#5d4f3c', '#4e4335');
      const cb = pt(-16, -14, 48, cam, vw, vh);
      pole(ctx, cb, { x: cb.x, y: cb.y - 9 * z }, '#4a463e', 1.4, z);
      pole(ctx, { x: cb.x - 3 * z, y: cb.y - 6.5 * z }, { x: cb.x + 3 * z, y: cb.y - 6.5 * z }, '#4a463e', 1.2, z);
      const w1 = pt(12, 14, 10, cam, vw, vh);
      ctx.fillStyle = '#3a4a5c';
      ctx.fillRect(w1.x - 2 * z, w1.y - 5 * z, 4 * z, 9 * z);
    },
  },
  {
    slug: 'minaret',
    label: 'Minaret',
    category: 'religious',
    w: 36,
    h: 36,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 36, 36);
      const base = pt(0, 4, 0, cam, vw, vh);
      cyl(ctx, base.x, base.y, 9, 72, z, C.sandL, '#a08a62', '#b8a67c');
      const bal = pt(0, 4, 48, cam, vw, vh);
      prism(ctx, cam, vw, vh, z, 0, 4, 13, 13, 44, 4, '#b8a67c', '#9a8560', '#c5b48a');
      ctx.strokeStyle = '#8a744e';
      ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath();
      ctx.ellipse(bal.x, bal.y - 4 * z, 12.5 * z, 6 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      const tip = pt(0, 4, 74, cam, vw, vh);
      pole(ctx, pt(0, 4, 72, cam, vw, vh), tip, '#8a744e', 1.3, z);
      crescent(ctx, tip.x + 2.2 * z, tip.y - 8.5 * z, 6, z, '#c8a34e');
    },
  },
  {
    slug: 'mausoleum',
    label: 'Mausoleum',
    category: 'religious',
    w: 52,
    h: 48,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 52, 48);
      const p = prism(ctx, cam, vw, vh, z, 0, -2, 36, 28, 0, 22, C.stoneL, C.stoneR, '#8a857a');
      void p;
      const dc = pt(0, -2, 22, cam, vw, vh);
      dome(ctx, dc.x, dc.y, 12, z, '#8f887a');
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      ctx.fillStyle = '#3a3833';
      ctx.beginPath();
      ctx.arc(gb.x, gb.y - 8 * z, 5 * z, Math.PI, 0);
      ctx.lineTo(gb.x + 5 * z, gb.y);
      ctx.lineTo(gb.x - 5 * z, gb.y);
      ctx.closePath();
      ctx.fill();
      for (const [hx, hy] of [[-32, 16], [-26, 22], [30, 18], [36, 12], [-2, 28], [14, 30]] as const) {
        crate(ctx, cam, vw, vh, z, hx, hy, 9, 9, '#9a948a', '#6e6a61', '#7d786d');
      }
    },
  },
  {
    slug: 'monastery',
    label: 'Monastery',
    category: 'religious',
    w: 104,
    h: 84,
    floors: 3,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 104, 84);
      ctx.fillStyle = '#8b8676';
      ctx.beginPath();
      const c1 = pt(-30, -8, 0, cam, vw, vh);
      const c2 = pt(30, -8, 0, cam, vw, vh);
      const c3 = pt(30, 24, 0, cam, vw, vh);
      const c4 = pt(-30, 24, 0, cam, vw, vh);
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c4.x, c4.y);
      ctx.closePath();
      ctx.fill();
      const back = prism(ctx, cam, vw, vh, z, 0, -24, 84, 26, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      const lw = prism(ctx, cam, vw, vh, z, -34, 6, 22, 46, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      const rw = prism(ctx, cam, vw, vh, z, 34, 6, 22, 46, 0, 44, C.stoneL, C.stoneR, '#8a857a');
      winz(ctx, back.b4, back.b3, back.hPx, 3, 6, z);
      winz(ctx, lw.b4, lw.b3, lw.hPx, 3, 2, z);
      winz(ctx, rw.b4, rw.b3, rw.hPx, 3, 2, z);
      const bt = prism(ctx, cam, vw, vh, z, 0, 6, 14, 14, 0, 62, C.stoneL, C.stoneR, '#8a857a');
      roofP(ctx, cam, vw, vh, z, 0, 6, 14, 14, 62, 10, '#7d6b52', '#5d4f3c', '#8a7a60');
      const cb = pt(0, 6, 80, cam, vw, vh);
      pole(ctx, cb, { x: cb.x, y: cb.y - 8 * z }, '#4a463e', 1.4, z);
      pole(ctx, { x: cb.x - 2.6 * z, y: cb.y - 5.8 * z }, { x: cb.x + 2.6 * z, y: cb.y - 5.8 * z }, '#4a463e', 1.2, z);
    },
  },
  {
    slug: 'bus-depot',
    label: 'Bus Depot',
    category: 'transport',
    w: 92,
    h: 68,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 92, 68);
      const shed = prism(ctx, cam, vw, vh, z, 0, 0, 84, 50, 0, 24, '#9a968c', '#6e6a61', '#7d7a70');
      barrelRoof(ctx, shed, 13, z, '#6e6a61');
      crate(ctx, cam, vw, vh, z, -18, 6, 30, 11, '#b8b4a8', '#8a867c', '#c5c1b5');
      crate(ctx, cam, vw, vh, z, 18, 10, 30, 11, '#9aa8b0', '#6e7c84', '#a8b4bc');
      winz(ctx, shed.b4, shed.b3, shed.hPx, 1, 5, z, '#2e3a44');
    },
  },
  {
    slug: 'parking-garage',
    label: 'Parking Garage',
    category: 'transport',
    w: 88,
    h: 76,
    floors: 3,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 88, 76);
      for (let lvl = 0; lvl < 3; lvl++) {
        const base = lvl * 17;
        for (const [px, py] of [[-34, -26], [34, -26], [-34, 26], [34, 26]] as const) {
          pole(ctx, pt(px, py, base, cam, vw, vh), pt(px, py, base + 17, cam, vw, vh), '#8a8880', 2, z);
        }
        const slab = prism(ctx, cam, vw, vh, z, 0, 0, 78, 60, base + 17, 5, '#9a968c', '#736e64', '#8a867c');
        if (lvl < 2) {
          crate(ctx, cam, vw, vh, z, -14, -8, 16, 7, '#7d5a4a', '#5b4238', '#8a6552');
          crate(ctx, cam, vw, vh, z, 16, 6, 16, 7, '#4e6a7d', '#3a4f5c', '#5a7688');
        }
        void slab;
      }
      const r0 = pt(30, 30, 0, cam, vw, vh);
      const r1 = pt(40, 22, 20, cam, vw, vh);
      ctx.strokeStyle = '#c8a72e';
      ctx.lineWidth = 2 * z;
      pole(ctx, r0, r1, '#c8a72e', 2, z);
    },
  },
  {
    slug: 'metro-entrance',
    label: 'Metro Entrance',
    category: 'transport',
    w: 44,
    h: 36,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 44, 36);
      const can = prism(ctx, cam, vw, vh, z, -2, -4, 30, 20, 0, 16, C.glassL, C.glassR, '#5d7a8c');
      winz(ctx, can.b4, can.b3, can.hPx, 1, 3, z, '#274050');
      for (let s = 0; s < 4; s++) {
        const st = pt(8 + s * 5, 12 + s * 4, -2 - s * 1.5, cam, vw, vh);
        ctx.fillStyle = s % 2 === 0 ? '#8a8880' : '#6e6a61';
        ctx.fillRect(st.x - 6 * z, st.y - 2 * z, 12 * z, 4 * z);
      }
      const sb = pt(-22, 8, 0, cam, vw, vh);
      pole(ctx, sb, { x: sb.x, y: sb.y - 18 * z }, '#4a4d4a', 1.4, z);
      ctx.fillStyle = '#2e5a8a';
      ctx.fillRect(sb.x - 6 * z, sb.y - 30 * z, 12 * z, 12 * z);
    },
  },
  {
    slug: 'lighthouse',
    label: 'Lighthouse',
    category: 'transport',
    w: 40,
    h: 40,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 40, 40);
      const base = pt(0, 0, 0, cam, vw, vh);
      for (let s = 0; s < 4; s++) {
        cyl(ctx, base.x, base.y - s * 17 * z, 9 - s * 0.5, 17, z, s % 2 === 0 ? C.whiteL : C.red, s % 2 === 0 ? '#a8a49a' : '#7a2c24', s % 2 === 0 ? '#c5c1b5' : '#b8564a');
      }
      const gal = pt(0, 0, 68, cam, vw, vh);
      ctx.strokeStyle = '#4a4d4a';
      ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath();
      ctx.ellipse(gal.x, gal.y, 12 * z, 5.6 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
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
    },
  },
  {
    slug: 'control-tower',
    label: 'Control Tower',
    category: 'transport',
    w: 44,
    h: 44,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 44, 44);
      const shaft = prism(ctx, cam, vw, vh, z, 0, 0, 18, 18, 0, 50, C.concL, C.concR, '#6a6a62');
      void shaft;
      const cab = prism(ctx, cam, vw, vh, z, 0, 0, 30, 24, 50, 13, '#8a8880', '#5f5e57', '#4d6c82');
      winz(ctx, cab.b4, cab.b3, cab.hPx + 2, 1, 4, z, '#5b8db2');
      const mast = pt(0, 0, 63, cam, vw, vh);
      pole(ctx, pt(0, 0, 63, cam, vw, vh), { x: mast.x, y: mast.y - 12 * z }, '#4a4d4a', 1.3, z);
      pole(ctx, { x: mast.x - 8 * z, y: mast.y - 8 * z }, { x: mast.x + 8 * z, y: mast.y - 8 * z }, '#8a5a3a', 2, z);
    },
  },
  {
    slug: 'hotel',
    label: 'Hotel',
    category: 'commercial',
    w: 96,
    h: 72,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 96, 72);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 80, 56, 0, 74, C.brickL, C.brickR, '#58534d');
      winz(ctx, p.b4, p.b3, p.hPx, 4, 6, z, '#26303a');
      winz(ctx, p.b3, p.b2, p.hPx, 4, 4, z, '#202830');
      for (let f = 1; f <= 3; f++) {
        const y = p.b3.y - (p.hPx * f) / 4;
        pole(ctx, { x: p.b4.x, y: p.b4.y - (p.hPx * f) / 4 }, { x: p.b3.x, y }, '#5a463c', 1, z);
      }
      const sign = pt(0, 0, 80, cam, vw, vh);
      ctx.strokeStyle = '#c8a34e';
      ctx.lineWidth = 1.6 * z;
      ctx.strokeRect(sign.x - 16 * z, sign.y - 18 * z, 32 * z, 12 * z);
    },
  },
  {
    slug: 'bank',
    label: 'Bank',
    category: 'commercial',
    w: 72,
    h: 58,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 72, 58);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 60, 44, 0, 42, C.stoneL, C.stoneR, '#8a857a');
      for (let i = 0; i < 4; i++) {
        const fx = p.b4.x + ((p.b3.x - p.b4.x) * (i + 0.5)) / 4;
        const fy = p.b4.y + ((p.b3.y - p.b4.y) * (i + 0.5)) / 4;
        pole(ctx, { x: fx, y: fy - 1 * z }, { x: fx, y: fy - 34 * z }, '#c5c0b4', 3, z);
      }
      const ped = pt(0, 22, 42, cam, vw, vh);
      ctx.fillStyle = '#b0aa9c';
      ctx.beginPath();
      ctx.moveTo(ped.x, ped.y - 10 * z);
      ctx.lineTo(p.b3.x + 2 * z, p.b3.y - p.hPx + 2 * z);
      ctx.lineTo(p.b4.x - 2 * z, p.b4.y - p.hPx + 2 * z);
      ctx.closePath();
      ctx.fill();
      const vb = { x: (p.b3.x + p.b2.x) * 0.5, y: (p.b3.y + p.b2.y) * 0.5 - 14 * z };
      ctx.fillStyle = '#3a3833';
      ctx.beginPath();
      ctx.ellipse(vb.x, vb.y, 6 * z, 6 * z, 0, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  {
    slug: 'supermarket',
    label: 'Supermarket',
    category: 'commercial',
    w: 100,
    h: 70,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 100, 70);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 90, 58, 0, 26, '#b0aa9c', '#807a6e', '#757876');
      ctx.fillStyle = '#3f6a8a';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 18 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 18 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 26 * z);
      ctx.lineTo(p.b4.x, p.b4.y - 26 * z);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#a8c8d8';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 4 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 4 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 14 * z);
      ctx.lineTo(p.b4.x, p.b4.y - 14 * z);
      ctx.closePath();
      ctx.fill();
      const cc = pt(34, 40, 0, cam, vw, vh);
      ctx.strokeStyle = '#7a7a72';
      ctx.lineWidth = 1.2 * z;
      ctx.beginPath();
      ctx.moveTo(cc.x - 12 * z, cc.y);
      ctx.lineTo(cc.x + 12 * z, cc.y);
      ctx.moveTo(cc.x - 12 * z, cc.y);
      ctx.lineTo(cc.x - 12 * z, cc.y - 8 * z);
      ctx.moveTo(cc.x + 12 * z, cc.y);
      ctx.lineTo(cc.x + 12 * z, cc.y - 8 * z);
      ctx.stroke();
    },
  },
  {
    slug: 'cafe',
    label: 'Cafe',
    category: 'commercial',
    w: 48,
    h: 40,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 48, 40);
      const p = prism(ctx, cam, vw, vh, z, -2, -2, 32, 26, 0, 20, C.brickL, C.brickR, '#58534d');
      winz(ctx, p.b4, p.b3, p.hPx, 1, 2, z, '#26303a');
      for (let i = 0; i < 4; i++) {
        const t0 = { x: p.b4.x + ((p.b3.x - p.b4.x) * i) / 4, y: p.b4.y + ((p.b3.y - p.b4.y) * i) / 4 - 14 * z };
        const t1 = { x: p.b4.x + ((p.b3.x - p.b4.x) * (i + 1)) / 4, y: p.b4.y + ((p.b3.y - p.b4.y) * (i + 1)) / 4 - 14 * z };
        const out = { x: (t0.x + t1.x) / 2 + 5 * z, y: (t0.y + t1.y) / 2 + 3 * z };
        ctx.fillStyle = i % 2 === 0 ? '#a03a2e' : '#c9c4b8';
        ctx.beginPath();
        ctx.moveTo(t0.x, t0.y);
        ctx.lineTo(t1.x, t1.y);
        ctx.lineTo(out.x, out.y);
        ctx.closePath();
        ctx.fill();
      }
      const um = pt(22, 18, 0, cam, vw, vh);
      pole(ctx, um, { x: um.x, y: um.y - 16 * z }, '#4a4d4a', 1.2, z);
      ctx.strokeStyle = '#3f6a4a';
      ctx.lineWidth = 1.6 * z;
      ctx.beginPath();
      ctx.ellipse(um.x, um.y - 16 * z, 8 * z, 4 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    },
  },
  {
    slug: 'auto-garage',
    label: 'Auto Garage',
    category: 'commercial',
    w: 64,
    h: 52,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 64, 52);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 52, 38, 0, 24, '#7d7a70', '#57544c', '#63666a');
      const gb = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 };
      ctx.fillStyle = '#4a4640';
      ctx.fillRect(gb.x - 11 * z, gb.y - 20 * z, 22 * z, 19 * z);
      ctx.strokeStyle = '#2e2c28';
      ctx.lineWidth = 1 * z;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(gb.x - 11 * z, gb.y - 20 * z + (i * 19 * z) / 5);
        ctx.lineTo(gb.x + 11 * z, gb.y - 20 * z + (i * 19 * z) / 5);
        ctx.stroke();
      }
      crate(ctx, cam, vw, vh, z, -30, 22, 16, 7, '#4a4438', '#38332a', '#565043');
      for (const [tx, ty] of [[34, 20], [36, 15], [35, 10]] as const) {
        const s = pt(tx, ty, 0, cam, vw, vh);
        ctx.fillStyle = '#2e2c28';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 4 * z, 2.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'stadium',
    label: 'Stadium',
    category: 'recreation',
    w: 116,
    h: 96,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 116, 96);
      const mid = pt(0, 0, 0, cam, vw, vh);
      ctx.fillStyle = '#9a968c';
      ctx.beginPath();
      ctx.ellipse(mid.x, mid.y, 56 * z, 30 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,18,16,0.6)';
      ctx.lineWidth = 1.2 * z;
      ctx.stroke();
      ctx.fillStyle = '#4e7a4a';
      ctx.beginPath();
      ctx.ellipse(mid.x, mid.y, 36 * z, 17 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const [px, py] of [[-52, -14], [52, -14], [-52, 14], [52, 14]] as const) {
        const b = pt(px, py, 0, cam, vw, vh);
        const t = pt(px, py, 40, cam, vw, vh);
        pole(ctx, b, t, '#5b646c', 1.6, z);
        ctx.fillStyle = '#e8e4d8';
        ctx.fillRect(t.x - 4 * z, t.y - 3 * z, 8 * z, 4 * z);
      }
    },
  },
  {
    slug: 'gymnasium',
    label: 'Gymnasium',
    category: 'recreation',
    w: 84,
    h: 60,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 84, 60);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 72, 46, 0, 30, '#b0aa9c', '#807a6e', '#8a867c');
      barrelRoof(ctx, p, 16, z, '#8f8a7e');
      ctx.fillStyle = '#a8c8d8';
      ctx.beginPath();
      ctx.moveTo(p.b4.x, p.b4.y - 22 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 22 * z);
      ctx.lineTo(p.b3.x, p.b3.y - 27 * z);
      ctx.lineTo(p.b4.x, p.b4.y - 27 * z);
      ctx.closePath();
      ctx.fill();
    },
  },
  {
    slug: 'library',
    label: 'Library',
    category: 'recreation',
    w: 76,
    h: 58,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 76, 58);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 62, 44, 0, 38, C.stoneL, C.stoneR, '#7d786d');
      winz(ctx, p.b3, p.b2, p.hPx, 2, 3, z);
      for (let i = 0; i < 4; i++) {
        const fx = p.b4.x + ((p.b3.x - p.b4.x) * (i + 0.5)) / 4;
        const fy = p.b4.y + ((p.b3.y - p.b4.y) * (i + 0.5)) / 4;
        pole(ctx, { x: fx, y: fy - 1 * z }, { x: fx, y: fy - 28 * z }, '#c5c0b4', 2.6, z);
      }
      const ped = pt(0, 22, 38, cam, vw, vh);
      ctx.fillStyle = '#b0aa9c';
      ctx.beginPath();
      ctx.moveTo(ped.x, ped.y - 9 * z);
      ctx.lineTo(p.b3.x + 2 * z, p.b3.y - p.hPx + 2 * z);
      ctx.lineTo(p.b4.x - 2 * z, p.b4.y - p.hPx + 2 * z);
      ctx.closePath();
      ctx.fill();
      for (let s = 0; s < 3; s++) {
        const st = pt(0, 26 + s * 3, 0, cam, vw, vh);
        ctx.fillStyle = s % 2 === 0 ? '#a8a296' : '#8f897d';
        ctx.fillRect(st.x - (24 - s * 2) * z, st.y - 2 * z, (48 - s * 4) * z, 3 * z);
      }
    },
  },
  {
    slug: 'bathhouse',
    label: 'Bathhouse',
    category: 'recreation',
    w: 56,
    h: 46,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 56, 46);
      const p = prism(ctx, cam, vw, vh, z, 0, 2, 44, 32, 0, 20, C.sandL, '#a08a62', '#b3a67e');
      void p;
      for (const [dx, dy, r] of [[-12, -4, 8], [4, -8, 6], [14, 0, 7]] as const) {
        const dc = pt(dx, dy, 20, cam, vw, vh);
        dome(ctx, dc.x, dc.y, r, z, '#c2ac7f');
      }
      const ch = pt(-20, 8, 20, cam, vw, vh);
      pole(ctx, ch, { x: ch.x, y: ch.y - 14 * z }, '#8a6a52', 2.4, z);
      for (const [sy, r] of [[-18, 3], [-24, 4]] as const) {
        ctx.fillStyle = 'rgba(220,220,220,0.35)';
        ctx.beginPath();
        ctx.ellipse(ch.x, ch.y + sy * z, r * z, r * 0.7 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'greenhouse',
    label: 'Greenhouse',
    category: 'agricultural',
    w: 72,
    h: 48,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 72, 48);
      for (let r = 0; r < 3; r++) {
        const g = pt(-16 + r * 14, 4, 0, cam, vw, vh);
        ctx.fillStyle = '#5e8a4a';
        ctx.fillRect(g.x - 5 * z, g.y - 3 * z, 10 * z, 5 * z);
      }
      const p = prism(ctx, cam, vw, vh, z, 0, -4, 60, 34, 0, 14, '#bcd6da', '#8fb4ba', '#a8c8cc');
      roofP(ctx, cam, vw, vh, z, 0, -4, 60, 34, 14, 10, '#cde2e6', '#9fc4ca', '#bcd6da');
      winz(ctx, p.b4, p.b3, p.hPx, 1, 5, z, '#4a7a50');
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
    },
  },
  {
    slug: 'stable',
    label: 'Stable',
    category: 'agricultural',
    w: 64,
    h: 48,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 64, 48);
      const p = prism(ctx, cam, vw, vh, z, 0, 0, 46, 32, 0, 18, C.woodL, C.woodR, '#5d4f3c');
      roofP(ctx, cam, vw, vh, z, 0, 0, 46, 32, 18, 14, '#7d6b52', '#5d4f3c', '#6e5c46');
      for (let i = 0; i < 4; i++) {
        const fx = -20 + i * 13;
        const b = pt(fx, 26, 0, cam, vw, vh);
        pole(ctx, b, { x: b.x, y: b.y - 9 * z }, '#6a5a42', 1.4, z);
      }
      pole(ctx, pt(-20, 26, 7, cam, vw, vh), pt(19, 26, 7, cam, vw, vh), '#6a5a42', 1.1, z);
      crate(ctx, cam, vw, vh, z, 30, 18, 9, 6, C.gold, '#a8843c', '#d4b060');
    },
  },
  {
    slug: 'tractor-shed',
    label: 'Tractor Shed',
    category: 'agricultural',
    w: 52,
    h: 44,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 52, 44);
      prism(ctx, cam, vw, vh, z, 0, -4, 42, 28, 18, 7, C.steel, C.steelD, '#8a939b');
      for (const [px, py] of [[-19, -14], [19, -14], [-19, 8], [19, 8]] as const) {
        pole(ctx, pt(px, py, 0, cam, vw, vh), pt(px, py, 18, cam, vw, vh), '#6a6a62', 2, z);
      }
      crate(ctx, cam, vw, vh, z, -6, 0, 20, 9, '#5e7a4a', '#465e36', '#6a8a54');
      crate(ctx, cam, vw, vh, z, -6, 0, 10, 7, '#5e7a4a', '#465e36', '#6a8a54');
      const w1 = pt(-14, 6, 0, cam, vw, vh);
      const w2 = pt(6, 8, 0, cam, vw, vh);
      ctx.fillStyle = '#2e2c28';
      ctx.beginPath();
      ctx.ellipse(w1.x, w1.y, 5.4 * z, 3.4 * z, 0, 0, Math.PI * 2);
      ctx.ellipse(w2.x, w2.y, 3.6 * z, 2.4 * z, 0, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  {
    slug: 'water-tower',
    label: 'Water Tower',
    category: 'agricultural',
    w: 40,
    h: 40,
    floors: 3,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 40, 40);
      for (const [lx, ly] of [[-10, -6], [10, -6], [-10, 8], [10, 8]] as const) {
        pole(ctx, pt(lx, ly, 0, cam, vw, vh), pt(lx * 0.45, ly * 0.45, 30, cam, vw, vh), '#7a6a52', 2, z);
      }
      const tank = pt(0, 0, 30, cam, vw, vh);
      cyl(ctx, tank.x, tank.y, 11, 16, z, '#8f8578', '#665e52', '#a89e90');
      pyramid(ctx, cam, vw, vh, z, 0, 0, 20, 20, 46, 7, '#6e6455', '#544c42', '#453e36');
      pole(ctx, pt(-8, 6, 0, cam, vw, vh), pt(-8, 6, 34, cam, vw, vh), '#5b646c', 1, z);
    },
  },
  {
    slug: 'haystack',
    label: 'Haystack',
    category: 'agricultural',
    w: 44,
    h: 40,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 44, 40);
      for (const [hx, hy, r] of [[-12, 2, 11], [10, 6, 9], [2, -8, 10]] as const) {
        const m = pt(hx, hy, 0, cam, vw, vh);
        ctx.fillStyle = C.gold;
        ctx.beginPath();
        ctx.ellipse(m.x, m.y - r * 0.7 * z, r * z, r * 1.1 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,18,16,0.5)';
        ctx.lineWidth = 1 * z;
        ctx.stroke();
        ctx.fillStyle = '#a8843c';
        ctx.beginPath();
        ctx.ellipse(m.x + r * 0.3 * z, m.y - r * 0.5 * z, r * 0.4 * z, r * 0.6 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'refinery-tower',
    label: 'Refinery Tower',
    category: 'heavy-industrial',
    w: 60,
    h: 60,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 60, 60);
      const b = pt(0, 6, 0, cam, vw, vh);
      cyl(ctx, b.x, b.y, 9, 48, z, '#9a968c', '#6e6a61', '#a8a49a');
      const b2 = pt(16, -2, 0, cam, vw, vh);
      cyl(ctx, b2.x, b2.y, 6, 34, z, '#8f8a7e', '#635e52', '#9d988c');
      for (let i = 0; i < 3; i++) {
        const py = pt(-24 + i * 8, 22, 0, cam, vw, vh);
        pole(ctx, py, { x: py.x, y: py.y - 10 * z }, '#5b646c', 1.4, z);
      }
      pole(ctx, pt(-24, 22, 10, cam, vw, vh), pt(0, 22, 10, cam, vw, vh), '#5b646c', 1.6, z);
      const flareB = pt(-22, -14, 0, cam, vw, vh);
      const flareT = pt(-22, -14, 58, cam, vw, vh);
      pole(ctx, flareB, flareT, '#5b646c', 1.6, z);
      ctx.fillStyle = '#e08a3a';
      ctx.beginPath();
      ctx.moveTo(flareT.x, flareT.y - 10 * z);
      ctx.lineTo(flareT.x + 4 * z, flareT.y - 1 * z);
      ctx.lineTo(flareT.x - 4 * z, flareT.y - 1 * z);
      ctx.closePath();
      ctx.fill();
    },
  },
  {
    slug: 'brick-kiln',
    label: 'Brick Kiln',
    category: 'heavy-industrial',
    w: 68,
    h: 52,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 68, 52);
      const p = prism(ctx, cam, vw, vh, z, 4, 4, 48, 32, 0, 28, C.brickL, C.brickR, '#6a4a3e');
      const chB = pt(-18, -12, 0, cam, vw, vh);
      cyl(ctx, chB.x, chB.y, 7, 58, z, '#8f5a48', '#63402f', '#9a6852');
      for (const mx of [-0.25, 0.25]) {
        const gb = { x: p.b4.x + (p.b3.x - p.b4.x) * (0.5 + mx), y: p.b4.y + (p.b3.y - p.b4.y) * (0.5 + mx) };
        ctx.fillStyle = '#241f1c';
        ctx.beginPath();
        ctx.arc(gb.x, gb.y - 10 * z, 5 * z, Math.PI, 0);
        ctx.lineTo(gb.x + 5 * z, gb.y - 1 * z);
        ctx.lineTo(gb.x - 5 * z, gb.y - 1 * z);
        ctx.closePath();
        ctx.fill();
      }
    },
  },
  {
    slug: 'sawmill',
    label: 'Sawmill',
    category: 'heavy-industrial',
    w: 88,
    h: 64,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 88, 64);
      const p = prism(ctx, cam, vw, vh, z, -8, -4, 56, 36, 0, 24, C.woodL, C.woodR, '#5d4f3c');
      roofP(ctx, cam, vw, vh, z, -8, -4, 56, 36, 24, 10, '#7d6b52', '#5d4f3c', '#6e5c46');
      const blade = { x: (p.b4.x + p.b3.x) * 0.5, y: (p.b4.y + p.b3.y) * 0.5 - 12 * z };
      ctx.strokeStyle = '#8a939b';
      ctx.lineWidth = 1.6 * z;
      ctx.beginPath();
      ctx.arc(blade.x, blade.y, 6 * z, 0, Math.PI * 2);
      ctx.stroke();
      for (const [lx, ly] of [[32, 12], [36, 6], [33, 0]] as const) {
        const l = pt(lx, ly, 0, cam, vw, vh);
        ctx.fillStyle = '#8a6a48';
        ctx.beginPath();
        ctx.ellipse(l.x, l.y, 7 * z, 3.6 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6e5238';
        ctx.beginPath();
        ctx.ellipse(l.x, l.y, 3 * z, 1.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },
  {
    slug: 'scrapyard',
    label: 'Scrapyard',
    category: 'heavy-industrial',
    w: 76,
    h: 60,
    floors: 1,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 76, 60);
      crate(ctx, cam, vw, vh, z, -20, -10, 26, 10, '#6e6a61', '#4e4a44', '#5d5952');
      crate(ctx, cam, vw, vh, z, 18, 8, 24, 8, '#7a5a48', '#58423a', '#866552');
      const mastB = pt(30, -18, 0, cam, vw, vh);
      const mastT = pt(30, -18, 34, cam, vw, vh);
      pole(ctx, mastB, mastT, '#8a5a3a', 2, z);
      pole(ctx, mastT, pt(8, -6, 40, cam, vw, vh), '#8a5a3a', 1.6, z);
      pole(ctx, pt(8, -6, 40, cam, vw, vh), pt(8, -6, 32, cam, vw, vh), '#5b646c', 1.2, z);
      const j = pt(-6, 20, 0, cam, vw, vh);
      ctx.fillStyle = '#5d5952';
      ctx.beginPath();
      ctx.moveTo(j.x - 14 * z, j.y);
      ctx.lineTo(j.x - 6 * z, j.y - 9 * z);
      ctx.lineTo(j.x + 2 * z, j.y - 5 * z);
      ctx.lineTo(j.x + 10 * z, j.y - 12 * z);
      ctx.lineTo(j.x + 16 * z, j.y);
      ctx.closePath();
      ctx.fill();
    },
  },
  {
    slug: 'container-stack',
    label: 'Container Stack',
    category: 'heavy-industrial',
    w: 72,
    h: 54,
    floors: 2,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 72, 54);
      const colors: Array<[string, string, string]> = [
        [C.rustL, C.rustR, '#9a6046'],
        ['#3f6a8a', '#2d4f68', '#4a7a9a'],
        ['#4e7a4a', '#385c36', '#5a8a56'],
      ];
      for (let col = 0; col < 2; col++) {
        for (let lvl = 0; lvl < 2; lvl++) {
          const [l, r, t] = colors[(col + lvl) % 3];
          const cx = -14 + col * 28;
          const cy = 4 + col * 6 - lvl * 13;
          const p = prism(ctx, cam, vw, vh, z, cx, cy, 26, 14, lvl * 12, 11, l, r, t);
          ctx.strokeStyle = 'rgba(20,18,16,0.4)';
          ctx.lineWidth = 0.8 * z;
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
    },
  },
  {
    slug: 'mine-headframe',
    label: 'Mine Headframe',
    category: 'heavy-industrial',
    w: 56,
    h: 56,
    floors: 4,
    draw: (ctx, cam, vw, vh, z) => {
      shadow(ctx, cam, vw, vh, z, 56, 56);
      const house = prism(ctx, cam, vw, vh, z, 0, 10, 26, 18, 0, 15, C.woodL, C.woodR, '#5d4f3c');
      void house;
      const apex = pt(0, -6, 54, cam, vw, vh);
      pole(ctx, pt(-18, 12, 0, cam, vw, vh), apex, '#5b646c', 2.4, z);
      pole(ctx, pt(18, 12, 0, cam, vw, vh), apex, '#5b646c', 2.4, z);
      pole(ctx, pt(-14, 4, 0, cam, vw, vh), apex, '#4a525a', 1.6, z);
      pole(ctx, pt(14, 4, 0, cam, vw, vh), apex, '#4a525a', 1.6, z);
      const b1 = pt(-9, 3, 26, cam, vw, vh);
      const b2 = pt(9, 3, 26, cam, vw, vh);
      pole(ctx, b1, b2, '#4a525a', 1.4, z);
      ctx.strokeStyle = '#4a525a';
      ctx.lineWidth = 1.8 * z;
      ctx.beginPath();
      ctx.arc(apex.x, apex.y - 3 * z, 5 * z, 0, Math.PI * 2);
      ctx.stroke();
    },
  },
];

const CELL_W = 280;
const CELL_H = 240;
const SS = 2;

type Surface = { width: number; height: number; data: Uint8ClampedArray };

function renderCell(design: Design): Surface {
  const spec = design;
  const vertical = (spec.w + spec.h) * 0.43 + spec.floors * 30 + 30;
  const maxDim = Math.max((spec.w + spec.h) * 0.86, vertical);
  const z = Math.max(1.0, Math.min(2.3, 150 / maxDim));
  const mini = new MiniCtx(CELL_W * SS, CELL_H * SS);
  const ctx = mini as unknown as Ctx;
  const iso = worldToIso(0, 0);
  const cam: CameraState = {
    x: iso.x,
    y: iso.y - (0.62 * CELL_H * SS - (CELL_H * SS) * 0.5) / (z * SS),
    zoom: z * SS,
    shakeX: 0,
    shakeY: 0,
    trauma: 0,
  };
  design.draw(ctx, cam, CELL_W * SS, CELL_H * SS, z * SS);
  return downsample2x(mini.surface);
}

function main(): void {
  const outDir = join(import.meta.dirname ?? '.', 'building-previews');
  const categories = [...new Set(designs.map((d) => d.category))];
  let counter = 0;
  for (const cat of categories) {
    const catDesigns = designs.filter((d) => d.category === cat);
    const cols = Math.min(4, catDesigns.length);
    const rows = Math.ceil(catDesigns.length / cols);
    const sheet = new MiniCtx(cols * CELL_W, rows * CELL_H);
    mkdirSync(join(outDir, cat), { recursive: true });
    catDesigns.forEach((d, i) => {
      counter += 1;
      const cell = renderCell(d);
      writeFileSync(join(outDir, cat, `${String(counter).padStart(2, '0')}-${d.slug}.png`), encodePng(cell));
      blit(sheet.surface, cell, (i % cols) * CELL_W, Math.floor(i / cols) * CELL_H);
    });
    writeFileSync(join(outDir, `${cat}.png`), encodePng(sheet.surface));
    console.log(`${cat}: ${catDesigns.length} designs, sheet ${sheet.surface.width}x${sheet.surface.height}`);
  }
  const allCols = 6;
  const allRows = Math.ceil(designs.length / allCols);
  const sheet = new MiniCtx(allCols * CELL_W, allRows * CELL_H);
  designs.forEach((d, i) => {
    blit(sheet.surface, renderCell(d), (i % allCols) * CELL_W, Math.floor(i / allCols) * CELL_H);
  });
  writeFileSync(join(outDir, 'all-buildings.png'), encodePng(sheet.surface));
  console.log(`ALL: ${designs.length} designs -> all-buildings.png ${sheet.surface.width}x${sheet.surface.height}`);
}

main();
