import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Radio, Share2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { useAccount } from './AccountSync';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { bandStateSchema, readBandAnchor, type BandSession, type BandState } from '@/lib/band-session';
import { useBandPresence } from '@/hooks/use-band-presence';

type ActiveBand = { session: BandSession; state: BandState };
type Context = { active: ActiveBand | null; start: (name: string, state: BandState) => Promise<void>; end: () => Promise<void>; publish: (state: BandState) => void; synced: boolean; guests: ReturnType<typeof useBandPresence>['members']; online: boolean };
const BandContext = createContext<Context>({ active: null, start: async () => {}, end: async () => {}, publish: () => {}, synced: true, guests: [], online: false });
export const useBand = () => useContext(BandContext);
const json = (state: BandState): NonNullable<Json> => JSON.parse(JSON.stringify(bandStateSchema.parse(state))) as NonNullable<Json>;
export function BandProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAccount(); const client = useQueryClient();
  const [active, setActive] = useState<ActiveBand | null>(null);
  const [synced, setSynced] = useState(true);
  const pending = useRef<BandState | null>(null); const current = useRef(active); current.current = active;
  const presence = useBandPresence(active?.session ?? null, active?.session.leaderName ?? '', true);
  const query = useQuery({ queryKey: ['band-owner', user?.id], enabled: ready && !!user, staleTime: Infinity, queryFn: async () => {
    const { data, error } = await supabase.from('band_sessions').select('id,code,invite_token,leader_name,state').eq('ended', false).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1);
    if (error) throw error;
    const row = data[0]; const state = bandStateSchema.safeParse(row?.state);
    return row && state.success ? { session: { id: row.id, code: row.code, token: row.invite_token, leaderName: row.leader_name }, state: state.data } : null;
  } });
  useEffect(() => { pending.current = null; setActive(null); }, [user?.id]);
  useEffect(() => { if (query.data && !current.current) setActive(query.data); }, [query.data]);
  const create = useMutation({ mutationFn: async ({ name, state }: { name: string; state: BandState }) => {
    if (!user) throw new Error('Entre na sua conta para liderar a banda.');
    const leaderName = name.trim().slice(0, 60); if (!leaderName) throw new Error('Digite seu nome.');
    const { data, error } = await supabase.from('band_sessions').insert({ leader_id: user.id, leader_name: leaderName, state: json(state) }).select('id,code,invite_token').single();
    if (error) throw new Error('Não foi possível criar a sessão. Verifique a conexão e tente novamente.');
    return { session: { id: data.id, code: data.code, token: data.invite_token, leaderName }, state };
  }, onSuccess: (value) => { setActive(value); client.setQueryData(['band-owner', user?.id], value); } });
  const close = useMutation({ mutationFn: async () => {
    const room = current.current; if (!room) return;
    const { error } = await supabase.from('band_sessions').update({ state: json(pending.current ?? room.state), ended: true }).eq('id', room.session.id).select('id').single();
    if (error) throw new Error('Não foi possível encerrar. Verifique a conexão e tente novamente.');
  }, onSuccess: () => { pending.current = null; setActive(null); client.setQueryData(['band-owner', user?.id], null); } });
  useEffect(() => {
    if (!active) return;
    let busy = false, dead = false, saved = JSON.stringify(active.state);
    const flush = async () => {
      const room = current.current, state = pending.current;
      if (busy || dead || !room || !state) return;
      const body = JSON.stringify(state); if (body === saved) return;
      busy = true;
      try {
        const { error } = await supabase.from('band_sessions').update({ state: json(state) }).eq('id', room.session.id).select('id').single();
        if (error) throw error;
        if (!dead) { saved = body; setSynced(true); setActive((old) => old?.session.id === room.session.id ? { ...old, state } : old); }
      } catch { if (!dead) setSynced(false); }
      finally { busy = false; }
    };
    // Coalesces scroll events and serializes writes. The newest state survives reconnection.
    const timer = window.setInterval(() => { void flush(); }, 800);
    const online = () => { void flush(); };
    window.addEventListener('online', online);
    return () => { dead = true; clearInterval(timer); window.removeEventListener('online', online); };
  }, [active?.session.id]);
  return <BandContext.Provider value={{ active, start: async (name, state) => { await create.mutateAsync({ name, state }); }, end: async () => { await close.mutateAsync(); }, publish: (state) => { pending.current = state; }, synced, guests: presence.members.filter((m) => !m.leader), online: presence.connected }}>{children}</BandContext.Provider>;
}
/** Existing reader and show still own every control; this hook only observes their state. */
export function useBandLeader(state: BandState | null) {
  const { active, publish } = useBand(); const value = useRef(state); value.current = state;
  const send = useRef(publish); send.current = publish;
  useEffect(() => {
    if (!active || !state) return;
    const update = () => { if (value.current) send.current({ ...value.current, anchor: readBandAnchor() }); };
    update(); const timer = window.setInterval(update, 400);
    window.addEventListener('scroll', update, { passive: true });
    return () => { clearInterval(timer); window.removeEventListener('scroll', update); };
  }, [active?.session.id, state]);
}
export function BandControl({ state, onStart }: { state: BandState; onStart?: () => void }) {
  const band = useBand(); const { user } = useAccount();
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState('');
  useEffect(() => { setUrl(band.active ? `${window.location.origin}/banda/${band.active.session.code}?convite=${band.active.session.token}` : ''); }, [band.active?.session.id]);
  const start = async () => { setBusy(true); try { await band.start(name, state); setOpen(false); onStart?.(); toast.success('Sessão criada. Compartilhe o convite com a banda.'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Não foi possível criar a sessão.'); } finally { setBusy(false); } };
  return <>
    {band.active ? <div className="flex flex-wrap items-center gap-2 border-b bg-surface px-3 py-2 text-sm"><Radio className="size-4 text-primary" /><span className="min-w-0 flex-1 font-semibold">Banda · {band.active.session.code} · {band.guests.length} músico{band.guests.length === 1 ? '' : 's'}</span><span role="status" className="text-xs text-muted-foreground">{band.synced && band.online ? 'Ao vivo' : 'Reconectando…'}</span><Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Users />Convite e músicos</Button></div> : <div className="border-b bg-surface px-3 py-2"><Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Radio />Tocar em banda</Button></div>}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[85dvh] overflow-auto"><DialogHeader><DialogTitle>{band.active ? 'Sua banda está ao vivo' : 'Tocar em banda'}</DialogTitle><DialogDescription>{band.active ? 'Quem tem o convite acompanha sua cifra, seu tom e sua leitura. O convite vale por 12 horas.' : 'Você comanda. Os músicos entram pelo convite e acompanham no celular ou tablet.'}</DialogDescription></DialogHeader>
      {band.active ? <div className="space-y-4"><p className="text-center font-mono text-3xl font-bold tracking-widest text-primary">{band.active.session.code}</p><Input aria-label="Link do convite" readOnly value={url} /><div className="grid grid-cols-2 gap-2"><Button variant="secondary" onClick={() => { void navigator.clipboard.writeText(url).then(() => toast.success('Convite copiado')).catch(() => toast.error('Selecione e copie o link acima.')); }}><Copy />Copiar</Button><Button asChild><a href={`https://wa.me/?text=${encodeURIComponent(`Toque com a banda de ${band.active.session.leaderName}: ${url}`)}`} target="_blank" rel="noopener noreferrer"><Share2 />WhatsApp</a></Button></div><div className="rounded-xl border p-4"><h3 className="mb-2 font-bold">Músicos conectados</h3><p>{band.active.session.leaderName} · líder</p>{band.guests.map((m) => <p key={m.id}>{m.name}</p>)}{!band.guests.length && <p className="mt-2 text-sm text-muted-foreground">Aguardando a banda entrar…</p>}</div><p className="text-xs text-muted-foreground">A sessão precisa de internet. Só você pode mudar música, repertório, tom e rolagem.</p><Button variant="destructive" disabled={busy} className="w-full" onClick={() => { if (!confirm('Encerrar a sessão para todos os músicos?')) return; setBusy(true); void band.end().then(() => { setOpen(false); toast.success('Sessão encerrada'); }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Não foi possível encerrar.')).finally(() => setBusy(false)); }}><X />Encerrar sessão</Button></div> : <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void start(); }}><label className="block text-sm font-semibold">Seu nome<Input aria-label="Nome do líder" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder="Nome para a banda" className="mt-2" /></label><p className="text-sm text-muted-foreground">{state.repertoire || state.song.title}</p>{!user && <p className="text-sm text-destructive">Entre na sua conta na aba Conta para liderar. Os convidados não precisam de cadastro.</p>}<Button disabled={busy || !user || !name.trim()} className="w-full"><Radio />{busy ? 'Criando sessão…' : 'Criar sessão'}</Button></form>}
    </DialogContent></Dialog>
  </>;
}
