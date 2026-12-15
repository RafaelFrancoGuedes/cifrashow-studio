import type { Block } from './chords';

/** One sung word of the sheet, how it sounds, and the index of the sheet block (line) it belongs to. */
export type LyricWord = { word: string; key: string; line: number };

/** Words as they are compared: lower case, no accents, no punctuation. */
export function spokenWords(text: string): string[] {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * How a word sounds in sung Portuguese, so spellings the recognizer mixes up compare equal
 * ("cantar"/"cantá", "você"/"vose", "falou"/"falô", "coisas"/"coisa").
 */
export function soundKey(word: string): string {
  let s = word.replace(/ph/g, 'f').replace(/ch|sh/g, 'x').replace(/lh/g, 'l').replace(/nh/g, 'n')
    .replace(/qu(?=[ei])/g, 'k').replace(/gu(?=[ei])/g, 'g').replace(/q/g, 'k')
    .replace(/c(?=[ei])/g, 's').replace(/c/g, 'k').replace(/z/g, 's').replace(/w/g, 'u').replace(/y/g, 'i')
    .replace(/h/g, '').replace(/ou/g, 'o').replace(/ei/g, 'e').replace(/(.)\1+/g, '$1');
  if (s.length > 3) s = s.replace(/[rs]$/, '');
  return s.replace(/m$/, 'n').replace(/u$/, 'o').replace(/i$/, 'e') || word;
}

/** Every lyric word of a parsed sheet, in singing order. Chords, sections and instrumental lines are left out. */
export function lyricWords(blocks: Block[]): LyricWord[] {
  const out: LyricWord[] = [];
  blocks.forEach((b, line) => {
    if (b.type !== 'line') return;
    for (const word of spokenWords(b.segments.map((s) => s.text).join(''))) out.push({ word, key: soundKey(word), line });
  });
  return out;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length] ?? 0;
}
function sameKey(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  if (short < 4) return false;
  return distance(a, b) <= (short >= 8 ? 2 : 1);
}
/** Same word by sound, tolerating one wrong letter in words of four sounds or more (two in long words). */
export function sameWord(a: string, b: string): boolean {
  return a === b || sameKey(soundKey(a), soundKey(b));
}

type Heard = { word: string; key: string };
const weight = (word: string) => (word.length >= 4 ? 1 : 0.5);

/**
 * How well the last heard words line up with the lyric words that end at position `end`.
 * The last heard word must be the lyric word there; before it, a word the recognizer dropped or added is tolerated.
 * Short words (de, a, que) count half: they appear everywhere and prove little.
 */
function score(words: LyricWord[], end: number, heard: Heard[]): { weight: number; count: number } {
  const last = heard[heard.length - 1]; const at = words[end - 1];
  if (!last || !at || !sameKey(last.key, at.key)) return { weight: 0, count: 0 };
  let total = weight(at.word); let count = 1; let misses = 0;
  let i = heard.length - 2; let j = end - 2;
  const hit = (h: Heard | undefined, w: LyricWord | undefined) => !!h && !!w && sameKey(h.key, w.key);
  while (i >= 0 && j >= 0 && misses < 2) {
    if (hit(heard[i], words[j])) { total += weight(words[j]?.word ?? ''); count++; misses = 0; i--; j--; }
    else if (hit(heard[i], words[j - 1])) { total += weight(words[j - 1]?.word ?? ''); count++; misses = 0; i--; j -= 2; }
    else if (hit(heard[i - 1], words[j])) { total += weight(words[j]?.word ?? ''); count++; misses = 0; i -= 2; j--; }
    else { misses++; i--; j--; }
  }
  return { weight: total, count };
}

/** How many lyric words there are down to the end of the line `ahead` lines below the last one sung. */
function reach(words: LyricWord[], cursor: number, ahead: number): number {
  let last = cursor > 0 ? words[cursor - 1]?.line : undefined; let lines = 0;
  for (let p = cursor; p < words.length; p++) {
    const line = words[p]?.line;
    if (line !== last) { if (++lines > ahead) return p; last = line; }
  }
  return words.length;
}

