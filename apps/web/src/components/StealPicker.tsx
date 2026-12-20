import type { SeatColor } from '@catan/shared';
import { SeatMark } from './SeatMark.js';

export interface StealCandidateInfo {
  readonly seat: number;
  readonly name: string;
  readonly color: SeatColor;
  readonly resourceCount: number;
}

interface StealPickerProps {
  candidates: readonly StealCandidateInfo[];
  colorBlind: boolean;
  disabled: boolean;
  isPhone: boolean;
  onSteal: (victimSeat: number) => void;
}

export function StealPicker({
  candidates,
  colorBlind,
  disabled,
  isPhone,
  onSteal,
}: StealPickerProps) {
  return (
    <div
      data-testid="steal-picker"
      className={`fixed inset-0 z-40 flex bg-slate-950/45 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Choose a player to steal from"
    >
      <div
        className={`w-full border-2 border-amber-400 bg-white p-5 shadow-2xl ${
          isPhone ? 'rounded-t-3xl' : 'max-w-sm rounded-2xl'
        }`}
      >
        <h2 className="text-lg font-extrabold text-slate-900">
          Steal a random card
        </h2>
        <p className="mt-0.5 text-xs font-semibold text-slate-600">
          Pick a player adjacent to the robber.
        </p>

        <div className="mt-4 space-y-2.5">
          {candidates.map((c) => (
            <button
              key={c.seat}
              type="button"
              data-testid={`steal-victim-${c.seat}`}
              disabled={disabled}
              onClick={() => onSteal(c.seat)}
              className="flex min-h-12 w-full items-center justify-between rounded-xl border-2 border-slate-300 bg-slate-50 px-4 py-2.5 text-left hover:border-amber-500 hover:bg-amber-50 disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <SeatMark color={c.color} colorBlind={colorBlind} size={26} />
                <span className="text-sm font-extrabold text-slate-900">
                  {c.name}
                </span>
              </span>
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-extrabold text-white">
                {c.resourceCount} {c.resourceCount === 1 ? 'card' : 'cards'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
