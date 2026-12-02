import { dist, clamp } from '../iso';
import type { CoverObject, EnemyPosture, Team, Unit, Vec2 } from '../types';
import type { DefensePlan, Strongpoint } from './defensePlan';
import type { StrongpointState } from './strongpointState';

export type CaOption = 'immediate' | 'reserve' | 'shell';
export type CaPhase = 'stage' | 'support' | 'assault' | 'consolidate' | 'abort';

export interface CounterattackTask {
  id: string;
  strongpointId: string;
  option: CaOption;
  phase: CaPhase;
  unitIds: string[];
  targetCoverId: string | null;
  targetPos: Vec2;
  stagePos: Vec2;
  phaseTimer: number;
  initialStrength: number;
  supportFired: boolean;
  reassertTimer: number;
  /** Units flagged aiReserveCommitted by this task (cleared on release). */
  markedReserveIds: string[];
  /** Which half of the task force is currently bounding (assault alternation). */
  boundGroup: 0 | 1;
}

/** Structural view of the simulation the manager needs (keeps this module headless-testable). */
export interface CounterattackView {
  units: Unit[];
  covers: CoverObject[];
  playing: boolean;
  posture: EnemyPosture;
  /** 0..1 Force Composer knob; 0.5 = doctrine default. */
  caAggression: number;
  localPower(team: Team, x: number, y: number, radius: number): number;
  popSmoke(u: Unit): void;
  fireMortar(x: number, y: number): void;
  log(text: string): void;
  alert(text: string): void;
}

const MAX_TASKS = 2;
const IMMEDIATE_RADIUS = 450;
const LOD_MIN = 120;
const LOD_MAX = 200;
const ABORT_RATIO = 0.6;
const CASUALTY_ABORT = 0.35;
const STAGE_SEC = 3;
const SUPPORT_SEC = 2.5;
const RESERVE_STAGE_SEC = 9;
const SHELL_STAGE_SEC = 8;
const CONSOLIDATE_SEC = 6;
const REASSERT_SEC = 2;
const ASSAULT_TIMEOUT_SEC = 120;

function postureGate(posture: EnemyPosture, caAggression: number): { minRatio: number; maxTier: number } | null {
  const mod = 1.25 - 0.5 * clamp(caAggression, 0, 1);
  switch (posture) {
    case 'aggressive':
      return { minRatio: 0.7 * mod, maxTier: 3 };
    case 'adaptive':
      return { minRatio: 0.9 * mod, maxTier: 3 };
    case 'defensive':
      return { minRatio: 1.1 * mod, maxTier: 2 };
    default:
      return null;
  }
}

function taskPower(view: CounterattackView, unitIds: string[]): number {
  let power = 0;
  for (const id of unitIds) {
    const u = view.units.find((x) => x.id === id);
    if (!u || u.posture === 'dead' || u.posture === 'downed') continue;
    power += Math.max(20, u.hp) * (u.isVehicle ? 2.2 : 1);
  }
  return power;
}

function spById(plan: DefensePlan, id: string): Strongpoint | undefined {
  return plan.strongpoints.find((s) => s.id === id);
}

