import { useServerFn } from '@tanstack/react-start';
import { useAccount } from '@/components/AccountSync';
import { actions, storage } from '@/lib/store';
import { publicUrl } from '@/lib/search-rules';
import { shareSong } from '@/lib/shared-catalog.functions';

/** Sends a saved library song to the shared catalog in the background and links the song to its entry. */
export function useShareSong() {
  const share = useServerFn(shareSong); const { user } = useAccount();
  return (songId: string) => {
    const song = storage.snapshot().songs.find((s) => s.id === songId);
    if (!user || !song || !song.content.trim()) return;
    const source = song.sourceUrl && publicUrl.safeParse(song.sourceUrl).success ? { sourceUrl: song.sourceUrl } : {};
    void share({ data: { title: song.title || 'Sem título', artist: song.artist, key: song.key.slice(0, 12), capo: song.capo, bpm: Math.max(0, Math.min(400, Math.round(song.bpm) || 0)), content: song.content, ...source } })
      .then((r) => { if (r.catalogId && r.catalogId !== song.catalogId) actions.patchSong(song.id, { catalogId: r.catalogId }); })
      .catch(() => {});
  };
}
