import { deflateSync } from 'node:zlib';

export interface Gradient {
  stops: Array<{ off: number; color: RGBA }>;
}

type RGBA = [number, number, number, number];

const GRAD: unique symbol = Symbol('gradient');

interface GradLike {
  [GRAD]: true;
  stops: Array<{ off: number; color: RGBA }>;
}

export function parseColor(input: unknown): RGBA {
  if (typeof input === 'object' && input !== null && (input as GradLike)[GRAD]) {
    const g = input as GradLike;
    return sampleStops(g.stops, 0.5);
  }
  const s = String(input).trim();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        1,
      ];
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g2 = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length >= 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g2, b, a];
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(',').map((p) => parseFloat(p.trim()));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length > 3 ? parts[3] : 1];
  }
  return [0, 0, 0, 1];
}

function sampleStops(stops: Array<{ off: number; color: RGBA }>, t: number): RGBA {
  if (stops.length === 0) return [0, 0, 0, 1];
  if (t <= stops[0].off) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i].off) {
      const a = stops[i - 1];
      const b = stops[i];
      const f = (t - a.off) / Math.max(1e-6, b.off - a.off);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
        a.color[3] + (b.color[3] - a.color[3]) * f,
      ];
    }
  }
  return stops[stops.length - 1].color;
}

interface Pt {
  x: number;
  y: number;
}

export class MiniCtx {
  public surface: { width: number; height: number; data: Uint8ClampedArray };
  public fillStyle: string | GradLike = '#000';
  public strokeStyle: string | GradLike = '#000';
  public lineWidth = 1;
  private path: Pt[][] = [];
  private cur: Pt[] | null = null;
  private tx = 0;
  private ty = 0;
  private sc = 1;
  private stack: Array<{ fillStyle: string | GradLike; strokeStyle: string | GradLike; lineWidth: number; tx: number; ty: number; sc: number }> = [];

  constructor(width: number, height: number) {
    this.surface = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  }

  public save(): void {
    this.stack.push({ fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, tx: this.tx, ty: this.ty, sc: this.sc });
  }

  public restore(): void {
    const s = this.stack.pop();
    if (s) {
      this.fillStyle = s.fillStyle;
      this.strokeStyle = s.strokeStyle;
      this.lineWidth = s.lineWidth;
      this.tx = s.tx;
      this.ty = s.ty;
      this.sc = s.sc;
    }
  }

  public translate(x: number, y: number): void {
    this.tx += x;
    this.ty += y;
  }

  public scale(k: number): void {
    this.sc *= k;
  }

  public beginPath(): void {
    this.path = [];
    this.cur = null;
  }

  public moveTo(x: number, y: number): void {
    this.cur = [this.xf(x, y)];
    this.path.push(this.cur);
  }

  public lineTo(x: number, y: number): void {
    if (!this.cur) {
      this.moveTo(x, y);
      return;
    }
    this.cur.push(this.xf(x, y));
  }

  public closePath(): void {
    if (this.cur && this.cur.length > 1) this.cur.push({ ...this.cur[0] });
  }

