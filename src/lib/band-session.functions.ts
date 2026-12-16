import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { invitationSchema, bandSnapshotSchema } from './band-session';

/** The invitation itself is the caller's read-only capability; never reads the owner's library. */
export const getBandSession = createServerFn({ method: 'GET' }).inputValidator((value) => invitationSchema.parse(value)).handler(async ({ data }) => {
  const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
  const client = createClient<Database>(process.env['SUPABASE_URL']!, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => { const headers = new Headers(init?.headers); if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization'); headers.set('apikey', key); return fetch(input, { ...init, headers }); } },
  });
  const { data: result, error } = await client.rpc('band_snapshot', { session_code: data.code, token: data.token });
  if (error) throw new Error('Não foi possível conectar à sessão. Tente novamente.');
  if (!result) return null;
  return bandSnapshotSchema.parse(result);
});
