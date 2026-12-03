import React, { useRef } from 'react';
import { type CameraState, clamp, ISO_SCALE_Y, isoToWorld } from '../game/iso';
import { getDeploymentZonePolygon, WORLD_H, WORLD_W } from '../game/maps';
import type { HudSnapshot } from '../game/types';

interface TacticalMinimapProps {
  hud: HudSnapshot;
  cameraRef: React.RefObject<CameraState>;
  viewportRef: React.RefObject<{ w: number; h: number }>;
}

const MINI_W = 156;
const MINI_H = 128;
const PAD = 6;
const INNER_W = MINI_W - PAD * 2;
const INNER_H = MINI_H - PAD * 2;
const MAX_ISO_Y = WORLD_H * ISO_SCALE_Y;

function toMini(wx: number, wy: number) {
  return {
    x: PAD + (wx / WORLD_W) * INNER_W,
    y: PAD + (wy / WORLD_H) * INNER_H,
  };
}

export function TacticalMinimap({ hud, cameraRef, viewportRef }: TacticalMinimapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  // Compute live camera viewport rectangle on screen-aligned square battlefield
  const cam = cameraRef.current;
  const vp = viewportRef.current;
  let rx = 40;
  let ry = 32;
  let rw = 52;
  let rh = 38;
  if (cam && vp) {
    const halfIsoW = (vp.w * 0.5) / cam.zoom;
    const halfIsoH = (vp.h * 0.5) / cam.zoom;
    const tl = isoToWorld(cam.x - halfIsoW, cam.y - halfIsoH);
    const br = isoToWorld(cam.x + halfIsoW, cam.y + halfIsoH);
    const pTL = toMini(clamp(tl.x, 0, WORLD_W), clamp(tl.y, 0, WORLD_H));
    const pBR = toMini(clamp(br.x, 0, WORLD_W), clamp(br.y, 0, WORLD_H));
    rx = Math.min(pTL.x, pBR.x);
    ry = Math.min(pTL.y, pBR.y);
    rw = Math.max(12, Math.abs(pBR.x - pTL.x));
    rh = Math.max(10, Math.abs(pBR.y - pTL.y));
  }

  const panToPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const c = cameraRef.current;
    if (!svg || !c) return;
    const rect = svg.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left - PAD) / INNER_W, 0, 1);
    const ny = clamp((e.clientY - rect.top - PAD) / INNER_H, 0, 1);
    c.x = clamp(nx * WORLD_W, 180, WORLD_W - 180);
    c.y = clamp(ny * MAX_ISO_Y, 180, MAX_ISO_Y - 180);
  };

  const playerZonePts = hud.playerDeployZone
    ? getDeploymentZonePolygon(hud.playerDeployZone)
        .map((pt) => {
          const m = toMini(pt.x, pt.y);
          return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const enemyZonePts = hud.enemyDeployZone
    ? getDeploymentZonePolygon(hud.enemyDeployZone)
        .map((pt) => {
          const m = toMini(pt.x, pt.y);
          return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
        })
        .join(' ')
    : '';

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
      {/* Screen-aligned square battlefield frame */}
      <rect
        x={PAD}
        y={PAD}
        width={INNER_W}
        height={INNER_H}
        fill={hud.lighting === 'night' ? '#171d22' : '#262d27'}
        stroke="rgba(180,190,174,0.34)"
        strokeWidth="1"
      />

      {/* Topographic elevation hills */}
      {(hud.minimapHills ?? []).map((h, i) => {
        const p = toMini(h.x, h.y);
        const rx = Math.max(3.5, (h.rx / WORLD_W) * INNER_W);
        const ry = Math.max(3, (h.ry / WORLD_H) * INNER_H);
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

      {/* Concealing forest groves & agricultural shelterbelts */}
      {(hud.minimapForests ?? []).map((f, i) => {
        const p = toMini(f.x, f.y);
        const rx = Math.max(2.2, (f.rx / WORLD_W) * INNER_W);
        const ry = Math.max(2, (f.ry / WORLD_H) * INNER_H);
        return (
          <ellipse
            key={`forest-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill="rgba(42, 84, 52, 0.62)"
            stroke="rgba(82, 128, 86, 0.38)"
            strokeWidth="0.45"
          />
        );
      })}

      {/* Armor-trapping marshland bogs */}
      {(hud.minimapMarshes ?? []).map((m, i) => {
        const p = toMini(m.x, m.y);
        const rx = Math.max(2.5, (m.rx / WORLD_W) * INNER_W);
        const ry = Math.max(2.2, (m.ry / WORLD_H) * INNER_H);
        return (
          <ellipse
            key={`marsh-${i}`}
            cx={p.x}
            cy={p.y}
            rx={rx}
            ry={ry}
            fill="rgba(42, 92, 86, 0.56)"
            stroke="rgba(94, 160, 148, 0.45)"
            strokeWidth="0.45"
          />
        );
      })}

      {/* Highway & street network */}
      {(hud.minimapRoads ?? []).map((r, i) => {
        const pts = r.points
          .map((pt) => {
            const m = toMini(pt.x, pt.y);
            return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polyline
            key={`road-${i}`}
            points={pts}
            fill="none"
            stroke="rgba(146, 142, 130, 0.45)"
            strokeWidth={Math.max(0.9, (r.width / WORLD_W) * INNER_W * 1.4)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}

      {/* Freight rail corridor */}
      {(hud.minimapRails ?? []).map((t, i) => {
        const pts = t.points
          .map((pt) => {
            const m = toMini(pt.x, pt.y);
            return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polyline
            key={`rail-${i}`}
            points={pts}
            fill="none"
            stroke="rgba(196, 186, 162, 0.52)"
            strokeWidth="1.1"
            strokeDasharray="2 1.5"
          />
        );
      })}

      {/* Winding Bakhmutka River polyline channel, shallow fords, islands & bridges */}
      {(hud.minimapWater ?? []).map((w, wi) => {
        const pts = w.points
          .map((pt) => {
            const m = toMini(pt.x, pt.y);
            return `${m.x.toFixed(1)},${m.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <g key={`water-${wi}`}>
            <polyline
              points={pts}
              fill="none"
              stroke="rgba(44, 102, 134, 0.85)"
              strokeWidth={Math.max(3, ((w.halfWidth * 2) / WORLD_W) * INNER_W)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {w.fords.map((ford, fi) => {
              const fp = toMini(ford.x, ford.y);
              return (
                <circle
                  key={`ford-${wi}-${fi}`}
                  cx={fp.x}
                  cy={fp.y}
                  r="2.4"
                  fill="rgba(164, 186, 152, 0.8)"
                />
              );
            })}
          </g>
        );
      })}

      {(hud.minimapIslands ?? []).map((isl, i) => {
        const p = toMini(isl.x, isl.y);
        const rx = Math.max(3, (isl.rx / WORLD_W) * INNER_W);
        const ry = Math.max(2.5, (isl.ry / WORLD_H) * INNER_H);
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
            fill={br.destroyed ? '#7f1d1d' : '#c2c8be'}
            stroke={br.destroyed ? '#ef4444' : '#1c201e'}
            strokeWidth="0.7"
          />
        );
      })}

      {/* Pre-placed & custom urban buildings */}
      {(hud.minimapBuildings ?? []).map((b, i) => {
        const p = toMini(b.x, b.y);
        const bw = Math.max(1.8, (b.w / WORLD_W) * INNER_W * 1.15);
        const bh = Math.max(1.6, (b.h / WORLD_H) * INNER_H * 1.15);
        return (
          <rect
            key={`bld-${i}`}
            x={p.x - bw * 0.5}
            y={p.y - bh * 0.5}
            width={bw}
            height={bh}
            fill="rgba(168, 162, 148, 0.45)"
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
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        );
      })}

      {/* Dynamic Pre-Battle & Map Editor Deployment Zones */}
      {(hud.phase === 'deploying' || hud.phase === 'map_editor') && playerZonePts && (
        <polygon
          points={playerZonePts}
          fill="rgba(92, 214, 154, 0.14)"
          stroke="#5cd69a"
          strokeWidth="1.1"
          strokeDasharray="3 2"
        />
      )}
      {hud.phase === 'map_editor' && enemyZonePts && (
        <polygon
          points={enemyZonePts}
          fill="rgba(239, 68, 68, 0.12)"
          stroke="#f87171"
          strokeWidth="1.1"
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
            stroke={tr.destroyed ? 'rgba(92, 78, 62, 0.35)' : 'rgba(182, 162, 120, 0.68)'}
            strokeWidth={tr.destroyed ? '0.9' : '1.3'}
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
            r="1.3"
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
        const sz = u.isStructure ? 4.8 : u.isVehicle ? 3 : 2.2;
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
