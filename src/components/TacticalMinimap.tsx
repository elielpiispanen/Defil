import React, { useRef } from 'react';
import { type CameraState, isoToWorld, worldToIso } from '../game/iso';
import { DEPLOY_DIAG_THRESHOLD, WORLD_H, WORLD_W } from '../game/maps';
import type { HudSnapshot } from '../game/types';

interface TacticalMinimapProps {
  hud: HudSnapshot;
  cameraRef: React.RefObject<CameraState>;
  viewportRef: React.RefObject<{ w: number; h: number }>;
}

const MINI_W = 168;
const MINI_H = 106;
const MAX_ISO_X = worldToIso(WORLD_W, 0).x;
const MAX_ISO_Y = worldToIso(WORLD_W, WORLD_H).y;

function toMini(wx: number, wy: number) {
  const iso = worldToIso(wx, wy);
  const nx = (iso.x + MAX_ISO_X) / (MAX_ISO_X * 2);
  const ny = iso.y / MAX_ISO_Y;
  return {
    x: 6 + nx * (MINI_W - 12),
    y: 6 + ny * (MINI_H - 12),
  };
}

export function TacticalMinimap({ hud, cameraRef, viewportRef }: TacticalMinimapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const t = toMini(0, 0);
  const r = toMini(WORLD_W, 0);
  const b = toMini(WORLD_W, WORLD_H);
  const l = toMini(0, WORLD_H);
  const diamondPts = `${t.x},${t.y} ${r.x},${r.y} ${b.x},${b.y} ${l.x},${l.y}`;

  // Deployment zone boundary line (wy - wx = DEPLOY_DIAG_THRESHOLD)
  const dzA = toMini(0, DEPLOY_DIAG_THRESHOLD);
  const dzB = toMini(WORLD_W - DEPLOY_DIAG_THRESHOLD, WORLD_H);

  // River band polygon (wy - wx in [-200, 200])
  const rv1 = toMini(200, 0);
  const rv2 = toMini(WORLD_W, WORLD_H - 200);
  const rv3 = toMini(WORLD_W - 200, WORLD_H);
  const rv4 = toMini(0, 200);
  const riverPts = `${rv1.x},${rv1.y} ${rv2.x},${rv2.y} ${rv3.x},${rv3.y} ${rv4.x},${rv4.y}`;

  // Compute live camera viewport rectangle
  const cam = cameraRef.current;
  const vp = viewportRef.current;
  let rx = 45;
  let ry = 28;
  let rw = 64;
  let rh = 42;
  if (cam && vp) {
    const halfIsoW = (vp.w * 0.5) / cam.zoom;
    const halfIsoH = (vp.h * 0.5) / cam.zoom;
    const tl = isoToWorld(cam.x - halfIsoW, cam.y - halfIsoH);
    const br = isoToWorld(cam.x + halfIsoW, cam.y + halfIsoH);
    const pTL = toMini(tl.x, tl.y);
    const pBR = toMini(br.x, br.y);
    rx = Math.min(pTL.x, pBR.x);
    ry = Math.min(pTL.y, pBR.y);
    rw = Math.max(14, Math.abs(pBR.x - pTL.x));
    rh = Math.max(10, Math.abs(pBR.y - pTL.y));
  }

  const panToPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const c = cameraRef.current;
    if (!svg || !c) return;
    const rect = svg.getBoundingClientRect();
    const nx = (e.clientX - rect.left - 6) / (MINI_W - 12);
    const ny = (e.clientY - rect.top - 6) / (MINI_H - 12);
    c.x = Math.max(-MAX_ISO_X * 0.94, Math.min(MAX_ISO_X * 0.94, nx * (MAX_ISO_X * 2) - MAX_ISO_X));
    c.y = Math.max(180, Math.min(MAX_ISO_Y - 180, ny * MAX_ISO_Y));
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${MINI_W} ${MINI_H}`}
      width={MINI_W}
      height={MINI_H}
      role="img"
      aria-label="Tactical Minimap"
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        panToPointer(e);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) {
          e.stopPropagation();
          panToPointer(e);
        }
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerLeave={() => {
        draggingRef.current = false;
      }}
      className="block border border-[#849180]/30 bg-[#121614] cursor-crosshair shrink-0"
    >
      {/* Battlefield isometric diamond */}
      <polygon
        points={diamondPts}
        fill={hud.lighting === 'night' ? '#171d22' : '#252b26'}
        stroke="rgba(180,190,174,0.3)"
        strokeWidth="1"
      />

      {/* Topographic elevation hills */}
      {(hud.minimapHills ?? []).map((h, i) => {
        const p = toMini(h.x, h.y);
        const rx = Math.max(4, (h.rx / WORLD_W) * MINI_W * 0.72);
        const ry = Math.max(2.5, (h.ry / WORLD_H) * MINI_H * 0.56);
        return (
          <ellipse
            key={`hill-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill={h.tier >= 2 ? 'rgba(196, 188, 152, 0.22)' : 'rgba(176, 174, 146, 0.14)'}
            stroke="rgba(218, 212, 184, 0.34)"
            strokeWidth="0.6"
          />
        );
      })}

      {/* Concealing forest groves */}
      {(hud.minimapForests ?? []).map((f, i) => {
        const p = toMini(f.x, f.y);
        const rx = Math.max(3, (f.rx / WORLD_W) * MINI_W * 0.85);
        const ry = Math.max(2, (f.ry / WORLD_H) * MINI_H * 0.55);
        return (
          <ellipse
            key={`forest-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill="rgba(42, 84, 52, 0.58)"
            stroke="rgba(82, 128, 86, 0.4)"
            strokeWidth="0.5"
          />
        );
      })}

      {/* Armor-trapping marshland bogs */}
      {(hud.minimapMarshes ?? []).map((m, i) => {
        const p = toMini(m.x, m.y);
        const rx = Math.max(3, (m.rx / WORLD_W) * MINI_W * 0.82);
        const ry = Math.max(2, (m.ry / WORLD_H) * MINI_H * 0.52);
        return (
          <ellipse
            key={`marsh-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill="rgba(42, 92, 86, 0.56)"
            stroke="rgba(94, 160, 148, 0.45)"
            strokeWidth="0.5"
          />
        );
      })}

      {/* River Crossing diagonal water band, fortified river islands & bridges */}
      {hud.hasRiver && (
        <polygon points={riverPts} fill="rgba(45, 98, 128, 0.72)" />
      )}
      {(hud.minimapIslands ?? []).map((isl, i) => {
        const p = toMini(isl.x, isl.y);
        const rx = Math.max(4, (isl.rx / WORLD_W) * MINI_W * 0.82);
        const ry = Math.max(2.5, (isl.ry / WORLD_H) * MINI_H * 0.54);
        return (
          <ellipse
            key={`island-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill="#484b3e"
            stroke="#848978"
            strokeWidth="0.7"
          />
        );
      })}
      {hud.minimapBridges.map((br) => {
        const p = toMini(br.x, br.y);
        return (
          <rect
            key={br.id}
            x={p.x - 3.5}
            y={p.y - 2}
            width="7"
            height="4"
            fill={br.destroyed ? '#7f1d1d' : '#9ca39a'}
            stroke={br.destroyed ? '#ef4444' : '#1c201e'}
            strokeWidth="0.7"
          />
        );
      })}

      {/* Impassable steep rock ridges */}
      {(hud.minimapRidges ?? []).map((rg, i) => {
        const p1 = toMini(rg.x1, rg.y1);
        const p2 = toMini(rg.x2, rg.y2);
        return (
          <line
            key={`ridge-${i}`}
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke="#a8a296"
            strokeWidth="2"
            strokeLinecap="round"
          />
        );
      })}

      {/* Pre-battle deployment zone line */}
      {hud.phase === 'deploying' && (
        <line
          x1={dzA.x}
          y1={dzA.y}
          x2={dzB.x}
          y2={dzB.y}
          stroke="#5cd69a"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      )}

      {/* Illumination flare pools */}
      {hud.minimapFlares.map((fl) => {
        const p = toMini(fl.x, fl.y);
        return (
          <circle
            key={fl.id}
            cx={p.x}
            cy={p.y}
            r="9.5"
            fill="rgba(255, 224, 140, 0.18)"
            stroke="rgba(255, 224, 140, 0.65)"
            strokeWidth="0.9"
            strokeDasharray="2 1.5"
          />
        );
      })}

      {/* Trenches (dimmed when breached) */}
      {hud.minimapTrenches.map((tr) => {
        const p1 = toMini(tr.x1, tr.y1);
        const p2 = toMini(tr.x2, tr.y2);
        return (
          <line
            key={tr.id}
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            stroke={tr.destroyed ? 'rgba(92, 78, 62, 0.35)' : 'rgba(182, 162, 120, 0.6)'}
            strokeWidth={tr.destroyed ? '1' : '1.4'}
          />
        );
      })}

      {/* Garrisonable Dugout Bunkers */}
      {hud.minimapDugouts.map((dg) => {
        const p = toMini(dg.x, dg.y);
        return (
          <rect
            key={dg.id}
            x={p.x - 1.5}
            y={p.y - 1.5}
            width="3"
            height="3"
            fill={dg.destroyed ? '#52473c' : '#cbb482'}
            stroke="#181714"
            strokeWidth="0.5"
          />
        );
      })}

      {/* Reinforced Concrete Pillboxes */}
      {hud.minimapPillboxes.map((pb) => {
        const p = toMini(pb.x, pb.y);
        return (
          <rect
            key={pb.id}
            x={p.x - 2}
            y={p.y - 2}
            width="4"
            height="4"
            fill={pb.destroyed ? '#4a4b48' : '#cbd2cc'}
            stroke="#141715"
            strokeWidth="0.6"
          />
        );
      })}

      {/* Friendly & Detected Mines */}
      {hud.minimapMines.map((m) => {
        const p = toMini(m.x, m.y);
        return (
          <circle
            key={m.id}
            cx={p.x}
            cy={p.y}
            r="1.4"
            fill={m.team === 'player' ? '#f59e0b' : '#ef4444'}
          />
        );
      })}

      {/* EW Jammer domes (friendly) */}
      {hud.minimapUnits
        .filter((u) => u.team === 'player' && u.isEwJammer)
        .map((u) => {
          const p = toMini(u.x, u.y);
          return (
            <circle
              key={`ew-${u.id}`}
              cx={p.x}
              cy={p.y}
              r="8.5"
              fill="rgba(56, 189, 248, 0.08)"
              stroke="rgba(56, 189, 248, 0.55)"
              strokeWidth="0.8"
            />
          );
        })}

      {/* Live Units (Enemies already filtered by Fog of War in simulation snapshot) */}
      {hud.minimapUnits.map((u) => {
        const p = toMini(u.x, u.y);
        const fill = u.downed
          ? '#fca5a5'
          : u.team === 'player'
            ? u.selected
              ? '#bbf7d0'
              : '#5cd69a'
            : '#ef5349';
        const sz = u.isStructure ? 4.5 : u.isVehicle ? 3 : 2.2;
        return (
          <rect
            key={u.id}
            x={p.x - sz * 0.5}
            y={p.y - sz * 0.5}
            width={sz}
            height={sz}
            fill={fill}
          />
        );
      })}

      {/* Drones & Ground UGVs */}
      {hud.minimapDrones.map((d) => {
        const p = toMini(d.x, d.y);
        const fill =
          d.team === 'player'
            ? d.kind === 'recon'
              ? '#38bdf8'
              : d.kind === 'fiber_optic'
                ? '#e2e8f0'
                : '#facc15'
            : '#fb923c';
        return <circle key={d.id} cx={p.x} cy={p.y} r="1.9" fill={fill} />;
      })}

      {/* Camera Viewport Box */}
      <rect
        x={rx}
        y={ry}
        width={rw}
        height={rh}
        fill="none"
        stroke="rgba(248, 246, 238, 0.85)"
        strokeWidth="1.1"
      />
    </svg>
  );
}
