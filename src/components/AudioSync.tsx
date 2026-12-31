import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eraser, Play, SlidersHorizontal, Timer, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { useAudio } from './AudioPlayer';
import { addMark, editMark, fillMarks, formatMarkTime, lineAfter, markableLines, nextMarkLine, parseMarkTime, removeMark, shiftMarks, undoMark, type AudioMark } from '@/lib/audio-sync';
import { parseContent } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import { actions, type Song } from '@/lib/store';
import { cn } from '@/lib/utils';

const SLOW = 0.75;

/** Marking bar of the reader: while the audio plays, one tap tells when each line starts. */
export function AudioSyncBar({ song, content, onDone }: { song: Song; content: string; onDone: () => void }) {
  const audio = useAudio();
  const blocks = useMemo(() => parseContent(formatChordContent(content)), [content]);
  const lines = useMemo(() => markableLines(blocks), [blocks]);
  const marks = song.audioMarks ?? [];
  const mine = audio.media?.song.id === song.id;
  const time = mine ? audio.currentTime : 0;
  // The marking place is the musician's: a mark moves it one line down, and older marks never move it.
  const [place, setPlace] = useState<number | null>(() => nextMarkLine(lines, marks, time));
  const target = place !== null && lines.includes(place) ? place : null;
  const [editing, setEditing] = useState(false);
  const started = useRef(false);
  // Mark against the recording that will actually play: the chosen source
  // (personal VS first), never silently the YouTube link.
  useEffect(() => { if (!started.current) { started.current = true; if (!mine) audio.openSource(song); } }, [audio, mine, song]);
  // Marking may run slower; leaving the marking always returns the audio to its normal speed.
  const { setRate } = audio;
  useEffect(() => () => setRate(1), [setRate]);

  const ready = mine && !audio.loading;
  const live = useRef({ marks, target, ready, lines }); live.current = { marks, target, ready, lines };
  const save = (next: AudioMark[]) => actions.patchSong(song.id, { audioMarks: next });
  // The mark takes the audio's own clock at the instant of the touch, not the time shown on screen.
  const mark = (line: number | null) => {
    const state = live.current;
    if (line === null || !state.ready) return;
    const next = addMark(state.marks, line, audio.now());
    live.current = { ...state, marks: next };
    save(next); setPlace(lineAfter(state.lines, line));
  };
  const markRef = useRef(mark); markRef.current = mark;

  // Only when the musician moves the audio (or it starts over) does the marking place go to that moment.
  const lastTime = useRef(time);
  useEffect(() => {
    const before = lastTime.current; lastTime.current = time;
    if (time < before - 0.3 || time > before + 2.5) setPlace(nextMarkLine(live.current.lines, live.current.marks, time));
  }, [time]);

  // The line waiting for its mark stays in the middle of the screen; the one above, already marked, is the one being sung.
  const sung = [...lines].reverse().find((line) => (target === null || line < target) && marks.some((m) => m.line === line)) ?? null;
  useEffect(() => {
    if (target === null) return;
    const el = document.querySelector(`[data-testid="chord-sheet"] [data-line="${target}"]`);
    if (!el) return;
    el.classList.add('marking-line');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return () => el.classList.remove('marking-line');
  }, [target]);
  useEffect(() => {
    if (sung === null) return;
    const el = document.querySelector(`[data-testid="chord-sheet"] [data-line="${sung}"]`);
    if (!el) return;
    el.classList.add('singing-line');
    return () => el.classList.remove('singing-line');
  }, [sung]);

  // Tapping a line marks that line, so instrumental parts can be skipped; the space bar marks the next one.
  useEffect(() => {
    const click = (event: MouseEvent) => {
      const el = event.target as HTMLElement | null;
      if (!el || el.closest('button,a,input')) return;
      const line = el.closest<HTMLElement>('[data-testid="chord-sheet"] [data-line]');
      if (line) markRef.current(Number(line.dataset['line']));
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== ' ' || (event.target as HTMLElement | null)?.closest('input,textarea,button,[role="dialog"]')) return;
      event.preventDefault(); markRef.current(live.current.target);
    };
    document.addEventListener('click', click); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', click); window.removeEventListener('keydown', key); };
  }, []);

  const undo = () => { const result = undoMark(marks, target); save(result.marks); setPlace(result.line); lastTime.current = result.seek; audio.seek(result.seek); };
  const clear = () => { save([]); setPlace(lines[0] ?? null); lastTime.current = 0; audio.seek(0); };
  const position = target === null ? lines.length : lines.indexOf(target) + 1;
  const slow = audio.rate !== 1;
  return (
    <div role="region" aria-label="Sincronizar áudio com a cifra" className="fixed inset-x-3 bottom-2 z-30 mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] items-center gap-1.5 rounded-2xl border bg-card/95 p-1.5 shadow-[var(--shadow-soft)] backdrop-blur">
      <Button className="h-9 min-w-0 rounded-lg px-2" disabled={target === null || !ready}
        onPointerDown={(event) => { if (event.button === 0) mark(target); }}
        onClick={(event) => { if (event.detail === 0) mark(target); }}>
        <Timer className="shrink-0" /><span className="truncate">{target === null ? 'Tudo marcado' : `Marcar linha ${position}/${lines.length}`}</span>
      </Button>
      <Button size="icon" variant="secondary" className="size-9 shrink-0 rounded-lg" aria-label="Desfazer última marcação" disabled={!marks.length} onClick={undo}><Undo2 /></Button>
      <Button variant={slow ? 'default' : 'secondary'} className="h-9 shrink-0 rounded-lg px-2 font-mono text-xs" aria-pressed={slow} aria-label="Tocar o áudio mais devagar para marcar" disabled={!mine} onClick={() => setRate(slow ? 1 : SLOW)}>{slow ? '0,75x' : '1x'}</Button>
      <Button size="icon" variant="secondary" className="size-9 shrink-0 rounded-lg" aria-label="Ajustar os tempos da sincronização" onClick={() => setEditing(true)}><SlidersHorizontal /></Button>
      <Button size="icon" className="size-9 shrink-0 rounded-lg" aria-label="Concluir sincronização" onClick={onDone}><Check /></Button>
      <SyncTimes open={editing} onOpenChange={setEditing} song={song} blocks={blocks} lines={lines} marks={marks} save={save} clear={clear} current={mine ? time : null} />
    </div>
  );
}

