import { drawArchitecturalBuilding } from './buildingRenderer';
import { FACTIONS } from './factions';
import { FOG_CELL_H, FOG_CELL_W, FOG_GRID_H, FOG_GRID_W, isUnitSpottedByFog } from './fog';
import { type CameraState, clamp, isoToWorld, screenToWorld, worldToIso, worldToScreen } from './iso';
import { computeLosFan } from './los';
import { DEPLOY_DIAG_THRESHOLD, WORLD_H, WORLD_W } from './maps';
import type { DefiladeSim } from './simulation';
import type {
  CoverObject,
  CreepingBarragePreview,
  FormationDragPreview,
  MapEditorBrush,
  MapId,
  PolylineDraftPreview,
  Unit,
  Vec2,
} from './types';

// Offscreen terrain buffer spans the projected isometric diamond of 6400x6400 world
const ISO_OFFSET_X = 5800;
const ISO_OFFSET_Y = 320;
const ISO_SPAN_W = 11600;
const ISO_SPAN_H = 6160;
const TERRAIN_SCALE = 0.22;
const TERRAIN_BUF_W = Math.round(ISO_SPAN_W * TERRAIN_SCALE);
const TERRAIN_BUF_H = Math.round(ISO_SPAN_H * TERRAIN_SCALE);

export interface SelectionMarquee {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
  active: boolean;
}

