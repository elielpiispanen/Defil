import type { CoverObject } from './types';

const CELL_SIZE = 256;
const CELL_OFFSET = 512;
const CELL_SPAN = 1024;

function cellKey(cx: number, cy: number): number {
  return (cx + CELL_OFFSET) * CELL_SPAN + (cy + CELL_OFFSET);
}

function cellCoord(v: number): number {
  return Math.floor(v / CELL_SIZE);
}

/**
 * Conservative world-space AABB of a cover object (circle, segment or rectangular footprint).
 */
export function coverBounds(c: CoverObject): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (c.x2 !== undefined && c.y2 !== undefined) {
    const r = c.radius;
    return {
      minX: Math.min(c.x, c.x2) - r,
      minY: Math.min(c.y, c.y2) - r,
      maxX: Math.max(c.x, c.x2) + r,
      maxY: Math.max(c.y, c.y2) + r,
    };
  }
  if (c.width !== undefined && c.height !== undefined) {
    const hw = c.width * 0.5;
    const hh = c.height * 0.5;
    return { minX: c.x - hw, minY: c.y - hh, maxX: c.x + hw, maxY: c.y + hh };
  }
  const r = c.radius;
  return { minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r };
}

/**
 * Uniform-grid spatial index over cover objects. Holds live references, so HP/destroyed
 * mutations are always current; call rebuild() only when covers are added or replaced.
 */
export class CoverSpatialHash {
  private cells = new Map<number, CoverObject[]>();
  private inserted = 0;
  private stamp = 0;
  private seen = new Map<CoverObject, number>();

  public clear(): void {
    this.cells.clear();
    this.inserted = 0;
  }

  public insert(c: CoverObject): void {
    const b = coverBounds(c);
    const x0 = cellCoord(b.minX);
    const x1 = cellCoord(b.maxX);
    const y0 = cellCoord(b.minY);
    const y1 = cellCoord(b.maxY);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = cellKey(cx, cy);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(c);
      }
    }
    this.inserted += 1;
  }

  public rebuild(covers: CoverObject[]): void {
    this.clear();
    for (let i = 0; i < covers.length; i++) this.insert(covers[i]);
  }

  public get size(): number {
    return this.inserted;
  }

  /**
   * Collect covers whose bounds intersect the world-space rect into `out`
   * (cleared first, deduplicated). Returns `out` for chaining.
   */
  public queryRect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    out: CoverObject[]
  ): CoverObject[] {
    out.length = 0;
    if (this.inserted === 0) return out;
    const cx0 = cellCoord(Math.min(x0, x1));
    const cx1 = cellCoord(Math.max(x0, x1));
    const cy0 = cellCoord(Math.min(y0, y1));
    const cy1 = cellCoord(Math.max(y0, y1));
    const s = ++this.stamp;
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const c = bucket[i];
          if (this.seen.get(c) === s) continue;
          this.seen.set(c, s);
          out.push(c);
        }
      }
    }
    return out;
  }
}

/**
 * A cover source passed to geometry helpers: either a raw array (naive scan)
 * or a spatial hash for O(1) region queries.
 */
export type CoverSource = CoverObject[] | CoverSpatialHash;

/**
 * Resolve the candidate cover set: spatial hashes are queried around the segment/point,
 * raw arrays are scanned naively (used by tests and small cover sets).
 */
export function resolveCoverCandidates(
  source: CoverSource,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  scratch: CoverObject[]
): CoverObject[] {
  if (Array.isArray(source)) return source;
  const pad = 4;
  return source.queryRect(
    Math.min(x0, x1) - pad,
    Math.min(y0, y1) - pad,
    Math.max(x0, x1) + pad,
    Math.max(y0, y1) + pad,
    scratch
  );
}
