import { useEffect } from 'react';
import { useAudio } from '@/components/AudioPlayer';
import { lineAtTime } from '@/lib/audio-sync';
import type { Song } from '@/lib/store';

/**
 * While this song's audio plays, keeps the line marked for that moment in the middle of the screen.
 * It only reads the player: with no marks, no audio or `on` false, nothing scrolls.
 */
export function useAudioFollow(song: Song | undefined, on: boolean): boolean {
  const audio = useAudio();
  const marks = song?.audioMarks;
  const active = on && !!song && !!marks?.length && audio.media?.song.id === song.id && audio.playing;
  const line = active && marks ? lineAtTime(marks, audio.currentTime) : null;
  useEffect(() => {
    if (line === null) return;
    const el = document.querySelector(`[data-testid="chord-sheet"] [data-line="${line}"]`);
    if (!el) return;
    el.classList.add('singing-line');
    el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return () => el.classList.remove('singing-line');
  }, [line]);
  return active;
}
