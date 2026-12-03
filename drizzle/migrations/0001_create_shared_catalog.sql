CREATE TABLE public.catalog_songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  artist text NOT NULL DEFAULT '',
  title_key text NOT NULL,
  artist_key text NOT NULL DEFAULT '',
  search_key text NOT NULL DEFAULT '',
  key text NOT NULL DEFAULT '',
  capo integer NOT NULL DEFAULT 0,
  bpm integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  source_url text,
  contributed_by uuid NOT NULL,
  downloads integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT catalog_songs_song_unique UNIQUE (title_key, artist_key)
);
CREATE INDEX catalog_songs_artist_key_idx ON public.catalog_songs (artist_key);
CREATE INDEX catalog_songs_source_url_idx ON public.catalog_songs (source_url);
CREATE INDEX catalog_songs_created_at_idx ON public.catalog_songs (created_at DESC);
GRANT SELECT ON public.catalog_songs TO authenticated;
GRANT ALL ON public.catalog_songs TO service_role;
ALTER TABLE public.catalog_songs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can read the shared catalog" ON public.catalog_songs FOR SELECT TO authenticated USING (true);