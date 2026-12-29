CREATE TABLE administrators (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);

CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY,
  administrator_id bigint NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX admin_sessions_expires_idx ON admin_sessions(expires_at);
CREATE INDEX admin_sessions_admin_idx ON admin_sessions(administrator_id);

ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('placed', 'processing', 'shipped', 'delivered', 'cancelled'));

ALTER TABLE products ADD COLUMN revision integer NOT NULL DEFAULT 0;
