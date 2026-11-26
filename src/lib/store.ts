import { useSyncExternalStore } from "react";

export type Song = {
  id: string; title: string; artist: string; key: string; capo: number; bpm: number;
  content: string; favorite: boolean; playCount: number; updatedAt: number;
  sourceUrl?: string; transpose: number; scrollSpeed: number; notes?: string;
};
export type Setlist = { id: string; name: string; date?: string; place?: string; songIds: string[]; updatedAt: number };
export type Theme = "claro" | "escuro" | "palco";
export type Settings = { theme: Theme; flats: boolean; fontSize: number };
type State = { songs: Song[]; setlists: Setlist[]; settings: Settings };

const KEY = "cifrashow:v1";
const SAMPLE: Song = {
  id: "exemplo-1", title: "Luz da Manhã", artist: "CifraShow (exemplo)", key: "G", capo: 0, bpm: 76,
  favorite: true, playCount: 0, updatedAt: Date.now(), transpose: 0, scrollSpeed: 1,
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

let state: State | null = null;
const listeners = new Set<() => void>();
function load(): State {
  if (state) return state;
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? { ...DEFAULT, ...(JSON.parse(raw) as State) } : DEFAULT;
  } catch { state = DEFAULT; }
  return state;
}
function set(next: State) {
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* cheio */ }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(load()), () => sel(EMPTY));
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const actions = {
  saveSong(s: Song) {
    const st = load();
    const exists = st.songs.some((x) => x.id === s.id);
    const song = { ...s, updatedAt: Date.now() };
    set({ ...st, songs: exists ? st.songs.map((x) => (x.id === s.id ? song : x)) : [song, ...st.songs] });
  },
  patchSong(id: string, p: Partial<Song>) {
    const st = load();
    set({ ...st, songs: st.songs.map((x) => (x.id === id ? { ...x, ...p } : x)) });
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
