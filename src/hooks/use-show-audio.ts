import { useEffect } from 'react';
import { useAudio } from '@/components/AudioPlayer';
import { hasPlayableAudio } from '@/lib/audio-support';
import type { Song } from '@/lib/store';

export function useShowAudio(song: Song | undefined) {
  const { close, offer } = useAudio();
  // Closing also cancels an in-flight file load; a new stage song never inherits the old audio.
  useEffect(() => { close(); return close; }, [song?.id, close]);
  useEffect(() => { offer(song && hasPlayableAudio(song) ? song : null); }, [song, offer]);
}