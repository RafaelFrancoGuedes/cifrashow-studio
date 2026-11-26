import { useState } from "react";
import { ChevronLeft, ChevronRight, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chordIntervals, chordNotes, guitarShapes, noteIndex, parseChord, type Shape } from "@/lib/chords";
import { playChord } from "@/lib/audio";

export function GuitarDiagram({ shape }: { shape: Shape }) {
  const played = shape.frets.filter((f): f is number => f !== null && f > 0);
  const max = played.length ? Math.max(...played) : 0;
  const base = max > 4 ? Math.min(...played) : 1;
  const W = 150, H = 170, x0 = 25, y0 = 30, sx = 20, sy = 26;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-auto text-foreground" role="img" aria-label="Diagrama de violão">
      {base === 1 ? <rect x={x0} y={y0 - 4} width={sx * 5} height={4} className="fill-current" /> : <text x={4} y={y0 + sy / 2 + 4} fontSize={11} className="fill-current">{base}ª</text>}
      {[0, 1, 2, 3, 4, 5].map((i) => <line key={"s" + i} x1={x0 + i * sx} y1={y0} x2={x0 + i * sx} y2={y0 + sy * 5} className="stroke-current" strokeWidth={1} opacity={0.6} />)}
      {[0, 1, 2, 3, 4, 5].map((i) => <line key={"f" + i} x1={x0} y1={y0 + i * sy} x2={x0 + sx * 5} y2={y0 + i * sy} className="stroke-current" strokeWidth={1} opacity={0.6} />)}
      {shape.barre !== undefined && shape.barre >= base && (
        <rect x={x0 - 7} y={y0 + (shape.barre - base) * sy + sy / 2 - 7} width={sx * 5 + 14} height={14} rx={7} className="fill-chord" />
      )}
      {shape.frets.map((f, i) => {
        const x = x0 + i * sx;
        if (f === null) return <text key={i} x={x} y={y0 - 10} fontSize={12} textAnchor="middle" className="fill-current">×</text>;
        if (f === 0) return <circle key={i} cx={x} cy={y0 - 14} r={4.5} fill="none" className="stroke-current" strokeWidth={1.5} />;
        if (f === shape.barre) return null;
        return <circle key={i} cx={x} cy={y0 + (f - base) * sy + sy / 2} r={7} className="fill-chord" />;
      })}
    </svg>
  );
}

export function KeyboardDiagram({ chord }: { chord: string }) {
  const p = parseChord(chord);
  if (!p) return null;
  const r = noteIndex(p.root);
  const lit = new Set(chordIntervals(p.quality).map((i) => (r + i) % 24));
  const whites = [0, 2, 4, 5, 7, 9, 11];
  const blacks = [1, 3, 6, 8, 10];
  const ww = 14;
  const keys = [0, 1].flatMap((o) => whites.map((n) => n + o * 12));
  return (
    <svg viewBox={`0 0 ${ww * 14} 60`} className="h-16 w-full max-w-xs" role="img" aria-label="Teclado">
      {keys.map((n, i) => <rect key={n} x={i * ww} y={0} width={ww - 1} height={58} rx={2} className={lit.has(n) ? "fill-chord" : "fill-card stroke-border"} strokeWidth={1} />)}
      {[0, 1].flatMap((o) => blacks.map((n) => {
        const idx = whites.filter((w) => w < n).length + o * 7;
        const k = n + o * 12;
        return <rect key={k} x={idx * ww - 4.5} y={0} width={9} height={36} rx={1.5} className={lit.has(k) ? "fill-primary" : "fill-foreground"} />;
      }))}
    </svg>
  );
}

export function ChordPanel({ chord }: { chord: string }) {
  const shapes = guitarShapes(chord);
  const [i, setI] = useState(0);
  const s = shapes[i];
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-3">
        <span className="font-mono text-4xl font-bold text-chord">{chord}</span>
        <Button size="icon" variant="secondary" onClick={() => playChord(chord)} aria-label="Tocar acorde"><Volume2 /></Button>
      </div>
      <p className="text-sm text-muted-foreground">Notas: <span className="font-mono text-foreground">{chordNotes(chord).join(" · ")}</span></p>
      {s ? (
        <div className="flex items-center gap-2">
          <Button size="icon" variant="ghost" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Anterior"><ChevronLeft /></Button>
          <div className="flex flex-col items-center">
            <GuitarDiagram shape={s} />
            <span className="text-xs text-muted-foreground">{s.label} · {i + 1}/{shapes.length}</span>
          </div>
          <Button size="icon" variant="ghost" disabled={i >= shapes.length - 1} onClick={() => setI(i + 1)} aria-label="Próxima"><ChevronRight /></Button>
        </div>
      ) : <p className="text-sm text-muted-foreground">Sem diagrama de violão para este acorde.</p>}
      <KeyboardDiagram chord={chord} />
    </div>
  );
}
