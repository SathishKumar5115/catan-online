import { useEffect, useState } from 'react';
import {
  emptyResources,
  RESOURCES,
  totalResources,
  type Resource,
  type ResourceMap,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { RESOURCE_META } from '../lib/theme.js';
import { validateDiscardSelection } from '../lib/trade-logic.js';
import { ResourceCard } from './ResourceIcon.js';

interface DiscardSheetProps {
  hand: ResourceMap;
  mustDiscard: number;
  manifest: ArtManifest | null;
  disabled: boolean;
  isPhone: boolean;
  onConfirm: (cards: ResourceMap) => void;
}

export function DiscardSheet({
  hand,
  mustDiscard,
  manifest,
  disabled,
  isPhone,
  onConfirm,
}: DiscardSheetProps) {
  const [selected, setSelected] = useState<ResourceMap>(() => emptyResources());
  const handTotal = totalResources(hand);

  useEffect(() => {
    setSelected(emptyResources());
  }, [mustDiscard, handTotal]);

  const check = validateDiscardSelection(selected, hand, mustDiscard);

  const adjust = (res: Resource, delta: number) => {
    setSelected((prev) => {
      const nextVal = Math.max(0, Math.min(hand[res], prev[res] + delta));
      return { ...prev, [res]: nextVal };
    });
  };

  return (
    <div
      data-testid="discard-sheet"
      className={`fixed inset-0 z-40 flex bg-slate-950/45 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={`Discard ${mustDiscard} of ${handTotal} cards`}
    >
      <div
        className={`w-full border-2 border-red-400 bg-white p-5 shadow-2xl ${
          isPhone ? 'rounded-t-3xl' : 'max-w-md rounded-2xl'
        }`}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Discard {mustDiscard} of {handTotal}
            </h2>
            <p className="text-xs font-semibold text-slate-600">
              A 7 was rolled. Pick exactly {mustDiscard} cards to return to the bank.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
              check.canConfirm
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-900'
            }`}
          >
            {check.selectedTotal}/{mustDiscard}
          </span>
        </div>

        <div className="space-y-2">
          {RESOURCES.map((res) => {
            const held = hand[res];
            const picked = selected[res];
            return (
              <div
                key={res}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div className="flex items-center gap-2.5">
                  <ResourceCard
                    resource={res}
                    manifest={manifest}
                    size="sm"
                    dimmed={held === 0}
                  />
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {RESOURCE_META[res].label}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      You have {held}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid={`discard-minus-${res}`}
                    aria-label={`Remove ${res} from discard`}
                    disabled={picked <= 0 || disabled}
                    onClick={() => adjust(res, -1)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-slate-300 bg-white text-lg font-extrabold text-slate-800 hover:bg-slate-100 disabled:opacity-35"
                  >
                    −
                  </button>
                  <span
                    data-testid={`discard-count-${res}`}
                    className="w-6 text-center font-mono text-base font-extrabold text-slate-900"
                  >
                    {picked}
                  </span>
                  <button
                    type="button"
                    data-testid={`discard-plus-${res}`}
                    aria-label={`Add ${res} to discard`}
                    disabled={
                      picked >= held ||
                      check.selectedTotal >= mustDiscard ||
                      disabled
                    }
                    onClick={() => adjust(res, 1)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-slate-300 bg-white text-lg font-extrabold text-slate-800 hover:bg-slate-100 disabled:opacity-35"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="discard-confirm-btn"
          disabled={!check.canConfirm || disabled}
          onClick={() => onConfirm(selected)}
          className="mt-4 w-full rounded-xl bg-red-600 py-3 text-sm font-extrabold text-white shadow hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
        >
          {check.canConfirm
            ? `Confirm Discard (${mustDiscard})`
            : `Select ${check.remaining} more`}
        </button>
      </div>
    </div>
  );
}
