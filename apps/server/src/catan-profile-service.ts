import {
  FORMER_PLAYER_NAME,
  LEADERBOARD_WIN_RATE_MIN_GAMES,
  SEAT_COLORS,
  totalResources,
  type BoardLayout,
  type CatanPlayerCareerStats,
  type CatanRecentMatchSummary,
  type FiveSixRule,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type LeaderboardSort,
  type MyStatsResponse,
  type PlayerMatchStats,
  type PublicProfile,
  type ResourceMap,
  type SeatColor,
} from '@catan/shared';
import type {
  AccountsService,
  D1LikeDatabase,
} from './accounts-service.js';
import { generateMatchId, randomPreferredColor } from './password.js';

export interface MatchSeatStatCommit {
  readonly seat: number;
  readonly accountId: string | null;
  readonly displayName: string;
  readonly finalPoints: number;
  readonly victoryPointCards: number;
  readonly longestRoad: boolean;
  readonly largestArmy: boolean;
  readonly knightsPlayed: number;
  readonly stats: PlayerMatchStats;
}

export interface MatchRecordCommit {
  readonly playedAt: number;
  readonly seats: number;
  readonly layout: BoardLayout;
  readonly fiveSixRule: FiveSixRule;
  readonly winnerSeat: number;
  readonly turns: number;
  readonly durationMs: number;
  readonly players: readonly MatchSeatStatCommit[];
}

interface CareerStatsRow {
  games_played: number;
  wins: number;
  total_points: number;
  longest_road_awards: number;
  largest_army_awards: number;
}

interface RecentMatchRow {
  match_id: string;
  played_at: number;
  seats: number;
  layout: string;
  five_six_rule: string;
  winner_seat: number;
  turns: number;
  duration_ms: number;
  seat: number;
  final_points: number;
  victory_point_cards: number;
  longest_road: number;
  largest_army: number;
  knights_played: number;
  resources_gained_json: string;
  cards_lost_discard: number;
  cards_lost_steal: number;
  roads_built: number;
  settlements_built: number;
  cities_built: number;
}

interface LeaderboardStatsRow {
  user_id: string;
  preferred_color: string | null;
  games_played: number;
  wins: number;
  total_points: number;
  longest_road_awards: number;
  largest_army_awards: number;
}

function computeWinRate(wins: number, gamesPlayed: number): number {
  if (gamesPlayed <= 0) return 0;
  return Math.round((wins / gamesPlayed) * 1000) / 10;
}

function emptyCareerStats(): CatanPlayerCareerStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    winRate: 0,
    totalPoints: 0,
    longestRoadAwards: 0,
    largestArmyAwards: 0,
  };
}

function isValidSeatColor(val: string | null | undefined): val is SeatColor {
  return (
    typeof val === 'string' &&
    (SEAT_COLORS as readonly string[]).includes(val)
  );
}

/**
 * Catan-only profile colour & match/career stats service backed strictly by Catan's `DB` binding.
 * Never queries or modifies Night of the Ninja's `ACCOUNTS` database directly; cross-DB display names
 * are fetched via `AccountsService.getDisplayNamesByIds` (one query per page).
 */
export class CatanProfileService {
  private readonly db: D1LikeDatabase;
  private readonly now: () => number;

  constructor(options: { readonly db: D1LikeDatabase; readonly now?: () => number }) {
    this.db = options.db;
    this.now = options.now ?? (() => Date.now());
  }

