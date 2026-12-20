# Catan Online

Online multiplayer adaptation of CATAN (3–4 player base game and 5–6 player extension) running on Cloudflare Workers, SQLite-backed PartyServer Durable Objects (`hibernate: true`), and Cloudflare D1.

## Architecture

TypeScript npm workspaces monorepo:

- `packages/shared` (`@catan/shared`) — Shared constants, types, Zod action/protocol/account schemas.
- `packages/engine` (`@catan/engine`) — Pure deterministic 3–6 player Catan rules engine, Mulberry32 seeded RNG, `projectStateForPlayer`, `legalActions`, `defaultActionFor`, invariant & leak checkers, and random-bot simulator.
- `apps/server` (`@catan/server`) — Cloudflare Worker + PartyServer Durable Object (`GameRoom` wrapping `RoomHost`), 6-char room codes, rejoin codes, phase/animation-grace timers, autopilot, pause-offers, optional D1 accounts/stats/leaderboard, room registry, and admin endpoints.
- `apps/web` — Placeholder static SPA page (game table UI comes in Milestone 3).

## Running Locally

Prerequisites: Node.js 22+ and npm.

1. Install dependencies:
   ```bash
   npm install
   ```

2. Apply local D1 migrations:
   ```bash
   npm run db:migrate:local
   ```

3. Start the local Cloudflare Worker + Durable Object + D1 server on `http://127.0.0.1:8787`:
   ```bash
   npm run dev:server
   ```

## Testing

```bash
# Typecheck all packages and server
npm run typecheck

# Run all unit, invariant, leak, timer, reconnect, D1, and server full-game tests
npm test

# Run the full 2,500-game engine simulation (500 games per config)
npm run sim

# Run the full 60-game server simulation (20 games each for 4p, 5p paired, 6p specialBuild)
npm run sim:server
```

## Deploying to Cloudflare (Free Plan)

1. Log in with Wrangler:
   ```bash
   npx wrangler login
   ```

2. Create the D1 database and update `database_id` in `apps/server/wrangler.jsonc`:
   ```bash
   cd apps/server
   npx wrangler d1 create catan-online-db
   npm --workspace @catan/server run db:migrate:remote
   ```

3. Configure the optional admin username secret (never store credentials in code or `wrangler.jsonc`):
   ```bash
   cd apps/server
   npx wrangler secret put ADMIN_USERNAME
   ```

4. Deploy:
   ```bash
   npm --workspace @catan/server run deploy
   ```