function pickRetakeTarget(
  sp: Strongpoint,
  covers: CoverObject[],
  toward: Vec2
): { coverId: string; pos: Vec2 } | null {
  let best: { coverId: string; pos: Vec2 } | null = null;
  let bestScore = -Infinity;
  for (const coverId of sp.keyCoverIds) {
    const c = covers.find((x) => x.id === coverId);
    if (!c || c.destroyed || c.hp <= 0) continue;
    if (c.kind !== 'trench' && c.kind !== 'dugout' && c.kind !== 'pillbox' && c.kind !== 'building') continue;
    const cx = c.x2 !== undefined ? (c.x + c.x2) * 0.5 : c.x;
    const cy = c.y2 !== undefined ? (c.y + c.y2) * 0.5 : c.y;
    const score = -dist(cx, cy, toward.x, toward.y);
    if (score > bestScore) {
      bestScore = score;
      best = { coverId, pos: { x: cx, y: cy } };
    }
  }
  return best;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export class CounterattackManager {
  public tasks: CounterattackTask[] = [];
  public cooldowns = new Map<string, number>();
  public launchedCount = 0;
  private launchTimer = 0;
  private nextId = 1;

  public reset(): void {
    this.tasks = [];
    this.cooldowns.clear();
    this.launchedCount = 0;
    this.launchTimer = 0;
    this.nextId = 1;
  }

  public activeTaskFor(strongpointId: string): CounterattackTask | undefined {
    return this.tasks.find((t) => t.strongpointId === strongpointId && t.phase !== 'abort');
  }

  private cooldownFor(spId: string): number {
    return 40 + hashSeed(`${spId}#${this.launchedCount}`) * 20;
  }

  /**
   * Per-tick update. Launch checks are internally throttled to ~1 Hz.
   * `states` maps strongpoint id -> current state from the StrongpointMonitor.
   */
  public update(
    view: CounterattackView,
    dt: number,
    plan: DefensePlan,
    states: Map<string, StrongpointState>
  ): void {
    for (const [k, v] of this.cooldowns) {
      const next = v - dt;
      if (next <= 0) this.cooldowns.delete(k);
      else this.cooldowns.set(k, next);
    }

    this.launchTimer -= dt;
    if (this.launchTimer <= 0) {
      this.launchTimer = 1;
      if (view.playing) this.tryLaunch(view, plan, states);
    }

    for (const task of [...this.tasks]) {
      this.updateTask(view, dt, plan, states, task);
    }
    const finished = this.tasks.filter(
      (t) => t.phase === 'abort' || (t.phase === 'consolidate' && t.phaseTimer >= CONSOLIDATE_SEC)
    );
    for (const task of finished) {
      this.releaseTask(view, task);
    }
    this.tasks = this.tasks.filter((t) => !finished.includes(t));
  }

  /** Clears all orders and flags a task placed on its units (abort or completion). */
  private releaseTask(view: CounterattackView, task: CounterattackTask): void {
    for (const id of task.unitIds) {
      const u = view.units.find((x) => x.id === id);
      if (!u) continue;
      u.holdPosition = false;
      u.attackMoveTarget = null;
    }
    const stillMarked = new Set<string>();
    for (const other of this.tasks) {
      if (other === task || other.phase === 'abort') continue;
      for (const id of other.markedReserveIds) stillMarked.add(id);
    }
    for (const id of task.markedReserveIds) {
      if (stillMarked.has(id)) continue;
      const u = view.units.find((x) => x.id === id);
      if (u) u.aiReserveCommitted = false;
    }
    task.markedReserveIds = [];
  }

  private tryLaunch(view: CounterattackView, plan: DefensePlan, states: Map<string, StrongpointState>): void {
    const gate = postureGate(view.posture, view.caAggression);
    if (!gate) return;

    for (const sp of plan.strongpoints) {
      if (states.get(sp.id) !== 'lost') continue;
      if (sp.tier > gate.maxTier) continue;
      if (this.activeTaskFor(sp.id) || this.cooldowns.has(sp.id)) continue;
      if (this.tasks.filter((t) => t.phase !== 'abort').length >= MAX_TASKS) break;

      const enemyLocal = view.localPower('enemy', sp.x, sp.y, IMMEDIATE_RADIUS);
      const playerLocal = view.localPower('player', sp.x, sp.y, IMMEDIATE_RADIUS);
      if (enemyLocal / Math.max(1, playerLocal) < gate.minRatio) continue;

      const fb = sp.fallbackTo ? spById(plan, sp.fallbackTo) : null;
      const target = pickRetakeTarget(sp, view.covers, fb ?? sp);
      if (!target) continue;

      const task = this.buildTask(view, plan, sp, target);
      if (!task) continue;

      this.tasks.push(task);
      this.cooldowns.set(sp.id, this.cooldownFor(sp.id));
      this.launchedCount++;
      const optLabel =
        task.option === 'immediate' ? 'Immediate local' : task.option === 'reserve' ? 'Reserve' : 'Fall back & shell';
      view.log(`Counterattack launched (${optLabel}) — Strongpoint ${sp.label}`);
      view.alert(`Counterattack launched at ${sp.label}`);
    }
  }

  private buildTask(
    view: CounterattackView,
    plan: DefensePlan,
    sp: Strongpoint,
    target: { coverId: string; pos: Vec2 }
  ): CounterattackTask | null {
    const option = this.pickOption(view, plan, sp);
    if (!option) return null;

    let unitIds: string[] = [];
    let stagePos: Vec2 = { ...target.pos };

    if (option === 'immediate') {
      unitIds = this.pickImmediateUnits(view, plan, sp);
      if (unitIds.length === 0) return null;
      // Stage short of the objective, on the line between the strongpoint and the target
      stagePos = { x: (sp.x + target.pos.x) * 0.5, y: (sp.y + target.pos.y) * 0.5 };
    } else if (option === 'reserve') {
      unitIds = this.pickReserveUnits(view, plan, sp);
      if (unitIds.length === 0) return null;
      const first = view.units.find((u) => u.id === unitIds[0]);
      const origin = first ? { x: first.x, y: first.y } : target.pos;
      const d = dist(origin.x, origin.y, target.pos.x, target.pos.y);
      const lodDist = clamp(d - 160, LOD_MIN, LOD_MAX);
      const t = d > 1 ? lodDist / d : 0;
      stagePos = { x: origin.x + (target.pos.x - origin.x) * t, y: origin.y + (target.pos.y - origin.y) * t };
    } else {
      const fb = sp.fallbackTo ? spById(plan, sp.fallbackTo) : null;
      if (!fb) return null;
      unitIds = this.pickFallbackUnits(view, plan, sp, 700);
      stagePos = { x: fb.x, y: fb.y };
      // Shell may run with no available ground force: it is a standoff fire mission.
    }

    const markedReserveIds: string[] = [];
    if (option === 'reserve') {
      for (const id of unitIds) {
        const u = view.units.find((x) => x.id === id);
        if (u) {
          u.aiReserveCommitted = true;
          markedReserveIds.push(id);
        }
      }
    }

    return {
      id: `ca${this.nextId++}`,
      strongpointId: sp.id,
      option,
      phase: 'stage',
      unitIds,
      targetCoverId: target.coverId,
      targetPos: target.pos,
      stagePos,
      phaseTimer: 0,
      initialStrength: taskPower(view, unitIds),
      supportFired: false,
      reassertTimer: 0,
      markedReserveIds,
      boundGroup: 0,
    };
  }

  private pickOption(view: CounterattackView, plan: DefensePlan, sp: Strongpoint): CaOption | null {
    const enemyLocal = view.localPower('enemy', sp.x, sp.y, IMMEDIATE_RADIUS);
    const playerLocal = view.localPower('player', sp.x, sp.y, IMMEDIATE_RADIUS);
    const ratio = enemyLocal / Math.max(1, playerLocal);
    if (ratio >= 0.9 && this.pickImmediateUnits(view, plan, sp).length > 0) return 'immediate';
    if (this.pickReserveUnits(view, plan, sp).length > 0) return 'reserve';
    if (sp.fallbackTo) return 'shell';
    return null;
  }

  private sectorDistance(plan: DefensePlan, a: string, b: string): number {
    if (a === b) return 0;
    const idxA = plan.sectors.findIndex((s) => s.id === a);
    const idxB = plan.sectors.findIndex((s) => s.id === b);
    if (idxA < 0 || idxB < 0) return 99;
    return Math.abs(idxA - idxB);
  }

  private unitSectorId(plan: DefensePlan, u: Unit): string | null {
    for (const sp of plan.strongpoints) {
      if (dist(u.x, u.y, sp.x, sp.y) <= sp.radius * 1.5) return sp.sectorId;
    }
    for (const sec of plan.sectors) {
      if (dist(u.x, u.y, sec.reserveHub.x, sec.reserveHub.y) < 400) return sec.id;
    }
    return null;
  }

  private pickImmediateUnits(
    view: CounterattackView,
    plan: DefensePlan,
    sp: Strongpoint,
    radius = IMMEDIATE_RADIUS
  ): string[] {
    const spSector = plan.sectors.find((s) => s.strongpointIds.includes(sp.id));
    const ids: string[] = [];
    for (const u of view.units) {
      if (u.team !== 'enemy' || u.isStructure || u.routed) continue;
      if (u.posture === 'dead' || u.posture === 'downed' || u.posture === 'garrisoned') continue;
      if (u.targetUnitId || u.suppression > 0.4) continue;
      if (dist(u.x, u.y, sp.x, sp.y) > radius) continue;
      if (spSector) {
        const uSector = this.unitSectorId(plan, u);
        if (uSector && this.sectorDistance(plan, spSector.id, uSector) > 1) continue;
      }
      ids.push(u.id);
      if (ids.length >= 8) break;
    }
    return ids;
  }

  /**
   * Shell survivors: local units fall back to the fallback strongpoint even while
   * suppressed or engaged — suppression only disqualifies offensive pickers.
   */
  private pickFallbackUnits(
    view: CounterattackView,
    plan: DefensePlan,
    sp: Strongpoint,
    radius = IMMEDIATE_RADIUS
  ): string[] {
    const spSector = plan.sectors.find((s) => s.strongpointIds.includes(sp.id));
    const ids: string[] = [];
    for (const u of view.units) {
      if (u.team !== 'enemy' || u.isStructure || u.routed) continue;
      if (u.posture === 'dead' || u.posture === 'downed' || u.posture === 'garrisoned') continue;
      if (dist(u.x, u.y, sp.x, sp.y) > radius) continue;
      if (spSector) {
        const uSector = this.unitSectorId(plan, u);
        if (uSector && this.sectorDistance(plan, spSector.id, uSector) > 1) continue;
      }
      ids.push(u.id);
      if (ids.length >= 8) break;
    }
    return ids;
  }

  private pickReserveUnits(view: CounterattackView, plan: DefensePlan, sp: Strongpoint): string[] {
    const sector = plan.sectors.find((s) => s.strongpointIds.includes(sp.id));
    const hub = sector?.reserveHub ?? { x: sp.x, y: sp.y };
    const ids: string[] = [];
    for (const u of view.units) {
      if (u.team !== 'enemy' || u.isStructure || u.routed) continue;
      if (u.posture === 'dead' || u.posture === 'downed' || u.posture === 'garrisoned') continue;
      if (u.aiEchelon !== 'reserve' || u.aiReserveCommitted) continue;
      if (dist(u.x, u.y, hub.x, hub.y) > 1100) continue;
      ids.push(u.id);
      if (ids.length >= 10) break;
    }
    return ids;
  }

  private updateTask(
    view: CounterattackView,
    dt: number,
    plan: DefensePlan,
    states: Map<string, StrongpointState>,
    task: CounterattackTask
  ): void {
    task.phaseTimer += dt;
    task.reassertTimer -= dt;

    const strengthRatio = taskPower(view, task.unitIds) / Math.max(1, task.initialStrength);
    const spState = states.get(task.strongpointId) ?? 'held';
    const sp = spById(plan, task.strongpointId);
    // Stand-off options (reserve staging, shell) measure the local ratio around their own
    // force, not the objective — being outmatched at the objective is exactly when they run.
    const ratioPos = task.option === 'immediate' ? task.targetPos : this.taskCentroid(view, task, task.targetPos);
    const enemyLocal = view.localPower('enemy', ratioPos.x, ratioPos.y, IMMEDIATE_RADIUS);
    const playerLocal = view.localPower('player', ratioPos.x, ratioPos.y, IMMEDIATE_RADIUS);
    const localRatio = enemyLocal / Math.max(1, playerLocal);

    const hasForce = task.initialStrength > 0;
    if (
      task.phase !== 'consolidate' &&
      hasForce &&
      (localRatio < ABORT_RATIO || strengthRatio < 1 - CASUALTY_ABORT)
    ) {
      task.phase = 'abort';
      task.phaseTimer = 0;
      view.log(`Counterattack aborted — Strongpoint ${sp?.label ?? task.strongpointId}`);
      return;
    }

    if (task.phase === 'stage') {
      const stageSec =
        task.option === 'reserve' ? RESERVE_STAGE_SEC : task.option === 'shell' ? SHELL_STAGE_SEC : STAGE_SEC;
      this.issueOrders(view, task, true);
      if (task.phaseTimer >= stageSec) {
        task.phase = 'support';
        task.phaseTimer = 0;
      }
      return;
    }

    if (task.phase === 'support') {
      if (task.option === 'shell') {
        if (!task.supportFired) {
          view.fireMortar(task.targetPos.x, task.targetPos.y);
          task.supportFired = true;
        }
      } else {
        for (const id of task.unitIds.slice(0, 3)) {
          const u = view.units.find((x) => x.id === id);
          if (u) view.popSmoke(u);
        }
      }
      if (task.phaseTimer >= SUPPORT_SEC) {
        task.phase = 'assault';
        task.phaseTimer = 0;
        task.reassertTimer = 0;
      }
      return;
    }

    if (task.phase === 'assault') {
      this.issueOrders(view, task, false);
      if ((spState !== 'lost' && task.phaseTimer >= 4) || task.phaseTimer >= ASSAULT_TIMEOUT_SEC) {
        task.phase = 'consolidate';
        task.phaseTimer = 0;
        if (spState !== 'lost') {
          view.log(`Strongpoint ${sp?.label ?? task.strongpointId} retaken`);
          view.alert(`Strongpoint ${sp?.label ?? task.strongpointId} retaken`);
        }
      }
      return;
    }

    if (task.phase === 'consolidate') {
      for (const id of task.unitIds) {
        const u = view.units.find((x) => x.id === id);
        if (u && task.option === 'shell') u.holdPosition = false;
      }
    }
  }

  private taskCentroid(view: CounterattackView, task: CounterattackTask, fallback: Vec2): Vec2 {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const id of task.unitIds) {
      const u = view.units.find((x) => x.id === id);
      if (!u || u.posture === 'dead' || u.posture === 'downed') continue;
      sx += u.x;
      sy += u.y;
      n++;
    }
    return n > 0 ? { x: sx / n, y: sy / n } : fallback;
  }

  private issueOrders(view: CounterattackView, task: CounterattackTask, toStage: boolean): void {
    if (task.reassertTimer > 0) return;
    task.reassertTimer = REASSERT_SEC;
    for (const id of task.unitIds) {
      const u = view.units.find((x) => x.id === id);
      if (!u || u.posture === 'dead' || u.posture === 'downed' || u.routed || u.posture === 'garrisoned') continue;
      const dest = toStage ? task.stagePos : task.targetPos;
      if (toStage) {
        u.moveTarget = { x: dest.x, y: dest.y };
        u.attackMoveTarget = null;
        u.holdPosition = false;
      } else if (task.option === 'shell') {
        u.attackMoveTarget = null;
        u.moveTarget = null;
        u.holdPosition = true;
      } else {
        // Bounding assault: half the task force moves while the other half holds and fires,
        // swapping roles on every reassert.
        const unitIndex = task.unitIds.indexOf(id);
        const bounds = unitIndex % 2 === task.boundGroup;
        if (bounds) {
          u.holdPosition = false;
          u.attackMoveTarget = { x: dest.x, y: dest.y };
          u.moveTarget = null;
        } else {
          u.holdPosition = true;
          u.attackMoveTarget = null;
          u.moveTarget = null;
        }
      }
    }
    if (!toStage && task.option !== 'shell') {
      task.boundGroup = task.boundGroup === 0 ? 1 : 0;
    }
  }
}
