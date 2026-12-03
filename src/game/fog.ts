import type {
  AerialDrone,
  DeploymentZone,
  IlluminationFlare,
  LightingMode,
  Team,
  Unit,
  WeatherMode,
} from './types';
import { isPointInDeploymentZone, WORLD_H, WORLD_W } from './maps';

export const FOG_GRID_W = 96;
export const FOG_GRID_H = 96;
export const FOG_CELL_W = WORLD_W / FOG_GRID_W;
export const FOG_CELL_H = WORLD_H / FOG_GRID_H;

/** 0 = unexplored, 1 = explored (memory), 2 = actively visible */
export type FogCellState = 0 | 1 | 2;

export function getWeatherVisionMult(weather: WeatherMode): number {
  switch (weather) {
    case 'dense_fog':
      return 0.64;
    case 'rain_mud':
      return 0.85;
    case 'crosswind':
      return 0.94;
    default:
      return 1.0;
  }
}

export class FogOfWar {
  public cells: Uint8Array = new Uint8Array(FOG_GRID_W * FOG_GRID_H);

  public reset() {
    this.cells.fill(0);
  }

  public revealAll() {
    this.cells.fill(2);
  }

  public getCell(gx: number, gy: number): FogCellState {
    if (gx < 0 || gy < 0 || gx >= FOG_GRID_W || gy >= FOG_GRID_H) return 0;
    return this.cells[gy * FOG_GRID_W + gx] as FogCellState;
  }

  public isWorldVisible(wx: number, wy: number): boolean {
    const gx = Math.floor(wx / FOG_CELL_W);
    const gy = Math.floor(wy / FOG_CELL_H);
    return this.getCell(gx, gy) === 2;
  }

  public isWorldExplored(wx: number, wy: number): boolean {
    const gx = Math.floor(wx / FOG_CELL_W);
    const gy = Math.floor(wy / FOG_CELL_H);
    return this.getCell(gx, gy) >= 1;
  }

  public revealCircle(wx: number, wy: number, radius: number) {
    const rSq = radius * radius;
    const minGx = Math.max(0, Math.floor((wx - radius) / FOG_CELL_W));
    const maxGx = Math.min(FOG_GRID_W - 1, Math.floor((wx + radius) / FOG_CELL_W));
    const minGy = Math.max(0, Math.floor((wy - radius) / FOG_CELL_H));
    const maxGy = Math.min(FOG_GRID_H - 1, Math.floor((wy + radius) / FOG_CELL_H));

    for (let gy = minGy; gy <= maxGy; gy++) {
      const cy = (gy + 0.5) * FOG_CELL_H;
      const dy = cy - wy;
      const dySq = dy * dy;
      const rowOffset = gy * FOG_GRID_W;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const cx = (gx + 0.5) * FOG_CELL_W;
        const dx = cx - wx;
        if (dx * dx + dySq <= rSq) {
          this.cells[rowOffset + gx] = 2;
        }
      }
    }
  }

  public update(
    team: Team,
    units: Unit[],
    drones: AerialDrone[],
    flares: IlluminationFlare[],
    lighting: LightingMode,
    revealDeploymentZone = false,
    weather: WeatherMode = 'clear',
    playerDeployZone?: DeploymentZone
  ) {
    // Demote previously visible cells to explored memory
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === 2) this.cells[i] = 1;
    }

    // Reveal Friendly Deployment Zone during deployment phase
    if (revealDeploymentZone && playerDeployZone) {
      for (let gy = 0; gy < FOG_GRID_H; gy++) {
        const cy = (gy + 0.5) * FOG_CELL_H;
        const row = gy * FOG_GRID_W;
        for (let gx = 0; gx < FOG_GRID_W; gx++) {
          const cx = (gx + 0.5) * FOG_CELL_W;
          if (isPointInDeploymentZone(cx, cy, playerDeployZone, 60)) {
            this.cells[row + gx] = 2;
          }
        }
      }
    }

    const lightMult = lighting === 'night' ? 0.58 : 1.0;
    const weatherMult = getWeatherVisionMult(weather);
    const totalMult = lightMult * weatherMult;

    for (const u of units) {
      if (u.team !== team || u.posture === 'dead' || u.posture === 'downed') continue;
      if (u.mountedInId) continue;
      const garrisonBoost = u.garrisonedInId ? 1.35 + (u.garrisonVisionBonus ?? 0) : 1.0;
      const elevationBoost = u.elevationTier === 2 ? 1.3 : u.elevationTier === 1 ? 1.2 : 1.0;
      const vision = Math.max(95, u.visionRange * totalMult * garrisonBoost * elevationBoost);
      this.revealCircle(u.x, u.y, vision);
    }

    // Aerial drones (especially Recon Spotter Drones) lift Fog of War
    for (const d of drones) {
      if (d.team !== team || d.exploded) continue;
      const r = d.spotRadius * (lighting === 'night' ? 0.85 : 1.0) * (weather === 'dense_fog' ? 0.82 : 1.0);
      if (r > 0) this.revealCircle(d.x, d.y, r);
    }

    // Illumination Flares illuminate an area for everyone, piercing Night Ops & Fog!
    for (const fl of flares) {
      if (fl.life <= 0) continue;
      this.revealCircle(fl.x, fl.y, fl.radius);
    }
  }
}

export function isUnitSpottedByFog(
  u: Unit,
  viewerTeam: Team,
  fog: FogOfWar,
  flares: IlluminationFlare[],
  viewerUnits?: Unit[]
): boolean {
  if (u.team === viewerTeam) return true;
  if (u.posture === 'dead') return false;
  if (u.reconMarkedTimer > 0) return true;
  if (u.revealTimer > 0) return true;

  // Illumination flares expose even camouflaged units inside the flare cone
  for (const fl of flares) {
    if (fl.life > 0 && Math.hypot(u.x - fl.x, u.y - fl.y) <= fl.radius) {
      return true;
    }
  }

  if (!fog.isWorldVisible(u.x, u.y)) return false;

  // Camouflaged Sniper / Forward Observer stealth check:
  // If actively camouflaged and not recently firing, viewer must be within close detection distance (115m)
  if (u.stealthLevel > 0.35 && u.stealthBrokenTimer <= 0 && viewerUnits) {
    const detectRange = Math.max(92, 235 * (1 - u.stealthLevel * 0.58));
    const detectSq = detectRange * detectRange;
    for (let i = 0; i < viewerUnits.length; i++) {
      const v = viewerUnits[i];
      if (v.team !== viewerTeam || v.posture === 'dead' || v.posture === 'downed' || v.mountedInId) {
        continue;
      }
      const dx = v.x - u.x;
      const dy = v.y - u.y;
      if (dx * dx + dy * dy <= detectSq) {
        return true;
      }
    }
    return false;
  }

  return true;
}
