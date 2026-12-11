export function describeScale(
  value: number,
  min: number,
  max: number,
  labels: readonly string[]
): string {
  if (max <= min || labels.length === 0) return '';
  const t = Math.max(0, Math.min(0.9999, (value - min) / (max - min)));
  const idx = Math.floor(t * labels.length);
  return labels[idx] ?? labels[labels.length - 1];
}

export const SPEED_LABELS = ['Very Slow', 'Slow', 'Medium', 'Fast', 'Very Fast'] as const;
export const SENSITIVITY_LABELS = ['Very Low', 'Low', 'Medium', 'High', 'Very High'] as const;
export const INERTIA_LABELS = ['Instant', 'Snappy', 'Balanced', 'Smooth', 'Floaty'] as const;
export const ZOOM_LABELS = ['Tight Zoom', 'Close', 'Normal', 'Wide', 'Ultra Wide'] as const;

export function describeTransitionMs(ms: number): string {
  if (ms <= 50) return 'Instant';
  if (ms <= 350) return 'Fast';
  if (ms <= 900) return 'Medium';
  if (ms <= 1700) return 'Smooth';
  return 'Slow';
}

export function describeAxisPose(
  key: 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll',
  val: number
): string {
  switch (key) {
    case 'x':
      return Math.abs(val) < 0.02 ? 'Center' : val > 0 ? 'Forward' : 'Back';
    case 'y':
      return Math.abs(val) < 0.02 ? 'Center' : val > 0 ? 'Up' : 'Down';
    case 'z':
      return Math.abs(val) < 0.02 ? 'Center' : val > 0 ? 'Right' : 'Left';
    case 'yaw':
      return Math.abs(val) < 1 ? 'Forward' : val > 0 ? 'Right' : 'Left';
    case 'pitch':
      return Math.abs(val) < 1 ? 'Level' : val > 0 ? 'Up' : 'Down';
    case 'roll':
      return Math.abs(val) < 1 ? 'Level' : val > 0 ? 'Bank Right' : 'Bank Left';
  }
}
