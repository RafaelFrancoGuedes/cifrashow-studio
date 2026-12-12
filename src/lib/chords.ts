export const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export function noteIndex(n: string): number {
  const i = SHARPS.indexOf(n);
  return i >= 0 ? i : FLATS.indexOf(n);
}

export type ParsedChord = { root: string; quality: string; bass?: string };
// Brazilian sheets write added notes after a slash ("D7/9", "Bm7/5-", "E4/7"); only a slash before a note name is a bass.
const CHORD_RE = /^([A-G])([#b]?)([^/\s]*(?:\/[b#+-]?\d[^/\s]*)*)(?:\/([A-G][#b]?))?$/;
const QUALITY_OK = /^(m|M|maj|min|dim|aug|sus|add|º|°|\+|-|\d|\(|\)|b|#|\/|,|7M|M7)*$/;
const HALF_DIM = /m7b5|m7\/b5|m7\(b5\)|ø|m7\/5[-b]|m7\(5-\)|m5-\/7/;

export function parseChord(s: string): ParsedChord | null {
  const m = CHORD_RE.exec(s.trim());
  if (!m) return null;
  const quality = m[3] ?? "";
  if (!QUALITY_OK.test(quality)) return null;
  const r: ParsedChord = { root: (m[1] ?? "") + (m[2] ?? ""), quality };
  if (m[4]) r.bass = m[4];
  return r;
}

export function transposeNote(n: string, steps: number, flats: boolean): string {
  const i = noteIndex(n);
  if (i < 0) return n;
  const j = (((i + steps) % 12) + 12) % 12;
  return (flats ? FLATS : SHARPS)[j] ?? n;
}

export function transposeChord(s: string, steps: number, flats = false): string {
  const p = parseChord(s);
  if (!p) return s;
  const root = transposeNote(p.root, steps, flats);
  const bass = p.bass ? "/" + transposeNote(p.bass, steps, flats) : "";
  return root + p.quality + bass;
}

export type SimplifyLevel = "original" | "simplificada" | "iniciante";

export function isMinor(q: string) {
  return /^(m(?!aj)|min|-)/.test(q);
}

export function simplifyChord(s: string, level: SimplifyLevel): string {
  if (level === "original") return s;
  const p = parseChord(s);
  if (!p) return s;
  if (level === "simplificada") {
    if (/dim|º|°/.test(p.quality)) return p.root + "dim";
    return p.root + (isMinor(p.quality) ? "m" : "");
  }
  return p.root + (isMinor(p.quality) || /dim|º|°/.test(p.quality) ? "m" : "");
}

export function chordIntervals(q: string): number[] {
  const minor = isMinor(q);
  let base: number[] = minor ? [0, 3, 7] : [0, 4, 7];
  if (/dim|º|°/.test(q)) base = [0, 3, 6];
  if (/aug|\+/.test(q)) base = [0, 4, 8];
  if (/sus4|sus(?!2)/.test(q)) base = [0, 5, 7];
  if (/sus2/.test(q)) base = [0, 2, 7];
  if (HALF_DIM.test(q)) base = [0, 3, 6, 10];
  else if (/maj7|7M|M7/.test(q)) base.push(11);
  else if (/7|9|11|13/.test(q) && !/add/.test(q)) base.push(/dim|º|°/.test(q) ? 9 : 10);
  if (/6/.test(q) && !/b6/.test(q)) base.push(9);
  if (/9/.test(q)) base.push(14);
  if (/11/.test(q)) base.push(17);
  if (/13/.test(q)) base.push(21);
  return [...new Set(base)];
}

export function chordNotes(s: string, flats = false): string[] {
  const p = parseChord(s);
  if (!p) return [];
  const r = noteIndex(p.root);
  const notes = chordIntervals(p.quality).map((i) => (flats ? FLATS : SHARPS)[(r + i) % 12] ?? "");
  if (p.bass && !notes.includes(p.bass)) notes.unshift(p.bass);
  return notes;
}

/* ---------- conteúdo ---------- */
export type Segment = { chord?: string; text: string };
export type Block =
  | { type: "section"; name: string }
  | { type: "line"; segments: Segment[] }
  | { type: "empty" };

export function parseContent(text: string): Block[] {
  return text.split(/\r?\n/).map((raw): Block => {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) return { type: "empty" };
    const sec = /^\s*(?:##\s*|\{(?:c|comment|section):\s*)(.+?)\}?\s*$/i.exec(line);
    if (sec) return { type: "section", name: (sec[1] ?? "").toUpperCase() };
    const segments: Segment[] = [];
    const re = /\[([^\]]+)\]/g;
    let last = 0;
    let pending: string | undefined;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const t = line.slice(last, m.index);
      if (t || pending !== undefined) segments.push(pending !== undefined ? { chord: pending, text: t } : { text: t });
      pending = m[1];
      last = m.index + m[0].length;
    }
    const rest = line.slice(last);
    segments.push(pending !== undefined ? { chord: pending, text: rest } : { text: rest });
    return { type: "line", segments: segments.filter((s) => s.chord !== undefined || s.text) };
  });
}

export function mapChords(text: string, fn: (c: string) => string): string {
  return text.replace(/\[([^\]]+)\]/g, (_, c: string) => `[${fn(c)}]`);
}

