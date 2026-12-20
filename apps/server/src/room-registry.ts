import {
  MAX_ROOM_MEMBERS,
  type AdminRoomInfo,
  type AdminRoomPlayerInfo,
  type Phase,
  type RoomRegistryStatus,
  type RoomStatusResponse,
  type SeatColor,
} from '@catan/shared';
import type { D1LikeDatabase } from './accounts-service.js';
import { sha256Hex } from './password.js';

export interface RoomRegistryMember {
  readonly memberId: string;
  readonly accountId: string | null;
  readonly sessionToken: string | null;
}

export interface RoomRegistrySnapshot {
  readonly roomCode: string;
  readonly status: RoomRegistryStatus;
  readonly phase: Phase;
  readonly turnNumber: number;
  readonly players: readonly AdminRoomPlayerInfo[];
  readonly lastActivityAt: number;
  readonly members: readonly RoomRegistryMember[];
  readonly sandbox?: boolean;
}

function parsePlayersJson(raw: string): {
  sandbox: boolean;
  players: AdminRoomPlayerInfo[];
} {
  try {
    const parsed = JSON.parse(raw) as unknown;
    let sandbox = false;
    let list: unknown[] = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      sandbox = obj['sandbox'] === true;
      if (Array.isArray(obj['players'])) {
        list = obj['players'] as unknown[];
      }
    }
    const players: AdminRoomPlayerInfo[] = list
      .filter((p): p is Record<string, unknown> =>
        Boolean(p && typeof p === 'object'),
      )
      .map((p) => ({
        name: String(p['name'] ?? ''),
        color: String(p['color'] ?? 'red') as SeatColor,
        connected: Boolean(p['connected']),
        isHost: Boolean(p['isHost']),
      }));
    return { sandbox, players };
  } catch {
    return { sandbox: false, players: [] };
  }
}

interface ActiveRoomRow {
  room_code: string;
  status: string;
  phase: string;
  turn_number: number;
  players_json: string;
  player_count: number;
  created_at: number;
  last_activity_at: number;
}

export class RoomRegistryService {
  private readonly db: D1LikeDatabase;
  private readonly now: () => number;

  constructor(options: { db: D1LikeDatabase; now?: () => number }) {
    this.db = options.db;
    this.now = options.now ?? (() => Date.now());
  }

  private async memberKeys(opts: {
    accountId?: string | null;
    sessionToken?: string | null;
  }): Promise<string[]> {
    const keys: string[] = [];
    if (opts.accountId) {
      keys.push(`acc:${opts.accountId}`);
    }
    if (opts.sessionToken && opts.sessionToken.trim().length > 0) {
      const hash = await sha256Hex(opts.sessionToken.trim());
      keys.push(`tok:${hash}`);
    }
    return keys;
  }

  async createRoom(
    roomCode: string,
    opts?: { sandbox?: boolean },
  ): Promise<void> {
    const code = roomCode.toUpperCase();
    const nowMs = this.now();
    const playersJson = opts?.sandbox
      ? JSON.stringify({ sandbox: true, players: [] })
      : '[]';
    await this.db
      .prepare(
        `INSERT INTO active_rooms (
           room_code, status, phase, turn_number, players_json, player_count, created_at, last_activity_at
         )
         VALUES (?, 'LOBBY', 'lobby', 0, ?, 0, ?, ?)
         ON CONFLICT(room_code) DO UPDATE SET
           status = 'LOBBY',
           phase = 'lobby',
           turn_number = 0,
           players_json = excluded.players_json,
           player_count = 0,
           last_activity_at = excluded.last_activity_at`,
      )
      .bind(code, playersJson, nowMs, nowMs)
      .run();
  }

  async getRoomStatus(
    roomCode: string,
  ): Promise<RoomStatusResponse & { readonly isSandbox?: boolean }> {
    const code = roomCode.toUpperCase();
    const row = await this.db
      .prepare(
        `SELECT room_code, status, phase, turn_number, players_json, player_count, created_at, last_activity_at
         FROM active_rooms WHERE room_code = ?`,
      )
      .bind(code)
      .first<ActiveRoomRow>();

    if (!row) {
      return {
        exists: false,
        roomCode: code,
        status: 'NOT_FOUND',
        maxPlayers: MAX_ROOM_MEMBERS,
      };
    }

    const { sandbox } = parsePlayersJson(row.players_json);
    return {
      exists: true,
      roomCode: row.room_code,
      status: row.status as RoomRegistryStatus,
      phase: row.phase as Phase,
      playerCount: row.player_count,
      maxPlayers: MAX_ROOM_MEMBERS,
      ...(sandbox ? { isSandbox: true } : {}),
    };
  }

