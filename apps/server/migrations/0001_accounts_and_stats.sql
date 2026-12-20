-- Catan Online: Accounts, Sessions, Rate Limits, and Match/Player Statistics
-- SQLite / Cloudflare D1 migration
-- Never stores hands, dev decks, or RNG seeds.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  preferred_color TEXT NOT NULL DEFAULT 'red',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_rate_limits (
  rate_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS catan_matches (
  id TEXT PRIMARY KEY,
  played_at INTEGER NOT NULL,
  seats INTEGER NOT NULL,
  layout TEXT NOT NULL,
  five_six_rule TEXT NOT NULL,
  winner_seat INTEGER NOT NULL,
  turns INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catan_matches_played_at ON catan_matches(played_at DESC);

CREATE TABLE IF NOT EXISTS catan_match_players (
  match_id TEXT NOT NULL REFERENCES catan_matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  final_points INTEGER NOT NULL,
  victory_point_cards INTEGER NOT NULL DEFAULT 0,
  longest_road INTEGER NOT NULL DEFAULT 0,
  largest_army INTEGER NOT NULL DEFAULT 0,
  knights_played INTEGER NOT NULL DEFAULT 0,
  resources_gained_json TEXT NOT NULL DEFAULT '{}',
  cards_lost_discard INTEGER NOT NULL DEFAULT 0,
  cards_lost_steal INTEGER NOT NULL DEFAULT 0,
  roads_built INTEGER NOT NULL DEFAULT 0,
  settlements_built INTEGER NOT NULL DEFAULT 0,
  cities_built INTEGER NOT NULL DEFAULT 0,
  dev_cards_bought INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, seat)
);

CREATE INDEX IF NOT EXISTS idx_catan_match_players_user_id ON catan_match_players(user_id);

CREATE TABLE IF NOT EXISTS catan_player_stats (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  games_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  total_points INTEGER NOT NULL DEFAULT 0,
  longest_road_awards INTEGER NOT NULL DEFAULT 0,
  largest_army_awards INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_catan_player_stats_wins
  ON catan_player_stats(wins DESC, games_played ASC);
CREATE INDEX IF NOT EXISTS idx_catan_player_stats_games
  ON catan_player_stats(games_played DESC);
