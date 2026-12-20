import { useState } from 'react';
import {
  RESOURCES,
  totalResources,
  type LegalActionsResult,
  type PlayerView,
  type Resource,
  type ViewerDevCard,
} from '@catan/shared';
import { getDevCardUrl, type ArtManifest } from '../lib/art.js';
import { DEV_CARD_META, RESOURCE_META } from '../lib/theme.js';
import { hasActionType } from '../board/legal-spots.js';
import { ResourceCard } from './ResourceIcon.js';

interface DevCardsSheetProps {
  view: PlayerView;
  legal: LegalActionsResult | null;
  manifest: ArtManifest | null;
  disabled: boolean;
  isPhone: boolean;
  onPlayKnight: () => void;
  onPlayRoadBuilding: () => void;
  onPlayYearOfPlenty: (resources: Resource[]) => void;
  onPlayMonopoly: (resource: Resource) => void;
  onClose: () => void;
}

export function DevCardsSheet({
  view,
  legal,
  manifest,
  disabled,
  isPhone,
  onPlayKnight,
  onPlayRoadBuilding,
  onPlayYearOfPlenty,
  onPlayMonopoly,
  onClose,
}: DevCardsSheetProps) {
  const [subPicker, setSubPicker] = useState<'yearOfPlenty' | 'monopoly' | null>(
    null,
  );
  const [yopPicks, setYopPicks] = useState<Resource[]>([]);

  const devCards = view.self?.devCards ?? [];
  const vpCards = devCards.filter((c) => c.type === 'victoryPoint');
  const playableTypes = devCards.filter((c) => c.type !== 'victoryPoint');

  const isMyActivePhase =
    view.self !== null &&
    view.activeSeat === view.self.seat &&
    (view.phase === 'beforeRoll' ||
      view.phase === 'main' ||
      view.phase === 'pairedAction');

  const anyPlayableLegal =
    hasActionType(legal, 'PLAY_KNIGHT') ||
    hasActionType(legal, 'PLAY_ROAD_BUILDING') ||
    hasActionType(legal, 'PLAY_YEAR_OF_PLENTY') ||
    hasActionType(legal, 'PLAY_MONOPOLY');

  const disabledReason = (card: ViewerDevCard): string | null => {
    if (card.type === 'victoryPoint') return 'Kept (+1 VP)';
    if (!isMyActivePhase) return 'Not your turn';
    if (!card.playableNow) {
      if (card.boughtTurn === view.turnNumber) return 'Bought this turn';
      return 'Already played a card this turn';
    }
    if (card.type === 'knight' && !hasActionType(legal, 'PLAY_KNIGHT')) {
      return anyPlayableLegal ? 'Cannot play right now' : 'Already played a card this turn';
    }
    if (
      card.type === 'roadBuilding' &&
      !hasActionType(legal, 'PLAY_ROAD_BUILDING')
    ) {
      return 'No legal road spot or pieces left';
    }
    if (
      card.type === 'yearOfPlenty' &&
      !hasActionType(legal, 'PLAY_YEAR_OF_PLENTY')
    ) {
      return 'Bank is empty';
    }
    if (card.type === 'monopoly' && !hasActionType(legal, 'PLAY_MONOPOLY')) {
      return 'Already played a card this turn';
    }
    return null;
  };

  const bankTotal = totalResources(view.bank);
  const yopNeed = Math.min(2, bankTotal);

  const canAddYopResource = (res: Resource): boolean => {
    if (yopPicks.length >= yopNeed) return false;
    const alreadyPicked = yopPicks.filter((r) => r === res).length;
    return view.bank[res] > alreadyPicked;
  };

  return (
    <div
      data-testid="dev-cards-sheet"
      className={`fixed inset-0 z-40 flex bg-slate-950/50 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Development cards"
    >
      <div
        className={`max-h-[85vh] w-full overflow-y-auto border-2 border-purple-300 bg-white p-5 shadow-2xl ${
          isPhone ? 'rounded-t-3xl' : 'max-w-lg rounded-2xl'
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Development Cards ({devCards.length})
            </h2>
            {vpCards.length > 0 && (
              <p className="text-xs font-bold text-purple-700">
                Includes {vpCards.length} hidden Victory Point{' '}
                {vpCards.length === 1 ? 'card' : 'cards'} (automatically counted)
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close development cards"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        {subPicker === 'yearOfPlenty' && (
          <div className="mb-4 rounded-2xl border-2 border-purple-400 bg-purple-50 p-4">
            <h3 className="text-sm font-extrabold text-purple-950">
              Year of Plenty: Pick {yopNeed}{' '}
              {yopNeed === 1 ? 'resource' : 'resources'} from bank
            </h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {RESOURCES.map((res) => {
                const ok = canAddYopResource(res);
                const countPicked = yopPicks.filter((r) => r === res).length;
                return (
                  <button
                    key={res}
                    type="button"
                    data-testid={`yop-pick-${res}`}
                    disabled={!ok}
                    onClick={() => setYopPicks((p) => [...p, res])}
                    className="flex flex-col items-center gap-1 rounded-xl border border-purple-200 bg-white p-2 hover:bg-purple-100 disabled:opacity-40"
                  >
                    <ResourceCard
                      resource={res}
                      manifest={manifest}
                      size="sm"
                      count={countPicked > 0 ? countPicked : undefined}
                    />
                    <span className="text-[11px] font-bold text-slate-700">
                      {RESOURCE_META[res].short} ({view.bank[res]})
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setYopPicks([]);
                  setSubPicker(null);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"
              >
                Back
              </button>
              <div className="flex gap-2">
                {yopPicks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setYopPicks([])}
                    className="rounded-xl border border-purple-300 bg-white px-3 py-2 text-xs font-bold text-purple-800"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  data-testid="yop-confirm-btn"
                  disabled={yopPicks.length !== yopNeed || disabled}
                  onClick={() => {
                    onPlayYearOfPlenty(yopPicks);
                    setYopPicks([]);
                    setSubPicker(null);
                    onClose();
                  }}
                  className="rounded-xl bg-purple-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-purple-800 disabled:opacity-40"
                >
                  Take {yopPicks.length}/{yopNeed}
                </button>
              </div>
            </div>
          </div>
        )}

        {subPicker === 'monopoly' && (
          <div className="mb-4 rounded-2xl border-2 border-purple-400 bg-purple-50 p-4">
            <h3 className="text-sm font-extrabold text-purple-950">
              Monopoly: Name a resource to claim from all opponents
            </h3>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {RESOURCES.map((res) => (
                <button
                  key={res}
                  type="button"
                  data-testid={`monopoly-pick-${res}`}
                  disabled={disabled}
                  onClick={() => {
                    onPlayMonopoly(res);
                    setSubPicker(null);
                    onClose();
                  }}
                  className="flex flex-col items-center gap-1 rounded-xl border border-purple-200 bg-white p-2 hover:border-purple-600 hover:bg-purple-100"
                >
                  <ResourceCard resource={res} manifest={manifest} size="sm" />
                  <span className="text-[11px] font-bold text-slate-800">
                    {RESOURCE_META[res].short}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSubPicker(null)}
              className="mt-3 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              Back
            </button>
          </div>
        )}

        {devCards.length === 0 ? (
          <p className="py-8 text-center text-sm font-semibold text-slate-500">
            You do not hold any development cards yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {playableTypes.map((card) => {
              const reason = disabledReason(card);
              const artUrl = getDevCardUrl(manifest, card.type, card.id, '320');
              const meta = DEV_CARD_META[card.type];
              return (
                <div
                  key={card.id}
                  data-testid={`dev-card-${card.type}`}
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3"
                >
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={meta.title}
                      className="h-16 w-12 shrink-0 rounded-lg object-cover shadow"
                    />
                  ) : (
                    <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg border-2 border-purple-900 bg-purple-700 text-center text-[10px] font-extrabold text-amber-200 shadow">
                      {meta.title}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-extrabold text-slate-900">
                      {meta.title}
                    </div>
                    <p className="text-xs text-slate-600">{meta.summary}</p>
                    {reason && (
                      <p className="mt-1 text-[11px] font-bold text-amber-800">
                        {reason}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid={`play-dev-${card.type}`}
                    disabled={reason !== null || disabled}
                    onClick={() => {
                      if (card.type === 'knight') {
                        onPlayKnight();
                        onClose();
                      } else if (card.type === 'roadBuilding') {
                        onPlayRoadBuilding();
                        onClose();
                      } else if (card.type === 'yearOfPlenty') {
                        setYopPicks([]);
                        setSubPicker('yearOfPlenty');
                      } else if (card.type === 'monopoly') {
                        setSubPicker('monopoly');
                      }
                    }}
                    className="min-h-10 shrink-0 rounded-xl bg-purple-700 px-4 py-2 text-xs font-extrabold text-white hover:bg-purple-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                  >
                    Play
                  </button>
                </div>
              );
            })}

            {vpCards.length > 0 && (
              <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase text-purple-900">
                    Victory Point Cards (Kept · +{vpCards.length} VP)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {vpCards.map((card) => {
                    const artUrl = getDevCardUrl(
                      manifest,
                      'victoryPoint',
                      card.id,
                      '320',
                    );
                    return artUrl ? (
                      <img
                        key={card.id}
                        src={artUrl}
                        alt="Victory Point card"
                        className="h-16 w-12 rounded-lg object-cover shadow"
                      />
                    ) : (
                      <div
                        key={card.id}
                        className="flex h-16 w-12 items-center justify-center rounded-lg border-2 border-purple-900 bg-purple-700 text-xs font-extrabold text-amber-300 shadow"
                      >
                        +1 VP
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
