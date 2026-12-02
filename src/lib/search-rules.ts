import { z } from 'zod';
import { allChords, isChordLine, parseChord } from './chords';
import { formatChordContent } from './chord-format';
import { splitPageTitle } from './catalog';
export const publicUrl = z.string().url().max(2048).refine((s) => {
  // zod keeps running refinements after a failed .url(), so a malformed value must not throw here.
  let u: URL; try { u = new URL(s); } catch { return false; } return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/.test(u.hostname) && !u.hostname.endsWith('.local');
}, 'Use um link HTTPS público.');
export const extractedSchema = z.object({ title: z.string().trim().min(1).max(300), artist: z.string().max(300), key: z.string().max(12), capo: z.number().int().min(0).max(12), bpm: z.number().min(0).max(400), content: z.string().min(1).max(100000) });
export function normalizeExtraction(value: unknown) {
  const parsed = extractedSchema.parse(value); const content = formatChordContent(parsed.content);
  if (!allChords(content).some((c) => parseChord(c))) throw new Error('Esta página não contém uma cifra com acordes reconhecíveis.');
  return { ...parsed, content };
}
export function completeness(markdown: string) {
  return markdown.split('\n').filter(isChordLine).length * 8 + allChords(markdown).filter((c) => parseChord(c)).length * 4 + Math.min(markdown.length / 1000, 5);
}
export type SongVersion = { url: string; source: string; score: number; description: string };
/** One song found on the web, with every version (site) that has it, best first. */
export type SongHit = { title: string; artist: string; versions: SongVersion[]; score: number };
export type ArtistHit = { name: string; url: string };
const TRUST: Record<string, number> = { 'www.cifraclub.com.br': 6, 'www.cifras.com.br': 4 };
/** Ranks a page as a chord source: chords found in it, plus a bonus for sites whose sheets import cleanly. */
export function versionScore(url: string, markdown: string) {
  let host = ''; try { host = new URL(url).hostname; } catch { /* keep 0 */ }
  return completeness(markdown) + (TRUST[host] ?? 0);
}

/** Reads a chord sheet straight from a page that already shows it as a text block (no AI needed). Returns null when unsure. */
export function quickExtract(markdown: string, pageTitle: string, hint: { title?: string; artist?: string } = {}) {
  const blocks = [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => (m[1] ?? '').replace(/[\u200b-\u200d\ufeff]/g, ''));
  const best = blocks.map((b) => ({ b, n: b.split('\n').filter(isChordLine).length })).sort((a, b) => b.n - a.n)[0];
  if (!best || best.n < 3) return null;
  // Some sites print a blank line after every chord+lyric pair; collapse it so the sheet keeps its stanza shape.
  const groups = best.b.split(/\n\s*\n/).filter((g) => g.trim());
  const doubleSpaced = groups.length >= 8 && groups.filter((g) => g.trim().split('\n').length <= 2).length / groups.length >= 0.75;
  const content = formatChordContent(doubleSpaced ? best.b.replace(/\n\s*\n/g, '\n') : best.b);
  const lines = content.split('\n').filter((l) => allChords(l).some((c) => parseChord(c)));
  if (lines.length < 3) return null;
  const fromPage = splitPageTitle(pageTitle);
  const title = (hint.title || fromPage.title || /^#\s+(.+)$/m.exec(markdown)?.[1] || '').trim().slice(0, 300);
  if (!title) return null;
  const key = /\bTom:\s*\**\s*([A-G][#b]?m?)\b/.exec(markdown)?.[1] ?? '';
  const capo = Number(/capotraste na (\d{1,2})/i.exec(markdown)?.[1] ?? 0);
  return { title, artist: (hint.artist || fromPage.artist).slice(0, 300), key, capo: capo >= 0 && capo <= 12 ? capo : 0, bpm: 0, content };
}
