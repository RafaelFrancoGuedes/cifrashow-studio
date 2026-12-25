import { useEffect, useMemo } from 'react';
import { useAudio } from '@/components/AudioPlayer';
import { fillMarks, lineAtTime, markableLines } from '@/lib/audio-sync';
import { parseContent } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import type { Song } from '@/lib/store';

/**
 * While this song's audio plays, keeps the line marked for that moment in the middle of the screen.
 * The audio's own clock is read every frame, so a line lights up at its mark, neither before nor late.
 * It only reads the player: with no marks, no audio or `on` false, nothing scrolls.
 * With the sheet's content, lines between two marks follow too, sharing the time between them.
 */
export function useAudioFollow(song: Song | undefined, on: boolean, content = ''): boolean {
  const audio = useAudio();
  const raw = song?.audioMarks;
  const marks = useMemo(() => (raw?.length && content ? fillMarks(markableLines(parseContent(formatChordContent(content))), raw) : raw), [raw, content]);
  const active = on && !!song && !!marks?.length && audio.media?.song.id === song.id && audio.playing;
  const { now } = audio;
  useEffect(() => {
    if (!active || !marks) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    let frame = 0, last: number | null = null, shown: Element | null = null;
    // The line is lit in the same frame its mark is reached, without waiting for a screen update.
    const tick = () => {
      const line = lineAtTime(marks, now());
      if (line !== last) {
        last = line;
        shown?.classList.remove('singing-line');
        shown = line === null ? null : document.querySelector(`[data-testid="chord-sheet"] [data-line="${line}"]`);
        shown?.classList.add('singing-line');
        shown?.scrollIntoView({ block: 'center', behavior });
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(frame); shown?.classList.remove('singing-line'); };
  }, [active, marks, now]);
  return active;
}
