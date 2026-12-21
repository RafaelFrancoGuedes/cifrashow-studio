import { parseContent, type Block } from './chords';
import { formatChordContent } from './chord-format';

/** The second of the audio at which a sheet line (its block index, the sheet's data-line) starts. */
export type AudioMark = { line: number; time: number };
export const MAX_MARKS = 600;

/** Lines that can be marked: every sung or instrumental line of the sheet. */
export function markableLines(blocks: Block[]): number[] {
  return blocks.flatMap((block, index) => (block.type === 'line' ? [index] : []));
}

/** Keeps only well-formed marks, in the order the song is read: lines and times both grow. */
export function cleanMarks(raw: unknown): AudioMark[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.flatMap((item): AudioMark[] => {
    const { line, time } = (item ?? {}) as { line?: unknown; time?: unknown };
    if (typeof line !== 'number' || typeof time !== 'number') return [];
    return Number.isInteger(line) && line >= 0 && line < 5000 && Number.isFinite(time) && time >= 0 && time < 36000 ? [{ line, time }] : [];
  }).sort((a, b) => a.time - b.time);
  const out: AudioMark[] = [];
  for (const mark of valid) { const last = out[out.length - 1]; if (!last || (mark.line > last.line && mark.time > last.time)) out.push(mark); }
  return out.slice(0, MAX_MARKS);
}

/** Marks a line at a moment of the audio; marks that would contradict it (same line, or out of order) are dropped. */
export function addMark(marks: AudioMark[], line: number, time: number): AudioMark[] {
  const at = Math.max(0, Math.round(time * 10) / 10);
  return [...marks.filter((m) => (m.line < line && m.time < at) || (m.line > line && m.time > at)), { line, time: at }].sort((a, b) => a.time - b.time);
}

/** The line being played at this moment: the last one marked at or before it; nothing before the first mark. */
export function lineAtTime(marks: AudioMark[], time: number): number | null {
  let line: number | null = null;
  for (const mark of marks) { if (mark.time <= time + 0.15) line = mark.line; else break; }
  return line;
}

/** The line the musician marks next: the one right after the line playing now, or the first line. */
export function nextMarkLine(lines: number[], marks: AudioMark[], time: number): number | null {
  const current = lineAtTime(marks, time);
  return (current === null ? lines[0] : lines.find((line) => line > current)) ?? null;
}

/** Removes the latest mark at or before this moment and tells where the audio should go back to. */
export function undoMark(marks: AudioMark[], time: number): { marks: AudioMark[]; seek: number } {
  const done = marks.filter((m) => m.time <= time + 0.15);
  const last = done[done.length - 1];
  if (!last) return { marks, seek: 0 };
  return { marks: marks.filter((m) => m !== last), seek: Math.max(0, (done[done.length - 2]?.time ?? 0) - 1) };
}

/** Marks point at line positions, so they survive an edit only when the sheet keeps the same lines. */
export function sameLineLayout(a: string, b: string): boolean {
  const shape = (text: string) => parseContent(formatChordContent(text)).map((block) => block.type[0]).join('');
  return shape(a) === shape(b);
}
