interface DiceWidgetProps {
  lastRoll: readonly [number, number] | null;
  canRoll: boolean;
  rolling: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  onRoll: () => void;
  compact?: boolean;
}

const PIP_POSITIONS: Record<number, readonly (readonly [number, number])[]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]],
};

export function DieFace({
  value,
  size = 44,
  isSeven = false,
}: {
  value: number;
  size?: number;
  isSeven?: boolean;
}) {
  const pips = PIP_POSITIONS[value] ?? PIP_POSITIONS[1]!;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="rounded-xl shadow-md"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="18"
        fill={isSeven ? '#FEF2F2' : '#FFFFFF'}
        stroke={isSeven ? '#DC2626' : '#0F172A'}
        strokeWidth="7"
      />
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r="9.5"
          fill={isSeven ? '#DC2626' : '#0F172A'}
        />
      ))}
    </svg>
  );
}

export function DiceWidget({
  lastRoll,
  canRoll,
  rolling,
  disabled,
  reduceMotion,
  onRoll,
  compact = false,
}: DiceWidgetProps) {
  const d1 = lastRoll?.[0] ?? 3;
  const d2 = lastRoll?.[1] ?? 4;
  const total = lastRoll ? d1 + d2 : null;
  const isSeven = total === 7;
  const dieSize = compact ? 38 : 48;

  return (
    <button
      type="button"
      data-testid="board-dice-btn"
      onClick={canRoll && !disabled ? onRoll : undefined}
      disabled={!canRoll || disabled}
      aria-label={
        canRoll
          ? 'Roll the dice'
          : total !== null
            ? `Last roll was ${total} (${d1} and ${d2})`
            : 'Dice not rolled yet'
      }
      className={`group flex items-center gap-2 rounded-2xl border-2 p-2 shadow-xl transition-transform ${
        canRoll && !disabled
          ? 'cursor-pointer border-amber-400 bg-amber-50/95 ring-4 ring-amber-400/55 hover:scale-105 active:scale-95'
          : 'cursor-default border-slate-900/20 bg-white/90'
      }`}
    >
      <div className={`flex items-center gap-1.5 ${rolling && !reduceMotion ? 'catan-dice-tumble' : ''}`}>
        <DieFace value={d1} size={dieSize} isSeven={isSeven} />
        <DieFace value={d2} size={dieSize} isSeven={isSeven} />
      </div>
      {canRoll ? (
        <span className="rounded-lg bg-amber-400 px-2 py-1 text-xs font-extrabold uppercase tracking-wide text-slate-950">
          Roll
        </span>
      ) : total !== null ? (
        <span
          className={`min-w-7 text-center font-mono text-base font-black ${
            isSeven ? 'text-red-600' : 'text-slate-900'
          }`}
        >
          {total}
        </span>
      ) : null}
    </button>
  );
}
