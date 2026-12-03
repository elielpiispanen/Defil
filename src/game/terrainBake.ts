import { clamp, ISO_SCALE_Y, worldToIso } from './iso';
import { WORLD_H, WORLD_W, type MapData } from './maps';
import type { MapId } from './types';

export type BakeCanvasCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// Screen-aligned square battlefield projection constants for the baked terrain buffer
export const ISO_OFFSET_X = 0;
export const ISO_OFFSET_Y = 0;
export const ISO_SPAN_W = WORLD_W;
export const ISO_SPAN_H = Math.round(WORLD_H * ISO_SCALE_Y);
export const TERRAIN_SCALE = 0.34;
export const TERRAIN_BUF_W = Math.round(ISO_SPAN_W * TERRAIN_SCALE);
export const TERRAIN_BUF_H = Math.round(ISO_SPAN_H * TERRAIN_SCALE);

export interface TerrainBakeData {
  mapId: MapId;
  theme: MapData['theme'];
  roads: MapData['roads'];
  railTracks: MapData['railTracks'];
  hills: MapData['hills'];
  forests: MapData['forests'];
  marshes: Array<{ x: number; y: number; rx: number; ry: number }>;
  covers: MapData['covers'];
  agriculturalFields?: MapData['agriculturalFields'];
  urbanPlazas?: MapData['urbanPlazas'];
  shellScarZones?: MapData['shellScarZones'];
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export function hash2d(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.54 +
    valueNoise(x * 2.1, y * 2.1, seed + 17) * 0.3 +
    valueNoise(x * 4.7, y * 4.7, seed + 53) * 0.16
  );
}

export function stampCrater(ctx: BakeCanvasCtx, wx: number, wy: number, radius: number) {
  const p = worldToIso(wx, wy);
  const cx = p.x + ISO_OFFSET_X;
  const cy = p.y + ISO_OFFSET_Y;
  const rx = radius * 1.18;
  const ry = radius * 1.18 * ISO_SCALE_Y;
  ctx.save();
  ctx.fillStyle = 'rgba(84, 72, 56, 0.72)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(26, 22, 18, 0.88)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(13, 11, 9, 0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, rx * 0.42, ry * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Paints the full static square terrain bake (ground fbm texture, patchwork agricultural
 * fields, urban concrete plazas, artillery shell-scar zones, roads, multi-segment rail
 * corridors, marshes, hills, forest bases, craters & building pads) into any 2D context —
 * used both on the main thread (sync fallback) and inside the compute worker via OffscreenCanvas.
 */
