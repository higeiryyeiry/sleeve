CREATE TABLE IF NOT EXISTS releases (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL,
  type TEXT NOT NULL, cover TEXT, created INTEGER NOT NULL);
ALTER TABLE tracks ADD COLUMN release_id INTEGER;
INSERT INTO releases (id,user_id,title,type,created) SELECT id,user_id,title,'single',created FROM tracks;
UPDATE tracks SET release_id=id;