/** A chord as written on a chord line: "(F7)", "(A", "G)", "Bbo" or "C," give the chord itself; anything else gives null. */
export function chordToken(raw: string): string | null {
  const count = (s: string, c: string) => s.split(c).length - 1;
  let t = raw.replace(/^\|+/, "").replace(/[|,;.:*]+$/, "");
  if (t.startsWith("(")) { t = t.slice(1); if (t.endsWith(")") && count(t, ")") > count(t, "(")) t = t.slice(0, -1); }
  else if (count(t, ")") > count(t, "(")) t = t.replace(/\)$/, "");
  t = t.replace(/^([A-G][#b]?)o(?=\d|\/|$)/, "$1°");
  return t && parseChord(t) ? t : null;
}
const REPEAT = /^\(?(?:\d+\s*x|x\s*\d+|bis)\)?$/i;
const MARK = /^(?:[|\-/%()>.,:;*~–—{}]+|\d+|N\.?C\.?)$/i;
type LineToken = { col: number; chord: string } | { col: number; repeat: string };
/** The chords and repeat marks ("2x", "bis") of a line holding nothing else but bars and separators; null for any other line. */
function chordLineTokens(line: string): LineToken[] | null {
  const out: LineToken[] = [];
  for (const m of line.replace(/\^/g, ' ').matchAll(/\S+/g)) {
    const chord = chordToken(m[0]);
    if (chord) out.push({ col: m.index, chord });
    else if (REPEAT.test(m[0])) out.push({ col: m.index, repeat: m[0].replace(/[()\s]/g, "").toLowerCase() });
    else if (!MARK.test(m[0])) return null;
  }
  return out.some((t) => "chord" in t) ? out : null;
}
export function isChordLine(line: string): boolean {
  return chordLineTokens(line) !== null;
}

const SECTION_WORDS = /^\s*\[?(intro|introdução|verso|estrofe|parte \d|pré[- ]?refrão|refrão|ponte|solo|final|interlúdio|outro|coro)\s*\d*\]?:?\s*$/i;

/** Converte "acordes na linha de cima" para o formato interno com colchetes. */
export function convertChordsAbove(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const sec = SECTION_WORDS.exec(line);
    if (sec) { out.push("## " + (sec[1] ?? "").toUpperCase()); continue; }
    const tokens = /\[/.test(line) ? null : chordLineTokens(line);
    if (tokens) {
      const next = lines[i + 1];
      const positions = tokens.flatMap((t) => "chord" in t ? [t] : []);
      const repeats = tokens.flatMap((t) => "repeat" in t ? [` (${t.repeat})`] : []).join("");
      if (next !== undefined && next.trim() && !next.startsWith("## ") && !isChordLine(next) && !SECTION_WORDS.test(next)) {
        let lyric = next.padEnd(Math.max(next.length, (positions.at(-1)?.col ?? 0) + 1));
        for (const p of [...positions].reverse()) lyric = lyric.slice(0, p.col) + `[${p.chord}]` + lyric.slice(p.col);
        out.push(lyric.replace(/\s+$/, "") + repeats);
        i++;
      } else {
        out.push(positions.map((p) => `[${p.chord}]`).join(" ") + repeats);
      }
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

export function allChords(text: string): string[] {
  return [...text.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1] ?? "");
}

export function detectKey(text: string): string {
  const c = allChords(text).find((x) => parseChord(x));
  if (!c) return "C";
  const p = parseChord(c)!;
  return p.root + (isMinor(p.quality) ? "m" : "");
}

/* ---------- violão ---------- */
export type Shape = { frets: (number | null)[]; barre?: number; label: string };
const OPEN: Record<string, (number | null)[]> = {
  C: [null, 3, 2, 0, 1, 0], D: [null, null, 0, 2, 3, 2], E: [0, 2, 2, 1, 0, 0], G: [3, 2, 0, 0, 0, 3], A: [null, 0, 2, 2, 2, 0],
  Am: [null, 0, 2, 2, 1, 0], Em: [0, 2, 2, 0, 0, 0], Dm: [null, null, 0, 2, 3, 1],
  A7: [null, 0, 2, 0, 2, 0], E7: [0, 2, 0, 1, 0, 0], D7: [null, null, 0, 2, 1, 2], G7: [3, 2, 0, 0, 0, 1], C7: [null, 3, 2, 3, 1, 0], B7: [null, 2, 1, 2, 0, 2],
  Am7: [null, 0, 2, 0, 1, 0], Em7: [0, 2, 0, 0, 0, 0], Dm7: [null, null, 0, 2, 1, 1], Cmaj7: [null, 3, 2, 0, 0, 0], Fmaj7: [null, null, 3, 2, 1, 0],
  Asus4: [null, 0, 2, 2, 3, 0], Dsus4: [null, null, 0, 2, 3, 3], Asus2: [null, 0, 2, 2, 0, 0], Dsus2: [null, null, 0, 2, 3, 0], Esus4: [0, 2, 2, 2, 0, 0],
};
type Kind = "maj" | "m" | "7" | "m7" | "maj7" | "sus4" | "sus2" | "dim" | "m7b5";
const E_SHAPE: Partial<Record<Kind, (number | null)[]>> = {
  maj: [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], "7": [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], maj7: [0, null, 1, 1, 0, null], sus4: [0, 2, 2, 2, 0, 0],
};
const A_SHAPE: Partial<Record<Kind, (number | null)[]>> = {
  maj: [null, 0, 2, 2, 2, 0], m: [null, 0, 2, 2, 1, 0], "7": [null, 0, 2, 0, 2, 0], m7: [null, 0, 2, 0, 1, 0], maj7: [null, 0, 2, 1, 2, 0],
  sus4: [null, 0, 2, 2, 3, 0], sus2: [null, 0, 2, 2, 0, 0], dim: [null, 0, 1, 2, 1, null], m7b5: [null, 0, 1, 0, 1, null],
};
function kindOf(q: string): Kind {
  if (HALF_DIM.test(q)) return "m7b5";
  if (/dim|º|°/.test(q)) return "dim";
  if (/sus2/.test(q)) return "sus2";
  if (/sus/.test(q)) return "sus4";
  if (/maj7|7M|M7/.test(q)) return "maj7";
  const minor = isMinor(q);
  if (/7|9|11|13/.test(q)) return minor ? "m7" : "7";
  return minor ? "m" : "maj";
}
const KIND_SUFFIX: Record<Kind, string> = { maj: "", m: "m", "7": "7", m7: "m7", maj7: "maj7", sus4: "sus4", sus2: "sus2", dim: "dim", m7b5: "m7b5" };

export function guitarShapes(chord: string): Shape[] {
  const p = parseChord(chord);
  if (!p) return [];
  const kind = kindOf(p.quality);
  const r = noteIndex(p.root);
  const shapes: Shape[] = [];
  const openKey = Object.keys(OPEN).find((k) => {
    const pk = parseChord(k)!;
    return noteIndex(pk.root) === r && KIND_SUFFIX[kindOf(pk.quality)] === KIND_SUFFIX[kind];
  });
  if (openKey) shapes.push({ frets: OPEN[openKey]!, label: "Posição aberta" });
  const build = (tpl: (number | null)[] | undefined, base: number, label: string) => {
    if (!tpl) return;
    let off = (((r - base) % 12) + 12) % 12;
    if (off === 0 && openKey) off = 12;
    if (off > 12) return;
    shapes.push({ frets: tpl.map((f) => (f === null ? null : f + off)), barre: off > 0 ? off : undefined, label: `Pestana casa ${off}` } as Shape);
  };
  build(E_SHAPE[kind], 4, "E");
  build(A_SHAPE[kind], 9, "A");
  const seen = new Set<string>();
  return shapes.filter((s) => { const k = s.frets.join(","); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
}

export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64]; // MIDI E2..E4
