BEGIN;
CREATE TABLE library_shares (
  owner text PRIMARY KEY,
  token uuid UNIQUE NOT NULL DEFAULT gen_random_uuid()
);
COMMIT;
