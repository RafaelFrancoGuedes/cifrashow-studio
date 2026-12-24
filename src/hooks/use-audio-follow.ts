import { useEffect, useMemo } from 'react';
import { useAudio } from '@/components/AudioPlayer';
import { fillMarks, lineAtTime, markableLines } from '@/lib/audio-sync';
import { parseContent } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import type { Song } from '@/lib/store';

/**
 * While this song's audio plays, keeps the line marked for that moment in the middle of the screen.
 * It only reads the player: with no marks, no audio or `on` false, nothing scrolls.
 * With the sheet's content, lines between two marks follow too, sharing the time between them.
 */
export function useAudioFollow(song: Song | undefined, on: boolean, content = ''): boolean {
  const audio = useAudio();
  const raw = song?.audioMarks;
  const marks = useMemo(() => (raw?.length && content ? fillMarks(markableLines(parseContent(formatChordContent(content))), raw) : raw), [raw, content]);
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
