import type { Block, Segment } from './chords';

/** Advance width of one character of the sheet's monospace font, in em. */
export const CHAR_EM = 0.6;

/** One chord-over-text piece of a word; `segment` is the index of the line segment it came from. */
export type Piece = { chord?: string; text: string; segment: number };
/**
 * A line as words that never break: a narrow screen wraps between words, and a chord in the middle of a word
 * stays over its syllable instead of splitting the word in two.
 */
export function lineWords(segments: Segment[]): Piece[][] {
  const words: Piece[][] = []; let open = false;
  segments.forEach((s, segment) => {
    (s.text.match(/\s*\S+\s*|\s+/g) ?? ['']).forEach((text, k) => {
      const piece: Piece = k === 0 && s.chord !== undefined ? { chord: s.chord, text, segment } : { text, segment };
      const last = words.at(-1);
      if (open && last && !/^\s/.test(text)) last.push(piece); else words.push([piece]);
      open = text !== '' && !/\s$/.test(text);
    });
  });
  return words;
}

/**
 * Line width the sheet is sized for (in characters, chords included) and total height (in em) of a parsed sheet.
 * The width covers nine lines in ten: a few extra-long lines wrap between words instead of shrinking the whole song.
 */
export function measureSheet(blocks: Block[]): { chars: number; heightEm: number } {
  const widths: number[] = []; let heightEm = 0;
  for (const b of blocks) {
    if (b.type === 'empty') { heightEm += 0.9; continue; }
    if (b.type === 'section') { heightEm += 2.6; continue; }
    const hasChord = b.segments.some((s) => s.chord);
    const width = b.segments.reduce((n, s) => n + Math.max(s.text.length, s.chord ? s.chord.length + 1 : 0), 0);
    widths.push(width);
    const instrumental = hasChord && b.segments.every((s) => !s.text.trim());
    heightEm += (hasChord && !instrumental ? 1.6 : 0) + 1.625 + 0.25;
  }
  widths.sort((a, b) => a - b);
  return { chars: Math.max(widths[Math.ceil(widths.length * 0.9) - 1] ?? 1, 1), heightEm };
}

export type FitInput = { width: number; height: number; chars: number; heightEm: number; min: number; max: number; gap?: number; maxColumns?: number };
/**
 * Largest font that keeps the widest line on one line across the available width.
 * Extra columns are used only when the whole song then fits on one screen without losing much size.
 */
export function fitLayout({ width, height, chars, heightEm, min, max, gap = 40, maxColumns = 3 }: FitInput): { fontSize: number; columns: number } {
  const sizeFor = (columns: number) => Math.min(max, (width - gap * (columns - 1)) / columns / (chars * CHAR_EM));
  const one = Math.max(min, sizeFor(1));
  const fits = (size: number, columns: number) => (heightEm * size * 1.1) / columns <= height;
  let best = { fontSize: one, columns: 1 };
  if (!fits(one, 1)) {
    for (let columns = 2; columns <= maxColumns; columns++) {
      const size = sizeFor(columns);
      if (size < min || size < one * 0.6) break;
      if (fits(size, columns)) { best = { fontSize: size, columns }; break; }
    }
  }
  return { fontSize: Math.floor(best.fontSize * 2) / 2, columns: best.columns };
}
