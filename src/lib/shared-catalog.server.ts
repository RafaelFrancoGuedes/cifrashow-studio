import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { formatChordContent } from './chord-format';
import { catalogKeys, hasChords } from './shared-catalog';
import { parseAudioLink } from './audio-support';
import { cleanMarks, type AudioMark } from './audio-sync';

export type SharedSong = { title: string; artist: string; key: string; capo: number; bpm: number; content: string; sourceUrl?: string | undefined; audioUrl?: string | undefined; audioMarks?: AudioMark[] | undefined };
const COLUMNS = 'id,title,artist,key,capo,bpm,content,source_url,contributed_by,downloads,audio_url,playback_path,playback_name,playback_size,audio_marks';

/** Catalog entry by id, by title and artist, or by the page it was imported from. */
export async function findShared(target: { catalogId?: string | undefined; title?: string | undefined; artist?: string | undefined; url?: string | undefined }) {
  const table = () => supabaseAdmin.from('catalog_songs').select(COLUMNS);
  const keys = target.title ? catalogKeys(target.title, target.artist ?? '') : null;
  const { data, error } = target.catalogId ? await table().eq('id', target.catalogId).maybeSingle()
    : keys ? await table().eq('title_key', keys.title_key).eq('artist_key', keys.artist_key).maybeSingle()
    : target.url ? await table().eq('source_url', target.url).limit(1).maybeSingle()
    : { data: null, error: null };
  if (error) throw error;
  if (!data) return null;
  await supabaseAdmin.from('catalog_songs').update({ downloads: data.downloads + 1 }).eq('id', data.id);
  return { catalogId: data.id, title: data.title, artist: data.artist, key: data.key, capo: data.capo, bpm: data.bpm, content: data.content, sourceUrl: data.source_url ?? '', audioUrl: data.audio_url ?? '', audioPath: data.playback_path ?? '', audioName: data.playback_name ?? '', audioSize: data.playback_size ?? 0, audioMarks: cleanMarks(data.audio_marks) };
}

/**
 * Adds a clean sheet to the shared catalog, once per song. The person who added it may later
 * replace it with their edited version; everyone else keeps reading it. Returns the entry id.
 */
export async function shareToCatalog(song: SharedSong, userId: string): Promise<string | null> {
  const content = formatChordContent(song.content);
  if (!song.title.trim() || !hasChords(content)) return null;
  const keys = catalogKeys(song.title, song.artist);
  const audioUrl = song.audioUrl && parseAudioLink(song.audioUrl) ? song.audioUrl : '';
  const firstMarks = cleanMarks(song.audioMarks);
  const fields = { title: song.title.trim(), artist: song.artist.trim(), key: song.key.slice(0, 12), capo: Math.round(song.capo) || 0, bpm: Math.round(song.bpm) || 0, content, ...(song.sourceUrl ? { source_url: song.sourceUrl } : {}), ...(audioUrl ? { audio_url: audioUrl } : {}) };
  const { data: existing, error } = await supabaseAdmin.from('catalog_songs').select('id,contributed_by,content,audio_url,audio_marks').eq('title_key', keys.title_key).eq('artist_key', keys.artist_key).maybeSingle();
  if (error) throw error;
  if (!existing) {
        const { data: same } = await supabaseAdmin.from('catalog_songs').select('genre').eq('artist_key', keys.artist_key).not('genre', 'is', null).limit(1).maybeSingle();
    const created = await supabaseAdmin.from('catalog_songs').upsert({ ...keys, ...fields, ...(firstMarks.length ? { audio_marks: firstMarks } : {}), ...(same?.genre ? { genre: same.genre } : {}), contributed_by: userId }, { onConflict: 'title_key,artist_key', ignoreDuplicates: true }).select('id').maybeSingle();
    if (created.error) throw created.error;
    if (created.data) return created.data.id;
    const again = await supabaseAdmin.from('catalog_songs').select('id').eq('title_key', keys.title_key).eq('artist_key', keys.artist_key).maybeSingle();
    return again.data?.id ?? null;
  }
  const ownsSheet = existing.contributed_by === userId && existing.content !== content;
  const fillsAudio = !!audioUrl && !existing.audio_url;
  // The first synchronization made for the catalog's own lines stays; nobody else replaces it.
  const marks = cleanMarks(song.audioMarks);
  const fillsMarks = marks.length > 0 && !cleanMarks(existing.audio_marks).length && (ownsSheet || existing.content === content);
  // Any contributor may fill an empty audio link; an existing link is never overwritten.
  if (ownsSheet || fillsAudio || fillsMarks) {
    const updated = await supabaseAdmin.from('catalog_songs').update({ ...(ownsSheet ? fields : {}), ...(fillsAudio ? { audio_url: audioUrl } : {}), ...(fillsMarks ? { audio_marks: marks } : {}), updated_at: new Date().toISOString() }).eq('id', existing.id);
    if (updated.error) throw updated.error;
  }
  return existing.id;
}
