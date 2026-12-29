CREATE TABLE contact_requests (
  id uuid PRIMARY KEY,
  customer_name text NOT NULL,
  email text NOT NULL,
  topic text NOT NULL CHECK (topic IN ('order', 'delivery', 'return', 'product', 'other')),
  order_number text,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
