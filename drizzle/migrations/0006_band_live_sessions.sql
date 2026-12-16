CREATE TABLE public.band_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 leader_id uuid NOT NULL,
 leader_name text NOT NULL,
 code text NOT NULL UNIQUE DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
 invite_token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
 state jsonb NOT NULL DEFAULT '{}'::jsonb,
 revision bigint NOT NULL DEFAULT 0,
 ended boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 hours'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX band_sessions_leader_idx ON public.band_sessions(leader_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.band_sessions TO authenticated;
GRANT ALL ON public.band_sessions TO service_role;
ALTER TABLE public.band_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY band_owner_read ON public.band_sessions FOR SELECT TO authenticated USING (leader_id = (select auth.uid()));
CREATE POLICY band_owner_create ON public.band_sessions FOR INSERT TO authenticated WITH CHECK (leader_id = (select auth.uid()));
CREATE POLICY band_owner_update ON public.band_sessions FOR UPDATE TO authenticated USING (leader_id = (select auth.uid())) WITH CHECK (leader_id = (select auth.uid()));
CREATE POLICY band_owner_delete ON public.band_sessions FOR DELETE TO authenticated USING (leader_id = (select auth.uid()));
CREATE FUNCTION public.band_validate() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF length(NEW.leader_name) NOT BETWEEN 1 AND 60 OR length(NEW.state::text) > 150000 OR jsonb_typeof(NEW.state) <> 'object' OR NEW.state->>'songId' IS NULL OR jsonb_typeof(NEW.state->'song') <> 'object' THEN RAISE EXCEPTION 'Sessão inválida'; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF OLD.ended OR OLD.expires_at < now() THEN RAISE EXCEPTION 'Sessão encerrada'; END IF;
  NEW.revision := OLD.revision + 1;
  NEW.leader_id := OLD.leader_id; NEW.code := OLD.code; NEW.invite_token := OLD.invite_token; NEW.expires_at := OLD.expires_at;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER band_validate BEFORE INSERT OR UPDATE ON public.band_sessions FOR EACH ROW EXECUTE FUNCTION public.band_validate();
CREATE FUNCTION public.band_snapshot(session_code text, token text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object('id', id, 'code', code, 'leaderName', leader_name, 'state', state, 'revision', revision, 'ended', ended OR expires_at < now())
 FROM public.band_sessions WHERE code = session_code AND invite_token = token;
$$;
REVOKE ALL ON FUNCTION public.band_snapshot(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.band_snapshot(text,text) TO anon, authenticated;
CREATE FUNCTION public.band_can_listen(topic text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS(SELECT 1 FROM public.band_sessions WHERE topic = 'band:' || code || ':' || invite_token AND NOT ended AND expires_at > now());
$$;
REVOKE ALL ON FUNCTION public.band_can_listen(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.band_can_listen(text) TO anon, authenticated;
CREATE POLICY band_invited_listen ON realtime.messages FOR SELECT TO anon, authenticated USING (public.band_can_listen((select realtime.topic())));
CREATE FUNCTION public.band_broadcast() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE payload jsonb;
BEGIN
 payload := NEW.state;
 IF NEW.state->>'songId' = OLD.state->>'songId' AND NEW.state->'song' = OLD.state->'song' THEN payload := payload - 'song'; END IF;
 PERFORM realtime.send(jsonb_build_object('state', payload, 'revision', NEW.revision, 'ended', NEW.ended), 'state', 'band:' || NEW.code || ':' || NEW.invite_token, true);
 RETURN NEW;
END $$;
CREATE TRIGGER band_broadcast AFTER UPDATE ON public.band_sessions FOR EACH ROW EXECUTE FUNCTION public.band_broadcast();