  async findActiveRoomForMember(opts: {
    accountId?: string | null;
    sessionToken?: string | null;
  }): Promise<string | null> {
    const keys = await this.memberKeys(opts);
    for (const key of keys) {
      const row = await this.db
        .prepare(
          `SELECT m.room_code, r.status
           FROM active_room_members m
           INNER JOIN active_rooms r ON r.room_code = m.room_code
           WHERE m.member_key = ?`,
        )
        .bind(key)
        .first<{ room_code: string; status: string }>();

      if (!row) continue;
      if (row.status === 'LOBBY' || row.status === 'IN_PROGRESS') {
        return row.room_code;
      }
      // Clean up stale membership pointing to a finished/closed/expired room
      await this.db
        .prepare('DELETE FROM active_room_members WHERE member_key = ?')
        .bind(key)
        .run();
    }
    return null;
  }

  async syncRoomSnapshot(snapshot: RoomRegistrySnapshot): Promise<void> {
    const code = snapshot.roomCode.toUpperCase();
    const nowMs = snapshot.lastActivityAt || this.now();
    // Strictly serialize ONLY public player metadata (name, color, connected, isHost)
    const publicPlayers: AdminRoomPlayerInfo[] = snapshot.players.map((p) => ({
      name: p.name,
      color: p.color,
      connected: Boolean(p.connected),
      isHost: Boolean(p.isHost),
    }));

    const playersJson = snapshot.sandbox
      ? JSON.stringify({ sandbox: true, players: publicPlayers })
      : JSON.stringify(publicPlayers);

    await this.db
      .prepare(
        `INSERT INTO active_rooms (
           room_code, status, phase, turn_number, players_json, player_count, created_at, last_activity_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_code) DO UPDATE SET
           status = excluded.status,
           phase = excluded.phase,
           turn_number = excluded.turn_number,
           players_json = excluded.players_json,
           player_count = excluded.player_count,
           last_activity_at = excluded.last_activity_at`,
      )
      .bind(
        code,
        snapshot.status,
        snapshot.phase,
        snapshot.turnNumber,
        playersJson,
        publicPlayers.length,
        nowMs,
        nowMs,
      )
      .run();

    // Refresh member locks for this room; release immediately on GAME_OVER, ENDED_BY_HOST, CLOSED, or EXPIRED
    // Sandbox rooms NEVER hold active_room_members locks so they never appear in /api/rooms/active.
    await this.db
      .prepare('DELETE FROM active_room_members WHERE room_code = ?')
      .bind(code)
      .run();

    if (
      !snapshot.sandbox &&
      (snapshot.status === 'LOBBY' || snapshot.status === 'IN_PROGRESS')
    ) {
      for (const m of snapshot.members) {
        const keys = await this.memberKeys({
          accountId: m.accountId,
          sessionToken: m.sessionToken,
        });
        for (const key of keys) {
          await this.db
            .prepare(
              `INSERT INTO active_room_members (member_key, room_code, member_id, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(member_key) DO UPDATE SET
                 room_code = excluded.room_code,
                 member_id = excluded.member_id,
                 updated_at = excluded.updated_at`,
            )
            .bind(key, code, m.memberId, nowMs)
            .run();
        }
      }
    }
  }

  async markRoomClosed(roomCode: string): Promise<void> {
    const code = roomCode.toUpperCase();
    const nowMs = this.now();
    await this.db
      .prepare(
        `UPDATE active_rooms SET status = 'CLOSED', last_activity_at = ? WHERE room_code = ?`,
      )
      .bind(nowMs, code)
      .run();
    await this.db
      .prepare('DELETE FROM active_room_members WHERE room_code = ?')
      .bind(code)
      .run();
  }

  async listOpenRooms(limit = 50): Promise<AdminRoomInfo[]> {
    const clamped = Math.max(1, Math.min(100, Math.floor(limit)));
    const result = await this.db
      .prepare(
        `SELECT room_code, status, phase, turn_number, players_json, player_count, created_at, last_activity_at
         FROM active_rooms
         WHERE status IN ('LOBBY', 'IN_PROGRESS', 'GAME_OVER', 'ENDED_BY_HOST')
         ORDER BY last_activity_at DESC
         LIMIT ?`,
      )
      .bind(clamped)
      .all<ActiveRoomRow>();

    return (result.results ?? []).map((row) => {
      const { sandbox, players } = parsePlayersJson(row.players_json);

      return {
        roomCode: row.room_code,
        status: row.status as
          | 'LOBBY'
          | 'IN_PROGRESS'
          | 'GAME_OVER'
          | 'ENDED_BY_HOST',
        phase: row.phase as Phase,
        turnNumber: row.turn_number,
        playerCount: row.player_count,
        players,
        createdAt: row.created_at,
        lastActivityAt: row.last_activity_at,
        ...(sandbox ? { sandbox: true } : {}),
      };
    });
  }
}
