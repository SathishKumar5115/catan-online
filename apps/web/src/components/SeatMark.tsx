import type { SeatColor } from '@catan/shared';
import { getSeatHex, SEAT_STYLES, type ShapeMark } from '../lib/theme.js';

export function ShapeMarkPath({
  mark,
  fill = '#FFFFFF',
  stroke = '#0F172A',
  strokeWidth = 0.7,
}: {
  mark: ShapeMark;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
}) {
  switch (mark) {
    case 'circle':
      return (
        <circle
          cx="12"
          cy="12"
          r="5"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'square':
      return (
        <rect
          x="7.5"
          y="7.5"
          width="9"
          height="9"
          rx="1"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'triangle':
      return (
        <polygon
          points="12,6 18,17 6,17"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'diamond':
      return (
        <polygon
          points="12,5.5 18.5,12 12,18.5 5.5,12"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'star':
      return (
        <polygon
          points="12,5 14,9.4 18.8,9.9 15.2,13.1 16.2,17.8 12,15.3 7.8,17.8 8.8,13.1 5.2,9.9 10,9.4"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'hexagon':
      return (
        <polygon
          points="12,5.5 17.6,8.75 17.6,15.25 12,18.5 6.4,15.25 6.4,8.75"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
  }
}

interface SeatMarkProps {
  color: SeatColor;
  colorBlind?: boolean;
  size?: number;
  className?: string;
}

export function SeatMark({
  color,
  colorBlind = false,
  size = 24,
  className = '',
}: SeatMarkProps) {
  const style = SEAT_STYLES[color];
  const bg = getSeatHex(color, colorBlind);
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';
  const markStroke = color === 'white' ? '#FFFFFF' : '#0F172A';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="10.5"
        fill={bg}
        stroke="#0F172A"
        strokeWidth="2"
      />
      <ShapeMarkPath
        mark={style.mark}
        fill={markFill}
        stroke={markStroke}
        strokeWidth={0.8}
      />
    </svg>
  );
}
