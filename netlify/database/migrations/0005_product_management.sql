ALTER TABLE products ADD COLUMN archived boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN galleries jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE variants ADD COLUMN active boolean NOT NULL DEFAULT true;

CREATE TABLE product_media (
  id uuid PRIMARY KEY,
  content bytea NOT NULL,
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
