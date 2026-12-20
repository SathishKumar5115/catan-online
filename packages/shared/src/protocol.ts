import { z } from 'zod';
import {
  DisplayNameSchema,
  SeatColorSchema,
  type SeatColor,
} from './accounts.js';
import {
  ResourceMapSchema,
  ResourceSchema,
  SeatSchema,
  StepIdSchema,
  TradeResponseInputSchema,
  type LegalActionsResult,
} from './actions.js';
import {
  DEV_CARD_TYPES,
  type DevCardType,
  type FiveSixRule,
  type ResourceMap,
} from './constants.js';
import type { PlayerView, ViewerDevCard } from './types.js';

export const DevCardTypeSchema = z.enum(DEV_CARD_TYPES);

export const SandboxJumpTargetSchema = z.enum([
  'setupDone',
  'discard',
  'canTradeAndBuild',
  'canBankTrade',
  'hasPlayableDev',
  'nearWin',
  'gameOver',
]);
export type SandboxJumpTarget = z.infer<typeof SandboxJumpTargetSchema>;

export const MAX_WS_MESSAGE_BYTES = 8 * 1024; // 8 KB
export const MAX_ROOM_MEMBERS = 6;
export const MIN_ROOM_MEMBERS = 3;
export const MAX_CHAT_TEXT_LENGTH = 200;
export const MAX_CHAT_HISTORY = 100;

export const ChatTextSchema = z
  .string()
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, 'Chat message cannot be empty.')
      .max(
        MAX_CHAT_TEXT_LENGTH,
        `Chat message must be at most ${MAX_CHAT_TEXT_LENGTH} characters.`,
      )
      .refine(
        (s) => !/[\x00-\x1F\x7F]/.test(s),
        'Chat message cannot contain control characters.',
      ),
  );

export const FiveSixRuleSchema = z.enum(['paired', 'specialBuild']);
export const TURN_TIMER_OPTIONS = [null, 15, 30, 60, 120] as const;
export type TurnTimerOption = (typeof TURN_TIMER_OPTIONS)[number];
export const TurnTimerSchema = z.union([
  z.null(),
  z.literal(15),
  z.literal(30),
  z.literal(60),
  z.literal(120),
]);

export const RoomSettingsSchema = z.object({
  fiveSixRule: FiveSixRuleSchema,
  turnTimer: TurnTimerSchema,
});

export type RoomSettings = z.infer<typeof RoomSettingsSchema>;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  fiveSixRule: 'paired',
  turnTimer: 60,
};

export const UpdateRoomSettingsSchema = z.object({
  fiveSixRule: FiveSixRuleSchema.optional(),
  turnTimer: TurnTimerSchema.optional(),
});

export type UpdateRoomSettings = z.infer<typeof UpdateRoomSettingsSchema>;

/**
 * Normalizes legacy stored room settings (e.g. Milestone 2 rooms with `turnTimer: 90`
 * or removed `setupTimer` / `quickTimer` / `pauseOffersDefault` fields) cleanly.
 */
export function normalizeRoomSettings(raw: unknown): RoomSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ROOM_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const fiveSixRule =
    obj.fiveSixRule === 'specialBuild' ? 'specialBuild' : 'paired';
  const rawTimer = obj.turnTimer;
  let turnTimer: TurnTimerOption = DEFAULT_ROOM_SETTINGS.turnTimer;
  if (rawTimer === null) {
    turnTimer = null;
  } else if (
    rawTimer === 15 ||
    rawTimer === 30 ||
    rawTimer === 60 ||
    rawTimer === 120
  ) {
    turnTimer = rawTimer;
  } else if (rawTimer === 90) {
    turnTimer = 60;
  }
  return { fiveSixRule, turnTimer };
}

/**
 * Client-supplied action payload inside `{ type: 'ACTION', action }`.
 * `seat` is optional and ALWAYS overwritten by the server from the connection's seat.
 */
