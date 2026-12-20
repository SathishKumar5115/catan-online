import type {
  BoardLayout,
  DevCardType,
  FiveSixRule,
  HarborType,
  Resource,
  ResourceMap,
  Terrain,
} from './constants.js';

export type Phase =
  | 'lobby'
  | 'setupSettlement'
  | 'setupRoad'
  | 'beforeRoll'
  | 'discard'
  | 'moveRobber'
  | 'steal'
  | 'main'
  | 'freeRoads'
  | 'pairedAction'
  | 'specialBuild'
  | 'gameOver';

export type ReturnPhase = 'beforeRoll' | 'main' | 'pairedAction';

export interface GameConfig {
  readonly seats: number;
  readonly layout: BoardLayout;
  readonly fiveSixRule: FiveSixRule;
  readonly seed: number;
}

export interface HexTile {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly terrain: Terrain;
  readonly token: number | null;
}

export interface HarborSlot {
  readonly edgeId: string;
  readonly corners: readonly [string, string];
  readonly type: HarborType;
}

export interface BoardTopology {
  readonly layout: BoardLayout;
  readonly hexIds: readonly string[];
  readonly cornerIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly hexCorners: Readonly<Record<string, readonly string[]>>;
  readonly hexNeighbors: Readonly<Record<string, readonly string[]>>;
  readonly cornerHexes: Readonly<Record<string, readonly string[]>>;
  readonly cornerNeighbors: Readonly<Record<string, readonly string[]>>;
  readonly cornerEdges: Readonly<Record<string, readonly string[]>>;
  readonly edgeCorners: Readonly<Record<string, readonly [string, string]>>;
  readonly edgeHexes: Readonly<Record<string, readonly string[]>>;
  readonly coastalEdges: readonly string[];
}

export interface BoardState {
  readonly layout: BoardLayout;
  readonly hexes: readonly HexTile[];
  readonly harbors: readonly HarborSlot[];
  readonly cornerHarbors: Readonly<Record<string, HarborType>>;
  readonly topology: BoardTopology;
}

export interface Building {
  readonly seat: number;
  readonly kind: 'settlement' | 'city';
}

export interface DevCardInstance {
  readonly id: string;
  readonly type: DevCardType;
  readonly boughtTurn: number;
  readonly boughtEpoch: number;
}

export interface PlayerPiecesLeft {
  readonly settlements: number;
  readonly cities: number;
  readonly roads: number;
}

export interface PlayerState {
  readonly seat: number;
  readonly resources: ResourceMap;
  readonly devCards: readonly DevCardInstance[];
  readonly knightsPlayed: number;
  readonly piecesLeft: PlayerPiecesLeft;
  readonly publicPoints: number;
  readonly totalPoints: number;
  readonly specialBuildFlag: boolean;
}

export interface TradeCounter {
  readonly give: ResourceMap;
  readonly ask: ResourceMap;
}

export type TradeResponse =
  | 'pending'
  | 'accepted'
  | 'declined'
  | { readonly counter: TradeCounter };

export interface TradeOffer {
  readonly id: string;
  readonly fromSeat: number;
  readonly toSeats: readonly number[];
  readonly give: ResourceMap;
  readonly ask: ResourceMap;
  readonly askWildcard: number;
  readonly responses: Readonly<Record<number, TradeResponse>>;
}

export interface AwardState {
  readonly holder: number | null;
  readonly length: number;
}

export interface PlayerMatchStats {
  readonly gainedBySource: {
    readonly setup: ResourceMap;
    readonly production: ResourceMap;
    readonly bankTrade: ResourceMap;
    readonly playerTrade: ResourceMap;
    readonly steal: ResourceMap;
    readonly monopoly: ResourceMap;
    readonly yearOfPlenty: ResourceMap;
  };
  readonly lostToDiscard: ResourceMap;
  readonly lostToSteal: ResourceMap;
  readonly piecesBuilt: {
    readonly roads: number;
    readonly settlements: number;
    readonly cities: number;
  };
  readonly devCardsBought: number;
}

