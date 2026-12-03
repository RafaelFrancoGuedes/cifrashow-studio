import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { artistKey } from './catalog';
import { searchWords, type SharedHit } from './shared-catalog';
import { shareToCatalog } from './shared-catalog.server';

/** Songs already in the shared catalog: by title/artist words, every song of one artist, or the newest when the search is empty. */
export const searchShared = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ query: z.string().trim().max(120), artist: z.boolean().optional() }))
  .handler(async ({ data, context }): Promise<{ songs: SharedHit[] }> => {
    let request = context.supabase.from('catalog_songs').select('id,title,artist,key');
    const words = searchWords(data.query);
    if (data.artist) request = request.eq('artist_key', artistKey(data.query));
    else for (const word of words) request = request.ilike('search_key', `%${word}%`);
    const { data: rows, error } = await (data.artist ? request.order('downloads', { ascending: false }).limit(600)
      : words.length ? request.order('downloads', { ascending: false }).limit(40)
      : request.order('created_at', { ascending: false }).limit(30));
    if (error) { console.error('Acervo:', error.message); return { songs: [] }; }
    return { songs: rows };
  });

/** Shares a clean sheet with every user; only its first contributor can replace it with an edited version. */
export const shareSong = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ title: z.string().trim().min(1).max(300), artist: z.string().max(300), key: z.string().max(12), capo: z.number().int().min(0).max(12), bpm: z.number().int().min(0).max(400), content: z.string().min(1).max(60000), sourceUrl: z.string().url().max(2000).optional() }))
  .handler(async ({ data, context }) => {
    try { return { catalogId: await shareToCatalog(data, context.userId) }; }
    catch (e) { console.error('Acervo:', e instanceof Error ? e.message : 'erro'); return { catalogId: null }; }
  });
