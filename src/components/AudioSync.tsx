import { useEffect, useMemo, useRef } from 'react';
import { Check, Timer, Undo2 } from 'lucide-react';
import { Button } from './ui/button';
import { useAudio } from './AudioPlayer';
import { addMark, markableLines, nextMarkLine, undoMark } from '@/lib/audio-sync';
import { parseContent } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import { actions, type Song } from '@/lib/store';

/** Marking bar of the reader: while the audio plays, one tap tells when each line starts. */
export function AudioSyncBar({ song, content, onDone }: { song: Song; content: string; onDone: () => void }) {
  const audio = useAudio();
  const lines = useMemo(() => markableLines(parseContent(formatChordContent(content))), [content]);
  const marks = song.audioMarks ?? [];
  const mine = audio.media?.song.id === song.id;
  const time = mine ? audio.currentTime : 0;
  const target = nextMarkLine(lines, marks, time);
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; if (!mine) audio.open(song); } }, [audio, mine, song]);

  const live = useRef({ marks, time, target, mine }); live.current = { marks, time, target, mine };
  const mark = (line: number | null) => {
    const now = live.current;
    if (line === null || !now.mine) return;
    actions.patchSong(song.id, { audioMarks: addMark(now.marks, line, now.time) });
  };
  const markRef = useRef(mark); markRef.current = mark;

  // The line to mark next stays highlighted in the middle of the screen.
  useEffect(() => {
    if (target === null) return;
    const el = document.querySelector(`[data-testid="chord-sheet"] [data-line="${target}"]`);
    if (!el) return;
    el.classList.add('singing-line');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return () => el.classList.remove('singing-line');
  }, [target]);

  // Tapping a line marks that line, so instrumental parts can be skipped; the space bar marks the next one.
  useEffect(() => {
    const click = (event: MouseEvent) => {
      const el = event.target as HTMLElement | null;
      if (!el || el.closest('button,a,input')) return;
      const line = el.closest<HTMLElement>('[data-testid="chord-sheet"] [data-line]');
      if (line) markRef.current(Number(line.dataset['line']));
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== ' ' || (event.target as HTMLElement | null)?.closest('input,textarea,button')) return;
      event.preventDefault(); markRef.current(live.current.target);
    };
    document.addEventListener('click', click); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', click); window.removeEventListener('keydown', key); };
  }, []);

  const undo = () => { const result = undoMark(marks, time); actions.patchSong(song.id, { audioMarks: result.marks }); audio.seek(result.seek); };
  const position = target === null ? lines.length : lines.indexOf(target) + 1;
  return (
    <div role="region" aria-label="Sincronizar áudio com a cifra" className="fixed inset-x-3 bottom-3 z-30 mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-2xl border bg-card/95 p-2 shadow-[var(--shadow-soft)] backdrop-blur">
      <Button className="h-12 min-w-0 rounded-xl" disabled={target === null || !mine || audio.loading} onClick={() => mark(target)}>
        <Timer className="shrink-0" /><span className="truncate">{target === null ? 'Todas as linhas marcadas' : `Marcar linha ${position} de ${lines.length}`}</span>
      </Button>
      <Button size="icon" variant="secondary" className="size-12 shrink-0 rounded-xl" aria-label="Desfazer última marcação" disabled={!marks.length} onClick={undo}><Undo2 /></Button>
      <Button variant="secondary" className="h-12 shrink-0 rounded-xl" onClick={onDone}><Check /> Concluir</Button>
    </div>
  );
}
