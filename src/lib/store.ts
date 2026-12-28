import { useSyncExternalStore } from "react";
import Dexie, { type Table } from "dexie";
import { toast } from "sonner";
import { formatChordContent } from './chord-format';
import type { SimplifyLevel } from './chords';
import type { AudioMark } from './audio-sync';
import type { AudioSource, VsPrefs } from './vs';

export type Song = {
  id: string; title: string; artist: string; key: string; capo: number; bpm: number;
  content: string; favorite: boolean; playCount: number; updatedAt: number;
  sourceUrl?: string; transpose: number; scrollSpeed: number; notes?: string;
  /** Chord simplification chosen in the reader; applies everywhere the song is shown. */
  level?: SimplifyLevel;
  /** Entry of the shared catalog this song came from or was shared to. */
  catalogId?: string;
  /** Shared YouTube page or direct HTTPS audio link. */
  audioUrl?: string;
  /** First community playback attached to the catalog entry; cached on this device after the first play. */
  audioPath?: string;
  audioName?: string;
  audioSize?: number;
  /** Metadata for the personal alternate file; its audio bytes stay only in this device's blob store. */
  localAudioName?: string;
  localAudioSize?: number;
  /** When each line starts in the song's audio; drives the scrolling that follows the playback. */
  audioMarks?: AudioMark[];
  /** Main multitrack (VS) linked to this song; its channels live in the account's private VS storage. */
  vsId?: string;
  /** Mixer, key and speed chosen for this song's VS. */
  vsPrefs?: VsPrefs;
  /** Which audio the musician chose to play when the song has more than one. */
  audioSource?: AudioSource;
};
export type Setlist = { id: string; name: string; date?: string; place?: string; notes?: string; songIds: string[]; updatedAt: number;
  /** Kind of event this setlist is for (barzinho, casamento, louvor…). */
  occasion?: string };
export type Theme = "claro" | "escuro" | "palco";
/** fit: the sheet sizes itself to the screen width (default on); off uses fontSize, optionally in two columns. */
export type Settings = { theme: Theme; flats: boolean; fontSize: number; fit?: boolean; columns?: boolean };
export type State = { songs: Song[]; setlists: Setlist[]; settings: Settings };

const KEY = "cifrashow:v1";
const LAST_OWNER_KEY = "cifrashow:last-owner";

/**
 * Which local library to open at startup. Without internet the auth session
 * cannot be confirmed, so a missing session must not drop the musician into
 * the empty guest cache: reopen the last account's cached library instead.
 * Online, a missing session really means signed out and opens as guest.
 */
export function chooseStartOwner(sessionUserId: string | null, online: boolean, lastOwner: string | null): string {
  if (sessionUserId) return sessionUserId;
  if (!online && lastOwner && lastOwner !== "guest") return lastOwner;
  return "guest";
}
const SAMPLE: Song = {
  id: "exemplo-1", title: "Luz da Manhã", artist: "CifraShow (exemplo)", key: "G", capo: 0, bpm: 76,
  favorite: true, playCount: 0, updatedAt: 0, transpose: 0, scrollSpeed: 1,
  content: `## INTRO
[G] [D/F#] [Em7] [Cadd9]

## VERSO
[G]Quando a manhã [D/F#]vem me encontrar
[Em7]Abro a janela e [Cadd9]deixo entrar
[G]Toda a esperança [D/F#]que o sol me traz
[Am7]Hoje eu sei, [D]tudo é paz

## REFRÃO
[C]Canta, cora[G]ção
[D]Segue a can[Em]ção
[C]Luz da ma[G]nhã, [D]me leva [G]além

## FINAL
[C] [D] [G]`,
};
const DEFAULT: State = { songs: [SAMPLE], setlists: [], settings: { theme: "claro", flats: false, fontSize: 17 } };
const EMPTY: State = DEFAULT;

