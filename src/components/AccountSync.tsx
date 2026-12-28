import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { chooseStartOwner, storage, subscribeStore, type Mutation } from '@/lib/store';
import { toast } from 'sonner';
const AccountContext = createContext<{ user: User | null; ready: boolean; status: string; sync: () => void }>({ user: null, ready: false, status: 'Carregando biblioteca…', sync: () => {} });
export const useAccount = () => useContext(AccountContext);
export function AccountSync({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Carregando biblioteca…');
  const syncRef = useRef<() => void>(() => {});
  useEffect(() => {
    let alive = true, activeUser: User | null = null, syncing = false, initialized = false, timer: ReturnType<typeof setTimeout> | undefined;
    let transition = Promise.resolve();
    const readCloud = async (): Promise<Mutation[]> => {
      const result: Mutation[] = [];
      for (const table of ['songs', 'setlists'] as const) {
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await supabase.from(table).select('id,data,updated_at,deleted').order('id').range(offset, offset + 499);
          if (error) throw error;
          for (const row of data) result.push({ table, id: row.id, data: row.data as unknown as Mutation['data'], updatedAt: row.updated_at, deleted: row.deleted });
          if (data.length < 500) break;
        }
      }
      return result;
    };
    const flush = async () => {
      if (!alive || !initialized || syncing || !activeUser) return;
      if (!navigator.onLine) { setStatus('Sem conexão · sincroniza quando voltar'); return; }
      const uid = activeUser.id; syncing = true; setStatus('Sincronizando…');
      try {
        const changes = storage.pending();
        for (const change of changes) {
          if (activeUser?.id !== uid || !alive) return;
          const { error } = await supabase.from(change.table).upsert({ id: change.id, user_id: uid, data: JSON.parse(JSON.stringify(change.data)) as NonNullable<Json>, updated_at: change.updatedAt, deleted: change.deleted }, { onConflict: 'user_id,id' });
          if (error) throw error;
          if (activeUser?.id === uid) storage.acknowledge([change]);
        }
        const rows = await readCloud();
        if (activeUser?.id !== uid || !alive) return;
        storage.merge(rows); setStatus('Sincronizado');
      } catch { if (alive) setStatus('Sincronização pendente'); }
      finally { syncing = false; if (storage.pending().length && navigator.onLine && activeUser?.id === uid) { /* retry on next user action or reconnect */ } }
    };
    const schedule = () => { if (!storage.pending().length) return; if (timer) clearTimeout(timer); timer = setTimeout(() => { void flush(); }, 600); };
    syncRef.current = () => { void flush(); };
    const activate = async (next: User | null, event?: string) => {
      initialized = false; activeUser = next; setReady(false); setUser(next);
      if (event === 'SIGNED_OUT') storage.forgetOwner();
      // Offline, an unconfirmed session reopens the last account's cached
      // library instead of the empty guest cache (see chooseStartOwner).
      const startOwner = event === 'SIGNED_OUT' ? 'guest' : chooseStartOwner(next?.id ?? null, navigator.onLine, storage.lastOwner());
      await storage.activate(startOwner);
      if (next && navigator.onLine) {
        try { storage.merge(await readCloud()); await storage.migrateGuest(); } catch { setStatus('Sincronização pendente'); }
      }
      if (!alive) return;
      initialized = true; setReady(true);
      if (next) void flush();
      else if (startOwner !== 'guest') setStatus('Sem conexão · biblioteca salva neste aparelho');
      else setStatus('Modo convidado');
    };
    const enqueue = (next: User | null, event?: string) => { transition = transition.then(() => activate(next, event)).catch(() => { toast.error('Não foi possível abrir a biblioteca.'); setReady(true); }); };
    // Show the downloaded library right away; auth confirmation re-activates
    // the same owner afterwards, so a cold start without signal is not empty.
    transition = transition.then(async () => { await storage.hydrateCached(); if (alive) { initialized = true; setReady(true); if (!navigator.onLine) setStatus('Sem conexão · biblioteca salva neste aparelho'); } }).catch(() => { /* auth activation still runs */ });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && activeUser?.id !== session?.user.id)) enqueue(session?.user ?? null, event);
    });
    const unsub = subscribeStore(schedule);
    const online = () => {
      // Session may only confirm now that the network is back: re-check it so
      // pending offline edits sync under the right account.
      if (!activeUser) void supabase.auth.getSession().then(({ data }) => { if (data.session?.user) enqueue(data.session.user, 'SIGNED_IN'); else void flush(); }).catch(() => { void flush(); });
      else void flush();
    };
    const offline = () => setStatus('Sem conexão · sincroniza quando voltar');
    window.addEventListener('online', online); window.addEventListener('offline', offline);
    return () => { alive = false; if (timer) clearTimeout(timer); subscription.unsubscribe(); unsub(); window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);
  return <AccountContext.Provider value={{ user, ready, status, sync: () => syncRef.current() }}>{children}</AccountContext.Provider>;
}
