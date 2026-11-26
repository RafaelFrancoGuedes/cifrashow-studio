import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Heart, Minus, Pause, Pencil, Play, Plus, Columns2, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { ChordSheet } from "@/components/cifra/ChordSheet";
import { ChordPanel } from "@/components/cifra/ChordDiagram";
import { actions, useStore } from "@/lib/store";
import { mapChords, simplifyChord, transposeChord, type SimplifyLevel } from "@/lib/chords";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/cifra/$id")({
  head: () => ({ meta: [
    { title: "Cifra — CifraShow" },
    { name: "description", content: "Cifra limpa com transposição, capotraste, rolagem automática e diagramas." },
    { property: "og:title", content: "Cifra — CifraShow" },
    { property: "og:description", content: "Leia, transponha e toque com rolagem automática." },
  ] }),
  component: CifraPage,
});

export function useAutoScroll(playing: boolean, speed: number, onEnd?: () => void) {
  const sp = useRef(speed); sp.current = speed;
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), acc = 0;
    const tick = (t: number) => {
      acc += ((t - last) / 1000) * 22 * sp.current; last = t;
      if (acc >= 1) { const px = Math.floor(acc); acc -= px; window.scrollBy(0, px); }
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 2) { onEnd?.(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, onEnd]);
}

export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => { lock?.release().catch(() => {}); };
  }, [on]);
}

function CifraPage() {
  const { id } = Route.useParams();
  const song = useStore((s) => s.songs.find((x) => x.id === id));
  const { flats, fontSize } = useStore((s) => s.settings);
  const nav = useNavigate();
  const [playing, setPlaying] = useState(false);
  const [level, setLevel] = useState<SimplifyLevel>("original");
  const [cols, setCols] = useState(false);
  const [chordsOnly, setChordsOnly] = useState(false);
  const [chord, setChord] = useState<string | null>(null);
  const [bars, setBars] = useState(true);
  useWakeLock(true);
  useAutoScroll(playing, song?.scrollSpeed ?? 1);

  const content = useMemo(() => {
    if (!song) return "";
    const shift = song.transpose - song.capo;
    return mapChords(song.content, (c) => simplifyChord(transposeChord(c, shift, flats), level));
  }, [song, flats, level]);

  if (!song) return (
    <div className="grid min-h-screen place-items-center p-6 text-center">
      <div><p className="mb-4 text-muted-foreground">Cifra não encontrada.</p><Button asChild><Link to="/">Voltar à biblioteca</Link></Button></div>
    </div>
  );
  const p = (x: Partial<typeof song>) => actions.patchSong(song.id, x);
  const keyNow = transposeChord(song.key, song.transpose, flats);
  const shapeKey = transposeChord(song.key, song.transpose - song.capo, flats);

  return (
    <div className="min-h-screen pb-40">
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-2 py-2 backdrop-blur">
        <Button size="icon" variant="ghost" onClick={() => nav({ to: "/" })} aria-label="Voltar"><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg font-bold leading-tight">{song.title}</div>
          <div className="truncate text-xs text-muted-foreground">{song.artist}</div>
        </div>
        <span className="rounded-md bg-secondary px-2 py-1 font-mono text-sm font-bold text-chord">Tom: {keyNow}</span>
        <Button size="icon" variant="ghost" onClick={() => p({ favorite: !song.favorite })} aria-label="Favoritar"><Heart className={cn(song.favorite && "fill-primary text-primary")} /></Button>
        <Button size="icon" variant="ghost" asChild><Link to="/editar/$id" params={{ id: song.id }} aria-label="Editar"><Pencil /></Link></Button>
      </header>

      {bars && (
        <div className="space-y-3 border-b bg-surface px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-16 font-semibold">Tom</span>
            <Button size="icon" variant="outline" onClick={() => p({ transpose: song.transpose - 1 })} aria-label="Meio tom abaixo"><Minus /></Button>
            <span className="w-10 text-center font-mono font-bold text-chord">{keyNow}</span>
            <Button size="icon" variant="outline" onClick={() => p({ transpose: song.transpose + 1 })} aria-label="Meio tom acima"><Plus /></Button>
            <Button size="sm" variant="ghost" onClick={() => p({ transpose: 0 })}><RotateCcw /> Original</Button>
            <Button size="sm" variant="ghost" onClick={() => actions.settings({ flats: !flats })}>{flats ? "♭ bemóis" : "♯ sustenidos"}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-16 font-semibold">Capo</span>
            <select value={song.capo} onChange={(e) => p({ capo: Number(e.target.value) })} className="h-10 rounded-md border bg-card px-2">
              {Array.from({ length: 13 }, (_, i) => <option key={i} value={i}>{i === 0 ? "Sem capo" : `Casa ${i}`}</option>)}
            </select>
            {song.capo > 0 && <span className="text-muted-foreground">Formas de {shapeKey} soando em {keyNow}</span>}
            <span className="ml-auto flex items-center gap-1">
              <Button size="icon" variant="outline" onClick={() => actions.settings({ fontSize: Math.max(12, fontSize - 1) })} aria-label="Diminuir fonte">A−</Button>
              <Button size="icon" variant="outline" onClick={() => actions.settings({ fontSize: Math.min(30, fontSize + 1) })} aria-label="Aumentar fonte">A+</Button>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["original", "simplificada", "iniciante"] as const).map((l) => (
              <button key={l} onClick={() => setLevel(l)} className={cn("h-9 rounded-full px-3 font-semibold capitalize", level === l ? "bg-primary text-primary-foreground" : "bg-secondary")}>{l}</button>
            ))}
            <button onClick={() => setChordsOnly(!chordsOnly)} className={cn("h-9 rounded-full px-3 font-semibold", chordsOnly ? "bg-primary text-primary-foreground" : "bg-secondary")}>Só acordes</button>
            <Button size="sm" variant={cols ? "default" : "secondary"} className="hidden md:inline-flex" onClick={() => setCols(!cols)}><Columns2 /> Colunas</Button>
          </div>
        </div>
      )}

      <article className="mx-auto max-w-5xl px-4 py-4" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) return; if (playing) setPlaying(false); else setBars(!bars); }}>
        <ChordSheet content={content} fontSize={fontSize} columns={cols} chordsOnly={chordsOnly} onChord={setChord} />
        {song.sourceUrl && <p className="mt-8 text-xs text-muted-foreground">Fonte: {song.sourceUrl} · Uso pessoal.</p>}
        <div className="mt-10">
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { if (confirm("Excluir esta cifra?")) { actions.deleteSong(song.id); nav({ to: "/" }); } }}><Trash2 /> Excluir cifra</Button>
        </div>
      </article>

      <div className="fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border bg-card/95 p-2 pr-4 shadow-[var(--shadow-soft)] backdrop-blur">
        <Button size="icon" className="size-12 rounded-xl" onClick={() => setPlaying(!playing)} aria-label={playing ? "Pausar rolagem" : "Iniciar rolagem"}>{playing ? <Pause /> : <Play />}</Button>
        <Slider min={0.5} max={3} step={0.1} value={[song.scrollSpeed]} onValueChange={([v]) => p({ scrollSpeed: v ?? 1 })} className="flex-1" />
        <span className="w-10 text-right font-mono text-sm">{song.scrollSpeed.toFixed(1)}x</span>
      </div>

      <Drawer open={!!chord} onOpenChange={(o) => !o && setChord(null)}>
        <DrawerContent>
          <DrawerHeader><DrawerTitle className="sr-only">Acorde {chord}</DrawerTitle></DrawerHeader>
          <div className="px-4 pb-8">{chord && <ChordPanel key={chord} chord={chord} />}</div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