export interface MatchStats {
  readonly diceHistogram: Readonly<Record<number, number>>;
  readonly players: Readonly<Record<number, PlayerMatchStats>>;
}

export type GameEventPayload =
  | { readonly type: 'gameStarted'; readonly layout: BoardLayout; readonly seats: number }
  | { readonly type: 'setupSettlement'; readonly seat: number; readonly cornerId: string; readonly resources: ResourceMap }
  | { readonly type: 'setupRoad'; readonly seat: number; readonly edgeId: string }
  | { readonly type: 'diceRolled'; readonly seat: number; readonly die1: number; readonly die2: number; readonly total: number }
  | { readonly type: 'production'; readonly payouts: Readonly<Record<number, ResourceMap>>; readonly shortages: readonly Resource[] }
  | { readonly type: 'discarded'; readonly seat: number; readonly cards: ResourceMap }
  | { readonly type: 'robberMoved'; readonly seat: number; readonly hexId: string }
  | { readonly type: 'steal'; readonly thief: number; readonly victim: number; readonly resource: Resource }
  | { readonly type: 'builtRoad'; readonly seat: number; readonly edgeId: string; readonly free: boolean }
  | { readonly type: 'builtSettlement'; readonly seat: number; readonly cornerId: string }
  | { readonly type: 'upgradedCity'; readonly seat: number; readonly cornerId: string }
  | { readonly type: 'boughtDevCard'; readonly seat: number }
  | { readonly type: 'playedKnight'; readonly seat: number; readonly knightsPlayed: number }
  | { readonly type: 'playedRoadBuilding'; readonly seat: number }
  | { readonly type: 'playedYearOfPlenty'; readonly seat: number; readonly resources: readonly Resource[] }
  | { readonly type: 'playedMonopoly'; readonly seat: number; readonly resource: Resource; readonly takenBySeat: Readonly<Record<number, number>>; readonly totalTaken: number }
  | { readonly type: 'bankTrade'; readonly seat: number; readonly give: Resource; readonly giveCount: number; readonly receive: Resource }
  | { readonly type: 'tradeProposed'; readonly offerId: string; readonly fromSeat: number; readonly toSeats: readonly number[]; readonly give: ResourceMap; readonly ask: ResourceMap; readonly askWildcard: number }
  | { readonly type: 'tradeResponded'; readonly offerId: string; readonly seat: number; readonly response: TradeResponse }
  | { readonly type: 'tradeCompleted'; readonly offerId: string; readonly fromSeat: number; readonly partnerSeat: number; readonly fromGave: ResourceMap; readonly partnerGave: ResourceMap }
  | { readonly type: 'tradeCancelled'; readonly offerId: string; readonly fromSeat: number }
  | { readonly type: 'longestRoadChanged'; readonly holder: number | null; readonly length: number }
  | { readonly type: 'largestArmyChanged'; readonly holder: number | null; readonly length: number }
  | { readonly type: 'turnEnded'; readonly seat: number }
  | { readonly type: 'pairedActionStarted'; readonly seat: number }
  | { readonly type: 'pairedActionEnded'; readonly seat: number }
  | { readonly type: 'specialBuildStarted'; readonly seat: number }
  | { readonly type: 'specialBuildEnded'; readonly seat: number }
  | { readonly type: 'gameOver'; readonly winner: number; readonly points: Readonly<Record<number, number>> };

export type PublicGameEventPayload =
  | Exclude<GameEventPayload, { readonly type: 'steal' }>
  | {
      readonly type: 'steal';
      readonly thief: number;
      readonly victim: number;
      readonly resource: Resource | null;
    };

export interface GameLogEntry {
  readonly id: number;
  readonly turn: number;
  readonly audience: 'all' | readonly number[];
  readonly payload: GameEventPayload;
}

export interface PublicLogEntry {
  readonly id: number;
  readonly turn: number;
  readonly payload: PublicGameEventPayload;
}

