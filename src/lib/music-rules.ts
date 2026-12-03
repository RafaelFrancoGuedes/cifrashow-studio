import type { Song } from './store';
import { mapChords, simplifyChord, transposeChord } from './chords';
/** The sheet as the song's saved settings show it (key, capo, simplification), the same in the reader, setlists and show. */
export function sheetFor(song: Pick<Song, 'content' | 'transpose' | 'capo' | 'level'>, flats: boolean): string {
  const shift = song.transpose - song.capo; const level = song.level ?? 'original';
  return mapChords(song.content, (c) => simplifyChord(transposeChord(c, shift, flats), level));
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
