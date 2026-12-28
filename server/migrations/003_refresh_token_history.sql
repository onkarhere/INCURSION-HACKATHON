ALTER TABLE auth_sessions
  ADD CONSTRAINT auth_sessions_refresh_hash_format CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$');

CREATE TABLE auth_refresh_token_history (
  token_hash char(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  session_id uuid NOT NULL REFERENCES auth_sessions (id) ON DELETE RESTRICT,
  consumed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_refresh_token_history_session_idx
  ON auth_refresh_token_history (session_id, consumed_at DESC);
