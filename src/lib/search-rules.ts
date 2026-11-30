import { z } from 'zod';
import { allChords, isChordLine, parseChord } from './chords';
import { formatChordContent } from './chord-format';
export const publicUrl = z.string().url().max(2048).refine((s) => {
  const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/.test(u.hostname) && !u.hostname.endsWith('.local');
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
export type SearchResult = { url: string; title: string; description: string; score: number; source: string };
