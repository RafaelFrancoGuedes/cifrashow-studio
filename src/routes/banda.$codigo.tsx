import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { queryOptions, useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Minus, Plus, Radio, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChordSheet } from '@/components/cifra/ChordSheet';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getBandSession } from '@/lib/band-session.functions';
import { applyBandPacket, invitationSchema, placeBandAnchor, type BandSession, type BandSnapshot } from '@/lib/band-session';
import { useBandPresence } from '@/hooks/use-band-presence';
import { useWakeLock } from '@/lib/performance';
import { sheetFor } from '@/lib/music-rules';
import { transposeChord } from '@/lib/chords';
import { supabase } from '@/integrations/supabase/client';

const options = (code: string, token: string) => queryOptions({ queryKey: ['band-guest', code, token], queryFn: async () => invitationSchema.safeParse({ code, token }).success ? getBandSession({ data: { code, token } }) : null, staleTime: 0, retry: 1 });
export const Route = createFileRoute('/banda/$codigo')({
  validateSearch: (raw: Record<string, unknown>): { convite?: string } => typeof raw['convite'] === 'string' ? { convite: raw['convite'] } : {},
  loaderDeps: ({ search }) => ({ token: search.convite ?? '' }),
  loader: ({ context, params, deps }) => context.queryClient.ensureQueryData(options(params.codigo.toUpperCase(), deps.token)),
  head: () => ({ meta: [{ title: 'Tocar em banda — CifraShow' }, { name: 'description', content: 'Entre na sessão ao vivo e acompanhe a cifra do líder da banda.' }, { property: 'og:title', content: 'Tocar em banda — CifraShow' }, { property: 'og:description', content: 'Seu convite para tocar junto com a banda.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex,nofollow' }, { name: 'referrer', content: 'no-referrer' }] }),
  pendingComponent: () => <div className="grid min-h-screen place-items-center" role="status">Abrindo sessão da banda…</div>,
  errorComponent: () => <div className="grid min-h-screen place-items-center p-6 text-center"><div><h1 className="mb-3 text-2xl font-bold">Não foi possível conectar à banda</h1><Button onClick={() => window.location.reload()}>Tentar novamente</Button></div></div>,
  notFoundComponent: () => <Unavailable />,
  component: Guest,
});
function Unavailable() { return <div className="grid min-h-screen place-items-center px-6 text-center"><div className="max-w-sm"><Radio className="mx-auto mb-4 size-10 text-muted-foreground" /><h1 className="mb-3 text-2xl font-bold">Sessão indisponível</h1><p className="mb-6 text-muted-foreground">A sessão foi encerrada ou o convite está incompleto. Peça um novo link ao líder.</p><Button asChild><Link to="/">Ir para a biblioteca</Link></Button></div></div>; }
function Guest() {
  const { codigo } = Route.useParams(); const { convite = '' } = Route.useSearch();
  const { data } = useSuspenseQuery(options(codigo.toUpperCase(), convite));
  const [name, setName] = useState(''); const [joined, setJoined] = useState(false);
  const session = useMemo(() => data ? { id: data.id, code: data.code, token: convite, leaderName: data.leaderName } : null, [data?.id, data?.leaderName, convite]);
  if (!data || data.ended || !session) return <Unavailable />;
  return joined ? <Following session={session} initial={data} name={name.trim()} /> : <div className="grid min-h-screen place-items-center bg-background px-5 py-10"><section className="w-full max-w-md rounded-3xl border bg-card p-7 shadow-[var(--shadow-soft)]"><div className="mb-6 flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground"><Radio /></span><span className="font-display text-xl font-bold">CifraShow <span className="text-primary">ao vivo</span></span></div><p className="text-sm font-bold uppercase tracking-widest text-muted-foreground">SESSÃO {data.code}</p><h1 className="mt-2 text-3xl font-extrabold">Toque junto.<br />Siga a banda.</h1><p className="mb-6 mt-4 text-sm leading-relaxed text-muted-foreground">{data.leaderName} comanda a música, o tom e a leitura. Você só precisa entrar e tocar.</p><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) setJoined(true); }}><label className="block text-sm font-semibold">Seu nome<Input aria-label="Seu nome" required maxLength={60} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Como a banda te chama?" className="mt-2 h-12" /></label><Button className="h-12 w-full" disabled={!name.trim()}><Radio />Entrar na sessão</Button></form><p className="mt-5 text-xs leading-relaxed text-muted-foreground">Sem cadastro. Seu nome aparece para os músicos da sessão. Mantenha esta tela aberta e conectada à internet.</p></section></div>;
}
function Following({ session, initial, name }: { session: BandSession; initial: BandSnapshot; name: string }) {
  const [snapshot, setSnapshot] = useState(initial); const ref = useRef(snapshot); ref.current = snapshot;
  const [online, setOnline] = useState(false); const [roster, setRoster] = useState(false); const [fontSize, setFontSize] = useState<number | null>(null);
  const presence = useBandPresence(session, name, false); const client = useQueryClient(); const nav = useNavigate(); const read = useServerFn(getBandSession);
  const reader = useRef(read); reader.current = read;
  useWakeLock(true);
  useEffect(() => {
    let dead = false, busy = false, realtime = false;
    const refresh = async () => {
      if (busy || dead) return; busy = true;
      try { const next = await reader.current({ data: { code: session.code, token: session.token } }); if (!dead) { if (!next) setSnapshot((old) => ({ ...old, ended: true })); else if (next.revision >= ref.current.revision) setSnapshot(next); setOnline(true); } } catch { if (!dead) setOnline(false); } finally { busy = false; }
    };
    const channel = supabase.channel(`band:${session.code}:${session.token}`, { config: { private: true } }).on('broadcast', { event: 'state' }, ({ payload }: { payload: unknown }) => {
      const next = applyBandPacket(ref.current, payload); if (next === ref.current) { void refresh(); return; }
      ref.current = next; setSnapshot(next); setOnline(true);
    }).subscribe((status) => { realtime = status === 'SUBSCRIBED'; if (!realtime) setOnline(false); else void refresh(); });
    // Realtime is primary; a bounded fallback also works on networks blocking WebSockets.
    const timer = window.setInterval(() => { if (!realtime || !navigator.onLine) void refresh(); }, 1500);
    const check = window.setInterval(() => { void refresh(); }, 20000);
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('online', refresh); document.addEventListener('visibilitychange', visible); void refresh();
    return () => { dead = true; clearInterval(timer); clearInterval(check); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', visible); void supabase.removeChannel(channel); client.removeQueries({ queryKey: ['band-guest', session.code, session.token] }); };
  }, [session.id, session.token, client]);
  const content = sheetFor({ ...snapshot.state.song, level: snapshot.state.song.level ?? 'original' }, snapshot.state.flats);
  const anchor = useRef(snapshot.state.anchor); anchor.current = snapshot.state.anchor;
  useEffect(() => {
    let raf = requestAnimationFrame(() => placeBandAnchor(anchor.current));
    const sheet = document.querySelector('[data-testid="chord-sheet"]');
    const observer = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => placeBandAnchor(anchor.current)); });
    if (sheet) observer.observe(sheet);
    return () => { cancelAnimationFrame(raf); observer.disconnect(); };
  }, [snapshot.revision, content, fontSize]);
  useEffect(() => {
    const el = document.documentElement; const dark = el.classList.contains('dark'), stage = el.classList.contains('palco'); el.classList.add('dark', 'palco');
    return () => { el.classList.toggle('dark', dark); el.classList.toggle('palco', stage); };
  }, []);
  if (snapshot.ended) return <Unavailable />;
  const { state } = snapshot; const song = state.song;
  return <div className="min-h-screen overflow-x-clip bg-background pb-32 text-foreground"><header className="sticky top-0 z-30 border-b bg-background/95 px-3 py-3 backdrop-blur"><div className="flex items-center gap-2"><Radio className="size-4 shrink-0 text-primary" /><p className="min-w-0 flex-1 truncate text-sm font-semibold">Seguindo {session.leaderName}</p><Button size="icon" variant="ghost" aria-label="Músicos na sessão" onClick={() => setRoster(true)}><Users /></Button><Button size="sm" variant="secondary" onClick={() => { void nav({ to: '/' }); }}><LogOut />Sair</Button></div><div className="mt-2 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-xs text-muted-foreground">{state.repertoire || 'Música avulsa'} · {state.index + 1} de {state.songs.length}</p><h1 className="truncate text-xl font-extrabold">{song.title}</h1></div><span className="font-mono text-lg font-bold text-chord">{transposeChord(song.key, song.transpose, state.flats)}</span></div><p role="status" className="mt-1 text-xs text-muted-foreground">{online ? (state.voice ? 'Acompanhando a voz do líder' : state.playing ? `Rolagem do líder · ${song.scrollSpeed.toFixed(1)}x` : 'Leitura pausada pelo líder') : 'Reconectando… Mantendo a última cifra.'}</p></header><main className="px-4 py-5 sm:px-8"><p className="mb-4 text-muted-foreground">{song.artist}{song.capo ? ` · Capo ${song.capo}` : ''}</p><ChordSheet content={content} fontSize={fontSize ?? 22} {...(fontSize === null ? { fit: { min: 15, max: 44, reserve: 210 } } : {})} /><div className="h-[50vh]" aria-hidden /></main><div className="fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-md items-center justify-between gap-2 rounded-2xl border bg-card p-2"><p className="pl-2 text-xs text-muted-foreground">Comandos com o líder</p><Button size="icon" variant="secondary" aria-label="Diminuir fonte" onClick={() => setFontSize((n) => Math.max(14, (n ?? 22) - 2))}><Minus /></Button><Button size="icon" variant="secondary" aria-label="Aumentar fonte" onClick={() => setFontSize((n) => Math.min(48, (n ?? 22) + 2))}><Plus /></Button></div><Dialog open={roster} onOpenChange={setRoster}><DialogContent><DialogHeader><DialogTitle>Músicos na sessão</DialogTitle><DialogDescription>Seguindo {session.leaderName}. Apenas o líder comanda a apresentação.</DialogDescription></DialogHeader><p className="font-semibold">{session.leaderName} · líder</p>{presence.members.filter((m) => !m.leader).map((m) => <p key={m.id}>{m.name}{m.name === name ? ' · você' : ''}</p>)}</DialogContent></Dialog></div>;
}
