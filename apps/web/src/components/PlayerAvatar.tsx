import { useEffect, useState } from 'react';
import type { SeatColor } from '@catan/shared';
import { getSeatTones, SEAT_STYLES } from '../lib/theme.js';
import { IconUser } from './Icons.js';
import { ShapeMarkPath } from './SeatMark.js';

export interface AvatarRingMetrics {
  readonly svgSize: number;
  readonly center: number;
  readonly radius: number;
  readonly circumference: number;
}

/**
 * Computes exact SVG geometry for the avatar timer ring positioned from the
 * border box at `inset: -6px`. Uses one single radius for both the circle and
 * its strokeDasharray circumference so a 100% ring is a complete closed circle.
 */
export function computeAvatarRingMetrics(size: number): AvatarRingMetrics {
  const svgSize = size + 12;
  const center = svgSize / 2;
  const radius = size / 2 + 3;
  const circumference = 2 * Math.PI * radius;
  return { svgSize, center, radius, circumference };
}

interface PlayerAvatarProps {
  color: SeatColor;
  colorBlind?: boolean;
  size?: number;
  deadlineAt?: number | null;
  /** Full step length in ms from server (`seatDeadline.totalMs` / `deadlineTotalMs`) */
  totalMs?: number | null;
  totalSeconds?: number;
  clockOffsetMs?: number;
  paused?: boolean;
  remainingMsWhenPaused?: number;
  /** Reserves 6px outer room on every side so parent rows never clip the ring */
  ringSpace?: boolean;
  className?: string;
}

export function PlayerAvatar({
  color,
  colorBlind = false,
  size = 40,
  deadlineAt = null,
  totalMs = null,
  totalSeconds = 60,
  clockOffsetMs = 0,
  paused = false,
  remainingMsWhenPaused,
  ringSpace = false,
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
    const denomMs = Math.max(1, totalMs ?? totalSeconds * 1000);
    const compute = () => {
      const remMs =
        paused && remainingMsWhenPaused !== undefined
          ? remainingMsWhenPaused
          : deadlineAt - (Date.now() + clockOffsetMs);
      const clampedRem = Math.max(0, remMs);
      setRatio(Math.max(0, Math.min(1, clampedRem / denomMs)));
    };
    compute();
    if (paused) return;
    const id = window.setInterval(compute, 120);
    return () => window.clearInterval(id);
  }, [
    deadlineAt,
    totalMs,
    totalSeconds,
    clockOffsetMs,
    paused,
    remainingMsWhenPaused,
  ]);

  const metrics = computeAvatarRingMetrics(size);
  const strokeColor = ratio !== null && ratio < 0.2 ? '#DC2626' : '#FFD54A';

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${
        ringSpace ? 'm-[6px]' : ''
      } ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {/* Bordered circular avatar body */}
      <span
        className="relative inline-flex h-full w-full items-center justify-center rounded-full"
        style={{
          backgroundColor: tones.base,
          border: `3px solid ${tones.dark}`,
          boxShadow: '0 2px 4px rgba(15,23,42,0.28)',
        }}
      >
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-full"
          style={{ color: silhouetteColor }}
        >
          <IconUser
            size={Math.round(size * 0.66)}
            className="translate-y-[2px]"
          />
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
      </span>

      {/* Border-box anchored timer ring at inset: -6px with full 35% white track + exact circumference */}
      {ratio !== null && (
        <svg
          data-testid="avatar-timer-ring"
          data-timer-ratio={ratio.toFixed(3)}
          width={metrics.svgSize}
          height={metrics.svgSize}
          viewBox={`0 0 ${metrics.svgSize} ${metrics.svgSize}`}
          style={{ inset: '-6px' }}
          className="pointer-events-none absolute -rotate-90"
        >
          <circle
            cx={metrics.center}
            cy={metrics.center}
            r={metrics.radius}
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity="0.35"
            strokeWidth="3"
          />
          <circle
            data-testid="avatar-timer-arc"
            cx={metrics.center}
            cy={metrics.center}
            r={metrics.radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3"
            strokeDasharray={metrics.circumference}
            strokeDashoffset={metrics.circumference * (1 - ratio)}
          />
        </svg>
      )}
    </span>
  );
}
