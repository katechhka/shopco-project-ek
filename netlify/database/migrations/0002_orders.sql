CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checkout_key uuid NOT NULL UNIQUE,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'placed',
  payment_method text NOT NULL DEFAULT 'on_delivery',
  customer_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  city text NOT NULL,
  address text NOT NULL,
  postal_code text NOT NULL,
  promo text,
  subtotal bigint NOT NULL CHECK (subtotal > 0),
  discount bigint NOT NULL CHECK (discount >= 0 AND discount <= subtotal),
  delivery bigint NOT NULL CHECK (delivery >= 0),
  total bigint NOT NULL CHECK (total = subtotal - discount + delivery),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  order_id bigint NOT NULL REFERENCES orders(id),
  sku text NOT NULL,
  product_name text NOT NULL,
  size text NOT NULL,
  color text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price integer NOT NULL CHECK (unit_price > 0),
  PRIMARY KEY (order_id, sku)
);
