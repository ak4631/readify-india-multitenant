-- Customer authentication is independent of staff NextAuth and Supabase Auth.
-- auth.users remains the UUID identity bridge used by existing business SQL.
CREATE SCHEMA customer_auth;
REVOKE ALL ON SCHEMA customer_auth FROM PUBLIC, anon, authenticated;
CREATE TABLE customer_auth.credentials (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  password_hash text,
  email_verified_at timestamptz,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE customer_auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES customer_auth.credentials(user_id) ON DELETE CASCADE,
  access_hash text NOT NULL UNIQUE,
  access_expires_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON customer_auth.sessions(user_id);
CREATE TABLE customer_auth.refresh_tokens (
  token_hash text PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES customer_auth.sessions(id) ON DELETE CASCADE,
  used_at timestamptz
);
CREATE INDEX refresh_tokens_session_idx ON customer_auth.refresh_tokens(session_id);
CREATE TABLE customer_auth.challenges (
  user_id uuid NOT NULL REFERENCES customer_auth.credentials(user_id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('confirmation', 'recovery')),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, purpose)
);
CREATE TABLE customer_auth.throttles (
  key text PRIMARY KEY,
  count integer NOT NULL,
  expires_at timestamptz NOT NULL
);
-- Mail bodies contain verification secrets: encrypt them before enqueueing.
CREATE TABLE customer_auth.mail_outbox (
  id uuid PRIMARY KEY,
  payload text,
  valid_until timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  leased_until timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX mail_outbox_pending_idx ON customer_auth.mail_outbox(next_attempt_at) WHERE payload IS NOT NULL;
REVOKE ALL ON ALL TABLES IN SCHEMA customer_auth FROM PUBLIC, anon, authenticated;
