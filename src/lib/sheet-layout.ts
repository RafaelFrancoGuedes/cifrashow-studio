import type { Block } from './chords';

/** Advance width of one character of the sheet's monospace font, in em. */
export const CHAR_EM = 0.6;

/** Widest line (in characters, chords included) and total height (in em) of a parsed sheet. */
export function measureSheet(blocks: Block[], chordsOnly = false): { chars: number; heightEm: number } {
  let chars = 0; let heightEm = 0;
  for (const b of blocks) {
    if (b.type === 'empty') { heightEm += 0.9; continue; }
    if (b.type === 'section') { heightEm += 2.6; continue; }
    const hasChord = b.segments.some((s) => s.chord);
    if (chordsOnly && !hasChord) continue;
    const width = b.segments.reduce((n, s) => n + (chordsOnly ? (s.chord?.length ?? 0) + 1 : Math.max(s.text.length, s.chord ? s.chord.length + 1 : 0)), 0);
    chars = Math.max(chars, width);
    const instrumental = hasChord && b.segments.every((s) => !s.text.trim());
    heightEm += (hasChord && !chordsOnly && !instrumental ? 1.6 : 0) + 1.625 + 0.25;
  }
  return { chars: Math.max(chars, 1), heightEm };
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
