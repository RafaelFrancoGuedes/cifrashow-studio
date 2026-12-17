REVOKE ALL ON FUNCTION public.band_broadcast() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.band_validate() FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.band_snapshot(text,text) IS 'Intentional read-only invitation capability: exact code and 128-bit token required; returns only explicitly shared session data.';
COMMENT ON FUNCTION public.band_can_listen(text) IS 'Intentional read-only channel authorization: exact unguessable invitation topic required; false for expired or closed rooms.';