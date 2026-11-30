BEGIN;
CREATE TABLE website_covers (
 product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
 id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 jpeg bytea NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
