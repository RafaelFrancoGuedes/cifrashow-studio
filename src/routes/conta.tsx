import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageTitle } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Theme } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/conta")({
  head: () => ({ meta: [{ title: "Conta — CifraShow" }, { name: "description", content: "Tema, preferências e backup." }, { property: "og:title", content: "Conta — CifraShow" }, { property: "og:description", content: "Preferências do CifraShow." }] }),
  component: Conta,
});

function Conta() {
  const theme = useStore((s) => s.settings.theme);
  const backup = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([actions.exportJson()], { type: "application/json" })); a.download = "cifrashow-backup.json"; a.click(); };
  const restore = (f?: File) => f?.text().then((t) => actions.importJson(t));
  return (
    <AppShell>
      <PageTitle>Conta</PageTitle>
      <h2 className="mb-2 font-bold">Tema</h2>
      <div className="mb-8 flex gap-2">{(["claro", "escuro", "palco"] as Theme[]).map((t) => <button key={t} onClick={() => actions.settings({ theme: t })} className={cn("h-11 rounded-full px-5 font-semibold capitalize", theme === t ? "bg-primary text-primary-foreground" : "bg-secondary")}>{t}</button>)}</div>
      <h2 className="mb-2 font-bold">Backup</h2>
      <div className="flex flex-wrap gap-2"><Button onClick={backup}>Exportar biblioteca</Button><label className="inline-flex h-9 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">Restaurar<input type="file" accept="application/json" hidden onChange={(e) => restore(e.target.files?.[0])} /></label></div>
    </AppShell>
  );
}
