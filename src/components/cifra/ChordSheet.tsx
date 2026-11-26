import { parseContent } from "@/lib/chords";
import { cn } from "@/lib/utils";

export function ChordSheet({ content, fontSize, columns, onChord, chordsOnly }: {
  content: string; fontSize: number; columns?: boolean; chordsOnly?: boolean; onChord?: (c: string) => void;
}) {
  const blocks = parseContent(content);
  return (
    <div className={cn("font-mono leading-snug", columns && "md:columns-2 md:gap-10")} style={{ fontSize }}>
      {blocks.map((b, i) => {
        if (b.type === "empty") return <div key={i} className="h-[0.9em]" />;
        if (b.type === "section") return (
          <div key={i} className="mt-4 mb-1 break-after-avoid font-sans text-[0.72em] font-extrabold tracking-[0.18em] text-section">{b.name}</div>
        );
        const hasChord = b.segments.some((s) => s.chord);
        if (chordsOnly && !hasChord) return null;
        return (
          <div key={i} className="flex flex-wrap whitespace-pre break-inside-avoid">
            {b.segments.map((s, j) => (
              <span key={j} className="inline-flex flex-col">
                {hasChord && (
                  <span className="h-[1.3em]">
                    {s.chord && <button type="button" onClick={() => onChord?.(s.chord!)} className="chord-tap">{s.chord}</button>}
                  </span>
                )}
                {!chordsOnly && <span>{s.text || (s.chord ? " " : "")}{s.chord && s.text.length < s.chord.length ? " ".repeat(s.chord.length - s.text.length + 1) : ""}</span>}
                {chordsOnly && <span className="w-[0.6em]" />}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
