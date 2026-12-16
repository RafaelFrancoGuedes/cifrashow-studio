import { z } from 'zod';
import type { Song } from './store';

export const bandSongSchema = z.object({
  id: z.string().min(1).max(160), title: z.string().max(300), artist: z.string().max(300),
  content: z.string().max(100000), key: z.string().max(20), capo: z.number().int().min(0).max(12),
  transpose: z.number().int().min(-120).max(120), scrollSpeed: z.number().min(0.5).max(3),
  level: z.enum(['original', 'simplificada', 'iniciante']).optional(),
});
export const bandStateSchema = z.object({
  songId: z.string().min(1).max(160), song: bandSongSchema,
  repertoire: z.string().max(160), songs: z.array(z.object({ id: z.string().max(160), title: z.string().max(300) })).max(500),
  index: z.number().int().min(0), flats: z.boolean(), playing: z.boolean(), voice: z.boolean(),
  anchor: z.object({ line: z.number().int().min(0).nullable(), offset: z.number().min(-2).max(2), progress: z.number().min(0).max(1) }),
});
export type BandState = z.infer<typeof bandStateSchema>;
export type BandSession = { id: string; code: string; token: string; leaderName: string };
export type BandSnapshot = { id: string; code: string; leaderName: string; state: BandState; revision: number; ended: boolean };
export const bandSnapshotSchema = z.object({ id: z.string(), code: z.string(), leaderName: z.string(), state: bandStateSchema, revision: z.number(), ended: z.boolean() });
export const invitationSchema = z.object({ code: z.string().regex(/^[A-F0-9]{6}$/), token: z.string().regex(/^[a-f0-9]{32}$/) });
export function bandSong(song: Song): BandState['song'] {
  return bandSongSchema.parse({ id: song.id, title: song.title, artist: song.artist, content: song.content, key: song.key, capo: song.capo, transpose: song.transpose, scrollSpeed: song.scrollSpeed, ...(song.level ? { level: song.level } : {}) });
}
export function initialBandState(song: Song, repertoire: string, songs: Song[], index: number, flats: boolean): BandState {
  return bandStateSchema.parse({ songId: song.id, song: bandSong(song), repertoire, songs: songs.map((s) => ({ id: s.id, title: s.title })), index, flats, playing: false, voice: false, anchor: { line: null, offset: 0, progress: 0 } });
}
/** Old packets can never undo a newer command; a partial packet cannot change songs. */
export function applyBandPacket(current: BandSnapshot, input: unknown): BandSnapshot {
  const packet = z.object({ revision: z.number(), ended: z.boolean(), state: bandStateSchema.omit({ song: true }).extend({ song: bandSongSchema.optional() }) }).safeParse(input);
  if (!packet.success || packet.data.revision <= current.revision) return current;
  if (!packet.data.state.song && packet.data.state.songId !== current.state.songId) return current;
  const state = bandStateSchema.safeParse({ ...packet.data.state, song: packet.data.state.song ?? current.state.song });
  return state.success ? { ...current, state: state.data, revision: packet.data.revision, ended: packet.data.ended } : current;
}
/** Logical sheet line, not device pixels: phones and tablets keep the same phrase centered. */
export function readBandAnchor(): BandState['anchor'] {
  const lines = document.querySelectorAll<HTMLElement>('[data-testid="chord-sheet"] [data-line]');
  const middle = window.innerHeight / 2;
  let nearest: HTMLElement | null = null, distance = Infinity;
  for (const el of lines) { const box = el.getBoundingClientRect(); const d = Math.abs(box.top + box.height / 2 - middle); if (d < distance) { distance = d; nearest = el; } }
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  if (!nearest) return { line: null, offset: 0, progress: Math.max(0, Math.min(1, window.scrollY / max)) };
  const box = nearest.getBoundingClientRect();
  return { line: Number(nearest.dataset['line']), offset: Math.max(-2, Math.min(2, (middle - box.top) / Math.max(1, box.height))), progress: Math.max(0, Math.min(1, window.scrollY / max)) };
}
export function placeBandAnchor(anchor: BandState['anchor']) {
  const el = anchor.line === null ? null : document.querySelector<HTMLElement>(`[data-testid="chord-sheet"] [data-line="${anchor.line}"]`);
  if (anchor.progress === 0) { window.scrollTo({ top: 0 }); return; }
  const top = el ? window.scrollY + el.getBoundingClientRect().top + el.getBoundingClientRect().height * anchor.offset - window.innerHeight / 2 : anchor.progress * (document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
}
