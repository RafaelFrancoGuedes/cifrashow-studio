import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowLeft, Check, Download, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChordSheet } from '@/components/cifra/ChordSheet';
import { useAccount } from '@/components/AccountSync';
import { useStore } from '@/lib/store';
import { publicUrl } from '@/lib/search-rules';
import { inLibrary, saveImported } from '@/lib/import-queue';
import { importWeb } from '@/lib/search.functions';

const searchSchema = z.object({ acervo: z.string().default('').catch(''), url: z.string().default('').catch(''), titulo: z.string().default('').catch(''), artista: z.string().default('').catch('') });

export const Route = createFileRoute('/ver')({
  validateSearch: searchSchema,
  head: () => ({ meta: [
    { title: 'Ver cifra — CifraShow' },
    { name: 'description', content: 'Veja a cifra antes de baixar para a sua biblioteca.' },
    { property: 'og:title', content: 'Ver cifra — CifraShow' },
    { property: 'og:description', content: 'Abra a cifra, confira e baixe para tocar offline.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'robots', content: 'noindex' },
  ] }),
  component: VerCifra,
});

/** A sheet found in the search, shown before it is downloaded: read it here, then save it to the library. */
function VerCifra() {
  const search = Route.useSearch(); const router = useRouter(); const nav = useNavigate();
  const { user } = useAccount();
  const acervo = z.string().uuid().safeParse(search.acervo).success ? search.acervo : '';
  const url = publicUrl.safeParse(search.url).success ? search.url : '';
  const hintTitle = search.titulo.slice(0, 300); const hintArtist = search.artista.slice(0, 300);
  const extract = useServerFn(importWeb);
  const sheet = useQuery({
    queryKey: ['ver', acervo, url],
    queryFn: () => extract({ data: { ...(acervo ? { catalogId: acervo } : {}), ...(url ? { url } : {}), ...(hintTitle ? { title: hintTitle } : {}), ...(hintArtist ? { artist: hintArtist } : {}) } }),
    enabled: !!user && (!!acervo || !!url), staleTime: 60 * 60_000, retry: false,
  });
  const song = sheet.data?.song ?? null;
  const title = song?.title || hintTitle || 'Cifra'; const artist = song?.artist ?? hintArtist;
  const saved = useStore((s) => inLibrary(s.songs, title, artist));
  const back = () => { if (router.history.canGoBack()) router.history.back(); else void nav({ to: '/buscar' }); };
  const download = () => {
    if (!song) return;
    const r = saveImported(song);
    toast.success(r.existed ? 'Esta música já está na biblioteca.' : `${song.title} baixada para a biblioteca.`);
    void nav({ to: '/cifra/$id', params: { id: r.id }, replace: true });
  };
  const problem = !user ? 'Entre na sua conta para ver esta cifra.'
    : !acervo && !url ? 'Cifra não encontrada.'
    : sheet.isError ? 'Não foi possível abrir a cifra. Confira a conexão e tente de novo.'
    : sheet.data && !song ? sheet.data.error ?? 'Cifra não encontrada.' : '';

  return (
    <div className="min-h-screen pb-32">
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-2 py-2 backdrop-blur">
        <Button size="icon" variant="ghost" onClick={back} aria-label="Voltar"><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-bold leading-tight">{title}</h1>
          <div className="truncate text-xs text-muted-foreground">{artist}</div>
        </div>
        {song?.key && <span className="shrink-0 rounded-md bg-secondary px-2 py-1 font-mono text-sm font-bold text-chord"><span className="hidden sm:inline">Tom: </span>{song.key}</span>}
      </header>

      <article className="w-full px-3 py-4 sm:px-6 lg:px-10">
        {sheet.isLoading && <div role="status"><p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Abrindo a cifra…</p>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="mb-3 h-6 w-full" />)}</div>}
        {problem && <div className="py-10 text-center"><p role="alert" className="mb-4 text-muted-foreground">{problem}</p>{!user ? <Button asChild><Link to="/conta">Entrar</Link></Button> : <Button variant="outline" onClick={back}>Voltar à busca</Button>}</div>}
        {song && <ChordSheet content={song.content} fontSize={17} fit={{ min: 13, max: 32, reserve: 150 }} />}
      </article>

      {song && (
        <div className="fixed inset-x-3 bottom-3 z-30 mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border bg-card/95 p-2 pl-4 shadow-[var(--shadow-soft)] backdrop-blur">
          <p className="min-w-0 text-sm text-muted-foreground">{saved ? 'Esta cifra já está na sua biblioteca.' : 'Baixe para guardar na biblioteca e tocar offline.'}</p>
          {saved
            ? <Button asChild className="h-12 shrink-0 rounded-xl"><Link to="/cifra/$id" params={{ id: saved.id }} replace><Check />Abrir na biblioteca</Link></Button>
            : <Button className="h-12 shrink-0 rounded-xl" onClick={download}><Download />Baixar cifra</Button>}
        </div>
      )}
    </div>
  );
}
