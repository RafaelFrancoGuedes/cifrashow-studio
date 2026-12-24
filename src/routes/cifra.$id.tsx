import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, ChevronUp, Eraser, Headphones, Heart, ListPlus, Minus, Pause, Pencil, Play, Plus, Columns2, Maximize2, Mic, RotateCcw, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ChordSheet } from "@/components/cifra/ChordSheet";
import { actions, uid, useStore } from "@/lib/store";
import { transposeChord } from "@/lib/chords";
import { sheetFor } from "@/lib/music-rules";
import { useAutoScroll, useVoiceFollow, useWakeLock } from "@/lib/performance";
import { voiceStopMessage } from "@/lib/voice-follow";
import { BandControl, useBandLeader } from "@/components/BandSession";
import { initialBandState } from "@/lib/band-session";
import { cn } from "@/lib/utils";
import { AudioPlayButton, useAudio } from "@/components/AudioPlayer";
import { AudioSyncBar } from "@/components/AudioSync";
import { AudioSupportEditor } from "@/components/AudioSupportEditor";
import { hasAudioSupport } from "@/lib/audio-support";
import { useAudioFollow } from "@/hooks/use-audio-follow";
import { useCatalogAudio } from "@/hooks/use-catalog-audio";
import { useShareSong } from "@/hooks/use-share-song";

export const Route = createFileRoute("/cifra/$id")({
  head: () => ({ meta: [
    { title: "Cifra — CifraShow" },
    { name: "description", content: "Cifra limpa com transposição, capotraste, rolagem automática e diagramas." },
    { property: "og:title", content: "Cifra — CifraShow" },
    { property: "og:description", content: "Leia, transponha e toque com rolagem automática." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: CifraPage,
});

function CifraPage() {
  const { id } = Route.useParams();
  const song = useStore((s) => s.songs.find((x) => x.id === id));
  const { flats, fontSize, fit: fitSetting, columns: cols = false } = useStore((s) => s.settings);
  const fit = fitSetting !== false; const fitted = useRef(fontSize);
  const resize = (d: number) => actions.settings({ fit: false, fontSize: Math.max(12, Math.min(40, Math.round((fit ? fitted.current : fontSize) + d))) });
  const nav = useNavigate();
  const [playing, setPlaying] = useState(false);
  const [bars, setBars] = useState(false);
  const [voice, setVoice] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const share = useShareSong();
  useCatalogAudio(song);
  // A sheet with audio opens with both bars: the audio player, ready and small, above the scrolling one.
  const { offer } = useAudio();
  const withAudio = !!song && hasAudioSupport(song);
  useEffect(() => { offer(withAudio && song ? song : null); }, [offer, withAudio, song]);
  useEffect(() => () => offer(null), [offer]);
  useWakeLock(true);
  useAutoScroll(playing, song?.scrollSpeed ?? 1, () => setPlaying(false));

  const content = useMemo(() => (song ? sheetFor(song, flats) : ""), [song, flats]);
  useAudioFollow(song, !playing && !voice && !syncing, content);
  useVoiceFollow(voice && !!song, content, id, (reason) => { setVoice(false); toast.error(voiceStopMessage[reason]); });

  const bandState = useMemo(() => song ? { ...initialBandState(song, "Música avulsa", [song], 0, flats), playing, voice } : null, [song, flats, playing, voice]);
  useBandLeader(bandState);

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
        <span className="shrink-0 rounded-md bg-secondary px-2 py-1 font-mono text-sm font-bold text-chord"><span className="hidden sm:inline">Tom: </span>{keyNow}</span>
        <SetlistPicker songId={song.id} />
        <Button size="icon" variant="ghost" className="shrink-0" onClick={() => p({ favorite: !song.favorite })} aria-label="Favoritar"><Heart className={cn(song.favorite && "fill-primary text-primary")} /></Button>
        <Button size="icon" variant="ghost" className="shrink-0" asChild><Link to="/editar/$id" params={{ id: song.id }} aria-label="Editar"><Pencil /></Link></Button>
      </header>

      {bandState && <BandControl state={bandState} />}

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
              <Button size="icon" variant="outline" onClick={() => resize(-1)} aria-label="Diminuir fonte">A−</Button>
              <Button size="icon" variant="outline" onClick={() => resize(1)} aria-label="Aumentar fonte">A+</Button>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["original", "simplificada", "iniciante"] as const).map((l) => (
              <button key={l} aria-pressed={(song.level ?? "original") === l} onClick={() => p({ level: l })} className={cn("h-9 rounded-full px-3 font-semibold capitalize", (song.level ?? "original") === l ? "bg-primary text-primary-foreground" : "bg-secondary")}>{l}</button>
            ))}
            <Button size="sm" variant={fit ? "default" : "secondary"} aria-pressed={fit} onClick={() => actions.settings({ fit: !fit })}><Maximize2 /> Ajustar à tela</Button>
            <Button size="sm" variant={audioOpen ? "default" : "secondary"} aria-expanded={audioOpen} onClick={() => setAudioOpen(!audioOpen)}><Headphones /> Áudio de apoio</Button>
            <AudioPlayButton song={song} withLabel />
            {hasAudioSupport(song) && <Button size="sm" variant={song.audioMarks?.length ? "default" : "secondary"} onClick={() => { setPlaying(false); setVoice(false); setSyncing(true); setBars(false); if (!song.audioMarks?.length) toast.info("Toque em Marcar quando cada linha começar. Pode marcar só o começo de cada parte."); }}><Timer /> {song.audioMarks?.length ? "Editar sincronização" : "Sincronizar"}</Button>}
            {!!song.audioMarks?.length && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm("Limpar a sincronização desta cifra neste aparelho?")) { p({ audioMarks: [] }); toast.success("Sincronização limpa."); } }}><Eraser /> Limpar sincronização</Button>}
            {!fit && <Button size="sm" variant={cols ? "default" : "secondary"} className="hidden md:inline-flex" onClick={() => actions.settings({ columns: !cols })}><Columns2 /> Colunas</Button>}
          </div>
          {audioOpen && <AudioSupportEditor key={song.id} song={song} />}
        </div>
      )}
      {!syncing && (
        <button type="button" aria-expanded={bars} onClick={() => setBars(!bars)} className="flex h-9 w-full items-center justify-center gap-1 border-b bg-surface text-xs font-semibold text-muted-foreground hover:text-foreground">
          {bars ? <><ChevronUp className="size-4" /> Recolher menu</> : <><ChevronDown className="size-4" /> Mostrar menu</>}
        </button>
      )}

      <article className="w-full px-3 py-4 sm:px-6 lg:px-10" onClick={(e) => { if (syncing || (e.target as HTMLElement).closest("button")) return; if (playing) setPlaying(false); else setBars(!bars); }}>
        <ChordSheet content={content} fontSize={fontSize} columns={cols} {...(fit ? { fit: { min: 13, max: 32, reserve: 150 } } : {})} onLayout={(l) => { fitted.current = l.fontSize; }} />
        <div className="mt-10">
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { if (confirm("Excluir esta cifra?")) { actions.deleteSong(song.id); nav({ to: "/" }); } }}><Trash2 /> Excluir cifra</Button>
        </div>
      </article>

      {syncing ? <AudioSyncBar song={song} content={content} onDone={() => { setSyncing(false); if (song.audioMarks?.length && song.catalogId) void share(song.id); }} /> : <div role="group" aria-label="Rolagem da cifra" className="fixed inset-x-3 bottom-2 z-30 mx-auto flex max-w-xl items-center gap-2 rounded-2xl border bg-card/95 p-1.5 pr-3 shadow-[var(--shadow-soft)] backdrop-blur">
        <Button size="icon" className="size-9 shrink-0 rounded-lg" onClick={() => { setVoice(false); setPlaying(!playing); }} aria-label={playing ? "Pausar rolagem" : "Iniciar rolagem"}>{playing ? <Pause /> : <Play />}</Button>
        <Button size="icon" variant={voice ? "default" : "secondary"} className={cn("size-9 shrink-0 rounded-lg", voice && "animate-pulse")} aria-pressed={voice} aria-label="Rolar pela voz" onClick={() => { setPlaying(false); setVoice(!voice); }}><Mic /></Button>
        <Slider aria-label="Velocidade da rolagem" min={0.5} max={3} step={0.1} value={[song.scrollSpeed]} onValueChange={([v]) => p({ scrollSpeed: v ?? 1 })} className="flex-1" />
        <span className="w-9 shrink-0 text-right font-mono text-xs">{song.scrollSpeed.toFixed(1)}x</span>
      </div>}

    </div>
  );
}

