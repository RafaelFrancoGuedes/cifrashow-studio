import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { CalendarDays, ListMusic, Plus } from 'lucide-react';
import { AppShell, PageTitle } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { actions, uid, useStore } from '@/lib/store';
import { OCCASIONS } from '@/lib/vs';
export const Route = createFileRoute('/setlists')({ head: () => ({ meta: [{ title: 'Setlists e Modo Show — CifraShow' }, { name: 'description', content: 'Monte repertórios ordenados e toque em sequência no Modo Show.' }, { property: 'og:title', content: 'Setlists — CifraShow' }, { property: 'og:description', content: 'Repertórios com tom, capo e rolagem por música.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: Setlists });
function Setlists() {
  const lists = useStore((s) => s.setlists); const nav = useNavigate(); const [name, setName] = useState('');
  const create = () => { const id = uid(); actions.saveSetlist({ id, name: name.trim() || 'Novo repertório', songIds: [], updatedAt: Date.now() }); setName(''); void nav({ to: '/setlist/$id', params: { id } }); };
  return <AppShell><PageTitle>Setlists</PageTitle>
    <div className="mb-6"><p className="mb-2 text-sm font-semibold text-muted-foreground">Modelos por ocasião (vazios, para preencher)</p><div className="flex flex-wrap gap-2">{OCCASIONS.map((o) => <Button key={o} size="sm" variant="secondary" onClick={() => { const id = uid(); actions.saveSetlist({ id, name: o, occasion: o, songIds: [], updatedAt: Date.now() }); void nav({ to: '/setlist/$id', params: { id } }); }}>{o}</Button>)}</div></div>
    <form className="mb-8 flex gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}><Input aria-label="Nome do repertório" value={name} onChange={(e) => setName(e.target.value)} placeholder="Culto domingo, show sexta…" className="h-12" /><Button className="h-12"><Plus />Criar</Button></form>
    {lists.length === 0 ? <div className="py-16 text-center text-muted-foreground"><ListMusic className="mx-auto mb-3 size-10" />Crie o primeiro repertório.</div> : <div className="divide-y border-y">{[...lists].sort((a, b) => b.updatedAt - a.updatedAt).map((l) => <Link key={l.id} to="/setlist/$id" params={{ id: l.id }} className="flex min-h-20 items-center gap-4 py-4 hover:bg-muted/50"><ListMusic className="size-6 text-primary" /><div className="min-w-0 flex-1"><h2 className="truncate text-xl font-bold">{l.name}</h2><p className="flex items-center gap-2 text-sm text-muted-foreground">{l.songIds.length} músicas{l.occasion && ` · ${l.occasion}`}{l.date && <><CalendarDays className="size-4" />{new Date(`${l.date}T12:00`).toLocaleDateString('pt-BR')}</>}{l.place && ` · ${l.place}`}</p></div></Link>)}</div>}
  </AppShell>;
}