export interface GameState {
  readonly config: GameConfig;
  readonly board: BoardState;
  readonly roads: Readonly<Record<string, number>>;
  readonly buildings: Readonly<Record<string, Building>>;
  readonly robberHexId: string;
  readonly bank: ResourceMap;
  readonly devDeck: readonly DevCardType[];
  readonly players: readonly PlayerState[];
  readonly phase: Phase;
  readonly turnNumber: number;
  readonly actionEpoch: number;
  readonly currentPlayer: number;
  readonly activeSeat: number;
  readonly player2Seat: number | null;
  readonly setupOrder: readonly number[];
  readonly setupIndex: number;
  readonly lastSetupCornerId: string | null;
  readonly lastRoll: readonly [number, number] | null;
  readonly devCardPlayedThisEpoch: boolean;
  readonly pendingDiscards: Readonly<Record<number, number>>;
  readonly stealCandidates: readonly number[];
  readonly robberReturnPhase: ReturnPhase | null;
  readonly freeRoadsRemaining: number;
  readonly freeRoadsReturnPhase: ReturnPhase | null;
  readonly specialBuildQueue: readonly number[];
  readonly currentTrade: TradeOffer | null;
  readonly nextOfferSeq: number;
  readonly nextDevCardSeq: number;
  readonly longestRoad: AwardState;
  readonly largestArmy: AwardState;
  readonly winner: number | null;
  readonly log: readonly GameLogEntry[];
  readonly stats: MatchStats;
  readonly rngSeed: number;
  readonly stepId: number;
  /** Sandbox-only: next ROLL_DICE uses these dice once, then clears. Never set in normal games. */
  readonly forcedNextRoll?: readonly [number, number] | null;
  /** Sandbox-only: true when a sandbox grant bypassed bank/dev-deck conservation. */
  readonly sandboxBankBypassed?: boolean;
}

export interface PublicPlayerView {
  readonly seat: number;
  readonly resourceCount: number;
  readonly devCardCount: number;
  readonly knightsPlayed: number;
  readonly piecesLeft: PlayerPiecesLeft;
  readonly publicPoints: number;
  readonly longestRoadLength: number;
  readonly specialBuildFlag: boolean;
  readonly totalPoints?: number;
  readonly victoryPointCards?: number;
}

export interface ViewerDevCard {
  readonly id: string;
  readonly type: DevCardType;
  readonly boughtTurn: number;
  readonly playableNow: boolean;
}

export interface ViewerHand {
  readonly seat: number;
  readonly resources: ResourceMap;
  readonly devCards: readonly ViewerDevCard[];
  readonly totalPoints: number;
}

export interface PlayerView {
  readonly config: {
    readonly seats: number;
    readonly layout: BoardLayout;
    readonly fiveSixRule: FiveSixRule;
  };
  readonly board: BoardState;
  readonly roads: Readonly<Record<string, number>>;
  readonly buildings: Readonly<Record<string, Building>>;
  readonly robberHexId: string;
  readonly bank: ResourceMap;
  readonly devDeckCount: number;
  readonly players: readonly PublicPlayerView[];
  readonly self: ViewerHand | null;
  readonly phase: Phase;
  readonly turnNumber: number;
  readonly currentPlayer: number;
  readonly activeSeat: number;
  readonly player2Seat: number | null;
  readonly lastRoll: readonly [number, number] | null;
  readonly pendingDiscards: Readonly<Record<number, number>>;
  readonly stealCandidates: readonly number[];
  readonly freeRoadsRemaining: number;
  readonly specialBuildQueue: readonly number[];
  readonly currentTrade: TradeOffer | null;
  readonly longestRoad: AwardState;
  readonly largestArmy: AwardState;
  readonly winner: number | null;
  readonly log: readonly PublicLogEntry[];
  readonly diceHistogram: Readonly<Record<number, number>>;
  readonly finalStats: Readonly<Record<number, PlayerMatchStats>> | null;
  readonly stepId: number;
}
