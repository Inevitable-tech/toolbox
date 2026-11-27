BEGIN;
ALTER TABLE events ADD COLUMN presentation jsonb NOT NULL DEFAULT '{}';
CREATE TABLE event_readers (
 event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 owner text NOT NULL,
 opened_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,owner)
);
CREATE INDEX event_readers_recent ON event_readers(opened_at,event_id);
UPDATE events SET presentation='{"title":"Dub 新增多因素认证","image":"https://assets.dub.co/cms/mfa-security.jpg"}'
 WHERE url='https://dub.co/changelog/mfa-security';
UPDATE events SET presentation='{"title":"Temporal Cloud 在 Azure 开放公开预览"}'
 WHERE url='https://temporal.io/blog/durable-digest-november-highlights' AND title ILIKE '%Azure%Public Preview%';
UPDATE events SET presentation='{"title":"Temporal Cloud Edge 开放载荷加密验证预发布版"}'
 WHERE url='https://temporal.io/changelog/payload-encryption-validation-temporal-cloud-edge-pre-release';
COMMIT;
