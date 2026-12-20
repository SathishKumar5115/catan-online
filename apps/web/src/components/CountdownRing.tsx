import { useEffect, useState } from 'react';

interface CountdownRingProps {
  deadlineAt: number;
  clockOffsetMs: number;
  totalSeconds?: number;
  paused?: boolean;
  remainingMsWhenPaused?: number;
  compact?: boolean;
}

export function CountdownRing({
  deadlineAt,
  clockOffsetMs,
  totalSeconds = 60,
  paused = false,
  remainingMsWhenPaused,
  compact = false,
}: CountdownRingProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (paused && remainingMsWhenPaused !== undefined) {
      return Math.max(0, Math.ceil(remainingMsWhenPaused / 1000));
    }
    return Math.max(0, Math.ceil((deadlineAt - (Date.now() + clockOffsetMs)) / 1000));
  });

  useEffect(() => {
    if (paused) {
      if (remainingMsWhenPaused !== undefined) {
        setSecondsLeft(Math.max(0, Math.ceil(remainingMsWhenPaused / 1000)));
      }
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + clockOffsetMs;
      setSecondsLeft(Math.max(0, Math.ceil((deadlineAt - serverNow) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [deadlineAt, clockOffsetMs, paused, remainingMsWhenPaused]);

  const safeTotal = Math.max(1, totalSeconds, secondsLeft);
  const ratio = Math.max(0, Math.min(1, secondsLeft / safeTotal));
  const radius = 11;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);
  const urgent = !paused && secondsLeft <= 10;

  return (
    <span
      data-testid="countdown-ring"
      aria-label={paused ? 'Timer paused' : `${secondsLeft} seconds remaining`}
      className={`inline-flex items-center gap-1 rounded-full border font-mono font-extrabold tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
      } ${
        paused
          ? 'border-slate-400 bg-slate-200 text-slate-600'
          : urgent
            ? 'border-red-600 bg-red-600 text-white'
            : 'border-amber-500 bg-amber-100 text-slate-900'
      }`}
    >
      <svg
        viewBox="0 0 28 28"
        className={compact ? 'h-3.5 w-3.5 -rotate-90' : 'h-4 w-4 -rotate-90'}
        aria-hidden="true"
      >
        <circle
          cx="14"
          cy="14"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="3"
        />
        <circle
          cx="14"
          cy="14"
          r={radius}
          fill="none"
          stroke={urgent ? '#FFFFFF' : paused ? '#64748B' : '#D97706'}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span>{paused ? 'II' : `${secondsLeft}s`}</span>
    </span>
  );
}
