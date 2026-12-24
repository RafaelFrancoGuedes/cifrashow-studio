import { useEffect } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useAccount } from '@/components/AccountSync';
import { catalogAudio } from '@/lib/catalog-audio.functions';
import { actions, storage, type Song } from '@/lib/store';

/** Brings audio that other musicians added to the catalog after this song was downloaded; never replaces what the song has. */
export function useCatalogAudio(song: Song | undefined) {
  const { user } = useAccount();
  const read = useServerFn(catalogAudio);
  const id = song?.id; const catalogId = song?.catalogId;
  const complete = !!song && !!song.audioUrl && !!song.audioPath && song.audioMarks !== undefined;
  useEffect(() => {
    if (!user || !id || !catalogId || complete || !navigator.onLine) return;
    let gone = false;
    void read({ data: { catalogId } }).then((found) => {
      const now = storage.snapshot().songs.find((s) => s.id === id);
      if (gone || !found || !now) return;
      const patch: Partial<Song> = {};
      if (!now.audioUrl && found.audioUrl) patch.audioUrl = found.audioUrl;
      if (!now.audioPath && found.audioPath) { patch.audioPath = found.audioPath; patch.audioName = found.audioName; if (found.audioSize) patch.audioSize = found.audioSize; }
      // Shared marks were made for the shared audio and the catalog's lines, not for a personal file or an edited sheet.
      // An empty list means the musician cleared the synchronization here: it is not brought back.
      if (now.audioMarks === undefined && found.audioMarks.length && !now.localAudioName && found.content === now.content) patch.audioMarks = found.audioMarks;
      if (Object.keys(patch).length) actions.patchSong(id, patch);
    }).catch(() => { /* audio is optional: the sheet stays as it is */ });
    return () => { gone = true; };
  }, [user, id, catalogId, complete, read]);
}
