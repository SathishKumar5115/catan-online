import { useEffect, useState } from 'react';

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface TimerBoxProps {
  deadlineAt: number;
  clockOffsetMs: number;
  paused?: boolean;
  remainingMsWhenPaused?: number;
  compact?: boolean;
}

export function TimerBox({
  deadlineAt,
  clockOffsetMs,
  paused = false,
  remainingMsWhenPaused,
  compact = false,
}: TimerBoxProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (paused && remainingMsWhenPaused !== undefined) {
      return Math.max(0, Math.ceil(remainingMsWhenPaused / 1000));
    }
    return Math.max(
      0,
      Math.ceil((deadlineAt - (Date.now() + clockOffsetMs)) / 1000),
    );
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

  const urgent = !paused && secondsLeft <= 10;

  return (
    <span
      data-testid="countdown-ring"
      aria-label={paused ? 'Timer paused' : `${secondsLeft} seconds remaining`}
      className={`font-display inline-flex items-center justify-center rounded-[5px] border font-extrabold tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${
        paused
          ? 'border-[#B1AA98] bg-[#D8D3C6] text-slate-700'
          : urgent
            ? 'border-[#991B1B] bg-[#C62828] text-white'
            : 'border-[#C9BD9C] bg-[#F6F1E4] text-slate-900'
      }`}
    >
      {paused ? 'II' : formatMmSs(secondsLeft)}
    </span>
  );
}
