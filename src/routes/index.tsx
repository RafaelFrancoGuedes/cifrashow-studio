import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Heart, Search, Music2 } from "lucide-react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { Input } from "@/components/ui/input";
import { useStore, type Song } from "@/lib/store";
import { cn } from "@/lib/utils";
import { AudioPlayButton } from "@/components/AudioPlayer";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Biblioteca — CifraShow" },
    { name: "description", content: "Todas as suas cifras organizadas por artista, favoritas e recentes." },
    { property: "og:title", content: "Biblioteca — CifraShow" },
    { property: "og:description", content: "Suas cifras limpas e editáveis em um só lugar." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Biblioteca,
});

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Biblioteca() {
  const songs = useStore((s) => s.songs);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"todas" | "favoritas" | "artistas" | "vs" | "playback" | "sincronizadas">("todas");
  const list = useMemo(() => {
    const n = norm(q);
    let l = songs.filter((s) => !n || norm(`${s.title} ${s.artist} ${s.content}`).includes(n));
    if (filter === "favoritas") l = l.filter((s) => s.favorite);
    if (filter === "vs") l = l.filter((s) => s.vsId);
    if (filter === "playback") l = l.filter((s) => s.audioUrl || s.audioPath || s.localAudioName);
    if (filter === "sincronizadas") l = l.filter((s) => s.audioMarks?.length);
    return [...l].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [songs, q, filter]);
  const byArtist = useMemo(() => {
    const m = new Map<string, Song[]>();
    list.forEach((s) => m.set(s.artist || "Sem artista", [...(m.get(s.artist || "Sem artista") ?? []), s]));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [list]);

  return (
    <AppShell>
      <PageTitle>
        Cifra<span className="text-primary">Show</span>
      </PageTitle>
      <div className="relative mb-4">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, artista, trecho ou acorde…" className="h-12 pl-10" />
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        {([["todas", "Todas"], ["favoritas", "Favoritas"], ["artistas", "Artistas"], ["vs", "Com VS"], ["playback", "Com playback"], ["sincronizadas", "Sincronizadas"]] as const).map(([f, label]) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} className={cn("h-9 rounded-full px-4 text-sm font-semibold", filter === f ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground")}>{label}</button>
        ))}
      </div>
      {list.length === 0 && <p className="py-16 text-center text-muted-foreground">Nenhuma cifra encontrada.</p>}
      {filter === "artistas"
        ? byArtist.map(([artist, s]) => (
            <section key={artist} className="mb-6">
              <h2 className="mb-2 text-lg font-bold">{artist} <span className="text-sm font-normal text-muted-foreground">· {s.length}</span></h2>
              <SongList songs={s} />
            </section>
          ))
        : <SongList songs={list} />}
    </AppShell>
  );
}

function SongList({ songs }: { songs: Song[] }) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {songs.map((s) => (
        <li key={s.id} className="flex items-center">
          <Link to="/cifra/$id" params={{ id: s.id }} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-muted/60">
            <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Music2 className="size-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{s.title}</div>
              <div className="truncate text-sm text-muted-foreground">{s.artist || "Sem artista"}</div>
            </div>
            {s.vsId && <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">VS</span>}
            {!!s.audioMarks?.length && <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold">SINCRONIZADA</span>}
            {s.favorite && <Heart className="size-4 fill-primary text-primary" />}
            <span className="rounded-md bg-secondary px-2 py-1 font-mono text-xs font-bold text-chord">{s.key}</span>
          </Link>
          <span className="shrink-0 pr-3 empty:hidden"><AudioPlayButton song={s} /></span>
        </li>
      ))}
    </ul>
  );
}
