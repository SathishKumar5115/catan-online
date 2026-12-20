import { z } from 'zod';
import { RESOURCES } from './constants.js';

export const ResourceSchema = z.enum(RESOURCES);

export const ResourceMapSchema = z.object({
  lumber: z.number().int().min(0),
  brick: z.number().int().min(0),
  wool: z.number().int().min(0),
  grain: z.number().int().min(0),
  ore: z.number().int().min(0),
});

export const SeatSchema = z.number().int().min(0).max(5);
export const StepIdSchema = z.number().int().min(0);

export const TradeCounterSchema = z.object({
  give: ResourceMapSchema,
  ask: ResourceMapSchema,
});

export const TradeResponseInputSchema = z.union([
  z.literal('accept'),
  z.literal('decline'),
  z.object({ counter: TradeCounterSchema }),
]);

export const ActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('START_GAME'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLACE_SETTLEMENT'),
    seat: SeatSchema,
    cornerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLACE_ROAD'),
    seat: SeatSchema,
    edgeId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('UPGRADE_CITY'),
    seat: SeatSchema,
    cornerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('BUY_DEV_CARD'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('ROLL_DICE'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('DISCARD'),
    seat: SeatSchema,
    cards: ResourceMapSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('MOVE_ROBBER'),
    seat: SeatSchema,
    hexId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('STEAL'),
    seat: SeatSchema,
    victimSeat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_KNIGHT'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_ROAD_BUILDING'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_YEAR_OF_PLENTY'),
    seat: SeatSchema,
    resources: z.array(ResourceSchema).min(1).max(2),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PLAY_MONOPOLY'),
    seat: SeatSchema,
    resource: ResourceSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('BANK_TRADE'),
    seat: SeatSchema,
    give: ResourceSchema,
    receive: ResourceSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('PROPOSE_TRADE'),
    seat: SeatSchema,
    give: ResourceMapSchema,
    ask: ResourceMapSchema,
    askWildcard: z.number().int().min(0).default(0),
    toSeats: z.array(SeatSchema).optional(),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('RESPOND_TRADE'),
    seat: SeatSchema,
    offerId: z.string().min(1),
    response: TradeResponseInputSchema,
  }),
  z.object({
    type: z.literal('CONFIRM_TRADE'),
    seat: SeatSchema,
    offerId: z.string().min(1),
    partnerSeat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('CANCEL_TRADE'),
    seat: SeatSchema,
    offerId: z.string().min(1),
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('END_TURN'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('END_PAIRED_ACTION'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
  z.object({
    type: z.literal('FLAG_SPECIAL_BUILD'),
    seat: SeatSchema,
  }),
  z.object({
    type: z.literal('UNFLAG_SPECIAL_BUILD'),
    seat: SeatSchema,
  }),
  z.object({
    type: z.literal('END_SPECIAL_BUILD'),
    seat: SeatSchema,
    stepId: StepIdSchema,
  }),
]);

export type GameAction = z.infer<typeof ActionSchema>;

export type TradeResponseInput = z.infer<typeof TradeResponseInputSchema>;

export interface LegalActionsResult {
  readonly actions: readonly GameAction[];
  readonly mustDiscard?: number;
  readonly canProposeTrade?: boolean;
  readonly canCounterOfferId?: string;
}

export type ApplyActionResult<TState, TEvent> =
  | { readonly ok: true; readonly state: TState; readonly events: readonly TEvent[] }
  | { readonly ok: false; readonly error: string };
