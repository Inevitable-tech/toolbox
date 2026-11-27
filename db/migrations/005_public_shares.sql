BEGIN;
ALTER TABLE library ADD COLUMN funded boolean NOT NULL DEFAULT false;
-- Existing personal libraries predate public registration.
UPDATE library SET funded=true;
ALTER TABLE library ADD COLUMN share_token uuid UNIQUE;
COMMIT;
