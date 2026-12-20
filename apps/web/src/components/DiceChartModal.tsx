interface DiceChartProps {
  histogram: Readonly<Record<number, number>>;
}

const TOTALS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const WAYS: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

export function DiceChart({ histogram }: DiceChartProps) {
  const totalRolls = TOTALS.reduce((acc, n) => acc + (histogram[n] ?? 0), 0);
  const expectedCounts = TOTALS.map((n) => (totalRolls * WAYS[n]!) / 36);
  const maxVal = Math.max(
    1,
    ...TOTALS.map((n) => histogram[n] ?? 0),
    ...expectedCounts,
  );

  const chartH = 120;
  const barW = 24;
  const gap = 8;
  const padL = 24;
  const padT = 16;
  const padB = 26;
  const svgW = padL + TOTALS.length * (barW + gap) + 12;
  const svgH = padT + chartH + padB;

  const expectedPoints = TOTALS.map((_, i) => {
    const x = padL + i * (barW + gap) + barW / 2;
    const y = padT + chartH - (expectedCounts[i]! / maxVal) * chartH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  return (
    <div data-testid="dice-chart" className="w-full overflow-x-auto">
      <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
        <span>Total rolls: {totalRolls}</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-500" />
          Expected
        </span>
      </div>
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full max-w-md"
        role="img"
        aria-label={`Dice distribution across ${totalRolls} rolls`}
      >
        {/* Baseline */}
        <line
          x1={padL}
          y1={padT + chartH}
          x2={svgW - 8}
          y2={padT + chartH}
          stroke="#CBD5E1"
          strokeWidth="1.5"
        />

        {TOTALS.map((n, i) => {
          const count = histogram[n] ?? 0;
          const h = (count / maxVal) * chartH;
          const x = padL + i * (barW + gap);
          const y = padT + chartH - h;
          const isHot = n === 6 || n === 8;
          const isSeven = n === 7;
          return (
            <g key={n}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(1, h)}
                rx="4"
                fill={isHot ? '#EF4444' : isSeven ? '#475569' : '#0284C7'}
              />
              {count > 0 && (
                <text
                  x={x + barW / 2}
                  y={Math.max(11, y - 4)}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="800"
                  fill="#0F172A"
                >
                  {count}
                </text>
              )}
              <text
                x={x + barW / 2}
                y={padT + chartH + 16}
                textAnchor="middle"
                fontSize="11"
                fontWeight="800"
                fill={isHot ? '#DC2626' : '#334155'}
              >
                {n}
              </text>
            </g>
          );
        })}

        {totalRolls > 0 && (
          <polyline
            points={expectedPoints}
            fill="none"
            stroke="#0F172A"
            strokeOpacity="0.55"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}
      </svg>
    </div>
  );
}

export function DiceChartModal({
  histogram,
  onClose,
}: {
  histogram: Readonly<Record<number, number>>;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Dice roll chart"
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-slate-300 bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-slate-900">Dice Rolls</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dice chart"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>
        <DiceChart histogram={histogram} />
      </div>
    </div>
  );
}