export const ClientGameActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PLACE_SETTLEMENT'),
    seat: SeatSchema.optional(),
    cornerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLACE_ROAD'),
    seat: SeatSchema.optional(),
    edgeId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('UPGRADE_CITY'),
    seat: SeatSchema.optional(),
    cornerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('BUY_DEV_CARD'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('ROLL_DICE'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('DISCARD'),
    seat: SeatSchema.optional(),
    cards: ResourceMapSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('MOVE_ROBBER'),
    seat: SeatSchema.optional(),
    hexId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('STEAL'),
    seat: SeatSchema.optional(),
    victimSeat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_KNIGHT'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_ROAD_BUILDING'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_YEAR_OF_PLENTY'),
    seat: SeatSchema.optional(),
    resources: z.array(ResourceSchema).min(1).max(2),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_MONOPOLY'),
    seat: SeatSchema.optional(),
    resource: ResourceSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('BANK_TRADE'),
    seat: SeatSchema.optional(),
    give: ResourceSchema,
    receive: ResourceSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PROPOSE_TRADE'),
    seat: SeatSchema.optional(),
    give: ResourceMapSchema,
    ask: ResourceMapSchema,
    askWildcard: z.number().int().min(0).default(0),
    toSeats: z.array(SeatSchema).optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('RESPOND_TRADE'),
    seat: SeatSchema.optional(),
    offerId: z.string().min(1),
    response: TradeResponseInputSchema,
  }),
  z.object({
    type: z.literal('CONFIRM_TRADE'),
    seat: SeatSchema.optional(),
    offerId: z.string().min(1),
    partnerSeat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('CANCEL_TRADE'),
    seat: SeatSchema.optional(),
    offerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('END_TURN'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('END_PAIRED_ACTION'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('FLAG_SPECIAL_BUILD'),
    seat: SeatSchema.optional(),
  }),
  z.object({
    type: z.literal('UNFLAG_SPECIAL_BUILD'),
    seat: SeatSchema.optional(),
  }),
  z.object({
    type: z.literal('END_SPECIAL_BUILD'),
    seat: SeatSchema.optional(),
    stepId: StepIdSchema,
  }),
]);

