import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { parseContent, parseChord } from "@/lib/chords";
import { formatChordContent } from '@/lib/chord-format';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { ChordPanel } from './ChordDiagram';
import { cn } from "@/lib/utils";

export function ChordSheet({ content, fontSize, columns, onChord, chordsOnly }: {
  content: string; fontSize: number; columns?: boolean; chordsOnly?: boolean; onChord?: (c: string) => void;
}) {
  const blocks = useMemo(() => parseContent(formatChordContent(content)), [content]);
  const [active, setActive] = useState<string | null>(null);
  return (
    <div className={cn("font-mono leading-relaxed", columns && "md:columns-2 md:gap-10")} style={{ fontSize }} onPointerMove={(event) => {
      if (event.pointerType !== 'touch' || event.buttons === 0) return;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-chord-key]');
      if (target && event.currentTarget.contains(target)) setActive(target.dataset['chordKey'] ?? null);
    }}>
      {blocks.map((b, i) => {
        if (b.type === "empty") return <div key={i} className="h-[0.9em]" />;
        if (b.type === "section") return (
          <h2 key={i} className="mt-6 mb-2 flex items-center gap-3 break-after-avoid font-sans text-sm font-extrabold text-section"><span>{b.name}</span><span className="h-px flex-1 bg-border" /></h2>
        );
        const hasChord = b.segments.some((s) => s.chord);
        if (chordsOnly && !hasChord) return null;
        return (
          <div key={i} className="mb-1 flex flex-wrap whitespace-pre-wrap break-inside-avoid">
            {b.segments.map((s, j) => (
              <span key={j} className="inline-flex max-w-full flex-col">
                {hasChord && (
                  <span className="h-[1.6em]">
                    {s.chord && parseChord(s.chord) && <Popover open={active === `${i}-${j}`} onOpenChange={(open) => { if (!open) setActive(null); }}>
                      <PopoverAnchor asChild><Button type="button" variant="ghost" data-chord-key={`${i}-${j}`} aria-label={`Ver acorde ${s.chord}`} aria-expanded={active === `${i}-${j}`} onClick={() => { setActive(`${i}-${j}`); if (s.chord) onChord?.(s.chord); }} onPointerEnter={(event) => { if (event.pointerType === 'mouse') setActive(`${i}-${j}`); }} onPointerDown={(event) => { if (event.pointerType === 'touch' && event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} className="chord-tap h-auto min-w-0 py-0 text-[1em] leading-normal">{s.chord}</Button></PopoverAnchor>
                      <PopoverContent aria-label={`Acorde ${s.chord}`} side="bottom" collisionPadding={16} className="max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-2rem)] overflow-auto whitespace-normal font-sans" onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}>
                        <Button size="icon" variant="ghost" className="absolute right-1 top-1" aria-label="Fechar acorde" onClick={() => setActive(null)}><X /></Button>
                        <ChordPanel key={s.chord} chord={s.chord} />
                      </PopoverContent>
                    </Popover>}
                  </span>
                )}
                {!chordsOnly && <span className="break-words">{s.text || (s.chord ? " " : "")}{s.chord && s.text.length < s.chord.length ? " ".repeat(s.chord.length - s.text.length + 1) : ""}</span>}
                {chordsOnly && <span className="w-[0.6em]" />}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
