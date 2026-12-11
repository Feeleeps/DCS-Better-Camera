import React from 'react';
import { CameraMode, CameraPose } from '../../shared/types';

interface Props {
  pose: CameraPose;
  mode: CameraMode;
}

export const CameraSchematicSvg: React.FC<Props> = ({ pose, mode }) => {
  // Scale meters into SVG coordinates
  const scale = mode === 'internal' ? 65 : 2.6;
  const cx = 80;
  const cy = 62;

  // Top-down: +X is Forward (up in SVG), +Z is Right (right in SVG)
  const camTopX = Math.max(12, Math.min(148, cx + pose.z * scale));
  const camTopY = Math.max(12, Math.min(112, cy - pose.x * scale));
  const yawRad = (pose.yaw * Math.PI) / 180;
  const coneLen = 28;
  const halfFovRad = ((pose.fov * 0.5) * Math.PI) / 180;

  const leftAngle = yawRad - halfFovRad;
  const rightAngle = yawRad + halfFovRad;
  const lX = camTopX + Math.sin(leftAngle) * coneLen;
  const lY = camTopY - Math.cos(leftAngle) * coneLen;
  const rX = camTopX + Math.sin(rightAngle) * coneLen;
  const rY = camTopY - Math.cos(rightAngle) * coneLen;

  // Side-view: +X is Forward (right in SVG), +Y is Up (up in SVG)
  const camSideX = Math.max(12, Math.min(148, cx + pose.x * scale));
  const camSideY = Math.max(12, Math.min(112, cy - pose.y * scale));
  const pitchRad = (pose.pitch * Math.PI) / 180;
  const sL = camSideX + Math.cos(pitchRad - halfFovRad * 0.5) * coneLen;
  const sLY = camSideY - Math.sin(pitchRad - halfFovRad * 0.5) * coneLen;
  const sR = camSideX + Math.cos(pitchRad + halfFovRad * 0.5) * coneLen;
  const sRY = camSideY - Math.sin(pitchRad + halfFovRad * 0.5) * coneLen;

  const accent = mode === 'internal' ? '#38BDF8' : '#F59E0B';

  return (
    <div className="grid grid-cols-2 gap-2">
      {/* Top-Down */}
      <div className="bg-[#0B0F17] border border-slate-800/90 rounded-lg p-1.5">
        <div className="text-[10px] font-medium text-slate-400 px-1 mb-0.5 flex justify-between">
          <span>TOP-DOWN</span>
          <span className="font-mono-tabular text-slate-500">X / Z</span>
        </div>
        <svg viewBox="0 0 160 124" className="w-full h-24">
          <line x1="80" y1="6" x2="80" y2="118" stroke="#1E293B" strokeDasharray="2 2" />
          <line x1="6" y1="62" x2="154" y2="62" stroke="#1E293B" strokeDasharray="2 2" />
          {/* Aircraft Top Silhouette */}
          <path
            d="M80 28 L85 48 L114 66 L114 72 L85 68 L85 88 L96 96 L96 100 L80 96 L64 100 L64 96 L75 88 L75 68 L46 72 L46 66 L75 48 Z"
            fill="#1E293B"
            stroke="#475569"
            strokeWidth="1"
          />
          {/* FOV Cone */}
          <polygon
            points={`${camTopX},${camTopY} ${lX},${lY} ${rX},${rY}`}
            fill={accent}
            fillOpacity="0.22"
          />
          <circle cx={camTopX} cy={camTopY} r="4" fill={accent} stroke="#0B0F17" strokeWidth="1.5" />
        </svg>
      </div>

      {/* Side-Profile */}
      <div className="bg-[#0B0F17] border border-slate-800/90 rounded-lg p-1.5">
        <div className="text-[10px] font-medium text-slate-400 px-1 mb-0.5 flex justify-between">
          <span>SIDE PROFILE</span>
          <span className="font-mono-tabular text-slate-500">X / Y</span>
        </div>
        <svg viewBox="0 0 160 124" className="w-full h-24">
          <line x1="6" y1="62" x2="154" y2="62" stroke="#1E293B" strokeDasharray="2 2" />
          <line x1="80" y1="6" x2="80" y2="118" stroke="#1E293B" strokeDasharray="2 2" />
          {/* Aircraft Side Silhouette (nose right) */}
          <path
            d="M36 66 L48 44 L56 44 L54 60 L92 58 L104 51 L118 58 L132 63 L118 67 L42 68 Z"
            fill="#1E293B"
            stroke="#475569"
            strokeWidth="1"
          />
          <polygon
            points={`${camSideX},${camSideY} ${sL},${sLY} ${sR},${sRY}`}
            fill={accent}
            fillOpacity="0.22"
          />
          <circle cx={camSideX} cy={camSideY} r="4" fill={accent} stroke="#0B0F17" strokeWidth="1.5" />
        </svg>
      </div>
    </div>
  );
};