  public arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false): void {
    this.ellipse(cx, cy, r, r, 0, a0, a1, ccw);
  }

  public ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false): void {
    let sweep = a1 - a0;
    if (!ccw) {
      while (sweep < 0) sweep += Math.PI * 2;
    } else {
      while (sweep > 0) sweep -= Math.PI * 2;
    }
    const steps = Math.max(6, Math.ceil(Math.abs(sweep) / 0.09));
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const start: Pt = this.xf(cx + rx * Math.cos(a0) * cosR - ry * Math.sin(a0) * sinR, cy + rx * Math.cos(a0) * sinR + ry * Math.sin(a0) * cosR);
    if (this.cur) this.cur.push(start);
    else {
      this.cur = [start];
      this.path.push(this.cur);
    }
    for (let i = 1; i <= steps; i++) {
      const t = a0 + (sweep * i) / steps;
      const ex = cx + rx * Math.cos(t) * cosR - ry * Math.sin(t) * sinR;
      const ey = cy + rx * Math.cos(t) * sinR + ry * Math.sin(t) * cosR;
      this.cur.push(this.xf(ex, ey));
    }
  }

  public rect(x: number, y: number, w: number, h: number): void {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    this.beginPath();
    this.rect(x, y, w, h);
    this.stroke();
  }

  public fill(): void {
    const color = parseColor(this.fillStyle);
    const { width, height, data } = this.surface;
    const edges: number[][] = [];
    for (const sub of this.path) {
      for (let i = 0; i < sub.length - 1; i++) {
        edges.push([sub[i].x, sub[i].y, sub[i + 1].x, sub[i + 1].y]);
      }
    }
    for (let y = 0; y < height; y++) {
      const yc = y + 0.5;
      const xs: number[] = [];
      for (const e of edges) {
        if (e[1] <= yc !== e[3] <= yc) {
          xs.push(e[0] + ((yc - e[1]) * (e[2] - e[0])) / (e[3] - e[1]));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const x0 = Math.max(0, Math.ceil(xs[i] - 0.5));
        const x1 = Math.min(width - 1, Math.floor(xs[i + 1] - 0.5));
        for (let x = x0; x <= x1; x++) {
          this.blend(x, y, color);
        }
      }
    }
  }

  public stroke(): void {
    const color = parseColor(this.strokeStyle);
    const r = Math.max(0.5, this.lineWidth) * 0.5 + 0.35;
    const mask = new Map<number, boolean>();
    for (const sub of this.path) {
      for (let i = 0; i < sub.length - 1; i++) {
        const { x: x1, y: y1 } = sub[i];
        const { x: x2, y: y2 } = sub[i + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        const steps = Math.max(1, Math.ceil(len / 0.5));
        for (let s = 0; s <= steps; s++) {
          const px = x1 + ((x2 - x1) * s) / steps;
          const py = y1 + ((y2 - y1) * s) / steps;
          for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
            for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
              if (dx * dx + dy * dy <= r * r) {
                mask.set((Math.round(py) + dy) * this.surface.width + (Math.round(px) + dx), true);
              }
            }
          }
        }
      }
    }
    for (const key of mask.keys()) {
      const x = key % this.surface.width;
      const y = (key - x) / this.surface.width;
      if (x >= 0 && y >= 0 && x < this.surface.width && y < this.surface.height) {
        this.blend(x, y, color);
      }
    }
  }

  public createLinearGradient(): GradLike {
    const grad: GradLike = { [GRAD]: true, stops: [] };
    (grad as unknown as { addColorStop: (off: number, color: string) => void }).addColorStop = (off: number, color: string) => {
      grad.stops.push({ off, color: parseColor(color) });
      grad.stops.sort((a, b) => a.off - b.off);
    };
    return grad;
  }

  public setLineDash(): void {}

  public clearRect(): void {
    this.surface.data.fill(0);
  }

  public fillText(): void {}

  public measureText(): { width: number } {
    return { width: 10 };
  }

  private xf(x: number, y: number): Pt {
    return { x: x * this.sc + this.tx, y: y * this.sc + this.ty };
  }

  private blend(x: number, y: number, [sr, sg, sb, sa]: RGBA): void {
    const a = Math.max(0, Math.min(1, sa)) * 255;
    const ia = 255 - a;
    const d = (y * this.surface.width + x) * 4;
    const data = this.surface.data;
    data[d] = (sr * a) / 255 + (data[d] * ia) / 255;
    data[d + 1] = (sg * a) / 255 + (data[d + 1] * ia) / 255;
    data[d + 2] = (sb * a) / 255 + (data[d + 2] * ia) / 255;
    data[d + 3] = Math.min(255, a + data[d + 3] * (ia / 255));
  }
}

let crcTable: number[] | null = null;
function crc32(buf: Uint8Array): number {
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Encode an RGBA surface as a PNG buffer. */
export function encodePng(surface: { width: number; height: number; data: Uint8ClampedArray }): Uint8Array {
  const { width, height, data } = surface;
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Box-filter 2x downsample for anti-aliased output. */
export function downsample2x(s: { width: number; height: number; data: Uint8ClampedArray }): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} {
  const w = Math.floor(s.width / 2);
  const h = Math.floor(s.height / 2);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        const i = (y * 2 * s.width + x * 2) * 4 + c;
        const j = i + 4;
        const k = i + s.width * 4;
        const l = k + 4;
        out[(y * w + x) * 4 + c] = (s.data[i] + s.data[j] + s.data[k] + s.data[l]) / 4;
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** Composite a cell surface onto a sheet surface at the given pixel offset. */
export function blit(
  sheet: { width: number; height: number; data: Uint8ClampedArray },
  cell: { width: number; height: number; data: Uint8ClampedArray },
  ox: number,
  oy: number
): void {
  for (let y = 0; y < cell.height; y++) {
    const sy = oy + y;
    if (sy < 0 || sy >= sheet.height) continue;
    for (let x = 0; x < cell.width; x++) {
      const sx = ox + x;
      if (sx < 0 || sx >= sheet.width) continue;
      const s = (sy * sheet.width + sx) * 4;
      const c = (y * cell.width + x) * 4;
      const ca = cell.data[c + 3] / 255;
      const ia = 1 - ca;
      sheet.data[s] = cell.data[c] * ca + sheet.data[s] * ia;
      sheet.data[s + 1] = cell.data[c + 1] * ca + sheet.data[s + 1] * ia;
      sheet.data[s + 2] = cell.data[c + 2] * ca + sheet.data[s + 2] * ia;
      sheet.data[s + 3] = Math.min(255, cell.data[c + 3] + sheet.data[s + 3] * ia);
    }
  }
}
