import React, { useState } from 'react';
import { DOCTRINE_OPTIONS, POSTURE_OPTIONS } from '../game/factions';
import type { AfterActionReport, EnemyDoctrine, EnemyPosture, RunStats } from '../game/types';

interface StatusModalProps {
  phase: 'paused' | 'concluded' | 'victory' | 'defeat';
  stats: RunStats;
  aar: AfterActionReport;
  enemyDoctrine?: EnemyDoctrine;
  enemyPosture?: EnemyPosture;
  onResume: () => void;
  onRestart: () => void;
  onEditArmies: () => void;
  onReturnTitle: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function TimelineChart({ samples }: { samples: AfterActionReport['samples'] }) {
  const w = 520;
  const h = 132;
  const padL = 28;
  const padR = 10;
  const padT = 10;
  const padB = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const pts =
    samples.length >= 2
      ? samples
      : [
          { timeSec: 0, playerPct: 100, enemyPct: 100, frontlinePct: 50 },
          {
            timeSec: Math.max(5, samples[0]?.timeSec ?? 5),
            playerPct: samples[0]?.playerPct ?? 100,
            enemyPct: samples[0]?.enemyPct ?? 100,
            frontlinePct: samples[0]?.frontlinePct ?? 50,
          },
        ];

  const maxT = Math.max(10, pts[pts.length - 1].timeSec);
  const toX = (t: number) => padL + (t / maxT) * plotW;
  const toY = (pct: number) => padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const makePath = (getter: (s: (typeof pts)[number]) => number) =>
    pts.map((s, i) => `${i === 0 ? 'M' : 'L'} ${toX(s.timeSec).toFixed(1)} ${toY(getter(s)).toFixed(1)}`).join(' ');

  return (
    <div className="tac-slot p-2">
      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#9ba196] mb-1">
        <span>Battle Strength & Frontline Timeline</span>
        <div className="flex items-center gap-3 font-mono">
          <span className="text-[#5cd69a]">— Friendly %</span>
          <span className="text-[#e86458]">— Enemy %</span>
          <span className="text-[#f0c76e]">-- Frontline</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block">
        {[0, 50, 100].map((v) => {
          const y = toY(v);
          return (
            <g key={v}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="rgba(160, 170, 158, 0.16)"
                strokeWidth="1"
              />
              <text x={padL - 4} y={y + 3} textAnchor="end" fill="#8b9287" fontSize="9">
                {v}
              </text>
            </g>
          );
        })}

        <path
          d={makePath((s) => s.frontlinePct)}
          fill="none"
          stroke="#f0c76e"
          strokeWidth="1.4"
          strokeDasharray="4 3"
          opacity="0.8"
        />
        <path
          d={makePath((s) => s.enemyPct)}
          fill="none"
          stroke="#e86458"
          strokeWidth="2"
        />
        <path
          d={makePath((s) => s.playerPct)}
          fill="none"
          stroke="#5cd69a"
          strokeWidth="2"
        />

        <text x={padL} y={h - 4} fill="#8b9287" fontSize="9">
          00:00
        </text>
        <text x={w - padR} y={h - 4} textAnchor="end" fill="#8b9287" fontSize="9">
          {formatTime(maxT)}
        </text>
      </svg>
    </div>
  );
}

export function StatusModal({
  phase,
  stats,
  aar,
  enemyDoctrine,
  enemyPosture,
  onResume,
  onRestart,
  onEditArmies,
  onReturnTitle,
}: StatusModalProps) {
  const [tab, setTab] = useState<'summary' | 'breakdown'>('summary');
  const isPaused = phase === 'paused';
  const isConcluded = phase === 'concluded';
  const isVictory = phase === 'victory';
  const doctrineLabel = DOCTRINE_OPTIONS.find((d) => d.id === enemyDoctrine)?.label;
  const postureLabel = POSTURE_OPTIONS.find((p) => p.id === enemyPosture)?.label;

  const heading = isPaused
    ? 'Operation Paused'
    : isConcluded
      ? 'Battle Concluded'
      : isVictory
        ? 'Frontline Secured'
        : 'Frontline Overrun';

  const subline = isPaused
    ? `Battlefield simulation suspended at ${formatTime(stats.elapsedSec)}. Review telemetry, resume, or edit forces.`
    : isConcluded
      ? `After-action report at ${formatTime(stats.elapsedSec)} — pure combat sandbox concluded manually.`
      : isVictory
        ? `Enemy forces neutralized in ${formatTime(stats.elapsedSec)}. Your battle group holds the theater.`
        : `Friendly force or command HQ collapsed at ${formatTime(stats.elapsedSec)}. Review after-action telemetry and strike back.`;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 11, 0.84)' }}
      role="dialog"
      aria-modal="true"
      aria-label={heading}
    >
      <div className="tac-panel w-full max-w-[620px] max-h-[90vh] flex flex-col p-5 overflow-hidden">
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <div
              className={`font-display text-3xl font-extrabold tracking-wider uppercase leading-none ${
                isVictory
                  ? 'text-[#5cd69a]'
                  : isPaused || isConcluded
                    ? 'text-[#f0c76e]'
                    : 'text-[#e86458]'
              }`}
            >
              {heading}
            </div>
            <p className="text-xs text-[#bcbab0] mt-1">
              {subline}
              {doctrineLabel && postureLabel ? ` · OPFOR: ${doctrineLabel} (${postureLabel})` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setTab('summary')}
              className={`px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide cursor-pointer ${
                tab === 'summary' ? 'bg-[#c84b31] text-[#fdfbf7]' : 'tac-slot text-[#b5b8ae]'
              }`}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setTab('breakdown')}
              className={`px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide cursor-pointer ${
                tab === 'breakdown' ? 'bg-[#c84b31] text-[#fdfbf7]' : 'tac-slot text-[#b5b8ae]'
              }`}
            >
              Casualties ({aar.breakdown.length})
            </button>
          </div>
        </div>

        {/* Scrollable AAR Body */}
        <div className="mt-4 flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
          {/* Core Combat KPIs */}
          <div className="grid grid-cols-4 gap-2">
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Force Left</div>
              <div className="font-mono-num text-base font-semibold text-[#62d49a]">
                {stats.playerRemainingPct}%
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Eliminated</div>
              <div className="font-mono-num text-base font-semibold text-[#f0c76e]">
                {stats.enemiesNeutralized}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Medevac</div>
              <div className="font-mono-num text-base font-semibold text-[#5eead4]">
                {stats.soldiersRescued}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">APS / EW</div>
              <div className="font-mono-num text-base font-semibold text-[#7dd3fc]">
                {stats.apsIntercepts} / {stats.dronesIntercepted}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Mines Hit/Clr</div>
              <div className="font-mono-num text-base font-semibold text-[#fbbf24]">
                {stats.minesTriggered} / {stats.minesCleared}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Repairs</div>
              <div className="font-mono-num text-base font-semibold text-[#5eead4]">
                {stats.vehiclesRepaired}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Routed</div>
              <div className="font-mono-num text-base font-semibold text-[#fca5a5]">
                {stats.squadsRouted}
              </div>
            </div>
            <div className="tac-slot p-2">
              <div className="text-[9px] uppercase tracking-wider text-[#959b91]">Frontline</div>
              <div className="font-mono-num text-base font-semibold text-[#efede4]">
                {stats.frontlinePct}%
              </div>
            </div>
          </div>

          {tab === 'summary' ? (
            <>
              <TimelineChart samples={aar.samples} />

              {/* Chronological Key Battle Events Log */}
              <div className="tac-slot p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-[#9ba196] mb-1.5">
                  Key Battle Events ({aar.events.length})
                </div>
                {aar.events.length === 0 ? (
                  <div className="text-xs text-[#8a9086] py-2">
                    No decisive battlefield events recorded yet.
                  </div>
                ) : (
                  <div className="max-h-[140px] overflow-y-auto space-y-1 pr-1">
                    {[...aar.events].reverse().map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center gap-2 text-[11px] border-b border-[#2c332d]/60 pb-1 last:border-0"
                      >
                        <span className="font-mono text-[10px] text-[#8d948a] shrink-0">
                          {formatTime(ev.timeSec)}
                        </span>
                        <span
                          className={`uppercase font-mono text-[9px] px-1 py-0.5 shrink-0 ${
                            ev.category === 'bridge' || ev.category === 'mine'
                              ? 'bg-[#451a03] text-[#fcd34d]'
                              : ev.category === 'aps' || ev.category === 'repair'
                                ? 'bg-[#0c4a6e] text-[#7dd3fc]'
                                : ev.category === 'rout'
                                  ? 'bg-[#450a0a] text-[#fca5a5]'
                                  : 'bg-[#1f2923] text-[#9be2b8]'
                          }`}
                        >
                          {ev.category}
                        </span>
                        <span className="text-[#dadcd2] truncate">{ev.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="tac-slot p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-[#9ba196] mb-2">
                Unit Class Casualty Breakdown
              </div>
              <table className="w-full text-xs font-mono-num">
                <thead>
                  <tr className="text-[10px] uppercase text-[#8f968b] border-b border-[#3a4239]">
                    <th className="text-left py-1 font-sans">Unit Class</th>
                    <th className="text-right py-1 text-[#62d49a]">Your Dep</th>
                    <th className="text-right py-1 text-[#fca5a5]">Your Lost</th>
                    <th className="text-right py-1 text-[#e86458]">Enemy Dep</th>
                    <th className="text-right py-1 text-[#f0c76e]">Enemy Lost</th>
                  </tr>
                </thead>
                <tbody>
                  {aar.breakdown.map((row) => (
                    <tr
                      key={row.kind}
                      className="border-b border-[#2b312c]/60 last:border-0 text-[#d8dad1]"
                    >
                      <td className="py-1 font-sans font-medium">{row.label}</td>
                      <td className="text-right py-1 text-[#62d49a]">{row.playerDeployed}</td>
                      <td className="text-right py-1 text-[#fca5a5]">{row.playerLost}</td>
                      <td className="text-right py-1 text-[#e86458]">{row.enemyDeployed}</td>
                      <td className="text-right py-1 text-[#f0c76e]">{row.enemyLost}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="mt-4 pt-3 border-t border-[#3a4239] flex flex-wrap items-center gap-2 shrink-0">
          {isPaused || isConcluded ? (
            <button
              type="button"
              data-testid="resume-battle-btn"
              onClick={onResume}
              className="flex-1 px-4 py-2.5 bg-[#45a876] hover:bg-[#50bd86] text-[#0c110e] font-display text-lg font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap"
            >
              {isConcluded ? 'Resume Battle' : 'Resume Command'}
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="flex-1 px-4 py-2.5 bg-[#c84b31] hover:bg-[#dc563b] text-[#fdfbf7] font-display text-lg font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap"
            >
              {isVictory ? 'Rematch' : 'Redeploy'}
            </button>
          )}

          <button
            type="button"
            onClick={onEditArmies}
            className="px-3.5 py-2.5 tac-slot text-sm font-semibold text-[#f0c76e] hover:border-[#f0c76e]/70 cursor-pointer whitespace-nowrap"
          >
            Edit Armies
          </button>

          {(isPaused || isConcluded) && (
            <button
              type="button"
              onClick={onRestart}
              className="px-3.5 py-2.5 tac-slot text-sm font-semibold text-[#e7e5dd] cursor-pointer whitespace-nowrap"
            >
              Rematch
            </button>
          )}

          <button
            type="button"
            onClick={onReturnTitle}
            className="px-3.5 py-2.5 tac-slot text-sm font-semibold text-[#c5c4bc] cursor-pointer whitespace-nowrap"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
}
