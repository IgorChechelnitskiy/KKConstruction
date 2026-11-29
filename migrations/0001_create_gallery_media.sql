CREATE TABLE gallery_media (
  id TEXT PRIMARY KEY NOT NULL,
  media_key TEXT NOT NULL UNIQUE,
  poster_key TEXT,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  alt TEXT NOT NULL CHECK (length(trim(alt)) BETWEEN 1 AND 200),
  origin TEXT NOT NULL CHECK (origin IN ('generated', 'edited', 'photo')),
  position INTEGER NOT NULL CHECK (position >= 0)
);

CREATE INDEX gallery_media_position ON gallery_media (position, id);
