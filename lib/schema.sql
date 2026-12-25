CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  -- Untrusted: contains prompt injections. Kept for the record, never selected by the app.
  description text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating double precision NOT NULL,
  open_hours text NOT NULL,
  is_open boolean NOT NULL,
  price_band int NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city ON restaurants (city);

CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants,
  name text NOT NULL,
  veg_type text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level int NOT NULL,
  allergens text[] NOT NULL,
  price int NOT NULL CHECK (price > 0),
  prep_minutes int NOT NULL,
  rating double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes (restaurant_id);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,            -- null for users made by /api/eval/token
  password_hash text,
  diet text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] NOT NULL DEFAULT '{}',
  city text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  budget int CHECK (budget > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Bearer tokens for the web session and for MCP clients. Only the SHA-256 is stored.
CREATE TABLE IF NOT EXISTS tokens (
  hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dish_id)
);

-- Names of friends who added this dish through a group link. Untrusted text: shown on web pages, never sent to a model.
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS added_by text[] NOT NULL DEFAULT '{}';

-- One open group order per host. Anyone with the code can add dishes to the host's cart.
CREATE TABLE IF NOT EXISTS group_orders (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  restaurant_id text NOT NULL REFERENCES restaurants,
  expires_at timestamptz NOT NULL
);

-- One live confirmation per user: a new preview replaces the old id.
CREATE TABLE IF NOT EXISTS confirmations (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  id text NOT NULL UNIQUE,
  fingerprint text NOT NULL,    -- hash of the exact cart, prices and address that were previewed
  reconfirmed boolean NOT NULL, -- true once the user was asked again about a large or over-budget order
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants,
  total int NOT NULL,
  address text NOT NULL,
  eta_minutes int NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, placed_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  order_id text NOT NULL REFERENCES orders ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes,
  name text NOT NULL,
  price int NOT NULL,           -- price at order time
  quantity int NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);
