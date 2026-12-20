import { getServerByName, routePartykitRequest } from 'partyserver';
import { handleApiRequest } from './api.js';
import { GameRoom } from './game-room.js';

export { GameRoom };

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  /** Shared Night of the Ninja accounts D1 database (`night-of-the-ninja-db`). Never migrate from Catan. */
  ACCOUNTS?: D1Database;
  /** Catan-only D1 database (`catan-online-db`). */
  DB?: D1Database;
  /** Configured via Cloudflare secret (`wrangler secret put ADMIN_USERNAME`); set to match Night of the Ninja's. */
  ADMIN_USERNAME?: string;
  /** Local E2E test-only flag (never set in wrangler.jsonc or production). */
  ENABLE_TEST_CONTROLS?: string;
  /** Static SPA bundle served from apps/web/dist */
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (env.ENABLE_TEST_CONTROLS === '1' && request.method === 'POST') {
      const testSeedMatch = /^\/api\/__test\/rooms\/([^/]+)\/seed$/.exec(
        url.pathname,
      );
      if (testSeedMatch) {
        const roomCode = decodeURIComponent(testSeedMatch[1]!).toUpperCase();
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        return stub.fetch('https://internal/internal/test-seed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: await request.text(),
        });
      }
      const testFfMatch = /^\/api\/__test\/rooms\/([^/]+)\/fast-forward$/.exec(
        url.pathname,
      );
      if (testFfMatch) {
        const roomCode = decodeURIComponent(testFfMatch[1]!).toUpperCase();
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        return stub.fetch('https://internal/internal/test-fast-forward', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: await request.text(),
        });
      }
    }

    const apiResponse = await handleApiRequest(request, {
      ACCOUNTS: env.ACCOUNTS,
      DB: env.DB,
      ADMIN_USERNAME: env.ADMIN_USERNAME,
      ENABLE_TEST_CONTROLS: env.ENABLE_TEST_CONTROLS,
      onInitRoom: async (roomCode: string, init) => {
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        await stub.fetch('https://internal/internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(init ?? {}),
        });
      },
      onCloseRoom: async (roomCode: string, reason?: string) => {
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        await stub.fetch('https://internal/internal/admin-close', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        });
      },
    });
    if (apiResponse) {
      return apiResponse;
    }

    if (url.pathname.includes('/internal/')) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const partyResponse = await routePartykitRequest(request, env);
    if (partyResponse) {
      return partyResponse;
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  },
} satisfies ExportedHandler<Env>;
