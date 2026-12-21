import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { artistKey, sameArtist } from './catalog';
import { searchWords, type SharedArtist, type SharedHit } from './shared-catalog';
import { shareToCatalog } from './shared-catalog.server';
import { parseAudioLink } from './audio-support';
import { MAX_MARKS } from './audio-sync';

/**
 * The shared catalog, always asked first: songs whose title or artist contains the typed words (partial words and close
 * spellings count), the catalog artists that match, and every song of the artist when the text is an artist's name.
 * An empty search lists the newest songs.
 */
export const searchShared = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ query: z.string().trim().max(120) }))
  .handler(async ({ data, context }): Promise<{ songs: SharedHit[]; artist: string; artists: SharedArtist[] }> => {
    const db = context.supabase; const words = searchWords(data.query);
    const fail = (message: string): never => { console.error('Acervo:', message); throw new Error('Não foi possível consultar o acervo agora.'); };
    if (!words.length) {
      const { data: rows, error } = await db.from('catalog_songs').select('id,title,artist,key').order('created_at', { ascending: false }).limit(30);
      return { songs: rows ?? fail(error.message), artist: '', artists: [] };
    }
    const [found, names] = await Promise.all([db.rpc('search_catalog_songs', { words, max_rows: 60 }), db.rpc('search_catalog_artists', { words, max_rows: 6 })]);
    if (found.error) fail(found.error.message);
    if (names.error) console.error('Acervo (artistas):', names.error.message);
    const artists = (names.data ?? []).map((a) => ({ name: a.artist, songs: Number(a.songs) }));
    const exact = artists.find((a) => sameArtist(data.query, a.name));
    if (exact) {
      const all = await db.from('catalog_songs').select('id,title,artist,key').eq('artist_key', artistKey(exact.name)).order('downloads', { ascending: false }).order('title').limit(600);
      if (all.data?.length) return { songs: all.data, artist: exact.name, artists: artists.filter((a) => a !== exact) };
    }
    return { songs: found.data ?? [], artist: '', artists };
  });

/** Shares a clean sheet with every user; only its first contributor can replace it with an edited version. */
export const shareSong = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ title: z.string().trim().min(1).max(300), artist: z.string().max(300), key: z.string().max(12), capo: z.number().int().min(0).max(12), bpm: z.number().int().min(0).max(400), content: z.string().min(1).max(60000), sourceUrl: z.string().url().max(2000).optional(), audioUrl: z.string().trim().max(2000).refine((value) => !!parseAudioLink(value), 'Use um link HTTPS do YouTube ou direto para um arquivo de áudio.').optional(), audioMarks: z.array(z.object({ line: z.number().int().min(0).max(5000), time: z.number().min(0).max(36000) })).max(MAX_MARKS).optional() }))
  .handler(async ({ data, context }) => {
    try { return { catalogId: await shareToCatalog(data, context.userId) }; }
    catch (e) { console.error('Acervo:', e instanceof Error ? e.message : 'erro'); return { catalogId: null }; }
  });
