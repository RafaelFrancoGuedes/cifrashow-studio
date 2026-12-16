import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { BandSession } from '@/lib/band-session';
export type BandMember = { id: string; name: string; leader: boolean };
/** This capability room shares only the names explicitly entered for the band, never sheets or commands. */
export function useBandPresence(session: BandSession | null, name: string, leader: boolean) {
  const [members, setMembers] = useState<BandMember[]>([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!session || !name) { setMembers([]); setConnected(false); return; }
    const id = crypto.randomUUID();
    const channel = supabase.channel(`band-presence:${session.code}:${session.token}`, { config: { presence: { key: id } } });
    const sync = () => {
      const result: BandMember[] = [];
      for (const values of Object.values(channel.presenceState())) for (const raw of values) {
        const value = raw as unknown as Partial<BandMember>;
        if (typeof value.name === 'string' && typeof value.id === 'string') result.push({ id: value.id, name: value.name.slice(0, 60), leader: value.leader === true });
      }
      setMembers(result);
    };
    channel.on('presence', { event: 'sync' }, sync).subscribe((status) => {
      setConnected(status === 'SUBSCRIBED');
      if (status === 'SUBSCRIBED') void channel.track({ id, name: name.slice(0, 60), leader });
    });
    return () => { void supabase.removeChannel(channel); };
  }, [session?.code, session?.token, name, leader]);
  return { members, connected };
}
