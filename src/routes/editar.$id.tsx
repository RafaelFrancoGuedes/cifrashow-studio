import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowLeft, Redo2, Undo2, Wand2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChordSheet } from "@/components/cifra/ChordSheet";
import { actions, newSong, storage, useStore, type Song } from "@/lib/store";
import { AudioSupportEditor } from "@/components/AudioSupportEditor";
import { audioFilesOf, parseAudioLink, withoutAudio, type AudioFilesInfo } from "@/lib/audio-support";
import { detectKey } from "@/lib/chords";
import { sameLineLayout } from "@/lib/audio-sync";
import { formatChordContent } from '@/lib/chord-format';
import { useShareSong } from "@/hooks/use-share-song";

export const Route = createFileRoute("/editar/$id")({
  head: () => ({ meta: [
    { title: "Editar cifra — CifraShow" },
    { name: "description", content: "Edite letra e acordes com pré-visualização ao vivo." },
    { property: "og:title", content: "Editar cifra — CifraShow" },
    { property: "og:description", content: "Editor de cifras com pré-visualização ao vivo." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Editor,
});

function Editor() {
  const { id } = Route.useParams();
  const existing = useStore((s) => s.songs.find((x) => x.id === id));
  const fontSize = useStore((s) => s.settings.fontSize);
  if (id !== "nova" && !existing) return <p className="p-8 text-center text-muted-foreground">Carregando…</p>;
  return <EditorForm key={existing?.id ?? "nova"} initial={existing ?? newSong()} fontSize={fontSize} />;
}

function EditorForm({ initial: first, fontSize }: { initial: Song; fontSize: number }) {
  // A new song keeps the id it was opened with, even when the library changes while it is edited.
  const [initial] = useState(first);
  const [link, setLink] = useState(initial.audioUrl ?? "");
  const [files, setFiles] = useState<AudioFilesInfo>(() => audioFilesOf(initial));
  const [catalogId, setCatalogId] = useState(initial.catalogId);
  const nav = useNavigate();
  const share = useShareSong();
  const [meta, setMeta] = useState({ title: initial.title, artist: initial.artist, key: initial.key, bpm: initial.bpm });
  const [text, setText] = useState(initial.content);
  const hist = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const ta = useRef<HTMLTextAreaElement>(null);

  const change = (v: string) => { hist.current.past.push(text); hist.current.future = []; setText(v); };
  const undo = () => { const p = hist.current.past.pop(); if (p !== undefined) { hist.current.future.push(text); setText(p); } };
  const redo = () => { const f = hist.current.future.pop(); if (f !== undefined) { hist.current.past.push(text); setText(f); } };
  const insert = (snippet: string) => {
    const el = ta.current; if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    change(text.slice(0, a) + snippet + text.slice(b));
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = a + snippet.length; });
  };
  const insertChord = () => { const c = prompt("Acorde (ex.: Am7, C/E):"); if (c) insert(`[${c.trim()}]`); };
  const compose = (): Song => {
    const url = link.trim();
    const { audioMarks, ...base } = withoutAudio(initial);
    // Marks point at line positions: they are kept only while the sheet has the same lines.
    const marks = audioMarks?.length && sameLineLayout(initial.content, text) ? { audioMarks } : {};
    return { ...base, ...marks, ...meta, key: meta.key || detectKey(text), content: text, ...files, ...(url && parseAudioLink(url) ? { audioUrl: url } : {}), ...(catalogId ? { catalogId } : {}) };
  };
  // Audio files are kept as soon as they are chosen, so leaving without saving never loses or revives one.
  const changeFiles = (next: AudioFilesInfo) => {
    setFiles(next);
    const saved = storage.snapshot().songs.find((s) => s.id === initial.id);
    if (saved) actions.replaceSong({ ...withoutAudio(saved), ...(saved.audioUrl ? { audioUrl: saved.audioUrl } : {}), ...next });
  };
  const ensureCatalog = async () => {
    actions.saveSong(compose());
    const entry = await share(initial.id);
    if (entry) setCatalogId(entry);
    return entry;
  };
  const save = () => {
    const url = link.trim();
    if (url && !parseAudioLink(url)) { toast.error("Confira o link do áudio: use um link do YouTube ou direto para um arquivo MP3, M4A, WAV ou OGG."); return; }
    actions.saveSong(compose());
    // Songs that came from (or went to) the shared catalog send their edits back to it; a link is shared too.
    if (catalogId || initial.sourceUrl || url) void share(initial.id);
    toast.success("Cifra salva");
    nav({ to: "/cifra/$id", params: { id: initial.id } });
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-2 py-2 backdrop-blur">
        <Button size="icon" variant="ghost" onClick={() => history.back()} aria-label="Voltar"><ArrowLeft /></Button>
        <h1 className="flex-1 text-lg font-bold">Editar cifra</h1>
        <Button size="icon" variant="ghost" onClick={undo} aria-label="Desfazer"><Undo2 /></Button>
        <Button size="icon" variant="ghost" onClick={redo} aria-label="Refazer"><Redo2 /></Button>
        <Button onClick={save}><Save /> Salvar</Button>
      </header>
      <div className="grid gap-2 p-4 sm:grid-cols-4">
        <Input className="sm:col-span-2" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="Título" />
        <Input value={meta.artist} onChange={(e) => setMeta({ ...meta, artist: e.target.value })} placeholder="Artista" />
        <div className="flex gap-2">
          <Input value={meta.key} onChange={(e) => setMeta({ ...meta, key: e.target.value })} placeholder="Tom" />
          <Input type="number" value={meta.bpm} onChange={(e) => setMeta({ ...meta, bpm: Number(e.target.value) })} placeholder="BPM" />
        </div>
      </div>
      <AudioSupportEditor songId={initial.id} link={link} onLink={setLink} files={files} onFiles={changeFiles} ensureCatalog={ensureCatalog} />
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <Button size="sm" variant="secondary" onClick={insertChord}>+ Acorde</Button>
        {["INTRO", "VERSO", "PRÉ-REFRÃO", "REFRÃO", "PONTE", "SOLO", "FINAL"].map((s) => (
          <Button key={s} size="sm" variant="outline" onClick={() => insert(`\n## ${s}\n`)}>{s}</Button>
        ))}
        <Button size="sm" variant="secondary" onClick={() => change(formatChordContent(text))}><Wand2 /> Padronizar cifra</Button>
      </div>
      <p className="px-4 pb-2 text-xs text-muted-foreground">Coloque os acordes entre colchetes antes da sílaba: <code className="font-mono">[C]Tudo é [G]perda</code>. Seções começam com <code className="font-mono">##</code>.</p>
      <div className="grid flex-1 gap-4 p-4 pt-0 lg:grid-cols-2">
        <Textarea ref={ta} value={text} onChange={(e) => change(e.target.value)} spellCheck={false} className="min-h-[50vh] font-mono text-sm leading-relaxed" placeholder="Cole ou digite a cifra aqui…" />
        <div className="rounded-xl border bg-card p-4">
          <div className="mb-2 text-xs font-bold tracking-widest text-muted-foreground">PRÉ-VISUALIZAÇÃO</div>
          <ChordSheet content={text} fontSize={fontSize - 2} />
        </div>
      </div>
    </div>
  );
}
