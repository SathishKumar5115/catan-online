import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILD_COSTS,
  RESOURCES,
  TERRAIN_TO_RESOURCE,
  totalResources,
  type ClientGameAction,
  type DevCardType,
  type LegalActionsResult,
  type PlayerView,
  type PublicRoomInfo,
  type Resource,
  type RoomDeadlineInfo,
  type SandboxJumpTarget,
  type SandboxStateSnapshot,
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
import { buildJoinLink } from '../lib/session.js';
import { RESOURCE_META } from '../lib/theme.js';
import {
  BOARD_HEX_SIZE,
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
import { TimerBox } from './CountdownRing.js';
import { DevCardsSheet } from './DevCardsSheet.js';
import { DiceChartModal } from './DiceChartModal.js';
import { DiceWidget } from './DiceWidget.js';
import { DiscardSheet } from './DiscardSheet.js';
import {
  IconBuildMenu,
  IconChat,
  IconCity,
  IconCross,
  IconDevCard,
  IconDice,
  IconEndTurn,
  IconFlag,
  IconFullscreen,
  IconInfo,
  IconKnight,
  IconLog,
  IconLongestRoad,
  IconRoad,
  IconRules,
  IconSettings,
  IconSettlement,
  IconTrade,
} from './Icons.js';
import { BankStrip, ChatBox, GameLogFeed } from './LogChatPanel.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { PhonePlayerStrip, PlayerRows } from './PlayerRows.js';
import { ResourceCard } from './ResourceIcon.js';
import {
  SandboxBar,
  computeFollowTargetSeat,
} from './SandboxBar.js';
import {
  SandboxDevicePreviewModal,
  SandboxToolsDrawer,
  type PreviewViewportSize,
} from './SandboxToolsDrawer.js';
import { StealPicker, type StealCandidateInfo } from './StealPicker.js';
import { TileButton } from './TileButton.js';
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
  // Sandbox-only props (unused in normal rooms)
  sandboxState?: SandboxStateSnapshot | null;
  onSandboxSetSeat?: (seat: number) => void;
  onSandboxSetSeeAll?: (enabled: boolean) => void;
  onSandboxGrant?: (
    seat: number,
    resource: Resource,
    delta: number,
    bypassBank: boolean,
  ) => void;
  onSandboxGiveDevCard?: (
    seat: number,
    cardType: DevCardType,
    bypassBank: boolean,
  ) => void;
  onSandboxSetNextRoll?: (dice: readonly [number, number] | null) => void;
  onSandboxMoveRobber?: (hexId: string) => void;
  onSandboxJumpTo?: (target: SandboxJumpTarget) => void;
  onSandboxReset?: (sameBoard: boolean) => void;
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
  sandboxState = null,
  onSandboxSetSeat,
  onSandboxSetSeeAll,
  onSandboxGrant,
  onSandboxGiveDevCard,
  onSandboxSetNextRoll,
  onSandboxMoveRobber,
  onSandboxJumpTo,
  onSandboxReset,
}: GameTableProps) {
  const vp = useViewport();
  const isPhone = vp.mode === 'phone';
  const isTablet = vp.mode === 'tablet';
  const isTabletPortrait = isTablet && !vp.isLandscape;
  const isLaptopLayout = vp.mode === 'desktop' || (isTablet && vp.isLandscape);
  const [boardLeftGap, setBoardLeftGap] = useState<number>(480);

  const isSandboxOwner = Boolean(room.isSandbox && you.isSandboxOwner);
  const isPreviewFrame = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('preview') === '1';
    } catch {
      return false;
    }
  }, []);
  const [followAction, setFollowAction] = useState(true);
  const [seeAllHands, setSeeAllHands] = useState(false);
  const [sandboxToolsOpen, setSandboxToolsOpen] = useState(false);
  const [previewSize, setPreviewSize] = useState<PreviewViewportSize | null>(
    null,
  );

  // Follow the action (sandbox only): switch automatically when stepId or trade responses advance
  const followTriggerKey = isSandboxOwner
    ? `${view.stepId}|${view.phase}|${view.activeSeat}|${Object.keys(view.pendingDiscards).join(',')}|${view.currentTrade ? `${view.currentTrade.id}:${JSON.stringify(view.currentTrade.responses)}` : ''}`
    : '';
  const currentSeatRef = useRef<number | null>(you.seat);
  currentSeatRef.current = you.seat;

  useEffect(() => {
    if (!isSandboxOwner || !followAction || !onSandboxSetSeat) return;
    const nextSeat = computeFollowTargetSeat(view, currentSeatRef.current);
    if (nextSeat !== null && nextSeat !== currentSeatRef.current) {
      onSandboxSetSeat(nextSeat);
    }
    // Intentionally keyed on followAction + followTriggerKey so manual seat clicks aren't overridden
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSandboxOwner, followAction, followTriggerKey]);

  useWakeLock(room.stage === 'IN_PROGRESS');

  const [manualBuildMode, setManualBuildMode] = useState<
    'road' | 'settlement' | 'city' | null
  >(null);
  const [phoneBuildMenuOpen, setPhoneBuildMenuOpen] = useState(false);
  const [pendingSpot, setPendingSpot] = useState<PendingSpotSelection | null>(
    null,
  );
  const [hoverBuild, setHoverBuild] = useState<BuildHoverKind>(null);
  const [devSheetOpen, setDevSheetOpen] = useState(false);
  const [tradeComposer, setTradeComposer] =
    useState<TradeComposerInitial | null>(null);
  const [externalGiveBump, setExternalGiveBump] = useState<{
    resource: Resource;
    nonce: number;
  } | null>(null);
  const [diceChartOpen, setDiceChartOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);

  // Tablet portrait drawer & Phone bottom sheets
  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(false);
  const [phoneSheet, setPhoneSheet] = useState<'log' | 'chat' | null>(null);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [lastReadChatId, setLastReadChatId] = useState<number>(
    () => room.chat.at(-1)?.id ?? 0,
  );

  // Animations state
  const [diceRolling, setDiceRolling] = useState(false);
  const [flashingHexIds, setFlashingHexIds] = useState<Set<string>>(new Set());
  const [recentPieceIds, setRecentPieceIds] = useState<Set<string>>(new Set());
  const [flyingCards, setFlyingCards] = useState<FlyingCardAnim[]>([]);
  const lastLogIdRef = useRef<number>(view.log.at(-1)?.id ?? 0);

  useEffect(() => {
    if (!isTabletPortrait) {
      setTabletDrawerOpen(false);
    }
  }, [isTabletPortrait]);

  // Clear pending selection on stepId change or rejection
  useEffect(() => {
    setPendingSpot(null);
    setManualBuildMode(null);
    setPhoneBuildMenuOpen(false);
  }, [view.stepId, rejectionNonce]);

  const latestChatId = room.chat.at(-1)?.id ?? 0;
  useEffect(() => {
    if ((isPhone && phoneSheet === 'chat') || (!isPhone && chatExpanded)) {
      setLastReadChatId(latestChatId);
    }
  }, [isPhone, phoneSheet, chatExpanded, latestChatId]);
  const unreadChat = latestChatId > lastReadChatId;

  // Watch new log entries for SFX + bounded animations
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
            const pt = gridToPixel(hex.x, hex.y, BOARD_HEX_SIZE);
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
  }, [
    view.log,
    view.lastRoll,
    view.board.hexes,
    view.robberHexId,
    view.activeSeat,
    you.seat,
  ]);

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

  const activeBoardMode: BoardActionMode = useMemo(() => {
    if (viewerSeat === null) return null;
    if (
      view.phase === 'setupSettlement' &&
      legalSpots.settlementCorners.length > 0
    ) {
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

  const activeDeadline =
    (viewerSeat !== null
      ? deadline?.seats.find((d) => d.seat === viewerSeat)
      : null) ??
    deadline?.seats[0] ??
    null;

  const statusActorSeat = useMemo(() => {
    if (view.phase === 'discard') {
      if (legal?.mustDiscard !== undefined && viewerSeat !== null) {
        return viewerSeat;
      }
      const pendingSeats = Object.keys(view.pendingDiscards)
        .map(Number)
        .sort((a, b) => a - b);
      if (pendingSeats.length > 0) return pendingSeats[0]!;
    }
    return view.activeSeat;
  }, [view.phase, view.pendingDiscards, view.activeSeat, legal?.mustDiscard, viewerSeat]);

  const statusActorColor = seatColors.get(statusActorSeat) ?? 'red';

  const statusText = useMemo(() => {
    const activeName =
      seatNames.get(view.activeSeat) ?? `Seat ${view.activeSeat + 1}`;
    const isMe = viewerSeat === view.activeSeat;

    if (room.paused) return 'Game paused';
    if (legal?.mustDiscard !== undefined && selfHand && viewerSeat !== null) {
      const myName = seatNames.get(viewerSeat) ?? `Seat ${viewerSeat + 1}`;
      return `${myName}: Discard ${legal.mustDiscard} cards`;
    }
    if (view.phase === 'discard') {
      const pendingSeats = Object.keys(view.pendingDiscards)
        .map(Number)
        .sort((a, b) => a - b);
      if (pendingSeats.length > 0) {
        const firstSeat = pendingSeats[0]!;
        const firstName =
          seatNames.get(firstSeat) ?? `Seat ${firstSeat + 1}`;
        const count = view.pendingDiscards[firstSeat]!;
        return pendingSeats.length === 1
          ? `${firstName}: Discard ${count} cards`
          : `${firstName}: Discard ${count} cards (+${pendingSeats.length - 1} more)`;
      }
      return 'Discarding cards';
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
      return isMe ? 'Place settlement' : `${activeName} placing settlement`;
    }
    if (view.phase === 'setupRoad') {
      return isMe ? 'Place road' : `${activeName} placing road`;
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
        return `${activeName}'s turn, then ${p2Name}`;
      }
      return isMe ? 'Roll dice' : `${activeName} rolling`;
    }
    if (view.phase === 'moveRobber') {
      return isMe ? 'Place robber' : `${activeName} moving robber`;
    }
    if (view.phase === 'steal') {
      return isMe ? 'Choose steal target' : `${activeName} stealing`;
    }
    if (view.phase === 'freeRoads') {
      return isMe
        ? `Place free road (${view.freeRoadsRemaining} left)`
        : `${activeName} placing free roads`;
    }
    if (view.phase === 'pairedAction') {
      return isMe ? 'Your build turn' : `${activeName} building (P2)`;
    }
    if (view.phase === 'specialBuild') {
      return isMe ? 'Special build' : `${activeName} special build`;
    }
    return isMe ? 'Trade or build' : `${activeName}'s turn`;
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

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen();
      } else {
        void document.exitFullscreen();
      }
    } catch {
      // Fullscreen unsupported
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(buildJoinLink(room.roomCode));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  // Keyboard shortcuts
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
        setTradeComposer(null);
        setDevSheetOpen(false);
        setDiceChartOpen(false);
        setRulesOpen(false);
        setInfoOpen(false);
        setEndConfirmOpen(false);
        setPhoneBuildMenuOpen(false);
        setPhoneSheet(null);
        setTabletDrawerOpen(false);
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
      } else if (k === 'b' && canBuyDev && !actionPending) {
        e.preventDefault();
        onSendAction({ type: 'BUY_DEV_CARD', stepId: view.stepId });
      } else if (k === 'r' && canBuildRoad) {
        e.preventDefault();
        setManualBuildMode((cur) => (cur === 'road' ? null : 'road'));
        setPendingSpot(null);
      } else if (k === 's' && canBuildSettlement) {
        e.preventDefault();
        setManualBuildMode((cur) =>
          cur === 'settlement' ? null : 'settlement',
        );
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
        <span className="font-display text-xs font-extrabold uppercase text-slate-700">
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
    ? 'Roll dice'
    : canEndPaired
      ? 'End build turn'
      : canEndSpecial
        ? 'End special build'
        : 'End turn';
  const primaryTurnEnabled =
    !actionPending && (canRoll || canEndTurn || canEndPaired || canEndSpecial);

  // Hand cards (resources at 0 are hidden per Section 5!)
  const heldResources = selfHand
    ? RESOURCES.filter((r) => selfHand[r] > 0)
    : [];

  const handBar =
    viewerSeat !== null && selfHand ? (
      <div
        data-testid="player-hand"
        className={
          isPhone
            ? 'flex w-full items-center justify-between gap-2 bg-[#0F4C85] px-2.5 py-1.5 shadow-inner'
            : isTabletPortrait
              ? 'parchment-panel flex min-h-[72px] w-full items-center justify-between gap-2 px-2 py-1'
              : 'parchment-panel flex min-h-[82px] w-[420px] max-w-[44vw] items-center justify-between gap-2 px-2.5 py-1.5'
        }
        aria-label="Your hand"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {heldResources.length === 0 ? (
            <span
              className={`font-display px-2 text-xs font-bold ${
                isPhone ? 'text-sky-200' : 'text-slate-500'
              }`}
            >
              No resource cards
            </span>
          ) : (
            heldResources.map((res) => (
              <ResourceCard
                key={res}
                resource={res}
                manifest={manifest}
                count={selfHand[res]}
                size={isPhone ? 'phone' : 'hand'}
                ariaLabel={`${RESOURCE_META[res].label}: ${selfHand[res]}`}
                onClick={
                  tradeComposer
                    ? () =>
                        setExternalGiveBump({
                          resource: res,
                          nonce: Date.now() + Math.random(),
                        })
                    : undefined
                }
              />
            ))
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-l border-[#C9BD9C]/70 pl-2">
          <span
            data-testid="hand-total-badge"
            title="Total resource cards in hand (8+ discards on 7)"
            className={`font-display flex h-7 min-w-7 items-center justify-center rounded-[5px] px-1.5 text-xs font-extrabold ${
              selfHandTotal >= 8
                ? 'bg-[#C62828] text-white'
                : isPhone
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-[#1E3A8A] text-white'
            }`}
          >
            {selfHandTotal}
          </span>
          <ResourceCard
            resource="dev-generic"
            manifest={manifest}
            count={view.self?.devCards.length ?? 0}
            size={isPhone ? 'phone' : 'hand'}
            dimmed={(view.self?.devCards.length ?? 0) === 0}
            ariaLabel={`Open your development cards (${view.self?.devCards.length ?? 0})`}
            onClick={() => setDevSheetOpen(true)}
          />
        </div>
      </div>
    ) : null;

  // Right column content (320px on laptop & tablet landscape):
  // Player rows stay unclipped and visible (5*64 + 84 = 404px); log shrinks first (min 4 lines)
  const rightColumn = (
    <div className="flex h-full min-h-0 flex-col gap-1 bg-[#1E62A8] p-1.5">
      {/* Top: Game Log shrinks first while keeping >= 4 lines */}
      <div className="min-h-[104px] flex-1">
        <GameLogFeed
          view={view}
          room={room}
          viewerSeat={viewerSeat}
          manifest={manifest}
          colorBlind={prefs.colorBlind}
          onOpenDiceChart={() => setDiceChartOpen(true)}
        />
      </div>

      {/* Collapsible Chat header */}
      <div className="shrink-0">
        <ChatBox
          room={room}
          isSpectator={you.isSpectator}
          colorBlind={prefs.colorBlind}
          onSendChat={onSendChat}
          collapsible
          defaultOpen={false}
          unread={unreadChat}
          onToggleOpen={setChatExpanded}
        />
      </div>

      {/* Bank row */}
      <div className="shrink-0">
        <BankStrip view={view} manifest={manifest} />
      </div>

      {/* Players: 64px stone rows for opponents, 84px parchment panel for self */}
      <div
        className={
          isSandboxOwner && seeAllHands
            ? 'max-h-[68%] shrink-0 overflow-y-auto pr-0.5'
            : 'shrink-0'
        }
      >
        <PlayerRows
          view={view}
          room={room}
          you={you}
          deadline={deadline}
          clockOffsetMs={clockOffsetMs}
          manifest={manifest}
          colorBlind={prefs.colorBlind}
          sandboxState={isSandboxOwner && seeAllHands ? sandboxState : null}
          onTogglePauseOffers={onSetPauseOffers}
          onToggleAutopilot={onSetAutopilot}
        />
      </div>
    </div>
  );

  // Desktop/Tablet Action Bar (square tile buttons; 1-click Buy Dev Card)
  const actionTileSize = isTabletPortrait ? 'md' : 'lg';
  const desktopActionTiles =
    viewerSeat !== null ? (
      <div data-testid="action-bar" className="flex items-center gap-1.5">
        <TileButton
          testId="action-trade-btn"
          size={actionTileSize}
          label={tradeComposer ? 'Close trade' : 'Trade'}
          active={Boolean(tradeComposer)}
          disabled={!canOpenTrade && !tradeComposer ? true : actionPending}
          icon={
            tradeComposer ? <IconCross size={24} /> : <IconTrade size={26} />
          }
          onClick={() =>
            setTradeComposer((cur) => (cur ? null : { mode: 'offer' }))
          }
        />
        <TileButton
          testId="action-buy-dev-btn"
          size={actionTileSize}
          label="Buy development card (1 Ore, 1 Wool, 1 Grain)"
          badge={view.devDeckCount}
          disabled={!canBuyDev || actionPending}
          icon={<IconDevCard size={26} />}
          onMouseEnter={() => setHoverBuild('devCard')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            if (canBuyDev && !actionPending) {
              onSendAction({ type: 'BUY_DEV_CARD', stepId: view.stepId });
            }
          }}
        />
        <TileButton
          testId="action-road-btn"
          size={actionTileSize}
          label="Road"
          badge={selfPlayer?.piecesLeft.roads}
          active={manualBuildMode === 'road'}
          disabled={!canBuildRoad || actionPending}
          icon={<IconRoad size={26} />}
          onMouseEnter={() => setHoverBuild('road')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) => (cur === 'road' ? null : 'road'));
            setPendingSpot(null);
          }}
        />
        <TileButton
          testId="action-settlement-btn"
          size={actionTileSize}
          label="Settlement"
          badge={selfPlayer?.piecesLeft.settlements}
          active={manualBuildMode === 'settlement'}
          disabled={!canBuildSettlement || actionPending}
          icon={<IconSettlement size={26} />}
          onMouseEnter={() => setHoverBuild('settlement')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) =>
              cur === 'settlement' ? null : 'settlement',
            );
            setPendingSpot(null);
          }}
        />
        <TileButton
          testId="action-city-btn"
          size={actionTileSize}
          label="City"
          badge={selfPlayer?.piecesLeft.cities}
          active={manualBuildMode === 'city'}
          disabled={!canUpgradeCity || actionPending}
          icon={<IconCity size={26} />}
          onMouseEnter={() => setHoverBuild('city')}
          onMouseLeave={() => setHoverBuild(null)}
          onClick={() => {
            setManualBuildMode((cur) => (cur === 'city' ? null : 'city'));
            setPendingSpot(null);
          }}
        />
        {(canFlagSpecial || canUnflagSpecial) && (
          <TileButton
            testId="action-special-build-flag-btn"
            size={actionTileSize}
            tone={canUnflagSpecial ? 'red' : 'amber'}
            active={canUnflagSpecial}
            label={
              canUnflagSpecial
                ? 'Flagged for Special Build (click to cancel)'
                : 'Flag for Special Build'
            }
            disabled={actionPending}
            icon={<IconFlag size={24} />}
            onClick={() =>
              onSendAction({
                type: canFlagSpecial
                  ? 'FLAG_SPECIAL_BUILD'
                  : 'UNFLAG_SPECIAL_BUILD',
              })
            }
          />
        )}
        <TileButton
          testId="action-primary-turn-btn"
          size={actionTileSize}
          tone={canRoll ? 'amber' : primaryTurnEnabled ? 'green' : 'default'}
          label={primaryTurnLabel}
          disabled={!primaryTurnEnabled}
          icon={canRoll ? <IconDice size={28} /> : <IconEndTurn size={26} />}
          onClick={handleRollOrEnd}
        />
      </div>
    ) : null;

  const boardSlideRightPx =
    tradeComposer && isLaptopLayout && boardLeftGap < 420
      ? Math.min(220, Math.max(0, Math.round(412 - boardLeftGap)))
      : 0;

  const lrHolder =
    view.longestRoad.holder !== null
      ? seatColors.get(view.longestRoad.holder) ?? null
      : null;
  const laHolder =
    view.largestArmy.holder !== null
      ? seatColors.get(view.largestArmy.holder) ?? null
      : null;

  return (
    <div
      data-testid="game-table"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#1E62A8]"
    >
      {/* Sandbox-only slim seat switcher bar at the very top (never overlaps board; 1 line on phone) */}
      {isSandboxOwner && onSandboxSetSeat && onSandboxSetSeeAll && (
        <SandboxBar
          view={view}
          room={room}
          you={you}
          colorBlind={prefs.colorBlind}
          followAction={followAction}
          seeAllHands={seeAllHands}
          toolsOpen={sandboxToolsOpen}
          isPreviewFrame={isPreviewFrame}
          isCompact={isPhone}
          onSelectSeat={onSandboxSetSeat}
          onToggleFollow={setFollowAction}
          onToggleSeeAll={(next) => {
            setSeeAllHands(next);
            onSandboxSetSeeAll(next);
          }}
          onToggleTools={() => setSandboxToolsOpen((o) => !o)}
        />
      )}

      {/* Full-width your-turn / paired-build banner (2 seconds, docked top-centre non-blocking) */}
      {turnBanner && (
        <div
          data-testid="turn-banner"
          className={`pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 ${
            isSandboxOwner ? 'top-12' : 'top-3'
          }`}
        >
          <div className="parchment-panel font-display border-2 border-[#FFD54A] px-6 py-1.5 text-center text-base font-extrabold text-slate-900 shadow-2xl">
            {turnBanner}
          </div>
        </div>
      )}

      {/* ==================== PHONE LAYOUT (<768px, Section 11) ==================== */}
      {isPhone ? (
        <div className="flex min-h-0 flex-1 flex-col bg-[#1E62A8]">
          {/* Phone Top bar: Settings + Info on left, compact Bank in middle, LR/LA icons on right */}
          <div className="flex shrink-0 items-center justify-between gap-1.5 bg-[#0F4C85] px-1.5 py-1">
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="phone-settings-btn"
                onClick={onOpenSettings}
                aria-label="Settings"
                className="round-icon-btn h-8 w-8"
              >
                <IconSettings size={16} />
              </button>
              <button
                type="button"
                data-testid="table-menu-btn"
                onClick={() => setInfoOpen(true)}
                aria-label="Room info and controls"
                className="round-icon-btn h-8 w-8"
              >
                <IconInfo size={16} />
              </button>
            </div>

            <div className="min-w-0 flex-1 overflow-x-auto">
              <BankStrip view={view} manifest={manifest} compact />
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <span
                title="Longest Road holder"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/60"
                style={{
                  backgroundColor: lrHolder ? undefined : 'rgba(255,255,255,0.15)',
                }}
              >
                {lrHolder ? (
                  <PlayerAvatar color={lrHolder} colorBlind={prefs.colorBlind} size={22} />
                ) : (
                  <IconLongestRoad size={14} className="text-sky-200" />
                )}
              </span>
              <span
                title="Largest Army holder"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/60"
                style={{
                  backgroundColor: laHolder ? undefined : 'rgba(255,255,255,0.15)',
                }}
              >
                {laHolder ? (
                  <PlayerAvatar color={laHolder} colorBlind={prefs.colorBlind} size={22} />
                ) : (
                  <IconKnight size={14} className="text-sky-200" />
                )}
              </span>
            </div>
          </div>

          {/* Phone Player strip */}
          <div className="shrink-0 bg-[#125696]">
            <PhonePlayerStrip
              view={view}
              room={room}
              you={you}
              manifest={manifest}
              colorBlind={prefs.colorBlind}
            />
          </div>

          {/* Blue status tile under player strip with step + mm:ss timer */}
          <div
            data-testid="status-pill"
            className="mx-1.5 mt-0.5 flex shrink-0 items-center justify-between gap-2 rounded-[6px] border border-sky-300/60 bg-[#1D63B8] px-2.5 py-1 text-white shadow"
          >
            <div className="flex min-w-0 items-center gap-2">
              <PlayerAvatar
                color={statusActorColor}
                colorBlind={prefs.colorBlind}
                size={22}
              />
              <span className="font-display truncate text-xs font-extrabold">
                {statusText}
              </span>
            </div>
            {activeDeadline && (
              <TimerBox
                deadlineAt={activeDeadline.deadlineAt}
                clockOffsetMs={clockOffsetMs}
                paused={deadline?.paused}
                remainingMsWhenPaused={activeDeadline.remainingMs}
                compact
              />
            )}
          </div>

          {/* Compact trade offer strip UNDER the status strip — never over the board */}
          {view.currentTrade && (
            <div className="mx-2 mt-1 shrink-0">
              <ActiveOfferCard
                offer={view.currentTrade}
                viewerSeat={viewerSeat}
                legal={legal}
                members={room.members}
                manifest={manifest}
                colorBlind={prefs.colorBlind}
                disabled={actionPending || room.paused}
                isPhone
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

          {/* Middle: Full-width board + floating dice & Log/Chat + Build/Action buttons */}
          <div className="relative min-h-0 flex-1">
            <BoardSvg
              view={view}
              seatColors={seatColors}
              viewerColor={viewerColor}
              colorBlind={prefs.colorBlind}
              reduceMotion={prefs.reduceMotion}
              isTouch={vp.isTouch}
              isPhone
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

            {/* Floating dice (top-left of phone board area when active or compact) */}
            <div className="absolute right-2 top-2 z-10">
              <DiceWidget
                lastRoll={view.lastRoll}
                canRoll={canRoll}
                rolling={diceRolling}
                disabled={actionPending || room.paused}
                reduceMotion={prefs.reduceMotion}
                size={40}
                onRoll={() =>
                  onSendAction({ type: 'ROLL_DICE', stepId: view.stepId })
                }
              />
            </div>

            {/* Phone Bottom-left: round Log & Chat buttons */}
            <div className="absolute bottom-2 left-2 z-20 flex items-center gap-2">
              <button
                type="button"
                data-testid="drawer-toggle-btn"
                onClick={() =>
                  setPhoneSheet((cur) => (cur === 'log' ? null : 'log'))
                }
                aria-label="Open game log"
                className="round-icon-btn h-11 w-11"
              >
                <IconLog size={20} />
              </button>
              <button
                type="button"
                data-testid="phone-chat-btn"
                onClick={() =>
                  setPhoneSheet((cur) => (cur === 'chat' ? null : 'chat'))
                }
                aria-label="Open chat"
                className="round-icon-btn relative h-11 w-11"
              >
                <IconChat size={20} />
                {unreadChat && (
                  <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border border-white bg-[#DC2626]" />
                )}
              </button>
            </div>

            {/* Phone Bottom-right: Build submenu + Trade / Build / Dev / Roll-End tiles */}
            {viewerSeat !== null && (
              <div
                data-testid="action-bar"
                className="absolute bottom-2 right-2 z-20 flex flex-col items-end gap-1.5"
              >
                {phoneBuildMenuOpen && (
                  <div className="flex items-center gap-1.5">
                    <TileButton
                      testId="action-road-btn"
                      size="md"
                      label="Road"
                      badge={selfPlayer?.piecesLeft.roads}
                      active={manualBuildMode === 'road'}
                      disabled={!canBuildRoad || actionPending}
                      icon={<IconRoad size={24} />}
                      onClick={() => {
                        setManualBuildMode((c) => (c === 'road' ? null : 'road'));
                        setPhoneBuildMenuOpen(false);
                      }}
                    />
                    <TileButton
                      testId="action-settlement-btn"
                      size="md"
                      label="Settlement"
                      badge={selfPlayer?.piecesLeft.settlements}
                      active={manualBuildMode === 'settlement'}
                      disabled={!canBuildSettlement || actionPending}
                      icon={<IconSettlement size={24} />}
                      onClick={() => {
                        setManualBuildMode((c) =>
                          c === 'settlement' ? null : 'settlement',
                        );
                        setPhoneBuildMenuOpen(false);
                      }}
                    />
                    <TileButton
                      testId="action-city-btn"
                      size="md"
                      label="City"
                      badge={selfPlayer?.piecesLeft.cities}
                      active={manualBuildMode === 'city'}
                      disabled={!canUpgradeCity || actionPending}
                      icon={<IconCity size={24} />}
                      onClick={() => {
                        setManualBuildMode((c) => (c === 'city' ? null : 'city'));
                        setPhoneBuildMenuOpen(false);
                      }}
                    />
                    <TileButton
                      testId="action-buy-dev-btn"
                      size="md"
                      label="Buy development card"
                      badge={view.devDeckCount}
                      disabled={!canBuyDev || actionPending}
                      icon={<IconDevCard size={24} />}
                      onClick={() => {
                        if (canBuyDev && !actionPending) {
                          onSendAction({
                            type: 'BUY_DEV_CARD',
                            stepId: view.stepId,
                          });
                        }
                        setPhoneBuildMenuOpen(false);
                      }}
                    />
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <TileButton
                    testId="action-trade-btn"
                    size="md"
                    label={tradeComposer ? 'Close trade' : 'Trade'}
                    active={Boolean(tradeComposer)}
                    disabled={
                      !canOpenTrade && !tradeComposer ? true : actionPending
                    }
                    icon={
                      tradeComposer ? (
                        <IconCross size={24} />
                      ) : (
                        <IconTrade size={24} />
                      )
                    }
                    onClick={() =>
                      setTradeComposer((cur) => (cur ? null : { mode: 'offer' }))
                    }
                  />
                  <TileButton
                    testId="phone-build-menu-btn"
                    size="md"
                    label="Build options"
                    active={phoneBuildMenuOpen || manualBuildMode !== null}
                    disabled={
                      !canBuildRoad &&
                      !canBuildSettlement &&
                      !canUpgradeCity &&
                      !canBuyDev
                    }
                    icon={<IconBuildMenu size={24} />}
                    onClick={() => setPhoneBuildMenuOpen((o) => !o)}
                  />
                  {(canFlagSpecial || canUnflagSpecial) && (
                    <TileButton
                      testId="action-special-build-flag-btn"
                      size="md"
                      tone={canUnflagSpecial ? 'red' : 'amber'}
                      active={canUnflagSpecial}
                      label={
                        canUnflagSpecial
                          ? 'Flagged for Special Build'
                          : 'Flag for Special Build'
                      }
                      disabled={actionPending}
                      icon={<IconFlag size={22} />}
                      onClick={() =>
                        onSendAction({
                          type: canFlagSpecial
                            ? 'FLAG_SPECIAL_BUILD'
                            : 'UNFLAG_SPECIAL_BUILD',
                        })
                      }
                    />
                  )}
                  <TileButton
                    testId="action-primary-turn-btn"
                    size="md"
                    tone={
                      canRoll
                        ? 'amber'
                        : primaryTurnEnabled
                          ? 'green'
                          : 'default'
                    }
                    label={primaryTurnLabel}
                    disabled={!primaryTurnEnabled}
                    icon={
                      canRoll ? (
                        <IconDice size={26} />
                      ) : (
                        <IconEndTurn size={24} />
                      )
                    }
                    onClick={handleRollOrEnd}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Phone Bottom bar: full-width hand */}
          <div className="shrink-0">{handBar}</div>

          {/* Phone Log / Chat bottom sheet */}
          {phoneSheet && (
            <div className="fixed inset-0 z-40 flex items-end bg-slate-950/45">
              <div
                data-testid="side-drawer"
                className="parchment-panel flex h-[65vh] w-full flex-col rounded-t-2xl p-2 shadow-2xl"
              >
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <span className="font-display text-sm font-extrabold uppercase text-slate-900">
                    {phoneSheet === 'log' ? 'Game Log' : 'Room Chat'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPhoneSheet(null)}
                    aria-label="Close drawer"
                    className="flex h-8 w-8 items-center justify-center rounded bg-black/10 text-slate-800"
                  >
                    <IconCross size={16} />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  {phoneSheet === 'log' ? (
                    <GameLogFeed
                      view={view}
                      room={room}
                      viewerSeat={viewerSeat}
                      manifest={manifest}
                      colorBlind={prefs.colorBlind}
                      onOpenDiceChart={() => setDiceChartOpen(true)}
                    />
                  ) : (
                    <ChatBox
                      room={room}
                      isSpectator={you.isSpectator}
                      colorBlind={prefs.colorBlind}
                      onSendChat={onSendChat}
                      collapsible={false}
                      defaultOpen
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : isTabletPortrait ? (
        /* ==================== TABLET PORTRAIT LAYOUT (768x1024, Section 10) ==================== */
        <div className="relative flex min-h-0 w-full flex-1 flex-col bg-[#1E62A8]">
          {/* Top bar: Settings/Rules/Info + Bank Strip + Labeled "Log & chat" drawer button */}
          <div className="flex shrink-0 items-center justify-between gap-2 bg-[#0F4C85] px-2.5 py-1.5">
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="board-settings-btn"
                title="Settings"
                aria-label="Settings"
                onClick={onOpenSettings}
                className="round-icon-btn h-9 w-9"
              >
                <IconSettings size={18} />
              </button>
              <button
                type="button"
                data-testid="board-rules-btn"
                title="Catan rules"
                aria-label="Rules"
                onClick={() => setRulesOpen(true)}
                className="round-icon-btn h-9 w-9"
              >
                <IconRules size={18} />
              </button>
              <button
                type="button"
                data-testid="table-menu-btn"
                title="Room info and host controls"
                aria-label="Room info"
                onClick={() => setInfoOpen(true)}
                className="round-icon-btn h-9 w-9"
              >
                <IconInfo size={18} />
              </button>
            </div>

            <div className="min-w-0 flex-1 max-w-[380px]">
              <BankStrip view={view} manifest={manifest} compact />
            </div>

            <button
              type="button"
              data-testid="drawer-toggle-btn"
              onClick={() => setTabletDrawerOpen((o) => !o)}
              className="parchment-panel font-display relative inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-xs font-extrabold text-slate-900 hover:brightness-105"
            >
              <IconLog size={16} />
              <span>Log &amp; chat</span>
              {unreadChat && (
                <span
                  data-testid="unread-chat-badge"
                  className="ml-0.5 inline-block h-2.5 w-2.5 rounded-full bg-[#DC2626]"
                />
              )}
            </button>
          </div>

          {/* 30% larger player chips visible at top with no scrolling */}
          <div className="shrink-0 bg-[#145391] px-1 py-0.5">
            <PhonePlayerStrip
              view={view}
              room={room}
              you={you}
              manifest={manifest}
              colorBlind={prefs.colorBlind}
              large
            />
          </div>

          {/* Middle: Full-width board + trade offer + dice + trade composer + floating status pill */}
          <div className="relative min-h-0 flex-1">
            <BoardSvg
              view={view}
              seatColors={seatColors}
              viewerColor={viewerColor}
              colorBlind={prefs.colorBlind}
              reduceMotion={prefs.reduceMotion}
              isTouch={vp.isTouch}
              isPhone={false}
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

            {view.currentTrade && (
              <div className="pointer-events-none absolute right-2 top-2 z-20 flex flex-col items-end gap-2">
                <ActiveOfferCard
                  offer={view.currentTrade}
                  viewerSeat={viewerSeat}
                  legal={legal}
                  members={room.members}
                  manifest={manifest}
                  colorBlind={prefs.colorBlind}
                  disabled={actionPending || room.paused}
                  isPhone={false}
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

            <div className="absolute bottom-3 right-3 z-10">
              <DiceWidget
                lastRoll={view.lastRoll}
                canRoll={canRoll}
                rolling={diceRolling}
                disabled={actionPending || room.paused}
                reduceMotion={prefs.reduceMotion}
                size={52}
                onRoll={() =>
                  onSendAction({ type: 'ROLL_DICE', stepId: view.stepId })
                }
              />
            </div>

            {tradeComposer && viewerSeat !== null && (
              <TradeComposer
                view={view}
                legal={legal}
                members={room.members}
                manifest={manifest}
                colorBlind={prefs.colorBlind}
                disabled={actionPending || room.paused}
                isPhone={false}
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

            {/* Floating status / cost pill over bottom bar (never resizes board) */}
            <div className="pointer-events-none absolute inset-x-0 bottom-2 z-20 flex items-center justify-center gap-2">
              <div
                data-testid="status-pill"
                className="parchment-panel pointer-events-auto flex min-h-[34px] items-center gap-2 px-3 py-1 shadow-lg"
              >
                <PlayerAvatar
                  color={statusActorColor}
                  colorBlind={prefs.colorBlind}
                  size={24}
                />
                {hoverBuild ? (
                  renderCostPreview(hoverBuild)
                ) : (
                  <span className="font-display text-xs font-extrabold text-slate-900">
                    {statusText}
                  </span>
                )}
              </div>
              {activeDeadline && (
                <TimerBox
                  deadlineAt={activeDeadline.deadlineAt}
                  clockOffsetMs={clockOffsetMs}
                  paused={deadline?.paused}
                  remainingMsWhenPaused={activeDeadline.remainingMs}
                />
              )}
            </div>
          </div>

          {/* Single full-width bottom bar: Hand on left + Action tiles on right */}
          <div
            data-testid="tablet-bottom-bar"
            className="flex shrink-0 items-center justify-between gap-2 bg-[#0F4C85] px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">{handBar}</div>
            <div className="shrink-0">{desktopActionTiles}</div>
          </div>

          {/* Tablet Portrait Log & Chat drawer */}
          {tabletDrawerOpen && (
            <div className="fixed inset-y-0 right-0 z-30 flex">
              <div
                className="fixed inset-0 bg-slate-950/35"
                onClick={() => setTabletDrawerOpen(false)}
                aria-hidden="true"
              />
              <aside
                data-testid="side-drawer"
                aria-label="Log and chat"
                className="relative z-10 flex h-full w-[320px] flex-col border-l border-[#0F4C85] bg-[#1E62A8] shadow-2xl"
              >
                <div className="flex items-center justify-between bg-[#0F4C85] px-3 py-2 text-white">
                  <span className="font-display text-xs font-extrabold uppercase">
                    Log &amp; Chat
                  </span>
                  <button
                    type="button"
                    onClick={() => setTabletDrawerOpen(false)}
                    aria-label="Close drawer"
                    className="rounded p-1 hover:bg-white/15"
                  >
                    <IconCross size={14} />
                  </button>
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
                  <div className="min-h-0 flex-1">
                    <GameLogFeed
                      view={view}
                      room={room}
                      viewerSeat={viewerSeat}
                      manifest={manifest}
                      colorBlind={prefs.colorBlind}
                      onOpenDiceChart={() => setDiceChartOpen(true)}
                    />
                  </div>
                  <div className="h-[240px] shrink-0">
                    <ChatBox
                      room={room}
                      isSpectator={you.isSpectator}
                      colorBlind={prefs.colorBlind}
                      onSendChat={onSendChat}
                      collapsible={false}
                      defaultOpen
                    />
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>
      ) : (
        /* ==================== LAPTOP & TABLET LANDSCAPE LAYOUT ==================== */
        <div className="relative flex min-h-0 w-full flex-1">
          {/* Left + Centre: Board & Bottom bar */}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Board stage */}
            <div className="relative min-h-0 flex-1">
              <BoardSvg
                view={view}
                seatColors={seatColors}
                viewerColor={viewerColor}
                colorBlind={prefs.colorBlind}
                reduceMotion={prefs.reduceMotion}
                isTouch={vp.isTouch}
                isPhone={false}
                manifest={manifest}
                legalSpots={legalSpots}
                activeMode={activeBoardMode}
                pendingSpot={pendingSpot}
                flashingHexIds={flashingHexIds}
                recentPieceIds={recentPieceIds}
                flyingCards={flyingCards}
                fitNonce={fitNonce}
                disabled={actionPending || room.paused}
                slideRightPx={boardSlideRightPx}
                onLeftGapChange={setBoardLeftGap}
                onSelectSpot={setPendingSpot}
                onConfirmSpot={handleConfirmSpot}
              />

              {/* Top-left vertical column of four 40px round icon buttons: Settings, Rules, Fullscreen, Room info */}
              <div className="absolute left-3 top-3 z-20 flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="board-settings-btn"
                  title="Settings"
                  aria-label="Settings"
                  onClick={onOpenSettings}
                  className="round-icon-btn h-10 w-10"
                >
                  <IconSettings size={20} />
                </button>
                <button
                  type="button"
                  data-testid="board-rules-btn"
                  title="Catan rules"
                  aria-label="Rules"
                  onClick={() => setRulesOpen(true)}
                  className="round-icon-btn h-10 w-10"
                >
                  <IconRules size={20} />
                </button>
                <button
                  type="button"
                  title="Toggle full screen"
                  aria-label="Full screen"
                  onClick={toggleFullscreen}
                  className="round-icon-btn h-10 w-10"
                >
                  <IconFullscreen size={18} />
                </button>
                <button
                  type="button"
                  data-testid="table-menu-btn"
                  title="Room info and host controls"
                  aria-label="Room info"
                  onClick={() => setInfoOpen(true)}
                  className="round-icon-btn h-10 w-10"
                >
                  <IconInfo size={20} />
                </button>
              </div>

              {/* Trade offer docked at TOP-RIGHT of board area against right column (never over board centre!) */}
              {view.currentTrade && (
                <div className="pointer-events-none absolute right-2 top-2 z-20 flex flex-col items-end gap-2">
                  <ActiveOfferCard
                    offer={view.currentTrade}
                    viewerSeat={viewerSeat}
                    legal={legal}
                    members={room.members}
                    manifest={manifest}
                    colorBlind={prefs.colorBlind}
                    disabled={actionPending || room.paused}
                    isPhone={false}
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

              {/* Two separate 56px rounded dice at board's bottom-right */}
              <div className="absolute bottom-3 right-3 z-10">
                <DiceWidget
                  lastRoll={view.lastRoll}
                  canRoll={canRoll}
                  rolling={diceRolling}
                  disabled={actionPending || room.paused}
                  reduceMotion={prefs.reduceMotion}
                  size={56}
                  onRoll={() =>
                    onSendAction({ type: 'ROLL_DICE', stepId: view.stepId })
                  }
                />
              </div>

              {/* Trade composer anchored over bottom-left (board slides right if left gap < 420px) */}
              {tradeComposer && viewerSeat !== null && (
                <TradeComposer
                  view={view}
                  legal={legal}
                  members={room.members}
                  manifest={manifest}
                  colorBlind={prefs.colorBlind}
                  disabled={actionPending || room.paused}
                  isPhone={false}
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

              {/* Floating status / cost pill over bottom bar (never shifts board height!) */}
              <div className="pointer-events-none absolute inset-x-0 bottom-1.5 z-20 flex items-center justify-center gap-2">
                <div
                  data-testid="status-pill"
                  className="parchment-panel pointer-events-auto flex min-h-[34px] items-center gap-2 px-3 py-1 shadow-lg"
                >
                  <PlayerAvatar
                    color={statusActorColor}
                    colorBlind={prefs.colorBlind}
                    size={24}
                  />
                  {hoverBuild ? (
                    renderCostPreview(hoverBuild)
                  ) : (
                    <span className="font-display text-xs font-extrabold text-slate-900">
                      {statusText}
                    </span>
                  )}
                </div>
                {activeDeadline && (
                  <TimerBox
                    deadlineAt={activeDeadline.deadlineAt}
                    clockOffsetMs={clockOffsetMs}
                    paused={deadline?.paused}
                    remainingMsWhenPaused={activeDeadline.remainingMs}
                  />
                )}
              </div>
            </div>

            {/* Bottom bar: Hand on left, square tile buttons on right/centre (constant height!) */}
            <div className="flex shrink-0 items-center justify-between gap-3 bg-[#1E62A8] px-3 pb-2 pt-1">
              {handBar}
              {desktopActionTiles}
            </div>
          </div>

          {/* Right column on Desktop & Tablet Landscape (320px fixed) */}
          <aside
            aria-label="Game log, chat, bank, and players"
            className="w-[320px] shrink-0 border-l border-[#0F4C85]"
          >
            {rightColumn}
          </aside>
        </div>
      )}

      {/* Trade composer bottom sheet on phone */}
      {isPhone && tradeComposer && viewerSeat !== null && (
        <TradeComposer
          view={view}
          legal={legal}
          members={room.members}
          manifest={manifest}
          colorBlind={prefs.colorBlind}
          disabled={actionPending || room.paused}
          isPhone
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
          manifest={manifest}
          colorBlind={prefs.colorBlind}
          disabled={actionPending || room.paused}
          isPhone={isPhone}
          onSteal={(victimSeat) =>
            onSendAction({ type: 'STEAL', victimSeat, stepId: view.stepId })
          }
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

      {/* Rules modal */}
      {rulesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Catan rules quick reference"
        >
          <div className="parchment-panel max-h-[85vh] w-full max-w-md overflow-y-auto p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Catan Rules Summary
              </h2>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                aria-label="Close rules"
                className="flex h-8 w-8 items-center justify-center rounded bg-black/10 text-slate-800"
              >
                <IconCross size={16} />
              </button>
            </div>
            <ul className="space-y-2 text-xs leading-relaxed text-slate-800">
              <li>
                <strong>Goal:</strong> First to <strong>10 Victory Points</strong> on your own turn (or Paired Players build turn).
              </li>
              <li>
                <strong>Costs:</strong> Road (1 Wood, 1 Brick) · Settlement (1 Wood, 1 Brick, 1 Wool, 1 Grain) · City (3 Ore, 2 Grain) · Dev Card (1 Ore, 1 Wool, 1 Grain).
              </li>
              <li>
                <strong>Rolling 7:</strong> Players with 8+ cards discard half (rounded down). Active player moves the robber and steals 1 random card.
              </li>
              <li>
                <strong>Awards:</strong> Longest Road (5+ segments, +2 VP) · Largest Army (3+ Knights, +2 VP).
              </li>
              <li>
                <strong>5–6 Players:</strong> Paired Players (Player 2 acts after Player 1: bank trade, build, buy, 1 dev card) or Special Build Phase (flag during others&apos; turns to build after).
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* Room info & host controls modal */}
      {infoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Room info and controls"
        >
          <div className="parchment-panel w-full max-w-sm p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold text-slate-900">
                Room {room.roomCode}
              </h2>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label="Close room info"
                className="flex h-8 w-8 items-center justify-center rounded bg-black/10 text-slate-800"
              >
                <IconCross size={16} />
              </button>
            </div>

            <div className="stone-panel mb-3 space-y-1 p-3 text-xs font-semibold text-slate-800">
              <div>Turn: {view.turnNumber}</div>
              <div>
                Board: {view.config.layout === 'ext56' ? '5–6 Player (30 hexes)' : 'Base (19 hexes)'}
              </div>
              <div>
                Turn Timer:{' '}
                {room.settings.turnTimer === null
                  ? 'Off'
                  : `${room.settings.turnTimer}s`}
              </div>
              {you.rejoinCode && (
                <div>
                  Rejoin code:{' '}
                  <span className="font-display font-extrabold">
                    {you.rejoinCode}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="tile-btn font-display h-10 w-full text-xs font-extrabold"
              >
                {copiedLink ? 'Invite Link Copied!' : 'Copy Invite Link'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setInfoOpen(false);
                  onOpenSettings();
                }}
                className="tile-btn font-display h-10 w-full text-xs font-extrabold"
              >
                Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setInfoOpen(false);
                  setDiceChartOpen(true);
                }}
                className="tile-btn font-display h-10 w-full text-xs font-extrabold"
              >
                Dice Distribution Chart
              </button>
              {you.isHost && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoOpen(false);
                      if (room.paused) onResume();
                      else onPause();
                    }}
                    className="tile-btn tile-btn-amber font-display h-10 w-full text-xs font-extrabold"
                  >
                    {room.paused ? 'Resume Game' : 'Pause Game'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoOpen(false);
                      setEndConfirmOpen(true);
                    }}
                    className="tile-btn tile-btn-red font-display h-10 w-full text-xs font-extrabold"
                  >
                    End Game
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setInfoOpen(false);
                  onLeave();
                }}
                className="font-display h-10 w-full rounded-[6px] bg-black/10 text-xs font-extrabold text-slate-800 hover:bg-black/15"
              >
                Leave Table
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Host End Game confirmation */}
      {endConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm end game"
        >
          <div className="parchment-panel w-full max-w-sm p-5 shadow-2xl">
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              End game for everyone?
            </h2>
            <p className="mt-1 text-xs font-semibold text-slate-700">
              Moves to the summary screen with no winner and records no stats.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndConfirmOpen(false)}
                className="font-display rounded-[6px] bg-black/10 px-4 py-2 text-xs font-extrabold text-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEndConfirmOpen(false);
                  onEndGame();
                }}
                className="tile-btn tile-btn-red font-display h-9 px-4 text-xs font-extrabold"
              >
                End Game
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sandbox collapsible Tools panel & Device Preview overlay */}
      {isSandboxOwner &&
        !isPreviewFrame &&
        sandboxToolsOpen &&
        onSandboxGrant &&
        onSandboxGiveDevCard &&
        onSandboxSetNextRoll &&
        onSandboxMoveRobber &&
        onSandboxJumpTo &&
        onSandboxReset && (
          <SandboxToolsDrawer
            view={view}
            room={room}
            currentSeat={you.seat}
            sandboxState={sandboxState}
            manifest={manifest}
            actionPending={actionPending}
            onClose={() => setSandboxToolsOpen(false)}
            onGrant={onSandboxGrant}
            onGiveDevCard={onSandboxGiveDevCard}
            onSetNextRoll={onSandboxSetNextRoll}
            onMoveRobber={onSandboxMoveRobber}
            onJumpTo={onSandboxJumpTo}
            onReset={onSandboxReset}
            onOpenPreview={(sz) => setPreviewSize(sz)}
          />
        )}

      {isSandboxOwner && !isPreviewFrame && previewSize && (
        <SandboxDevicePreviewModal
          roomCode={room.roomCode}
          size={previewSize}
          onChangeSize={setPreviewSize}
          onClose={() => setPreviewSize(null)}
        />
      )}

      {/* Pause overlay */}
      {room.paused && (
        <div
          data-testid="pause-overlay"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 p-4"
        >
          <div className="parchment-panel w-full max-w-sm p-6 text-center shadow-2xl">
            <h2 className="font-display text-xl font-extrabold text-slate-900">
              Game Paused
            </h2>
            <p className="mt-1 text-sm font-semibold text-slate-700">
              All timers are frozen until the host resumes.
            </p>
            {you.isHost && (
              <button
                type="button"
                onClick={onResume}
                className="tile-btn tile-btn-green font-display mt-4 h-11 w-full text-sm font-extrabold"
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
