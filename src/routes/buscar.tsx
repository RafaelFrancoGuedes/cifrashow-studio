import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actions, newSong } from "@/lib/store";
import { convertChordsAbove, detectKey } from "@/lib/chords";

export const Route = createFileRoute("/buscar")({
  head: () => ({ meta: [{ title: "Buscar e importar — CifraShow" }, { name: "description", content: "Importe cifras colando o texto." }, { property: "og:title", content: "Buscar — CifraShow" }, { property: "og:description", content: "Importe cifras para sua biblioteca." }] }),
  component: Buscar,
});

function Buscar() {
  const nav = useNavigate();
  const [title, setTitle] = useState(""); const [artist, setArtist] = useState(""); const [text, setText] = useState("");
  const importar = () => {
    const content = convertChordsAbove(text);
    const s = newSong({ title: title || "Sem título", artist, content, key: detectKey(content) });
    actions.saveSong(s); nav({ to: "/cifra/$id", params: { id: s.id } });
  };
  return (
    <AppShell>
      <PageTitle>Buscar</PageTitle>
      <div className="mb-6 rounded-xl border bg-accent p-4 text-sm text-accent-foreground">A busca automática nos sites de cifras chega na próxima etapa. Por enquanto, cole a cifra abaixo — ela é limpa e convertida automaticamente.</div>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2"><Input placeholder="Título" value={title} onChange={(e) => setTitle(e.target.value)} /><Input placeholder="Artista" value={artist} onChange={(e) => setArtist(e.target.value)} /></div>
        <Textarea className="min-h-72 font-mono text-sm" placeholder="Cole aqui a cifra (acordes acima da letra)…" value={text} onChange={(e) => setText(e.target.value)} />
        <Button onClick={importar} disabled={!text.trim()}>Importar cifra</Button>
      </div>
    </AppShell>
  );
}
