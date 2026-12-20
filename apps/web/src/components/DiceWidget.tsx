interface DiceWidgetProps {
  lastRoll: readonly [number, number] | null;
  canRoll: boolean;
  rolling: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  onRoll: () => void;
  size?: number;
}

const PIP_POSITIONS: Record<number, readonly (readonly [number, number])[]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 25],
    [72, 25],
    [28, 50],
    [72, 50],
    [28, 75],
    [72, 75],
  ],
};

export function DieFace({
  value,
  size = 56,
  isSeven = false,
  dimmed = false,
}: {
  value: number;
  size?: number;
  isSeven?: boolean;
  dimmed?: boolean;
}) {
  const pips = PIP_POSITIONS[value] ?? PIP_POSITIONS[1]!;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="drop-shadow-[0_3px_4px_rgba(15,23,42,0.38)]"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="18"
        fill={dimmed ? '#DCE3EB' : '#FFFFFF'}
        stroke={isSeven && !dimmed ? '#C62828' : '#334155'}
        strokeWidth="5"
      />
      <rect
        x="10"
        y="10"
        width="80"
        height="80"
        rx="13"
        fill={dimmed ? '#E5EBF1' : '#FAFAFA'}
      />
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r="9.5"
          fill={isSeven && !dimmed ? '#C62828' : '#1E293B'}
        />
      ))}
    </svg>
  );
}

/**
 * Two separate 56px rounded dice at the board's bottom-right, white faces with dark pips,
 * slightly greyed when it isn't your roll.
 */
export function DiceWidget({
  lastRoll,
  canRoll,
  rolling,
  disabled,
  reduceMotion,
  onRoll,
  size = 56,
}: DiceWidgetProps) {
  const d1 = lastRoll?.[0] ?? 5;
  const d2 = lastRoll?.[1] ?? 2;
  const total = lastRoll ? d1 + d2 : null;
  const isSeven = total === 7;
  const active = canRoll && !disabled;

  return (
    <button
      type="button"
      data-testid="board-dice-btn"
      onClick={active ? onRoll : undefined}
      disabled={!active}
      title={active ? 'Roll dice (Space)' : total ? `Last roll: ${total}` : 'Dice'}
      aria-label={
        active
          ? 'Roll the dice'
          : total !== null
            ? `Last roll was ${total} (${d1} and ${d2})`
            : 'Dice not rolled yet'
      }
      className={`inline-flex items-center gap-2 rounded-xl bg-transparent p-1 transition-transform ${
        active
          ? 'cursor-pointer hover:scale-105 active:scale-95 ring-3 ring-[#FFD54A]/90'
          : 'cursor-default opacity-80'
      }`}
    >
      <span
        className={`inline-flex items-center gap-2 ${
          rolling && !reduceMotion ? 'catan-dice-tumble' : ''
        }`}
      >
        <DieFace value={d1} size={size} isSeven={isSeven} dimmed={!active} />
        <DieFace value={d2} size={size} isSeven={isSeven} dimmed={!active} />
      </span>
    </button>
  );
}
