BEGIN;
CREATE TABLE account_write_windows (
  owner text PRIMARY KEY, starts_at timestamptz NOT NULL, writes integer NOT NULL
);
CREATE TABLE product_aliases (
  url text PRIMARY KEY, product_id uuid NOT NULL REFERENCES products(id)
);
INSERT INTO product_aliases(url,product_id) SELECT url,id FROM products;
ALTER TABLE jobs ADD COLUMN reconcile_requested boolean NOT NULL DEFAULT false;
CREATE INDEX jobs_due ON jobs(due);
CREATE INDEX library_product ON library(product_id);
CREATE INDEX products_domain ON products(domain);
CREATE INDEX events_product_url ON events(product_id,url);
COMMIT;
