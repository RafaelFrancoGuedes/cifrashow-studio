import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { parseContent, parseChord } from "@/lib/chords";
import { formatChordContent } from '@/lib/chord-format';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { ChordPanel } from './ChordDiagram';
import { cn } from "@/lib/utils";
import { fitLayout, lineWords, measureSheet } from '@/lib/sheet-layout';

/** Fit the sheet to the screen: font between min and max px, `reserve` px of the viewport height kept for bars. */
export type SheetFit = { min: number; max: number; reserve: number };

export function ChordSheet({ content, fontSize, columns, onChord, fit, onLayout }: {
  content: string; fontSize: number; columns?: boolean; onChord?: (c: string) => void;
  fit?: SheetFit; onLayout?: (layout: { fontSize: number; columns: number }) => void;
}) {
  const blocks = useMemo(() => parseContent(formatChordContent(content)), [content]);
  const [active, setActive] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const sliding = useRef(false);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const fitOn = !!fit; const reserve = fit?.reserve ?? 0;
  useEffect(() => {
    const el = ref.current; if (!fitOn || !el) return;
    const update = () => setBox({ w: el.clientWidth, h: Math.max(240, window.innerHeight - reserve) });
    update();
    const observer = new ResizeObserver(update); observer.observe(el); window.addEventListener('resize', update);
    return () => { observer.disconnect(); window.removeEventListener('resize', update); };
  }, [fitOn, reserve]);
  const metrics = useMemo(() => measureSheet(blocks), [blocks]);
  const layout = fit && box && box.w > 0 ? fitLayout({ width: box.w, height: box.h, chars: metrics.chars, heightEm: metrics.heightEm, min: fit.min, max: fit.max, maxColumns: box.w >= 700 ? 3 : 1 }) : null;
  const size = layout?.fontSize ?? fontSize;
  const layoutSize = layout?.fontSize; const layoutColumns = layout?.columns;
  const report = useRef(onLayout); report.current = onLayout;
  useEffect(() => { if (layoutSize && layoutColumns) report.current?.({ fontSize: layoutSize, columns: layoutColumns }); }, [layoutSize, layoutColumns]);
  return (
    <div ref={ref} data-testid="chord-sheet" data-font-size={size} data-columns={layout?.columns ?? (columns ? 2 : 1)} className={cn("w-full font-mono leading-relaxed", !layout && columns && "md:columns-2 md:gap-10")} style={{ fontSize: size, ...(layout && layout.columns > 1 ? { columnCount: layout.columns, columnGap: 40 } : {}) }} onPointerMove={(event) => {
      if (event.pointerType !== 'touch' || event.buttons === 0 || !sliding.current) return;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-chord-key]');
      if (target && event.currentTarget.contains(target)) setActive(target.dataset['chordKey'] ?? null);
    }} onPointerUp={() => { sliding.current = false; }} onPointerCancel={() => { sliding.current = false; }}>
      {blocks.map((b, i) => {
        if (b.type === "empty") return <div key={i} className="h-[0.9em]" />;
        if (b.type === "section") return (
          <h2 key={i} className="mt-6 mb-2 flex items-center gap-3 break-after-avoid font-sans text-sm font-extrabold text-section"><span>{b.name}</span><span className="h-px flex-1 bg-border" /></h2>
        );
        const hasChord = b.segments.some((s) => s.chord);
        // Instrumental lines (intro, solos) show only their chords, without an empty lyric row below.
        const instrumental = hasChord && b.segments.every((s) => !s.text.trim());
        return (
          <div key={i} data-line={i} className="mb-1 flex flex-wrap whitespace-pre-wrap break-inside-avoid">
            {lineWords(b.segments).map((word, w) => <span key={w} className="inline-flex max-w-full">{word.map((s, k) => { const j = s.segment; return (
              <span key={k} className="inline-flex min-w-0 flex-col">
                {hasChord && (
                  <span className="h-[1.6em]">
                    {s.chord && parseChord(s.chord) && <Popover open={active === `${i}-${j}`} onOpenChange={(open) => { if (!open) setActive(null); }}>
                      <PopoverAnchor asChild><Button type="button" variant="ghost" data-chord-key={`${i}-${j}`} aria-label={`Ver acorde ${s.chord}`} aria-expanded={active === `${i}-${j}`} onClick={() => { setActive(`${i}-${j}`); if (s.chord) onChord?.(s.chord); }} onPointerEnter={(event) => { if (event.pointerType === 'mouse') setActive(`${i}-${j}`); }} onPointerDown={(event) => { if (event.pointerType !== 'touch') return; sliding.current = true; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} className="chord-tap h-auto min-w-0 py-0 text-[1em] leading-normal">{s.chord}</Button></PopoverAnchor>
                      <PopoverContent aria-label={`Acorde ${s.chord}`} side="bottom" collisionPadding={16} className="max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-2rem)] overflow-auto whitespace-normal font-sans" onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}>
                        <Button size="icon" variant="ghost" className="absolute right-1 top-1" aria-label="Fechar acorde" onClick={() => setActive(null)}><X /></Button>
                        <ChordPanel key={s.chord} chord={s.chord} />
                      </PopoverContent>
                    </Popover>}
                  </span>
                )}
                {!instrumental && <span className="break-words">{s.text || (s.chord ? " " : "")}{s.chord && s.text.length < s.chord.length ? " ".repeat(s.chord.length - s.text.length + 1) : ""}</span>}
                {instrumental && <span className="w-[0.6em]" />}
              </span>
            ); })}</span>)}
          </div>
        );
      })}
    </div>
  );
}
