BEGIN;
ALTER TABLE library ADD COLUMN prompt jsonb;
COMMIT;
