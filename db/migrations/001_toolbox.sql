BEGIN;
CREATE TABLE products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), url text UNIQUE NOT NULL, domain text NOT NULL,
 name text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
 feedback jsonb NOT NULL DEFAULT '{"status":"pending","observations":[]}',
 monitor_id text UNIQUE, monitor_secret text, last_checked timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE library (
 owner text NOT NULL, product_id uuid REFERENCES products NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner, product_id)
);
CREATE INDEX library_order ON library(owner,saved_at DESC);
CREATE TABLE notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner text NOT NULL, product_id uuid NOT NULL,
 body text NOT NULL, version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (owner, product_id) REFERENCES library ON DELETE CASCADE
);
CREATE INDEX notes_owner ON notes(owner,product_id);
CREATE TABLE jobs (
 product_id uuid REFERENCES products NOT NULL, kind text NOT NULL, due timestamptz NOT NULL DEFAULT now(),
 lease uuid, attempts integer NOT NULL DEFAULT 0, last_error text, PRIMARY KEY(product_id,kind)
);
CREATE TABLE monitor_runs (monitor_id text NOT NULL, run_id text NOT NULL, PRIMARY KEY(monitor_id,run_id));
CREATE TABLE events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid REFERENCES products NOT NULL,
 url text NOT NULL, title text NOT NULL, kind text NOT NULL, at timestamptz NOT NULL, basis text NOT NULL,
 fingerprint text NOT NULL, sources text[] NOT NULL, UNIQUE(product_id,fingerprint)
);
CREATE INDEX events_order ON events(at DESC,id DESC);
COMMIT;
