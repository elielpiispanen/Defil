import type { DefensePlan } from './defensePlan';

export type StrongpointState = 'held' | 'contested' | 'lost';

export interface StrongpointSnapshot {
  id: string;
  /** Weighted fraction of key trench length / garrisonable volume under player control (0..1). */
  lossFraction: number;
  /** True when an unrouted defender is present inside the strongpoint. */
  hasDefender: boolean;
  /** Player combat power inside the strongpoint radius (arbitrary consistent units). */
  hostilePower: number;
  /** Defender combat power inside the strongpoint radius. */
  defenderPower: number;
}

export interface StrongpointTransition {
  id: string;
  from: StrongpointState;
  to: StrongpointState;
  retaken?: boolean;
}

interface StrongpointStateEntry {
  state: StrongpointState;
  /** Seconds the loss condition has been continuously satisfied. */
  lostTimer: number;
  /** Seconds the retake condition has been continuously satisfied. */
  retakeTimer: number;
  contestedTimer: number;
}

const LOSS_SUSTAIN_SEC = 6;
const RETAKE_SUSTAIN_SEC = 3;
const LOSS_THRESHOLD = 0.4;
const RETAKE_LOSS_FRACTION = 0.2;
const CONTEST_THRESHOLD = 0.12;
/** Hostile power (relative to defender power) below which a lost point can be retaken. */
const RETAKE_HOSTILE_RATIO = 0.35;

export class StrongpointMonitor {
  public states = new Map<string, StrongpointStateEntry>();

  public constructor(plan: DefensePlan | null = null) {
    if (plan) this.reset(plan);
  }

  public reset(plan: DefensePlan): void {
    this.states.clear();
    for (const sp of plan.strongpoints) {
      this.states.set(sp.id, { state: 'held', lostTimer: 0, retakeTimer: 0, contestedTimer: 0 });
    }
  }

  public stateOf(id: string): StrongpointState {
    return this.states.get(id)?.state ?? 'held';
  }

  /**
   * Advance the position state machine (~1 Hz cadence recommended; dt in seconds).
   * Returns transitions that occurred this step (lost / retaken / contested changes).
   */
  public update(snapshots: StrongpointSnapshot[], dt: number): StrongpointTransition[] {
    const events: StrongpointTransition[] = [];
    for (const snap of snapshots) {
      const entry = this.states.get(snap.id);
      if (!entry) continue;
      const prev = entry.state;

      if (entry.state === 'lost') {
        const defendersHold = snap.hasDefender && snap.lossFraction < RETAKE_LOSS_FRACTION;
        const hostileRatio = snap.hostilePower / Math.max(1, snap.defenderPower);
        if (defendersHold && hostileRatio < RETAKE_HOSTILE_RATIO) {
          entry.retakeTimer += dt;
        } else {
          entry.retakeTimer = 0;
        }
        if (entry.retakeTimer >= RETAKE_SUSTAIN_SEC) {
          entry.retakeTimer = 0;
          entry.lostTimer = 0;
          entry.state = 'held';
          events.push({ id: snap.id, from: prev, to: entry.state, retaken: true });
        }
        continue;
      }

      if (snap.lossFraction >= LOSS_THRESHOLD && !snap.hasDefender) {
        entry.lostTimer += dt;
      } else {
        entry.lostTimer = 0;
      }
      if (entry.lostTimer >= LOSS_SUSTAIN_SEC) {
        entry.lostTimer = 0;
        entry.state = 'lost';
        events.push({ id: snap.id, from: prev, to: entry.state });
        continue;
      }

      const contested = snap.lossFraction >= CONTEST_THRESHOLD || (!snap.hasDefender && snap.hostilePower > 0);
      if (contested) {
        entry.contestedTimer += dt;
      } else {
        entry.contestedTimer = 0;
      }
      const target: StrongpointState = entry.contestedTimer >= 1 ? 'contested' : 'held';
      if (target !== entry.state) {
        entry.state = target;
        events.push({ id: snap.id, from: prev, to: target });
      }
    }
    return events;
  }
}