export type ClientGameAction = z.infer<typeof ClientGameActionSchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('HELLO'),
    sessionToken: z.string().trim().min(6).max(128).optional(),
    rejoinCode: z.string().trim().min(4).max(16).optional(),
  }),
  z.object({
    type: z.literal('JOIN'),
    name: DisplayNameSchema,
    color: SeatColorSchema,
  }),
  z.object({
    type: z.literal('LEAVE'),
  }),
  z.object({
    type: z.literal('KICK'),
    memberId: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal('UPDATE_SETTINGS'),
    settings: UpdateRoomSettingsSchema,
  }),
  z.object({
    type: z.literal('TOGGLE_READY'),
    ready: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('START'),
  }),
  z.object({
    type: z.literal('ACTION'),
    action: ClientGameActionSchema,
  }),
  z.object({
    type: z.literal('SET_PAUSE_OFFERS'),
    paused: z.boolean(),
  }),
  z.object({
    type: z.literal('PAUSE'),
  }),
  z.object({
    type: z.literal('RESUME'),
  }),
  z.object({
    type: z.literal('SET_AUTOPILOT'),
    seat: SeatSchema,
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal('END_GAME'),
  }),
  z.object({
    type: z.literal('REMATCH'),
  }),
  z.object({
    type: z.literal('SYNC'),
  }),
  z.object({
    type: z.literal('PING'),
    ts: z.number().finite().optional(),
  }),
  z.object({
    type: z.literal('CHAT'),
    text: ChatTextSchema,
  }),
  // Sandbox-only client messages (refused in normal rooms and from non-owner connections)
  z.object({
    type: z.literal('SANDBOX_ADD_DUMMY'),
    name: DisplayNameSchema.optional(),
    color: SeatColorSchema.optional(),
  }),
  z.object({
    type: z.literal('SANDBOX_REMOVE_DUMMY'),
    memberId: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal('SANDBOX_SET_KEEP_ORDER'),
    keepLobbyOrder: z.boolean(),
  }),
  z.object({
    type: z.literal('SANDBOX_SET_SEAT'),
    seat: SeatSchema,
  }),
  z.object({
    type: z.literal('SANDBOX_SET_SEE_ALL'),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal('SANDBOX_GRANT'),
    seat: SeatSchema,
    resource: ResourceSchema,
    delta: z
      .number()
      .int()
      .min(-24)
      .max(24)
      .refine((n) => n !== 0, 'Delta must be non-zero.'),
    bypassBank: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('SANDBOX_GIVE_DEV_CARD'),
    seat: SeatSchema,
    cardType: DevCardTypeSchema,
    bypassBank: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('SANDBOX_SET_NEXT_ROLL'),
    dice: z
      .tuple([z.number().int().min(1).max(6), z.number().int().min(1).max(6)])
      .nullable(),
  }),
  z.object({
    type: z.literal('SANDBOX_MOVE_ROBBER'),
    hexId: z.string().min(1).max(16),
  }),
  z.object({
    type: z.literal('SANDBOX_JUMP_TO'),
    target: SandboxJumpTargetSchema,
  }),
  z.object({
    type: z.literal('SANDBOX_RESET'),
    sameBoard: z.boolean(),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export type RoomStage =
  | 'LOBBY'
  | 'IN_PROGRESS'
  | 'GAME_OVER'
  | 'ENDED_BY_HOST'
  | 'CLOSED'
  | 'EXPIRED';

export interface PublicRoomMember {
  readonly memberId: string;
  readonly name: string;
  readonly color: SeatColor;
  readonly seat: number | null;
  readonly isHost: boolean;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly autopilot: boolean;
  readonly pauseOffers: boolean;
  readonly isLoggedIn: boolean;
  readonly isDummy?: boolean;
}

export interface RoomSystemNotice {
  readonly id: number;
  readonly at: number;
  readonly seat: number | null;
  readonly message: string;
}

export interface RoomChatMessage {
  readonly id: number;
  readonly at: number;
  readonly seat: number | null;
  readonly memberId: string;
  readonly name: string;
  readonly text: string;
}

export interface PublicRoomInfo {
  readonly roomCode: string;
  readonly stage: RoomStage;
  readonly settings: RoomSettings;
  readonly showFiveSixRule: boolean;
  readonly canStart: boolean;
  readonly startDisabledReason: string | null;
  readonly paused: boolean;
  readonly spectatorCount: number;
  readonly members: readonly PublicRoomMember[];
  readonly notices: readonly RoomSystemNotice[];
  readonly chat: readonly RoomChatMessage[];
  readonly isSandbox?: boolean;
  readonly keepLobbyOrder?: boolean;
}

export interface ViewerIdentity {
  readonly memberId: string | null;
  readonly seat: number | null;
  readonly isHost: boolean;
  readonly isSpectator: boolean;
  readonly rejoinCode: string | null;
  readonly isSandboxOwner?: boolean;
}

export interface SandboxSeatSecrets {
  readonly seat: number;
  readonly resources: ResourceMap;
  readonly devCards: readonly ViewerDevCard[];
  readonly publicPoints: number;
  readonly totalPoints: number;
  readonly victoryPointCards: number;
}

export interface SandboxStateSnapshot {
  readonly seats: readonly SandboxSeatSecrets[];
  readonly devDeck: readonly DevCardType[];
  readonly robberHexId: string;
  readonly forcedNextRoll: readonly [number, number] | null;
  readonly bankBypassed: boolean;
}

export interface SeatDeadlineInfo {
  readonly seat: number;
  readonly deadlineAt: number;
  readonly remainingMs: number;
  readonly totalMs?: number;
}

export interface RoomDeadlineInfo {
  readonly nextAt: number | null;
  readonly paused: boolean;
  readonly seats: readonly SeatDeadlineInfo[];
}

export type ServerMessage =
  | {
      readonly type: 'ROOM';
      readonly room: PublicRoomInfo;
      readonly you: ViewerIdentity;
    }
  | {
      readonly type: 'STATE';
      readonly view: PlayerView;
      readonly legal: LegalActionsResult | null;
      readonly room: PublicRoomInfo;
      readonly you: ViewerIdentity;
      readonly deadline: RoomDeadlineInfo | null;
      readonly deadlineTotalMs?: number | null;
    }
  | {
      readonly type: 'ACTION_REJECTED';
      readonly error: string;
      readonly stepId: number;
    }
  | {
      readonly type: 'ERROR';
      readonly code: string;
      readonly error: string;
    }
  | {
      readonly type: 'SANDBOX_STATE';
      readonly sandboxState: SandboxStateSnapshot;
    }
  | {
      readonly type: 'PONG';
      readonly ts?: number;
      readonly serverTime: number;
    };

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM'),
    room: z.unknown(),
    you: z.unknown(),
  }),
  z.object({
    type: z.literal('STATE'),
    view: z.unknown(),
    legal: z.unknown(),
    room: z.unknown(),
    you: z.unknown(),
    deadline: z.unknown(),
    deadlineTotalMs: z.number().nullable().optional(),
  }),
  z.object({
    type: z.literal('SANDBOX_STATE'),
    sandboxState: z.unknown(),
  }),
  z.object({
    type: z.literal('ACTION_REJECTED'),
    error: z.string(),
    stepId: z.number().int().min(0),
  }),
  z.object({
    type: z.literal('ERROR'),
    code: z.string(),
    error: z.string(),
  }),
  z.object({
    type: z.literal('PONG'),
    ts: z.number().optional(),
    serverTime: z.number(),
  }),
]);

export type { FiveSixRule };
