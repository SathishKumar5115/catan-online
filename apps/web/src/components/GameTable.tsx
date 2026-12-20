import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILD_COSTS,
  RESOURCES,
  TERRAIN_TO_RESOURCE,
  totalResources,
  type ClientGameAction,
  type LegalActionsResult,
  type PlayerView,
  type PublicRoomInfo,
  type Resource,
  type ResourceMap,
  type RoomDeadlineInfo,
  type SeatColor,
  type TradeOffer,
  type ViewerIdentity,
} from '@catan/shared';
import { useTurnAlerts } from '../hooks/useTurnAlerts.js';
import { useViewport } from '../hooks/useViewport.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import type { ArtManifest } from '../lib/art.js';
import { soundManager } from '../lib/audio.js';
import type { PlayerPreferences } from '../lib/player-settings.js';
import { RESOURCE_META } from '../lib/theme.js';
import {
  BoardSvg,
  type FlyingCardAnim,
  type PendingSpotSelection,
} from '../board/BoardSvg.js';
import { gridToPixel } from '../board/geometry.js';
import {
  extractLegalBoardSpots,
  getActionsOfType,
  hasActionType,
  type BoardActionMode,
} from '../board/legal-spots.js';
import { ActiveOfferCard } from './ActiveOfferCard.js';
import { CountdownRing } from './CountdownRing.js';
import { DevCardsSheet } from './DevCardsSheet.js';
import { DiceChartModal } from './DiceChartModal.js';
import { DiceWidget } from './DiceWidget.js';
import { DiscardSheet } from './DiscardSheet.js';
import { BankStrip, LogChatPanel } from './LogChatPanel.js';
import { PhonePlayerStrip, PlayerRows } from './PlayerRows.js';
import { ResourceCard } from './ResourceIcon.js';
import { StealPicker, type StealCandidateInfo } from './StealPicker.js';
import {
  TradeComposer,
  type TradeComposerInitial,
} from './TradeComposer.js';

interface GameTableProps {
  view: PlayerView;
  legal: LegalActionsResult | null;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  deadline: RoomDeadlineInfo | null;
  clockOffsetMs: number;
  actionPending: boolean;
  rejectionNonce: number;
  manifest: ArtManifest | null;
  prefs: PlayerPreferences;
  onToggleMute: () => void;
  onSendAction: (action: ClientGameAction) => boolean;
  onSendChat: (text: string) => boolean;
  onSetPauseOffers: (paused: boolean) => void;
  onPause: () => void;
  onResume: () => void;
  onSetAutopilot: (seat: number, enabled: boolean) => void;
  onEndGame: () => void;
  onLeave: () => void;
  onOpenSettings: () => void;
}

type BuildHoverKind = 'road' | 'settlement' | 'city' | 'devCard' | null;

