import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageTitle } from "@/components/AppShell";

export const Route = createFileRoute("/setlists")({
  head: () => ({ meta: [{ title: "Setlists — CifraShow" }, { name: "description", content: "Repertórios e Modo Show." }, { property: "og:title", content: "Setlists — CifraShow" }, { property: "og:description", content: "Monte repertórios para o palco." }] }),
  component: () => (<AppShell><PageTitle>Setlists</PageTitle><p className="text-muted-foreground">Setlists e Modo Show chegam na próxima etapa.</p></AppShell>),
});
