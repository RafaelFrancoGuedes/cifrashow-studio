import type { Setlist, SetlistItem, Song } from './store';
export function settingsForSong(list: Setlist, song: Song): SetlistItem {
  return list.overrides?.[song.id] ?? { transpose: song.transpose, capo: song.capo, scrollSpeed: song.scrollSpeed };
}
export function moveSong(ids: string[], from: number, to: number): string[] {
  if (from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const next = [...ids]; const [id] = next.splice(from, 1); if (!id) return ids; next.splice(to, 0, id); return next;
}
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export function duplicateSong(songs: Song[], title: string, artist: string) {
  return songs.find((s) => normalize(s.title) === normalize(title) && normalize(s.artist) === normalize(artist));
}
export function stageIndex(current: number, direction: number, length: number) { return Math.max(0, Math.min(length - 1, current + direction)); }
