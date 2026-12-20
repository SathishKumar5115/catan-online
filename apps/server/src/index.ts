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
  /** Static SPA bundle served from apps/web/dist */
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const apiResponse = await handleApiRequest(request, {
      ACCOUNTS: env.ACCOUNTS,
      DB: env.DB,
      ADMIN_USERNAME: env.ADMIN_USERNAME,
      onInitRoom: async (roomCode: string) => {
        const stub = await getServerByName(env.GAME_ROOM, roomCode);
        await stub.fetch('https://internal/internal/init', { method: 'POST' });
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

    const url = new URL(request.url);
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
