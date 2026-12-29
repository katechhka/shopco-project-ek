CREATE TABLE products (
  sku text PRIMARY KEY,
  name text NOT NULL,
  section text NOT NULL CHECK (section IN ('casual', 'formal', 'party', 'gym')),
  type text NOT NULL CHECK (type IN ('t-shirt', 'polo', 'jeans', 'shirt', 'shorts', 'blazer')),
  description text NOT NULL,
  price integer NOT NULL CHECK (price > 0),
  old_price integer CHECK (old_price > price),
  image jsonb NOT NULL,
  position integer NOT NULL UNIQUE
);

CREATE TABLE variants (
  sku text PRIMARY KEY,
  product_sku text NOT NULL REFERENCES products(sku),
  color text NOT NULL CHECK (color IN ('wht', 'blk', 'pnk', 'blu', 'red', 'org', 'grn', 'gry')),
  size text NOT NULL CHECK (size IN ('XS', 'S', 'M', 'L', 'XL')),
  stock integer NOT NULL CHECK (stock >= 0),
  position integer NOT NULL,
  UNIQUE (product_sku, color, size)
);

CREATE TABLE collection_products (
  collection text NOT NULL CHECK (collection IN ('new-arrivals', 'top-selling')),
  product_sku text NOT NULL REFERENCES products(sku),
  position integer NOT NULL,
  PRIMARY KEY (collection, product_sku),
  UNIQUE (collection, position)
);