/** Fine adjustment: the exact second of each line, the whole synchronization earlier or later, or starting over. */
function SyncTimes({ open, onOpenChange, song, blocks, lines, marks, save, clear, current }: { clear: () => void; open: boolean; onOpenChange: (open: boolean) => void; song: Song; blocks: ReturnType<typeof parseContent>; lines: number[]; marks: AudioMark[]; save: (marks: AudioMark[]) => void; current: number | null }) {
  const audio = useAudio();
  const marked = useMemo(() => new Map(marks.map((m) => [m.line, m.time])), [marks]);
  const guessed = useMemo(() => new Map(fillMarks(lines, marks).map((m) => [m.line, m.time])), [lines, marks]);
  const playing = current === null ? null : [...guessed].filter(([, time]) => time <= current).pop()?.[0] ?? null;
  const text = (line: number) => {
    const block = blocks[line];
    if (block?.type !== 'line') return '';
    return block.segments.map((s) => s.text).join('').trim() || block.segments.map((s) => s.chord ?? '').join(' ').trim();
  };
  const commit = (line: number, value: string) => {
    if (!value.trim()) { if (marked.has(line)) save(removeMark(marks, line)); return true; }
    const shown = marked.get(line);
    if (shown !== undefined && value.trim() === formatMarkTime(shown)) return true;
    const time = parseMarkTime(value);
    if (time === null) { toast.error('Escreva o tempo como 1:23,50 ou em segundos, como 83,5.'); return false; }
    if (time === marked.get(line)) return true;
    const next = editMark(marks, line, time);
    if (!next) { toast.error('O tempo precisa ficar depois da linha de cima e antes da linha de baixo.'); return false; }
    save(next); return true;
  };
  const listen = (time: number) => { audio.seek(Math.max(0, time - 0.3)); if (!audio.playing) audio.toggle(song); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-3">
        <DialogHeader>
          <DialogTitle>Ajustar sincronização</DialogTitle>
          <DialogDescription>Escreva o segundo exato em que cada linha começa. Linhas sem tempo dividem o intervalo entre as marcadas.</DialogDescription>
        </DialogHeader>
        {audio.media?.kind === 'vs' && !!marks.length && <p className="text-sm text-muted-foreground">Você está ouvindo o VS. Se as marcas foram feitas em outra gravação e ficarem deslocadas, use o Mover tudo abaixo.</p>}
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="mr-auto font-semibold">Mover tudo</span>
          {[-0.5, -0.1, 0.1, 0.5].map((step) => (
            <Button key={step} size="sm" variant="secondary" className="px-2 font-mono" disabled={!marks.length} aria-label={`${step < 0 ? 'Adiantar' : 'Atrasar'} toda a sincronização em ${String(Math.abs(step)).replace('.', ',')} segundo`} onClick={() => save(shiftMarks(marks, step))}>{step > 0 ? '+' : '−'}{String(Math.abs(step)).replace('.', ',')}s</Button>
          ))}
        </div>
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-xl border" aria-label="Tempo de cada linha">
          {lines.map((line, index) => {
            const time = marked.get(line); const guess = guessed.get(line);
            return (
              <li key={line} className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-1.5 px-2 py-1.5', playing === line && 'bg-primary/10')}>
                <span className="min-w-0 truncate text-sm"><span className="mr-1.5 font-mono text-xs text-muted-foreground">{index + 1}</span>{text(line)}</span>
                <Input key={`${line}-${time ?? 'x'}`} aria-label={`Tempo da linha ${index + 1}`} inputMode="decimal" defaultValue={time === undefined ? '' : formatMarkTime(time)} placeholder={guess === undefined ? '—' : `≈${formatMarkTime(guess)}`} className="h-9 w-[5.5rem] px-2 text-center font-mono text-sm"
                  onBlur={(e) => { if (!commit(line, e.currentTarget.value)) e.currentTarget.value = time === undefined ? '' : formatMarkTime(time); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                <Button size="icon" variant="ghost" className="size-9" aria-label={`Ouvir a partir da linha ${index + 1}`} disabled={guess === undefined} onClick={() => { if (guess !== undefined) listen(guess); }}><Play /></Button>
                <Button size="icon" variant="ghost" className="size-9" aria-label={`Tirar a marcação da linha ${index + 1}`} disabled={time === undefined} onClick={() => save(removeMark(marks, line))}><X /></Button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" className="text-destructive" disabled={!marks.length} onClick={() => { if (confirm('Limpar todas as marcações e começar de novo?')) clear(); }}><Eraser /> Limpar sincronização</Button>
          <Button size="sm" onClick={() => onOpenChange(false)}><Check /> Pronto</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
