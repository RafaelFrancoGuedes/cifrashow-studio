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

/**
 * Gives a moment to every line: the lines between two marks share the time between them evenly,
 * so marking only where each part starts already makes the whole sheet follow the audio.
 */
export function fillMarks(lines: number[], marks: AudioMark[]): AudioMark[] {
  const out: AudioMark[] = [];
  marks.forEach((mark, index) => {
    out.push(mark);
    const next = marks[index + 1];
    if (!next) return;
    const between = lines.filter((line) => line > mark.line && line < next.line);
    between.forEach((line, n) => out.push({ line, time: mark.time + ((next.time - mark.time) * (n + 1)) / (between.length + 1) }));
  });
  return out;
}

const hundredth = (time: number) => Math.round(time * 100) / 100;

/** Types the exact second of a line. Null when it would not stay between the line above and the line below. */
export function editMark(marks: AudioMark[], line: number, time: number): AudioMark[] | null {
  const at = hundredth(time);
  if (!Number.isFinite(at) || at < 0 || at >= 36000) return null;
  const others = marks.filter((m) => m.line !== line);
  if (others.some((m) => (m.line < line && m.time >= at) || (m.line > line && m.time <= at))) return null;
  return [...others, { line, time: at }].sort((a, b) => a.time - b.time);
}

export function removeMark(marks: AudioMark[], line: number): AudioMark[] {
  return marks.filter((m) => m.line !== line);
}

/** Moves the whole synchronization earlier or later; it stops when the first mark reaches the start of the audio. */
export function shiftMarks(marks: AudioMark[], seconds: number): AudioMark[] {
  const first = marks[0];
  if (!first) return marks;
  const delta = Math.max(seconds, -first.time);
  return marks.map((m) => ({ line: m.line, time: hundredth(m.time + delta) }));
}

/** 83.5 → "1:23,5", the way a mark's time is shown and typed. */
export function formatMarkTime(time: number): string {
  const tenths = Math.round(Math.max(0, time) * 10);
  const seconds = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${seconds < 10 ? '0' : ''}${seconds.toFixed(1).replace('.', ',')}`;
}

/** Reads "1:23,5", "1:23" or plain seconds such as "83.5"; null when it is not a time. */
export function parseMarkTime(text: string): number | null {
  const match = /^(?:(\d{1,3}):)?(\d{1,4}(?:[.,]\d{1,2})?)$/.exec(text.trim());
  if (!match) return null;
  const seconds = Number((match[2] ?? '').replace(',', '.'));
  if (match[1] !== undefined && seconds >= 60) return null;
  return hundredth(Number(match[1] ?? 0) * 60 + seconds);
}