export function GameTable({
  view,
  legal,
  room,
  you,
  deadline,
  clockOffsetMs,
  actionPending,
  rejectionNonce,
  manifest,
  prefs,
  onToggleMute,
  onSendAction,
  onSendChat,
  onSetPauseOffers,
  onPause,
  onResume,
  onSetAutopilot,
  onEndGame,
  onLeave,
  onOpenSettings,
}: GameTableProps) {
  const vp = useViewport();
  const isPhone = vp.mode === 'phone';
  const isTablet = vp.mode === 'tablet';
  const isDesktop = vp.mode === 'desktop';

  useWakeLock(room.stage === 'IN_PROGRESS');

  const [manualBuildMode, setManualBuildMode] = useState<
    'road' | 'settlement' | 'city' | null
  >(null);
  const [pendingSpot, setPendingSpot] = useState<PendingSpotSelection | null>(
    null,
  );
  const [hoverBuild, setHoverBuild] = useState<BuildHoverKind>(null);
  const [buyConfirmOpen, setBuyConfirmOpen] = useState(false);
  const [devSheetOpen, setDevSheetOpen] = useState(false);
  const [tradeComposer, setTradeComposer] =
    useState<TradeComposerInitial | null>(null);
  const [externalGiveBump, setExternalGiveBump] = useState<{
    resource: Resource;
    nonce: number;
  } | null>(null);
  const [diceChartOpen, setDiceChartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);

  // Right column & drawers
  const [drawerOpen, setDrawerOpen] = useState(() =>
    vp.mode === 'tablet' ? vp.isLandscape : false,
  );
  const [logTab, setLogTab] = useState<'log' | 'chat'>('log');
  const [lastReadChatId, setLastReadChatId] = useState<number>(
    () => room.chat.at(-1)?.id ?? 0,
  );
  const [collapsedLog, setCollapsedLog] = useState(false);
  const [collapsedBank, setCollapsedBank] = useState(false);
  const [collapsedPlayers, setCollapsedPlayers] = useState(false);

  // Animations state
  const [diceRolling, setDiceRolling] = useState(false);
  const [flashingHexIds, setFlashingHexIds] = useState<Set<string>>(new Set());
  const [recentPieceIds, setRecentPieceIds] = useState<Set<string>>(new Set());
  const [flyingCards, setFlyingCards] = useState<FlyingCardAnim[]>([]);
  const lastLogIdRef = useRef<number>(view.log.at(-1)?.id ?? 0);

  useEffect(() => {
    if (isTablet) {
      setDrawerOpen(vp.isLandscape);
    }
  }, [isTablet, vp.isLandscape]);

  // Clear pending selection on stepId change or server rejection
  useEffect(() => {
    setPendingSpot(null);
    setBuyConfirmOpen(false);
    setManualBuildMode(null);
  }, [view.stepId, rejectionNonce]);

  // Unread chat tracking
  const latestChatId = room.chat.at(-1)?.id ?? 0;
  useEffect(() => {
    if (logTab === 'chat' && (isDesktop || drawerOpen)) {
      setLastReadChatId(latestChatId);
    }
  }, [logTab, isDesktop, drawerOpen, latestChatId]);
  const unreadChat = latestChatId > lastReadChatId;

  // Watch new log entries for SFX + bounded animations (inside server grace windows)
  useEffect(() => {
    const newEntries = view.log.filter((e) => e.id > lastLogIdRef.current);
    if (newEntries.length === 0) return;
    lastLogIdRef.current = newEntries[newEntries.length - 1]!.id;

    const timers: number[] = [];

    for (const entry of newEntries) {
      const p = entry.payload;
      if (p.type === 'diceRolled') {
        soundManager.play('dice-roll');
        setDiceRolling(true);
        timers.push(window.setTimeout(() => setDiceRolling(false), 1_450));
      } else if (p.type === 'production') {
        if (Object.keys(p.payouts).length > 0) {
          soundManager.play('card-swish');
          const rolledTotal = view.lastRoll
            ? view.lastRoll[0] + view.lastRoll[1]
            : null;
          const matchingHexes = view.board.hexes.filter(
            (h) =>
              h.token === rolledTotal &&
              h.id !== view.robberHexId &&
              h.terrain !== 'desert',
          );
          setFlashingHexIds(new Set(matchingHexes.map((h) => h.id)));
          const particles: FlyingCardAnim[] = [];
          for (const hex of matchingHexes) {
            if (hex.terrain === 'desert') continue;
            const res = TERRAIN_TO_RESOURCE[hex.terrain];
            const pt = gridToPixel(hex.x, hex.y, 58);
            particles.push({
              id: `${entry.id}-${hex.id}`,
              from: pt,
              resource: res,
              seat: view.activeSeat,
            });
          }
          setFlyingCards(particles);
          timers.push(
            window.setTimeout(() => {
              setFlashingHexIds(new Set());
              setFlyingCards([]);
            }, 2_200),
          );
        }
      } else if (
        p.type === 'builtRoad' ||
        p.type === 'setupRoad' ||
        p.type === 'builtSettlement' ||
        p.type === 'setupSettlement' ||
        p.type === 'upgradedCity'
      ) {
        soundManager.play('build-thunk');
        const id =
          'edgeId' in p ? p.edgeId : 'cornerId' in p ? p.cornerId : null;
        if (id) {
          setRecentPieceIds(new Set([id]));
          timers.push(
            window.setTimeout(() => setRecentPieceIds(new Set()), 600),
          );
        }
      } else if (p.type === 'robberMoved') {
        soundManager.play('robber-thud');
      } else if (p.type === 'playedMonopoly') {
        soundManager.play('card-swish');
        if (p.totalTaken > 0) {
          const particles: FlyingCardAnim[] = Array.from({
            length: Math.min(6, p.totalTaken),
          }).map((_, i) => ({
            id: `${entry.id}-mono-${i}`,
            from: { x: (i - 2.5) * 28, y: 0 },
            resource: p.resource,
            seat: p.seat,
          }));
          setFlyingCards(particles);
          timers.push(window.setTimeout(() => setFlyingCards([]), 2_200));
        }
      } else if (
        p.type === 'tradeProposed' &&
        you.seat !== null &&
        p.toSeats.includes(you.seat)
      ) {
        soundManager.play('trade-ping');
      }
    }

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [view.log, view.lastRoll, view.board.hexes, view.robberHexId, view.activeSeat, you.seat]);

  const seatColors = useMemo(() => {
    const m = new Map<number, SeatColor>();
    for (const mem of room.members) {
      if (mem.seat !== null) m.set(mem.seat, mem.color);
    }
    return m;
  }, [room.members]);

  const seatNames = useMemo(() => {
    const m = new Map<number, string>();
    for (const mem of room.members) {
      if (mem.seat !== null) m.set(mem.seat, mem.name);
    }
    return m;
  }, [room.members]);

  const viewerSeat = you.seat;
  const viewerColor =
    viewerSeat !== null ? (seatColors.get(viewerSeat) ?? 'red') : 'red';
  const selfHand = view.self?.resources ?? null;
  const selfHandTotal = selfHand ? totalResources(selfHand) : 0;
  const selfPlayer =
    viewerSeat !== null
      ? view.players.find((p) => p.seat === viewerSeat) ?? null
      : null;

  const legalSpots = useMemo(() => extractLegalBoardSpots(legal), [legal]);

  // Automatic vs manual board placement mode
  const activeBoardMode: BoardActionMode = useMemo(() => {
    if (viewerSeat === null) return null;
    if (view.phase === 'setupSettlement' && legalSpots.settlementCorners.length > 0) {
      return 'settlement';
    }
    if (
      (view.phase === 'setupRoad' || view.phase === 'freeRoads') &&
      legalSpots.roadEdges.length > 0
    ) {
      return 'road';
    }
    if (view.phase === 'moveRobber' && legalSpots.robberHexes.length > 0) {
      return 'robber';
    }
    if (manualBuildMode === 'road' && legalSpots.roadEdges.length > 0) {
      return 'road';
    }
    if (
      manualBuildMode === 'settlement' &&
      legalSpots.settlementCorners.length > 0
    ) {
      return 'settlement';
    }
    if (manualBuildMode === 'city' && legalSpots.cityCorners.length > 0) {
      return 'city';
    }
    return null;
  }, [viewerSeat, view.phase, legalSpots, manualBuildMode]);

  // Legal action availability
  const canRoll = hasActionType(legal, 'ROLL_DICE');
  const canEndTurn = hasActionType(legal, 'END_TURN');
  const canEndPaired = hasActionType(legal, 'END_PAIRED_ACTION');
  const canEndSpecial = hasActionType(legal, 'END_SPECIAL_BUILD');
  const canBuyDev = hasActionType(legal, 'BUY_DEV_CARD');
  const canBuildRoad =
    (view.phase === 'main' ||
      view.phase === 'pairedAction' ||
      view.phase === 'specialBuild') &&
    legalSpots.roadEdges.length > 0;
  const canBuildSettlement =
    (view.phase === 'main' ||
      view.phase === 'pairedAction' ||
      view.phase === 'specialBuild') &&
    legalSpots.settlementCorners.length > 0;
  const canUpgradeCity =
    (view.phase === 'main' ||
      view.phase === 'pairedAction' ||
      view.phase === 'specialBuild') &&
    legalSpots.cityCorners.length > 0;
  const canOpenTrade =
    Boolean(legal?.canProposeTrade) || hasActionType(legal, 'BANK_TRADE');
  const canFlagSpecial = hasActionType(legal, 'FLAG_SPECIAL_BUILD');
  const canUnflagSpecial = hasActionType(legal, 'UNFLAG_SPECIAL_BUILD');

  const stealActions = getActionsOfType(legal, 'STEAL');
  const stealCandidates: StealCandidateInfo[] = useMemo(
    () =>
      stealActions.map((a) => {
        const p = view.players.find((pl) => pl.seat === a.victimSeat);
        return {
          seat: a.victimSeat,
          name: seatNames.get(a.victimSeat) ?? `Seat ${a.victimSeat + 1}`,
          color: seatColors.get(a.victimSeat) ?? 'red',
          resourceCount: p?.resourceCount ?? 0,
        };
      }),
    [stealActions, view.players, seatNames, seatColors],
  );

  // Turn alerts
  const isMyActiveTurn =
    viewerSeat !== null &&
    (view.activeSeat === viewerSeat || legal?.mustDiscard !== undefined);
  const turnBannerText =
    view.phase === 'pairedAction'
      ? 'Your build turn'
      : view.phase === 'specialBuild'
        ? 'Your Special Build'
        : 'Your turn';
  const turnAlertKey = `${view.turnNumber}-${view.phase}-${view.activeSeat}-${legal?.mustDiscard ?? 0}`;
  const { banner: turnBanner } = useTurnAlerts(
    isMyActiveTurn && !room.paused,
    turnAlertKey,
    turnBannerText,
  );

  // Viewer deadline
  const viewerDeadline =
    viewerSeat !== null
      ? deadline?.seats.find((d) => d.seat === viewerSeat) ?? null
      : null;

  // Build plain-English status pill text
  const statusText = useMemo(() => {
    const activeName =
      seatNames.get(view.activeSeat) ?? `Seat ${view.activeSeat + 1}`;
    const isMe = viewerSeat === view.activeSeat;

    if (room.paused) return 'Game paused by host';
    if (legal?.mustDiscard !== undefined && selfHand) {
      return `Discard ${legal.mustDiscard} of ${selfHandTotal}`;
    }
    if (view.phase === 'discard') {
      const waiting = Object.keys(view.pendingDiscards)
        .map((s) => seatNames.get(Number(s)) ?? `Seat ${Number(s) + 1}`)
        .join(', ');
      return `Waiting for ${waiting} to discard`;
    }
    if (
      view.currentTrade &&
      viewerSeat !== null &&
      view.currentTrade.toSeats.includes(viewerSeat) &&
      view.currentTrade.responses[viewerSeat] === 'pending'
    ) {
      const fromName =
        seatNames.get(view.currentTrade.fromSeat) ??
        `Seat ${view.currentTrade.fromSeat + 1}`;
      return `Answer ${fromName}'s trade`;
    }
    if (view.phase === 'setupSettlement') {
      return isMe
        ? 'Place your settlement'
        : `${activeName} is placing a settlement`;
    }
    if (view.phase === 'setupRoad') {
      return isMe ? 'Place your starting road' : `${activeName} is placing a road`;
    }
    if (view.phase === 'beforeRoll') {
      if (
        !isMe &&
        view.config.seats >= 5 &&
        view.config.fiveSixRule === 'paired' &&
        view.player2Seat !== null
      ) {
        const p2Name =
          seatNames.get(view.player2Seat) ?? `Seat ${view.player2Seat + 1}`;
        return `${activeName}'s turn, then ${p2Name} builds`;
      }
      return isMe ? 'Roll the dice' : `Waiting for ${activeName} to roll`;
    }
    if (view.phase === 'moveRobber') {
      return isMe ? 'Move the robber' : `${activeName} is moving the robber`;
    }
    if (view.phase === 'steal') {
      return isMe
        ? 'Choose a player to steal from'
        : `${activeName} is stealing a card`;
    }
    if (view.phase === 'freeRoads') {
      return isMe
        ? `Place free road (${view.freeRoadsRemaining} left)`
        : `${activeName} is placing free roads`;
    }
    if (view.phase === 'pairedAction') {
      return isMe
        ? 'Your build turn (Paired Players)'
        : `${activeName}'s build turn (Paired Players)`;
    }
    if (view.phase === 'specialBuild') {
      return isMe
        ? 'Your Special Build phase'
        : `${activeName}'s Special Build phase`;
    }
    if (
      !isMe &&
      view.config.seats >= 5 &&
      view.config.fiveSixRule === 'paired' &&
      view.player2Seat !== null
    ) {
      const p2Name =
        seatNames.get(view.player2Seat) ?? `Seat ${view.player2Seat + 1}`;
      return `${activeName}'s turn, then ${p2Name} builds`;
    }
    return isMe ? 'Your turn · Trade or Build' : `${activeName}'s turn`;
  }, [
    view.activeSeat,
    view.phase,
    view.pendingDiscards,
    view.currentTrade,
    view.freeRoadsRemaining,
    view.config.seats,
    view.config.fiveSixRule,
    view.player2Seat,
    viewerSeat,
    room.paused,
    legal?.mustDiscard,
    selfHand,
    selfHandTotal,
    seatNames,
  ]);

  // Action senders (always with stepId from view, never sending seat)
  const handleConfirmSpot = (spot: PendingSpotSelection) => {
    if (spot.kind === 'settlement') {
      onSendAction({
        type: 'PLACE_SETTLEMENT',
        cornerId: spot.targetId,
        stepId: view.stepId,
      });
    } else if (spot.kind === 'road') {
      onSendAction({
        type: 'PLACE_ROAD',
        edgeId: spot.targetId,
        stepId: view.stepId,
      });
    } else if (spot.kind === 'city') {
      onSendAction({
        type: 'UPGRADE_CITY',
        cornerId: spot.targetId,
        stepId: view.stepId,
      });
    } else if (spot.kind === 'robber') {
      onSendAction({
        type: 'MOVE_ROBBER',
        hexId: spot.targetId,
        stepId: view.stepId,
      });
    }
    setPendingSpot(null);
    setManualBuildMode(null);
  };

  const handleRollOrEnd = () => {
    if (actionPending) return;
    if (canRoll) {
      onSendAction({ type: 'ROLL_DICE', stepId: view.stepId });
    } else if (canEndTurn) {
      onSendAction({ type: 'END_TURN', stepId: view.stepId });
    } else if (canEndPaired) {
      onSendAction({ type: 'END_PAIRED_ACTION', stepId: view.stepId });
    } else if (canEndSpecial) {
      onSendAction({ type: 'END_SPECIAL_BUILD', stepId: view.stepId });
    }
  };

  // Global keyboard shortcuts (ignored while typing in inputs/textareas/selects)
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        setPendingSpot(null);
        setManualBuildMode(null);
        setBuyConfirmOpen(false);
        setTradeComposer(null);
        setDevSheetOpen(false);
        setDiceChartOpen(false);
        setMenuOpen(false);
        setEndConfirmOpen(false);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        if (canRoll || canEndTurn || canEndPaired || canEndSpecial) {
          e.preventDefault();
          handleRollOrEnd();
        }
      } else if (k === 't' && canOpenTrade) {
        e.preventDefault();
        setTradeComposer((cur) => (cur ? null : { mode: 'offer' }));
      } else if (k === 'b' && canBuyDev) {
        e.preventDefault();
        setBuyConfirmOpen((cur) => !cur);
      } else if (k === 'r' && canBuildRoad) {
        e.preventDefault();
        setManualBuildMode((cur) => (cur === 'road' ? null : 'road'));
        setPendingSpot(null);
      } else if (k === 's' && canBuildSettlement) {
        e.preventDefault();
        setManualBuildMode((cur) => (cur === 'settlement' ? null : 'settlement'));
        setPendingSpot(null);
      } else if (k === 'c' && canUpgradeCity) {
        e.preventDefault();
        setManualBuildMode((cur) => (cur === 'city' ? null : 'city'));
        setPendingSpot(null);
      } else if (k === 'd' && viewerSeat !== null) {
        e.preventDefault();
        setDevSheetOpen((cur) => !cur);
      } else if (k === 'f') {
        e.preventDefault();
        setFitNonce((n) => n + 1);
      } else if (k === 'm') {
        e.preventDefault();
        onToggleMute();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleOpenCounter = (offer: TradeOffer) => {
    // Pre-fill counter from responder's perspective: responder gives what offerer asked, asks what offerer gave
    setTradeComposer({
      mode: 'counter',
      counterOfferId: offer.id,
      give: { ...offer.ask },
      ask: { ...offer.give },
      askWildcard: 0,
    });
  };

  const renderCostPreview = (kind: Exclude<BuildHoverKind, null>) => {
    const cost = BUILD_COSTS[kind];
    const items = RESOURCES.filter((r) => cost[r] > 0);
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-xs font-extrabold uppercase text-slate-600">
          Cost:
        </span>
        {items.map((res) => {
          const lack = !selfHand || selfHand[res] < cost[res];
          return (
            <ResourceCard
              key={res}
              resource={res}
              manifest={manifest}
              count={cost[res]}
              size="xs"
              dimmed={lack}
              ariaLabel={`${cost[res]} ${RESOURCE_META[res].label}`}
            />
          );
        })}
      </span>
    );
  };

  const primaryTurnLabel = canRoll
    ? 'Roll'
    : canEndPaired
      ? 'End build turn'
      : canEndSpecial
        ? 'End special build'
        : 'End turn';
  const primaryTurnEnabled =
    !actionPending && (canRoll || canEndTurn || canEndPaired || canEndSpecial);

  const actionBar =
    viewerSeat !== null ? (
      <div
        data-testid="action-bar"
        className={`flex flex-wrap items-center justify-center gap-1.5 ${
          isPhone ? 'w-full px-1.5 py-1.5' : ''
        }`}
      >
        {/* Trade */}
        <button
          type="button"
          data-testid="action-trade-btn"
          disabled={!canOpenTrade || actionPending}
          onClick={() =>
            setTradeComposer((cur) => (cur ? null : { mode: 'offer' }))
          }
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2 text-xs' : 'min-h-11 px-3.5 text-xs'
          } rounded-xl border-2 font-extrabold shadow-sm ${
            tradeComposer
              ? 'border-sky-700 bg-sky-600 text-white'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-sky-50'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          Trade
        </button>

        {/* Buy Dev Card */}
        <button
          type="button"
          data-testid="action-buy-dev-btn"
          disabled={!canBuyDev || actionPending}
          onMouseEnter={() => setHoverBuild('devCard')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => setBuyConfirmOpen((o) => !o)}
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2 text-xs' : 'min-h-11 px-3 text-xs'
          } rounded-xl border-2 font-extrabold shadow-sm ${
            buyConfirmOpen
              ? 'border-purple-700 bg-purple-600 text-white'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-purple-50'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <span>Card</span>
          <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-800">
            {view.devDeckCount}
          </span>
        </button>

        {/* Road */}
        <button
          type="button"
          data-testid="action-road-btn"
          disabled={!canBuildRoad || actionPending}
          onMouseEnter={() => setHoverBuild('road')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) => (cur === 'road' ? null : 'road'));
            setPendingSpot(null);
          }}
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2 text-xs' : 'min-h-11 px-3 text-xs'
          } rounded-xl border-2 font-extrabold shadow-sm ${
            manualBuildMode === 'road'
              ? 'border-amber-600 bg-amber-400 text-slate-950'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-amber-50'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <span>Road</span>
          {selfPlayer && (
            <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-800">
              {selfPlayer.piecesLeft.roads}
            </span>
          )}
        </button>

        {/* Settlement */}
        <button
          type="button"
          data-testid="action-settlement-btn"
          disabled={!canBuildSettlement || actionPending}
          onMouseEnter={() => setHoverBuild('settlement')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) =>
              cur === 'settlement' ? null : 'settlement',
            );
            setPendingSpot(null);
          }}
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2 text-xs' : 'min-h-11 px-3 text-xs'
          } rounded-xl border-2 font-extrabold shadow-sm ${
            manualBuildMode === 'settlement'
              ? 'border-amber-600 bg-amber-400 text-slate-950'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-amber-50'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <span>{isPhone ? 'Settle' : 'Settlement'}</span>
          {selfPlayer && (
            <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-800">
              {selfPlayer.piecesLeft.settlements}
            </span>
          )}
        </button>

        {/* City */}
        <button
          type="button"
          data-testid="action-city-btn"
          disabled={!canUpgradeCity || actionPending}
          onMouseEnter={() => setHoverBuild('city')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) => (cur === 'city' ? null : 'city'));
            setPendingSpot(null);
          }}
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2 text-xs' : 'min-h-11 px-3 text-xs'
          } rounded-xl border-2 font-extrabold shadow-sm ${
            manualBuildMode === 'city'
              ? 'border-amber-600 bg-amber-400 text-slate-950'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-amber-50'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <span>City</span>
          {selfPlayer && (
            <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-800">
              {selfPlayer.piecesLeft.cities}
            </span>
          )}
        </button>

        {/* 5-6 Special Build Flag toggle */}
        {(canFlagSpecial || canUnflagSpecial) && (
          <button
            type="button"
            data-testid="action-special-build-flag-btn"
            disabled={actionPending}
            onClick={() =>
              onSendAction({
                type: canFlagSpecial
                  ? 'FLAG_SPECIAL_BUILD'
                  : 'UNFLAG_SPECIAL_BUILD',
              })
            }
            className={`${
              isPhone ? 'min-h-12 px-2.5 text-xs' : 'min-h-11 px-3 text-xs'
            } rounded-xl border-2 font-extrabold shadow-sm ${
              canUnflagSpecial
                ? 'border-rose-700 bg-rose-600 text-white'
                : 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            {canUnflagSpecial ? '⚑ Flagged' : '⚑ Build'}
          </button>
        )}

        {/* Roll / End Turn */}
        <button
          type="button"
          data-testid="action-primary-turn-btn"
          disabled={!primaryTurnEnabled}
          onClick={handleRollOrEnd}
          className={`${
            isPhone ? 'min-h-12 flex-1 px-2.5 text-xs' : 'min-h-11 px-4 text-sm'
          } rounded-xl font-extrabold shadow transition-colors ${
            canRoll
              ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300 hover:bg-amber-300'
              : primaryTurnEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'cursor-not-allowed bg-slate-200 text-slate-400'
          }`}
        >
          {primaryTurnLabel}
        </button>
      </div>
    ) : null;

  const handRow =
    viewerSeat !== null && selfHand ? (
      <div
        data-testid="player-hand"
        className="flex items-center gap-2"
        aria-label="Your resource hand"
      >
        <div className="flex items-center gap-1.5">
          {RESOURCES.map((res) => (
            <ResourceCard
              key={res}
              resource={res}
              manifest={manifest}
              count={selfHand[res]}
              size={isPhone ? 'sm' : 'md'}
              dimmed={selfHand[res] === 0}
              ariaLabel={`${RESOURCE_META[res].label}: ${selfHand[res]}`}
              onClick={
                tradeComposer && selfHand[res] > 0
                  ? () =>
                      setExternalGiveBump({
                        resource: res,
                        nonce: Date.now() + Math.random(),
                      })
                  : undefined
              }
            />
          ))}
        </div>

        {/* Hand total badge — turns red at 8+ */}
        <span
          data-testid="hand-total-badge"
          title="Total resource cards in hand (discard half on 7 if 8+)"
          className={`flex h-7 min-w-7 items-center justify-center rounded-full px-2 font-mono text-xs font-extrabold ${
            selfHandTotal >= 8
              ? 'bg-red-600 text-white ring-2 ring-red-300'
              : 'bg-slate-200 text-slate-800'
          }`}
        >
          {selfHandTotal}
        </span>

        {/* Development cards stack */}
        <div className="border-l border-slate-300 pl-2">
          <ResourceCard
            resource="dev-generic"
            manifest={manifest}
            count={view.self?.devCards.length ?? 0}
            size={isPhone ? 'sm' : 'md'}
            dimmed={(view.self?.devCards.length ?? 0) === 0}
            ariaLabel={`Open your development cards (${view.self?.devCards.length ?? 0})`}
            onClick={() => setDevSheetOpen(true)}
            className="ring-2 ring-purple-400/70"
          />
        </div>
      </div>
    ) : null;

  const rightColumnContent = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Collapsible Log & Chat */}
      <div
        className={`flex min-h-0 flex-col border-b border-slate-200 ${
          collapsedLog ? 'shrink-0' : 'flex-1'
        }`}
      >
        {isDesktop && (
          <button
            type="button"
            onClick={() => setCollapsedLog((c) => !c)}
            className="flex items-center justify-between bg-slate-100 px-3 py-1 text-[11px] font-extrabold uppercase text-slate-600 hover:bg-slate-200"
          >
            <span>Log &amp; Chat</span>
            <span>{collapsedLog ? '▸' : '▾'}</span>
          </button>
        )}
        {!collapsedLog && (
          <div className="min-h-0 flex-1">
            <LogChatPanel
              view={view}
              room={room}
              viewerSeat={viewerSeat}
              isSpectator={you.isSpectator}
              manifest={manifest}
              colorBlind={prefs.colorBlind}
              activeTab={logTab}
              unreadChat={unreadChat}
              onTabChange={setLogTab}
              onSendChat={onSendChat}
              onOpenDiceChart={() => setDiceChartOpen(true)}
              showBankInHeader={isPhone}
            />
          </div>
        )}
      </div>

      {/* Middle: Bank (hidden inside phone drawer since it sits in header) */}
      {!isPhone && (
        <div className="shrink-0 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setCollapsedBank((c) => !c)}
            className="flex w-full items-center justify-between bg-slate-100 px-3 py-1 text-[11px] font-extrabold uppercase text-slate-600 hover:bg-slate-200"
          >
            <span>Bank</span>
            <span>{collapsedBank ? '▸' : '▾'}</span>
          </button>
          {!collapsedBank && (
            <div className="p-2">
              <BankStrip view={view} manifest={manifest} />
            </div>
          )}
        </div>
      )}

      {/* Bottom: Players (desktop & tablet drawer) */}
      {!isPhone && (
        <div className="shrink-0 max-h-[42%] overflow-y-auto">
          <button
            type="button"
            onClick={() => setCollapsedPlayers((c) => !c)}
            className="sticky top-0 z-10 flex w-full items-center justify-between bg-slate-100 px-3 py-1 text-[11px] font-extrabold uppercase text-slate-600 hover:bg-slate-200"
          >
            <span>Players ({view.config.seats})</span>
            <span>{collapsedPlayers ? '▸' : '▾'}</span>
          </button>
          {!collapsedPlayers && (
            <div className="p-2">
              <PlayerRows
                view={view}
                room={room}
                you={you}
                deadline={deadline}
                clockOffsetMs={clockOffsetMs}
                colorBlind={prefs.colorBlind}
                onTogglePauseOffers={onSetPauseOffers}
                onToggleAutopilot={onSetAutopilot}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      data-testid="game-table"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#2b87c3]"
    >
      {/* Top bar */}
      <header className="z-20 flex h-11 shrink-0 items-center justify-between border-b border-slate-900/20 bg-slate-900 px-3 text-white">
        <div className="flex items-center gap-2.5">
          <span className="rounded-lg bg-sky-600 px-2 py-0.5 font-mono text-xs font-extrabold tracking-widest">
            {room.roomCode}
          </span>
          <span className="text-xs font-bold text-slate-300">
            Turn {view.turnNumber}
          </span>
          {you.isSpectator && (
            <span className="rounded bg-slate-700 px-2 py-0.5 text-[11px] font-extrabold text-amber-300">
              Spectator
            </span>
          )}
        </div>

        <div className="relative flex items-center gap-1.5">
          {(isTablet || isPhone) && (
            <button
              type="button"
              data-testid="drawer-toggle-btn"
              onClick={() => setDrawerOpen((o) => !o)}
              className="relative min-h-8 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-slate-700"
            >
              {isPhone ? 'Log' : 'Players / Log'}
              {unreadChat && (
                <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-red-500" />
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="table-menu-btn"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Room menu"
            className="min-h-8 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-slate-700"
          >
            Menu ▾
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full z-50 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-900 shadow-2xl">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-slate-100"
              >
                Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setDiceChartOpen(true);
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-slate-100"
              >
                Dice chart
              </button>
              {you.isHost && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      if (room.paused) onResume();
                      else onPause();
                    }}
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-slate-100"
                  >
                    {room.paused ? 'Resume game' : 'Pause game'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setEndConfirmOpen(true);
                    }}
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-red-700 hover:bg-red-50"
                  >
                    End game
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLeave();
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Leave table
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Full-width your-turn / paired-build banner (2 seconds) */}
      {turnBanner && (
        <div
          data-testid="turn-banner"
          className="pointer-events-none fixed inset-x-0 top-12 z-40 flex justify-center px-4"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-amber-300 bg-amber-400/95 px-5 py-2.5 text-center text-base font-black text-slate-950 shadow-2xl">
            {turnBanner}
          </div>
        </div>
      )}

      {/* Phone top player strip + one-line status */}
      {isPhone && (
        <div className="shrink-0">
          <PhonePlayerStrip
            view={view}
            room={room}
            you={you}
            deadline={deadline}
            clockOffsetMs={clockOffsetMs}
            colorBlind={prefs.colorBlind}
            onTogglePauseOffers={onSetPauseOffers}
            onToggleAutopilot={onSetAutopilot}
          />
          <div
            data-testid="status-pill"
            className="flex items-center justify-between gap-2 bg-slate-900/90 px-3 py-1.5 text-xs font-extrabold text-white"
          >
            <span className="truncate">{statusText}</span>
            {viewerDeadline && (
              <CountdownRing
                deadlineAt={viewerDeadline.deadlineAt}
                clockOffsetMs={clockOffsetMs}
                paused={deadline?.paused}
                remainingMsWhenPaused={viewerDeadline.remainingMs}
                compact
              />
            )}
          </div>
        </div>
      )}

      {/* Main body: Board + Desktop right column */}
      <div className="relative flex min-h-0 flex-1">
        {/* Board + bottom dock column */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Board canvas */}
          <div className="relative min-h-0 flex-1">
            <BoardSvg
              view={view}
              seatColors={seatColors}
              viewerColor={viewerColor}
              colorBlind={prefs.colorBlind}
              reduceMotion={prefs.reduceMotion}
              isTouch={vp.isTouch}
              isPhone={isPhone}
              manifest={manifest}
              legalSpots={legalSpots}
              activeMode={activeBoardMode}
              pendingSpot={pendingSpot}
              flashingHexIds={flashingHexIds}
              recentPieceIds={recentPieceIds}
              flyingCards={flyingCards}
              fitNonce={fitNonce}
              disabled={actionPending || room.paused}
              onSelectSpot={setPendingSpot}
              onConfirmSpot={handleConfirmSpot}
            />

            {/* Floating Active Trade Offer at top-centre */}
            {view.currentTrade && (
              <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex justify-center">
                <ActiveOfferCard
                  offer={view.currentTrade}
                  viewerSeat={viewerSeat}
                  legal={legal}
                  members={room.members}
                  manifest={manifest}
                  colorBlind={prefs.colorBlind}
                  disabled={actionPending || room.paused}
                  isPhone={isPhone}
                  onAccept={(offerId) =>
                    onSendAction({
                      type: 'RESPOND_TRADE',
                      offerId,
                      response: 'accept',
                    })
                  }
                  onDecline={(offerId) =>
                    onSendAction({
                      type: 'RESPOND_TRADE',
                      offerId,
                      response: 'decline',
                    })
                  }
                  onOpenCounter={handleOpenCounter}
                  onConfirm={(offerId, partnerSeat) =>
                    onSendAction({
                      type: 'CONFIRM_TRADE',
                      offerId,
                      partnerSeat,
                      stepId: view.stepId,
                    })
                  }
                  onCancel={(offerId) =>
                    onSendAction({
                      type: 'CANCEL_TRADE',
                      offerId,
                      stepId: view.stepId,
                    })
                  }
                />
              </div>
            )}

            {/* Floating Dice: bottom-right on laptop/tablet (clear of zoom buttons), bottom-left on phone */}
            <div
              className={`absolute bottom-3 z-10 ${
                isPhone ? 'left-3' : 'right-28'
              }`}
            >
              <DiceWidget
                lastRoll={view.lastRoll}
                canRoll={canRoll}
                rolling={diceRolling}
                disabled={actionPending || room.paused}
                reduceMotion={prefs.reduceMotion}
                compact={isPhone}
                onRoll={() =>
                  onSendAction({ type: 'ROLL_DICE', stepId: view.stepId })
                }
              />
            </div>
          </div>

          {/* Buy Development Card 1-click confirm bar */}
          {buyConfirmOpen && canBuyDev && (
            <div
              data-testid="buy-dev-confirm"
              className="z-30 flex items-center justify-center gap-3 border-t-2 border-purple-400 bg-purple-50 px-4 py-2"
            >
              <span className="text-xs font-extrabold text-purple-950">
                Buy 1 Development Card (1 Ore, 1 Wool, 1 Grain)?
              </span>
              <button
                type="button"
                data-testid="buy-dev-confirm-yes"
                disabled={actionPending}
                onClick={() => {
                  onSendAction({ type: 'BUY_DEV_CARD', stepId: view.stepId });
                  setBuyConfirmOpen(false);
                }}
                className="rounded-xl bg-purple-700 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-purple-800"
              >
                Buy Card
              </button>
              <button
                type="button"
                onClick={() => setBuyConfirmOpen(false)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Bottom Dock (Laptop/Tablet vs Phone) */}
          {isPhone ? (
            viewerSeat !== null && (
              <div className="shrink-0 border-t border-slate-300 bg-white/95 shadow-inner">
                <div className="flex justify-center overflow-x-auto px-2 pt-2 pb-1">
                  {handRow}
                </div>
                {actionBar}
              </div>
            )
          ) : (
            <div className="shrink-0 border-t border-slate-300 bg-white/95 px-3 py-2 shadow-inner">
              {/* Status pill above action bar */}
              <div className="mb-2 flex justify-center">
                <div
                  data-testid="status-pill"
                  className="inline-flex items-center gap-2.5 rounded-full border-2 border-slate-200 bg-slate-50 px-4 py-1 text-xs font-extrabold text-slate-900 shadow-sm"
                >
                  {hoverBuild ? (
                    renderCostPreview(hoverBuild)
                  ) : (
                    <span>{statusText}</span>
                  )}
                  {viewerDeadline && (
                    <CountdownRing
                      deadlineAt={viewerDeadline.deadlineAt}
                      clockOffsetMs={clockOffsetMs}
                      paused={deadline?.paused}
                      remainingMsWhenPaused={viewerDeadline.remainingMs}
                    />
                  )}
                </div>
              </div>

              {viewerSeat !== null && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {handRow}
                  {actionBar}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right column on Desktop (360px fixed) */}
        {isDesktop && (
          <aside
            aria-label="Game log, bank, and players"
            className="w-[360px] shrink-0 border-l-2 border-slate-300 bg-white"
          >
            {rightColumnContent}
          </aside>
        )}

        {/* Drawer on Tablet (300px) and Phone */}
        {(isTablet || isPhone) && drawerOpen && (
          <div className="fixed inset-y-11 right-0 z-30 flex">
            <div
              className="fixed inset-0 top-11 bg-slate-950/35"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside
              data-testid="side-drawer"
              aria-label="Log, chat, bank, and players"
              className={`relative z-10 flex h-full flex-col border-l-2 border-slate-300 bg-white shadow-2xl ${
                isPhone ? 'w-[86vw] max-w-sm' : 'w-[300px]'
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
                <span className="text-xs font-extrabold uppercase text-slate-700">
                  {isPhone ? 'Log, Chat & Bank' : 'Players, Bank & Log'}
                </span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close drawer"
                  className="rounded-lg px-2 py-0.5 text-base font-bold text-slate-500 hover:bg-slate-200"
                >
                  ×
                </button>
              </div>
              <div className="min-h-0 flex-1">{rightColumnContent}</div>
            </aside>
          </div>
        )}
      </div>

      {/* Discard sheet */}
      {legal?.mustDiscard !== undefined && selfHand && (
        <DiscardSheet
          hand={selfHand}
          mustDiscard={legal.mustDiscard}
          manifest={manifest}
          disabled={actionPending || room.paused}
          isPhone={isPhone}
          onConfirm={(cards) =>
            onSendAction({ type: 'DISCARD', cards, stepId: view.stepId })
          }
        />
      )}

      {/* Steal picker */}
      {view.phase === 'steal' && stealCandidates.length > 0 && (
        <StealPicker
          candidates={stealCandidates}
          colorBlind={prefs.colorBlind}
          disabled={actionPending || room.paused}
          isPhone={isPhone}
          onSteal={(victimSeat) =>
            onSendAction({ type: 'STEAL', victimSeat, stepId: view.stepId })
          }
        />
      )}

      {/* Trade composer */}
      {tradeComposer && viewerSeat !== null && (
        <TradeComposer
          view={view}
          legal={legal}
          members={room.members}
          manifest={manifest}
          colorBlind={prefs.colorBlind}
          disabled={actionPending || room.paused}
          isPhone={isPhone}
          initial={tradeComposer}
          externalGiveBump={externalGiveBump}
          onBankTrade={(give, receive) =>
            onSendAction({
              type: 'BANK_TRADE',
              give,
              receive,
              stepId: view.stepId,
            })
          }
          onProposeTrade={(give, ask, askWildcard, toSeats) =>
            onSendAction({
              type: 'PROPOSE_TRADE',
              give,
              ask,
              askWildcard,
              ...(toSeats ? { toSeats } : {}),
              stepId: view.stepId,
            })
          }
          onSendCounter={(offerId, give, ask) =>
            onSendAction({
              type: 'RESPOND_TRADE',
              offerId,
              response: { counter: { give, ask } },
            })
          }
          onClose={() => setTradeComposer(null)}
        />
      )}

      {/* Development cards sheet */}
      {devSheetOpen && viewerSeat !== null && (
        <DevCardsSheet
          view={view}
          legal={legal}
          manifest={manifest}
          disabled={actionPending || room.paused}
          isPhone={isPhone}
          onPlayKnight={() =>
            onSendAction({ type: 'PLAY_KNIGHT', stepId: view.stepId })
          }
          onPlayRoadBuilding={() =>
            onSendAction({ type: 'PLAY_ROAD_BUILDING', stepId: view.stepId })
          }
          onPlayYearOfPlenty={(resources) =>
            onSendAction({
              type: 'PLAY_YEAR_OF_PLENTY',
              resources,
              stepId: view.stepId,
            })
          }
          onPlayMonopoly={(resource) =>
            onSendAction({
              type: 'PLAY_MONOPOLY',
              resource,
              stepId: view.stepId,
            })
          }
          onClose={() => setDevSheetOpen(false)}
        />
      )}

      {/* Dice chart modal */}
      {diceChartOpen && (
        <DiceChartModal
          histogram={view.diceHistogram}
          onClose={() => setDiceChartOpen(false)}
        />
      )}

      {/* Host End Game confirmation */}
      {endConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm end game"
        >
          <div className="w-full max-w-sm rounded-2xl border-2 border-red-300 bg-white p-5 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              End game for everyone?
            </h2>
            <p className="mt-1 text-xs font-semibold text-slate-600">
              This moves the room to the summary screen with no winner and records no stats.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndConfirmOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEndConfirmOpen(false);
                  onEndGame();
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-700"
              >
                End game
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause overlay */}
      {room.paused && (
        <div
          data-testid="pause-overlay"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl border-2 border-amber-400 bg-white p-6 text-center shadow-2xl">
            <h2 className="text-xl font-extrabold text-slate-900">
              Game Paused
            </h2>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              All timers are frozen until the host resumes.
            </p>
            {you.isHost && (
              <button
                type="button"
                onClick={onResume}
                className="mt-4 w-full rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white shadow hover:bg-emerald-700"
              >
                Resume Game
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
