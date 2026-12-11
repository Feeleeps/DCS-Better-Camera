import React from 'react';

interface Props {
  className?: string;
}

export const AppLogo: React.FC<Props> = ({ className = 'w-6 h-6' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 256 256"
    fill="none"
    className={className}
    aria-label="DCS Better Camera"
  >
    <defs>
      <linearGradient id="dcsCamBg" x1="16" y1="16" x2="240" y2="240" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#132038" />
        <stop offset="100%" stopColor="#080D18" />
      </linearGradient>
      <linearGradient id="dcsCamRing" x1="52" y1="52" x2="204" y2="204" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
      <linearGradient id="dcsCamJet" x1="128" y1="68" x2="128" y2="182" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="100%" stopColor="#BAE6FD" />
      </linearGradient>
    </defs>

    <rect
      x="12"
      y="12"
      width="232"
      height="232"
      rx="52"
      fill="url(#dcsCamBg)"
      stroke="#1E293B"
      strokeWidth="6"
    />

    <g stroke="#29648A" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M44 74 V50 A6 6 0 0 1 50 44 H74" />
      <path d="M182 44 H206 A6 6 0 0 1 212 50 V74" />
      <path d="M44 182 V206 A6 6 0 0 0 50 212 H74" />
      <path d="M182 212 H206 A6 6 0 0 0 212 206 V182" />
    </g>

    <path
      d="M 157 67 A 68 68 0 1 0 189 99"
      stroke="url(#dcsCamRing)"
      strokeWidth="10"
      strokeLinecap="round"
    />

    <g stroke="#38BDF8" strokeWidth="6" strokeLinecap="round">
      <line x1="128" y1="52" x2="128" y2="66" />
      <line x1="128" y1="190" x2="128" y2="204" />
      <line x1="52" y1="128" x2="66" y2="128" />
      <line x1="190" y1="128" x2="204" y2="128" />
    </g>

    <circle cx="176" cy="80" r="10" fill="#F59E0B" stroke="#080D18" strokeWidth="3" />

    <path
      d="M128 70 L138 102 L176 144 L176 152 L139 144 L139 162 L154 174 L154 180 L134 174 L128 182 L122 174 L102 180 L102 174 L117 162 L117 144 L80 152 L80 144 L118 102 Z"
      fill="url(#dcsCamJet)"
    />
    <ellipse cx="128" cy="108" rx="4.5" ry="12" fill="#0284C7" />
  </svg>
);