  async getPreferredColor(userId: string): Promise<SeatColor> {
    const row = await this.db
      .prepare('SELECT preferred_color FROM catan_profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ preferred_color: string }>();
    if (isValidSeatColor(row?.preferred_color)) {
      return row.preferred_color;
    }
    return randomPreferredColor();
  }

  async setPreferredColor(userId: string, color: SeatColor): Promise<SeatColor> {
    const nowMs = this.now();
    await this.db
      .prepare(
        `INSERT INTO catan_profiles (user_id, preferred_color, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           preferred_color = excluded.preferred_color,
           updated_at = excluded.updated_at`,
      )
      .bind(userId, color, nowMs)
      .run();
    return color;
  }

  async getCareerStats(userId: string): Promise<CatanPlayerCareerStats> {
    const row = await this.db
      .prepare(
        `SELECT games_played, wins, total_points, longest_road_awards, largest_army_awards
         FROM catan_player_stats WHERE user_id = ?`,
      )
      .bind(userId)
      .first<CareerStatsRow>();

    if (!row) return emptyCareerStats();
    return {
      gamesPlayed: row.games_played,
      wins: row.wins,
      winRate: computeWinRate(row.wins, row.games_played),
      totalPoints: row.total_points,
      longestRoadAwards: row.longest_road_awards,
      largestArmyAwards: row.largest_army_awards,
    };
  }

  async getMyStats(userId: string, limit = 20): Promise<MyStatsResponse> {
    const stats = await this.getCareerStats(userId);
    const clamped = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.db
      .prepare(
        `SELECT m.id AS match_id, m.played_at, m.seats, m.layout, m.five_six_rule,
                m.winner_seat, m.turns, m.duration_ms,
                mp.seat, mp.final_points, mp.victory_point_cards, mp.longest_road,
                mp.largest_army, mp.knights_played, mp.resources_gained_json,
                mp.cards_lost_discard, mp.cards_lost_steal,
                mp.roads_built, mp.settlements_built, mp.cities_built
         FROM catan_match_players mp
         INNER JOIN catan_matches m ON m.id = mp.match_id
         WHERE mp.user_id = ?
         ORDER BY m.played_at DESC
         LIMIT ?`,
      )
      .bind(userId, clamped)
      .all<RecentMatchRow>();

    const recentMatches: CatanRecentMatchSummary[] = (rows.results ?? []).map(
      (r) => {
        let resourcesGained: Record<string, ResourceMap> = {};
        try {
          resourcesGained = JSON.parse(r.resources_gained_json) as Record<
            string,
            ResourceMap
          >;
        } catch {
          resourcesGained = {};
        }
        return {
          matchId: r.match_id,
          playedAt: r.played_at,
          seats: r.seats,
          layout: r.layout as BoardLayout,
          fiveSixRule: r.five_six_rule as FiveSixRule,
          winnerSeat: r.winner_seat,
          turns: r.turns,
          durationMs: r.duration_ms,
          mySeat: r.seat,
          won: r.seat === r.winner_seat,
          finalPoints: r.final_points,
          victoryPointCards: r.victory_point_cards,
          longestRoad: r.longest_road === 1,
          largestArmy: r.largest_army === 1,
          knightsPlayed: r.knights_played,
          resourcesGained,
          cardsLostDiscard: r.cards_lost_discard,
          cardsLostSteal: r.cards_lost_steal,
          roadsBuilt: r.roads_built,
          settlementsBuilt: r.settlements_built,
          citiesBuilt: r.cities_built,
        };
      },
    );

    return { stats, recentMatches };
  }

  async getPublicProfile(
    accounts: AccountsService,
    profileId: string,
  ): Promise<PublicProfile | null> {
    const basic = await accounts.getUserBasicInfo(profileId);
    if (!basic) return null;

    const [preferredColor, stats] = await Promise.all([
      this.getPreferredColor(profileId),
      this.getCareerStats(profileId),
    ]);

    return {
      id: basic.id,
      displayName: basic.displayName,
      preferredColor,
      createdAt: basic.createdAt,
      stats,
    };
  }

  /**
   * Cross-database leaderboard: reads Catan stats + profile colours from `DB`, then fetches
   * display names from `ACCOUNTS` in one `WHERE id IN (...)` query. Missing users show as
   * `"Former player"` and never crash.
   */
  async getLeaderboard(
    accounts: AccountsService | null,
    sort: LeaderboardSort = 'wins',
    limit = 50,
  ): Promise<LeaderboardResponse> {
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const minGames = sort === 'winRate' ? LEADERBOARD_WIN_RATE_MIN_GAMES : 1;

    const orderBy =
      sort === 'winRate'
        ? '(CAST(s.wins AS REAL) / s.games_played) DESC, s.wins DESC, s.games_played ASC'
        : 's.wins DESC, (CAST(s.wins AS REAL) / s.games_played) DESC, s.games_played ASC';

    const queryResult = await this.db
      .prepare(
        `SELECT s.user_id, p.preferred_color,
                s.games_played, s.wins, s.total_points,
                s.longest_road_awards, s.largest_army_awards
         FROM catan_player_stats s
         LEFT JOIN catan_profiles p ON p.user_id = s.user_id
         WHERE s.games_played >= ?
         ORDER BY ${orderBy}
         LIMIT ?`,
      )
      .bind(minGames, clampedLimit)
      .all<LeaderboardStatsRow>();

    const rows = queryResult.results ?? [];
    const userIds = rows.map((r) => r.user_id);
    const names = accounts
      ? await accounts.getDisplayNamesByIds(userIds)
      : new Map<string, string>();

    const entries: LeaderboardEntry[] = rows.map((r) => ({
      profileId: r.user_id,
      displayName: names.get(r.user_id) ?? FORMER_PLAYER_NAME,
      preferredColor: isValidSeatColor(r.preferred_color)
        ? r.preferred_color
        : randomPreferredColor(),
      gamesPlayed: r.games_played,
      wins: r.wins,
      winRate: computeWinRate(r.wins, r.games_played),
      totalPoints: r.total_points,
      longestRoadAwards: r.longest_road_awards,
      largestArmyAwards: r.largest_army_awards,
    }));

    return {
      sort,
      minGamesForWinRate: LEADERBOARD_WIN_RATE_MIN_GAMES,
      entries,
    };
  }

  /**
   * Persists a completed match and updates career stats strictly in Catan's `DB`.
   * Only records if at least one seated player was logged in. Never stores hands or seeds.
   */
  async recordMatch(commit: MatchRecordCommit): Promise<string | null> {
    const loggedInPlayers = commit.players.filter((p) => p.accountId !== null);
    if (loggedInPlayers.length === 0) return null;

    const matchId = generateMatchId();
    const nowMs = this.now();

    await this.db
      .prepare(
        `INSERT INTO catan_matches (
           id, played_at, seats, layout, five_six_rule, winner_seat, turns, duration_ms
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        matchId,
        commit.playedAt,
        commit.seats,
        commit.layout,
        commit.fiveSixRule,
        commit.winnerSeat,
        commit.turns,
        commit.durationMs,
      )
      .run();

    for (const p of commit.players) {
      const discardLost = totalResources(p.stats.lostToDiscard);
      const stealLost = totalResources(p.stats.lostToSteal);

      await this.db
        .prepare(
          `INSERT INTO catan_match_players (
             match_id, seat, user_id, display_name_at_game, final_points,
             victory_point_cards, longest_road, largest_army, knights_played,
             resources_gained_json, cards_lost_discard, cards_lost_steal,
             roads_built, settlements_built, cities_built, dev_cards_bought
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          matchId,
          p.seat,
          p.accountId,
          p.displayName,
          p.finalPoints,
          p.victoryPointCards,
          p.longestRoad ? 1 : 0,
          p.largestArmy ? 1 : 0,
          p.knightsPlayed,
          JSON.stringify(p.stats.gainedBySource),
          discardLost,
          stealLost,
          p.stats.piecesBuilt.roads,
          p.stats.piecesBuilt.settlements,
          p.stats.piecesBuilt.cities,
          p.stats.devCardsBought,
        )
        .run();

      if (p.accountId) {
        const wonInc = p.seat === commit.winnerSeat ? 1 : 0;
        const lrInc = p.longestRoad ? 1 : 0;
        const laInc = p.largestArmy ? 1 : 0;
        await this.db
          .prepare(
            `INSERT INTO catan_player_stats (
               user_id, games_played, wins, total_points,
               longest_road_awards, largest_army_awards, updated_at
             )
             VALUES (?, 1, ?, ?, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               games_played = games_played + 1,
               wins = wins + excluded.wins,
               total_points = total_points + excluded.total_points,
               longest_road_awards = longest_road_awards + excluded.longest_road_awards,
               largest_army_awards = largest_army_awards + excluded.largest_army_awards,
               updated_at = excluded.updated_at`,
          )
          .bind(p.accountId, wonInc, p.finalPoints, lrInc, laInc, nowMs)
          .run();
      }
    }

    return matchId;
  }
}
