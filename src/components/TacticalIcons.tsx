import React from 'react';

export function DefiladeEmblem({ className = 'w-full max-w-[380px] h-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 420 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Defilade"
    >
      <path
        d="M8 94 H116 L132 82 H188 L204 94 H412"
        stroke="#c84b31"
        strokeWidth="2.5"
        strokeLinecap="square"
      />
      <path
        d="M8 100 H118 L134 88 H186 L202 100 H340"
        stroke="rgba(226, 220, 200, 0.28)"
        strokeWidth="1.2"
      />
      <path d="M10 14 H36 M10 14 V26" stroke="#d8a24a" strokeWidth="2" />
      <path d="M410 14 H384 M410 14 V26" stroke="#d8a24a" strokeWidth="2" />
      <text
        x="12"
        y="74"
        fill="#d9452b"
        stroke="#101211"
        strokeWidth="7"
        paintOrder="stroke fill"
        style={{
          fontFamily: '"Barlow Condensed", sans-serif',
          fontWeight: 800,
          fontSize: '72px',
          letterSpacing: '0.1em',
        }}
      >
        DEFILADE
      </text>
      <text
        x="12"
        y="72"
        fill="rgba(255, 226, 178, 0.24)"
        style={{
          fontFamily: '"Barlow Condensed", sans-serif',
          fontWeight: 800,
          fontSize: '72px',
          letterSpacing: '0.1em',
        }}
      >
        DEFILADE
      </text>
    </svg>
  );
}

export type TacticalIconName =
  | 'rifle'
  | 'grenadier'
  | 'medic'
  | 'at'
  | 'hmg'
  | 'gmg'
  | 'mortar'
  | 'ew'
  | 'engineer'
  | 'sapper'
  | 'sniper'
  | 'ranger'
  | 'javelin'
  | 'breacher'
  | 'thermobaric'
  | 'guerrilla'
  | 'drone_hunter'
  | 'at_mine'
  | 'ap_mine'
  | 'los'
  | 'map_editor'
  | 'apc_truck'
  | 'ifv'
  | 'tank'
  | 'technical'
  | 'ew_vehicle'
  | 'ammo_truck'
  | 'trench'
  | 'dugout'
  | 'pillbox'
  | 'sandbag'
  | 'dragons_teeth'
  | 'mg_nest'
  | 'barbed_wire'
  | 'drone_net'
  | 'recon_drone'
  | 'grenade_drone'
  | 'fpv_drone'
  | 'fiber_optic_drone'
  | 'ground_ugv'
  | 'smoke_screen'
  | 'artillery'
  | 'artillery_airburst'
  | 'artillery_cluster'
  | 'creeping_barrage'
  | 'illumination_flare'
  | 'shield'
  | 'pause'
  | 'play'
  | 'volume'
  | 'mute'
  | 'home'
  | 'retreat';

