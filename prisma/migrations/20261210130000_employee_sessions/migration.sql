-- Revocable employee mobile sessions with rotating refresh tokens. Only hashes are stored.
CREATE TABLE admin.employee_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES admin.users(id) ON DELETE CASCADE,
  password_fingerprint text NOT NULL,
  expires_at timestamptz(3) NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX employee_sessions_user_id_idx ON admin.employee_sessions(user_id);
CREATE TABLE admin.employee_refresh_tokens (
  token_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES admin.employee_sessions(id) ON DELETE CASCADE,
  used_at timestamptz(3)
);
CREATE INDEX employee_refresh_tokens_session_id_idx ON admin.employee_refresh_tokens(session_id);
REVOKE ALL ON admin.employee_sessions,admin.employee_refresh_tokens FROM PUBLIC,anon,authenticated;