export function paintTerrainBake(ctx: BakeCanvasCtx, d: TerrainBakeData): void {
  const theme = d.theme;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, TERRAIN_BUF_W, TERRAIN_BUF_H);

  const img = ctx.createImageData(TERRAIN_BUF_W, TERRAIN_BUF_H);
  const data = img.data;
  const [br, bg, bb] = hexToRgb(theme.groundBase);
  const [ar, ag, ab] = hexToRgb(theme.groundPatchA);
  const [cr, cg, cb] = hexToRgb(theme.groundPatchB);
  const seed = 52;

  for (let py = 0; py < TERRAIN_BUF_H; py += 2) {
    const northFrostBias = clamp(1 - py / (TERRAIN_BUF_H * 0.55), 0, 1);
    for (let px = 0; px < TERRAIN_BUF_W; px += 2) {
      const n1 = fbm(px * 0.011, py * 0.013, seed);
      const n2 = fbm(px * 0.036, py * 0.042, seed + 101);
      const grit = (hash2d(px, py, seed + 203) - 0.5) * 16;

      let r = br + (ar - br) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cr - br) * clamp((0.48 - n1) * 2.1, 0, 1);
      let g = bg + (ag - bg) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cg - bg) * clamp((0.48 - n1) * 2.1, 0, 1);
      let b = bb + (ab - bb) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cb - bb) * clamp((0.48 - n1) * 2.1, 0, 1);

      const mudMask = clamp((n2 - 0.52) * 2.1, 0, 1);
      r = r * (1 - mudMask * 0.24) + grit;
      g = g * (1 - mudMask * 0.24) + grit;
      b = b * (1 - mudMask * 0.24) + grit;

      // Subtle late-autumn steppe rime/frost patches mostly in the northern approaches
      const frostThreshold = 0.64 - northFrostBias * 0.05;
      if (n1 > frostThreshold) {
        const frost = clamp((n1 - frostThreshold) * 2.4, 0, 0.34);
        r = r + (198 - r) * frost;
        g = g + (204 - g) * frost;
        b = b + (198 - b) * frost;
      }

      const rr = clamp(Math.round(r), 0, 255);
      const gg = clamp(Math.round(g), 0, 255);
      const bb2 = clamp(Math.round(b), 0, 255);

      for (let oy = 0; oy < 2 && py + oy < TERRAIN_BUF_H; oy++) {
        for (let ox = 0; ox < 2 && px + ox < TERRAIN_BUF_W; ox++) {
          const idx = ((py + oy) * TERRAIN_BUF_W + (px + ox)) * 4;
          data[idx] = rr;
          data[idx + 1] = gg;
          data[idx + 2] = bb2;
          data[idx + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  ctx.setTransform(TERRAIN_SCALE, 0, 0, TERRAIN_SCALE, 0, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, ISO_SPAN_W, ISO_SPAN_H);
  ctx.clip();

  // 1. Patchwork Donbas agricultural fields (plowed chernozem, stubble, winter wheat, fallow)
  if (d.agriculturalFields && d.agriculturalFields.length > 0) {
    for (const field of d.agriculturalFields) {
      const p = worldToIso(field.x, field.y);
      const w = field.w;
      const h = field.h * ISO_SCALE_Y;
      ctx.save();
      ctx.translate(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
      ctx.rotate(field.angle);

      let fill = 'rgba(66, 56, 42, 0.56)';
      let furrow = 'rgba(42, 34, 26, 0.32)';
      const rim = 'rgba(54, 62, 42, 0.44)';
      if (field.tone === 'stubble') {
        fill = 'rgba(118, 106, 70, 0.44)';
        furrow = 'rgba(84, 74, 48, 0.28)';
      } else if (field.tone === 'winter_wheat') {
        fill = 'rgba(72, 86, 54, 0.48)';
        furrow = 'rgba(48, 62, 36, 0.28)';
      } else if (field.tone === 'fallow') {
        fill = 'rgba(84, 78, 58, 0.42)';
        furrow = 'rgba(58, 52, 38, 0.24)';
      }

      ctx.fillStyle = fill;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);

      // Plowed furrow lines
      ctx.strokeStyle = furrow;
      ctx.lineWidth = 3;
      const step = 22;
      ctx.beginPath();
      for (let fy = -h * 0.5 + step * 0.5; fy < h * 0.5; fy += step) {
        ctx.moveTo(-w * 0.5 + 8, fy);
        ctx.lineTo(w * 0.5 - 8, fy);
      }
      ctx.stroke();

      // Subtle grass verge / drainage border
      ctx.strokeStyle = rim;
      ctx.lineWidth = 7;
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }
  }

  // 2. Urban concrete courtyards, asphalt aprons & AZOM industrial yards
  if (d.urbanPlazas && d.urbanPlazas.length > 0) {
    for (const plaza of d.urbanPlazas) {
      const p = worldToIso(plaza.x, plaza.y);
      const w = plaza.w;
      const h = plaza.h * ISO_SCALE_Y;
      ctx.save();
      ctx.translate(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);

      if (plaza.tone === 'asphalt') {
        ctx.fillStyle = 'rgba(58, 60, 62, 0.62)';
      } else if (plaza.tone === 'industrial') {
        ctx.fillStyle = 'rgba(72, 70, 65, 0.66)';
      } else {
        ctx.fillStyle = 'rgba(92, 90, 84, 0.54)';
      }
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);

      // Concrete slab expansion seams
      ctx.strokeStyle = 'rgba(32, 31, 29, 0.24)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const seamX = plaza.tone === 'industrial' ? 90 : 65;
      const seamY = plaza.tone === 'industrial' ? 72 : 52;
      for (let sx = -w * 0.5 + seamX; sx < w * 0.5; sx += seamX) {
        ctx.moveTo(sx, -h * 0.5);
        ctx.lineTo(sx, h * 0.5);
      }
      for (let sy = -h * 0.5 + seamY; sy < h * 0.5; sy += seamY) {
        ctx.moveTo(-w * 0.5, sy);
        ctx.lineTo(w * 0.5, sy);
      }
      ctx.stroke();

      // Worn curb perimeter
      ctx.strokeStyle = 'rgba(136, 132, 124, 0.34)';
      ctx.lineWidth = 5;
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }
  }

  // 3. Artillery shell-scar mud & ash belts along the contested front
  if (d.shellScarZones && d.shellScarZones.length > 0) {
    for (let si = 0; si < d.shellScarZones.length; si++) {
      const scar = d.shellScarZones[si];
      const sp = worldToIso(scar.x, scar.y);
      const rx = scar.rx;
      const ry = scar.ry * ISO_SCALE_Y;
      const grad = ctx.createRadialGradient(
        sp.x + ISO_OFFSET_X,
        sp.y + ISO_OFFSET_Y,
        Math.min(rx, ry) * 0.12,
        sp.x + ISO_OFFSET_X,
        sp.y + ISO_OFFSET_Y,
        Math.max(rx, ry)
      );
      grad.addColorStop(0, `rgba(38, 33, 27, ${0.46 * scar.intensity})`);
      grad.addColorStop(0.55, `rgba(52, 44, 34, ${0.32 * scar.intensity})`);
      grad.addColorStop(1, 'rgba(52, 44, 34, 0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(sp.x + ISO_OFFSET_X, sp.y + ISO_OFFSET_Y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle micro-pockmarks from weeks of mortar/152mm fire
      const pocks = Math.round(16 * scar.intensity);
      for (let k = 0; k < pocks; k++) {
        const ang = hash2d(si, k * 7 + 3, 91) * Math.PI * 2;
        const dist = Math.sqrt(hash2d(si, k * 13 + 5, 91)) * 0.85;
        const px = sp.x + Math.cos(ang) * rx * dist;
        const py = sp.y + Math.sin(ang) * ry * dist;
        const pr = 5 + hash2d(si, k * 19 + 11, 91) * 10;
        ctx.fillStyle = 'rgba(24, 20, 16, 0.36)';
        ctx.beginPath();
        ctx.ellipse(px, py, pr, pr * ISO_SCALE_Y, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 4. Subtle 400m tactical map grid lines (perfectly square screen-aligned)
  ctx.globalAlpha = 0.085;
  ctx.strokeStyle = '#181714';
  ctx.lineWidth = 2.2;
  for (let g = 400; g < WORLD_W; g += 400) {
    const a = worldToIso(g, 0);
    const b = worldToIso(g, WORLD_H);
    ctx.beginPath();
    ctx.moveTo(a.x + ISO_OFFSET_X, a.y + ISO_OFFSET_Y);
    ctx.lineTo(b.x + ISO_OFFSET_X, b.y + ISO_OFFSET_Y);
    ctx.stroke();

    const c = worldToIso(0, g);
    const e = worldToIso(WORLD_W, g);
    ctx.beginPath();
    ctx.moveTo(c.x + ISO_OFFSET_X, c.y + ISO_OFFSET_Y);
    ctx.lineTo(e.x + ISO_OFFSET_X, e.y + ISO_OFFSET_Y);
    ctx.stroke();
  }

  // 5. Highway, urban cross-streets & rural track road network
  ctx.globalAlpha = 1;
  for (const road of d.roads) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = theme.roadBorder;
    ctx.lineWidth = road.width * 1.18;
    ctx.beginPath();
    road.points.forEach((pt, idx) => {
      const p = worldToIso(pt.x, pt.y);
      if (idx === 0) ctx.moveTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
      else ctx.lineTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
    });
    ctx.stroke();

    ctx.strokeStyle = theme.roadColor;
    ctx.lineWidth = road.width * 0.86;
    ctx.stroke();

    // Parallel worn tire & armored track ruts along road lanes
    if (road.points.length >= 2) {
      for (let ri = 0; ri < road.points.length - 1; ri++) {
        const rp0 = worldToIso(road.points[ri].x, road.points[ri].y);
        const rp1 = worldToIso(road.points[ri + 1].x, road.points[ri + 1].y);
        const rdx = rp1.x - rp0.x;
        const rdy = rp1.y - rp0.y;
        const rlen = Math.hypot(rdx, rdy) || 1;
        const rnx = (-rdy / rlen) * (road.width * 0.21);
        const rny = (rdx / rlen) * (road.width * 0.21);
        ctx.strokeStyle = 'rgba(26, 22, 18, 0.26)';
        ctx.lineWidth = Math.max(2.5, road.width * 0.13);
        ctx.beginPath();
        ctx.moveTo(rp0.x + ISO_OFFSET_X + rnx, rp0.y + ISO_OFFSET_Y + rny);
        ctx.lineTo(rp1.x + ISO_OFFSET_X + rnx, rp1.y + ISO_OFFSET_Y + rny);
        ctx.moveTo(rp0.x + ISO_OFFSET_X - rnx, rp0.y + ISO_OFFSET_Y - rny);
        ctx.lineTo(rp1.x + ISO_OFFSET_X - rnx, rp1.y + ISO_OFFSET_Y - rny);
        ctx.stroke();
      }
    }

    if (road.width >= 60) {
      ctx.strokeStyle = 'rgba(224, 218, 200, 0.17)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([14, 18]);
      ctx.beginPath();
      road.points.forEach((pt, idx) => {
        const p = worldToIso(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
        else ctx.lineTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 6. Procedural organic ground micro-details: puddles, steppe grass tufts & field stones
  const tuftColorA = 'rgba(64, 78, 52, 0.56)';
  const tuftColorB = 'rgba(84, 96, 62, 0.45)';
  for (let i = 0; i < 760; i++) {
    const gx = 120 + hash2d(i, 11, seed) * (WORLD_W - 240);
    const gy = 120 + hash2d(i, 29, seed) * (WORLD_H - 240);
    const gp = worldToIso(gx, gy);
    const px = gp.x + ISO_OFFSET_X;
    const py = gp.y + ISO_OFFSET_Y;
    const roll = hash2d(i, 53, seed);
    if (roll < 0.16) {
      const prx = 14 + hash2d(i, 71, seed) * 20;
      const pry = prx * ISO_SCALE_Y * 0.72;
      ctx.fillStyle = 'rgba(34, 42, 46, 0.32)';
      ctx.beginPath();
      ctx.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(148, 174, 188, 0.14)';
      ctx.beginPath();
      ctx.ellipse(px - prx * 0.2, py - pry * 0.18, prx * 0.55, pry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (roll < 0.78) {
      ctx.strokeStyle = i % 2 === 0 ? tuftColorA : tuftColorB;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let b = -1; b <= 1; b++) {
        ctx.moveTo(px + b * 3, py);
        ctx.lineTo(px + b * 5.2, py - 6 - (b === 0 ? 3 : 0));
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(118, 112, 102, 0.44)';
      ctx.beginPath();
      ctx.ellipse(px, py, 4.5, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 7. Freight rail corridor & industrial spurs (multi-segment ballast, sleepers & dual steel rails)
  if (d.railTracks && d.railTracks.length > 0) {
    for (const track of d.railTracks) {
      if (track.points.length < 2) continue;

      // Crushed stone ballast bed
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(72, 68, 62, 0.78)';
      ctx.lineWidth = 26;
      ctx.beginPath();
      track.points.forEach((pt, idx) => {
        const p = worldToIso(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
        else ctx.lineTo(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y);
      });
      ctx.stroke();

      // Cross sleepers
      ctx.strokeStyle = 'rgba(52, 40, 30, 0.88)';
      ctx.lineWidth = 15;
      ctx.setLineDash([4, 9]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Dual steel rails segment-by-segment
      ctx.strokeStyle = 'rgba(182, 188, 194, 0.76)';
      ctx.lineWidth = 2.2;
      for (let seg = 0; seg < track.points.length - 1; seg++) {
        const p0 = worldToIso(track.points[seg].x, track.points[seg].y);
        const p1 = worldToIso(track.points[seg + 1].x, track.points[seg + 1].y);
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 6.5;
        const ny = (dx / len) * 6.5;
        ctx.beginPath();
        ctx.moveTo(p0.x + ISO_OFFSET_X + nx, p0.y + ISO_OFFSET_Y + ny);
        ctx.lineTo(p1.x + ISO_OFFSET_X + nx, p1.y + ISO_OFFSET_Y + ny);
        ctx.moveTo(p0.x + ISO_OFFSET_X - nx, p0.y + ISO_OFFSET_Y - ny);
        ctx.lineTo(p1.x + ISO_OFFSET_X - nx, p1.y + ISO_OFFSET_Y - ny);
        ctx.stroke();
      }
    }
  }

  // 8. Armor-trapping marshlands & riparian floodplain bogs
  if (d.marshes && d.marshes.length > 0) {
    ctx.save();
    for (let mi = 0; mi < d.marshes.length; mi++) {
      const m = d.marshes[mi];
      const mp = worldToIso(m.x, m.y);
      const cx = mp.x + ISO_OFFSET_X;
      const cy = mp.y + ISO_OFFSET_Y;
      const rx = m.rx;
      const ry = m.ry * ISO_SCALE_Y;
      ctx.fillStyle = 'rgba(38, 46, 33, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 1.06, ry * 1.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(34, 62, 58, 0.68)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.86, ry * 0.84, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(78, 118, 114, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.24, cy - ry * 0.14, rx * 0.36, ry * 0.28, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.28, cy + ry * 0.18, rx * 0.3, ry * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(116, 146, 118, 0.38)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(94, 118, 68, 0.72)';
      ctx.lineWidth = 2.4;
      for (let r = 0; r < 14; r++) {
        const ang = (r / 14) * Math.PI * 2 + mi * 0.5;
        const distF = 0.28 + (r % 3) * 0.22;
        const rpx = cx + Math.cos(ang) * rx * distF;
        const rpy = cy + Math.sin(ang) * ry * distF;
        ctx.beginPath();
        ctx.moveTo(rpx - 3, rpy);
        ctx.lineTo(rpx - 5, rpy - 9);
        ctx.moveTo(rpx, rpy);
        ctx.lineTo(rpx + 1, rpy - 11);
        ctx.moveTo(rpx + 3, rpy);
        ctx.lineTo(rpx + 6, rpy - 8);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 9. Topographic elevation hills & commanding rocky plateaus
  if (d.hills && d.hills.length > 0) {
    for (const hill of d.hills) {
      const hp = worldToIso(hill.x, hill.y);
      const cx = hp.x + ISO_OFFSET_X;
      const cy = hp.y + ISO_OFFSET_Y;
      const rx = hill.rx;
      const ry = hill.ry * ISO_SCALE_Y;
      const rings = hill.isPlateau ? 3 : hill.tier >= 2 ? 3 : 2;
      ctx.save();
      for (let rIdx = 0; rIdx < rings; rIdx++) {
        const scale = hill.isPlateau ? 1 - rIdx * 0.19 : 1 - rIdx * 0.28;
        const lift = rIdx * (hill.isPlateau ? 14 : 11);
        ctx.fillStyle = hill.isPlateau
          ? `rgba(24, 21, 18, ${0.28 + rIdx * 0.08})`
          : `rgba(18, 16, 13, ${0.14 + rIdx * 0.04})`;
        ctx.beginPath();
        ctx.ellipse(
          cx + (hill.isPlateau ? 11 : 8),
          cy + (hill.isPlateau ? 11 : 7) - lift,
          rx * scale,
          ry * scale,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.fillStyle = hill.isPlateau
          ? `rgba(154, 156, 136, ${0.22 + rIdx * 0.09})`
          : `rgba(148, 156, 122, ${0.14 + rIdx * 0.07})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy - lift, rx * scale, ry * scale, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = hill.isPlateau
          ? `rgba(228, 218, 192, ${0.34 + rIdx * 0.1})`
          : `rgba(218, 212, 188, ${0.22 + rIdx * 0.08})`;
        ctx.lineWidth = hill.isPlateau ? 3.2 : 2.4;
        ctx.setLineDash(hill.isPlateau || rIdx === rings - 1 ? [] : [10, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  // 10. Leaf-litter woodland floors under shelterbelts & forest groves
  if (d.forests && d.forests.length > 0) {
    ctx.save();
    for (const f of d.forests) {
      const fp = worldToIso(f.x, f.y);
      const cx = fp.x + ISO_OFFSET_X;
      const cy = fp.y + ISO_OFFSET_Y;
      const rx = f.rx;
      const ry = f.ry * ISO_SCALE_Y;
      ctx.fillStyle = 'rgba(26, 39, 25, 0.56)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(46, 66, 40, 0.44)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 11. Pre-baked shell craters & subtle concrete aprons under buildings
  for (const cov of d.covers) {
    if (cov.kind === 'crater') {
      stampCrater(ctx, cov.x, cov.y, cov.radius);
    } else if (cov.kind === 'building') {
      const p = worldToIso(cov.x, cov.y);
      const bw = (cov.width || 56) * 0.68;
      const bh = (cov.height || 46) * 0.56;
      ctx.fillStyle = 'rgba(42, 41, 38, 0.44)';
      ctx.beginPath();
      ctx.ellipse(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y, bw, bh, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  // Clean square battlefield perimeter frame
  ctx.strokeStyle = 'rgba(210, 198, 170, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, ISO_SPAN_W - 4, ISO_SPAN_H - 4);
}
