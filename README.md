# Catan Online

Pure TypeScript rules engine for CATAN (3–4 player base game and 5–6 player extension), structured as an npm workspaces monorepo (`@catan/shared`, `@catan/engine`).

## Features

- **Base & 5–6 Player Boards:** Deterministic integer pointy-top hex grids (`3-4-5-4-3` / 19 hexes, 54 corners, 72 edges, 9 harbors; `3-4-5-6-5-4-3` / 30 hexes, 80 corners, 109 edges, 11 harbors) with seeded no-adjacent-6/8 generation.
- **Official Rules Engine:** Pure `applyAction(state, action)` state machine with Mulberry32 seeded RNG, snake setup, production + two-branch bank shortage, simultaneous 7-discards, robber & steal, maritime/harbor & player trades (with wildcard asks and in-offer counteroffers), all development cards, DFS Longest Road, Largest Army, and both 5–6 player rules (**Paired Players** and **Special Build Phase** with opt-in flags).
- **Zero-Leak Projections & Legal Moves:** `projectStateForPlayer(state, seat | 'spectator')`, `legalActions(state, seat)`, `isLegal(state, action)`, and `defaultActionFor(state, seat)`.
- **Simulator & Invariant Tests:** Random-bot game simulator verifying resource/deck/piece/point conservation and zero-leak projections.

## Running Locally

Prerequisites: Node.js 22+ and npm.

```bash
npm install
npm run typecheck
npm test
npm run sim
```
