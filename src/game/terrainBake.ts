import { clamp, worldToIso } from './iso';
import { WORLD_H, WORLD_W, type MapData } from './maps';
import type { MapId } from './types';

export type BakeCanvasCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// Classic 2:1 isometric projection constants for the baked terrain buffer
export const ISO_OFFSET_X = 5800;
export const ISO_OFFSET_Y = 320;
export const ISO_SPAN_W = 11600;
export const ISO_SPAN_H = 6160;
export const TERRAIN_SCALE = 0.22;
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
  ctx.save();
  ctx.fillStyle = 'rgba(98, 84, 65, 0.72)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius * 1.24, radius * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(26, 22, 18, 0.88)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, radius * 0.88, radius * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(14, 12, 10, 0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, radius * 0.5, radius * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Paints the full static terrain bake (ground fbm texture, iso clip, roads, rail beds,
 * marshes, hills, forests, craters & building pads) into any 2D context — used both on
 * the main thread (sync fallback) and inside the compute worker via OffscreenCanvas.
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
  const seed =
    d.mapId === 'eastern_trenches'
      ? 52
      : d.mapId === 'urban_crossroads'
        ? 88
        : d.mapId === 'river_crossing'
          ? 63
          : d.mapId === 'rail_yard'
            ? 77
            : 19;
  const hasFrost = d.mapId === 'eastern_trenches';

  const cxMid = ISO_OFFSET_X * TERRAIN_SCALE;
  const cyTop = ISO_OFFSET_Y * TERRAIN_SCALE;
  const halfW = 5504 * TERRAIN_SCALE;
  const halfH = 2752 * TERRAIN_SCALE;
  const cyMid = cyTop + halfH;

  for (let py = 0; py < TERRAIN_BUF_H; py += 2) {
    const dyNorm = Math.abs(py - cyMid) / halfH;
    if (dyNorm > 1.02) continue;
    for (let px = 0; px < TERRAIN_BUF_W; px += 2) {
      const dxNorm = Math.abs(px - cxMid) / halfW;
      if (dxNorm + dyNorm > 1.01) continue;

      const n1 = fbm(px * 0.014, py * 0.026, seed);
      const n2 = fbm(px * 0.045, py * 0.08, seed + 101);
      const grit = (hash2d(px, py, seed + 203) - 0.5) * 18;

      let r = br + (ar - br) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cr - br) * clamp((0.48 - n1) * 2.1, 0, 1);
      let g = bg + (ag - bg) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cg - bg) * clamp((0.48 - n1) * 2.1, 0, 1);
      let b = bb + (ab - bb) * clamp((n1 - 0.42) * 2.2, 0, 1) + (cb - bb) * clamp((0.48 - n1) * 2.1, 0, 1);

      const mudMask = clamp((n2 - 0.52) * 2.2, 0, 1);
      r = r * (1 - mudMask * 0.25) + grit;
      g = g * (1 - mudMask * 0.25) + grit;
      b = b * (1 - mudMask * 0.25) + grit;

      if (hasFrost && n1 > 0.57) {
        const frost = clamp((n1 - 0.57) * 3.1, 0, 0.72);
        r = r + (214 - r) * frost;
        g = g + (218 - g) * frost;
        b = b + (215 - b) * frost;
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
  const cTop = worldToIso(0, 0);
  const cRight = worldToIso(WORLD_W, 0);
  const cBot = worldToIso(WORLD_W, WORLD_H);
  const cLeft = worldToIso(0, WORLD_H);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cTop.x + ISO_OFFSET_X, cTop.y + ISO_OFFSET_Y);
  ctx.lineTo(cRight.x + ISO_OFFSET_X, cRight.y + ISO_OFFSET_Y);
  ctx.lineTo(cBot.x + ISO_OFFSET_X, cBot.y + ISO_OFFSET_Y);
  ctx.lineTo(cLeft.x + ISO_OFFSET_X, cLeft.y + ISO_OFFSET_Y);
  ctx.closePath();
  ctx.clip();

  ctx.globalAlpha = 0.08;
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
    const d = worldToIso(WORLD_W, g);
    ctx.beginPath();
    ctx.moveTo(c.x + ISO_OFFSET_X, c.y + ISO_OFFSET_Y);
    ctx.lineTo(d.x + ISO_OFFSET_X, d.y + ISO_OFFSET_Y);
    ctx.stroke();
  }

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
        ctx.strokeStyle = 'rgba(26, 22, 18, 0.28)';
        ctx.lineWidth = Math.max(2.5, road.width * 0.14);
        ctx.beginPath();
        ctx.moveTo(rp0.x + ISO_OFFSET_X + rnx, rp0.y + ISO_OFFSET_Y + rny);
        ctx.lineTo(rp1.x + ISO_OFFSET_X + rnx, rp1.y + ISO_OFFSET_Y + rny);
        ctx.moveTo(rp0.x + ISO_OFFSET_X - rnx, rp0.y + ISO_OFFSET_Y - rny);
        ctx.lineTo(rp1.x + ISO_OFFSET_X - rnx, rp1.y + ISO_OFFSET_Y - rny);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = 'rgba(224, 218, 200, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 16]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Procedural organic ground micro-details: damp mud puddles, grass/scrub tufts & field stones
  const tuftColorA = d.mapId === 'desert_ridge' ? 'rgba(138, 122, 82, 0.5)' : 'rgba(64, 78, 52, 0.56)';
  const tuftColorB = d.mapId === 'desert_ridge' ? 'rgba(112, 98, 66, 0.42)' : 'rgba(84, 96, 62, 0.45)';
  for (let i = 0; i < 640; i++) {
    const gx = 160 + hash2d(i, 11, seed) * (WORLD_W - 320);
    const gy = 160 + hash2d(i, 29, seed) * (WORLD_H - 320);
    const gp = worldToIso(gx, gy);
    const px = gp.x + ISO_OFFSET_X;
    const py = gp.y + ISO_OFFSET_Y;
    const roll = hash2d(i, 53, seed);
    if (roll < 0.16 && d.mapId !== 'desert_ridge') {
      // Subtle glossy rainwater mud puddle
      const prx = 14 + hash2d(i, 71, seed) * 20;
      const pry = prx * 0.48;
      ctx.fillStyle = 'rgba(34, 42, 46, 0.34)';
      ctx.beginPath();
      ctx.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(148, 174, 188, 0.14)';
      ctx.beginPath();
      ctx.ellipse(px - prx * 0.2, py - pry * 0.18, prx * 0.55, pry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (roll < 0.78) {
      // Clustered grass / steppe scrub blades
      ctx.strokeStyle = i % 2 === 0 ? tuftColorA : tuftColorB;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let b = -1; b <= 1; b++) {
        ctx.moveTo(px + b * 3, py);
        ctx.lineTo(px + b * 5.5, py - 6 - (b === 0 ? 3 : 0));
      }
      ctx.stroke();
    } else {
      // Weathered field rock / rubble speck
      ctx.fillStyle = 'rgba(118, 112, 102, 0.44)';
      ctx.beginPath();
      ctx.ellipse(px, py, 4.5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Rail Yard parallel gravel beds, wooden sleepers & iron tracks
  if (d.railTracks && d.railTracks.length > 0) {
    for (const track of d.railTracks) {
      if (track.points.length < 2) continue;
      const p0 = worldToIso(track.points[0].x, track.points[0].y);
      const p1 = worldToIso(track.points[1].x, track.points[1].y);
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 6;
      const ny = (dx / len) * 6;

      // Crushed stone ballast bed
      ctx.strokeStyle = 'rgba(72, 68, 62, 0.72)';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(p0.x + ISO_OFFSET_X, p0.y + ISO_OFFSET_Y);
      ctx.lineTo(p1.x + ISO_OFFSET_X, p1.y + ISO_OFFSET_Y);
      ctx.stroke();

      // Cross sleepers
      ctx.strokeStyle = 'rgba(54, 42, 32, 0.85)';
      ctx.lineWidth = 14;
      ctx.setLineDash([4, 9]);
      ctx.beginPath();
      ctx.moveTo(p0.x + ISO_OFFSET_X, p0.y + ISO_OFFSET_Y);
      ctx.lineTo(p1.x + ISO_OFFSET_X, p1.y + ISO_OFFSET_Y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Dual steel rails
      ctx.strokeStyle = 'rgba(176, 182, 188, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p0.x + ISO_OFFSET_X + nx, p0.y + ISO_OFFSET_Y + ny);
      ctx.lineTo(p1.x + ISO_OFFSET_X + nx, p1.y + ISO_OFFSET_Y + ny);
      ctx.moveTo(p0.x + ISO_OFFSET_X - nx, p0.y + ISO_OFFSET_Y - ny);
      ctx.lineTo(p1.x + ISO_OFFSET_X - nx, p1.y + ISO_OFFSET_Y - ny);
      ctx.stroke();
    }
  }

  // Bake Armor-Trapping Marshlands & Deep Mud Bogs (wet olive-teal pools, dark peat rings & marsh reeds)
  if (d.marshes && d.marshes.length > 0) {
    ctx.save();
    for (let mi = 0; mi < d.marshes.length; mi++) {
      const m = d.marshes[mi];
      const mp = worldToIso(m.x, m.y);
      const cx = mp.x + ISO_OFFSET_X;
      const cy = mp.y + ISO_OFFSET_Y;
      const rx = m.rx * 0.88;
      const ry = m.ry * 0.45;
      // Outer damp peat mud halo
      ctx.fillStyle = d.mapId === 'desert_ridge' ? 'rgba(84, 78, 56, 0.62)' : 'rgba(38, 46, 33, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 1.06, ry * 1.06, 0, 0, Math.PI * 2);
      ctx.fill();
      // Murky marsh water & olive bog basin
      ctx.fillStyle = d.mapId === 'desert_ridge' ? 'rgba(72, 82, 66, 0.56)' : 'rgba(34, 62, 58, 0.68)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.86, ry * 0.84, 0, 0, Math.PI * 2);
      ctx.fill();
      // Stagnant reflective pools inside bog
      ctx.fillStyle = 'rgba(78, 118, 114, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.24, cy - ry * 0.14, rx * 0.36, ry * 0.28, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.28, cy + ry * 0.18, rx * 0.3, ry * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      // Dashed bog contour border & reed tufts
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

  // Bake topographic elevation hills & commanding rocky plateaus with terraced cliff ledges & contour lines
  if (d.hills && d.hills.length > 0) {
    for (const hill of d.hills) {
      const hp = worldToIso(hill.x, hill.y);
      const cx = hp.x + ISO_OFFSET_X;
      const cy = hp.y + ISO_OFFSET_Y;
      const rx = hill.rx * 0.86;
      const ry = hill.ry * 0.44;
      const rings = hill.isPlateau ? 3 : hill.tier >= 2 ? 3 : 2;
      ctx.save();
      for (let rIdx = 0; rIdx < rings; rIdx++) {
        const scale = hill.isPlateau ? 1 - rIdx * 0.19 : 1 - rIdx * 0.28;
        const lift = rIdx * (hill.isPlateau ? 13 : 10);
        // Shaded SE slope / terraced mesa cliff drop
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
        // Sunlit plateau cap or grassy hill step
        ctx.fillStyle = hill.isPlateau
          ? d.mapId === 'desert_ridge'
            ? `rgba(206, 182, 138, ${0.26 + rIdx * 0.1})`
            : `rgba(154, 156, 136, ${0.22 + rIdx * 0.09})`
          : d.mapId === 'desert_ridge'
            ? `rgba(196, 174, 132, ${0.16 + rIdx * 0.08})`
            : `rgba(148, 156, 122, ${0.14 + rIdx * 0.07})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy - lift, rx * scale, ry * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        // Crisp topographic contour ring / rocky escarpment rim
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

  // Bake shaded moss/leaf-litter floor beneath real concealing forest groves
  if (d.forests && d.forests.length > 0) {
    ctx.save();
    for (const f of d.forests) {
      const fp = worldToIso(f.x, f.y);
      const cx = fp.x + ISO_OFFSET_X;
      const cy = fp.y + ISO_OFFSET_Y;
      const rx = f.rx * 0.92;
      const ry = f.ry * 0.47;
      ctx.fillStyle = d.mapId === 'desert_ridge' ? 'rgba(62, 68, 42, 0.42)' : 'rgba(26, 39, 25, 0.56)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(46, 66, 40, 0.45)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const cov of d.covers) {
    if (cov.kind === 'crater') {
      stampCrater(ctx, cov.x, cov.y, cov.radius);
    } else if (cov.kind === 'building') {
      const p = worldToIso(cov.x, cov.y);
      const bw = (cov.width || 56) * 0.72;
      const bh = (cov.height || 46) * 0.42;
      ctx.fillStyle = 'rgba(42, 41, 38, 0.45)';
      ctx.beginPath();
      ctx.ellipse(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y, bw, bh, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  ctx.strokeStyle = 'rgba(210, 198, 170, 0.32)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cTop.x + ISO_OFFSET_X, cTop.y + ISO_OFFSET_Y);
  ctx.lineTo(cRight.x + ISO_OFFSET_X, cRight.y + ISO_OFFSET_Y);
  ctx.lineTo(cBot.x + ISO_OFFSET_X, cBot.y + ISO_OFFSET_Y);
  ctx.lineTo(cLeft.x + ISO_OFFSET_X, cLeft.y + ISO_OFFSET_Y);
  ctx.closePath();
  ctx.stroke();
}