export type Mutation = { table: "songs" | "setlists"; id: string; data: Song | Setlist; updatedAt: number; deleted: boolean };
type Cache = { owner: string; state: State; pending: Mutation[] };
class MusicCache extends Dexie {
  library: Table<Cache, string>;
  constructor() { super("cifrashow-offline"); this.version(1).stores({ library: "owner" }); this.library = this.table("library"); }
}
const cache = new MusicCache();
let state: State = DEFAULT;
let owner = "guest";
let pending: Mutation[] = [];
let persistence = Promise.resolve();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const persist = () => {
  const value = { owner, state, pending: [...pending] };
  persistence = persistence.then(async () => { await cache.library.put(value); }).catch(() => { toast.error("Não foi possível salvar as alterações. Exporte um backup na Conta."); });
};
function load(): State { return state; }
function set(next: State) {
  const now = Date.now();
  for (const table of ["songs", "setlists"] as const) {
    for (const item of next[table]) {
      const old = state[table].find((x) => x.id === item.id);
      if (JSON.stringify(old) !== JSON.stringify(item)) {
        const change: Mutation = { table, id: item.id, data: { ...item, updatedAt: now }, updatedAt: now, deleted: false };
        pending = pending.filter((x) => x.table !== table || x.id !== item.id);
        pending.push(change);
        item.updatedAt = now;
      }
    }
    for (const item of state[table]) if (!next[table].some((x) => x.id === item.id)) {
      pending = pending.filter((x) => x.table !== table || x.id !== item.id);
      pending.push({ table, id: item.id, data: item, updatedAt: now, deleted: true });
    }
  }
  state = next; persist(); notify();
}
export const subscribeStore = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribeStore, () => sel(load()), () => sel(EMPTY));
}
export const storage = {
  /** Last account whose library was opened on this device, for offline startup. */
  lastOwner(): string | null {
    try { return localStorage.getItem(LAST_OWNER_KEY); } catch { return null; }
  },
  forgetOwner() {
    try { localStorage.removeItem(LAST_OWNER_KEY); } catch { /* blocked storage */ }
  },
  /**
   * Opens the cached library immediately at startup, before auth answers.
   * Auth confirmation later re-activates the same owner (or guest online),
   * so opening offline never waits on the network to show downloaded songs.
   */
  async hydrateCached() {
    await storage.activate(storage.lastOwner() ?? "guest");
  },
  async activate(nextOwner: string) {
    await persistence;
    let local: Cache | undefined;
    try { local = await cache.library.get(nextOwner); }
    catch { return; /* unreadable cache: keep current state, never overwrite it with empty */ }
    owner = nextOwner;
    if (nextOwner !== "guest") {
      try { localStorage.setItem(LAST_OWNER_KEY, nextOwner); } catch { /* blocked storage */ }
    }
    if (local) { state = local.state; pending = local.pending; }
    else if (nextOwner === "guest") {
      try { const raw = localStorage.getItem(KEY); state = raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT; } catch { state = DEFAULT; }
      pending = [];
    } else { state = { ...DEFAULT, songs: [], setlists: [] }; pending = []; }
    persist(); notify();
  },
  snapshot: () => state,
  pending: () => [...pending],
  acknowledge(changes: Mutation[]) {
    pending = pending.filter((p) => !changes.some((c) => c.id === p.id && c.table === p.table && c.updatedAt === p.updatedAt)); persist();
  },
  merge(rows: Mutation[]) {
    let next = { ...state, songs: [...state.songs], setlists: [...state.setlists] };
    for (const row of rows) {
      const localPending = pending.find((p) => p.table === row.table && p.id === row.id);
      if (localPending && localPending.updatedAt >= row.updatedAt) continue;
      if (row.table === "songs") {
        const old = next.songs.find((s) => s.id === row.id);
        if (!old || old.updatedAt <= row.updatedAt) next.songs = [...next.songs.filter((s) => s.id !== row.id), ...(row.deleted ? [] : [row.data as Song])];
      } else {
        const old = next.setlists.find((s) => s.id === row.id);
        if (!old || old.updatedAt <= row.updatedAt) next.setlists = [...next.setlists.filter((s) => s.id !== row.id), ...(row.deleted ? [] : [row.data as Setlist])];
      }
    }
    state = next; persist(); notify();
  },
  async migrateGuest() {
    const guest = await cache.library.get("guest");
    if (!guest) return;
    const songs = guest.state.songs.filter((s) => !state.songs.some((x) => x.id === s.id));
    const setlists = guest.state.setlists.filter((s) => !state.setlists.some((x) => x.id === s.id));
    set({ ...state, songs: [...state.songs, ...songs], setlists: [...state.setlists, ...setlists] });
    await persistence;
    await cache.library.put({ owner: "guest", state: { ...DEFAULT, songs: [], setlists: [] }, pending: [] });
    localStorage.removeItem(KEY);
  },
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const actions = {
  saveSong(s: Song) {
    const st = load();
    const exists = st.songs.some((x) => x.id === s.id);
    const song = { ...s, content: formatChordContent(s.content), updatedAt: Date.now() };
    set({ ...st, songs: exists ? st.songs.map((x) => (x.id === s.id ? song : x)) : [song, ...st.songs] });
  },
  patchSong(id: string, p: Partial<Song>) {
    const st = load();
    set({ ...st, songs: st.songs.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  },
  /** Swaps a saved song as it is, so fields can also be removed; the sheet is not reformatted. */
  replaceSong(s: Song) {
    const st = load();
    set({ ...st, songs: st.songs.map((x) => (x.id === s.id ? s : x)) });
  },
  deleteSong(id: string) {
    const st = load();
    set({ ...st, songs: st.songs.filter((x) => x.id !== id), setlists: st.setlists.map((l) => ({ ...l, songIds: l.songIds.filter((i) => i !== id) })) });
  },
  saveSetlist(l: Setlist) {
    const st = load();
    const exists = st.setlists.some((x) => x.id === l.id);
    const v = { ...l, updatedAt: Date.now() };
    set({ ...st, setlists: exists ? st.setlists.map((x) => (x.id === l.id ? v : x)) : [v, ...st.setlists] });
  },
  deleteSetlist(id: string) { const st = load(); set({ ...st, setlists: st.setlists.filter((x) => x.id !== id) }); },
  settings(p: Partial<Settings>) { const st = load(); set({ ...st, settings: { ...st.settings, ...p } }); },
  exportJson: () => JSON.stringify(load(), null, 2),
  importJson(json: string) { set({ ...DEFAULT, ...(JSON.parse(json) as State) }); },
};

export function newSong(p: Partial<Song> = {}): Song {
  return { id: uid(), title: "Nova cifra", artist: "", key: "C", capo: 0, bpm: 80, content: "", favorite: false, playCount: 0, updatedAt: Date.now(), transpose: 0, scrollSpeed: 1, ...p };
}
