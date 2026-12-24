import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Search, Link2, ClipboardPaste, Download, LoaderCircle, Music, Mic2, Disc3, Check, RotateCcw, ArrowDownAZ, Flame, ChevronRight, X, Globe, Eye, Headphones } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, PageTitle } from '@/components/AppShell';
import { useAccount } from '@/components/AccountSync';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { useStore } from '@/lib/store';
import { useShareSong } from '@/hooks/use-share-song';
import { detectKey } from '@/lib/chords';
import { formatChordContent } from '@/lib/chord-format';
import { normalize } from '@/lib/music-rules';
import { publicUrl } from '@/lib/search-rules';
import { GENRES, findGenre, sameArtist, siteName, type CatalogArtist } from '@/lib/catalog';
import { importQueue, inLibrary, itemKey, saveImported, useImportJobs, type Extract, type ImportItem, type Job } from '@/lib/import-queue';
import { searchWeb, importWeb, artistSongs, styleCatalog } from '@/lib/search.functions';
import { searchShared } from '@/lib/shared-catalog.functions';
import type { SharedHit } from '@/lib/shared-catalog';
import { catalogAudioIds } from '@/lib/catalog-audio.functions';
import { hasAudioSupport } from '@/lib/audio-support';
import { cn } from '@/lib/utils';

const MODES = [
  { id: 'musica', label: 'Música e Artista', icon: Music, placeholder: 'Nome da música ou do artista…' },
  { id: 'estilo', label: 'Estilo', icon: Disc3, placeholder: 'Sertanejo, samba, MPB…' },
  { id: 'link', label: 'Link', icon: Link2, placeholder: '' },
  { id: 'texto', label: 'Colar Cifra', icon: ClipboardPaste, placeholder: '' },
] as const;
type Mode = (typeof MODES)[number]['id'];
// zod v4 schemas plug into the router directly (Standard Schema); .catch keeps a bad URL from breaking the page.
const searchSchema = z.object({ modo: z.string().default('musica').catch('musica'), q: z.string().default('').catch(''), fonte: z.string().default('').catch('') });

export const Route = createFileRoute('/buscar')({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: 'Buscar cifras na internet — CifraShow' }, { name: 'description', content: 'Busque por música, artista ou estilo nos principais sites de cifras e baixe tudo de uma vez.' }, { property: 'og:title', content: 'Buscar cifras — CifraShow' }, { property: 'og:description', content: 'Todas as músicas de um artista ou estilo, com a melhor versão de cada cifra.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }),
  component: Buscar,
});

/** A song row in any result list. */
type Row = ImportItem & { rank: number; note?: string };
const sharedRow = (s: SharedHit, i: number): Row => ({ title: s.title, artist: s.artist, sources: [], catalogId: s.id, rank: i + 1 });
const HOUR = 60 * 60_000;