function hash2d(ix: number, iy: number, seed: number): number {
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

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export class IsometricRenderer {
  private terrainCanvas: HTMLCanvasElement | null = null;
  private terrainCtx: CanvasRenderingContext2D | null = null;
  private bakedMapId: MapId | null = null;
  private bakedMarshCount = -1;

  public resetTerrain() {
    this.bakedMapId = null;
    this.bakedMarshCount = -1;
  }

  private ensureTerrainBuffer(sim: DefiladeSim) {
    if (this.bakedMapId === sim.mapId && this.bakedMarshCount === sim.marshes.length && this.terrainCanvas) return;
    if (typeof document === 'undefined') return;

    if (!this.terrainCanvas) {
      this.terrainCanvas = document.createElement('canvas');
      this.terrainCanvas.width = TERRAIN_BUF_W;
      this.terrainCanvas.height = TERRAIN_BUF_H;
      this.terrainCtx = this.terrainCanvas.getContext('2d');
    }
    const ctx = this.terrainCtx;
    if (!ctx) return;

    this.bakedMapId = sim.mapId;
    this.bakedMarshCount = sim.marshes.length;
    const theme = sim.map.theme;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TERRAIN_BUF_W, TERRAIN_BUF_H);

    const img = ctx.createImageData(TERRAIN_BUF_W, TERRAIN_BUF_H);
    const data = img.data;
    const [br, bg, bb] = hexToRgb(theme.groundBase);
    const [ar, ag, ab] = hexToRgb(theme.groundPatchA);
    const [cr, cg, cb] = hexToRgb(theme.groundPatchB);
    const seed =
      sim.mapId === 'eastern_trenches'
        ? 52
        : sim.mapId === 'urban_crossroads'
          ? 88
          : sim.mapId === 'river_crossing'
            ? 63
            : sim.mapId === 'rail_yard'
              ? 77
              : 19;
    const hasFrost = sim.mapId === 'eastern_trenches';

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
    for (const road of sim.map.roads) {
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
    const tuftColorA = sim.mapId === 'desert_ridge' ? 'rgba(138, 122, 82, 0.5)' : 'rgba(64, 78, 52, 0.56)';
    const tuftColorB = sim.mapId === 'desert_ridge' ? 'rgba(112, 98, 66, 0.42)' : 'rgba(84, 96, 62, 0.45)';
    for (let i = 0; i < 640; i++) {
      const gx = 160 + hash2d(i, 11, seed) * (WORLD_W - 320);
      const gy = 160 + hash2d(i, 29, seed) * (WORLD_H - 320);
      const gp = worldToIso(gx, gy);
      const px = gp.x + ISO_OFFSET_X;
      const py = gp.y + ISO_OFFSET_Y;
      const roll = hash2d(i, 53, seed);
      if (roll < 0.16 && sim.mapId !== 'desert_ridge') {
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
    if (sim.map.railTracks && sim.map.railTracks.length > 0) {
      for (const track of sim.map.railTracks) {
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
    if (sim.marshes && sim.marshes.length > 0) {
      ctx.save();
      for (let mi = 0; mi < sim.marshes.length; mi++) {
        const m = sim.marshes[mi];
        const mp = worldToIso(m.x, m.y);
        const cx = mp.x + ISO_OFFSET_X;
        const cy = mp.y + ISO_OFFSET_Y;
        const rx = m.rx * 0.88;
        const ry = m.ry * 0.45;
        // Outer damp peat mud halo
        ctx.fillStyle = sim.mapId === 'desert_ridge' ? 'rgba(84, 78, 56, 0.62)' : 'rgba(38, 46, 33, 0.72)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * 1.06, ry * 1.06, 0, 0, Math.PI * 2);
        ctx.fill();
        // Murky marsh water & olive bog basin
        ctx.fillStyle = sim.mapId === 'desert_ridge' ? 'rgba(72, 82, 66, 0.56)' : 'rgba(34, 62, 58, 0.68)';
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
    if (sim.map.hills && sim.map.hills.length > 0) {
      for (const hill of sim.map.hills) {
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
            ? sim.mapId === 'desert_ridge'
              ? `rgba(206, 182, 138, ${0.26 + rIdx * 0.1})`
              : `rgba(154, 156, 136, ${0.22 + rIdx * 0.09})`
            : sim.mapId === 'desert_ridge'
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
    if (sim.map.forests && sim.map.forests.length > 0) {
      ctx.save();
      for (const f of sim.map.forests) {
        const fp = worldToIso(f.x, f.y);
        const cx = fp.x + ISO_OFFSET_X;
        const cy = fp.y + ISO_OFFSET_Y;
        const rx = f.rx * 0.92;
        const ry = f.ry * 0.47;
        ctx.fillStyle = sim.mapId === 'desert_ridge' ? 'rgba(62, 68, 42, 0.42)' : 'rgba(26, 39, 25, 0.56)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(46, 66, 40, 0.45)';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const cov of sim.covers) {
      if (cov.kind === 'crater') {
        this.stampCrater(ctx, cov.x, cov.y, cov.radius);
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

  private flushDecals(sim: DefiladeSim) {
    if (!this.terrainCtx || sim.decalQueue.length === 0) return;
    const ctx = this.terrainCtx;
    ctx.setTransform(TERRAIN_SCALE, 0, 0, TERRAIN_SCALE, 0, 0);
    while (sim.decalQueue.length > 0) {
      const ev = sim.decalQueue.shift()!;
      if (ev.kind === 'crater') {
        this.stampCrater(ctx, ev.x, ev.y, ev.radius);
      } else if (ev.kind === 'scorch') {
        const p = worldToIso(ev.x, ev.y);
        ctx.save();
        ctx.fillStyle = 'rgba(18, 16, 14, 0.5)';
        ctx.beginPath();
        ctx.ellipse(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y, ev.radius * 1.05, ev.radius * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (ev.kind === 'track') {
        const p = worldToIso(ev.x, ev.y);
        ctx.save();
        ctx.fillStyle = 'rgba(28, 24, 19, 0.24)';
        ctx.beginPath();
        ctx.ellipse(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y, ev.radius * 0.5, ev.radius * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (ev.kind === 'blood') {
        const p = worldToIso(ev.x, ev.y);
        ctx.save();
        ctx.fillStyle = 'rgba(110, 24, 22, 0.45)';
        ctx.beginPath();
        ctx.ellipse(p.x + ISO_OFFSET_X, p.y + ISO_OFFSET_Y, ev.radius, ev.radius * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private stampCrater(ctx: CanvasRenderingContext2D, wx: number, wy: number, radius: number) {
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

  public render(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    viewportW: number,
    viewportH: number,
    marquee: SelectionMarquee,
    hoverWorld: Vec2 | null,
    formationPreview?: FormationDragPreview | null,
    editorBrush?: MapEditorBrush | null,
    polylinePreview?: PolylineDraftPreview | null,
    creepingPreview?: CreepingBarragePreview | null,
    placementFacing = -Math.PI * 0.25
  ) {
    this.ensureTerrainBuffer(sim);
    this.flushDecals(sim);

    ctx.fillStyle = sim.lighting === 'night' && sim.phase !== 'title' ? '#090d14' : sim.map.theme.ambientSky;
    ctx.fillRect(0, 0, viewportW, viewportH);

    if (this.terrainCanvas) {
      const halfIsoW = (viewportW * 0.5) / camera.zoom;
      const halfIsoH = (viewportH * 0.5) / camera.zoom;
      const isoLeft = clamp(camera.x - halfIsoW + ISO_OFFSET_X - 8, 0, ISO_SPAN_W);
      const isoTop = clamp(camera.y - halfIsoH + ISO_OFFSET_Y - 8, 0, ISO_SPAN_H);
      const isoRight = clamp(camera.x + halfIsoW + ISO_OFFSET_X + 8, 0, ISO_SPAN_W);
      const isoBottom = clamp(camera.y + halfIsoH + ISO_OFFSET_Y + 8, 0, ISO_SPAN_H);
      const isoW = isoRight - isoLeft;
      const isoH = isoBottom - isoTop;
      if (isoW > 2 && isoH > 2) {
        const dx = (isoLeft - ISO_OFFSET_X - camera.x) * camera.zoom + viewportW * 0.5 + camera.shakeX;
        const dy = (isoTop - ISO_OFFSET_Y - camera.y) * camera.zoom + viewportH * 0.5 + camera.shakeY;
        ctx.drawImage(
          this.terrainCanvas,
          isoLeft * TERRAIN_SCALE,
          isoTop * TERRAIN_SCALE,
          isoW * TERRAIN_SCALE,
          isoH * TERRAIN_SCALE,
          dx,
          dy,
          isoW * camera.zoom,
          isoH * camera.zoom
        );
      }
    }

    // River Crossing animated water channel, shallow infantry ford & destructible bridges
    if (sim.map.waterZones.length > 0) {
      this.drawRiverAndBridges(ctx, sim, camera, viewportW, viewportH);
    }

    // Deployment Zone Boundary during Pre-Battle Deployment Phase or Map Editor
    if (sim.phase === 'deploying' || sim.phase === 'map_editor') {
      this.drawDeploymentZone(ctx, camera, viewportW, viewportH);
    }

    this.drawFrontlineAndSectorRings(ctx, sim, camera, viewportW, viewportH);

    const cullPad = 200;
    const isOnScreen = (wx: number, wy: number) => {
      const sp = worldToScreen(wx, wy, 0, camera, viewportW, viewportH);
      return sp.x >= -cullPad && sp.x <= viewportW + cullPad && sp.y >= -cullPad && sp.y <= viewportH + cullPad;
    };

    // Viewport world-AABB cover culling through the simulation's spatial hash
    const vc0 = screenToWorld(0, 0, camera, viewportW, viewportH);
    const vc1 = screenToWorld(viewportW, 0, camera, viewportW, viewportH);
    const vc2 = screenToWorld(0, viewportH, camera, viewportW, viewportH);
    const vc3 = screenToWorld(viewportW, viewportH, camera, viewportW, viewportH);
    const visibleCovers = sim.queryCoversRect(
      Math.min(vc0.x, vc1.x, vc2.x, vc3.x) - cullPad,
      Math.min(vc0.y, vc1.y, vc2.y, vc3.y) - cullPad,
      Math.max(vc0.x, vc1.x, vc2.x, vc3.x) + cullPad,
      Math.max(vc0.y, vc1.y, vc2.y, vc3.y) + cullPad
    );

    for (const c of visibleCovers) {
      if (c.hp <= 0) continue;
      if (
        c.kind === 'trench' ||
        c.kind === 'barbed_wire' ||
        c.kind === 'ditch' ||
        c.kind === 'embankment' ||
        c.kind === 'sunken_road'
      ) {
        const mx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
        const my = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
        const visible =
          isOnScreen(mx, my) ||
          isOnScreen(c.x, c.y) ||
          (c.x2 !== undefined && c.y2 !== undefined && isOnScreen(c.x2, c.y2));
        if (!visible) continue;
        this.drawGroundCover(ctx, sim, c, camera, viewportW, viewportH);
      }
    }

    // Visible / detected mines on ground
    this.drawMines(ctx, sim, camera, viewportW, viewportH);

    // EW Jamming Domes & Recon Drone Scan Circles on ground
    this.drawEwAndReconRings(ctx, sim, camera, viewportW, viewportH);

    // Weapon Range, Raycasted LoS Fan, Directional Firing Arcs & Queued Waypoints
    this.drawTacticalOverlays(ctx, sim, camera, viewportW, viewportH);

    this.drawGroundPingsAndTelegraphs(ctx, sim, camera, viewportW, viewportH);

    if (polylinePreview?.active && polylinePreview.points.length > 0) {
      this.drawPolylinePreview(ctx, polylinePreview, camera, viewportW, viewportH);
    } else if (creepingPreview?.active) {
      this.drawCreepingPreview(ctx, creepingPreview, camera, viewportW, viewportH);
    } else if (sim.phase === 'map_editor' && hoverWorld && editorBrush) {
      this.drawEditorBrushGhost(ctx, editorBrush, hoverWorld, camera, viewportW, viewportH, placementFacing);
    } else if (hoverWorld && sim.commandMode.type === 'fortify') {
      this.drawFortifyGhost(ctx, sim.commandMode.fortType, hoverWorld, camera, viewportW, viewportH, placementFacing);
    } else if (hoverWorld && sim.commandMode.type === 'support') {
      this.drawSupportCursor(ctx, sim.commandMode.powerId, hoverWorld, camera, viewportW, viewportH);
    } else if (hoverWorld && sim.commandMode.type === 'lay_mine') {
      this.drawMineCursor(ctx, sim.commandMode.mineKind, hoverWorld, camera, viewportW, viewportH);
    } else if (hoverWorld && sim.commandMode.type === 'force_fire') {
      this.drawForceFireCursor(ctx, hoverWorld, camera, viewportW, viewportH);
    }

    // RMB-drag line formation preview
    if (formationPreview?.active) {
      this.drawFormationPreview(ctx, formationPreview, camera, viewportW, viewportH);
    }

    const useFog =
      sim.phase === 'playing' || sim.phase === 'deploying' || sim.phase === 'paused' || sim.phase === 'concluded';

    // Smooth crossfade between 2.5D unit silhouettes and crisp screen-space NATO APP-6 symbols at wide zoom
    const unitSpriteAlpha = clamp((camera.zoom - 0.32) / 0.16, 0, 1);
    const natoSymbolAlpha = clamp((0.46 - camera.zoom) / 0.12, 0, 1);

    // Depth-sorted entities (buildings, dugouts, railcars, trees, sandbags, wrecks, mg_nests, hedgerows, fuel tanks, rock_ridges, units, UGVs)
    type DrawItem = { depth: number; draw: () => void };
    const queue: DrawItem[] = [];

    for (const c of visibleCovers) {
      if (
        (c.hp <= 0 && !c.destroyed) ||
        c.kind === 'trench' ||
        c.kind === 'barbed_wire' ||
        c.kind === 'ditch' ||
        c.kind === 'embankment' ||
        c.kind === 'sunken_road' ||
        c.kind === 'crater' ||
        c.kind === 'drone_net'
      ) {
        continue;
      }
      const mx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
      const my = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
      const visible =
        isOnScreen(mx, my) ||
        isOnScreen(c.x, c.y) ||
        (c.x2 !== undefined && c.y2 !== undefined && isOnScreen(c.x2, c.y2));
      if (!visible) continue;
      const depth = c.x2 !== undefined && c.y2 !== undefined ? (c.x + c.x2 + c.y + c.y2) * 0.5 : c.x + c.y;
      queue.push({
        depth,
        draw: () => this.drawCoverObject(ctx, sim, c, camera, viewportW, viewportH, useFog),
      });
    }

    if (unitSpriteAlpha > 0.04) {
      for (const u of sim.units) {
        // Mounted or garrisoned units are drawn inside their host vehicle/building pips
        if (u.mountedInId || u.garrisonedInId) continue;
        if (useFog && u.team === 'enemy' && !isUnitSpottedByFog(u, 'player', sim.fog, sim.flares, sim.units)) {
          continue;
        }
        if (!isOnScreen(u.x, u.y)) continue;
        queue.push({
          depth: u.x + u.y + (u.posture === 'downed' ? -4 : 0),
          draw: () => {
            if (unitSpriteAlpha < 0.99) {
              ctx.save();
              ctx.globalAlpha = unitSpriteAlpha;
              this.drawUnit(ctx, sim, u, sim.elapsedSec, camera, viewportW, viewportH);
              ctx.restore();
            } else {
              this.drawUnit(ctx, sim, u, sim.elapsedSec, camera, viewportW, viewportH);
            }
          },
        });
      }
    }

    for (const g of sim.ugvs) {
      if (useFog && g.team === 'enemy' && !sim.fog.isWorldVisible(g.x, g.y)) continue;
      if (!isOnScreen(g.x, g.y)) continue;
      queue.push({
        depth: g.x + g.y,
        draw: () => this.drawGroundUgv(ctx, g, sim.elapsedSec, camera, viewportW, viewportH),
      });
    }

    queue.sort((a, b) => a.depth - b.depth);
    for (let i = 0; i < queue.length; i++) {
      queue[i].draw();
    }

    // Overhead concealing forest canopies (fade translucent when friendly troops are inside)
    if (sim.map.forests && sim.map.forests.length > 0) {
      this.drawForestCanopies(ctx, sim, camera, viewportW, viewportH);
    }

    for (const c of visibleCovers) {
      if (c.kind === 'drone_net' && c.hp > 0) {
        const mx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
        const my = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
        const onScreen =
          isOnScreen(mx, my) ||
          isOnScreen(c.x, c.y) ||
          (c.x2 !== undefined && c.y2 !== undefined && isOnScreen(c.x2, c.y2));
        if (onScreen) {
          this.drawDroneNet(ctx, c, camera, viewportW, viewportH);
        }
      }
    }

    this.drawProjectilesAndDrones(ctx, sim, camera, viewportW, viewportH, useFog);
    this.drawParticles(ctx, sim, camera, viewportW, viewportH);
    this.drawSmokeClouds(ctx, sim, camera, viewportW, viewportH);

    // Dynamic Weather atmospheric FX (Rain / Dense Fog / Crosswind) + Subtle Battlefield Atmospheric Haze
    if (sim.weather !== 'clear' && sim.phase !== 'title') {
      this.drawWeatherEffects(ctx, sim, viewportW, viewportH);
    }
    this.drawAtmosphericHaze(ctx, sim, viewportW, viewportH);

    // Night Ops ambient darkness + Warm Illumination Flare light pools + Fog of War shroud
    if (useFog) {
      this.drawFogAndNightLayer(ctx, sim, camera, viewportW, viewportH);
    }

    // Active Parachute Illumination Flares drawn above darkness
    this.drawIlluminationFlares(ctx, sim, camera, viewportW, viewportH);

    // Crisp Screen-Space NATO APP-6 Strategic Unit Symbols when zoomed out to operational theater scale
    if (natoSymbolAlpha > 0.04) {
      this.drawNatoStrategicSymbols(ctx, sim, camera, viewportW, viewportH, useFog, natoSymbolAlpha);
    }

    // Deployment line label drawn above terrain covers so nothing occludes it
    if (sim.phase === 'deploying' || sim.phase === 'map_editor') {
      this.drawDeploymentZoneLabel(ctx, sim, camera, viewportW, viewportH);
    }

    if (marquee.active) {
      const rx = Math.min(marquee.startX, marquee.currX);
      const ry = Math.min(marquee.startY, marquee.currY);
      const rw = Math.abs(marquee.currX - marquee.startX);
      const rh = Math.abs(marquee.currY - marquee.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(130, 198, 134, 0.14)';
      ctx.strokeStyle = 'rgba(168, 232, 170, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }

  private drawRiverAndBridges(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const w = sim.map.waterZones[0];
    if (!w) return;
    const z = camera.zoom;

    // Diagonal river band: wy - wx in [minDiag, maxDiag]
    // Top-left edge points along wy = wx + minDiag, bottom-right along wy = wx + maxDiag
    const a1 = worldToScreen(Math.max(0, -w.minDiag), Math.max(0, w.minDiag), 0, camera, vw, vh);
    const a2 = worldToScreen(Math.min(WORLD_W, WORLD_H - w.minDiag), Math.min(WORLD_H, WORLD_W + w.minDiag), 0, camera, vw, vh);
    const b2 = worldToScreen(Math.min(WORLD_W, WORLD_H - w.maxDiag), Math.min(WORLD_H, WORLD_W + w.maxDiag), 0, camera, vw, vh);
    const b1 = worldToScreen(Math.max(0, -w.maxDiag), Math.max(0, w.maxDiag), 0, camera, vw, vh);

    ctx.save();
    // Muddy riverbanks
    ctx.strokeStyle = 'rgba(78, 66, 48, 0.85)';
    ctx.lineWidth = 14 * z;
    ctx.beginPath();
    ctx.moveTo(a1.x, a1.y);
    ctx.lineTo(a2.x, a2.y);
    ctx.moveTo(b1.x, b1.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.stroke();

    // Deep slate-blue water body
    ctx.fillStyle = sim.lighting === 'night' ? '#172b3a' : '#26495c';
    ctx.beginPath();
    ctx.moveTo(a1.x, a1.y);
    ctx.lineTo(a2.x, a2.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.closePath();
    ctx.fill();

    // Staggered organic current ripples across 3 water lanes (reads clearly as flowing water)
    ctx.strokeStyle = 'rgba(154, 218, 238, 0.24)';
    ctx.lineWidth = Math.max(1, 1.3 * z);
    const midDiag = (w.minDiag + w.maxDiag) * 0.5;
    const lanes = [
      { diagOff: -28, phaseOff: 0, speed: 22 },
      { diagOff: 2, phaseOff: 46, speed: 28 },
      { diagOff: 28, phaseOff: 21, speed: 20 },
    ];
    for (const lane of lanes) {
      const flowOff = (sim.elapsedSec * lane.speed + lane.phaseOff) % 110;
      for (let t = -40; t < WORLD_W; t += 110) {
        const wx = t + flowOff;
        const wy = wx + midDiag + lane.diagOff;
        if (wx < 24 || wx > WORLD_W - 24 || wy < 24 || wy > WORLD_H - 24) continue;
        const r1 = worldToScreen(wx - 16, wy - 14, 0, camera, vw, vh);
        const rm = worldToScreen(wx, wy + 4, 0, camera, vw, vh);
        const r2 = worldToScreen(wx + 16, wy + 14, 0, camera, vw, vh);
        ctx.beginPath();
        ctx.moveTo(r1.x, r1.y);
        ctx.quadraticCurveTo(rm.x, rm.y, r2.x, r2.y);
        ctx.stroke();
      }
    }

    // Shallow Infantry Ford band (sandy shoal where wx + wy is near fordCenterSum)
    const fMid = w.fordCenterSum * 0.5;
    const fHalf = w.fordHalfWidth * 0.5;
    const fordPts = [
      worldToScreen(fMid - fHalf - w.minDiag * 0.5, fMid - fHalf + w.minDiag * 0.5, 0, camera, vw, vh),
      worldToScreen(fMid + fHalf - w.minDiag * 0.5, fMid + fHalf + w.minDiag * 0.5, 0, camera, vw, vh),
      worldToScreen(fMid + fHalf - w.maxDiag * 0.5, fMid + fHalf + w.maxDiag * 0.5, 0, camera, vw, vh),
      worldToScreen(fMid - fHalf - w.maxDiag * 0.5, fMid - fHalf + w.maxDiag * 0.5, 0, camera, vw, vh),
    ];
    ctx.fillStyle = 'rgba(134, 152, 134, 0.42)';
    ctx.beginPath();
    ctx.moveTo(fordPts[0].x, fordPts[0].y);
    ctx.lineTo(fordPts[1].x, fordPts[1].y);
    ctx.lineTo(fordPts[2].x, fordPts[2].y);
    ctx.lineTo(fordPts[3].x, fordPts[3].y);
    ctx.closePath();
    ctx.fill();

    if (z > 0.58) {
      const fp = worldToScreen(fMid, fMid, 0, camera, vw, vh);
      ctx.font = `700 ${Math.round(10 * clamp(z, 0.8, 1.1))}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(218, 232, 212, 0.72)';
      ctx.fillText('SHALLOW FORD · INFANTRY', fp.x, fp.y + 3);
    }

    // Fortified River Islands (elevated dry stone-embanked town landmass right inside the river channel!)
    for (const isl of sim.map.riverIslands) {
      const ip = worldToScreen(isl.x, isl.y, 0, camera, vw, vh);
      const irx = isl.rx * 0.86 * z;
      const iry = isl.ry * 0.44 * z;
      // Stone quay embankment wall beneath island edge
      ctx.fillStyle = '#3d3b34';
      ctx.beginPath();
      ctx.ellipse(ip.x, ip.y + 6 * z, irx * 1.03, iry * 1.03, 0, 0, Math.PI * 2);
      ctx.fill();
      // Dry island turf & cobbled ground
      ctx.fillStyle = sim.map.theme.groundBase;
      ctx.strokeStyle = '#68655c';
      ctx.lineWidth = 2.6 * z;
      ctx.beginPath();
      ctx.ellipse(ip.x, ip.y, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Inner town cobblestone plaza ring
      ctx.fillStyle = 'rgba(92, 88, 78, 0.42)';
      ctx.beginPath();
      ctx.ellipse(ip.x, ip.y, irx * 0.62, iry * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stone Arch & Steel Girder Bridges (intact or collapsed)
    for (const br of sim.bridges) {
      // Road crosses perpendicular to river: unit vector (1/sqrt2, -1/sqrt2)
      const invS = Math.SQRT1_2;
      const lx = invS * br.halfLength;
      const ly = -invS * br.halfLength;
      const wx = invS * br.halfWidth;
      const wy = invS * br.halfWidth;

      const c1 = worldToScreen(br.x - lx - wx, br.y - ly - wy, 4, camera, vw, vh);
      const c2 = worldToScreen(br.x + lx - wx, br.y + ly - wy, 4, camera, vw, vh);
      const c3 = worldToScreen(br.x + lx + wx, br.y + ly + wy, 4, camera, vw, vh);
      const c4 = worldToScreen(br.x - lx + wx, br.y - ly + wy, 4, camera, vw, vh);

      if (br.destroyed) {
        // Collapsed jagged abutments & sunken rubble
        ctx.fillStyle = '#332f2b';
        ctx.strokeStyle = '#1d1b18';
        ctx.lineWidth = 1.6 * z;
        // Near abutment
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo((c1.x + c2.x) * 0.34 + c1.x * 0.32, (c1.y + c2.y) * 0.34 + c1.y * 0.32);
        ctx.lineTo((c4.x + c3.x) * 0.34 + c4.x * 0.32, (c4.y + c3.y) * 0.34 + c4.y * 0.32);
        ctx.lineTo(c4.x, c4.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Far abutment
        ctx.beginPath();
        ctx.moveTo(c2.x, c2.y);
        ctx.lineTo((c1.x + c2.x) * 0.34 + c2.x * 0.32, (c1.y + c2.y) * 0.34 + c2.y * 0.32);
        ctx.lineTo((c4.x + c3.x) * 0.34 + c3.x * 0.32, (c4.y + c3.y) * 0.34 + c3.y * 0.32);
        ctx.lineTo(c3.x, c3.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        const mid = worldToScreen(br.x, br.y, 0, camera, vw, vh);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.font = `700 ${Math.round(10 * clamp(z, 0.8, 1.1))}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('BRIDGE COLLAPSED', mid.x, mid.y + 3);
      } else {
        // Bridge shadow on water
        ctx.fillStyle = 'rgba(8, 14, 18, 0.45)';
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y + 7 * z);
        ctx.lineTo(c2.x, c2.y + 7 * z);
        ctx.lineTo(c3.x, c3.y + 7 * z);
        ctx.lineTo(c4.x, c4.y + 7 * z);
        ctx.closePath();
        ctx.fill();

        // Concrete & asphalt bridge deck
        ctx.fillStyle = '#5e5c57';
        ctx.strokeStyle = '#252624';
        ctx.lineWidth = 2 * z;
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.lineTo(c3.x, c3.y);
        ctx.lineTo(c4.x, c4.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Steel side girders
        ctx.strokeStyle = '#8b918c';
        ctx.lineWidth = 3.2 * z;
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y - 6 * z);
        ctx.lineTo(c2.x, c2.y - 6 * z);
        ctx.moveTo(c4.x, c4.y - 6 * z);
        ctx.lineTo(c3.x, c3.y - 6 * z);
        ctx.stroke();

        // Bridge HP bar when damaged
        if (br.hp < br.maxHp) {
          const mid = worldToScreen(br.x, br.y, 16, camera, vw, vh);
          const frac = clamp(br.hp / br.maxHp, 0, 1);
          ctx.fillStyle = 'rgba(10, 12, 11, 0.85)';
          ctx.fillRect(mid.x - 24 * z, mid.y - 4 * z, 48 * z, 5 * z);
          ctx.fillStyle = frac > 0.4 ? '#f59e0b' : '#ef4444';
          ctx.fillRect(mid.x - 24 * z, mid.y - 4 * z, 48 * z * frac, 5 * z);
        }
      }
    }
    ctx.restore();
  }

  private drawMines(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    ctx.save();
    for (const m of sim.mines) {
      if (m.triggered) continue;
      const visible =
        sim.phase === 'map_editor' ||
        sim.phase === 'title' ||
        m.team === 'player' ||
        m.detectedByPlayer;
      if (!visible) continue;

      const p = worldToScreen(m.x, m.y, 0, camera, vw, vh);
      const isAt = m.kind === 'at_mine';
      const r = (isAt ? 5.8 : 4.2) * z;

      // Hazard ring
      ctx.strokeStyle = m.team === 'player' ? 'rgba(240, 199, 110, 0.75)' : 'rgba(239, 68, 68, 0.88)';
      ctx.fillStyle = m.team === 'player' ? 'rgba(130, 112, 62, 0.45)' : 'rgba(220, 48, 48, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.4, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Mine body disc
      ctx.fillStyle = isAt ? '#3f4936' : '#574636';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 0.85, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();

      // Fuse cap dot
      ctx.fillStyle = m.armTimer > 0 ? '#94a3b8' : isAt ? '#f59e0b' : '#ef4444';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 0.8 * z, 1.8 * z, 0, Math.PI * 2);
      ctx.fill();

      if (z > 0.72) {
        ctx.font = `700 ${Math.round(8.5 * clamp(z, 0.85, 1.15))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = m.team === 'player' ? '#f0c76e' : '#fca5a5';
        ctx.fillText(isAt ? 'AT' : 'AP', p.x, p.y - 6 * z);
      }
    }
    ctx.restore();
  }

  private drawTacticalOverlays(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const selected = sim.units.filter(
      (u) => u.selected && u.team === 'player' && u.posture !== 'dead' && !u.mountedInId && !u.garrisonedInId
    );
    if (selected.length === 0) return;

    ctx.save();
    for (let i = 0; i < selected.length; i++) {
      const u = selected[i];
      const p = worldToScreen(u.x, u.y, 0, camera, vw, vh);

      // 1. Queued Shift+RMB Waypoints path (always visible for selected units!)
      if (u.moveTarget || u.waypoints.length > 0) {
        ctx.strokeStyle = 'rgba(125, 232, 157, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        const pts: Vec2[] = [];
        if (u.moveTarget) pts.push(u.moveTarget);
        for (const wp of u.waypoints) pts.push(wp);
        for (const pt of pts) {
          const sp = worldToScreen(pt.x, pt.y, 0, camera, vw, vh);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Waypoint node diamonds
        for (let k = 0; k < pts.length; k++) {
          const sp = worldToScreen(pts[k].x, pts[k].y, 0, camera, vw, vh);
          ctx.fillStyle = k === pts.length - 1 ? '#7de89d' : '#f0c76e';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 3.2 * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 1b. Active Force Fire (Attack Ground) order beam & pulsing crosshair
      if (u.forceFireTarget) {
        const fp = worldToScreen(u.forceFireTarget.x, u.forceFireTarget.y, 0, camera, vw, vh);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 6 * z);
        ctx.lineTo(fp.x, fp.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const pulse = 1 + Math.sin(sim.elapsedSec * 9) * 0.14;
        const r = 10 * z * pulse;
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(fp.x, fp.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fp.x - r * 1.25, fp.y);
        ctx.lineTo(fp.x + r * 1.25, fp.y);
        ctx.moveTo(fp.x, fp.y - r * 0.72);
        ctx.lineTo(fp.x, fp.y + r * 0.72);
        ctx.stroke();
      }

      // 2. Directional Firing Arc Cone for HMG/GMG teams (always lightly shown when selected, stronger in LoS mode)
      if (u.firingArcHalfAngle < Math.PI - 0.1) {
        const arcCenter = u.preferredFacing ?? u.facing;
        const arcRange = Math.min(u.weaponRange, 280);
        const a0 = arcCenter - u.firingArcHalfAngle;
        const a1 = arcCenter + u.firingArcHalfAngle;
        const steps = 12;
        ctx.fillStyle = sim.showLosOverlay ? 'rgba(240, 199, 110, 0.14)' : 'rgba(240, 199, 110, 0.08)';
        ctx.strokeStyle = sim.showLosOverlay ? 'rgba(240, 199, 110, 0.65)' : 'rgba(240, 199, 110, 0.42)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        for (let s = 0; s <= steps; s++) {
          const ang = a0 + ((a1 - a0) * s) / steps;
          const ep = worldToScreen(u.x + Math.cos(ang) * arcRange, u.y + Math.sin(ang) * arcRange, 0, camera, vw, vh);
          ctx.lineTo(ep.x, ep.y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // 3. Full [V] Weapon Range Ring + Raycasted Line-of-Sight Fan (limit LoS fan to first 4 selected units for 60fps perf)
      if (sim.showLosOverlay) {
        const range = u.weaponRange;
        if (range > 40) {
          ctx.strokeStyle = 'rgba(125, 232, 157, 0.42)';
          ctx.lineWidth = 1.3;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, range * 0.86 * z, range * 0.43 * z, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (u.minRange > 10) {
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, u.minRange * 0.86 * z, u.minRange * 0.43 * z, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (i < 4 && range > 40) {
          const rays = computeLosFan(
            u.x,
            u.y,
            Math.min(range, 360),
            u.preferredFacing ?? u.facing,
            u.firingArcHalfAngle,
            28,
            sim.covers,
            sim.smokes,
            u.garrisonedInId
          );
          for (const ray of rays) {
            const hp = worldToScreen(ray.clearEnd.x, ray.clearEnd.y, 0, camera, vw, vh);
            ctx.strokeStyle = ray.blocked ? 'rgba(239, 68, 68, 0.36)' : 'rgba(92, 214, 154, 0.24)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(hp.x, hp.y);
            ctx.stroke();
            if (ray.blocked) {
              ctx.fillStyle = 'rgba(239, 68, 68, 0.72)';
              ctx.beginPath();
              ctx.arc(hp.x, hp.y, 2.2 * z, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }
    ctx.restore();
  }

  private drawFormationPreview(
    ctx: CanvasRenderingContext2D,
    preview: FormationDragPreview,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const pStart = worldToScreen(preview.startWorld.x, preview.startWorld.y, 0, camera, vw, vh);
    const pEnd = worldToScreen(preview.endWorld.x, preview.endWorld.y, 0, camera, vw, vh);
    ctx.save();
    ctx.strokeStyle = preview.appendWaypoint ? 'rgba(240, 199, 110, 0.85)' : 'rgba(125, 232, 157, 0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y);
    ctx.lineTo(pEnd.x, pEnd.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const fx = Math.cos(preview.facing) * 26;
    const fy = Math.sin(preview.facing) * 26;
    for (const slot of preview.slots) {
      const sp = worldToScreen(slot.x, slot.y, 0, camera, vw, vh);
      const ap = worldToScreen(slot.x + fx, slot.y + fy, 0, camera, vw, vh);
      ctx.fillStyle = 'rgba(125, 232, 157, 0.32)';
      ctx.strokeStyle = '#7de89d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, 8 * z, 4 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Facing arrow
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(ap.x, ap.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawMineCursor(
    ctx: CanvasRenderingContext2D,
    mineKind: string,
    hover: Vec2,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const p = worldToScreen(hover.x, hover.y, 0, camera, vw, vh);
    ctx.save();
    ctx.strokeStyle = mineKind === 'at_mine' ? '#f59e0b' : '#ef4444';
    ctx.fillStyle = mineKind === 'at_mine' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(239, 68, 68, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 24 * z, 12 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawPolylinePreview(
    ctx: CanvasRenderingContext2D,
    preview: PolylineDraftPreview,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const pts = preview.cursorWorld ? [...preview.points, preview.cursorWorld] : [...preview.points];
    if (pts.length === 0) return;

    const screenPts = pts.map((pt) => worldToScreen(pt.x, pt.y, 0, camera, vw, vh));
    const widthPx =
      preview.kind === 'drone_net'
        ? 46 * z
        : preview.kind === 'trench'
          ? 26 * z
          : preview.kind === 'dragons_teeth'
            ? 16 * z
            : preview.kind === 'sandbag'
              ? 11 * z
              : 12 * z;
    const strokeMain = preview.valid ? (preview.kind === 'drone_net' ? '#bef264' : '#7de89d') : '#ef4444';
    const fillCorridor = preview.valid
      ? preview.kind === 'drone_net'
        ? 'rgba(163, 206, 128, 0.24)'
        : 'rgba(125, 232, 157, 0.28)'
      : 'rgba(239, 68, 68, 0.28)';

    ctx.save();
    if (screenPts.length >= 2) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = fillCorridor;
      ctx.lineWidth = widthPx;
      ctx.beginPath();
      screenPts.forEach((sp, idx) => {
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();

      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Corner joint vertex nodes
    for (let i = 0; i < screenPts.length; i++) {
      const sp = screenPts[i];
      ctx.fillStyle = i === screenPts.length - 1 ? '#fef08a' : strokeMain;
      ctx.strokeStyle = '#0e1210';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, (i === screenPts.length - 1 ? 5 : 4) * clamp(z, 0.75, 1.25), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Magnetic endpoint snap indicator ring
    if (preview.snappedPoint) {
      const snp = worldToScreen(preview.snappedPoint.x, preview.snappedPoint.y, 0, camera, vw, vh);
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(snp.x, snp.y, 11 * clamp(z, 0.8, 1.2), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Live measurement & charge readout near cursor
    const tip = screenPts[screenPts.length - 1];
    const kindTag =
      preview.kind === 'trench'
        ? 'TRENCH'
        : preview.kind === 'sandbag'
          ? 'SANDBAGS'
          : preview.kind === 'barbed_wire'
            ? 'WIRE'
            : preview.kind === 'drone_net'
              ? 'DRONE NET'
              : 'TEETH';
    const costText = preview.freeInEditor ? 'FREE' : `${preview.chargeCost} CHG`;
    const label = `${kindTag} · ${Math.round(preview.totalLength)}m · ${costText}`;
    ctx.font = '700 11px "JetBrains Mono", monospace';
    const tw = ctx.measureText(label).width;
    const bx = tip.x + 14;
    const by = tip.y - 24;
    ctx.fillStyle = 'rgba(12, 16, 14, 0.92)';
    ctx.fillRect(bx - 5, by - 12, tw + 10, 18);
    ctx.strokeStyle = preview.valid ? 'rgba(125, 232, 157, 0.7)' : 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - 5, by - 12, tw + 10, 18);
    ctx.fillStyle = preview.valid ? '#e6f5ec' : '#fca5a5';
    ctx.fillText(label, bx, by + 1);
    ctx.restore();
  }

  private drawCreepingPreview(
    ctx: CanvasRenderingContext2D,
    preview: CreepingBarragePreview,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const pStart = worldToScreen(preview.startWorld.x, preview.startWorld.y, 0, camera, vw, vh);
    const pEnd = worldToScreen(preview.endWorld.x, preview.endWorld.y, 0, camera, vw, vh);
    ctx.save();
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y);
    ctx.lineTo(pEnd.x, pEnd.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let s = 0; s < 4; s++) {
      const t = s / 3;
      const wx = preview.startWorld.x + (preview.endWorld.x - preview.startWorld.x) * t;
      const wy = preview.startWorld.y + (preview.endWorld.y - preview.startWorld.y) * t;
      const sp = worldToScreen(wx, wy, 0, camera, vw, vh);
      ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, 86 * 0.86 * z, 86 * 0.43 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fed7aa';
      ctx.fillText(`${s + 1}`, sp.x, sp.y + 4);
    }
    ctx.restore();
  }

  private drawEditorBrushGhost(
    ctx: CanvasRenderingContext2D,
    brush: MapEditorBrush,
    hover: Vec2,
    camera: CameraState,
    vw: number,
    vh: number,
    facing = -Math.PI * 0.25
  ) {
    const z = camera.zoom;
    const p = worldToScreen(hover.x, hover.y, 0, camera, vw, vh);
    ctx.save();
    const isErase = brush === 'erase';
    ctx.strokeStyle = isErase ? '#ef4444' : '#f0c76e';
    ctx.fillStyle = isErase ? 'rgba(239, 68, 68, 0.18)' : 'rgba(240, 199, 110, 0.18)';
    ctx.lineWidth = 2;
    if (
      brush === 'trench' ||
      brush === 'barbed_wire' ||
      brush === 'sandbag' ||
      brush === 'dragons_teeth' ||
      brush === 'drone_net'
    ) {
      // Polyline start crosshair reticle
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 14 * z, 7 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 10 * z, p.y);
      ctx.lineTo(p.x + 10 * z, p.y);
      ctx.moveTo(p.x, p.y - 6 * z);
      ctx.lineTo(p.x, p.y + 6 * z);
      ctx.stroke();
    } else if (brush === 'dugout' || brush === 'pillbox') {
      const hw = brush === 'pillbox' ? 28 : 26;
      const hh = brush === 'pillbox' ? 24 : 20;
      const c1 = worldToScreen(hover.x - hw, hover.y - hh, 0, camera, vw, vh);
      const c2 = worldToScreen(hover.x + hw, hover.y - hh, 0, camera, vw, vh);
      const c3 = worldToScreen(hover.x + hw, hover.y + hh, 0, camera, vw, vh);
      const c4 = worldToScreen(hover.x - hw, hover.y + hh, 0, camera, vw, vh);
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c4.x, c4.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Facing indicator arrow
      const ap = worldToScreen(hover.x + Math.cos(facing) * 44, hover.y + Math.sin(facing) * 44, 0, camera, vw, vh);
      ctx.strokeStyle = '#7de89d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ap.x, ap.y);
      ctx.stroke();
    } else if (brush === 'rock_ridge') {
      const cosF = Math.cos(facing);
      const sinF = Math.sin(facing);
      const r1 = worldToScreen(hover.x - cosF * 58, hover.y - sinF * 58, 0, camera, vw, vh);
      const r2 = worldToScreen(hover.x + cosF * 58, hover.y + sinF * 58, 0, camera, vw, vh);
      ctx.strokeStyle = '#d6d3c8';
      ctx.lineWidth = 18 * z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r1.x, r1.y);
      ctx.lineTo(r2.x, r2.y);
      ctx.stroke();
      ctx.strokeStyle = '#f0c76e';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (brush === 'marsh') {
      ctx.fillStyle = 'rgba(46, 108, 98, 0.28)';
      ctx.strokeStyle = '#5eead4';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 175 * 0.86 * z, 112 * 0.44 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const rad = brush === 'erase' ? 46 : brush === 'building' ? 40 : 18;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad * 0.86 * z, rad * 0.43 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawAtmosphericHaze(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    vw: number,
    vh: number
  ) {
    ctx.save();
    const warmTint =
      sim.mapId === 'desert_ridge'
        ? 'rgba(182, 146, 94, 0.08)'
        : sim.lighting === 'night'
          ? 'rgba(24, 38, 56, 0.12)'
          : 'rgba(170, 184, 174, 0.06)';
    const grad = ctx.createLinearGradient(0, 0, 0, vh);
    grad.addColorStop(0, warmTint);
    grad.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(10, 12, 11, 0.18)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, vw, vh);
    ctx.restore();
  }

  private drawWeatherEffects(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    vw: number,
    vh: number
  ) {
    ctx.save();
    if (sim.weather === 'rain_mud') {
      ctx.strokeStyle = 'rgba(186, 212, 228, 0.24)';
      ctx.lineWidth = 1.1;
      const t = sim.elapsedSec * 520;
      ctx.beginPath();
      for (let i = 0; i < 85; i++) {
        const rx = ((i * 193.7 + t * 0.35) % (vw + 120)) - 60;
        const ry = ((i * 97.3 + t) % (vh + 80)) - 40;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 7, ry + 18);
      }
      ctx.stroke();
    } else if (sim.weather === 'dense_fog') {
      const drift = (sim.elapsedSec * 14) % vw;
      const grad = ctx.createLinearGradient(0, 0, 0, vh);
      grad.addColorStop(0, 'rgba(195, 206, 202, 0.16)');
      grad.addColorStop(0.5, 'rgba(180, 192, 188, 0.11)');
      grad.addColorStop(1, 'rgba(195, 206, 202, 0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, vw, vh);

      ctx.fillStyle = 'rgba(218, 226, 222, 0.08)';
      for (let i = 0; i < 4; i++) {
        const bx = ((i * 420 + drift) % (vw + 400)) - 200;
        const by = 120 + i * 190;
        ctx.beginPath();
        ctx.ellipse(bx, by, 260, 75, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (sim.weather === 'crosswind') {
      ctx.strokeStyle = 'rgba(220, 214, 196, 0.18)';
      ctx.lineWidth = 1.1;
      const t = sim.elapsedSec * 360;
      ctx.beginPath();
      for (let i = 0; i < 28; i++) {
        const wx = ((i * 211 + t) % (vw + 200)) - 100;
        const wy = ((i * 137) % vh);
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 48, wy - 10);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawDeploymentZone(
    ctx: CanvasRenderingContext2D,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    // Player zone: wy - wx >= DEPLOY_DIAG_THRESHOLD -> polygon corners
    const p1 = worldToScreen(0, DEPLOY_DIAG_THRESHOLD, 0, camera, vw, vh);
    const p2 = worldToScreen(WORLD_W - DEPLOY_DIAG_THRESHOLD, WORLD_H, 0, camera, vw, vh);
    const p3 = worldToScreen(0, WORLD_H, 0, camera, vw, vh);

    ctx.save();
    ctx.fillStyle = 'rgba(73, 184, 130, 0.09)';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(92, 214, 154, 0.78)';
    ctx.lineWidth = Math.max(2, 2.5 * camera.zoom);
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  private drawDeploymentZoneLabel(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const labelP = worldToScreen(1040, 1740, 0, camera, vw, vh);
    const text =
      sim.phase === 'map_editor'
        ? 'PLAYER DEPLOYMENT BOUNDARY'
        : 'DEPLOYMENT LINE · RMB MOVE / MOUNT';
    ctx.save();
    ctx.font = `700 ${Math.round(12 * clamp(camera.zoom, 0.85, 1.15))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    const textW = ctx.measureText(text).width;
    const padX = 10;
    ctx.fillStyle = 'rgba(12, 16, 14, 0.88)';
    ctx.fillRect(labelP.x - textW * 0.5 - padX, labelP.y - 12, textW + padX * 2, 18);
    ctx.strokeStyle = 'rgba(92, 214, 154, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(labelP.x - textW * 0.5 - padX, labelP.y - 12, textW + padX * 2, 18);
    ctx.fillStyle = '#7ee8b2';
    ctx.fillText(text, labelP.x, labelP.y + 1);
    ctx.restore();
  }

  private drawEwAndReconRings(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    ctx.save();
    for (const u of sim.units) {
      if (u.posture === 'dead' || u.posture === 'downed' || u.mountedInId) continue;
      if (
        u.isEwJammer &&
        (u.team === 'player' || sim.phase === 'title' || isUnitSpottedByFog(u, 'player', sim.fog, sim.flares, sim.units))
      ) {
        const p = worldToScreen(u.x, u.y, 0, camera, vw, vh);
        const rx = u.jamRadius * 0.86 * z;
        const ry = u.jamRadius * 0.43 * z;
        const activePulse = u.jammingActiveTimer > 0 ? 0.35 + Math.sin(sim.elapsedSec * 18) * 0.15 : 0.12;
        ctx.fillStyle = u.team === 'player' ? `rgba(56, 189, 248, ${activePulse * 0.35})` : `rgba(244, 114, 182, ${activePulse * 0.3})`;
        ctx.strokeStyle = u.team === 'player' ? `rgba(56, 189, 248, ${0.42 + activePulse})` : `rgba(244, 114, 182, ${0.42 + activePulse})`;
        ctx.lineWidth = u.jammingActiveTimer > 0 ? 2.2 : 1.3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Show ammo truck resupply radius when selected
      if (u.isAmmoResupplier && u.selected && u.team === 'player') {
        const p = worldToScreen(u.x, u.y, 0, camera, vw, vh);
        ctx.strokeStyle = 'rgba(240, 199, 110, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 112 * 0.86 * z, 112 * 0.43 * z, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Recon Drone ground scan circles
    for (const d of sim.drones) {
      if (d.droneType !== 'recon' || d.team !== 'player') continue;
      const p = worldToScreen(d.x, d.y, 0, camera, vw, vh);
      ctx.fillStyle = 'rgba(92, 214, 154, 0.05)';
      ctx.strokeStyle = 'rgba(92, 214, 154, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, d.spotRadius * 0.86 * z, d.spotRadius * 0.43 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawFogAndNightLayer(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    ctx.save();

    // 1. Night Ops atmospheric cool tint (when lighting === 'night')
    if (sim.lighting === 'night') {
      ctx.fillStyle = 'rgba(10, 16, 28, 0.42)';
      ctx.fillRect(0, 0, vw, vh);
    }

    // 2. Coarse 40x40 Fog of War shroud only over cells inside viewport
    const halfIsoW = (vw * 0.5) / camera.zoom + 90;
    const halfIsoH = (vh * 0.5) / camera.zoom + 90;
    const corners = [
      isoToWorld(camera.x - halfIsoW, camera.y - halfIsoH),
      isoToWorld(camera.x + halfIsoW, camera.y - halfIsoH),
      isoToWorld(camera.x + halfIsoW, camera.y + halfIsoH),
      isoToWorld(camera.x - halfIsoW, camera.y + halfIsoH),
    ];
    let minWx = WORLD_W;
    let maxWx = 0;
    let minWy = WORLD_H;
    let maxWy = 0;
    for (const c of corners) {
      if (c.x < minWx) minWx = c.x;
      if (c.x > maxWx) maxWx = c.x;
      if (c.y < minWy) minWy = c.y;
      if (c.y > maxWy) maxWy = c.y;
    }

    const minGx = clamp(Math.floor(minWx / FOG_CELL_W) - 1, 0, FOG_GRID_W - 1);
    const maxGx = clamp(Math.ceil(maxWx / FOG_CELL_W) + 1, 0, FOG_GRID_W - 1);
    const minGy = clamp(Math.floor(minWy / FOG_CELL_H) - 1, 0, FOG_GRID_H - 1);
    const maxGy = clamp(Math.ceil(maxWy / FOG_CELL_H) + 1, 0, FOG_GRID_H - 1);

    const unexploredAlpha = sim.lighting === 'night' ? 0.62 : 0.56;
    const shroudedAlpha = sim.lighting === 'night' ? 0.34 : 0.28;

    // Batch unexplored (0) and shrouded (1) paths into two draw calls!
    for (const targetState of [0, 1] as const) {
      ctx.fillStyle =
        targetState === 0
          ? `rgba(8, 12, 13, ${unexploredAlpha})`
          : `rgba(12, 16, 17, ${shroudedAlpha})`;
      ctx.beginPath();
      for (let gy = minGy; gy <= maxGy; gy++) {
        const wy0 = gy * FOG_CELL_H;
        const wy1 = wy0 + FOG_CELL_H + 1.5;
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (sim.fog.getCell(gx, gy) !== targetState) continue;
          const wx0 = gx * FOG_CELL_W;
          const wx1 = wx0 + FOG_CELL_W + 1.5;
          const a = worldToScreen(wx0, wy0, 0, camera, vw, vh);
          const b = worldToScreen(wx1, wy0, 0, camera, vw, vh);
          const c = worldToScreen(wx1, wy1, 0, camera, vw, vh);
          const d = worldToScreen(wx0, wy1, 0, camera, vw, vh);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
          ctx.closePath();
        }
      }
      ctx.fill();
    }

    // 3. Warm light pools for active Illumination Flares (piercing Night Ops gloom!)
    for (const fl of sim.flares) {
      const p = worldToScreen(fl.x, fl.y, 0, camera, vw, vh);
      const rad = fl.radius * 0.86 * camera.zoom;
      const flicker = 0.92 + Math.sin(sim.elapsedSec * 19 + fl.x) * 0.08;
      const grad = ctx.createRadialGradient(p.x, p.y, rad * 0.05, p.x, p.y, rad);
      grad.addColorStop(0, `rgba(254, 240, 138, ${0.28 * flicker})`);
      grad.addColorStop(0.55, `rgba(252, 211, 77, ${0.12 * flicker})`);
      grad.addColorStop(1, 'rgba(252, 211, 77, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad, rad * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawIlluminationFlares(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    if (sim.flares.length === 0) return;
    const z = camera.zoom;
    ctx.save();
    for (const fl of sim.flares) {
      const p = worldToScreen(fl.x, fl.y, fl.z, camera, vw, vh);
      // Small drifting parachute canopy
      ctx.strokeStyle = 'rgba(235, 232, 218, 0.7)';
      ctx.lineWidth = 1.2 * z;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 12 * z, 7 * z, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 6 * z, p.y - 12 * z);
      ctx.lineTo(p.x, p.y);
      ctx.moveTo(p.x + 6 * z, p.y - 12 * z);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      // Blazing flare star
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 11 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFrontlineAndSectorRings(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    // Pure combat operational frontline balance marker across the 6.4km theater (zero capture rings)
    const frac = clamp(sim.frontlinePct / 100, 0.12, 0.88);
    const midX = 760 + (WORLD_W - 1520) * frac;
    const midY = (WORLD_H - 760) + (760 - (WORLD_H - 760)) * frac;
    const a = worldToScreen(midX - 2200, midY - 2200, 0, camera, vw, vh);
    const b = worldToScreen(midX + 2200, midY + 2200, 0, camera, vw, vh);

    ctx.save();
    ctx.strokeStyle = 'rgba(232, 168, 76, 0.28)';
    ctx.lineWidth = Math.max(1.5, 2.4 * camera.zoom);
    ctx.setLineDash([Math.max(8, 14 * camera.zoom), Math.max(6, 11 * camera.zoom)]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawGroundCover(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    c: CoverObject,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    if (c.x2 === undefined || c.y2 === undefined) return;
    const p1 = worldToScreen(c.x, c.y, 0, camera, vw, vh);
    const p2 = worldToScreen(c.x2, c.y2, 0, camera, vw, vh);
    const z = camera.zoom;

    ctx.save();
    if (c.kind === 'trench') {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      const hpFrac = c.destroyed ? 0 : clamp(c.hp / Math.max(1, c.maxHp), 0, 1);
      const isDamaged = !c.destroyed && hpFrac < 0.65;

      if (c.destroyed) {
        // BREACHED / COLLAPSED TRENCH: blown-out mud walls, blast crater, shattered duckboards & splintered timber
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(56, 46, 35, 0.72)';
        ctx.lineWidth = 30 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        ctx.strokeStyle = '#251e18';
        ctx.lineWidth = 17 * z;
        ctx.setLineDash([12 * z, 6 * z]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Central breach crater & muddy spoil rim
        ctx.fillStyle = 'rgba(84, 70, 52, 0.85)';
        ctx.beginPath();
        ctx.ellipse(midX, midY, 22 * z, 11 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(18, 15, 12, 0.92)';
        ctx.beginPath();
        ctx.ellipse(midX, midY + 1 * z, 14 * z, 7 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        // Splintered revetment timber planks scattered across breach
        ctx.strokeStyle = '#6c5338';
        ctx.lineWidth = Math.max(1.2, 2.4 * z);
        for (let k = -2; k <= 2; k++) {
          const t = 0.5 + k * 0.16;
          const bx = p1.x + dx * t;
          const by = p1.y + dy * t;
          const ang = (k * 1.17 + c.x * 0.03);
          ctx.beginPath();
          ctx.moveTo(bx - Math.cos(ang) * 8 * z, by - Math.sin(ang) * 4 * z);
          ctx.lineTo(bx + Math.cos(ang) * 8 * z, by + Math.sin(ang) * 4 * z);
          ctx.stroke();
        }
      } else {
        // 1. Sloped outer parapet & rear parados excavated earth berms
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(20, 17, 14, 0.34)';
        ctx.lineWidth = 37 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y + 2.5 * z);
        ctx.lineTo(p2.x, p2.y + 2.5 * z);
        ctx.stroke();

        ctx.strokeStyle = sim.map.theme.trenchEdge;
        ctx.lineWidth = 33 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        // Highlight rim along elevated front berm
        ctx.strokeStyle = 'rgba(176, 154, 118, 0.34)';
        ctx.lineWidth = 4.5 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x + nx * 13 * z, p1.y + ny * 13 * z);
        ctx.lineTo(p2.x + nx * 13 * z, p2.y + ny * 13 * z);
        ctx.stroke();

        // 2. Deep recessed trench interior pit + side shadow wall
        ctx.strokeStyle = '#1b1611';
        ctx.lineWidth = 20 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        ctx.strokeStyle = sim.map.theme.trenchDirt;
        ctx.lineWidth = 15.5 * z;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y + 1 * z);
        ctx.lineTo(p2.x, p2.y + 1 * z);
        ctx.stroke();

        // 3. Cross-laid wooden duckboard slats along trench floor
        if (z > 0.42) {
          const slatCount = Math.max(4, Math.min(20, Math.floor(len / (7.5 * z))));
          ctx.strokeStyle = '#7e6343';
          ctx.lineWidth = Math.max(1, 2.2 * z);
          ctx.beginPath();
          for (let i = 1; i < slatCount; i++) {
            const t = i / slatCount;
            if (isDamaged && i % 4 === 0) continue;
            const sx = p1.x + dx * t;
            const sy = p1.y + dy * t + 1 * z;
            ctx.moveTo(sx - nx * 5.2 * z, sy - ny * 5.2 * z);
            ctx.lineTo(sx + nx * 5.2 * z, sy + ny * 5.2 * z);
          }
          ctx.stroke();
        }

        // 4. Timber revetment walls & vertical support posts on both flanks
        ctx.strokeStyle = '#5c462e';
        ctx.lineWidth = Math.max(1.2, 2.4 * z);
        ctx.beginPath();
        ctx.moveTo(p1.x + nx * 8.2 * z, p1.y + ny * 8.2 * z);
        ctx.lineTo(p2.x + nx * 8.2 * z, p2.y + ny * 8.2 * z);
        ctx.moveTo(p1.x - nx * 8.2 * z, p1.y - ny * 8.2 * z);
        ctx.lineTo(p2.x - nx * 8.2 * z, p2.y - ny * 8.2 * z);
        ctx.stroke();

        if (z > 0.5) {
          const postCount = Math.max(3, Math.min(12, Math.floor(len / (16 * z))));
          ctx.fillStyle = '#3d2e1e';
          for (let i = 0; i <= postCount; i++) {
            const t = i / postCount;
            const px = p1.x + dx * t;
            const py = p1.y + dy * t;
            ctx.fillRect(px + nx * 8.2 * z - 1.3 * z, py + ny * 8.2 * z - 3.2 * z, 2.6 * z, 4.2 * z);
            ctx.fillRect(px - nx * 8.2 * z - 1.3 * z, py - ny * 8.2 * z - 3.2 * z, 2.6 * z, 4.2 * z);
          }
        }

        // 5. Raised front firing step with sandbagged crenellations & firing slits
        ctx.strokeStyle = isDamaged ? '#847458' : '#b2a17b';
        ctx.lineWidth = 5.4 * z;
        ctx.setLineDash(isDamaged ? [6 * z, 6 * z] : [9 * z, 3.6 * z]);
        ctx.beginPath();
        ctx.moveTo(p1.x + nx * 11 * z, p1.y + ny * 11 * z - 1.5 * z);
        ctx.lineTo(p2.x + nx * 11 * z, p2.y + ny * 11 * z - 1.5 * z);
        ctx.stroke();
        ctx.setLineDash([]);

        // Dark firing slit gaps between sandbag stacks
        if (z > 0.52) {
          ctx.strokeStyle = 'rgba(20, 18, 14, 0.72)';
          ctx.lineWidth = 2.2 * z;
          ctx.setLineDash([3 * z, 9.6 * z]);
          ctx.beginPath();
          ctx.moveTo(p1.x + nx * 11 * z + ux * 5 * z, p1.y + ny * 11 * z + uy * 5 * z - 1.5 * z);
          ctx.lineTo(p2.x + nx * 11 * z, p2.y + ny * 11 * z - 1.5 * z);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 6. Mid-damage shell scorch & slumped berm
        if (isDamaged) {
          ctx.fillStyle = 'rgba(22, 18, 15, 0.65)';
          ctx.beginPath();
          ctx.ellipse(midX + nx * 3 * z, midY + ny * 3 * z, 11 * z, 5.5 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // 7. Stacked military green ammo crates tucked beside trench bay
        if (c.hasAmmoCrates && z > 0.5) {
          const ax = p1.x + dx * 0.24 - nx * 13 * z;
          const ay = p1.y + dy * 0.24 - ny * 13 * z;
          ctx.fillStyle = '#4e5c3e';
          ctx.strokeStyle = '#1c2118';
          ctx.lineWidth = 0.9;
          ctx.fillRect(ax - 4.5 * z, ay - 3.5 * z, 9 * z, 5.5 * z);
          ctx.strokeRect(ax - 4.5 * z, ay - 3.5 * z, 9 * z, 5.5 * z);
          ctx.fillStyle = '#d4b464';
          ctx.fillRect(ax - 3.5 * z, ay - 1.6 * z, 7 * z, 1.2 * z);
        }

        // 8. Overhead draped camouflage netting across center section
        if (c.hasCamoNet && z > 0.4) {
          const nStart = 0.32;
          const nEnd = 0.68;
          const s1x = p1.x + dx * nStart;
          const s1y = p1.y + dy * nStart;
          const s2x = p1.x + dx * nEnd;
          const s2y = p1.y + dy * nEnd;
          const lift = 6 * z;
          const halfSpan = 12 * z;

          ctx.fillStyle = 'rgba(78, 94, 62, 0.56)';
          ctx.strokeStyle = 'rgba(136, 156, 112, 0.78)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(s1x + nx * halfSpan, s1y + ny * halfSpan - lift);
          ctx.lineTo(s2x + nx * halfSpan, s2y + ny * halfSpan - lift);
          ctx.lineTo(s2x - nx * halfSpan, s2y - ny * halfSpan - lift);
          ctx.lineTo(s1x - nx * halfSpan, s1y - ny * halfSpan - lift);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Camo net cross-hatching mesh
          ctx.strokeStyle = 'rgba(42, 52, 34, 0.55)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          for (let m = 0.15; m <= 0.85; m += 0.35) {
            const mx = s1x + (s2x - s1x) * m;
            const my = s1y + (s2y - s1y) * m;
            ctx.moveTo(mx + nx * halfSpan, my + ny * halfSpan - lift);
            ctx.lineTo(mx - nx * halfSpan, my - ny * halfSpan - lift);
          }
          ctx.stroke();
        }
      }
    } else if (c.kind === 'barbed_wire') {
      ctx.strokeStyle = '#7c8682';
      ctx.lineWidth = 2 * z;
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const bx = p1.x + (p2.x - p1.x) * t;
        const by = p1.y + (p2.y - p1.y) * t;
        ctx.beginPath();
        ctx.ellipse(bx, by - 3 * z, 6 * z, 4 * z, 0.3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#52402d';
      ctx.fillRect(p1.x - 2 * z, p1.y - 8 * z, 3 * z, 10 * z);
      ctx.fillRect(p2.x - 2 * z, p2.y - 8 * z, 3 * z, 10 * z);
    } else if (c.kind === 'ditch') {
      // Natural sunken defilade drainage ditch: sloped grassy banks, muddy recessed bed (passable by armor)
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      ctx.lineCap = 'round';
      // Outer grassy slope rim
      ctx.strokeStyle = 'rgba(72, 82, 54, 0.56)';
      ctx.lineWidth = 24 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Recessed shaded earth slope
      ctx.strokeStyle = 'rgba(34, 30, 22, 0.78)';
      ctx.lineWidth = 14 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Damp bottom floor streak
      ctx.strokeStyle = sim.mapId === 'desert_ridge' ? 'rgba(92, 76, 52, 0.72)' : 'rgba(42, 54, 52, 0.64)';
      ctx.lineWidth = 6 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y + 1 * z);
      ctx.lineTo(p2.x, p2.y + 1 * z);
      ctx.stroke();

      // Sunlit far-bank lip highlight
      ctx.strokeStyle = 'rgba(164, 152, 118, 0.28)';
      ctx.lineWidth = 2.2 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x + nx * 9 * z, p1.y + ny * 9 * z);
      ctx.lineTo(p2.x + nx * 9 * z, p2.y + ny * 9 * z);
      ctx.stroke();
    } else if (c.kind === 'embankment') {
      // Elevated Gravel Rail / Road Embankment Berm (raises crest & creates armor-slowing slope)
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      ctx.lineCap = 'round';
      // Cast SE slope shadow
      ctx.strokeStyle = 'rgba(18, 16, 14, 0.42)';
      ctx.lineWidth = 34 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x + 5 * z, p1.y + 6 * z);
      ctx.lineTo(p2.x + 5 * z, p2.y + 6 * z);
      ctx.stroke();
      // Sloped crushed ballast embankment sides
      ctx.strokeStyle = sim.mapId === 'desert_ridge' ? '#8c795b' : '#656054';
      ctx.lineWidth = 28 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      // Sunlit elevated flat crest crown
      ctx.strokeStyle = sim.mapId === 'desert_ridge' ? '#b09b76' : '#857f70';
      ctx.lineWidth = 12 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x - nx * 2 * z, p1.y - ny * 2 * z - 3 * z);
      ctx.lineTo(p2.x - nx * 2 * z, p2.y - ny * 2 * z - 3 * z);
      ctx.stroke();
    } else if (c.kind === 'sunken_road') {
      // Recessed Sunken Road Cut / Wadi Defilade Banks flanking a highway approach
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      ctx.lineCap = 'round';
      // Outer recessed bank cuts
      ctx.strokeStyle = 'rgba(30, 26, 20, 0.72)';
      ctx.lineWidth = 36 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      // Recessed sunken roadbed
      ctx.strokeStyle = sim.mapId === 'desert_ridge' ? '#7c6a4d' : '#4a4842';
      ctx.lineWidth = 22 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y + 2 * z);
      ctx.lineTo(p2.x, p2.y + 2 * z);
      ctx.stroke();
      // Flanking earth lip highlights
      ctx.strokeStyle = 'rgba(182, 168, 134, 0.42)';
      ctx.lineWidth = 2.6 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x + nx * 15 * z, p1.y + ny * 15 * z);
      ctx.lineTo(p2.x + nx * 15 * z, p2.y + ny * 15 * z);
      ctx.moveTo(p1.x - nx * 15 * z, p1.y - ny * 15 * z);
      ctx.lineTo(p2.x - nx * 15 * z, p2.y - ny * 15 * z);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCoverObject(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    c: CoverObject,
    camera: CameraState,
    vw: number,
    vh: number,
    useFog: boolean
  ) {
    const z = camera.zoom;
    const p = worldToScreen(c.x, c.y, 0, camera, vw, vh);
    const hpFrac = c.destroyed ? 0 : clamp(c.hp / Math.max(1, c.maxHp), 0, 1);
    const isDamaged = !c.destroyed && hpFrac < 0.65;
    ctx.save();

    if (c.kind === 'sandbag' || c.kind === 'wall') {
      const p2 =
        c.x2 !== undefined && c.y2 !== undefined
          ? worldToScreen(c.x2, c.y2, 0, camera, vw, vh)
          : { x: p.x + 18 * z, y: p.y + 8 * z };
      ctx.lineCap = 'round';
      if (c.destroyed) {
        // Blown-open low rubble / torn sandbags
        ctx.strokeStyle = c.kind === 'wall' ? '#58554f' : '#7b6c52';
        ctx.lineWidth = 6 * z;
        ctx.setLineDash([5 * z, 6 * z]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 1 * z);
        ctx.lineTo(p2.x, p2.y - 1 * z);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.36)';
        ctx.lineWidth = 10 * z;
        ctx.beginPath();
        ctx.moveTo(p.x + 3 * z, p.y + 3 * z);
        ctx.lineTo(p2.x + 3 * z, p2.y + 3 * z);
        ctx.stroke();

        ctx.strokeStyle = c.kind === 'wall' ? (isDamaged ? '#696862' : '#81807a') : isDamaged ? '#8c7c5d' : '#a49372';
        ctx.lineWidth = 8 * z;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 3 * z);
        ctx.lineTo(p2.x, p2.y - 3 * z);
        ctx.stroke();

        ctx.strokeStyle = c.kind === 'wall' ? '#a5a49d' : '#c8b895';
        ctx.lineWidth = 3 * z;
        ctx.setLineDash(c.kind === 'sandbag' ? [6 * z, 3 * z] : isDamaged ? [9 * z, 4 * z] : []);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 6 * z);
        ctx.lineTo(p2.x, p2.y - 6 * z);
        ctx.stroke();
        ctx.setLineDash([]);

        if (c.hasAmmoCrates && z > 0.55) {
          ctx.fillStyle = '#4f5e3e';
          ctx.strokeStyle = '#1b2017';
          ctx.lineWidth = 0.8;
          ctx.fillRect(p.x - 4 * z, p.y - 2 * z, 7.5 * z, 4.5 * z);
          ctx.strokeRect(p.x - 4 * z, p.y - 2 * z, 7.5 * z, 4.5 * z);
        }
      }
    } else if (c.kind === 'dragons_teeth') {
      // ANTI-TANK CONCRETE DRAGON'S TEETH PYRAMID LINE (blocks armor, light cover for infantry)
      const p2 =
        c.x2 !== undefined && c.y2 !== undefined
          ? worldToScreen(c.x2, c.y2, 0, camera, vw, vh)
          : { x: p.x + 24 * z, y: p.y + 10 * z };
      const dx = p2.x - p.x;
      const dy = p2.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const count = Math.max(3, Math.min(14, Math.floor(len / (12 * z))));
      const nx = (-dy / len) * 4.5 * z;
      const ny = (dx / len) * 4.5 * z;

      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const rowShift = i % 2 === 0 ? 1 : -1;
        const tx = p.x + dx * t + nx * rowShift * 0.45;
        const ty = p.y + dy * t + ny * rowShift * 0.45;
        const pw = (isDamaged ? 5.2 : 6.2) * z;
        const ph = (isDamaged ? 7.5 : 9.8) * z;

        // Directional cast shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        ctx.beginPath();
        ctx.ellipse(tx + 3.5 * z, ty + 2.2 * z, pw * 1.15, pw * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();

        // Sunlit left pyramid face
        ctx.fillStyle = isDamaged ? '#84837d' : '#a9a9a1';
        ctx.strokeStyle = '#252624';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(tx, ty - ph);
        ctx.lineTo(tx - pw, ty + 1 * z);
        ctx.lineTo(tx, ty + 3.2 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Shaded right pyramid face
        ctx.fillStyle = isDamaged ? '#585854' : '#73746e';
        ctx.beginPath();
        ctx.moveTo(tx, ty - ph);
        ctx.lineTo(tx + pw, ty + 1 * z);
        ctx.lineTo(tx, ty + 3.2 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (c.kind === 'pillbox') {
      // REINFORCED CONCRETE ARMORED PILLBOX CASEMATE (1100 HP, 88% cover, garrisonable 5 seats)
      const hw = (c.width || 56) * 0.5;
      const hh = (c.height || 48) * 0.5;
      const c1 = worldToScreen(c.x - hw, c.y - hh, 0, camera, vw, vh);
      const c2 = worldToScreen(c.x + hw, c.y - hh, 0, camera, vw, vh);
      const c3 = worldToScreen(c.x + hw, c.y + hh, 0, camera, vw, vh);
      const c4 = worldToScreen(c.x - hw, c.y + hh, 0, camera, vw, vh);
      const midX = (c1.x + c3.x) * 0.5;
      const midY = (c1.y + c3.y) * 0.5;

      if (c.destroyed) {
        // Shattered reinforced concrete pillbox rubble + twisted steel rebar
        ctx.fillStyle = 'rgba(22, 22, 20, 0.56)';
        ctx.beginPath();
        ctx.ellipse(midX, midY + 2 * z, 32 * z, 16 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#62635e';
        ctx.strokeStyle = '#252624';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(midX, midY - 1 * z, 24 * z, 12 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1b1a18';
        ctx.beginPath();
        ctx.ellipse(midX, midY, 13 * z, 6.5 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#8b5a3c';
        ctx.lineWidth = 1.4 * z;
        for (let r = -2; r <= 2; r++) {
          ctx.beginPath();
          ctx.moveTo(midX + r * 6 * z, midY - 2 * z);
          ctx.lineTo(midX + r * 8 * z + 4 * z, midY - 8 * z);
          ctx.stroke();
        }
      } else {
        const wallH = 19 * z;
        // Directional ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
        ctx.beginPath();
        ctx.ellipse(midX + 6 * z, midY + 5 * z, 36 * z, 18 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        // Concrete apron base pad
        ctx.fillStyle = '#5c5e59';
        ctx.beginPath();
        ctx.ellipse(midX, midY + 1 * z, 33 * z, 16 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        // Thick poured-concrete lower casemate walls
        ctx.fillStyle = isDamaged ? '#72746e' : '#8a8d86';
        ctx.strokeStyle = '#222421';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(c4.x, c4.y);
        ctx.lineTo(c3.x, c3.y);
        ctx.lineTo(c3.x, c3.y - wallH);
        ctx.lineTo(c4.x, c4.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isDamaged ? '#545652' : '#656862';
        ctx.beginPath();
        ctx.moveTo(c3.x, c3.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.lineTo(c2.x, c2.y - wallH);
        ctx.lineTo(c3.x, c3.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Armored horizontal embrasure firing slit (oriented on facing side, flashes yellow when firing!)
        const occCount = c.occupantIds?.length ?? 0;
        const showGarrison =
          occCount > 0 &&
          (c.garrisonTeam === 'player' || !useFog || sim.fog.isWorldVisible(c.x, c.y) || (c.windowFlash ?? 0) > 0.1);
        const faceAng = c.facing ?? -Math.PI * 0.25;
        const fIso = worldToIso(Math.cos(faceAng), Math.sin(faceAng));
        const flen = Math.hypot(fIso.x, fIso.y) || 1;
        const slitX = midX + (fIso.x / flen) * 14 * z;
        const slitY = midY - wallH * 0.52 + (fIso.y / flen) * 7 * z;
        ctx.fillStyle = showGarrison && (c.windowFlash ?? 0) > 0.2 ? '#fef08a' : '#0f1210';
        ctx.fillRect(slitX - 11 * z, slitY - 2.4 * z, 22 * z, 4.8 * z);
        ctx.strokeStyle = '#363834';
        ctx.lineWidth = 1.6 * z;
        ctx.strokeRect(slitX - 11.5 * z, slitY - 2.8 * z, 23 * z, 5.6 * z);

        // Overhanging beveled reinforced concrete roof slab
        ctx.fillStyle = isDamaged ? '#7d7f79' : '#9b9e96';
        ctx.strokeStyle = '#242623';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y - wallH - 2 * z);
        ctx.lineTo(c2.x + 2 * z, c2.y - wallH - 1 * z);
        ctx.lineTo(c3.x, c3.y - wallH + 1 * z);
        ctx.lineTo(c4.x - 2 * z, c4.y - wallH - 1 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Roof steel vent cupola & observation periscope
        ctx.fillStyle = '#484c48';
        ctx.beginPath();
        ctx.ellipse(midX, midY - wallH - 2 * z, 8 * z, 4 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (isDamaged) {
          ctx.strokeStyle = '#1b1c1a';
          ctx.lineWidth = 1.5 * z;
          ctx.beginPath();
          ctx.moveTo(midX - 9 * z, midY - wallH - 2 * z);
          ctx.lineTo(midX - 2 * z, midY - wallH + 3 * z);
          ctx.lineTo(midX + 6 * z, midY - wallH - 1 * z);
          ctx.stroke();
        }

        // Garrison Occupant Pip Bar on pillbox roof
        if (showGarrison) {
          const cap = c.occupantCapacity ?? 5;
          const roofMidY = midY - wallH - 12 * z;
          const totalW = cap * 6.4 * z;
          ctx.fillStyle = 'rgba(10, 14, 12, 0.9)';
          ctx.fillRect(midX - totalW * 0.5 - 3, roofMidY - 5 * z, totalW + 6, 9 * z);
          for (let k = 0; k < cap; k++) {
            ctx.fillStyle =
              k < occCount
                ? c.garrisonTeam === 'player'
                  ? '#5cd69a'
                  : '#ef6054'
                : 'rgba(160, 165, 155, 0.25)';
            ctx.fillRect(midX - totalW * 0.5 + k * 6.4 * z, roofMidY - 3 * z, 4.6 * z, 5 * z);
          }
        }
      }
    } else if (c.kind === 'dugout') {
      // RECESSED TIMBER & EARTH DUGOUT BUNKER (garrisonable 84% cover)
      const hw = (c.width || 52) * 0.5;
      const hh = (c.height || 40) * 0.5;
      const c1 = worldToScreen(c.x - hw, c.y - hh, 0, camera, vw, vh);
      const c2 = worldToScreen(c.x + hw, c.y - hh, 0, camera, vw, vh);
      const c3 = worldToScreen(c.x + hw, c.y + hh, 0, camera, vw, vh);
      const c4 = worldToScreen(c.x - hw, c.y + hh, 0, camera, vw, vh);
      const midX = (c1.x + c3.x) * 0.5;
      const midY = (c1.y + c3.y) * 0.5;

      if (c.destroyed) {
        // Caved-in dugout crater with snapped timber roof logs & earth mound
        ctx.fillStyle = 'rgba(74, 62, 46, 0.88)';
        ctx.beginPath();
        ctx.ellipse(midX, midY, 28 * z, 14 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(20, 17, 14, 0.92)';
        ctx.beginPath();
        ctx.ellipse(midX, midY + 1 * z, 19 * z, 9.5 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6b5136';
        ctx.lineWidth = 2.6 * z;
        for (let k = -2; k <= 2; k++) {
          ctx.beginPath();
          ctx.moveTo(midX + k * 7 * z - 6 * z, midY - 4 * z + (k % 2) * 3 * z);
          ctx.lineTo(midX + k * 7 * z + 7 * z, midY + 5 * z - (k % 2) * 2 * z);
          ctx.stroke();
        }
      } else {
        const wallH = (isDamaged ? 14 : 17) * z;

        // Sloped earthen spoil pad around bunker
        ctx.fillStyle = 'rgba(22, 19, 15, 0.42)';
        ctx.beginPath();
        ctx.ellipse(midX + 3 * z, midY + 4 * z, 36 * z, 18 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = sim.map.theme.trenchEdge;
        ctx.beginPath();
        ctx.ellipse(midX, midY + 1 * z, 32 * z, 16 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        // Front & side log/sandbag bunker walls
        ctx.fillStyle = '#5f4d36';
        ctx.strokeStyle = '#211b14';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(c4.x, c4.y);
        ctx.lineTo(c3.x, c3.y);
        ctx.lineTo(c3.x, c3.y - wallH);
        ctx.lineTo(c4.x, c4.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#473928';
        ctx.beginPath();
        ctx.moveTo(c3.x, c3.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.lineTo(c2.x, c2.y - wallH);
        ctx.lineTo(c3.x, c3.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sandbagged front firing slit + muzzle flash
        const occCount = c.occupantIds?.length ?? 0;
        const showGarrison =
          occCount > 0 &&
          (c.garrisonTeam === 'player' || !useFog || sim.fog.isWorldVisible(c.x, c.y) || (c.windowFlash ?? 0) > 0.1);

        const slitX = (c4.x + c3.x) * 0.5;
        const slitY = (c4.y + c3.y) * 0.5 - wallH * 0.56;
        ctx.fillStyle = showGarrison && (c.windowFlash ?? 0) > 0.2 ? '#fde047' : '#121311';
        ctx.fillRect(slitX - 10 * z, slitY - 2.2 * z, 20 * z, 4.4 * z);
        ctx.strokeStyle = '#b4a27b';
        ctx.lineWidth = 1.8 * z;
        ctx.strokeRect(slitX - 10.5 * z, slitY - 2.8 * z, 21 * z, 5.6 * z);

        // Timber-framed rear/side bunker doorway
        const doorX = (c3.x + c2.x) * 0.5;
        const doorY = (c3.y + c2.y) * 0.5 - wallH * 0.45;
        ctx.fillStyle = '#141210';
        ctx.fillRect(doorX - 4 * z, doorY - 4 * z, 8 * z, 10 * z);

        // Heavy side-by-side timber log roof topped with earth & camo netting
        ctx.fillStyle = isDamaged ? '#4a3d2d' : '#584a36';
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y - wallH);
        ctx.lineTo(c2.x, c2.y - wallH);
        ctx.lineTo(c3.x, c3.y - wallH);
        ctx.lineTo(c4.x, c4.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Timber log ridges across bunker roof
        ctx.strokeStyle = '#745c3e';
        ctx.lineWidth = Math.max(1, 2 * z);
        for (let l = 0.2; l <= 0.8; l += 0.2) {
          const lx1 = c1.x + (c4.x - c1.x) * l;
          const ly1 = c1.y + (c4.y - c1.y) * l - wallH;
          const lx2 = c2.x + (c3.x - c2.x) * l;
          const ly2 = c2.y + (c3.y - c2.y) * l - wallH;
          ctx.beginPath();
          ctx.moveTo(lx1, ly1);
          ctx.lineTo(lx2, ly2);
          ctx.stroke();
        }

        // Draped olive camo net blanket over roof
        if (c.hasCamoNet) {
          ctx.fillStyle = 'rgba(74, 92, 58, 0.62)';
          ctx.strokeStyle = 'rgba(138, 158, 114, 0.78)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(c1.x, c1.y - wallH - 2 * z);
          ctx.lineTo(c2.x, c2.y - wallH - 2 * z);
          ctx.lineTo(c3.x, c3.y - wallH - 2 * z);
          ctx.lineTo(c4.x, c4.y - wallH - 2 * z);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Mid-damage blast scorch on dugout roof
        if (isDamaged) {
          ctx.fillStyle = 'rgba(18, 15, 12, 0.62)';
          ctx.beginPath();
          ctx.ellipse(midX, midY - wallH, 11 * z, 5.5 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Stacked ammo crates outside entrance
        if (c.hasAmmoCrates && z > 0.5) {
          ctx.fillStyle = '#4e5d3e';
          ctx.strokeStyle = '#1c2118';
          ctx.lineWidth = 0.9;
          ctx.fillRect(c2.x + 2 * z, c2.y - 4 * z, 8 * z, 5 * z);
          ctx.strokeRect(c2.x + 2 * z, c2.y - 4 * z, 8 * z, 5 * z);
        }

        // Garrison Occupant Pip Bar on dugout roof
        if (showGarrison) {
          const cap = c.occupantCapacity ?? 6;
          const roofMidY = midY - wallH - 10 * z;
          const totalW = cap * 6 * z;
          ctx.fillStyle = 'rgba(10, 14, 12, 0.88)';
          ctx.fillRect(midX - totalW * 0.5 - 3, roofMidY - 5 * z, totalW + 6, 9 * z);
          for (let k = 0; k < cap; k++) {
            ctx.fillStyle =
              k < occCount
                ? c.garrisonTeam === 'player'
                  ? '#5cd69a'
                  : '#ef6054'
                : 'rgba(160, 165, 155, 0.25)';
            ctx.fillRect(midX - totalW * 0.5 + k * 6 * z, roofMidY - 3 * z, 4.4 * z, 5 * z);
          }
        }
      }
    } else if (c.kind === 'tree') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(p.x + 8 * z, p.y + 3 * z, 15 * z, 7 * z, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#473828';
      ctx.lineWidth = 4 * z;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - 20 * z);
      ctx.stroke();

      const sway = Math.sin(sim.elapsedSec * 1.4 + c.x * 0.05) * 1.2 * z;
      ctx.fillStyle = sim.map.theme.treeFoliageB;
      ctx.beginPath();
      ctx.arc(p.x + sway, p.y - 22 * z, 13 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = sim.map.theme.treeFoliageA;
      ctx.beginPath();
      ctx.arc(p.x - 3 * z + sway, p.y - 26 * z, 10 * z, 0, Math.PI * 2);
      ctx.fill();
      if (sim.mapId === 'eastern_trenches') {
        ctx.fillStyle = 'rgba(222, 228, 226, 0.38)';
        ctx.beginPath();
        ctx.arc(p.x - 4 * z + sway, p.y - 29 * z, 6 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (c.kind === 'fallen_tree') {
      const p2 =
        c.x2 !== undefined && c.y2 !== undefined
          ? worldToScreen(c.x2, c.y2, 0, camera, vw, vh)
          : { x: p.x + 22 * z, y: p.y + 6 * z };
      // Splintered stump + fallen trunk
      ctx.fillStyle = '#5c462e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4c3b29';
      ctx.lineWidth = 6 * z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.strokeStyle = '#755f44';
      ctx.lineWidth = 2.5 * z;
      ctx.stroke();
    } else if (c.kind === 'building') {
      drawArchitecturalBuilding(ctx, sim, c, camera, vw, vh, useFog);
    } else if (c.kind === 'rock_ridge') {
      // Steep Faceted Cliff Outcrop & Mountain Pass Wall (impassable + blocks LoS)
      const x1 = c.x;
      const y1 = c.y;
      const x2 = c.x2 ?? c.x + 40;
      const y2 = c.y2 ?? c.y + 20;
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      const count = Math.max(3, Math.min(8, Math.round(segLen / 38)));
      const isDesert = sim.mapId === 'desert_ridge';
      const sunlitCol = isDesert ? '#9c8664' : '#7a7d76';
      const shadedCol = isDesert ? '#5c4d38' : '#434643';
      const crestCol = isDesert ? '#c9b48d' : '#a3a79e';

      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const rx = x1 + (x2 - x1) * t;
        const ry = y1 + (y2 - y1) * t;
        const sp = worldToScreen(rx, ry, 0, camera, vw, vh);
        const seedH = Math.sin(rx * 0.05 + ry * 0.03 + i * 1.7) * 0.5 + 0.5;
        const peakH = (26 + seedH * 18) * z;
        const halfW = (24 + (1 - seedH) * 10) * z;
        const baseD = 12 * z;

        // Ground cast shadow
        ctx.fillStyle = 'rgba(12, 12, 10, 0.42)';
        ctx.beginPath();
        ctx.ellipse(sp.x + 12 * z, sp.y + 6 * z, halfW * 1.12, baseD * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();

        // Sunlit left cliff face
        ctx.fillStyle = sunlitCol;
        ctx.strokeStyle = '#212220';
        ctx.lineWidth = Math.max(1, 1.2 * z);
        ctx.beginPath();
        ctx.moveTo(sp.x - halfW, sp.y + 2 * z);
        ctx.lineTo(sp.x - halfW * 0.25, sp.y + baseD);
        ctx.lineTo(sp.x + 2 * z, sp.y - peakH);
        ctx.lineTo(sp.x - halfW * 0.65, sp.y - peakH * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Shaded right cliff face
        ctx.fillStyle = shadedCol;
        ctx.beginPath();
        ctx.moveTo(sp.x - halfW * 0.25, sp.y + baseD);
        ctx.lineTo(sp.x + halfW, sp.y + 1 * z);
        ctx.lineTo(sp.x + halfW * 0.52, sp.y - peakH * 0.52);
        ctx.lineTo(sp.x + 2 * z, sp.y - peakH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sharp ridge crest highlight
        ctx.strokeStyle = crestCol;
        ctx.lineWidth = Math.max(1, 1.6 * z);
        ctx.beginPath();
        ctx.moveTo(sp.x - halfW * 0.6, sp.y - peakH * 0.53);
        ctx.lineTo(sp.x + 2 * z, sp.y - peakH);
        ctx.lineTo(sp.x - halfW * 0.22, sp.y + baseD * 0.72);
        ctx.stroke();
      }
    } else if (c.kind === 'railcar') {
      // Steel Freight Boxcar aligned along diagonal rail track
      const hw = (c.width || 66) * 0.5;
      const hh = (c.height || 26) * 0.5;
      const wallH = (c.destroyed ? 7 : 22) * z;
      const c1 = worldToScreen(c.x - hw, c.y - hh, 0, camera, vw, vh);
      const c2 = worldToScreen(c.x + hw, c.y - hh, 0, camera, vw, vh);
      const c3 = worldToScreen(c.x + hw, c.y + hh, 0, camera, vw, vh);
      const c4 = worldToScreen(c.x - hw, c.y + hh, 0, camera, vw, vh);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.moveTo(c4.x, c4.y + 3 * z);
      ctx.lineTo(c3.x + 8 * z, c3.y + 5 * z);
      ctx.lineTo(c2.x + 8 * z, c2.y + 5 * z);
      ctx.lineTo(c1.x, c1.y + 3 * z);
      ctx.closePath();
      ctx.fill();

      // Side face (rust-red / weathered industrial steel -> blackened blasted husk when destroyed)
      ctx.fillStyle = c.destroyed ? '#292522' : isDamaged ? '#52342c' : '#6c4236';
      ctx.strokeStyle = '#1b1a18';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(c4.x, c4.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c3.x, c3.y - wallH);
      ctx.lineTo(c4.x, c4.y - wallH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // End face
      ctx.fillStyle = c.destroyed ? '#1e1b19' : '#4f3028';
      ctx.beginPath();
      ctx.moveTo(c3.x, c3.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c2.x, c2.y - wallH);
      ctx.lineTo(c3.x, c3.y - wallH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Corrugated steel roof (or blown-out interior hull)
      ctx.fillStyle = c.destroyed ? '#181614' : '#585c60';
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y - wallH);
      ctx.lineTo(c2.x, c2.y - wallH);
      ctx.lineTo(c3.x, c3.y - wallH);
      ctx.lineTo(c4.x, c4.y - wallH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (c.destroyed) {
        const midX = (c1.x + c3.x) * 0.5;
        const midY = (c1.y + c3.y) * 0.5 - wallH;
        ctx.fillStyle = 'rgba(234, 88, 12, 0.52)';
        ctx.beginPath();
        ctx.arc(midX, midY, 5 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (c.kind === 'wreck') {
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(p.x + 2 * z, p.y + 3 * z, 20 * z, 10 * z, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2e2c2a';
      ctx.strokeStyle = '#524b43';
      ctx.lineWidth = 1.5;
      ctx.fillRect(p.x - 16 * z, p.y - 10 * z, 32 * z, 15 * z);
      ctx.strokeRect(p.x - 16 * z, p.y - 10 * z, 32 * z, 15 * z);

      ctx.fillStyle = 'rgba(230, 92, 34, 0.58)';
      ctx.beginPath();
      ctx.arc(p.x - 4 * z, p.y - 4 * z, 4 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (c.kind === 'mg_nest') {
      ctx.fillStyle = '#2d2820';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 19 * z, 10 * z, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#b4a380';
      ctx.lineWidth = 6 * z;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 2 * z, 17 * z, 9 * z, 0, 0, Math.PI * 2);
      ctx.stroke();

      const ang = c.facing ?? -Math.PI * 0.25;
      const aimIso = worldToIso(Math.cos(ang), Math.sin(ang));
      const al = Math.hypot(aimIso.x, aimIso.y) || 1;
      ctx.strokeStyle = '#222423';
      ctx.lineWidth = 3 * z;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 7 * z);
      ctx.lineTo(p.x + (aimIso.x / al) * 16 * z, p.y - 7 * z + (aimIso.y / al) * 16 * z);
      ctx.stroke();

      ctx.fillStyle = c.ownerTeam === 'player' ? '#49b882' : '#d94d42';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 8 * z, 4 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (c.kind === 'hedgerow') {
      // Dense bocage earthen bank topped with thick sight-blocking shrub foliage
      const p2 =
        c.x2 !== undefined && c.y2 !== undefined
          ? worldToScreen(c.x2, c.y2, 0, camera, vw, vh)
          : { x: p.x + 28 * z, y: p.y + 12 * z };
      const dx = p2.x - p.x;
      const dy = p2.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const puffs = Math.max(4, Math.min(18, Math.floor(len / (10 * z))));

      ctx.lineCap = 'round';
      // Ground shadow + earthen berm
      ctx.strokeStyle = 'rgba(14, 18, 12, 0.42)';
      ctx.lineWidth = 14 * z;
      ctx.beginPath();
      ctx.moveTo(p.x + 3 * z, p.y + 3 * z);
      ctx.lineTo(p2.x + 3 * z, p2.y + 3 * z);
      ctx.stroke();

      ctx.strokeStyle = '#3b3426';
      ctx.lineWidth = 10 * z;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      for (let i = 0; i <= puffs; i++) {
        const t = i / puffs;
        const bx = p.x + dx * t;
        const by = p.y + dy * t;
        const jitter = ((i * 37) % 5 - 2) * 1.6 * z;
        const r = (7.5 + ((i * 19) % 3) * 1.4) * z;
        ctx.fillStyle = i % 2 === 0 ? sim.map.theme.treeFoliageB : '#283d25';
        ctx.beginPath();
        ctx.arc(bx + jitter * 0.6, by - 5.5 * z, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = sim.map.theme.treeFoliageA;
        ctx.beginPath();
        ctx.arc(bx - 1.5 * z + jitter * 0.4, by - 8 * z, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (c.kind === 'fuel_tank') {
      // Volatile industrial cylindrical fuel storage tank (detonates with chain explosions!)
      if (c.destroyed) {
        // Scorched crater + ruptured blackened steel tank husk + glowing ember core
        ctx.fillStyle = 'rgba(14, 12, 11, 0.76)';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 1 * z, 28 * z, 14 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#292524';
        ctx.strokeStyle = '#57534e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(p.x - 2 * z, p.y - 2 * z, 17 * z, 9 * z, 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(249, 115, 22, 0.52)';
        ctx.beginPath();
        ctx.arc(p.x + 2 * z, p.y - 3 * z, 5 * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const rx = 20 * z;
        const ry = 10 * z;
        const h = 16 * z;
        // Shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(p.x + 5 * z, p.y + 4 * z, rx * 1.1, ry * 1.1, 0, 0, Math.PI * 2);
        ctx.fill();

        // Concrete cradle base
        ctx.fillStyle = '#5c5b56';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 1 * z, rx * 1.04, ry * 1.04, 0, 0, Math.PI * 2);
        ctx.fill();

        // Cylindrical steel body
        ctx.fillStyle = isDamaged ? '#6e6a64' : '#8a9194';
        ctx.strokeStyle = '#1e2224';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI);
        ctx.lineTo(p.x - rx, p.y - h);
        ctx.ellipse(p.x, p.y - h, rx, ry, 0, Math.PI, 0, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Metallic specular band + yellow-black hazard stripe
        ctx.fillStyle = '#eab308';
        ctx.fillRect(p.x - rx * 0.88, p.y - h * 0.56, rx * 1.76, 3.6 * z);
        ctx.fillStyle = '#18181b';
        for (let st = -2; st <= 2; st++) {
          ctx.fillRect(p.x + st * 6.5 * z - 1.5 * z, p.y - h * 0.56, 3 * z, 3.6 * z);
        }

        // Domed tank roof cap + red flammable diamond marker
        ctx.fillStyle = isDamaged ? '#7c7872' : '#aeb5b8';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - h, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Red flammable warning diamond on top
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - h - 4.8 * z);
        ctx.lineTo(p.x + 5.5 * z, p.y - h);
        ctx.lineTo(p.x, p.y - h + 4.8 * z);
        ctx.lineTo(p.x - 5.5 * z, p.y - h);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawForestCanopies(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const pad = 260;

    for (const f of sim.map.forests) {
      const maxR = Math.max(f.rx, f.ry);
      const centerP = worldToScreen(f.x, f.y, 0, camera, vw, vh);
      if (
        centerP.x < -pad - maxR * z ||
        centerP.x > vw + pad + maxR * z ||
        centerP.y < -pad - maxR * z ||
        centerP.y > vh + pad + maxR * z
      ) {
        continue;
      }

      // Check if any player unit is currently inside this forest so canopy turns semi-transparent
      let friendlyInside = false;
      const rxSq = Math.max(1, f.rx * f.rx);
      const rySq = Math.max(1, f.ry * f.ry);
      for (let i = 0; i < sim.units.length; i++) {
        const u = sim.units[i];
        if (u.team !== 'player' || u.posture === 'dead' || u.mountedInId || u.garrisonedInId) continue;
        const dx = u.x - f.x;
        const dy = u.y - f.y;
        if ((dx * dx) / rxSq + (dy * dy) / rySq <= 1) {
          friendlyInside = true;
          break;
        }
      }

      ctx.save();
      ctx.globalAlpha = friendlyInside ? 0.44 : 0.86;
      const isFrost = sim.mapId === 'eastern_trenches';

      for (let i = 0; i < f.trees.length; i++) {
        const tr = f.trees[i];
        const tp = worldToScreen(tr.x, tr.y, 0, camera, vw, vh);
        const sway = Math.sin(sim.elapsedSec * 1.2 + tr.x * 0.04 + i) * 1.1 * z;
        const r = tr.r * z;

        // Trunk base
        ctx.strokeStyle = '#3d3022';
        ctx.lineWidth = Math.max(1.5, 3.6 * z);
        ctx.beginPath();
        ctx.moveTo(tp.x, tp.y);
        ctx.lineTo(tp.x, tp.y - r * 1.15);
        ctx.stroke();

        // Deep shaded lower canopy puff
        ctx.fillStyle = sim.map.theme.treeFoliageB;
        ctx.beginPath();
        ctx.arc(tp.x + sway, tp.y - r * 1.3, r * 0.92, 0, Math.PI * 2);
        ctx.fill();

        // Mid sunlit crown puff
        ctx.fillStyle = sim.map.theme.treeFoliageA;
        ctx.beginPath();
        ctx.arc(tp.x - r * 0.24 + sway, tp.y - r * 1.52, r * 0.72, 0, Math.PI * 2);
        ctx.fill();

        if (isFrost) {
          ctx.fillStyle = 'rgba(222, 228, 226, 0.32)';
          ctx.beginPath();
          ctx.arc(tp.x - r * 0.28 + sway, tp.y - r * 1.66, r * 0.44, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  private drawDroneNet(
    ctx: CanvasRenderingContext2D,
    c: CoverObject,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    ctx.save();

    if (c.x2 !== undefined && c.y2 !== undefined) {
      // Overhead Polyline Anti-Drone Net Corridor spanning (x,y) -> (x2,y2) over roads or trenches
      const p1 = worldToScreen(c.x, c.y, 0, camera, vw, vh);
      const p2 = worldToScreen(c.x2, c.y2, 0, camera, vw, vh);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const halfSpan = Math.max(16, (c.radius || 32) * 0.68) * z;
      const lift = 28 * z;

      // Ground-anchored side support poles along both corridor edges
      const posts = Math.max(2, Math.min(10, Math.floor(len / (28 * z)) + 1));
      ctx.strokeStyle = '#5a5a52';
      ctx.lineWidth = Math.max(1.2, 2 * z);
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const bx = p1.x + dx * t;
        const by = p1.y + dy * t;
        // Left stanchion
        ctx.beginPath();
        ctx.moveTo(bx + nx * halfSpan, by + ny * halfSpan);
        ctx.lineTo(bx + nx * halfSpan, by + ny * halfSpan - lift);
        // Right stanchion
        ctx.moveTo(bx - nx * halfSpan, by - ny * halfSpan);
        ctx.lineTo(bx - nx * halfSpan, by - ny * halfSpan - lift);
        ctx.stroke();
      }

      // Elevated translucent wire-mesh corridor canopy polygon
      const a1x = p1.x + nx * halfSpan;
      const a1y = p1.y + ny * halfSpan - lift;
      const a2x = p2.x + nx * halfSpan;
      const a2y = p2.y + ny * halfSpan - lift;
      const b2x = p2.x - nx * halfSpan;
      const b2y = p2.y - ny * halfSpan - lift;
      const b1x = p1.x - nx * halfSpan;
      const b1y = p1.y - ny * halfSpan - lift;

      ctx.fillStyle =
        c.ownerTeam === 'enemy' ? 'rgba(136, 114, 96, 0.22)' : 'rgba(124, 152, 104, 0.24)';
      ctx.strokeStyle =
        c.ownerTeam === 'enemy' ? 'rgba(214, 174, 146, 0.78)' : 'rgba(184, 218, 156, 0.82)';
      ctx.lineWidth = Math.max(1.2, 1.6 * z);
      ctx.beginPath();
      ctx.moveTo(a1x, a1y);
      ctx.lineTo(a2x, a2y);
      ctx.lineTo(b2x, b2y);
      ctx.lineTo(b1x, b1y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Overhead cross-cables & central ridge cable for unmistakable anti-drone netting read
      ctx.strokeStyle =
        c.ownerTeam === 'enemy' ? 'rgba(214, 174, 146, 0.52)' : 'rgba(184, 218, 156, 0.55)';
      ctx.lineWidth = Math.max(0.8, 1.1 * z);
      ctx.setLineDash([4 * z, 3 * z]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y - lift - 2 * z);
      ctx.lineTo(p2.x, p2.y - lift - 2 * z);
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const cx = p1.x + dx * t;
        const cy = p1.y + dy * t;
        ctx.moveTo(cx + nx * halfSpan, cy + ny * halfSpan - lift);
        ctx.lineTo(cx - nx * halfSpan, cy - ny * halfSpan - lift);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Legacy point canopy fallback
      const p = worldToScreen(c.x, c.y, 0, camera, vw, vh);
      const rx = c.radius * 0.86 * z;
      const ry = c.radius * 0.43 * z;
      ctx.strokeStyle = '#5c5a52';
      ctx.lineWidth = 2 * z;
      [
        [-rx * 0.75, 0],
        [rx * 0.75, 0],
        [0, -ry * 0.75],
        [0, ry * 0.75],
      ].forEach(([ox, oy]) => {
        ctx.beginPath();
        ctx.moveTo(p.x + ox, p.y + oy);
        ctx.lineTo(p.x + ox, p.y + oy - 24 * z);
        ctx.stroke();
      });

      ctx.fillStyle = 'rgba(116, 134, 96, 0.24)';
      ctx.strokeStyle = 'rgba(176, 204, 152, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4 * z, 4 * z]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 24 * z, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawGroundUgv(
    ctx: CanvasRenderingContext2D,
    g: DefiladeSim['ugvs'][number],
    elapsedSec: number,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const p = worldToScreen(g.x, g.y, 0, camera, vw, vh);
    const z = camera.zoom;
    const isoDir = worldToIso(Math.cos(g.facing), Math.sin(g.facing));
    const ang = Math.atan2(isoDir.y, isoDir.x);

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(-9 * z, -5 * z, 18 * z, 11 * z);
    ctx.fillStyle = '#1c1f1d';
    ctx.fillRect(-8 * z, -6 * z, 16 * z, 3 * z);
    ctx.fillRect(-8 * z, 3 * z, 16 * z, 3 * z);
    ctx.fillStyle = g.team === 'player' ? '#4a5a4e' : '#5e403c';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1;
    ctx.fillRect(-7 * z, -4 * z, 14 * z, 8 * z);
    ctx.strokeRect(-7 * z, -4 * z, 14 * z, 8 * z);
    // Explosive demo pack + blinking amber beacon
    ctx.fillStyle = '#c84b31';
    ctx.fillRect(-4 * z, -2.5 * z, 7 * z, 5 * z);
    const blink = Math.sin(elapsedSec * 16) > 0;
    ctx.fillStyle = blink ? '#facc15' : '#ef4444';
    ctx.beginPath();
    ctx.arc(4 * z, 0, 2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    u: Unit,
    elapsedSec: number,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const p = worldToScreen(u.x, u.y, 0, camera, vw, vh);
    const z = camera.zoom;
    const fCfg = FACTIONS[u.faction];

    ctx.save();
    if (u.posture === 'dead') {
      ctx.globalAlpha = clamp(u.koTimer / 0.45, 0, 1);
    } else if (u.stealthLevel > 0.25 && u.team === 'player') {
      // Friendly stealthed sniper/observer renders semi-translucent camo
      ctx.globalAlpha = 0.62;
    }

    if (u.selected && u.posture !== 'dead') {
      ctx.strokeStyle = u.routed ? '#f59e0b' : '#7de89d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 1, (u.radius + 7) * z, (u.radius + 7) * 0.5 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Forward Observer continuous thin red laser designator beam
    if (u.kind === 'observer' && u.laserTargetId && u.posture !== 'dead' && u.posture !== 'downed') {
      const target = sim.units.find((t) => t.id === u.laserTargetId && t.posture !== 'dead');
      if (target) {
        const tp = worldToScreen(target.x, target.y, 8, camera, vw, vh);
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.2 * z;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 10 * z);
        ctx.lineTo(tp.x, tp.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Recon Spotter / Observer target lock brackets on marked enemy units!
    if (u.team === 'enemy' && u.reconMarkedTimer > 0 && u.posture !== 'dead') {
      const r = (u.radius + 7) * z;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y - r * 0.6);
      ctx.lineTo(p.x - r * 0.5, p.y - r * 0.6);
      ctx.moveTo(p.x + r, p.y - r * 0.6);
      ctx.lineTo(p.x + r * 0.5, p.y - r * 0.6);
      ctx.moveTo(p.x - r, p.y + r * 0.4);
      ctx.lineTo(p.x - r * 0.5, p.y + r * 0.4);
      ctx.moveTo(p.x + r, p.y + r * 0.4);
      ctx.lineTo(p.x + r * 0.5, p.y + r * 0.4);
      ctx.stroke();
    }

    if (u.isStructure) {
      this.drawHqStructure(ctx, u, p, z);
    } else if (u.isVehicle) {
      this.drawVehicle(ctx, u, fCfg.vehicleHull, p, z);
    } else {
      this.drawInfantry(ctx, u, fCfg.uniformColor, fCfg.helmetColor, p, z);
    }

    // Reset alpha for crisp HUD micro-bars and overhead status glyphs
    ctx.globalAlpha = u.posture === 'dead' ? clamp(u.koTimer / 0.45, 0, 1) : 1;

    if (u.posture !== 'dead') {
      const barY = p.y - (u.isStructure ? 52 : u.isVehicle ? 28 : 23) * z;
      const barW = (u.isStructure ? 56 : u.isVehicle ? 34 : 19) * z;

      if (u.posture === 'downed') {
        const pulse = 0.75 + Math.sin(elapsedSec * 7) * 0.25;
        ctx.fillStyle = `rgba(220, 56, 56, ${pulse})`;
        ctx.fillRect(p.x - 6 * z, p.y - 20 * z, 12 * z, 12 * z);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.x - 1.5 * z, p.y - 18 * z, 3 * z, 8 * z);
        ctx.fillRect(p.x - 4 * z, p.y - 15.5 * z, 8 * z, 3 * z);

        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(p.x - 10 * z, p.y - 6 * z, 20 * z, 3 * z);
        if (u.healProgress > 0) {
          ctx.fillStyle = '#5eead4';
          ctx.fillRect(p.x - 10 * z, p.y - 6 * z, 20 * z * clamp(u.healProgress, 0, 1), 3 * z);
        } else {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(p.x - 10 * z, p.y - 6 * z, 20 * z * clamp(u.bleedoutTimer / 26, 0, 1), 3 * z);
        }
      } else {
        if (u.selected || u.hp < u.maxHp || u.isStructure || u.usesLimitedAmmo || u.routed || u.tracksDamaged || u.turretDamaged) {
          const hpFrac = clamp(u.hp / u.maxHp, 0, 1);
          ctx.fillStyle = 'rgba(10, 12, 11, 0.8)';
          ctx.fillRect(p.x - barW * 0.5, barY, barW, 3.5 * z);
          ctx.fillStyle =
            u.team === 'player'
              ? hpFrac > 0.45
                ? '#56d18c'
                : '#f59e0b'
              : '#e05246';
          ctx.fillRect(p.x - barW * 0.5, barY, barW * hpFrac, 3.5 * z);
        }

        // Ammo bar for heavy weapons / limited-ammo units
        if (u.usesLimitedAmmo && u.team === 'player' && (u.selected || u.ammo < u.maxAmmo * 0.5)) {
          const ammoFrac = clamp(u.ammo / Math.max(1, u.maxAmmo), 0, 1);
          ctx.fillStyle = 'rgba(10, 12, 11, 0.8)';
          ctx.fillRect(p.x - barW * 0.5, barY + 4 * z, barW, 2.4 * z);
          ctx.fillStyle = ammoFrac <= 0.2 ? '#ef4444' : '#f0c76e';
          ctx.fillRect(p.x - barW * 0.5, barY + 4 * z, barW * ammoFrac, 2.4 * z);
        } else if (!u.isVehicle && !u.isStructure && u.suppression > 22) {
          ctx.fillStyle = u.suppression >= 60 ? '#ef4444' : '#f59e0b';
          ctx.fillRect(p.x - barW * 0.5, barY + 4 * z, barW * (u.suppression / 100), 2 * z);
        }

        // Embarked passenger pips on transport vehicles!
        if (u.isVehicle && u.passengerCapacity > 0 && (u.passengerIds.length > 0 || u.selected)) {
          const pipW = 4.5 * z;
          const totalW = u.passengerCapacity * (pipW + 1.5 * z);
          const py = barY - 6 * z;
          for (let k = 0; k < u.passengerCapacity; k++) {
            const occupied = k < u.passengerIds.length;
            ctx.fillStyle = occupied
              ? k < u.firingPortSlots
                ? '#62d49a'
                : '#38bdf8'
              : 'rgba(200, 205, 195, 0.25)';
            ctx.fillRect(p.x - totalW * 0.5 + k * (pipW + 1.5 * z), py, pipW, 3.5 * z);
          }
        }

        // Crisp Overhead Micro-Status Icons (non-hue-only shape badges!)
        if (z > 0.55) {
          this.drawOverheadStatusIcons(ctx, u, p.x, barY - (u.isVehicle && u.passengerCapacity > 0 ? 11 : 7) * z, z);
        }

        // Cover / Flanked shield glyph
        if (!u.isVehicle && !u.isStructure && (u.coverBonus >= 0.3 || u.flanked) && z > 0.55) {
          const sx = p.x + barW * 0.5 + 5 * z;
          const sy = barY + 2 * z;
          ctx.fillStyle = u.flanked
            ? '#ef4444'
            : u.coverBonus >= 0.65
              ? '#34d399'
              : '#fbbf24';
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4 * z);
          ctx.lineTo(sx + 3.5 * z, sy - 2 * z);
          ctx.lineTo(sx + 3 * z, sy + 2 * z);
          ctx.lineTo(sx, sy + 4.5 * z);
          ctx.lineTo(sx - 3 * z, sy + 2 * z);
          ctx.lineTo(sx - 3.5 * z, sy - 2 * z);
          ctx.closePath();
          ctx.fill();
        }
      }

      if (u.calloutText && z > 0.65) {
        ctx.font = `700 ${Math.round(10 * clamp(z, 0.8, 1.15))}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.85)';
        ctx.fillText(u.calloutText, p.x + 1, barY - 14 * z + 1);
        ctx.fillStyle =
          u.calloutText.includes('MEDIC') ||
          u.calloutText.includes('FLANKED') ||
          u.calloutText.includes('OUT OF AMMO') ||
          u.calloutText.includes('TRACKED') ||
          u.calloutText.includes('ROUT')
            ? '#fca5a5'
            : u.calloutText.includes('PATCHED') ||
                u.calloutText.includes('EMBARKED') ||
                u.calloutText.includes('GARRISON') ||
                u.calloutText.includes('APS') ||
                u.calloutText.includes('REPAIR') ||
                u.calloutText.includes('CLEARED')
              ? '#5eead4'
              : '#f6df9d';
        ctx.fillText(u.calloutText, p.x, barY - 14 * z);
      }
    }

    ctx.restore();
  }

  private drawOverheadStatusIcons(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    cx: number,
    cy: number,
    z: number
  ) {
    const badges: Array<{ label: string; bg: string; fg: string }> = [];
    if (u.routed) {
      badges.push({ label: 'ROUT', bg: '#7f1d1d', fg: '#fca5a5' });
    }
    if (u.tracksDamaged) {
      badges.push({ label: 'TRK', bg: '#78350f', fg: '#fde68a' });
    }
    if (u.turretDamaged) {
      badges.push({ label: 'TUR', bg: '#7c2d12', fg: '#fdba74' });
    }
    if (u.usesLimitedAmmo && u.team === 'player' && u.ammo <= Math.ceil(u.maxAmmo * 0.25)) {
      badges.push({ label: u.ammo <= 0 ? 'DRY' : 'AMMO', bg: '#451a03', fg: '#fbbf24' });
    }
    if (u.apsCharges > 0 && u.team === 'player' && u.selected) {
      badges.push({ label: `APS:${u.apsCharges}`, bg: '#0c4a6e', fg: '#7dd3fc' });
    }
    if (u.isRepairing) {
      badges.push({ label: 'FIX', bg: '#134e4a', fg: '#5eead4' });
    }
    if (u.stealthLevel > 0.3 && u.team === 'player') {
      badges.push({ label: 'CAMO', bg: '#1e293b', fg: '#cbd5e1' });
    }
    if (u.controlGroup && u.team === 'player') {
      badges.push({ label: `G${u.controlGroup}`, bg: '#1a2e22', fg: '#7de89d' });
    }
    if (badges.length === 0) return;

    const fontPx = Math.max(8, Math.round(8.2 * clamp(z, 0.85, 1.15)));
    ctx.font = `700 ${fontPx}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    const gap = 2 * z;
    let totalW = 0;
    const widths = badges.map((b) => ctx.measureText(b.label).width + 5 * z);
    for (let i = 0; i < widths.length; i++) totalW += widths[i] + (i > 0 ? gap : 0);

    let x = cx - totalW * 0.5;
    for (let i = 0; i < badges.length; i++) {
      const b = badges[i];
      const w = widths[i];
      ctx.fillStyle = b.bg;
      ctx.fillRect(x, cy - fontPx * 0.85, w, fontPx + 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x, cy - fontPx * 0.85, w, fontPx + 2);
      ctx.fillStyle = b.fg;
      ctx.fillText(b.label, x + w * 0.5, cy + 0.5);
      x += w + gap;
    }
  }

  private drawHqStructure(ctx: CanvasRenderingContext2D, u: Unit, p: Vec2, z: number) {
    const isPlayer = u.team === 'player';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 4 * z, 46 * z, 23 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#9e8d6c';
    ctx.lineWidth = 6 * z;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 40 * z, 20 * z, 0, 0, Math.PI * 2);
    ctx.stroke();

    const bw = 28 * z;
    const bh = 14 * z;
    const height = 28 * z;
    ctx.fillStyle = u.hitFlash > 0.2 ? '#ffffff' : isPlayer ? '#4e5d52' : '#5e4946';
    ctx.beginPath();
    ctx.moveTo(p.x - bw, p.y);
    ctx.lineTo(p.x, p.y + bh);
    ctx.lineTo(p.x, p.y + bh - height);
    ctx.lineTo(p.x - bw, p.y - height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = u.hitFlash > 0.2 ? '#ffffff' : isPlayer ? '#37423a' : '#453431';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + bh);
    ctx.lineTo(p.x + bw, p.y);
    ctx.lineTo(p.x + bw, p.y - height);
    ctx.lineTo(p.x, p.y + bh - height);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isPlayer ? '#637567' : '#735753';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - bh - height);
    ctx.lineTo(p.x + bw, p.y - height);
    ctx.lineTo(p.x, p.y + bh - height);
    ctx.lineTo(p.x - bw, p.y - height);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#c8c4b8';
    ctx.lineWidth = 2 * z;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - height);
    ctx.lineTo(p.x, p.y - height - 20 * z);
    ctx.stroke();

    ctx.fillStyle = isPlayer ? '#49b882' : '#d94d42';
    ctx.fillRect(p.x, p.y - height - 20 * z, 16 * z, 8 * z);
  }

  private drawVehicle(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    hullColor: string,
    p: Vec2,
    z: number
  ) {
    const isoDir = worldToIso(Math.cos(u.facing), Math.sin(u.facing));
    const hullAngle = Math.atan2(isoDir.y, isoDir.x);

    const turDir = worldToIso(Math.cos(u.turretAngle), Math.sin(u.turretAngle));
    const turAngle = Math.atan2(turDir.y, turDir.x);

    const isTank = u.kind === 'tank';
    const isAmmo = u.kind === 'ammo_truck';
    const isEw = u.kind === 'ew_vehicle';
    const isApc = u.kind === 'apc_truck';
    const isTech = u.kind === 'technical';
    const len = (isTank ? 34 : isApc ? 32 : isAmmo || isEw ? 30 : isTech ? 24 : 28) * z;
    const wid = (isTank ? 20 : isApc ? 16 : isAmmo || isEw ? 15 : isTech ? 13 : 16) * z;

    ctx.save();
    ctx.translate(p.x, p.y);

    ctx.save();
    ctx.rotate(hullAngle);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(-len * 0.52 + 3 * z, -wid * 0.52 + 4 * z, len * 1.04, wid * 1.04);

    ctx.fillStyle = '#1e201e';
    ctx.fillRect(-len * 0.5, -wid * 0.58, len, wid * 0.24);
    ctx.fillRect(-len * 0.5, wid * 0.34, len, wid * 0.24);

    ctx.fillStyle = u.hitFlash > 0.2 ? '#fef08a' : hullColor;
    ctx.strokeStyle = '#1d211d';
    ctx.lineWidth = 1.4;
    ctx.fillRect(-len * 0.46, -wid * 0.44, len * 0.92, wid * 0.88);
    ctx.strokeRect(-len * 0.46, -wid * 0.44, len * 0.92, wid * 0.88);

    // Team stripe
    ctx.fillStyle = u.team === 'player' ? '#49b882' : '#d94d42';
    ctx.fillRect(-len * 0.38, -wid * 0.32, 4 * z, wid * 0.64);

    // Role-specific hull cargo
    if (isAmmo) {
      ctx.fillStyle = '#9c8a56';
      ctx.fillRect(-len * 0.4, -wid * 0.35, len * 0.54, wid * 0.7);
      ctx.fillStyle = '#f0c76e';
      ctx.fillRect(-len * 0.32, -wid * 0.22, len * 0.16, wid * 0.44);
      ctx.fillRect(-len * 0.08, -wid * 0.22, len * 0.16, wid * 0.44);
    } else if (isEw) {
      // EW Radar dish housing
      ctx.fillStyle = '#2c3d46';
      ctx.fillRect(-len * 0.36, -wid * 0.34, len * 0.48, wid * 0.68);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8 * z;
      ctx.beginPath();
      ctx.arc(-len * 0.12, 0, 5.5 * z, 0, Math.PI * 2);
      ctx.stroke();
    } else if (isApc) {
      // Firing port slits along APC sides
      ctx.fillStyle = '#111413';
      for (let s = -1; s <= 1; s++) {
        ctx.fillRect(s * 6 * z - 1.5 * z, -wid * 0.44, 3 * z, 2 * z);
        ctx.fillRect(s * 6 * z - 1.5 * z, wid * 0.32, 3 * z, 2 * z);
      }
    }
    // Rear engine deck louver vents & front glacis armor bevel
    if (!isAmmo && !isEw) {
      ctx.fillStyle = 'rgba(14, 16, 15, 0.42)';
      for (let g = 0; g < 3; g++) {
        ctx.fillRect(-len * 0.41 + g * 3.2 * z, -wid * 0.3, 1.8 * z, wid * 0.6);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(len * 0.16, -wid * 0.4, len * 0.28, wid * 0.8);
    }

    // Bolted segmented ERA reactive armor bricks on tank/IFV front & sides
    if (u.eraFrontHp > 0) {
      ctx.fillStyle = '#9aa888';
      ctx.strokeStyle = '#242922';
      ctx.lineWidth = 0.8;
      for (let b = -1; b <= 1; b++) {
        ctx.fillRect(len * 0.39, b * wid * 0.24 - wid * 0.1, 3.4 * z, wid * 0.2);
        ctx.strokeRect(len * 0.39, b * wid * 0.24 - wid * 0.1, 3.4 * z, wid * 0.2);
      }
    }
    if (u.eraSideHp > 0) {
      ctx.fillStyle = '#89967a';
      ctx.strokeStyle = '#242922';
      ctx.lineWidth = 0.7;
      for (let b = 0; b < 4; b++) {
        const bx = -len * 0.28 + b * (len * 0.14);
        ctx.fillRect(bx, -wid * 0.5, len * 0.12, 2.5 * z);
        ctx.fillRect(bx, wid * 0.38, len * 0.12, 2.5 * z);
      }
    }
    ctx.restore();

    if (!isAmmo && !isEw) {
      ctx.save();
      ctx.translate(0, -4 * z);
      ctx.rotate(turAngle);
      const recoilOff = u.recoil * 3.5 * z;

      // Main cannon barrel with muzzle brake / bore evacuator
      ctx.strokeStyle = '#222623';
      ctx.lineWidth = (isTank ? 4 : isApc ? 2.1 : 2.8) * z;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo((isTank ? 29 : isApc ? 16 : 21) * z - recoilOff, 0);
      ctx.stroke();
      if (isTank) {
        ctx.fillStyle = '#323733';
        ctx.fillRect(12 * z - recoilOff, -2.6 * z, 5 * z, 5.2 * z);
      }

      // Turret bustle & armored shell
      ctx.fillStyle = u.hitFlash > 0.2 ? '#ffffff' : hullColor;
      ctx.strokeStyle = '#181a18';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-7.5 * z, -5.8 * z, (isTank ? 18 : isApc ? 11 : 13.5) * z, 11.6 * z);
      ctx.strokeRect(-7.5 * z, -5.8 * z, (isTank ? 18 : isApc ? 11 : 13.5) * z, 11.6 * z);

      // Commander cupola hatch & thin whip radio antenna
      ctx.fillStyle = 'rgba(20, 24, 21, 0.55)';
      ctx.beginPath();
      ctx.arc(-2 * z, -1.2 * z, 3.1 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 188, 178, 0.55)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-6 * z, 3.5 * z);
      ctx.lineTo(-14 * z, 8 * z);
      ctx.stroke();

      // APS hard-kill radar glint on turret when ready
      if (u.apsCharges > 0 && u.apsCooldown <= 0) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(-2 * z, -4.5 * z, 2 * z, 0, Math.PI * 2);
        ctx.fill();
      }

      if (u.muzzleFlash > 0.18) {
        const mx = (isTank ? 31 : 22) * z;
        const flashR = (isTank ? 14 : 9) * z * u.muzzleFlash;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(mx, 0, 1, mx, 0, flashR);
        grad.addColorStop(0, 'rgba(255, 250, 220, 0.98)');
        grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.72)');
        grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mx, 0, flashR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // APS Hard-Kill Intercept Shock Ring
    if (u.apsFlashTimer > 0) {
      const t = 1 - clamp(u.apsFlashTimer / 0.32, 0, 1);
      ctx.strokeStyle = `rgba(224, 242, 254, ${1 - t})`;
      ctx.lineWidth = 2.4 * z;
      ctx.beginPath();
      ctx.ellipse(0, -4 * z, (18 + t * 24) * z, (10 + t * 13) * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Firing port muzzle sparks when embarked infantry shoot out of moving vehicle!
    if (u.passengerIds.length > 0 && u.muzzleFlash > 0.35 && (isApc || isTech || u.kind === 'ifv')) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(Math.cos(turAngle + 0.6) * 11 * z, Math.sin(turAngle + 0.6) * 7 * z - 3 * z, 3.2 * z, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawInfantry(
    ctx: CanvasRenderingContext2D,
    u: Unit,
    uniformColor: string,
    helmetColor: string,
    p: Vec2,
    z: number
  ) {
    const bob = Math.hypot(u.vx, u.vy) > 5 ? Math.abs(Math.sin(u.walkCycle)) * 2.2 * z : 0;
    const isProne = u.posture === 'prone' || u.posture === 'downed';
    const isCrouch = u.posture === 'crouching' || u.posture === 'in_trench';
    const bodyH = isProne ? 4 * z : isCrouch ? 8 * z : 12 * z;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 1 * z, (isProne ? 8 : u.needsSetup ? 9 : 5.5) * z, (u.needsSetup ? 4.5 : 3) * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crew-served weapon emplacements (HMG tripod, GMG launcher, 81mm Mortar tube)
    if (u.kind === 'mortar_team' && !isProne) {
      // Baseplate + angled mortar tube
      ctx.fillStyle = '#333633';
      ctx.beginPath();
      ctx.ellipse(p.x + 5 * z, p.y, 6 * z, 3 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7b847a';
      ctx.lineWidth = 3.2 * z;
      ctx.beginPath();
      ctx.moveTo(p.x + 5 * z, p.y);
      ctx.lineTo(p.x + 11 * z, p.y - 13 * z);
      ctx.stroke();
      if (u.muzzleFlash > 0.25) {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(p.x + 11 * z, p.y - 14 * z, 5 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if ((u.kind === 'hmg_team' || u.kind === 'gmg_team') && !isProne) {
      // Tripod legs + sandbag rest
      ctx.strokeStyle = '#2c2f2d';
      ctx.lineWidth = 1.8 * z;
      ctx.beginPath();
      ctx.moveTo(p.x + 6 * z, p.y - 6 * z);
      ctx.lineTo(p.x + 2 * z, p.y + 1 * z);
      ctx.moveTo(p.x + 6 * z, p.y - 6 * z);
      ctx.lineTo(p.x + 10 * z, p.y + 1 * z);
      ctx.stroke();
    }

    if (isProne) {
      ctx.fillStyle = u.hitFlash > 0.2 ? '#ffffff' : uniformColor;
      ctx.fillRect(p.x - 6 * z, p.y - 3 * z, 11 * z, 4.5 * z);
      ctx.fillStyle = helmetColor;
      ctx.beginPath();
      ctx.arc(p.x + 5 * z, p.y - 1.5 * z, 3.2 * z, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const yBase = p.y - bob;

      if (u.posture !== 'in_trench') {
        const stride = Math.sin(u.walkCycle) * 2.4 * z;
        ctx.strokeStyle = '#252420';
        ctx.lineWidth = 2.2 * z;
        ctx.beginPath();
        ctx.moveTo(p.x - 1.8 * z, yBase - bodyH * 0.4);
        ctx.lineTo(p.x - 1.8 * z + stride, yBase);
        ctx.moveTo(p.x + 1.8 * z, yBase - bodyH * 0.4);
        ctx.lineTo(p.x + 1.8 * z - stride, yBase);
        ctx.stroke();
      }

      // Assault backpack / faction plate carrier vest silhouette
      ctx.fillStyle = u.faction === 'west' ? '#6d6552' : u.faction === 'east' ? '#3a4236' : '#5e5240';
      ctx.fillRect(p.x - 5.2 * z, yBase - bodyH - 1.2 * z, 2.1 * z, 4.8 * z);

      ctx.fillStyle = u.hitFlash > 0.2 ? '#ffffff' : uniformColor;
      ctx.strokeStyle = '#181a18';
      ctx.lineWidth = 1;
      const torsoW = u.kind === 'storm_breacher' ? 8.8 * z : 7.6 * z;
      ctx.fillRect(p.x - torsoW * 0.5, yBase - bodyH - 2 * z, torsoW, bodyH * 0.72);
      ctx.strokeRect(p.x - torsoW * 0.5, yBase - bodyH - 2 * z, torsoW, bodyH * 0.72);

      // Role & specialist rig details
      if (u.kind === 'medic') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(p.x - 2.5 * z, yBase - bodyH - 1 * z, 5 * z, 5 * z);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(p.x - 0.8 * z, yBase - bodyH, 1.6 * z, 3.2 * z);
        ctx.fillRect(p.x - 1.8 * z, yBase - bodyH + 0.9 * z, 3.6 * z, 1.5 * z);
      } else if (u.kind === 'ew_specialist') {
        ctx.fillStyle = '#0ea5e9';
        ctx.fillRect(p.x - 5.5 * z, yBase - bodyH - 1.5 * z, 2.5 * z, 6 * z);
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.4 * z;
        ctx.beginPath();
        ctx.moveTo(p.x - 4.2 * z, yBase - bodyH - 1.5 * z);
        ctx.lineTo(p.x - 4.2 * z, yBase - bodyH - 12 * z);
        ctx.stroke();
      } else if (u.kind === 'engineer') {
        ctx.fillStyle = '#d97706';
        ctx.fillRect(p.x - 5.5 * z, yBase - bodyH - 1 * z, 2.6 * z, 5.5 * z);
      } else if (u.kind === 'sniper' || u.kind === 'observer' || u.kind === 'guerrilla') {
        // Ghillie / woodland camo hood & poncho
        ctx.fillStyle = u.kind === 'guerrilla' ? '#5e6142' : '#4d5d43';
        ctx.fillRect(p.x - 4.5 * z, yBase - bodyH - 2.5 * z, 9 * z, 4.8 * z);
      } else if (u.kind === 'storm_breacher') {
        // Heavy dark charcoal ballistic armor vest
        ctx.fillStyle = '#25292c';
        ctx.fillRect(p.x - 4.2 * z, yBase - bodyH - 1.8 * z, 8.4 * z, 5.6 * z);
        ctx.fillStyle = u.team === 'player' ? '#5cd69a' : '#ef6054';
        ctx.fillRect(p.x - 3 * z, yBase - bodyH - 1.5 * z, 6 * z, 1.4 * z);
      } else if (u.kind === 'ranger') {
        // Tan tactical plate carrier rig
        ctx.fillStyle = '#9c8b68';
        ctx.fillRect(p.x - 3.3 * z, yBase - bodyH - 1.4 * z, 6.6 * z, 4.4 * z);
      } else if (u.kind === 'rpo_trooper') {
        // Hazard orange chest band for thermobaric team
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(p.x - 3.2 * z, yBase - bodyH - 1.2 * z, 6.4 * z, 2.4 * z);
      } else if (u.kind === 'drone_hunter') {
        // High-contrast AA spotting band
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(p.x - 3.2 * z, yBase - bodyH - 1.2 * z, 6.4 * z, 2 * z);
      } else {
        ctx.fillStyle = u.team === 'player' ? '#5cd69a' : '#ef6054';
        ctx.fillRect(p.x - 3 * z, yBase - bodyH - 1.5 * z, 6 * z, 1.8 * z);
      }

      // Faction-distinct headgear (West FAST helmet+NVG, East Ratnik dome, Rebel shemagh/boonie)
      ctx.fillStyle =
        u.kind === 'sniper' || u.kind === 'observer' || u.kind === 'guerrilla' ? '#58694c' : helmetColor;
      ctx.beginPath();
      ctx.arc(p.x, yBase - bodyH - 4.5 * z, (u.kind === 'storm_breacher' ? 3.9 : 3.5) * z, 0, Math.PI * 2);
      ctx.fill();
      if (u.faction === 'west') {
        // FAST helmet NVG shroud glint
        ctx.fillStyle = '#c8be9d';
        ctx.fillRect(p.x - 1.2 * z, yBase - bodyH - 6.6 * z, 2.4 * z, 1.5 * z);
      } else if (u.faction === 'rebels') {
        // Shemagh neck wrap / headscarf
        ctx.fillStyle = '#a38f6d';
        ctx.fillRect(p.x - 3.4 * z, yBase - bodyH - 3.2 * z, 6.8 * z, 1.6 * z);
      }

      const aimIso = worldToIso(Math.cos(u.facing), Math.sin(u.facing));
      const len = Math.hypot(aimIso.x, aimIso.y) || 1;
      const gunLen =
        u.kind === 'sniper' || u.kind === 'drone_hunter'
          ? 16
          : u.kind === 'hmg_team' || u.kind === 'gmg_team' || u.kind === 'javelin_team'
            ? 14.5
            : u.kind === 'at_trooper' || u.kind === 'grenadier' || u.kind === 'rpo_trooper'
              ? 12.5
              : u.kind === 'ranger'
                ? 11
                : u.kind === 'storm_breacher'
                  ? 8.5
                  : 9.5;
      const gx = (aimIso.x / len) * gunLen * z;
      const gy = (aimIso.y / len) * gunLen * z;

      ctx.strokeStyle =
        u.kind === 'javelin_team'
          ? '#6c7c58'
          : u.kind === 'rpo_trooper'
            ? '#c2410c'
            : u.kind === 'gmg_team'
              ? '#657354'
              : u.kind === 'at_trooper'
                ? '#525f3f'
                : u.kind === 'drone_hunter'
                  ? '#334155'
                  : u.kind === 'grenadier'
                    ? '#4b4c46'
                    : '#1b1d1c';
      ctx.lineWidth =
        (u.kind === 'hmg_team' || u.kind === 'gmg_team' || u.kind === 'javelin_team'
          ? 3.6
          : u.kind === 'at_trooper' || u.kind === 'rpo_trooper'
            ? 3.2
            : 2) * z;
      ctx.beginPath();
      ctx.moveTo(p.x, yBase - bodyH);
      ctx.lineTo(p.x + gx, yBase - bodyH + gy);
      ctx.stroke();

      // Javelin CLU flared nosecap or RPO orange canister stripe
      if (u.kind === 'javelin_team') {
        ctx.fillStyle = '#3f4b34';
        ctx.beginPath();
        ctx.arc(p.x + gx * 0.85, yBase - bodyH + gy * 0.85, 2.3 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.kind === 'rpo_trooper') {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(p.x + gx * 0.65, yBase - bodyH + gy * 0.65, 1.8 * z, 0, Math.PI * 2);
        ctx.fill();
      }

      if (u.muzzleFlash > 0.22 && u.kind !== 'mortar_team') {
        const fx = p.x + gx;
        const fy = yBase - bodyH + gy;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const isFlame = u.kind === 'gmg_team' || u.kind === 'grenadier' || u.kind === 'rpo_trooper';
        const rad = (isFlame ? 8.5 : 6.2) * z * u.muzzleFlash;
        const grad = ctx.createRadialGradient(fx, fy, 0.8, fx, fy, rad);
        grad.addColorStop(0, 'rgba(255, 252, 224, 0.96)');
        grad.addColorStop(0.5, isFlame ? 'rgba(251, 146, 60, 0.68)' : 'rgba(253, 224, 71, 0.62)');
        grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(fx, fy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawGroundPingsAndTelegraphs(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;

    for (const ping of sim.pings) {
      const p = worldToScreen(ping.x, ping.y, 0, camera, vw, vh);
      const t = 1 - ping.life / ping.maxLife;
      const r = (10 + t * 22) * z;
      ctx.save();
      ctx.globalAlpha = clamp(1 - t, 0, 1);
      ctx.strokeStyle =
        ping.kind === 'attack'
          ? '#ef4444'
          : ping.kind === 'force_fire'
            ? '#f59e0b'
            : ping.kind === 'rescue' || ping.kind === 'board'
              ? '#5eead4'
              : ping.kind === 'resupply'
                ? '#f0c76e'
                : '#7de89d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (ping.kind === 'force_fire') {
        ctx.beginPath();
        ctx.moveTo(p.x - r * 1.15, p.y);
        ctx.lineTo(p.x + r * 1.15, p.y);
        ctx.moveTo(p.x, p.y - r * 0.65);
        ctx.lineTo(p.x, p.y + r * 0.65);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const tel of sim.telegraphs) {
      const rx = tel.radius * 0.86 * z;
      const ry = tel.radius * 0.43 * z;
      const pulse = 0.55 + Math.sin(sim.elapsedSec * 12) * 0.25;
      ctx.save();

      if (tel.kind === 'creeping_barrage' && tel.endX !== undefined && tel.endY !== undefined) {
        const pStart = worldToScreen(tel.x, tel.y, 0, camera, vw, vh);
        const pEnd = worldToScreen(tel.endX, tel.endY, 0, camera, vw, vh);
        ctx.strokeStyle = `rgba(249, 115, 22, ${pulse + 0.15})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const total = tel.totalStages ?? 4;
        const activeStage = tel.stageIndex ?? 0;
        for (let s = 0; s < total; s++) {
          const st = total > 1 ? s / (total - 1) : 0;
          const sp = worldToScreen(
            tel.x + (tel.endX - tel.x) * st,
            tel.y + (tel.endY - tel.y) * st,
            0,
            camera,
            vw,
            vh
          );
          const isCur = s === activeStage;
          ctx.strokeStyle = isCur ? '#fb923c' : 'rgba(239, 68, 68, 0.45)';
          ctx.fillStyle = isCur ? 'rgba(249, 115, 22, 0.2)' : 'rgba(239, 68, 68, 0.06)';
          ctx.lineWidth = isCur ? 2.4 : 1.3;
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        const p = worldToScreen(tel.x, tel.y, 0, camera, vw, vh);
        const isSmoke = tel.kind === 'smoke_screen';
        const isAirburst = tel.kind === 'artillery_airburst';
        const isCluster = tel.kind === 'artillery_cluster';
        ctx.strokeStyle = isSmoke
          ? `rgba(210, 224, 220, ${pulse})`
          : isAirburst
            ? `rgba(251, 191, 36, ${pulse + 0.2})`
            : isCluster
              ? `rgba(249, 115, 22, ${pulse + 0.2})`
              : `rgba(239, 68, 68, ${pulse + 0.15})`;
        ctx.fillStyle = isSmoke
          ? 'rgba(200, 215, 210, 0.12)'
          : isAirburst
            ? 'rgba(251, 191, 36, 0.14)'
            : 'rgba(239, 68, 68, 0.14)';
        ctx.lineWidth = 2.2;
        if (isAirburst || isCluster) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        const rem = clamp(tel.delay / tel.maxDelay, 0, 1);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, rx * rem, ry * rem, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const u of sim.units) {
      if (u.draggingUnitId && u.posture !== 'dead') {
        const patient = sim.units.find((x) => x.id === u.draggingUnitId);
        if (patient) {
          const a = worldToScreen(u.x, u.y, 6, camera, vw, vh);
          const b = worldToScreen(patient.x, patient.y, 2, camera, vw, vh);
          ctx.save();
          ctx.strokeStyle = '#5eead4';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    }
  }

  private drawFortifyGhost(
    ctx: CanvasRenderingContext2D,
    fortType: string,
    hover: Vec2,
    camera: CameraState,
    vw: number,
    vh: number,
    facing = -Math.PI * 0.25
  ) {
    const z = camera.zoom;
    const p = worldToScreen(hover.x, hover.y, 0, camera, vw, vh);
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 232, 157, 0.92)';
    ctx.fillStyle = 'rgba(125, 232, 157, 0.22)';
    ctx.lineWidth = 2;
    if (
      fortType === 'trench' ||
      fortType === 'sandbag' ||
      fortType === 'barbed_wire' ||
      fortType === 'dragons_teeth' ||
      fortType === 'drone_net'
    ) {
      // Polyline start crosshair reticle
      if (fortType === 'drone_net') {
        ctx.strokeStyle = 'rgba(190, 242, 100, 0.92)';
        ctx.fillStyle = 'rgba(163, 206, 128, 0.22)';
      }
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 16 * z, 8 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 10 * z, p.y);
      ctx.lineTo(p.x + 10 * z, p.y);
      ctx.moveTo(p.x, p.y - 6 * z);
      ctx.lineTo(p.x, p.y + 6 * z);
      ctx.stroke();
    } else if (fortType === 'pillbox' || fortType === 'mg_nest') {
      const rad = fortType === 'pillbox' ? 28 : 22;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad * 0.86 * z, rad * 0.43 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const ap = worldToScreen(hover.x + Math.cos(facing) * 44, hover.y + Math.sin(facing) * 44, 0, camera, vw, vh);
      ctx.strokeStyle = '#f0c76e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ap.x, ap.y);
      ctx.stroke();
    } else {
      const rad = 24;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad * 0.86 * z, rad * 0.43 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawForceFireCursor(
    ctx: CanvasRenderingContext2D,
    hover: Vec2,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const p = worldToScreen(hover.x, hover.y, 0, camera, vw, vh);
    const rx = 20 * z;
    const ry = 10 * z;
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - rx * 1.4, p.y);
    ctx.lineTo(p.x + rx * 1.4, p.y);
    ctx.moveTo(p.x, p.y - ry * 1.4);
    ctx.lineTo(p.x, p.y + ry * 1.4);
    ctx.stroke();

    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde68a';
    ctx.fillText('FORCE FIRE', p.x + 14, p.y - 12);
    ctx.restore();
  }

  private drawSupportCursor(
    ctx: CanvasRenderingContext2D,
    powerId: string,
    hover: Vec2,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    const p = worldToScreen(hover.x, hover.y, 0, camera, vw, vh);
    const rad =
      powerId === 'recon_drone'
        ? 295
        : powerId === 'illumination_flare'
          ? 300
          : powerId === 'artillery_cluster'
            ? 138
            : powerId === 'artillery_airburst'
              ? 114
              : powerId === 'artillery'
                ? 108
                : powerId === 'creeping_barrage'
                  ? 88
                  : powerId === 'smoke_screen'
                    ? 95
                    : powerId === 'ground_ugv'
                      ? 84
                      : 68;
    const stroke =
      powerId === 'recon_drone'
        ? '#38bdf8'
        : powerId === 'illumination_flare'
          ? '#fde047'
          : powerId === 'artillery_airburst'
            ? '#fbbf24'
            : powerId === 'smoke_screen'
              ? '#cbd5e1'
              : powerId === 'fiber_optic_drone'
                ? '#e2e8f0'
                : '#f97316';
    const fill =
      powerId === 'recon_drone'
        ? 'rgba(56,189,248,0.08)'
        : powerId === 'illumination_flare'
          ? 'rgba(253,224,71,0.1)'
          : powerId === 'artillery_airburst'
            ? 'rgba(251,191,36,0.14)'
            : powerId === 'smoke_screen'
              ? 'rgba(203,213,225,0.14)'
              : 'rgba(249,115,22,0.14)';

    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.fillStyle = fill;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rad * 0.86 * z, rad * 0.43 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawProjectilesAndDrones(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number,
    useFog: boolean
  ) {
    const z = camera.zoom;

    for (const pr of sim.projectiles) {
      const p = worldToScreen(pr.x, pr.y, pr.z, camera, vw, vh);
      ctx.save();
      if (pr.kind === 'bullet' || pr.kind === 'autocannon' || pr.kind === 'sniper_round') {
        const tailMult = pr.kind === 'sniper_round' ? 0.06 : pr.kind === 'autocannon' ? 0.05 : 0.032;
        const tailX = pr.x - pr.vx * tailMult;
        const tailY = pr.y - pr.vy * tailMult;
        const tp = worldToScreen(tailX, tailY, pr.z, camera, vw, vh);
        ctx.strokeStyle =
          pr.kind === 'sniper_round'
            ? '#e0f2fe'
            : pr.kind === 'autocannon'
              ? '#fb923c'
              : pr.team === 'player'
                ? '#fef08a'
                : '#fca5a5';
        ctx.lineWidth = (pr.kind === 'autocannon' ? 2.8 : pr.kind === 'sniper_round' ? 2.2 : 1.7) * clamp(z, 0.7, 1.3);
        ctx.beginPath();
        ctx.moveTo(tp.x, tp.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (pr.kind === 'shell' || pr.kind === 'rpg' || pr.kind === 'thermobaric') {
        const tailX = pr.x - pr.vx * 0.068;
        const tailY = pr.y - pr.vy * 0.068;
        const tp = worldToScreen(tailX, tailY, pr.z, camera, vw, vh);
        ctx.strokeStyle = pr.kind === 'thermobaric' ? '#f97316' : '#fdba74';
        ctx.lineWidth = (pr.kind === 'thermobaric' ? 4 : 3.2) * z;
        ctx.beginPath();
        ctx.moveTo(tp.x, tp.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.fillStyle = pr.kind === 'thermobaric' ? '#fef08a' : '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, (pr.kind === 'thermobaric' ? 3.8 : 3) * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Arcing grenades, GMG bursts, dropped bombs, Javelin top-attack missiles, smoke canisters & mortar shells
        const gP = worldToScreen(pr.x, pr.y, 0, camera, vw, vh);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(gP.x, gP.y, 3.2 * z, 1.6 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle =
          pr.kind === 'javelin'
            ? '#fef08a'
            : pr.kind === 'smoke_canister'
              ? '#cbd5e1'
              : pr.kind === 'mortar'
                ? pr.airburst
                  ? '#fde047'
                  : '#f97316'
                : pr.kind === 'gmg_grenade' || pr.kind === 'gl_grenade'
                  ? '#fbbf24'
                  : pr.kind === 'drop_grenade'
                    ? '#ef4444'
                    : '#4d7c0f';
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          (pr.kind === 'javelin' ? 4.8 : pr.kind === 'mortar' ? 4.5 : 3.2) * z,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.restore();
    }

    for (const d of sim.drones) {
      if (useFog && d.team === 'enemy' && !sim.fog.isWorldVisible(d.x, d.y)) continue;
      const groundP = worldToScreen(d.x, d.y, 0, camera, vw, vh);
      const airP = worldToScreen(d.x, d.y, d.z, camera, vw, vh);

      ctx.save();
      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(groundP.x, groundP.y, 7 * z, 3.5 * z, 0, 0, Math.PI * 2);
      ctx.fill();

      // Fiber-Optic Drone trailing silver tether line back to launch origin!
      if (d.droneType === 'fiber_optic') {
        const originP = worldToScreen(d.tetherOrigin.x, d.tetherOrigin.y, 6, camera, vw, vh);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.52)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(originP.x, originP.y);
        ctx.quadraticCurveTo(
          (originP.x + airP.x) * 0.5,
          (originP.y + airP.y) * 0.5 + 22 * z,
          airP.x,
          airP.y
        );
        ctx.stroke();
      } else if (d.droneType === 'fpv') {
        const targetP = worldToScreen(d.targetX, d.targetY, 0, camera, vw, vh);
        ctx.strokeStyle = d.team === 'player' ? 'rgba(92, 214, 154, 0.45)' : 'rgba(239, 68, 68, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(airP.x, airP.y);
        ctx.lineTo(targetP.x, targetP.y);
        ctx.stroke();
      }

      // Airframe
      if (d.droneType === 'recon') {
        // Fixed-wing / larger recon UAV silhouette
        ctx.strokeStyle = '#d4d8d2';
        ctx.lineWidth = 2.6 * z;
        ctx.beginPath();
        ctx.moveTo(airP.x - 10 * z, airP.y);
        ctx.lineTo(airP.x + 10 * z, airP.y);
        ctx.moveTo(airP.x, airP.y - 6 * z);
        ctx.lineTo(airP.x, airP.y + 6 * z);
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(airP.x, airP.y, 3.2 * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Quadcopter X-frame
        ctx.strokeStyle = '#181a19';
        ctx.lineWidth = 2.5 * z;
        ctx.beginPath();
        ctx.moveTo(airP.x - 6 * z, airP.y - 3 * z);
        ctx.lineTo(airP.x + 6 * z, airP.y + 3 * z);
        ctx.moveTo(airP.x - 6 * z, airP.y + 3 * z);
        ctx.lineTo(airP.x + 6 * z, airP.y - 3 * z);
        ctx.stroke();

        ctx.fillStyle =
          d.droneType === 'fiber_optic'
            ? '#f8fafc'
            : d.droneType === 'grenade_dropper'
              ? '#fbbf24'
              : d.team === 'player'
                ? '#34d399'
                : '#ef4444';
        ctx.beginPath();
        ctx.arc(airP.x, airP.y, 3.2 * z, 0, Math.PI * 2);
        ctx.fill();

        // Grenade pips beneath grenade-dropper
        if (d.droneType === 'grenade_dropper' && d.grenadesRemaining > 0) {
          ctx.fillStyle = '#f97316';
          for (let g = 0; g < d.grenadesRemaining; g++) {
            ctx.beginPath();
            ctx.arc(airP.x + (g - 1) * 3.5 * z, airP.y + 5 * z, 1.8 * z, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Jamming exposure bar above wireless drone if being jammed
      if (d.jamExposure > 0.05) {
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(airP.x - 10 * z, airP.y - 10 * z, 20 * z, 3 * z);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(airP.x - 10 * z, airP.y - 10 * z, 20 * z * clamp(d.jamExposure, 0, 1), 3 * z);
      }

      ctx.restore();
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    ctx.save();
    for (let i = 0; i < sim.particles.length; i++) {
      const pt = sim.particles[i];
      if (!pt.active) continue;
      const p = worldToScreen(pt.x, pt.y, pt.z, camera, vw, vh);
      const lifeRatio = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.globalAlpha = pt.alpha * lifeRatio;
      if (pt.kind === 'casing') {
        ctx.fillStyle = pt.color;
        ctx.fillRect(p.x - 1.4 * z, p.y - 0.7 * z, 2.8 * z, 1.3 * z);
      } else if (pt.kind === 'ember') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const r = Math.max(1.5, pt.size * z);
        ctx.fillStyle = 'rgba(251, 146, 60, 0.35)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (pt.kind === 'aps') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2 * z;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, pt.size * z), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.2, pt.size * z), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawSmokeClouds(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number
  ) {
    const z = camera.zoom;
    ctx.save();
    for (const s of sim.smokes) {
      const p = worldToScreen(s.x, s.y, 12, camera, vw, vh);
      const fade = clamp(s.life / 3, 0, 1);
      const rx = s.radius * 0.84 * z;
      const ry = s.radius * 0.46 * z;
      ctx.fillStyle = `rgba(205, 212, 208, ${0.38 * fade})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(228, 232, 228, ${0.46 * fade})`;
      ctx.beginPath();
      ctx.ellipse(p.x - rx * 0.14, p.y - ry * 0.12, rx * 0.65, ry * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawNatoStrategicSymbols(
    ctx: CanvasRenderingContext2D,
    sim: DefiladeSim,
    camera: CameraState,
    vw: number,
    vh: number,
    useFog: boolean,
    alpha: number
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const u of sim.units) {
      if (u.posture === 'dead' || u.mountedInId || u.garrisonedInId) continue;
      if (useFog && u.team === 'enemy' && !isUnitSpottedByFog(u, 'player', sim.fog, sim.flares, sim.units)) {
        continue;
      }

      const sp = worldToScreen(u.x, u.y, 0, camera, vw, vh);
      if (sp.x < -36 || sp.x > vw + 36 || sp.y < -36 || sp.y > vh + 36) continue;

      const isPlayer = u.team === 'player';
      const isHeavy = u.isVehicle || u.isStructure;
      const hw = isHeavy ? 13 : 10.5;
      const hh = isHeavy ? 8.5 : 7.2;

      const frameFill = u.posture === 'downed'
        ? '#3b241d'
        : isPlayer
          ? '#133125'
          : '#3b1514';
      const frameStroke = u.selected
        ? '#fef08a'
        : u.posture === 'downed'
          ? '#fca5a5'
          : isPlayer
            ? '#5cd69a'
            : '#ef5349';
      const glyphColor = u.selected ? '#fef9c3' : isPlayer ? '#bbf7d0' : '#fecaca';

      // Selection halo behind symbol
      if (u.selected && isPlayer) {
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.72)';
        ctx.lineWidth = 2;
        ctx.strokeRect(sp.x - hw - 3, sp.y - hh - 3, (hw + 3) * 2, (hh + 3) * 2);
      }

      // APP-6 Affiliation Frame: Friendly = Rectangle, Hostile = Diamond (non-hue-only differentiation!)
      ctx.fillStyle = frameFill;
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = u.selected ? 2 : 1.5;

      if (isPlayer) {
        ctx.fillRect(sp.x - hw, sp.y - hh, hw * 2, hh * 2);
        ctx.strokeRect(sp.x - hw, sp.y - hh, hw * 2, hh * 2);
      } else {
        const dSize = isHeavy ? 13.5 : 11;
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - dSize);
        ctx.lineTo(sp.x + dSize, sp.y);
        ctx.lineTo(sp.x, sp.y + dSize);
        ctx.lineTo(sp.x - dSize, sp.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Interior Military Role Symbol
      ctx.strokeStyle = glyphColor;
      ctx.fillStyle = glyphColor;
      ctx.lineWidth = 1.35;
      const ix = isPlayer ? hw - 2.5 : 6.2;
      const iy = isPlayer ? hh - 2.2 : 5.2;

      if (u.kind === 'hq') {
        // Command Post pennant & flagstaff
        ctx.beginPath();
        ctx.moveTo(sp.x - 4, sp.y + 4);
        ctx.lineTo(sp.x - 4, sp.y - 4.5);
        ctx.lineTo(sp.x + 5, sp.y - 1.5);
        ctx.lineTo(sp.x - 4, sp.y + 1);
        ctx.stroke();
      } else if (u.kind === 'tank') {
        // Armor tracked oval
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, ix * 0.78, iy * 0.68, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (u.kind === 'ifv' || u.kind === 'apc_truck' || u.kind === 'technical') {
        // Mechanized Infantry: crossed diagonal X + armor oval (wheeled dots under APC/technical)
        ctx.beginPath();
        ctx.moveTo(sp.x - ix, sp.y - iy);
        ctx.lineTo(sp.x + ix, sp.y + iy);
        ctx.moveTo(sp.x + ix, sp.y - iy);
        ctx.lineTo(sp.x - ix, sp.y + iy);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, ix * 0.68, iy * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (u.kind === 'ew_vehicle') {
        // Electronic Warfare lightning bolt
        ctx.beginPath();
        ctx.moveTo(sp.x + 2, sp.y - 5);
        ctx.lineTo(sp.x - 3, sp.y + 0.5);
        ctx.lineTo(sp.x + 1, sp.y + 0.5);
        ctx.lineTo(sp.x - 2, sp.y + 5);
        ctx.stroke();
      } else if (u.kind === 'ammo_truck') {
        // Logistics / Supply horizontal bar + axle dots
        ctx.beginPath();
        ctx.moveTo(sp.x - ix * 0.8, sp.y + 1.5);
        ctx.lineTo(sp.x + ix * 0.8, sp.y + 1.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sp.x - 3.5, sp.y - 2, 1.5, 0, Math.PI * 2);
        ctx.arc(sp.x + 3.5, sp.y - 2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.kind === 'mortar_team') {
        // Mortar solid dot + vertical trajectory shaft
        ctx.beginPath();
        ctx.arc(sp.x, sp.y + 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y + 2);
        ctx.lineTo(sp.x, sp.y - 4.5);
        ctx.stroke();
      } else if (u.kind === 'hmg_team' || u.kind === 'gmg_team') {
        // Heavy Weapons vertical arrow + crossbar
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y + 4.5);
        ctx.lineTo(sp.x, sp.y - 4.5);
        ctx.moveTo(sp.x - 3, sp.y - 1.5);
        ctx.lineTo(sp.x, sp.y - 4.5);
        ctx.lineTo(sp.x + 3, sp.y - 1.5);
        ctx.moveTo(sp.x - 3.5, sp.y + 1);
        ctx.lineTo(sp.x + 3.5, sp.y + 1);
        ctx.stroke();
      } else if (u.kind === 'at_trooper' || u.kind === 'javelin_team' || u.kind === 'rpo_trooper') {
        // Anti-Tank / Thermobaric inverted V chevron
        ctx.beginPath();
        ctx.moveTo(sp.x - ix * 0.78, sp.y + iy * 0.75);
        ctx.lineTo(sp.x, sp.y - iy * 0.8);
        ctx.lineTo(sp.x + ix * 0.78, sp.y + iy * 0.75);
        ctx.stroke();
      } else if (u.kind === 'sniper' || u.kind === 'observer' || u.kind === 'ranger') {
        // Reconnaissance diagonal slash + precision dot
        ctx.beginPath();
        ctx.moveTo(sp.x - ix, sp.y + iy);
        ctx.lineTo(sp.x + ix, sp.y - iy);
        ctx.stroke();
        if (u.kind === 'sniper') {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (u.kind === 'engineer') {
        // Combat Engineer / Sapper bridge E glyph
        ctx.beginPath();
        ctx.moveTo(sp.x - 4.5, sp.y + 3);
        ctx.lineTo(sp.x - 4.5, sp.y - 3);
        ctx.lineTo(sp.x + 4.5, sp.y - 3);
        ctx.lineTo(sp.x + 4.5, sp.y + 3);
        ctx.moveTo(sp.x, sp.y - 3);
        ctx.lineTo(sp.x, sp.y + 3);
        ctx.stroke();
      } else if (u.kind === 'ew_specialist') {
        // Infantry EW lightning bolt
        ctx.beginPath();
        ctx.moveTo(sp.x + 2, sp.y - 4.5);
        ctx.lineTo(sp.x - 2.5, sp.y + 0.5);
        ctx.lineTo(sp.x + 1, sp.y + 0.5);
        ctx.lineTo(sp.x - 2, sp.y + 4.5);
        ctx.stroke();
      } else if (u.kind === 'medic') {
        // Medical cross
        ctx.beginPath();
        ctx.moveTo(sp.x - 4, sp.y);
        ctx.lineTo(sp.x + 4, sp.y);
        ctx.moveTo(sp.x, sp.y - 4);
        ctx.lineTo(sp.x, sp.y + 4);
        ctx.stroke();
      } else {
        // Standard & Assault Infantry crossed diagonal X
        ctx.beginPath();
        ctx.moveTo(sp.x - ix, sp.y - iy);
        ctx.lineTo(sp.x + ix, sp.y + iy);
        ctx.moveTo(sp.x + ix, sp.y - iy);
        ctx.lineTo(sp.x - ix, sp.y + iy);
        ctx.stroke();
      }

      // Compact HP bar directly beneath NATO symbol
      const hpFrac = clamp(u.hp / Math.max(1, u.maxHp), 0, 1);
      const barW = hw * 1.9;
      const barY = sp.y + (isPlayer ? hh + 2.5 : (isHeavy ? 15 : 12.5));
      ctx.fillStyle = 'rgba(10, 12, 11, 0.85)';
      ctx.fillRect(sp.x - barW * 0.5, barY, barW, 2.8);
      ctx.fillStyle = hpFrac > 0.5 ? (isPlayer ? '#5cd69a' : '#ef5349') : hpFrac > 0.25 ? '#f59e0b' : '#f87171';
      ctx.fillRect(sp.x - barW * 0.5, barY, barW * hpFrac, 2.8);

      // Passenger count pips on top of transport NATO symbol
      if (u.passengerIds.length > 0 && isPlayer) {
        ctx.fillStyle = '#7dd3fc';
        const pips = Math.min(8, u.passengerIds.length);
        for (let pi = 0; pi < pips; pi++) {
          ctx.fillRect(sp.x - (pips * 3.2) * 0.5 + pi * 3.2, sp.y - hh - 4.5, 2.2, 2.4);
        }
      }
    }

    ctx.restore();
  }
}
