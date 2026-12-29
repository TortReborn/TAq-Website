-- One row per signed-in browser (TAQ-276). Run before deploying the code that reads it.
-- token_hash is the SHA-256 of the cookie value, so this table cannot be used to sign in.
CREATE TABLE IF NOT EXISTS web_sessions (
  token_hash       TEXT         PRIMARY KEY,
  discord_id       BIGINT       NOT NULL,
  discord_username TEXT         NOT NULL,
  discord_avatar   TEXT         NOT NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  last_used_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_sessions_discord ON web_sessions (discord_id);
CREATE INDEX IF NOT EXISTS idx_web_sessions_last_used ON web_sessions (last_used_at);