function Buscar() {
  const search = Route.useSearch(); const navigate = useNavigate({ from: '/buscar' });
  // Old links with modo=artista land on the single music-and-artist search.
  const mode: Mode = MODES.find((m) => m.id === search.modo)?.id ?? 'musica';
  const q = search.q.trim().slice(0, 120);
  const fonte = publicUrl.safeParse(search.fonte).success ? search.fonte : '';
  const { user } = useAccount();
  const findShared = useServerFn(searchShared); const findSongs = useServerFn(searchWeb); const findArtist = useServerFn(artistSongs); const findStyle = useServerFn(styleCatalog); const extract: Extract = useServerFn(importWeb);
  const [draft, setDraft] = useState(q);
  useEffect(() => { setDraft(q); }, [q, mode]);
  const go = (next: { modo?: Mode; q?: string; fonte?: string }) => void navigate({ to: '.', search: (prev) => ({ ...prev, fonte: '', ...next }) });

  const enabled = !!user && q.length >= 2; const music = mode === 'musica';
  // One field for songs and artists: the shared catalog answers first, the text is checked as an artist name at the same time,
  // and the web (with AI cleanup) is searched for songs only when the catalog lacks them or on request.
  const sharedQ = useQuery({ queryKey: ['acervo', q], queryFn: () => findShared({ data: { query: q } }), enabled: !!user && music, staleTime: 60_000 });
  const sharedRows = useMemo<Row[]>(() => (sharedQ.data?.songs ?? []).map(sharedRow), [sharedQ.data]);
  const [webFor, setWebFor] = useState('');
  // A internet só entra quando o acervo não respondeu (ou o usuário pediu): a busca do artista
  // na internet respeita a mesma regra, para não gastar créditos à toa quando o acervo já tem a resposta.
  const webWanted = webFor === q || (!fonte && (sharedQ.isError || (sharedQ.isSuccess && sharedRows.length === 0)));
const artistWanted = !!fonte || webWanted;
const artistQ = useQuery({ queryKey: ['busca', 'artista', q, fonte], queryFn: () => findArtist({ data: { query: q, ...(fonte ? { url: fonte } : { strict: true }) } }), enabled: enabled && music && artistWanted, staleTime: HOUR });
// The artist comes from the sites when they were asked, otherwise from the catalog when the typed text is one of its artists.
  const artistName = artistQ.data?.songs.length ? artistQ.data.artist : sharedQ.data?.artist ?? '';
  const catalogArtists = sharedQ.data?.artists ?? [];
  const songsQ = useQuery({ queryKey: ['busca', 'musica', q], queryFn: () => findSongs({ data: { query: q } }), enabled: enabled && music && webWanted, staleTime: HOUR });
  const styleQ = useQuery({ queryKey: ['busca', 'estilo', q], queryFn: () => findStyle({ data: { style: q } }), enabled: enabled && mode === 'estilo', staleTime: HOUR });
  const { artistRows, otherShared, webRows, shortcuts } = useMemo(() => {
    const ofArtist = (name: string) => !!artistName && sameArtist(artistName, name);
    const shared = new Map(sharedRows.filter((r) => ofArtist(r.artist)).map((r) => [itemKey(r.title, r.artist), r]));
    const listed = (artistQ.data?.songs ?? []).map((r) => { const key = itemKey(r.title, r.artist); const hit = shared.get(key); shared.delete(key); return hit?.catalogId ? { ...r, catalogId: hit.catalogId } : r; });
    return {
      artistRows: artistName ? [...listed, ...shared.values()] : [],
      otherShared: sharedRows.filter((r) => !ofArtist(r.artist)),
      webRows: (songsQ.data?.songs ?? []).filter((s) => !ofArtist(s.artist) && !(s.artist === '' && ofArtist(s.title))).map((s, i): Row => ({ title: s.title, artist: s.artist, sources: s.versions.map((v) => v.url), rank: i + 1 })),
      shortcuts: (songsQ.data?.artists ?? []).filter((a) => !ofArtist(a.name)),
    };
  }, [artistQ.data, artistName, sharedRows, songsQ.data]);
  const found = artistRows.length > 0 || otherShared.length > 0 || webRows.length > 0 || catalogArtists.length > 0;
  const searching = music ? !!q && (sharedQ.isFetching || artistQ.isFetching || songsQ.isFetching) : styleQ.isFetching;
  const webProblem = songsQ.isError || (!!fonte && artistQ.isError) ? 'Entre na sua conta e confira a conexão para buscar.' : songsQ.data?.error ?? (fonte ? artistQ.data?.error : '') ?? '';
  // The catalog is the main source: a web failure only shows when the catalog had nothing either, and says so.
  const problem = music
    ? found || !q ? '' : webProblem ? `${sharedQ.isError ? 'Não foi possível consultar o acervo CifraShow agora.' : `Nada no acervo CifraShow com “${q}”.`} Na internet: ${webProblem}` : ''
    : mode === 'estilo' ? styleQ.isError ? 'Entre na sua conta e confira a conexão para buscar.' : styleQ.data?.error ?? '' : '';
  const modeInfo = MODES.find((m) => m.id === mode) ?? MODES[0];
  const genreGuess = music && q ? findGenre(q) : undefined;


  return <AppShell><PageTitle>Buscar cifras</PageTitle>
    <div className="mb-4 grid grid-cols-4 gap-1.5" role="tablist" aria-label="Tipo de busca">{MODES.map((m) => <button key={m.id} type="button" role="tab" aria-selected={mode === m.id} className={cn('flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs leading-tight font-semibold transition-colors sm:flex-row sm:gap-2 sm:text-sm', mode === m.id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground hover:bg-accent')} onClick={() => go({ modo: m.id, q: m.id === mode ? q : '' })}><m.icon className="size-4 shrink-0" /><span className="text-balance">{m.label}</span></button>)}</div>
    {mode !== 'texto' && !user && <div className="mb-5 flex flex-wrap items-center gap-3 border-y py-4"><p className="text-sm text-muted-foreground">Entre para buscar e guardar cifras na sua conta.</p><Button asChild variant="outline"><Link to="/conta">Entrar</Link></Button></div>}

    {(music || mode === 'estilo') && <form onSubmit={(e) => { e.preventDefault(); if (draft.trim().length >= 2) go({ q: draft.trim() }); }} className="flex gap-2">
      <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" /><Input aria-label={modeInfo.placeholder} placeholder={modeInfo.placeholder} value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} className="h-12 pr-9 pl-10 text-base" />{draft && <button type="button" aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground" onClick={() => { setDraft(''); if (mode === 'estilo') go({ q: '' }); }}><X className="size-4" /></button>}</div>
      <Button type="submit" className="h-12 shrink-0" disabled={!user || draft.trim().length < 2}>{searching ? <LoaderCircle className="animate-spin" /> : <Search />}<span className="hidden sm:inline">Buscar</span></Button>
    </form>}

    {mode === 'estilo' && <div className="mt-4 flex flex-wrap gap-2">{GENRES.map((g) => <Button key={g.id} size="sm" variant={normalize(q) === normalize(g.label) || q === g.id ? 'default' : 'outline'} className="rounded-full" disabled={!user} onClick={() => go({ q: g.label })}>{g.label}</Button>)}</div>}

    {searching && (music ? !found : !styleQ.data) && <Searching mode={mode} />}
    {problem && !searching && <p role="alert" className="mt-4 border-l-2 border-destructive pl-3 text-sm text-destructive">{problem}</p>}

    {music && !q && sharedRows.length > 0 && <div className="mt-6"><SongList rows={sharedRows} showArtist extract={extract} order="rank" label="Adicionadas recentemente ao acervo CifraShow" /></div>}
    {music && q && catalogArtists.length > 0 && <div className="mt-6 flex flex-wrap gap-2">{catalogArtists.map((a) => <ShortcutCard key={a.name} icon={<Mic2 className="size-5" />} label={`${a.songs} cifra${a.songs === 1 ? '' : 's'} no acervo de`} title={a.name} onClick={() => go({ q: a.name })} />)}</div>}
    {music && q && artistRows.length > 0 && <div className="mt-6">
      <div className="mb-3"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Artista</p><h2 className="text-2xl font-extrabold">{artistName}</h2></div>
      <SongList key={`artista-${artistName}`} rows={artistRows} extract={extract} order="rank" label={`${artistRows.length} músicas · mais tocadas primeiro`} />
    </div>}
    {music && q && otherShared.length > 0 && <div className="mt-6">
      <SongList key={`acervo-${q}`} rows={otherShared} showArtist extract={extract} order="rank" label={`${otherShared.length} cifra${otherShared.length === 1 ? '' : 's'} pronta${otherShared.length === 1 ? '' : 's'} no acervo CifraShow`} />
    </div>}
    {music && q && !webWanted && !searching && <Button variant="outline" className="mt-4 w-full" disabled={!user} onClick={() => setWebFor(q)}><Globe />Buscar músicas com esse nome na internet</Button>}
    {music && q && songsQ.data && <div className="mt-6">
      {(shortcuts.length > 0 || genreGuess) && <div className="mb-5 flex flex-wrap gap-2">{shortcuts.map((a) => <ShortcutCard key={a.url} icon={<Mic2 className="size-5" />} label="Todas as músicas de" title={a.name} onClick={() => go({ q: a.name, fonte: a.url })} />)}{genreGuess && <ShortcutCard icon={<Disc3 className="size-5" />} label="Estilo" title={genreGuess.label} onClick={() => go({ modo: 'estilo', q: genreGuess.label })} />}</div>}
      {webRows.length > 0 ? <SongList key={`web-${q}`} rows={webRows} showArtist extract={extract} order="rank" label="Encontradas na internet · a melhor versão primeiro" /> : !problem && !found && !searching && <Empty>Nenhuma música ou artista encontrado com “{q}”. Tente só uma parte do nome da música ou do artista.</Empty>}
    </div>}

    {mode === 'estilo' && q && styleQ.data && <div className="mt-6 space-y-8">
      <h2 className="text-2xl font-extrabold">{styleQ.data.style}</h2>
      {styleQ.data.artists.length > 0 && <section><h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted-foreground">Artistas</h3><ArtistStrip artists={styleQ.data.artists} onPick={(a) => go({ modo: 'musica', q: a.name, fonte: a.url })} /></section>}
      {styleQ.data.songs.length > 0 && <section><h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted-foreground">{styleQ.data.songs[0]?.catalogId ? 'Músicas do acervo' : 'Mais tocadas da semana'}</h3><SongList key={styleQ.data.style} rows={styleQ.data.songs} showArtist extract={extract} order="rank" label={`${styleQ.data.songs.length} músicas ${styleQ.data.songs[0]?.catalogId ? 'no acervo' : 'em alta'}`} /></section>}
    </div>}

    {mode === 'link' && <LinkImport extract={extract} disabled={!user} />}
    {mode === 'texto' && <TextImport />}
  </AppShell>;
}


function Searching({ mode }: { mode: Mode }) {
  const text = mode === 'estilo' ? 'Buscando artistas e músicas em alta…' : 'Procurando músicas e artistas no acervo CifraShow e nos sites de cifras…';
  return <div className="mt-6" role="status"><p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />{text}</p>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="mb-2 h-14 w-full" />)}</div>;
}
const Empty = ({ children }: { children: ReactNode }) => <p className="py-10 text-muted-foreground">{children}</p>;
function ShortcutCard({ icon, label, title, onClick }: { icon: ReactNode; label: string; title: string; onClick: () => void }) {
  return <button onClick={onClick} className="flex min-w-0 items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-accent"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-primary">{icon}</span><span className="min-w-0"><span className="block text-xs text-muted-foreground">{label}</span><span className="block truncate font-bold">{title}</span></span><ChevronRight className="size-4 shrink-0 text-muted-foreground" /></button>;
}
function ArtistStrip({ artists, onPick }: { artists: CatalogArtist[]; onPick: (a: CatalogArtist) => void }) {
  return <div className="flex flex-wrap gap-2">{artists.map((a) => <Button key={a.name} variant="secondary" className="rounded-full" onClick={() => onPick(a)}><Mic2 />{a.name}</Button>)}</div>;
}

const PAGE = 60;
/** Selectable song list with filter, sorting, "best" picks and batch download into the library. */
function SongList({ rows, showArtist, extract, order: initialOrder, label }: { rows: Row[]; showArtist?: boolean; extract: Extract; order: 'rank' | 'az'; label: string }) {
  const library = useStore((s) => s.songs); const jobs = useImportJobs();
  // Songs of the catalog that have a link or a playback get a small audio mark beside the eye.
  const { user } = useAccount(); const readAudio = useServerFn(catalogAudioIds);
  const audioQ = useQuery({ queryKey: ['acervo', 'audio'], queryFn: () => readAudio(), enabled: !!user && rows.some((r) => r.catalogId), staleTime: 5 * 60_000 });
  const withAudio = useMemo(() => new Set(audioQ.data ?? []), [audioQ.data]);
  const [filter, setFilter] = useState(''); const [order, setOrder] = useState(initialOrder); const [selected, setSelected] = useState<Set<string>>(new Set()); const [limit, setLimit] = useState(PAGE);
  const byKey = useMemo(() => new Map(jobs.map((j) => [j.key, j])), [jobs]);
  const list = useMemo(() => {
    const f = normalize(filter);
    const items = rows.map((r) => ({ ...r, key: itemKey(r.title, r.artist), saved: inLibrary(library, r.title, r.artist) })).filter((r) => !f || normalize(`${r.title} ${r.artist}`).includes(f));
    return order === 'az' ? [...items].sort((a, b) => a.title.localeCompare(b.title, 'pt')) : items;
  }, [rows, filter, order, library]);
  const missing = list.filter((r) => !r.saved && byKey.get(r.key)?.status !== 'done');
  const savedCount = list.length - missing.length;
  const toggle = (key: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
  const download = (items: typeof list) => {
    const todo = items.filter((r) => !r.saved);
    if (!todo.length) { toast.info('Essas músicas já estão na biblioteca.'); return; }
    if (todo.length > 25 && !confirm(`Baixar ${todo.length} cifras? Leva alguns minutos; você pode continuar usando o app enquanto isso.`)) return;
    importQueue.add(todo.map(({ title, artist, sources, catalogId }) => ({ title, artist, sources, ...(catalogId ? { catalogId } : {}) })), extract);
    setSelected(new Set());
    toast.success(todo.length === 1 ? 'Baixando cifra…' : `${todo.length} cifras na fila de download.`);
  };
  const chosen = list.filter((r) => selected.has(r.key));
  return <div>
    <div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto text-muted-foreground">{label}{savedCount > 0 && ` · ${savedCount} já na biblioteca`}</span>
      <Button size="sm" variant="ghost" onClick={() => setOrder(order === 'rank' ? 'az' : 'rank')}>{order === 'rank' ? <><ArrowDownAZ />A–Z</> : <><Flame />Populares</>}</Button></div>
    {rows.length > 12 && <Input aria-label="Filtrar músicas" placeholder={`Filtrar ${rows.length} músicas…`} value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} className="mb-3" />}
    <div className="mb-3 flex flex-wrap gap-2">
      <Button size="sm" onClick={() => download(list)} disabled={!missing.length}><Download />Baixar todas ({missing.length})</Button>
      {list.length > 10 && <Button size="sm" variant="secondary" onClick={() => setSelected(new Set(missing.slice(0, 10).map((r) => r.key)))}><Flame />Selecionar as 10 melhores</Button>}
      <Button size="sm" variant="secondary" onClick={() => setSelected(selected.size === missing.length ? new Set() : new Set(missing.map((r) => r.key)))} disabled={!missing.length}>{selected.size && selected.size === missing.length ? 'Limpar seleção' : 'Selecionar todas'}</Button>
    </div>
    <ul className="divide-y rounded-xl border bg-card">{list.slice(0, limit).map((r, index) => {
      const job = byKey.get(r.key); const songId = r.saved?.id ?? job?.songId;
      return <li key={r.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5">
        <input type="checkbox" aria-label={`Selecionar ${r.title}`} className="size-5 accent-primary disabled:opacity-30" disabled={!!r.saved} checked={selected.has(r.key)} onChange={(e) => toggle(r.key, e.target.checked)} />
        <div className="min-w-0"><p className="truncate font-semibold"><span className="mr-2 font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>{songId
          ? <Link to="/cifra/$id" params={{ id: songId }} className="hover:underline">{r.title}</Link>
          : <Link to="/ver" search={preview(r)} className="hover:underline">{r.title}</Link>}</p>
          <p className="truncate text-xs text-muted-foreground">{[showArtist && r.artist, ...(r.catalogId ? [] : [...new Set(r.sources.map(siteName))])].filter(Boolean).join(' · ')}{job?.status === 'error' && <span className="text-destructive"> · {job.message}</span>}</p></div>
        <div className="flex items-center gap-1">
          {((r.catalogId && withAudio.has(r.catalogId)) || (r.saved && hasAudioSupport(r.saved))) && <span role="img" aria-label="Tem áudio de apoio" title="Tem áudio de apoio" className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"><Headphones className="size-3.5" /></span>}
          <RowAction job={job} songId={songId} onDownload={() => download([r])} view={preview(r)} title={r.title} />
        </div>
      </li>;
    })}</ul>
    {list.length > limit && <Button variant="ghost" className="mt-2 w-full" onClick={() => setLimit(limit + PAGE)}>Mostrar mais ({list.length - limit})</Button>}
    {list.length === 0 && <Empty>Nenhuma música com esse nome nesta lista.</Empty>}
    {chosen.length > 0 && <div className={cn("sticky z-30 mt-4 flex items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-[var(--shadow-soft)]", jobs.length ? "bottom-40 md:bottom-28" : "bottom-20 md:bottom-4")}><span className="text-sm font-semibold">{chosen.length} selecionada{chosen.length === 1 ? '' : 's'}</span><Button onClick={() => download(chosen)}><Download />Baixar selecionadas</Button></div>}
  </div>;
}
/** Where a found song opens to be read before it is downloaded. */
const preview = (r: ImportItem) => ({ acervo: r.catalogId ?? '', url: r.sources[0] ?? '', titulo: r.title, artista: r.artist });
function RowAction({ job, songId, onDownload, view, title }: { job: Job | undefined; songId: string | undefined; onDownload: () => void; view: ReturnType<typeof preview>; title: string }) {
  if (songId && job?.status !== 'importing') return <Button asChild size="sm" variant="ghost" className="text-section"><Link to="/cifra/$id" params={{ id: songId }} aria-label={`Abrir ${title}`}><Check />Abrir</Link></Button>;
  if (job?.status === 'waiting') return <span className="px-2 text-xs text-muted-foreground">Na fila</span>;
  if (job?.status === 'importing') return <span className="flex items-center gap-1 px-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Baixando</span>;
  return <div className="flex items-center"><Button asChild size="icon" variant="ghost"><Link to="/ver" search={view} aria-label={`Ver cifra de ${title}`}><Eye /></Link></Button><Button size="sm" variant={job?.status === 'error' ? 'outline' : 'secondary'} onClick={onDownload} aria-label={`Baixar ${title}`}>{job?.status === 'error' ? <RotateCcw /> : <Download />}<span className="hidden sm:inline">{job?.status === 'error' ? 'Tentar de novo' : 'Baixar'}</span></Button></div>;
}

function LinkImport({ extract, disabled }: { extract: Extract; disabled: boolean }) {
  const nav = useNavigate(); const [url, setUrl] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const run = async () => {
    const checked = publicUrl.safeParse(url); if (!checked.success) { setError('Use um link HTTPS público de uma cifra.'); return; }
    setBusy(true); setError('');
    try { const r = await extract({ data: { url: checked.data } }); if (!r.song) { setError(r.error ?? 'Cifra não encontrada.'); return; } const saved = saveImported(r.song); toast[saved.existed ? 'info' : 'success'](saved.existed ? 'Esta música já está na biblioteca. Suas edições foram preservadas.' : `Salva: ${r.song.title}`); await nav({ to: '/cifra/$id', params: { id: saved.id } }); }
    catch { setError('Não foi possível importar. Confira sua conta e conexão.'); } finally { setBusy(false); }
  };
  return <><form className="flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void run(); }}><Input aria-label="Link da cifra" type="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} className="h-12" /><Button className="h-12" disabled={disabled || busy || !url}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}Importar link</Button></form>
    {error && <p role="alert" className="mt-4 border-l-2 border-destructive pl-3 text-sm text-destructive">{error}</p>}</>;
}
function TextImport() {
  const nav = useNavigate(); const share = useShareSong(); const [title, setTitle] = useState(''); const [artist, setArtist] = useState(''); const [text, setText] = useState('');
  return <div className="space-y-3"><div className="grid gap-2 sm:grid-cols-2"><Input placeholder="Título" aria-label="Título" value={title} onChange={(e) => setTitle(e.target.value)} /><Input placeholder="Artista" aria-label="Artista" value={artist} onChange={(e) => setArtist(e.target.value)} /></div><Textarea className="min-h-72 font-mono text-sm" aria-label="Texto da cifra" placeholder="Cole a cifra…" value={text} onChange={(e) => setText(e.target.value)} /><Button disabled={!text.trim()} onClick={() => { const content = formatChordContent(text); const saved = saveImported({ title: title || 'Sem título', artist, content, key: detectKey(content) }); if (!saved.existed) share(saved.id); toast[saved.existed ? 'info' : 'success'](saved.existed ? 'Esta música já está na biblioteca. Suas edições foram preservadas.' : 'Cifra salva'); void nav({ to: '/cifra/$id', params: { id: saved.id } }); }}>Importar cifra</Button></div>;
}
