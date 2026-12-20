import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import type {
  PlayerView,
  Resource,
  SeatColor,
  Terrain,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { RESOURCE_META, TERRAIN_COLORS } from '../lib/theme.js';
import {
  buildCoastlinePolygon,
  computeHarborGeometry,
  computeTightBoardBounds,
  cornerToPixel,
  edgeToPixels,
  gridToPixel,
  hexPolygonPoints,
  pointsToSvgString,
  type Point2D,
} from './geometry.js';
import type { BoardActionMode, LegalBoardSpots } from './legal-spots.js';
import {
  CityPieceSvg,
  HarborSvg,
  NumberTokenSvg,
  RoadPieceSvg,
  SettlementPieceSvg,
} from './PiecesSvg.js';

export interface PendingSpotSelection {
  readonly kind: 'settlement' | 'road' | 'city' | 'robber';
  readonly targetId: string;
}

export interface FlyingCardAnim {
  readonly id: string;
  readonly from: Point2D;
  readonly resource: Resource;
  readonly seat: number;
}

interface BoardSvgProps {
  view: PlayerView;
  seatColors: ReadonlyMap<number, SeatColor>;
  viewerColor: SeatColor;
  colorBlind: boolean;
  reduceMotion: boolean;
  isTouch: boolean;
  isPhone: boolean;
  manifest: ArtManifest | null;
  legalSpots: LegalBoardSpots;
  activeMode: BoardActionMode;
  pendingSpot: PendingSpotSelection | null;
  flashingHexIds: ReadonlySet<string>;
  recentPieceIds: ReadonlySet<string>;
  flyingCards: readonly FlyingCardAnim[];
  fitNonce: number;
  disabled: boolean;
  /** Optional horizontal slide (px) when trade composer opens on narrow laptops */
  slideRightPx?: number;
  /** Reports measured left gap (px) from board container left edge to island bounds */
  onLeftGapChange?: (leftGapPx: number) => void;
  onSelectSpot: (spot: PendingSpotSelection | null) => void;
  onConfirmSpot: (spot: PendingSpotSelection) => void;
}

export const BOARD_HEX_SIZE = 58;

function FallbackTerrainIcon({
  terrain,
  x,
  y,
}: {
  terrain: Terrain;
  x: number;
  y: number;
}) {
  switch (terrain) {
    case 'forest':
      return (
        <g transform={`translate(${x - 10}, ${y - 34})`} opacity="0.92">
          <polygon
            points="10,2 3,12 7,12 2,19 18,19 13,12 17,12"
            fill="#FFFFFF"
          />
        </g>
      );
    case 'pasture':
      return (
        <g transform={`translate(${x - 10}, ${y - 32})`} opacity="0.95">
          <circle cx="7" cy="9" r="3.5" fill="#FFFFFF" />
          <circle cx="12" cy="8.5" r="4" fill="#FFFFFF" />
          <circle cx="10" cy="11.5" r="3.5" fill="#FFFFFF" />
          <circle cx="5.5" cy="9.5" r="2" fill="#334155" />
        </g>
      );
    case 'fields':
      return (
        <g transform={`translate(${x - 10}, ${y - 34})`} opacity="0.92">
          <path
            d="M10 3v15M10 6l-3-2M10 6l3-2M10 10l-3.5-2M10 10l3.5-2M10 14l-3-2M10 14l3-2"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      );
    case 'hills':
      return (
        <g transform={`translate(${x - 11}, ${y - 32})`} opacity="0.95">
          <rect x="2" y="10" width="8" height="4.5" rx="0.8" fill="#FFFFFF" />
          <rect x="11" y="10" width="8" height="4.5" rx="0.8" fill="#FFFFFF" />
          <rect x="6.5" y="4.5" width="8" height="4.5" rx="0.8" fill="#FFFFFF" />
        </g>
      );
    case 'mountains':
      return (
        <g transform={`translate(${x - 11}, ${y - 32})`} opacity="0.95">
          <polygon points="2,16 8,5 13,11 16,7 21,16" fill="#FFFFFF" />
        </g>
      );
    case 'desert':
      return (
        <g transform={`translate(${x - 9}, ${y - 30})`} opacity="0.85">
          <path
            d="M9 17V5M9 11H5V8M9 9h4V6.5"
            stroke="#4D7C0F"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </g>
      );
  }
}

export function BoardSvg({
  view,
  seatColors,
  viewerColor,
  colorBlind,
  reduceMotion,
  isTouch,
  isPhone,
  manifest,
  legalSpots,
  activeMode,
  pendingSpot,
  flashingHexIds,
  recentPieceIds,
  flyingCards,
  fitNonce,
  disabled,
  slideRightPx = 0,
  onLeftGapChange,
  onSelectSpot,
  onConfirmSpot,
}: BoardSvgProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, Point2D>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    mid: Point2D;
    pan: Point2D;
  } | null>(null);
  const dragStartRef = useRef<{
    ptr: Point2D;
    pan: Point2D;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  const s = BOARD_HEX_SIZE;
  const bounds = useMemo(
    () => computeTightBoardBounds(view.board, s, 0.85, 0.03),
    [view.board, s],
  );
  const coastline = useMemo(
    () => buildCoastlinePolygon(view.board, s),
    [view.board, s],
  );
  const harbors = useMemo(
    () => computeHarborGeometry(view.board, s, 0.85),
    [view.board, s],
  );

  // Measure the horizontal sea gap to the left of the fitted board so the trade composer knows
  // whether it needs to slide the board right to avoid covering any hex.
  useEffect(() => {
    if (!onLeftGapChange) return;
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const svgScale = Math.min(
        rect.width / bounds.width,
        rect.height / bounds.height,
      );
      const renderedBoardW = bounds.width * svgScale;
      const leftGap = Math.max(0, (rect.width - renderedBoardW) / 2);
      onLeftGapChange(leftGap);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [bounds.width, bounds.height, onLeftGapChange]);

  const resetFit = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetFit();
  }, [fitNonce, view.board.layout, resetFit]);

  const wasPlacingRef = useRef(false);
  useEffect(() => {
    const isPlacing = activeMode !== null;
    if (isPhone && view.board.layout === 'ext56') {
      if (isPlacing && !wasPlacingRef.current) {
        setScale((cur) => (cur < 1.3 ? 1.35 : cur));
      } else if (!isPlacing && wasPlacingRef.current) {
        resetFit();
      }
    }
    wasPlacingRef.current = isPlacing;
  }, [activeMode, isPhone, view.board.layout, resetFit]);

  const clampPan = useCallback(
    (nx: number, ny: number, nextScale: number): Point2D => {
      if (nextScale <= 1.02) return { x: 0, y: 0 };
      const maxX = (bounds.width * (nextScale - 1)) / 2;
      const maxY = (bounds.height * (nextScale - 1)) / 2;
      return {
        x: Math.max(-maxX, Math.min(maxX, nx)),
        y: Math.max(-maxY, Math.min(maxY, ny)),
      };
    },
    [bounds.width, bounds.height],
  );

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextScale = Math.max(1, Math.min(2.8, scale * factor));
    if (nextScale <= 1.02) {
      resetFit();
      return;
    }
    const relX = (e.clientX - rect.left) / rect.width - 0.5;
    const relY = (e.clientY - rect.top) / rect.height - 0.5;
    const scaleDelta = nextScale / scale;
    const nextPan = clampPan(
      pan.x - relX * bounds.width * (scaleDelta - 1) * 0.45,
      pan.y - relY * bounds.height * (scaleDelta - 1) * 0.45,
      nextScale,
    );
    setScale(nextScale);
    setPan(nextPan);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest('[data-board-interactive="true"]')) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y) || 1;
      pinchStartRef.current = {
        dist,
        scale,
        mid: { x: (p1!.x + p2!.x) / 2, y: (p1!.y + p2!.y) / 2 },
        pan,
      };
      dragStartRef.current = null;
      return;
    }

    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      resetFit();
      onSelectSpot(null);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;

    if (scale > 1.02) {
      dragStartRef.current = {
        ptr: { x: e.clientX, y: e.clientY },
        pan,
        moved: false,
      };
    } else if (pendingSpot) {
      onSelectSpot(null);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y) || 1;
      const ratio = dist / pinchStartRef.current.dist;
      const nextScale = Math.max(
        1,
        Math.min(2.8, pinchStartRef.current.scale * ratio),
      );
      if (nextScale <= 1.02) {
        resetFit();
      } else {
        const mid = { x: (p1!.x + p2!.x) / 2, y: (p1!.y + p2!.y) / 2 };
        const rect = containerRef.current?.getBoundingClientRect();
        const pxToSvg = rect ? bounds.width / rect.width / nextScale : 1;
        const dx = (mid.x - pinchStartRef.current.mid.x) * pxToSvg;
        const dy = (mid.y - pinchStartRef.current.mid.y) * pxToSvg;
        setScale(nextScale);
        setPan(
          clampPan(
            pinchStartRef.current.pan.x + dx,
            pinchStartRef.current.pan.y + dy,
            nextScale,
          ),
        );
      }
      return;
    }

    if (dragStartRef.current && scale > 1.02) {
      const rect = containerRef.current?.getBoundingClientRect();
      const pxToSvg = rect ? bounds.width / rect.width / scale : 1;
      const dx = (e.clientX - dragStartRef.current.ptr.x) * pxToSvg;
      const dy = (e.clientY - dragStartRef.current.ptr.y) * pxToSvg;
      if (Math.hypot(dx, dy) > 4) {
        dragStartRef.current.moved = true;
      }
      setPan(
        clampPan(
          dragStartRef.current.pan.x + dx,
          dragStartRef.current.pan.y + dy,
          scale,
        ),
      );
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (dragStartRef.current && !dragStartRef.current.moved && pendingSpot) {
      onSelectSpot(null);
    }
    dragStartRef.current = null;
  };

  const viewBox = useMemo(() => {
    const w = bounds.width / scale;
    const h = bounds.height / scale;
    const cx = bounds.minX + bounds.width / 2 - pan.x;
    const cy = bounds.minY + bounds.height / 2 - pan.y;
    return `${(cx - w / 2).toFixed(2)} ${(cy - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`;
  }, [bounds, scale, pan]);

  const hitRadius = isTouch ? 22 : 18;
  const spotRadius = 0.2 * s;
  const robberHex = view.board.hexes.find((h) => h.id === view.robberHexId);
  const robberPos = robberHex
    ? gridToPixel(robberHex.x, robberHex.y, s)
    : { x: 0, y: 0 };

  const robberUrl =
    manifest?.robber?.['256'] ?? manifest?.robber?.['128'] ?? null;

  const activateTarget = (
    kind: PendingSpotSelection['kind'],
    targetId: string,
  ) => {
    if (disabled) return;
    if (
      pendingSpot &&
      pendingSpot.kind === kind &&
      pendingSpot.targetId === targetId
    ) {
      onConfirmSpot(pendingSpot);
    } else {
      onSelectSpot({ kind, targetId });
    }
  };

  const onSpotKeyDown = (
    e: KeyboardEvent<SVGGElement>,
    kind: PendingSpotSelection['kind'],
    targetId: string,
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateTarget(kind, targetId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onSelectSpot(null);
    }
  };

  const confirmAnchor = useMemo((): Point2D | null => {
    if (!pendingSpot) return null;
    if (pendingSpot.kind === 'settlement' || pendingSpot.kind === 'city') {
      return cornerToPixel(pendingSpot.targetId, s);
    }
    if (pendingSpot.kind === 'road') {
      return edgeToPixels(pendingSpot.targetId, s).mid;
    }
    // For robber, anchor at the selected hex's top corner so the bubble floats cleanly above it
    const hex = view.board.hexes.find((h) => h.id === pendingSpot.targetId);
    if (!hex) return null;
    const center = gridToPixel(hex.x, hex.y, s);
    return { x: center.x, y: center.y - s };
  }, [pendingSpot, view.board.hexes, s]);

  const showSettlementSpots = activeMode === 'settlement';
  const showCitySpots = activeMode === 'city';
  const showRoadSpots = activeMode === 'road';
  const showRobberSpots = activeMode === 'robber';

  const confirmSize = 0.55 * s;

  return (
    <div
      ref={containerRef}
      data-testid="catan-board-container"
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="sea-surface relative h-full w-full select-none overflow-hidden touch-none"
    >
      <svg
        data-testid="catan-board-svg"
        viewBox={viewBox}
        preserveAspectRatio={isPhone ? 'xMidYMin meet' : 'xMidYMid meet'}
        style={{
          transform: slideRightPx
            ? `translateX(${slideRightPx}px)`
            : undefined,
          transition: reduceMotion ? 'none' : 'transform 200ms ease-out',
        }}
        className="h-full w-full"
        role="img"
        aria-label={`Catan ${view.board.layout === 'ext56' ? '5-6 player' : 'base'} island board`}
      >
        <defs>
          {/* Seamless 160px vector wave tile at 10% opacity over #1E62A8 */}
          <pattern
            id="catan-sea-waves"
            patternUnits="userSpaceOnUse"
            width="160"
            height="160"
          >
            <g
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity="0.10"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M0 24 Q20 14 40 24 T80 24 T120 24 T160 24" />
              <path d="M0 64 Q20 54 40 64 T80 64 T120 64 T160 64" />
              <path d="M0 104 Q20 94 40 104 T80 104 T120 104 T160 104" />
              <path d="M0 144 Q20 134 40 144 T80 144 T120 144 T160 144" />
            </g>
          </pattern>
          <linearGradient id="confirm-tile-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#CDEEF7" />
            <stop offset="100%" stopColor="#8FD0E6" />
          </linearGradient>
          {view.board.hexes.map((hex) => {
            const pts = pointsToSvgString(hexPolygonPoints(hex, s, 0));
            return (
              <clipPath key={`clip-${hex.id}`} id={`hex-clip-${hex.id}`}>
                <polygon points={pts} />
              </clipPath>
            );
          })}
          <filter
            id="catan-shadow"
            x="-25%"
            y="-25%"
            width="150%"
            height="150%"
          >
            <feDropShadow
              dx="0"
              dy="2"
              stdDeviation="2.2"
              floodColor="#0f172a"
              floodOpacity="0.35"
            />
          </filter>
        </defs>

        {/* Flat deep sea blue #1E62A8 + seamless 160px wave pattern */}
        <rect
          x={bounds.minX - 1000}
          y={bounds.minY - 1000}
          width={bounds.width + 2000}
          height={bounds.height + 2000}
          fill="#1E62A8"
        />
        <rect
          x={bounds.minX - 1000}
          y={bounds.minY - 1000}
          width={bounds.width + 2000}
          height={bounds.height + 2000}
          fill="url(#catan-sea-waves)"
        />

        {/* Island sand border (0.18*s wide) + sea-side foam line (#DFF3FA) */}
        {coastline.length > 0 && (
          <g aria-hidden="true">
            <polygon
              points={pointsToSvgString(coastline)}
              fill="none"
              stroke="#DFF3FA"
              strokeOpacity="0.72"
              strokeWidth={(0.26 * s).toFixed(2)}
              strokeLinejoin="round"
              strokeDasharray="10 4 6 3"
            />
            <polygon
              points={pointsToSvgString(coastline)}
              fill="#EAD9A8"
              stroke="#EAD9A8"
              strokeWidth={(0.18 * s).toFixed(2)}
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Harbors with short wooden plank piers */}
        <g aria-label="Harbors">
          {harbors.map((h) => (
            <HarborSvg
              key={h.slot.edgeId}
              type={h.slot.type}
              cornerA={h.cornerA}
              cornerB={h.cornerB}
              outwardUnit={h.outwardUnit}
              hexSize={s}
              manifest={manifest}
              testId={`harbor-${h.slot.edgeId}`}
            />
          ))}
        </g>

        {/* Hex tiles with 2px light sand line #EAD9A8 between tiles */}
        <g aria-label="Terrain tiles">
          {view.board.hexes.map((hex) => {
            const center = gridToPixel(hex.x, hex.y, s);
            const pts = hexPolygonPoints(hex, s, 0);
            const ptsStr = pointsToSvgString(pts);
            const tileUrl =
              manifest?.tiles[hex.terrain]?.['512'] ??
              manifest?.tiles[hex.terrain]?.['256'] ??
              null;
            const hexWidth = Math.sqrt(3) * s;
            const hexHeight = 2 * s;
            const hasRobber = hex.id === view.robberHexId;
            const isFlashing = flashingHexIds.has(hex.id);
            const isLegalRobber =
              showRobberSpots && legalSpots.robberHexes.includes(hex.id);

            return (
              <g key={hex.id} data-testid={`hex-${hex.id}`}>
                <polygon
                  points={ptsStr}
                  fill={TERRAIN_COLORS[hex.terrain]}
                />
                {tileUrl ? (
                  <image
                    href={tileUrl}
                    x={center.x - hexWidth / 2}
                    y={center.y - hexHeight / 2}
                    width={hexWidth}
                    height={hexHeight}
                    preserveAspectRatio="xMidYMid slice"
                    clipPath={`url(#hex-clip-${hex.id})`}
                  />
                ) : (
                  <FallbackTerrainIcon
                    terrain={hex.terrain}
                    x={center.x}
                    y={center.y}
                  />
                )}

                {/* 2px light sand line separating hexes */}
                <polygon
                  points={ptsStr}
                  fill="none"
                  stroke="#EAD9A8"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />

                {isFlashing && !reduceMotion && (
                  <polygon
                    points={ptsStr}
                    fill="#FEF08A"
                    className="catan-hex-flash pointer-events-none"
                  />
                )}

                {/* Ivory rounded-square number token (dimmed 60% when robber sits on hex) */}
                {hex.token !== null && (
                  <NumberTokenSvg
                    x={center.x}
                    y={center.y}
                    hexSize={s}
                    token={hex.token}
                    dimmed={hasRobber}
                  />
                )}

                {/* Legal robber target: whole hex translucent yellow highlight + 3px pulsing outline */}
                {isLegalRobber &&
                  (() => {
                    const corners = view.board.topology.hexCorners[hex.id] ?? [];
                    const victimSeats = new Set<number>();
                    for (const cid of corners) {
                      const b = view.buildings[cid];
                      if (!b || b.seat === view.self?.seat) continue;
                      const pl = view.players.find((p) => p.seat === b.seat);
                      if (pl && pl.resourceCount > 0) victimSeats.add(b.seat);
                    }
                    const selected =
                      pendingSpot?.kind === 'robber' &&
                      pendingSpot.targetId === hex.id;
                    return (
                      <g
                        data-board-interactive="true"
                        data-testid={`legal-robber-${hex.id}`}
                        data-victim-count={String(victimSeats.size)}
                        role="button"
                        tabIndex={0}
                        aria-label={`Move robber to ${hex.terrain} ${hex.token ?? 'desert'}`}
                        className="cursor-pointer"
                        onClick={() => activateTarget('robber', hex.id)}
                        onKeyDown={(e) => onSpotKeyDown(e, 'robber', hex.id)}
                      >
                        <polygon
                          points={ptsStr}
                          fill={
                            selected
                              ? 'rgba(255,235,59,0.42)'
                              : 'rgba(255,235,59,0.30)'
                          }
                          stroke={selected ? '#FFD54A' : 'rgba(255,235,59,0.95)'}
                          strokeWidth={selected ? '4' : '3'}
                          strokeLinejoin="round"
                          className={
                            !selected && !reduceMotion
                              ? 'catan-legal-pulse'
                              : undefined
                          }
                        />
                      </g>
                    );
                  })()}
              </g>
            );
          })}
        </g>

        {/* Built roads (flat-ended polygons, always drawn UNDER buildings) */}
        <g aria-label="Roads">
          {Object.entries(view.roads).map(([edgeId, seat]) => {
            const { a, b } = edgeToPixels(edgeId, s);
            const color = seatColors.get(seat) ?? 'red';
            return (
              <RoadPieceSvg
                key={edgeId}
                a={a}
                b={b}
                hexSize={s}
                color={color}
                colorBlind={colorBlind}
                pop={!reduceMotion && recentPieceIds.has(edgeId)}
              />
            );
          })}
        </g>

        {/* Legal road spots (translucent road-shaped bar along edge with dashed 2px stroke) */}
        {showRoadSpots && (
          <g aria-label="Legal road spots">
            {legalSpots.roadEdges.map((edgeId) => {
              const { a, b } = edgeToPixels(edgeId, s);
              const selected =
                pendingSpot?.kind === 'road' && pendingSpot.targetId === edgeId;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const nx = -uy;
              const ny = ux;
              const inset = 0.2 * s;
              const hw = (0.2 * s) / 2;
              const hitHw = Math.max(hw * 2.1, hitRadius * 0.75);
              const x1 = a.x + ux * inset;
              const y1 = a.y + uy * inset;
              const x2 = b.x - ux * inset;
              const y2 = b.y - uy * inset;
              const barPts = [
                `${(x1 + nx * hw).toFixed(2)},${(y1 + ny * hw).toFixed(2)}`,
                `${(x2 + nx * hw).toFixed(2)},${(y2 + ny * hw).toFixed(2)}`,
                `${(x2 - nx * hw).toFixed(2)},${(y2 - ny * hw).toFixed(2)}`,
                `${(x1 - nx * hw).toFixed(2)},${(y1 - ny * hw).toFixed(2)}`,
              ].join(' ');
              const hitPts = [
                `${(x1 + nx * hitHw).toFixed(2)},${(y1 + ny * hitHw).toFixed(2)}`,
                `${(x2 + nx * hitHw).toFixed(2)},${(y2 + ny * hitHw).toFixed(2)}`,
                `${(x2 - nx * hitHw).toFixed(2)},${(y2 - ny * hitHw).toFixed(2)}`,
                `${(x1 - nx * hitHw).toFixed(2)},${(y1 - ny * hitHw).toFixed(2)}`,
              ].join(' ');
              return (
                <g
                  key={`legal-road-${edgeId}`}
                  data-board-interactive="true"
                  data-testid={`legal-road-${edgeId}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Place road at edge ${edgeId}`}
                  className="cursor-pointer"
                  onClick={() => activateTarget('road', edgeId)}
                  onKeyDown={(e) => onSpotKeyDown(e, 'road', edgeId)}
                >
                  <polygon points={hitPts} fill="transparent" />
                  <polygon
                    points={barPts}
                    fill={
                      selected
                        ? 'rgba(255,213,74,0.85)'
                        : 'rgba(255,235,59,0.45)'
                    }
                    stroke={selected ? '#1A1A1A' : 'rgba(170,150,0,0.95)'}
                    strokeWidth="2"
                    strokeDasharray={selected ? undefined : '5 3'}
                    strokeLinejoin="miter"
                    className={
                      !selected && !reduceMotion
                        ? 'catan-legal-pulse'
                        : undefined
                    }
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Built settlements and cities (3/4 view barn & tower) */}
        <g aria-label="Buildings">
          {Object.entries(view.buildings).map(([cornerId, b]) => {
            const pt = cornerToPixel(cornerId, s);
            const color = seatColors.get(b.seat) ?? 'red';
            const pop = !reduceMotion && recentPieceIds.has(cornerId);
            return b.kind === 'city' ? (
              <CityPieceSvg
                key={cornerId}
                x={pt.x}
                y={pt.y}
                hexSize={s}
                color={color}
                colorBlind={colorBlind}
                pop={pop}
              />
            ) : (
              <SettlementPieceSvg
                key={cornerId}
                x={pt.x}
                y={pt.y}
                hexSize={s}
                color={color}
                colorBlind={colorBlind}
                pop={pop}
              />
            );
          })}
        </g>

        {/* Legal settlement / city spots (translucent yellow-green circles on corners) */}
        {(showSettlementSpots || showCitySpots) && (
          <g aria-label="Legal building spots">
            {(showSettlementSpots
              ? legalSpots.settlementCorners
              : legalSpots.cityCorners
            ).map((cornerId) => {
              const pt = cornerToPixel(cornerId, s);
              const kind = showSettlementSpots ? 'settlement' : 'city';
              const selected =
                pendingSpot?.kind === kind && pendingSpot.targetId === cornerId;
              return (
                <g
                  key={`legal-${kind}-${cornerId}`}
                  data-board-interactive="true"
                  data-testid={`legal-${kind}-${cornerId}`}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    kind === 'settlement'
                      ? `Place settlement at ${cornerId}`
                      : `Upgrade city at ${cornerId}`
                  }
                  className="cursor-pointer"
                  onClick={() => activateTarget(kind, cornerId)}
                  onKeyDown={(e) => onSpotKeyDown(e, kind, cornerId)}
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hitRadius}
                    fill="transparent"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={selected ? spotRadius * 1.12 : spotRadius}
                    fill={
                      selected
                        ? 'rgba(255,213,74,0.85)'
                        : 'rgba(255,235,59,0.38)'
                    }
                    stroke={selected ? '#1A1A1A' : 'rgba(170,150,0,0.9)'}
                    strokeWidth="2"
                    className={
                      !selected && !reduceMotion
                        ? 'catan-legal-pulse'
                        : undefined
                    }
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Robber standing beside the number tile (0.42*s left of hex centre, ~0.80*s tall) */}
        <g
          data-testid="board-robber"
          style={{
            transform: `translate(${(robberPos.x - 0.42 * s).toFixed(1)}px, ${(robberPos.y + 0.04 * s).toFixed(1)}px)`,
            transition: reduceMotion
              ? 'none'
              : 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none"
        >
          {robberUrl ? (
            <image
              href={robberUrl}
              x={(-0.34 * s).toFixed(2)}
              y={(-0.4 * s).toFixed(2)}
              width={(0.68 * s).toFixed(2)}
              height={(0.8 * s).toFixed(2)}
              filter="url(#catan-shadow)"
            />
          ) : (
            <g filter="url(#catan-shadow)">
              <ellipse
                cx="0"
                cy={(0.28 * s).toFixed(2)}
                rx={(0.22 * s).toFixed(2)}
                ry={(0.08 * s).toFixed(2)}
                fill="rgba(0,0,0,0.28)"
              />
              <path
                d={`M${(-0.2 * s).toFixed(2)},${(0.28 * s).toFixed(2)} C${(-0.2 * s).toFixed(2)},${(-0.04 * s).toFixed(2)} ${(-0.1 * s).toFixed(2)},${(-0.2 * s).toFixed(2)} 0,${(-0.25 * s).toFixed(2)} C${(0.1 * s).toFixed(2)},${(-0.2 * s).toFixed(2)} ${(0.2 * s).toFixed(2)},${(-0.04 * s).toFixed(2)} ${(0.2 * s).toFixed(2)},${(0.28 * s).toFixed(2)} Z`}
                fill="#1E293B"
                stroke="#1A1A1A"
                strokeWidth="1.5"
              />
              <circle
                cx="0"
                cy={(-0.31 * s).toFixed(2)}
                r={(0.14 * s).toFixed(2)}
                fill="#1E293B"
                stroke="#1A1A1A"
                strokeWidth="1.5"
              />
              <circle
                cx={(-0.045 * s).toFixed(2)}
                cy={(-0.31 * s).toFixed(2)}
                r={(0.026 * s).toFixed(2)}
                fill="#FDE047"
              />
              <circle
                cx={(0.045 * s).toFixed(2)}
                cy={(-0.31 * s).toFixed(2)}
                r={(0.026 * s).toFixed(2)}
                fill="#FDE047"
              />
            </g>
          )}
        </g>

        {/* Flying resource card particles on production / Monopoly */}
        {!reduceMotion &&
          flyingCards.map((fc) => (
            <g
              key={fc.id}
              transform={`translate(${fc.from.x}, ${fc.from.y})`}
              className="pointer-events-none"
            >
              <rect
                x="-8"
                y="-11"
                width="16"
                height="22"
                rx="3"
                fill={RESOURCE_META[fc.resource].bg}
                stroke="#1A1A1A"
                strokeWidth="1.5"
              >
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  from="0 0"
                  to="0 -48"
                  dur="1.4s"
                  fill="freeze"
                />
                <animate
                  attributeName="opacity"
                  from="1"
                  to="0"
                  dur="1.4s"
                  fill="freeze"
                />
              </rect>
            </g>
          ))}

        {/* Colonist confirm bubble: 0.55*s rounded light-blue tile with 0.32*s icon floating 0.70*s above spot */}
        {pendingSpot && confirmAnchor && (
          <g
            data-board-interactive="true"
            data-testid="board-confirm-bubble"
            role="button"
            tabIndex={0}
            aria-label={`Confirm ${pendingSpot.kind} placement`}
            transform={`translate(${confirmAnchor.x.toFixed(2)}, ${(confirmAnchor.y - 0.7 * s).toFixed(2)})`}
            className="cursor-pointer"
            onClick={() => onConfirmSpot(pendingSpot)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onConfirmSpot(pendingSpot);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onSelectSpot(null);
              }
            }}
          >
            {/* Pointer caret */}
            <polygon
              points={`-6,${(confirmSize / 2 - 1).toFixed(1)} 6,${(confirmSize / 2 - 1).toFixed(1)} 0,${(confirmSize / 2 + 7).toFixed(1)}`}
              fill="#FFFFFF"
            />
            <rect
              x={(-confirmSize / 2).toFixed(2)}
              y={(-confirmSize / 2).toFixed(2)}
              width={confirmSize.toFixed(2)}
              height={confirmSize.toFixed(2)}
              rx="7"
              fill="url(#confirm-tile-grad)"
              stroke="#FFFFFF"
              strokeWidth="2.5"
              filter="url(#catan-shadow)"
            />
            <g transform="scale(0.58)">
              {pendingSpot.kind === 'settlement' && (
                <SettlementPieceSvg
                  x={0}
                  y={6}
                  hexSize={s}
                  color={viewerColor}
                  colorBlind={colorBlind}
                />
              )}
              {pendingSpot.kind === 'city' && (
                <CityPieceSvg
                  x={0}
                  y={9}
                  hexSize={s}
                  color={viewerColor}
                  colorBlind={colorBlind}
                />
              )}
              {pendingSpot.kind === 'road' && (
                <RoadPieceSvg
                  a={{ x: -24, y: 14 }}
                  b={{ x: 24, y: -14 }}
                  hexSize={s}
                  color={viewerColor}
                  colorBlind={colorBlind}
                />
              )}
              {pendingSpot.kind === 'robber' &&
                (robberUrl ? (
                  <image
                    href={robberUrl}
                    x={(-0.24 * s).toFixed(2)}
                    y={(-0.28 * s).toFixed(2)}
                    width={(0.48 * s).toFixed(2)}
                    height={(0.56 * s).toFixed(2)}
                  />
                ) : (
                  <circle
                    cx="0"
                    cy="0"
                    r="14"
                    fill="#1E293B"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                ))}
            </g>
          </g>
        )}
      </svg>

      {/* Fit button when zoomed in */}
      {scale > 1.05 && (
        <div className="pointer-events-auto absolute bottom-3 left-3 z-10">
          <button
            type="button"
            data-testid="board-fit-btn"
            onClick={resetFit}
            aria-label="Fit board to view"
            className="font-display rounded-[6px] border-2 border-white bg-[#F6F1E4] px-3 py-1 text-xs font-extrabold text-slate-900 shadow-md hover:bg-white"
          >
            Fit
          </button>
        </div>
      )}
    </div>
  );
}
