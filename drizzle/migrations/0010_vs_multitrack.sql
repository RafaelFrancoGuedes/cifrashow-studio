CREATE TABLE public.song_vs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  song_id text,
  catalog_id uuid,
  title text NOT NULL DEFAULT '',
  artist text NOT NULL DEFAULT '',
  original_key text NOT NULL DEFAULT '',
  bpm integer,
  duration_seconds numeric NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'upload' CHECK (source IN ('upload','catalog')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','catalog')),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','error')),
  rights_accepted_at timestamptz,
  deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(title) <= 200 AND length(artist) <= 200 AND length(original_key) <= 12),
  CHECK (bpm IS NULL OR bpm BETWEEN 20 AND 400)
);
CREATE INDEX song_vs_owner_idx ON public.song_vs (owner_id, song_id);
CREATE INDEX song_vs_catalog_idx ON public.song_vs (catalog_id) WHERE visibility = 'catalog';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.song_vs TO authenticated;
GRANT ALL ON public.song_vs TO service_role;
ALTER TABLE public.song_vs ENABLE ROW LEVEL SECURITY;
CREATE POLICY song_vs_read ON public.song_vs FOR SELECT TO authenticated
  USING (owner_id = (select auth.uid()) OR (visibility = 'catalog' AND status = 'ready' AND NOT deleted));
CREATE POLICY song_vs_create ON public.song_vs FOR INSERT TO authenticated
  WITH CHECK (owner_id = (select auth.uid()) AND visibility = 'private' AND source = 'upload');
CREATE POLICY song_vs_change ON public.song_vs FOR UPDATE TO authenticated
  USING (owner_id = (select auth.uid()) AND visibility = 'private' AND source = 'upload')
  WITH CHECK (owner_id = (select auth.uid()) AND visibility = 'private' AND source = 'upload');
CREATE POLICY song_vs_remove ON public.song_vs FOR DELETE TO authenticated
  USING (owner_id = (select auth.uid()) AND visibility = 'private' AND source = 'upload');

CREATE TABLE public.vs_stems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vs_id uuid NOT NULL REFERENCES public.song_vs(id) ON DELETE CASCADE,
  channel_key text NOT NULL DEFAULT 'outro' CHECK (channel_key IN ('voz_guia','backing_vocal','bateria','percussao','baixo','violao','guitarra','teclado','cordas','metais','click','outro')),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  sort_order integer NOT NULL DEFAULT 0,
  storage_path text NOT NULL CHECK (length(storage_path) <= 500),
  format text NOT NULL CHECK (format IN ('mp3','wav','m4a','ogg')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  duration_seconds numeric NOT NULL DEFAULT 0,
  sample_rate integer,
  checksum text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vs_stems_vs_idx ON public.vs_stems (vs_id, sort_order);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vs_stems TO authenticated;
GRANT ALL ON public.vs_stems TO service_role;
ALTER TABLE public.vs_stems ENABLE ROW LEVEL SECURITY;
CREATE POLICY vs_stems_read ON public.vs_stems FOR SELECT TO authenticated
  USING (vs_id IN (SELECT id FROM public.song_vs));
CREATE POLICY vs_stems_create ON public.vs_stems FOR INSERT TO authenticated
  WITH CHECK (vs_id IN (SELECT id FROM public.song_vs WHERE owner_id = (select auth.uid()) AND visibility = 'private'));
CREATE POLICY vs_stems_change ON public.vs_stems FOR UPDATE TO authenticated
  USING (vs_id IN (SELECT id FROM public.song_vs WHERE owner_id = (select auth.uid()) AND visibility = 'private'))
  WITH CHECK (vs_id IN (SELECT id FROM public.song_vs WHERE owner_id = (select auth.uid()) AND visibility = 'private'));
CREATE POLICY vs_stems_remove ON public.vs_stems FOR DELETE TO authenticated
  USING (vs_id IN (SELECT id FROM public.song_vs WHERE owner_id = (select auth.uid()) AND visibility = 'private'));

CREATE FUNCTION public.vs_stems_validate() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM public.vs_stems WHERE vs_id = NEW.vs_id) >= 16 THEN
    RAISE EXCEPTION 'Um VS pode ter no máximo 16 canais';
  END IF;
  IF (select auth.uid()) IS NOT NULL AND split_part(NEW.storage_path, '/', 1) <> (select auth.uid())::text THEN
    RAISE EXCEPTION 'O arquivo do canal não pertence a esta conta';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER vs_stems_validate BEFORE INSERT OR UPDATE ON public.vs_stems FOR EACH ROW EXECUTE FUNCTION public.vs_stems_validate();

CREATE FUNCTION public.song_vs_touch() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN NEW.updated_at := now(); NEW.owner_id := OLD.owner_id; NEW.created_at := OLD.created_at; RETURN NEW; END $$;
CREATE TRIGGER song_vs_touch BEFORE UPDATE ON public.song_vs FOR EACH ROW EXECUTE FUNCTION public.song_vs_touch();

CREATE POLICY "song_vs_files_read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'song-vs' AND ((storage.foldername(name))[1] = (select auth.uid())::text OR (storage.foldername(name))[1] = 'catalog'));
CREATE POLICY "song_vs_files_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'song-vs' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "song_vs_files_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'song-vs' AND (storage.foldername(name))[1] = (select auth.uid())::text);