function locate(words: LyricWord[], cursor: number, heard: Heard[]): number {
  if (!heard.length) return cursor;
  // The next line to be sung is the one below: it is followed on little evidence. The two lines after it are reached
  // when a line was not heard, on a longer run of matching words. Further down is a rescue for when the listener fell
  // behind: only a clearly sung phrase gets there, the nearer the easier, so the page never stays stuck mid-song.
  const tiers = [
    { ahead: 1, need: 1.5, count: 2 }, { ahead: 2, need: 2, count: 3 }, { ahead: 3, need: 3, count: 4 },
    { ahead: 8, need: 3, count: 4 }, { ahead: Infinity, need: 4, count: 5 },
  ];
  // Words that fit better a passage already sung are an echo of it, not a step ahead.
  let sung = 0;
  for (let p = Math.max(1, cursor - 80); p < cursor; p++) sung = Math.max(sung, score(words, p, heard).weight);
  let from = Math.max(1, cursor);
  for (const tier of tiers) {
    let best = -1; let top = 0;
    const to = reach(words, cursor, tier.ahead);
    for (let p = from; p <= to; p++) {
      const s = score(words, p, heard); const step = p - cursor;
      const ok = (s.count >= tier.count && s.weight >= tier.need) || (tier.ahead === 1 && s.count === 1 && s.weight >= 1 && step >= 1 && step <= 2);
      // Beyond the line below, the phrase must fit there better than anything already sung: a chorus written again later is not reached by its echo.
      const fresh = tier.ahead === 1 ? s.weight >= sung : s.weight > sung;
      if (ok && fresh && s.weight > top) { top = s.weight; best = p; }
    }
    if (best >= 0) return best;
    from = to + 1;
    if (from > words.length) break;
  }
  return cursor;
}

/**
 * Where the singer is after hearing `heard` (the latest recognized words), given `cursor` lyric words already sung.
 * The lyrics are read top to bottom: the position never goes back, prefers the line below, and moves only on words
 * that match the lyrics, so noise, talk and instruments leave it where it is. Up to two trailing words that fit
 * nowhere (a half-heard word, a breath or a strum taken for a word) are set aside so they do not hold the phrase back.
 */
export function follow(words: LyricWord[], cursor: number, heard: string[]): number {
  if (!heard.length || !words.length) return cursor;
  const list = heard.map((word) => ({ word, key: soundKey(word) }));
  for (let drop = 0; drop <= 2 && drop < list.length; drop++) {
    const at = locate(words, cursor, drop ? list.slice(0, -drop) : list);
    if (at > cursor) return at;
  }
  return cursor;
}

/**
 * The sheet line to keep in the middle of the screen: the one with the next word to sing.
 * When a chords-only passage (a solo) sits between the line just sung and the next one, it is shown instead.
 */
export function lineAt(words: LyricWord[], cursor: number, blocks?: Block[]): number | null {
  if (cursor <= 0) return null;
  const next = words[Math.min(cursor, words.length - 1)]; const sung = words[cursor - 1];
  if (!next) return null;
  if (blocks && sung && cursor < words.length) for (let i = sung.line + 1; i < next.line; i++) {
    const b = blocks[i];
    if (b?.type === 'line' && b.segments.some((s) => s.chord) && b.segments.every((s) => !s.text.trim())) return i;
  }
  return next.line;
}

export type VoiceStop = 'unsupported' | 'denied' | 'network';
export const voiceStopMessage: Record<VoiceStop, string> = {
  unsupported: 'Este navegador não consegue ouvir a voz. Abra o CifraShow no Chrome.',
  denied: 'Microfone bloqueado. Libere o microfone para o CifraShow e tente de novo.',
  network: 'Sem internet para ouvir a voz agora.',
};
