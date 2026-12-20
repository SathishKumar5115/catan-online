import { z } from 'zod';
import type { BoardLayout, FiveSixRule, ResourceMap } from './constants.js';
import type { Phase } from './types.js';

export const SEAT_COLORS = [
  'red',
  'blue',
  'orange',
  'white',
  'green',
  'brown',
] as const;
export type SeatColor = (typeof SEAT_COLORS)[number];
export const SeatColorSchema = z.enum(SEAT_COLORS);

export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 24;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const LEADERBOARD_WIN_RATE_MIN_GAMES = 5;
export const SHARED_ACCOUNT_NOTICE =
  'This account also works in Night of the Ninja.';
export const FORMER_PLAYER_NAME = 'Former player';

export const UsernameSchema = z
  .string()
  .trim()
  .min(
    MIN_USERNAME_LENGTH,
    `Username must be at least ${MIN_USERNAME_LENGTH} characters.`,
  )
  .max(
    MAX_USERNAME_LENGTH,
    `Username must be at most ${MAX_USERNAME_LENGTH} characters.`,
  )
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    'Username may only contain letters, numbers, underscores, and hyphens.',
  );

export const PasswordSchema = z
  .string()
  .min(
    MIN_PASSWORD_LENGTH,
    `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
  )
  .max(
    MAX_PASSWORD_LENGTH,
    `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
  );

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name cannot be empty.')
  .max(32, 'Display name must be at most 32 characters.');

export const SignupRequestSchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  /** Optional public display name; if omitted, server assigns a neutral default so login username is never exposed */
  displayName: DisplayNameSchema.optional(),
});

export const LoginRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Username is required.')
    .max(MAX_USERNAME_LENGTH),
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(MAX_PASSWORD_LENGTH),
});

export const UpdateProfileRequestSchema = z
  .object({
    displayName: DisplayNameSchema.optional(),
    preferredColor: SeatColorSchema.optional(),
  })
  .refine(
    (data) =>
      data.displayName !== undefined || data.preferredColor !== undefined,
    { message: 'Provide at least displayName or preferredColor to update.' },
  );

export const AdminResetPasswordRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Target username is required.')
    .max(MAX_USERNAME_LENGTH),
  newPassword: PasswordSchema,
});

export type SignupRequest = z.infer<typeof SignupRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type AdminResetPasswordRequest = z.infer<
  typeof AdminResetPasswordRequestSchema
>;

export interface CatanPlayerCareerStats {
  readonly gamesPlayed: number;
  readonly wins: number;
  /** Percentage 0..100 rounded to 1 decimal place */
  readonly winRate: number;
  readonly totalPoints: number;
  readonly longestRoadAwards: number;
  readonly largestArmyAwards: number;
}

export interface CatanRecentMatchSummary {
  readonly matchId: string;
  readonly playedAt: number;
  readonly seats: number;
  readonly layout: BoardLayout;
  readonly fiveSixRule: FiveSixRule;
  readonly winnerSeat: number;
  readonly turns: number;
  readonly durationMs: number;
  readonly mySeat: number;
  readonly won: boolean;
  readonly finalPoints: number;
  readonly victoryPointCards: number;
  readonly longestRoad: boolean;
  readonly largestArmy: boolean;
  readonly knightsPlayed: number;
  readonly resourcesGained: Readonly<Record<string, ResourceMap>>;
  readonly cardsLostDiscard: number;
  readonly cardsLostSteal: number;
  readonly roadsBuilt: number;
  readonly settlementsBuilt: number;
  readonly citiesBuilt: number;
}

export interface AuthUser {
  readonly id: string;
  readonly displayName: string;
  readonly preferredColor: SeatColor;
  readonly isAdmin: boolean;
}

export interface PublicProfile {
  readonly id: string;
  readonly displayName: string;
  readonly preferredColor: SeatColor;
  readonly createdAt: number;
  readonly stats: CatanPlayerCareerStats;
}

export interface MyStatsResponse {
  readonly stats: CatanPlayerCareerStats;
  readonly recentMatches: readonly CatanRecentMatchSummary[];
}

export interface LeaderboardEntry {
  readonly profileId: string;
  readonly displayName: string;
  readonly preferredColor: SeatColor;
  readonly gamesPlayed: number;
  readonly wins: number;
  /** Percentage 0..100 rounded to 1 decimal place */
  readonly winRate: number;
  readonly totalPoints: number;
  readonly longestRoadAwards: number;
  readonly largestArmyAwards: number;
}

export type LeaderboardSort = 'wins' | 'winRate';

export interface LeaderboardResponse {
  readonly sort: LeaderboardSort;
  readonly minGamesForWinRate: number;
  readonly entries: readonly LeaderboardEntry[];
}

export type RoomRegistryStatus =
  | 'LOBBY'
  | 'IN_PROGRESS'
  | 'GAME_OVER'
  | 'ENDED_BY_HOST'
  | 'CLOSED'
  | 'EXPIRED';

export interface AdminRoomPlayerInfo {
  readonly name: string;
  readonly color: SeatColor;
  readonly connected: boolean;
  readonly isHost: boolean;
}

/** Public-only room summary for the Admin page (never includes hands, deck, or seeds). */
export interface AdminRoomInfo {
  readonly roomCode: string;
  readonly status: 'LOBBY' | 'IN_PROGRESS' | 'GAME_OVER' | 'ENDED_BY_HOST';
  readonly phase: Phase;
  readonly turnNumber: number;
  readonly playerCount: number;
  readonly players: readonly AdminRoomPlayerInfo[];
  readonly createdAt: number;
  readonly lastActivityAt: number;
  /** True for admin-only sandbox test tables (shown with a sandbox tag in the admin list only). */
  readonly sandbox?: boolean;
}

export interface RoomStatusResponse {
  readonly exists: boolean;
  readonly roomCode: string;
  readonly status: RoomRegistryStatus | 'NOT_FOUND';
  readonly phase?: Phase;
  readonly playerCount?: number;
  readonly maxPlayers: number;
  /** Populated when the requesting player/browser already has an active seat in another room */
  readonly activeRoomCode?: string | null;
}
