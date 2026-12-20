import {
  Server,
  type Connection,
  type ConnectionContext,
  type WSMessage,
} from 'partyserver';
import { AccountsService } from './accounts-service.js';
import {
  CatanProfileService,
  type MatchRecordCommit,
} from './catan-profile-service.js';
import { getSessionTokenFromRequest } from './cookies.js';
import type { Env } from './index.js';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from './room-host.js';
import { RoomRegistryService } from './room-registry.js';

function wrapConnection(
  conn: Connection<ConnectionMeta | null>,
): RoomConnection {
  return {
    id: conn.id,
    send: (payload) => conn.send(payload),
    close: (code, reason) => conn.close(code, reason),
    getMeta: () => conn.state ?? null,
    setMeta: (meta) => {
      conn.setState(meta);
    },
  };
}

export class GameRoom extends Server<Env> {
  static options = {
    hibernate: true,
  };

  private host: RoomHost | null = null;

  private getHost(): RoomHost {
    if (!this.host) {
      const storage: RoomStorageAdapter = {
        get: <T>(key: string) => this.ctx.storage.get<T>(key),
        put: <T>(key: string, value: T) => this.ctx.storage.put(key, value),
        setAlarm: (timestampMs: number) => this.ctx.storage.setAlarm(timestampMs),
        deleteAlarm: () => this.ctx.storage.deleteAlarm(),
      };
      this.host = new RoomHost({
        roomCode: this.name.toUpperCase(),
        storage,
        requireCreated: Boolean(this.env.DB),
        allowDevSandbox: this.env.ENABLE_TEST_CONTROLS === '1',
        getConnections: () =>
          Array.from(this.getConnections<ConnectionMeta | null>()).map(
            wrapConnection,
          ),
        onCheckActiveRoom: async ({ accountId, sessionToken }) => {
          if (!this.env.DB) return null;
          const registry = new RoomRegistryService({ db: this.env.DB });
          return registry.findActiveRoomForMember({ accountId, sessionToken });
        },
        onRegistrySync: async (snapshot) => {
          if (!this.env.DB) return;
          const registry = new RoomRegistryService({ db: this.env.DB });
          await registry.syncRoomSnapshot(snapshot);
        },
        onGameOver: async (commit: MatchRecordCommit) => {
          if (!this.env.DB) return;
          const profiles = new CatanProfileService({ db: this.env.DB });
          await profiles.recordMatch(commit);
        },
      });
    }
    return this.host;
  }

  async onStart(): Promise<void> {
    await this.getHost().ensureLoaded();
  }

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname.endsWith('/internal/init')) {
      let initOpts: {
        sandbox?: boolean;
        ownerAccountId?: string | null;
        ownerSessionToken?: string | null;
      } = {};
      try {
        const text = await request.text();
        if (text.trim().length > 0) {
          initOpts = JSON.parse(text) as typeof initOpts;
        }
      } catch {
        // default normal room
      }
      await this.getHost().markCreated(initOpts);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      request.method === 'POST' &&
      url.pathname.endsWith('/internal/admin-close')
    ) {
      let reason: string | undefined;
      try {
        const body = (await request.json()) as { reason?: string };
        reason = body.reason;
      } catch {
        // default reason
      }
      await this.getHost().closeByAdmin(reason);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      this.env.ENABLE_TEST_CONTROLS === '1' &&
      request.method === 'POST' &&
      url.pathname.endsWith('/internal/test-seed')
    ) {
      const body = (await request.json()) as { seed?: number };
      if (typeof body.seed === 'number' && Number.isFinite(body.seed)) {
        await this.getHost().setTestSeed(body.seed);
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      this.env.ENABLE_TEST_CONTROLS === '1' &&
      request.method === 'POST' &&
      url.pathname.endsWith('/internal/test-fast-forward')
    ) {
      const body = (await request.json()) as {
        target:
          | 'setupDone'
          | 'discard'
          | 'canTradeAndBuild'
          | 'canBankTrade'
          | 'hasPlayableDev'
          | 'mainWithResources'
          | 'nearWin'
          | 'gameOver';
        maxSteps?: number;
      };
      const result = await this.getHost().fastForwardForTest(body);
      return new Response(JSON.stringify(result), {
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async onConnect(
    connection: Connection<ConnectionMeta | null>,
    ctx: ConnectionContext,
  ): Promise<void> {
    if (this.env.ACCOUNTS) {
      const token = getSessionTokenFromRequest(ctx.request);
      if (token) {
        try {
          const accounts = new AccountsService({
            db: this.env.ACCOUNTS,
            adminUsername: this.env.ADMIN_USERNAME,
          });
          const account = await accounts.getSessionAccount(token);
          if (account) {
            const preferredColor = this.env.DB
              ? await new CatanProfileService({ db: this.env.DB }).getPreferredColor(
                  account.id,
                )
              : null;
            connection.setState({
              memberId: null,
              sessionToken: null,
              isSpectator: false,
              accountId: account.id,
              accountDisplayName: account.displayName,
              accountPreferredColor: preferredColor,
            });
          }
        } catch {
          // Proceed as guest if session lookup transiently fails
        }
      }
    }
    await this.getHost().onConnect(wrapConnection(connection));
  }

  async onMessage(
    connection: Connection<ConnectionMeta | null>,
    message: WSMessage,
  ): Promise<void> {
    const raw =
      typeof message === 'string'
        ? message
        : new TextDecoder().decode(message as ArrayBuffer);
    await this.getHost().onMessage(wrapConnection(connection), raw);
  }

  async onClose(connection: Connection<ConnectionMeta | null>): Promise<void> {
    await this.getHost().onClose(wrapConnection(connection));
  }

  async onAlarm(): Promise<void> {
    await this.getHost().onAlarm();
  }
}
