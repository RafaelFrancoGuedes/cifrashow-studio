import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Tuner } from "@/components/Tuner";
import { ChordPanel } from "@/components/cifra/ChordDiagram";
import { parseChord } from "@/lib/chords";
import { click } from "@/lib/audio";

export const Route = createFileRoute("/praticar")({
  head: () => ({ meta: [{ title: "Praticar — CifraShow" }, { name: "description", content: "Afinador, metrônomo e dicionário de acordes." }, { property: "og:title", content: "Praticar — CifraShow" }, { property: "og:description", content: "Afinador, metrônomo e dicionário de acordes." }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
  component: Praticar,
});

function Praticar() {
  const [bpm, setBpm] = useState(80); const [on, setOn] = useState(false); const [c, setC] = useState("Am7");
  useEffect(() => { if (!on) return; let n = 0; const t = setInterval(() => click(n++ % 4 === 0), 60000 / bpm); return () => clearInterval(t); }, [on, bpm]);
  return (
    <AppShell>
      <PageTitle>Praticar</PageTitle>
      <section className="mb-8 rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-lg font-bold">Afinador</h2>
        <Tuner />
      </section>
      <section className="mb-8 rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-lg font-bold">Metrônomo</h2>
        <div className="flex items-center gap-4"><Button onClick={() => setOn(!on)}>{on ? "Parar" : "Iniciar"}</Button><Slider min={40} max={220} value={[bpm]} onValueChange={([v]) => setBpm(v ?? 80)} className="flex-1" /><span className="w-16 font-mono">{bpm} BPM</span></div>
      </section>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-lg font-bold">Dicionário de acordes</h2>
        <Input value={c} onChange={(e) => setC(e.target.value)} placeholder="Ex.: F#m7, C/E" className="mb-4" />
        {parseChord(c) ? <ChordPanel key={c} chord={c} /> : <p className="text-muted-foreground">Acorde inválido.</p>}
      </section>
    </AppShell>
  );
}