export function TacticalIcon({
  name,
  className = 'w-5 h-5',
}: {
  name: TacticalIconName;
  className?: string;
}) {
  switch (name) {
    case 'rifle':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 15L15 7L17 9L21 6.5" stroke="#111" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M3 15L15 7L17 9L21 6.5" stroke="#e5e2d8" strokeWidth="2" strokeLinecap="round" />
          <path d="M9 11L11 16H14L12 12" fill="#9fb49a" stroke="#111" strokeWidth="1.2" />
          <path d="M3 15L6 18L9 15" fill="#7c6d56" stroke="#111" strokeWidth="1.2" />
        </svg>
      );
    case 'grenadier':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 15L14 9L19 6" stroke="#e5e2d8" strokeWidth="2.6" strokeLinecap="round" />
          <rect x="8" y="10" width="6" height="4.5" rx="1" fill="#8b9a72" stroke="#111" strokeWidth="1.2" />
          <circle cx="19" cy="15.5" r="3" fill="#f59e0b" stroke="#111" strokeWidth="1.2" />
        </svg>
      );
    case 'medic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="2" fill="#e8ece9" stroke="#111" strokeWidth="1.6" />
          <path d="M12 8V16M8 12H16" stroke="#dc2626" strokeWidth="3" strokeLinecap="square" />
        </svg>
      );
    case 'at':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 16L18 7" stroke="#111" strokeWidth="5" strokeLinecap="round" />
          <path d="M3 16L18 7" stroke="#899974" strokeWidth="3" strokeLinecap="round" />
          <path d="M17 5L21 6L19 9.5Z" fill="#f59e0b" stroke="#111" strokeWidth="1" />
        </svg>
      );
    case 'hmg':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M6 19L11 12L15 19" stroke="#9ca398" strokeWidth="2" strokeLinecap="round" />
          <rect x="6" y="8" width="9" height="4" fill="#d4d2c8" stroke="#111" strokeWidth="1.2" />
          <path d="M15 9.5H22" stroke="#e5e2d8" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="9" y="12" width="4" height="3.5" fill="#778266" stroke="#111" strokeWidth="1" />
        </svg>
      );
    case 'gmg':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M6 19L11 13L15 19" stroke="#9ca398" strokeWidth="2" strokeLinecap="round" />
          <rect x="5.5" y="7.5" width="10.5" height="5.5" fill="#849670" stroke="#111" strokeWidth="1.3" />
          <path d="M16 10H22" stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" />
          <circle cx="19" cy="5.5" r="2" fill="#f97316" />
        </svg>
      );
    case 'mortar':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <ellipse cx="9" cy="18" rx="6" ry="2.2" fill="#6b7269" stroke="#111" strokeWidth="1.2" />
          <path d="M9 17.5L17 5.5" stroke="#111" strokeWidth="4.8" strokeLinecap="round" />
          <path d="M9 17.5L17 5.5" stroke="#d4d8d2" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M13 11L18 17" stroke="#9ca398" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'ew':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="9" y="13" width="6" height="7" fill="#0ea5e9" stroke="#111" strokeWidth="1.3" />
          <path d="M12 13V7" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
          <path d="M8 9C6 11 6 14 8 16M16 9C18 11 18 14 16 16" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M5.5 6.5C3 9.5 3 15.5 5.5 18.5M18.5 6.5C21 9.5 21 15.5 18.5 18.5" stroke="#7dd3fc" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'engineer':
    case 'sapper':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M14.5 6.5L17.5 9.5L9.5 17.5L6.5 14.5L14.5 6.5Z" fill="#d97706" stroke="#111" strokeWidth="1.3" />
          <path d="M15.5 5.5C17 4 19.5 4.5 19.5 6.5C19.5 8 18 9 17 8.5" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="7.5" cy="17.5" r="2.6" fill="#4d5c45" stroke="#111" strokeWidth="1.2" />
          <circle cx="7.5" cy="17.5" r="0.9" fill="#f59e0b" />
        </svg>
      );
    case 'sniper':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#7de89d" strokeWidth="1.6" />
          <path d="M12 2.5V8M12 16V21.5M2.5 12H8M16 12H21.5" stroke="#e5e2d8" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="1.6" fill="#ef4444" />
        </svg>
      );
    case 'at_mine':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <ellipse cx="12" cy="13.5" rx="8.5" ry="4.5" fill="#4b5a42" stroke="#111" strokeWidth="1.4" />
          <ellipse cx="12" cy="12" rx="5.5" ry="2.6" fill="#6b7a5e" stroke="#111" strokeWidth="1.2" />
          <circle cx="12" cy="11.5" r="2" fill="#f59e0b" stroke="#111" strokeWidth="1" />
        </svg>
      );
    case 'ap_mine':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="13" r="6" fill="#664f3c" stroke="#111" strokeWidth="1.4" />
          <path d="M12 7V4M8.5 8.5L6.5 6.5M15.5 8.5L17.5 6.5" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="13" r="2" fill="#ef4444" />
        </svg>
      );
    case 'los':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
          <path d="M2.5 12C5 7.5 8.5 5.5 12 5.5C15.5 5.5 19 7.5 21.5 12C19 16.5 15.5 18.5 12 18.5C8.5 18.5 5 16.5 2.5 12Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'map_editor':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
          <path d="M4 17L15 6L18 9L7 20H4V17Z" />
          <path d="M13 8L16 11" />
          <path d="M3 20H21" strokeDasharray="2 2" />
        </svg>
      );
    case 'apc_truck':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 15V9.5H15L19.5 12V15H3Z" fill="#7f8c73" stroke="#111" strokeWidth="1.4" />
          <rect x="6" y="11" width="2.2" height="1.8" fill="#111" />
          <rect x="10" y="11" width="2.2" height="1.8" fill="#111" />
          <circle cx="6.5" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <circle cx="12" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <circle cx="17.5" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
        </svg>
      );
    case 'ifv':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 14L6 10H15L19 14H4Z" fill="#8b957c" stroke="#111" strokeWidth="1.5" />
          <rect x="3" y="14" width="17" height="4" rx="2" fill="#3a3d38" stroke="#111" strokeWidth="1.4" />
          <path d="M13 10L21 8" stroke="#e5e2d8" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'tank':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3" y="14" width="18" height="4.5" rx="2" fill="#2c302b" stroke="#111" strokeWidth="1.4" />
          <path d="M5 14L7 10.5H15.5L18.5 14H5Z" fill="#778266" stroke="#111" strokeWidth="1.4" />
          <rect x="8.5" y="7.5" width="7" height="3.5" rx="1" fill="#909c7e" stroke="#111" strokeWidth="1.2" />
          <path d="M15.5 9H22" stroke="#e5e2d8" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'technical':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 14V11H11L13 8H18L20 11V14H3Z" fill="#a8946e" stroke="#111" strokeWidth="1.4" />
          <circle cx="7" cy="15.5" r="2.2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <circle cx="17" cy="15.5" r="2.2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <path d="M6 11V7.5L12 6.5" stroke="#e5e2d8" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'ew_vehicle':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 15V11H14L17 8.5H20V15H3Z" fill="#5b6d75" stroke="#111" strokeWidth="1.4" />
          <circle cx="7" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <circle cx="17" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <path d="M9 11V5" stroke="#e2e8f0" strokeWidth="1.8" />
          <circle cx="9" cy="5.5" r="3" stroke="#38bdf8" strokeWidth="1.5" />
        </svg>
      );
    case 'ammo_truck':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3" y="9" width="11" height="6" fill="#b8984c" stroke="#111" strokeWidth="1.3" />
          <path d="M14 15V10H18L20.5 12.5V15H14Z" fill="#7e856d" stroke="#111" strokeWidth="1.3" />
          <circle cx="7" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <circle cx="17" cy="16.5" r="2" fill="#272926" stroke="#111" strokeWidth="1.2" />
          <path d="M6 11V13M8.5 11V13M11 11V13" stroke="#fef08a" strokeWidth="1.4" />
        </svg>
      );
    case 'trench':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 17L7 11L11 16L15 10L21 17" stroke="#c8b082" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 17L7 11L11 16L15 10L21 17" stroke="#2c251c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'dugout':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 16L6 10H18L21 16H3Z" fill="#6b563c" stroke="#111" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M5 10L12 6.5L19 10" stroke="#96a874" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="7.5" y="12" width="9" height="2.4" fill="#111311" stroke="#c8b489" strokeWidth="0.9" />
        </svg>
      );
    case 'mg_nest':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 16C4 11 20 11 20 16" stroke="#b8a57e" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2.6" fill="#5cd69a" stroke="#111" strokeWidth="1.2" />
          <path d="M12 11L19 7" stroke="#e5e2d8" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'barbed_wire':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <ellipse cx="7" cy="12" rx="3.5" ry="5" stroke="#b5bdb8" strokeWidth="1.6" />
          <ellipse cx="12" cy="12" rx="3.5" ry="5" stroke="#b5bdb8" strokeWidth="1.6" />
          <ellipse cx="17" cy="12" rx="3.5" ry="5" stroke="#b5bdb8" strokeWidth="1.6" />
          <path d="M3 12H21" stroke="#e5e2d8" strokeWidth="1.2" />
        </svg>
      );
    case 'drone_net':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 9L12 5L20 9L12 13L4 9Z" fill="rgba(130,170,115,0.3)" stroke="#a3c48e" strokeWidth="1.6" />
          <path d="M4 9V18M20 9V18M12 13V19" stroke="#858378" strokeWidth="1.6" />
        </svg>
      );
    case 'recon_drone':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 11L12 8L21 11L12 13L3 11Z" fill="#94a3b8" stroke="#111" strokeWidth="1.2" />
          <path d="M12 5V16" stroke="#e2e8f0" strokeWidth="2" />
          <circle cx="12" cy="15.5" r="3" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="2 1.5" />
        </svg>
      );
    case 'grenade_drone':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 7L19 13M19 7L5 13" stroke="#d4d2c8" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="6" cy="7.5" r="2.2" stroke="#fbbf24" strokeWidth="1.4" />
          <circle cx="18" cy="7.5" r="2.2" stroke="#fbbf24" strokeWidth="1.4" />
          <circle cx="12" cy="17.5" r="2.6" fill="#f97316" stroke="#111" strokeWidth="1.2" />
          <path d="M12 11V15" stroke="#fca5a5" strokeWidth="1.4" strokeDasharray="1.5 1.5" />
        </svg>
      );
    case 'fpv_drone':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 7L19 17M19 7L5 17" stroke="#d4d2c8" strokeWidth="2" strokeLinecap="round" />
          <circle cx="6" cy="7.5" r="2.5" stroke="#f59e0b" strokeWidth="1.5" />
          <circle cx="18" cy="7.5" r="2.5" stroke="#f59e0b" strokeWidth="1.5" />
          <circle cx="6" cy="16.5" r="2.5" stroke="#f59e0b" strokeWidth="1.5" />
          <circle cx="18" cy="16.5" r="2.5" stroke="#f59e0b" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="2.4" fill="#ef4444" />
        </svg>
      );
    case 'fiber_optic_drone':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 20C7 17 9 15 12 12" stroke="#e2e8f0" strokeWidth="1.6" strokeDasharray="2 1" />
          <path d="M7 6L19 14M19 6L7 14" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
          <circle cx="8" cy="6.5" r="2.2" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="18" cy="6.5" r="2.2" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="13" cy="10" r="2.4" fill="#f8fafc" />
        </svg>
      );
    case 'ground_ugv':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="13" width="16" height="5" rx="2.5" fill="#2c302b" stroke="#111" strokeWidth="1.4" />
          <rect x="6.5" y="9" width="11" height="4.5" fill="#c84b31" stroke="#111" strokeWidth="1.3" />
          <path d="M15 9V5" stroke="#e5e2d8" strokeWidth="1.6" />
          <circle cx="15" cy="5" r="1.5" fill="#facc15" />
        </svg>
      );
    case 'smoke_screen':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="9" cy="13" r="4.5" fill="#cbd5e1" fillOpacity="0.85" />
          <circle cx="14.5" cy="11.5" r="5" fill="#e2e8f0" fillOpacity="0.9" />
          <circle cx="12" cy="15" r="4" fill="#94a3b8" fillOpacity="0.85" />
        </svg>
      );
    case 'artillery':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#ef4444" strokeWidth="1.8" strokeDasharray="3 2" />
          <path d="M12 3V7M12 17V21M3 12H7M17 12H21" stroke="#f97316" strokeWidth="2" />
          <circle cx="12" cy="12" r="2.2" fill="#f97316" />
        </svg>
      );
    case 'illumination_flare':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M6 10C6 6.5 18 6.5 18 10" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7 10L12 15L17 10" stroke="#94a3b8" strokeWidth="1.2" />
          <circle cx="12" cy="16.5" r="3" fill="#fef08a" />
          <path d="M12 11.5V13M12 20V21.5M7.5 16.5H9M15 16.5H16.5" stroke="#fde047" strokeWidth="1.5" />
        </svg>
      );
    case 'shield':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 3L19 6.5V12C19 16.5 15.8 19.8 12 21C8.2 19.8 5 16.5 5 12V6.5L12 3Z" fill="currentColor" stroke="#111" strokeWidth="1.4" />
        </svg>
      );
    case 'pause':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        </svg>
      );
    case 'play':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M7 5L19 12L7 19V5Z" />
        </svg>
      );
    case 'volume':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M5 9H9L14 5V19L9 15H5V9Z" fill="currentColor" />
          <path d="M17.5 8.5C19 10 19 14 17.5 15.5" strokeLinecap="round" />
        </svg>
      );
    case 'mute':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M5 9H9L14 5V19L9 15H5V9Z" fill="currentColor" />
          <path d="M17 9L21 15M21 9L17 15" strokeLinecap="round" />
        </svg>
      );
    case 'home':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M4 11L12 4L20 11V19H14V14H10V19H4V11Z" />
        </svg>
      );
    case 'retreat':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
          <path d="M9 14L4 9L9 4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 9H15C18 9 20 11 20 14C20 17 18 19 15 19H11" strokeLinecap="round" />
        </svg>
      );
    case 'ranger':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M12 3.5L19 7V12.5C19 16.5 15.8 19.6 12 21C8.2 19.6 5 16.5 5 12.5V7L12 3.5Z" fill="#2d4c68" stroke="#111" strokeWidth="1.4" />
          <path d="M12 6.5L13.5 10L17.2 10.3L14.3 12.7L15.2 16.3L12 14.3L8.8 16.3L9.7 12.7L6.8 10.3L10.5 10L12 6.5Z" fill="#e5e2d8" />
        </svg>
      );
    case 'javelin':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 17C7 8 13 5 19.5 13.5" stroke="#60a5fa" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="2.5 2" />
          <path d="M16.5 13L20.5 14.5L19.5 10.2" stroke="#93c5fd" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="3" y="15.5" width="7.5" height="3.5" rx="1" fill="#7c8f73" stroke="#111" strokeWidth="1.2" />
          <circle cx="19.5" cy="18" r="2.6" fill="#f97316" stroke="#111" strokeWidth="1" />
        </svg>
      );
    case 'breacher':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="4" width="12" height="16" rx="2" fill="#4f574d" stroke="#111" strokeWidth="1.5" />
          <rect x="8.5" y="7" width="7" height="2.6" fill="#181c19" stroke="#d9734e" strokeWidth="1" />
          <path d="M9 13.5H15M9 16.5H15" stroke="#c84b31" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'thermobaric':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 16.5L14 9" stroke="#6b745d" strokeWidth="4" strokeLinecap="round" />
          <path d="M13 8.5C15.5 5 19.5 5.5 20.5 9C21.2 11.5 19.5 14.5 16.5 14.5C15 14.5 14 13.5 13.8 12" fill="#f97316" stroke="#111" strokeWidth="1.1" />
          <circle cx="17.2" cy="10.2" r="2.2" fill="#fef08a" />
        </svg>
      );
    case 'guerrilla':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 17C5 11.5 8 7.5 12 7.5C16 7.5 19 11.5 19 17H5Z" fill="#8b775a" stroke="#111" strokeWidth="1.4" />
          <path d="M7 11.5H17M8.5 14H15.5" stroke="#d8a24a" strokeWidth="1.5" strokeDasharray="2 1.5" />
          <path d="M10 9.5H14" stroke="#111" strokeWidth="2" />
        </svg>
      );
    case 'drone_hunter':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="10" r="6" stroke="#f0c76e" strokeWidth="1.6" strokeDasharray="2.5 1.8" />
          <path d="M9 8L15 12M15 8L9 12" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M6 20L12 13L18 20" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'sandbag':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect x="3" y="14" width="8.5" height="4.5" rx="2" fill="#b8a57e" stroke="#111" strokeWidth="1.2" />
          <rect x="12.5" y="14" width="8.5" height="4.5" rx="2" fill="#a8956e" stroke="#111" strokeWidth="1.2" />
          <rect x="7.5" y="9" width="9" height="4.5" rx="2" fill="#cbb992" stroke="#111" strokeWidth="1.2" />
        </svg>
      );
    case 'dragons_teeth':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M2.5 18L6.5 9L10.5 18H2.5Z" fill="#9ea39d" stroke="#111" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M8.5 18L12.5 7.5L16.5 18H8.5Z" fill="#b6bbb4" stroke="#111" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M14 18L18 9.5L22 18H14Z" fill="#8e948d" stroke="#111" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );
    case 'pillbox':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 17V10.5L6.5 7H17.5L21 10.5V17H3Z" fill="#939992" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M5 10H19" stroke="#c3c8c1" strokeWidth="1.4" />
          <rect x="7" y="11.5" width="10" height="2.8" fill="#111412" stroke="#3c423d" strokeWidth="1" />
        </svg>
      );
    case 'artillery_airburst':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="8.5" r="3.2" fill="#fbbf24" stroke="#111" strokeWidth="1.1" />
          <path d="M12 12V19M8.5 11.5L5.5 18.5M15.5 11.5L18.5 18.5" stroke="#f97316" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M4 20.5H20" stroke="#9ca398" strokeWidth="1.4" strokeDasharray="2 2" />
        </svg>
      );
    case 'artillery_cluster':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="6.5" r="2.2" fill="#f97316" />
          <circle cx="7" cy="12" r="2.2" fill="#fbbf24" />
          <circle cx="17" cy="12" r="2.2" fill="#fbbf24" />
          <circle cx="9.5" cy="17.5" r="2.2" fill="#ef4444" />
          <circle cx="15" cy="17.5" r="2.2" fill="#ef4444" />
        </svg>
      );
    case 'creeping_barrage':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M4 18L19 6" stroke="#f0c76e" strokeWidth="1.8" strokeDasharray="2.5 2" />
          <circle cx="6" cy="16.5" r="2.5" fill="#f97316" fillOpacity="0.55" stroke="#fbbf24" strokeWidth="1.2" />
          <circle cx="12" cy="11.8" r="2.7" fill="#f97316" fillOpacity="0.75" stroke="#fbbf24" strokeWidth="1.2" />
          <circle cx="18" cy="7" r="3" fill="#ef4444" stroke="#fef08a" strokeWidth="1.2" />
        </svg>
      );
    default:
      return null;
  }
}
