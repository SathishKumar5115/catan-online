import { useEffect, useState } from 'react';
import type { SeatColor } from '@catan/shared';
import { getSeatTones, SEAT_STYLES } from '../lib/theme.js';
import { IconUser } from './Icons.js';
import { ShapeMarkPath } from './SeatMark.js';

interface PlayerAvatarProps {
  color: SeatColor;
  colorBlind?: boolean;
  size?: number;
  deadlineAt?: number | null;
  totalSeconds?: number;
  clockOffsetMs?: number;
  paused?: boolean;
  remainingMsWhenPaused?: number;
  className?: string;
}

export function PlayerAvatar({
  color,
  colorBlind = false,
  size = 40,
  deadlineAt = null,
  totalSeconds = 60,
  clockOffsetMs = 0,
  paused = false,
  remainingMsWhenPaused,
  className = '',
}: PlayerAvatarProps) {
  const tones = getSeatTones(color, colorBlind);
  const style = SEAT_STYLES[color];
  const silhouetteColor = color === 'white' ? '#334155' : '#FFFFFF';

  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    if (deadlineAt === null) {
      setRatio(null);
      return;
    }
    const compute = () => {
      const remMs =
        paused && remainingMsWhenPaused !== undefined
          ? remainingMsWhenPaused
          : deadlineAt - (Date.now() + clockOffsetMs);
      const secs = Math.max(0, remMs / 1000);
      setRatio(Math.max(0, Math.min(1, secs / Math.max(1, totalSeconds, secs))));
    };
    compute();
    if (paused) return;
    const id = window.setInterval(compute, 250);
    return () => window.clearInterval(id);
  }, [deadlineAt, totalSeconds, clockOffsetMs, paused, remainingMsWhenPaused]);

  const ringRadius = size / 2 - 2;
  const circumference = 2 * Math.PI * ringRadius;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: tones.base,
        border: `3px solid ${tones.dark}`,
        boxShadow: '0 2px 4px rgba(15,23,42,0.28)',
      }}
      aria-hidden="true"
    >
      <span
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-full"
        style={{ color: silhouetteColor }}
      >
        <IconUser size={Math.round(size * 0.66)} className="translate-y-[2px]" />
      </span>

      {/* Optional colour-blind shape mark in corner ONLY when colorBlind is on */}
      {colorBlind && (
        <svg
          width={Math.max(12, Math.round(size * 0.36))}
          height={Math.max(12, Math.round(size * 0.36))}
          viewBox="0 0 24 24"
          className="absolute -bottom-0.5 -right-0.5 rounded-full bg-slate-900/85 p-0.5"
        >
          <ShapeMarkPath
            mark={style.mark}
            fill="#FFFFFF"
            stroke="#0F172A"
            strokeWidth={0.8}
          />
        </svg>
      )}

      {/* Thin timer ring around avatar when this seat owes an action */}
      {ratio !== null && (
        <svg
          width={size + 6}
          height={size + 6}
          viewBox={`0 0 ${size + 6} ${size + 6}`}
          className="pointer-events-none absolute -left-[3px] -top-[3px] -rotate-90"
        >
          <circle
            cx={(size + 6) / 2}
            cy={(size + 6) / 2}
            r={ringRadius + 3}
            fill="none"
            stroke={ratio < 0.2 ? '#DC2626' : '#FFD54A'}
            strokeWidth="3"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - ratio)}
          />
        </svg>
      )}
    </span>
  );
}
