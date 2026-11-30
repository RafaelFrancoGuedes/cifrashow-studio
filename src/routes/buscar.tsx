import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { Search, Link2, ClipboardPaste, Download, ExternalLink, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, PageTitle } from '@/components/AppShell';
import { useAccount } from '@/components/AccountSync';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { actions, newSong, storage } from '@/lib/store';
import { detectKey } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import { duplicateSong } from '@/lib/music-rules';
import { publicUrl, type SearchResult } from '@/lib/search-rules';
import { searchWeb, importWeb } from '@/lib/search.functions';
export const Route = createFileRoute('/buscar')({ head: () => ({ meta: [{ title: 'Buscar cifras na internet — CifraShow' }, { name: 'description', content: 'Encontre versões de cifras na web e importe letras e acordes editáveis.' }, { property: 'og:title', content: 'Buscar cifras — CifraShow' }, { property: 'og:description', content: 'Busca automática e importação de cifras com fonte.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: Buscar });
function Buscar() {
  const nav = useNavigate(); const { user } = useAccount();
  const search = useServerFn(searchWeb); const extract = useServerFn(importWeb);
  const [mode, setMode] = useState<'web' | 'link' | 'texto'>('web');
  const [query, setQuery] = useState(''); const [url, setUrl] = useState('');
  const [title, setTitle] = useState(''); const [artist, setArtist] = useState(''); const [text, setText] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]); const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [selected, setSelected] = useState<string[]>([]);
  const [progress, setProgress] = useState('');
  const save = (data: Parameters<typeof newSong>[0]) => {
    const existing = duplicateSong(storage.snapshot().songs, data?.title ?? '', data?.artist ?? '');
    if (existing) { toast.info('Esta música já está na biblioteca. Suas edições foram preservadas.'); return existing.id; }
    const song = newSong(data); actions.saveSong(song); toast.success(`Salva: ${song.title}`); return song.id;
  };
  const find = async () => { if (!query.trim() || busy) return; setBusy('search'); setError(''); setResults([]); setSelected([]); setSearched(false); try { const r = await search({ data: { query } }); setResults(r.results); setError(r.error ?? ''); setSearched(true); } catch { setError('Entre na sua conta e confira a conexão para buscar.'); } finally { setBusy(''); } };
  const importOne = async (link: string, open = true) => {
    const checked = publicUrl.safeParse(link); if (!checked.success) { setError('Use um link HTTPS público de uma cifra.'); return; }
    setBusy(link); setError('');
    try { const r = await extract({ data: { url: checked.data } }); if (!r.song) { setError(r.error ?? 'Cifra não encontrada.'); return; } const id = save(r.song); if (open) await nav({ to: '/cifra/$id', params: { id } }); }
    catch { setError('Não foi possível importar. Confira sua conta e conexão.'); } finally { setBusy(''); }
  };
  const importBatch = async () => { for (const [i, link] of selected.entries()) { setProgress(`${i + 1} de ${selected.length}`); await importOne(link, false); } setProgress('Importação concluída'); setSelected([]); };
  return <AppShell><PageTitle>Buscar cifras</PageTitle>
    <div className="mb-6 flex flex-wrap gap-2">{([{ id: 'web', label: 'Internet', icon: Search }, { id: 'link', label: 'Por link', icon: Link2 }, { id: 'texto', label: 'Colar texto', icon: ClipboardPaste }] as const).map((m) => <Button key={m.id} variant={mode === m.id ? 'default' : 'secondary'} onClick={() => { setMode(m.id); setError(''); }}><m.icon />{m.label}</Button>)}</div>
    {mode !== 'texto' && !user && <div className="mb-5 flex flex-wrap items-center gap-3 border-y py-4"><p className="text-sm text-muted-foreground">Entre para buscar e guardar cifras na sua conta.</p><Button asChild variant="outline"><Link to="/conta">Entrar</Link></Button></div>}
    {mode === 'web' && <><form onSubmit={(e) => { e.preventDefault(); void find(); }} className="flex gap-2"><Input aria-label="Buscar música ou artista" placeholder="Música ou artista…" value={query} maxLength={300} onChange={(e) => setQuery(e.target.value)} className="h-12" /><Button type="submit" className="h-12 shrink-0" disabled={!user || !!busy || query.trim().length < 2}>{busy === 'search' ? <LoaderCircle className="animate-spin" /> : <Search />}Buscar</Button></form>
    {searched && results.length === 0 && !error && <p className="py-10 text-muted-foreground">Nenhuma cifra encontrada. Tente o título com o nome do artista.</p>}
    <div className="mt-6 divide-y">{results.map((r, i) => <article key={r.url} className="py-5"><div className="flex gap-3"><input type="checkbox" aria-label={`Selecionar ${r.title}`} className="mt-1 size-5 shrink-0 accent-primary" checked={selected.includes(r.url)} disabled={!!busy} onChange={(e) => setSelected(e.target.checked ? [...selected, r.url] : selected.filter((s) => s !== r.url))} /><div className="min-w-0 flex-1"><div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{r.source}</span>{i === 0 && r.score > 5 && <span className="font-bold text-section">Mais acordes encontrados</span>}</div><h2 className="break-words text-lg font-bold">{r.title}</h2><p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.description}</p><div className="mt-3 flex flex-wrap gap-2"><Button disabled={!!busy} onClick={() => void importOne(r.url)}>{busy === r.url ? <LoaderCircle className="animate-spin" /> : <Download />}Importar cifra</Button><Button asChild variant="ghost"><a href={r.url} target="_blank" rel="noreferrer"><ExternalLink />Fonte</a></Button></div></div></div></article>)}</div>
    {selected.length > 0 && <Button disabled={!!busy} onClick={() => void importBatch()}><Download />Importar selecionadas ({selected.length})</Button>}{progress && <p role="status" className="mt-3 text-sm">{progress}</p>}</>}
    {mode === 'link' && <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void importOne(url); }}><Input aria-label="Link da cifra" type="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /><Button disabled={!user || !!busy || !url}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}Importar link</Button></form>}
    {mode === 'texto' && <div className="space-y-3"><div className="grid gap-2 sm:grid-cols-2"><Input placeholder="Título" aria-label="Título" value={title} onChange={(e) => setTitle(e.target.value)} /><Input placeholder="Artista" aria-label="Artista" value={artist} onChange={(e) => setArtist(e.target.value)} /></div><Textarea className="min-h-72 font-mono text-sm" aria-label="Texto da cifra" placeholder="Cole a cifra…" value={text} onChange={(e) => setText(e.target.value)} /><Button disabled={!text.trim()} onClick={() => { const content = formatChordContent(text); const id = save({ title: title || 'Sem título', artist, content, key: detectKey(content) }); void nav({ to: '/cifra/$id', params: { id } }); }}>Importar cifra</Button></div>}
    {error && <p role="alert" className="mt-4 border-l-2 border-destructive pl-3 text-sm text-destructive">{error}</p>}
    <p className="mt-8 text-xs text-muted-foreground">Cifras para uso pessoal. Direitos reservados aos autores. Alguns sites podem bloquear a importação.</p>
  </AppShell>;
}
