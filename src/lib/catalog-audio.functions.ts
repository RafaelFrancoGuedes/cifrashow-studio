import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { SHARED_AUDIO_LIMIT } from './audio-support';
import { cleanMarks } from './audio-sync';
import { formatChordContent } from './chord-format';

const playbackInput = z.object({
  catalogId: z.string().uuid(),
  path: z.string().max(500).regex(/^[a-zA-Z0-9/_-]+\.(mp3|m4a|wav|ogg)$/i),
  fileName: z.string().trim().min(1).max(160),
  size: z.number().int().min(1).max(SHARED_AUDIO_LIMIT),
});

/** Publishes the first uploaded playback; an existing community file is never replaced. */
export const contributePlayback = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(playbackInput)
  .handler(async ({ data, context }): Promise<{ status: 'added' | 'exists'; path: string; name: string }> => {
    if (!data.path.startsWith(`${context.userId}/${data.catalogId}/`)) throw new Error('O envio não pertence a esta cifra.');
    const { data: song, error: readError } = await context.supabase.from('catalog_songs').select('id,playback_path,playback_name').eq('id', data.catalogId).maybeSingle();
    if (readError || !song) throw new Error('A cifra não foi encontrada no acervo.');
    if (song.playback_path) return { status: 'exists', path: song.playback_path, name: song.playback_name ?? 'Playback da comunidade' };

    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const parts = data.path.split('/'); const objectName = parts[parts.length - 1] ?? '';
    const folder = parts.slice(0, -1).join('/');
    const { data: objects, error: storageError } = await supabaseAdmin.storage.from('song-playbacks').list(folder, { search: objectName, limit: 1 });
    if (storageError || !objects?.some((object) => object.name === objectName)) throw new Error('O arquivo não chegou ao armazenamento. Tente enviar novamente.');

    const { data: updated, error } = await supabaseAdmin.from('catalog_songs').update({
      playback_path: data.path,
      playback_name: data.fileName,
      playback_size: data.size,
      playback_contributed_by: context.userId,
      updated_at: new Date().toISOString(),
    }).eq('id', data.catalogId).is('playback_path', null).select('id').maybeSingle();
    if (error) { console.error('Playback:', error.message); throw new Error('Não foi possível compartilhar o playback agora.'); }
    if (!updated) {
      const { data: current } = await context.supabase.from('catalog_songs').select('playback_path,playback_name').eq('id', data.catalogId).single();
      return { status: 'exists', path: current?.playback_path ?? '', name: current?.playback_name ?? 'Playback da comunidade' };
    }
    return { status: 'added', path: data.path, name: data.fileName };
  });

/** Audio that the catalog has for a song already in someone's library, without counting a download. */
export const catalogAudio = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ catalogId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase.from('catalog_songs').select('content,audio_url,playback_path,playback_name,playback_size,audio_marks').eq('id', data.catalogId).maybeSingle();
    if (error || !row) return null;
    return { content: formatChordContent(row.content), audioUrl: row.audio_url ?? '', audioPath: row.playback_path ?? '', audioName: row.playback_name ?? '', audioSize: row.playback_size ?? 0, audioMarks: cleanMarks(row.audio_marks) };
  });

/** The catalog songs that have a link or a playback, so search lists can flag them. Songs with audio are few. */
export const catalogAudioIds = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    const { data: rows, error } = await context.supabase.from('catalog_songs').select('id,audio_url,playback_path').or('audio_url.not.is.null,playback_path.not.is.null').order('updated_at', { ascending: false }).limit(1000);
    if (error) { console.error('Acervo (áudio):', error.message); return []; }
    return (rows ?? []).filter((row) => row.audio_url || row.playback_path).map((row) => row.id);
  });
