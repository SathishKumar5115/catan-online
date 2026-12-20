import {
  MAX_ROOM_MEMBERS,
  UpdateProfileRequestSchema,
  type AuthUser,
  type LeaderboardSort,
} from '@catan/shared';
import {
  AccountsService,
  type AccountIdentity,
  type D1LikeDatabase,
} from './accounts-service.js';
import { CatanProfileService } from './catan-profile-service.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  getSessionTokenFromRequest,
} from './cookies.js';
import { randomPreferredColor } from './password.js';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from './room-code.js';
import { RoomRegistryService } from './room-registry.js';

export interface RoomInitOptions {
  readonly sandbox?: boolean;
  readonly ownerAccountId?: string | null;
  readonly ownerSessionToken?: string | null;
}

export interface ApiEnv {
  /** Shared Night of the Ninja accounts D1 database (reads/writes users, sessions, login_rate_limits only). */
  ACCOUNTS?: D1LikeDatabase;
  /** Catan-only D1 database (catan_profiles, catan_matches, catan_match_players, catan_player_stats, active_rooms, active_room_members). */
  DB?: D1LikeDatabase;
  ADMIN_USERNAME?: string;
  /** Local dev / E2E test-only flag (never set in production). */
  ENABLE_TEST_CONTROLS?: string;
  /** Optional Durable Object hook to initialize a newly created room */
  onInitRoom?: (roomCode: string, init?: RoomInitOptions) => Promise<void>;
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

async function hydrateAuthUser(
  account: AccountIdentity,
  profiles: CatanProfileService | null,
): Promise<AuthUser> {
  const preferredColor = profiles
    ? await profiles.getPreferredColor(account.id)
    : randomPreferredColor();
  return {
    id: account.id,
    displayName: account.displayName,
    preferredColor,
    isAdmin: account.isAdmin,
  };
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

  const accounts = env.ACCOUNTS
    ? new AccountsService({
        db: env.ACCOUNTS,
        adminUsername: env.ADMIN_USERNAME,
        now,
      })
    : null;
  const profiles = env.DB
    ? new CatanProfileService({ db: env.DB, now })
    : null;
  const registry = env.DB ? new RoomRegistryService({ db: env.DB, now }) : null;

  // GET /api/rooms/active -> active room code for current account or browser session
  if (path === '/api/rooms/active' && request.method === 'GET') {
    if (!registry) {
      return jsonResponse({ activeRoomCode: null });
    }
    const authToken = getSessionTokenFromRequest(request);
    const account = accounts ? await accounts.getSessionAccount(authToken) : null;
    const browserToken = getBrowserSessionHeader(request);
    const activeRoomCode = await registry.findActiveRoomForMember({
      accountId: account?.id ?? null,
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
    const account = accounts ? await accounts.getSessionAccount(authToken) : null;
    if (
      statusInfo.isSandbox &&
      !account?.isAdmin &&
      env.ENABLE_TEST_CONTROLS !== '1'
    ) {
      return jsonResponse({
        exists: false,
        roomCode: code,
        status: 'NOT_FOUND',
        maxPlayers: MAX_ROOM_MEMBERS,
      });
    }
    const { isSandbox: _hidden, ...publicStatus } = statusInfo;
    const browserToken = getBrowserSessionHeader(request);
    const activeRoomCode = await registry.findActiveRoomForMember({
      accountId: account?.id ?? null,
      sessionToken: browserToken,
    });
    return jsonResponse({
      ...publicStatus,
      activeRoomCode:
        activeRoomCode && activeRoomCode !== code ? activeRoomCode : null,
    });
  }

  // POST /api/rooms -> create a new 6-character room (or admin-only sandbox room)
  if (path === '/api/rooms' && request.method === 'POST') {
    let wantSandbox = false;
    try {
      const text = await request.text();
      if (text.trim().length > 0) {
        const parsedBody = JSON.parse(text) as unknown;
        if (
          parsedBody &&
          typeof parsedBody === 'object' &&
          (parsedBody as Record<string, unknown>)['sandbox'] === true
        ) {
          wantSandbox = true;
        }
      }
    } catch {
      // Ignore empty or non-JSON body for normal room creation
    }

    const authToken = getSessionTokenFromRequest(request);
    const account = accounts
      ? await accounts.getSessionAccount(authToken)
      : null;
    const browserToken = getBrowserSessionHeader(request);
    const isDevSandbox = env.ENABLE_TEST_CONTROLS === '1';

    if (wantSandbox) {
      if (!account?.isAdmin && !isDevSandbox) {
        return jsonResponse(
          {
            code: 'SANDBOX_ADMIN_ONLY',
            error: 'Only the admin account can create a sandbox room.',
          },
          403,
        );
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
        await registry.createRoom(roomCode, { sandbox: true });
      }

      if (env.onInitRoom) {
        await env.onInitRoom(roomCode, {
          sandbox: true,
          ownerAccountId: account?.id ?? null,
          ownerSessionToken: !account && isDevSandbox ? browserToken : null,
        });
      }

      return jsonResponse({ roomCode, sandbox: true }, 201);
    }

    if (registry) {
      const activeRoomCode = await registry.findActiveRoomForMember({
        accountId: account?.id ?? null,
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

  // GET /api/leaderboard?sort=wins|winRate (reads Catan DB, resolves names from ACCOUNTS)
  if (path === '/api/leaderboard' && request.method === 'GET') {
    if (!profiles) {
      return jsonResponse(
        { code: 'DB_UNAVAILABLE', error: 'Catan stats database is not configured.' },
        503,
      );
    }
    const rawSort = url.searchParams.get('sort');
    const sort: LeaderboardSort = rawSort === 'winRate' ? 'winRate' : 'wins';
    const leaderboard = await profiles.getLeaderboard(accounts, sort);
    return jsonResponse(leaderboard);
  }

  // GET /api/auth/me (returns { user: null, canSandbox } gracefully when ACCOUNTS is unconfigured)
  if (path === '/api/auth/me' && request.method === 'GET') {
    const devSandbox = env.ENABLE_TEST_CONTROLS === '1';
    if (!accounts) {
      return jsonResponse({ user: null, canSandbox: devSandbox });
    }
    const token = getSessionTokenFromRequest(request);
    const account = await accounts.getSessionAccount(token);
    if (!account) return jsonResponse({ user: null, canSandbox: devSandbox });
    const user = await hydrateAuthUser(account, profiles);
    return jsonResponse({ user, canSandbox: Boolean(user.isAdmin || devSandbox) });
  }

  if (!accounts) {
    return jsonResponse(
      {
        code: 'ACCOUNTS_UNAVAILABLE',
        error: 'Accounts database is not configured.',
      },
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
    const user = await hydrateAuthUser(res.data.account, profiles);
    return jsonResponse({ user }, 201, {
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
    const user = await hydrateAuthUser(res.data.account, profiles);
    return jsonResponse({ user }, 200, {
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

  // GET /api/me/stats
  if (path === '/api/me/stats' && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const account = await accounts.getSessionAccount(token);
    if (!account) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to view your stats.' },
        401,
      );
    }
    if (!profiles) {
      return jsonResponse(
        { code: 'DB_UNAVAILABLE', error: 'Catan stats database is not configured.' },
        503,
      );
    }
    const myStats = await profiles.getMyStats(account.id);
    return jsonResponse(myStats);
  }

  // PATCH /api/profile (displayName -> ACCOUNTS.users, preferredColor -> DB.catan_profiles)
  if (path === '/api/profile' && request.method === 'PATCH') {
    const token = getSessionTokenFromRequest(request);
    const account = await accounts.getSessionAccount(token);
    if (!account) {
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
    const parsed = UpdateProfileRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      return jsonResponse(
        {
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        400,
      );
    }

    let updatedAccount = account;
    if (parsed.data.displayName !== undefined) {
      const nameRes = await accounts.updateDisplayName(
        account.id,
        parsed.data.displayName,
      );
      if (!nameRes.ok) {
        return jsonResponse(
          { code: nameRes.code, error: nameRes.error },
          nameRes.status,
        );
      }
      updatedAccount = nameRes.data;
    }

    let preferredColor = profiles
      ? await profiles.getPreferredColor(account.id)
      : randomPreferredColor();
    if (parsed.data.preferredColor !== undefined) {
      if (!profiles) {
        return jsonResponse(
          {
            code: 'DB_UNAVAILABLE',
            error: 'Catan profile database is not configured.',
          },
          503,
        );
      }
      preferredColor = await profiles.setPreferredColor(
        account.id,
        parsed.data.preferredColor,
      );
    }

    const user: AuthUser = {
      id: updatedAccount.id,
      displayName: updatedAccount.displayName,
      preferredColor,
      isAdmin: updatedAccount.isAdmin,
    };
    return jsonResponse({ user });
  }

  // GET /api/profiles/:id
  const profileMatch = /^\/api\/profiles\/([^/]+)$/.exec(path);
  if (profileMatch && request.method === 'GET') {
    const token = getSessionTokenFromRequest(request);
    const viewer = await accounts.getSessionAccount(token);
    if (!viewer) {
      return jsonResponse(
        { code: 'UNAUTHORIZED', error: 'Sign in to view player profiles.' },
        401,
      );
    }
    if (!profiles) {
      return jsonResponse(
        { code: 'DB_UNAVAILABLE', error: 'Catan stats database is not configured.' },
        503,
      );
    }
    const profileId = decodeURIComponent(profileMatch[1]!);
    const profile = await profiles.getPublicProfile(accounts, profileId);
    if (!profile) {
      return jsonResponse(
        { code: 'NOT_FOUND', error: 'Profile not found.' },
        404,
      );
    }
    return jsonResponse({ profile });
  }

  // ADMIN ENDPOINTS (strictly ADMIN_USERNAME only)
  if (path.startsWith('/api/admin/')) {
    const token = getSessionTokenFromRequest(request);
    const caller = await accounts.getSessionAccount(token);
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
      if (!registry) {
        return jsonResponse({ rooms: [] });
      }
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
      if (registry) {
        await registry.markRoomClosed(code);
      }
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
