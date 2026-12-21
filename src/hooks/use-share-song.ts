import { useServerFn } from '@tanstack/react-start';
import { useAccount } from '@/components/AccountSync';
import { actions, storage } from '@/lib/store';
import { publicUrl } from '@/lib/search-rules';
import { parseAudioLink } from '@/lib/audio-support';
import { shareSong } from '@/lib/shared-catalog.functions';

/** Sends a saved library song to the shared catalog in the background and links the song to its entry. */
export function useShareSong() {
  const share = useServerFn(shareSong); const { user } = useAccount();
  return async (songId: string): Promise<string | null> => {
    const song = storage.snapshot().songs.find((s) => s.id === songId);
    if (!user || !song || !song.content.trim()) return null;
    const source = song.sourceUrl && publicUrl.safeParse(song.sourceUrl).success ? { sourceUrl: song.sourceUrl } : {};
    const audio = song.audioUrl && parseAudioLink(song.audioUrl) ? { audioUrl: song.audioUrl } : {};
    // Marks made against a personal file fit only that file, so they stay on this device.
    const marks = song.audioMarks?.length && !song.localAudioName ? { audioMarks: song.audioMarks } : {};
    try {
      const r = await share({ data: { title: song.title || 'Sem título', artist: song.artist, key: song.key.slice(0, 12), capo: song.capo, bpm: Math.max(0, Math.min(400, Math.round(song.bpm) || 0)), content: song.content, ...source, ...audio, ...marks } });
      if (r.catalogId && r.catalogId !== song.catalogId) actions.patchSong(song.id, { catalogId: r.catalogId });
      return r.catalogId;
    } catch {
      return null;
    }
  };
}
