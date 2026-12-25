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

const hundredth = (time: number) => Math.round(time * 100) / 100;

/** Marks a line at a moment of the audio; marks that would contradict it (same line, or out of order) are dropped. */
export function addMark(marks: AudioMark[], line: number, time: number): AudioMark[] {
  const at = Math.max(0, hundredth(time));
  return [...marks.filter((m) => (m.line < line && m.time < at) || (m.line > line && m.time > at)), { line, time: at }].sort((a, b) => a.time - b.time);
}

/** The line being played at this moment: the last one marked at or before it, never ahead of its mark; nothing before the first mark. */
export function lineAtTime(marks: AudioMark[], time: number): number | null {
  let line: number | null = null;
  for (const mark of marks) { if (mark.time <= time) line = mark.line; else break; }
  return line;
}

/**
 * Where marking resumes when the musician opens the marking or moves the audio:
 * the line right after the one playing at that moment, or the first line.
 * While marking, the place only moves with `lineAfter`, never by reading older marks.
 */
export function nextMarkLine(lines: number[], marks: AudioMark[], time: number): number | null {
  const current = lineAtTime(marks, time);
  return (current === null ? lines[0] : lines.find((line) => line > current)) ?? null;
}

/** The line right below this one: each mark moves the marking exactly one line down. Null after the last line. */
export function lineAfter(lines: number[], line: number): number | null {
  return lines.find((other) => other > line) ?? null;
}

/**
 * Undoes the mark just above the marking place (null = past the last line): that line is to be marked again,
 * and the audio goes back to a little before it.
 */
export function undoMark(marks: AudioMark[], place: number | null): { marks: AudioMark[]; line: number | null; seek: number } {
  const last = marks.filter((m) => place === null || m.line < place).sort((a, b) => a.line - b.line).pop();
  if (!last) return { marks, line: place, seek: 0 };
  return { marks: marks.filter((m) => m !== last), line: last.line, seek: Math.max(0, hundredth(last.time - 3)) };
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

/** 83.5 → "1:23,50", the way a mark's time is shown and typed: as exact as it is stored. */
export function formatMarkTime(time: number): string {
  const hundredths = Math.round(Math.max(0, time) * 100);
  const seconds = (hundredths % 6000) / 100;
  return `${Math.floor(hundredths / 6000)}:${seconds < 10 ? '0' : ''}${seconds.toFixed(2).replace('.', ',')}`;
}

/** Reads "1:23,5", "1:23" or plain seconds such as "83.5"; null when it is not a time. */
export function parseMarkTime(text: string): number | null {
  const match = /^(?:(\d{1,3}):)?(\d{1,4}(?:[.,]\d{1,2})?)$/.exec(text.trim());
  if (!match) return null;
  const seconds = Number((match[2] ?? '').replace(',', '.'));
  if (match[1] !== undefined && seconds >= 60) return null;
  return hundredth(Number(match[1] ?? 0) * 60 + seconds);
}
