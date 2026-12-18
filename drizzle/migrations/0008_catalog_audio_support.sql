ALTER TABLE public.catalog_songs
  ADD COLUMN audio_url text,
  ADD COLUMN playback_path text,
  ADD COLUMN playback_name text,
  ADD COLUMN playback_size integer,
  ADD COLUMN playback_contributed_by uuid;

CREATE UNIQUE INDEX catalog_songs_playback_path_idx
  ON public.catalog_songs (playback_path)
  WHERE playback_path IS NOT NULL;
CREATE INDEX catalog_songs_playback_contributor_idx
  ON public.catalog_songs (playback_contributed_by)
  WHERE playback_contributed_by IS NOT NULL;

CREATE POLICY "Signed-in users read shared song playbacks"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'song-playbacks');
CREATE POLICY "Users upload playbacks in their own folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'song-playbacks' AND (storage.foldername(name))[1] = ((select auth.uid()))::text);
CREATE POLICY "Users remove playbacks from their own folder"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'song-playbacks' AND (storage.foldername(name))[1] = ((select auth.uid()))::text);