/** Header button: put this song in one of the setlists, take it out, or start a new setlist with it. */
function SetlistPicker({ songId }: { songId: string }) {
  const lists = useStore((s) => s.setlists);
  const [open, setOpen] = useState(false); const [name, setName] = useState("");
  const sorted = useMemo(() => [...lists].sort((a, b) => b.updatedAt - a.updatedAt), [lists]);
  const toggle = (id: string) => {
    const list = lists.find((l) => l.id === id); if (!list) return;
    const has = list.songIds.includes(songId);
    actions.saveSetlist({ ...list, songIds: has ? list.songIds.filter((x) => x !== songId) : [...list.songIds, songId] });
    toast.success(has ? `Retirada de ${list.name}` : `Adicionada a ${list.name}`);
  };
  const create = () => {
    const title = name.trim() || "Novo repertório";
    actions.saveSetlist({ id: uid(), name: title, songIds: [songId], updatedAt: Date.now() });
    setName(""); setOpen(false); toast.success(`Setlist ${title} criada com esta música`);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" className="shrink-0 px-2.5"><ListPlus /> Setlist</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Enviar para setlist</DialogTitle><DialogDescription>Toque na setlist para colocar ou retirar esta música.</DialogDescription></DialogHeader>
        {sorted.length > 0 && (
          <ul className="divide-y rounded-xl border">
            {sorted.map((l) => {
              const has = l.songIds.includes(songId);
              return (
                <li key={l.id}>
                  <button type="button" aria-pressed={has} onClick={() => toggle(l.id)} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-left hover:bg-muted/60">
                    <span className="min-w-0"><span className="block truncate font-semibold">{l.name}</span><span className="block text-xs text-muted-foreground">{l.songIds.length} música{l.songIds.length === 1 ? "" : "s"}</span></span>
                    <span className={cn("grid size-7 place-items-center rounded-full border", has && "border-primary bg-primary text-primary-foreground")}>{has && <Check className="size-4" />}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <Input aria-label="Nome da nova setlist" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova setlist…" maxLength={80} className="h-11" />
          <Button className="h-11 shrink-0"><Plus /> Criar</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
