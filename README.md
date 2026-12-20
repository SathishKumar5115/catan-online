# Catan Online

Online multiplayer adaptation of CATAN (3–4 player base game and 5–6 player extension) running on Cloudflare Workers, SQLite-backed PartyServer Durable Objects (`hibernate: true`), and Cloudflare D1.

**Target address:** `https://catan.tabletop-game.workers.dev` (shares accounts with Night of the Ninja at `https://nightoftheninja.tabletop-game.workers.dev`).

## Architecture

TypeScript npm workspaces monorepo:

- `packages/shared` (`@catan/shared`) — Shared constants, types, Zod action/protocol/account schemas.
- `packages/engine` (`@catan/engine`) — Pure deterministic 3–6 player Catan rules engine, Mulberry32 seeded RNG, `projectStateForPlayer`, `legalActions`, `defaultActionFor`, invariant & leak checkers, and random-bot simulator.
- `apps/server` (`@catan/server`) — Cloudflare Worker + PartyServer Durable Object (`GameRoom` wrapping `RoomHost`), 6-char room codes, rejoin codes, phase/animation-grace timers, autopilot, pause-offers, shared accounts (`ACCOUNTS` → `night-of-the-ninja-db`), Catan profiles/stats/room registry (`DB` → `catan-online-db`), and admin endpoints.
- `apps/web` — Placeholder static SPA page (game table UI comes in Milestone 3).

## Shared Accounts

Catan shares the `users`, `sessions`, and `login_rate_limits` tables in Night of the Ninja's D1 database (`ACCOUNTS` binding, no `migrations_dir`) while keeping its own stats, colour preferences (`catan_profiles`), and room registry in `catan-online-db` (`DB` binding).

- Signing in separately on each game uses each game's own cookie (`catan_session` vs `notn_session`).
- Display name and password are shared across both games ("This account also works in Night of the Ninja.").
- **Never apply any migrations or DDL to `night-of-the-ninja-db` from this repo.**

## Running Locally

Prerequisites: Node.js 22+ and npm.

1. Install dependencies:
   ```bash
   npm install
   ```

2. Apply Catan's local D1 migrations (`catan-online-db` only):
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

# Run all unit, invariant, leak, timer, reconnect, dual-DB D1, and server full-game tests
npm test

# Run the full 2,500-game engine simulation (500 games per config)
npm run sim

# Run the full 60-game server simulation (20 games each for 4p, 5p paired, 6p specialBuild)
npm run sim:server
```

## Deploying to Cloudflare (Free Plan)

1. Back up Night of the Ninja's shared database first (read-only):
   ```bash
   npx wrangler d1 export night-of-the-ninja-db --remote --output notn-backup.sql
   ```

2. Create Catan's own D1 database and put its `database_id` into `apps/server/wrangler.jsonc` under the `DB` binding:
   ```bash
   cd apps/server
   npx wrangler d1 create catan-online-db
   ```

3. Apply **only** Catan's migrations to `catan-online-db` (**never** apply anything to `night-of-the-ninja-db` from this repo):
   ```bash
   npx wrangler d1 migrations apply catan-online-db --remote
   ```

4. Set `ADMIN_USERNAME` to the same value as Night of the Ninja's (never store credentials in code or `wrangler.jsonc`):
   ```bash
   npx wrangler secret put ADMIN_USERNAME
   ```

5. Deploy Catan from `apps/server` (serves `https://catan.tabletop-game.workers.dev`):
   ```bash
   npx wrangler deploy
   ```
