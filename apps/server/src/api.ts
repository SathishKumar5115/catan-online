import { MAX_ROOM_MEMBERS, type LeaderboardSort } from '@catan/shared';
import { AccountsService, type D1LikeDatabase } from './accounts-service.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  getSessionTokenFromRequest,
} from './cookies.js';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from './room-code.js';
import { RoomRegistryService } from './room-registry.js';

export interface ApiEnv {
  DB?: D1LikeDatabase;
  ADMIN_USERNAME?: string;
  /** Optional Durable Object hook to initialize a newly created room */
  onInitRoom?: (roomCode: string) => Promise<void>;
  /** Optional Durable Object hook to forcibly close a room (admin action) */
  onCloseRoom?: (roomCode: string, reason?: string) => Promise<void>;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return 'unknown';
}

function getBrowserSessionHeader(request: Request): string | null {
  const val = request.headers.get('X-Session-Token')?.trim();
  return val && val.length >= 6 && val.length <= 128 ? val : null;
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export async function handleApiRequest(
  request: Request,
  env: ApiEnv,
  now?: () => number,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!path.startsWith('/api/')) {
    return null;
  }

  if (path === '/api/health' && request.method === 'GET') {
    return jsonResponse({ ok: true });
  }

  const accounts = env.DB
    ? new AccountsService({
        db: env.DB,
        adminUsername: env.ADMIN_USERNAME,
        now,
      })
    : null;
  const registry = env.DB ? new RoomRegistryService({ db: env.DB, now }) : null;

  // GET /api/rooms/active -> active room code for current account or browser session
  if (path === '/api/rooms/active' && request.method === 'GET') {
    if (!registry) {
      return jsonResponse({ activeRoomCode: null });
    }
    const authToken = getSessionTokenFromRequest(request);
    const user = accounts ? await accounts.getSessionUser(authToken) : null;
    const browserToken = getBrowserSessionHeader(request);
    const activeRoomCode = await registry.findActiveRoomForMember({
      accountId: user?.id ?? null,
      sessionToken: browserToken,
    });
    return jsonResponse({ activeRoomCode });
  }

  // GET /api/rooms/:code -> validate room existence, status, capacity, and caller active-room lock
  const roomStatusMatch = /^\/api\/rooms\/([^/]+)$/.exec(path);
  if (roomStatusMatch && request.method === 'GET') {
    const rawCode = decodeURIComponent(roomStatusMatch[1]!);
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      return jsonResponse(
        {
          exists: false,
          roomCode: code,
          status: 'NOT_FOUND',
          maxPlayers: MAX_ROOM_MEMBERS,
        },
        200,
      );
    }
    if (!registry) {
      return jsonResponse({
        exists: true,
        roomCode: code,
        status: 'LOBBY',
        maxPlayers: MAX_ROOM_MEMBERS,
      });
    }
    const statusInfo = await registry.getRoomStatus(code);
    const authToken = getSessionTokenFromRequest(request);
    const user = accounts ? await accounts.getSessionUser(authToken) : null;
    const browserToken = getBrowserSessionHeader(request);
    const activeRoomCode = await registry.findActiveRoomForMember({
      accountId: user?.id ?? null,
      sessionToken: browserToken,
    });
    return jsonResponse({
      ...statusInfo,
      activeRoomCode:
        activeRoomCode && activeRoomCode !== code ? activeRoomCode : null,
    });
  }

  // POST /api/rooms -> create a new 6-character room
  if (path === '/api/rooms' && request.method === 'POST') {
    if (registry) {
      const authToken = getSessionTokenFromRequest(request);
      const user = accounts ? await accounts.getSessionUser(authToken) : null;
      const browserToken = getBrowserSessionHeader(request);
      const activeRoomCode = await registry.findActiveRoomForMember({
        accountId: user?.id ?? null,
        sessionToken: browserToken,
      });
      if (activeRoomCode) {
        return jsonResponse(
          {
            code: 'ALREADY_IN_ROOM',
            activeRoomCode,
            error: `You are already in room ${activeRoomCode}. Return there or leave its lobby first.`,
          },
          409,
        );
      }
    }

    let roomCode = generateRoomCode();
    if (registry) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const existing = await registry.getRoomStatus(roomCode);
        if (
          !existing.exists ||
          existing.status === 'CLOSED' ||
          existing.status === 'EXPIRED'
        ) {
          break;
        }
        roomCode = generateRoomCode();
      }
      await registry.createRoom(roomCode);
    }

    if (env.onInitRoom) {
      await env.onInitRoom(roomCode);
    }

    return jsonResponse({ roomCode }, 201);
  }

  if (!accounts || !registry) {
    return jsonResponse(
      { code: 'DB_UNAVAILABLE', error: 'Accounts database is not configured.' },
      503,
    );
  }

  // POST /api/auth/signup
  if (path === '/api/auth/signup' && request.method === 'POST') {
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse(
        { code: 'INVALID_JSON', error: 'Invalid JSON body.' },
        400,
      );
    }
    const res = await accounts.signup(body.data);
    if (!res.ok) {
      return jsonResponse({ code: res.code, error: res.error }, res.status);
    }
    return jsonResponse({ user: res.data.user }, 201, {
      'Set-Cookie': buildSessionCookie(res.data.sessionToken, request),
    });
  }

  // POST /api/auth/login
  if (path === '/api/auth/login' && request.method === 'POST') {
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse(
        { code: 'INVALID_JSON', error: 'Invalid JSON body.' },
        400,
      );
    }
    const res = await accounts.login(body.data, getClientIp(request));
    if (!res.ok) {
      const headers: Record<string, string> = {};
      if (res.retryAfterSeconds !== undefined) {
        headers['Retry-After'] = String(res.retryAfterSeconds);
      }
      return jsonResponse(
        {
          code: res.code,
          error: res.error,
          ...(res.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: res.retryAfterSeconds }
            : {}),
        },
        res.status,
        headers,
      );
    }
    return jsonResponse({ user: res.data.user }, 200, {
      'Set-Cookie': buildSessionCookie(res.data.sessionToken, request),
    });
  }

  // POST /api/auth/logout
  if (path === '/api/auth/logout' && request.method === 'POST') {
    const token = getSessionTokenFromRequest(request);
    await accounts.logout(token);
    return jsonResponse({ ok: true }, 200, {
      'Set-Cookie': buildClearSessionCookie(request),
    });
  }

  // GET /api/auth/me
  if (path === '/api/auth/me' && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const user = await accounts.getSessionUser(token);
    return jsonResponse({ user });
  }

  // GET /api/me/stats
  if (path === '/api/me/stats' && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const user = await accounts.getSessionUser(token);
    if (!user) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to view your stats.' },
        401,
      );
    }
    const myStats = await accounts.getMyStats(user.id);
    return jsonResponse(myStats);
  }

  // PATCH /api/profile
  if (path === '/api/profile' && request.method === 'PATCH') {
    const token = getSessionTokenFromRequest(request);
    const user = await accounts.getSessionUser(token);
    if (!user) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to update your profile.' },
        401,
      );
    }
    const body = await parseJsonBody(request);
    if (!body.ok) {
      return jsonResponse(
        { code: 'INVALID_JSON', error: 'Invalid JSON body.' },
        400,
      );
    }
    const res = await accounts.updateProfile(user.id, body.data);
    if (!res.ok) {
      return jsonResponse({ code: res.code, error: res.error }, res.status);
    }
    return jsonResponse({ user: res.data });
  }

  // GET /api/profiles/:id
  const profileMatch = /^\/api\/profiles\/([^/]+)$/.exec(path);
  if (profileMatch && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const viewer = await accounts.getSessionUser(token);
    if (!viewer) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to view player profiles.' },
        401,
      );
    }
    const profileId = decodeURIComponent(profileMatch[1]!);
    const profile = await accounts.getPublicProfile(profileId);
    if (!profile) {
      return jsonResponse(
        { code: 'NOT_FOUND', error: 'Profile not found.' },
        404,
      );
    }
    return jsonResponse({ profile });
  }

  // GET /api/leaderboard?sort=wins|winRate
  if (path === '/api/leaderboard' && request.method === 'GET') {
    const rawSort = url.searchParams.get('sort');
    const sort: LeaderboardSort = rawSort === 'winRate' ? 'winRate' : 'wins';
    const leaderboard = await accounts.getLeaderboard(sort);
    return jsonResponse(leaderboard);
  }

  // ADMIN ENDPOINTS (strictly ADMIN_USERNAME only)
  if (path.startsWith('/api/admin/')) {
    const token = getSessionTokenFromRequest(request);
    const caller = await accounts.getSessionUser(token);
    if (!caller) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Authentication required.' },
        401,
      );
    }
    if (!caller.isAdmin) {
      return jsonResponse(
        {
          code: 'FORBIDDEN',
          error: 'Only the configured admin account can access admin tools.',
        },
        403,
      );
    }

    // GET /api/admin/rooms
    if (path === '/api/admin/rooms' && request.method === 'GET') {
      const rooms = await registry.listOpenRooms();
      return jsonResponse({ rooms });
    }

    // POST /api/admin/rooms/:code/close
    const adminCloseMatch = /^\/api\/admin\/rooms\/([^/]+)\/close$/.exec(path);
    if (adminCloseMatch && request.method === 'POST') {
      const code = normalizeRoomCode(decodeURIComponent(adminCloseMatch[1]!));
      if (!isValidRoomCode(code)) {
        return jsonResponse(
          { code: 'INVALID_ROOM_CODE', error: 'Invalid room code.' },
          400,
        );
      }
      if (env.onCloseRoom) {
        await env.onCloseRoom(code, 'This room was closed by an administrator.');
      }
      await registry.markRoomClosed(code);
      return jsonResponse({ ok: true, roomCode: code });
    }

    // POST /api/admin/reset-password
    if (path === '/api/admin/reset-password' && request.method === 'POST') {
      const body = await parseJsonBody(request);
      if (!body.ok) {
        return jsonResponse(
          { code: 'INVALID_JSON', error: 'Invalid JSON body.' },
          400,
        );
      }
      const res = await accounts.adminResetPassword(caller, body.data);
      if (!res.ok) {
        return jsonResponse({ code: res.code, error: res.error }, res.status);
      }
      return jsonResponse({ ok: true });
    }
  }

  return jsonResponse({ code: 'NOT_FOUND', error: 'Not found.' }, 404);
}
