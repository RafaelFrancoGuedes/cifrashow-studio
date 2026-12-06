import type { Block } from './chords';

/** One sung word of the sheet and the index of the sheet block (line) it belongs to. */
export type LyricWord = { word: string; line: number };

/** Words as they are compared: lower case, no accents, no punctuation. */
export function spokenWords(text: string): string[] {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** Every lyric word of a parsed sheet, in singing order. Chords, sections and instrumental lines are left out. */
export function lyricWords(blocks: Block[]): LyricWord[] {
  const out: LyricWord[] = [];
  blocks.forEach((b, line) => {
    if (b.type !== 'line') return;
    for (const word of spokenWords(b.segments.map((s) => s.text).join(''))) out.push({ word, line });
  });
  return out;
}

/** Same word, tolerating one wrong, missing or extra letter in words of four letters or more. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

/** How many of the last heard words line up with the lyric words that end at position `end`. */
function score(words: LyricWord[], end: number, heard: string[]): number {
  const n = Math.min(5, heard.length, end);
  const last = heard[heard.length - 1]; const at = words[end - 1];
  if (!n || !last || !at || !sameWord(last, at.word)) return 0;
  let hits = 0;
  for (let k = 0; k < n; k++) { const h = heard[heard.length - 1 - k]; const w = words[end - 1 - k]; if (h && w && sameWord(h, w.word)) hits++; }
  return hits;
}

/**
 * Where the singer is after hearing `heard` (the latest recognized words), given `cursor` lyric words already sung.
 * The position only moves on words that match the lyrics: noise, talk and instruments leave it where it is.
 * Close ahead it needs two matching words (or the very next long word); a strong match elsewhere re-syncs a repeat or a skip.
 */
export function follow(words: LyricWord[], cursor: number, heard: string[], reach = 30): number {
  if (!heard.length || !words.length) return cursor;
  let best = cursor; let top = 0;
  for (let p = Math.max(1, cursor); p <= Math.min(words.length, cursor + reach); p++) {
    const s = score(words, p, heard);
    if (s > top) { top = s; best = p; }
  }
  if (top >= 2) return best;
  if (top === 1 && best > cursor && best - cursor <= 2 && (words[best - 1]?.word.length ?? 0) >= 4) return best;
  let far = cursor; let farTop = 3;
  for (let p = 1; p <= words.length; p++) {
    const s = score(words, p, heard);
    if (s > farTop || (s === farTop && s > 3 && Math.abs(p - cursor) < Math.abs(far - cursor))) { farTop = s; far = p; }
  }
  return farTop >= 4 ? far : cursor;
}

/** The sheet line to keep in the middle of the screen: the one with the next word to sing. */
export function lineAt(words: LyricWord[], cursor: number): number | null {
  if (cursor <= 0) return null;
  return (words[Math.min(cursor, words.length - 1)] ?? null)?.line ?? null;
}

export type VoiceStop = 'unsupported' | 'denied' | 'network';
export const voiceStopMessage: Record<VoiceStop, string> = {
  unsupported: 'Este navegador não consegue ouvir a voz. Abra o CifraShow no Chrome.',
  denied: 'Microfone bloqueado. Libere o microfone para o CifraShow e tente de novo.',
  network: 'Sem internet para ouvir a voz agora.',
};
