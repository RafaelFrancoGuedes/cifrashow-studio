import { allChords, chordToken, convertChordsAbove, isChordLine, parseChord } from './chords';

const NAMES = 'intro(?:du[cç][aã]o)?|intr\\.?|verse|pre[- ]?chorus|chorus|bridge|verso|estrofe|primeira parte|segunda parte|parte|pr[eé][- ]?refr[aã]o|refr[aã]o|ponte|solo|final|interl[uú]dio|instrumental|riff|outro|coro';
const PART = new RegExp(`^(${NAMES})(?:\\s+(\\d+))?$`, 'i');
// A part name leading a line in any of the shapes sites use: "[Intro] C G", "(intro) Am", "Intro.: E7", "Intro 2x: C#m", "Solo (Em Am)", "Refrão 2x".
const LABEL = new RegExp(`^\\s*([(\\[{]?)\\s*(${NAMES})(?:\\s+(\\d+)(?!\\d|\\s*x))?\\s*([)\\]}]?)\\.?\\s*(?:[(\\[]?\\s*(\\d+\\s*x|x\\s*\\d+|bis)\\s*[)\\]]?)?\\s*([:=]?)\\s*(.*)$`, 'i');

const KEY_LINE = /^\s*(?:tom|tonalidade|key)\s*:\s*[A-G][#b]?\S{0,6}\s*(?:\(.*\))?\s*$/i;
// Chord dictionaries ("Am = X 0 2 2 1 0") are replaced by the app's own diagrams.
const DIAGRAM = /^\s*[A-G][^\s=]*\s*=\s*[xX\d]{1,2}(?:\s+[xX\d]{1,2}){3,}(?:\s.*)?$/;
const RULE = /^\s*[-=_*~.]{4,}\s*$/;
// What sites and old e-mail archives leave around a sheet: addresses, links, message headers and credits.
const JUNK = /\S+@\S+\.[a-z]{2,}|https?:\/\/|www\.\S/i;
const META = /^\s*[+*-]?\s*(?:composi[cç][aã]o|compositor(?:es)?|autor(?:es)?|banda|artista|int[ée]rprete|[aá]lbum|artist|song|title|band|written by|subject|from|date|newsgroups|organization|message-id|received|sender|return-path|references|reply-to|x-[\w-]+|transcribed by|tabbed by|tab by|chords by|enviad[ao] por|cifrad[ao] por|colabora[cç][aã]o|contribui[cç][aã]o)\s*:/i;
const CAPO = /^\s*(?:capo(?:traste)?|afina[cç][aã]o)\b.{0,40}$/i;
const HEAD_NOTE = /^\s*(?:\(.*\)|".*"|(?:de|por|cantor|grupo)\s*:.*)\s*$/i;

function sectionName(value: string): string {
  const clean = value.trim().replace(/:$/, '').trim();
  const match = PART.exec(clean);
  if (!match) return clean.toUpperCase();
  const name = (match[1] ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const canonical = /^intr/.test(name) ? 'INTRO' : /^(verso|verse|estrofe|primeira parte|segunda parte|parte)/.test(name) ? 'VERSO' : /^pre/.test(name) ? 'PRÉ-REFRÃO' : /^(refrao|coro|chorus)$/.test(name) ? 'REFRÃO' : /^(bridge|ponte)$/.test(name) ? 'PONTE' : name === 'outro' ? 'FINAL' : name === 'interludio' ? 'INTERLÚDIO' : name.toUpperCase();
  return canonical + (match[2] ? ` ${match[2]}` : '');
}

/** The part a line opens, as "## NAME" plus what follows it on the line; null when the line is not a part label. */
function partLabel(line: string): string | null {
  const m = LABEL.exec(line); if (!m) return null;
  const rest = (m[7] ?? '').trim(); const bracketed = !!m[1] && !!m[4];
  if (!m[6] && !bracketed && rest && !isChordLine(rest)) return null;
  if (m[1] && !m[4] && !m[6] && rest && !/^[\])}]/.test(rest)) return null;
  const repeat = m[5] ? `(${m[5].replace(/\s/g, '').toLowerCase()})` : '';
  const tail = [rest.replace(/^[)\]}\s:]+/, ''), repeat].filter(Boolean).join(' ');
  return `## ${sectionName(`${m[2] ?? ''}${m[3] ? ` ${m[3]}` : ''}`)}\n${tail}`;
}

/** Blank what sits above the music: the title and artist the site repeated, the key line's companions and credits. */
function dropHeader(source: string[]): void {
  const zone: number[] = [];
  for (let i = 0; i < source.length && zone.length < 8; i++) {
    const line = source[i] ?? ''; if (!line.trim()) continue;
    if (KEY_LINE.test(line)) { for (const k of zone) source[k] = ''; return; }
    if (/[[\]|]/.test(line) || line.trimStart().startsWith('#') || isChordLine(line) || partLabel(line)) break;
    zone.push(i);
  }
  const top = zone[0]; if (top === undefined) return;
  for (const k of zone) if (HEAD_NOTE.test(source[k] ?? '')) source[k] = '';
  const head = source[top] ?? '';
  if (!head.includes(':') && /\S\s+[-–—]\s+\S/.test(head) && !(source[top + 1] ?? '').trim()) source[top] = '';
}

function cleanLine(raw: string): string {
  // Bracket art drawn beside a repeated passage ("  |  |->2x") keeps only the repeat mark.
  const line = raw.trimEnd().replace(/\s{2,}\|[\s|]*(?:-*>\s*)?(\d+\s*x|bis)?\s*$/i, (_, r?: string) => r ? ` (${r.replace(/\s/g, '').toLowerCase()})` : '');
  const trimmed = line.trim(); if (!trimmed) return '';
  const bare = !line.includes('[');
  // The key and capo are kept with the song, not written in the sheet.
  if (KEY_LINE.test(line) || DIAGRAM.test(line) || RULE.test(line)) return '';
  if (bare && (JUNK.test(line) || META.test(line) || CAPO.test(line))) return '';
  if (trimmed.length > 20 && /^#.*#$/.test(trimmed)) return '';
  // A part name wrapped in decoration: "<----- REFRÃO ----->", "*** Solo ***".
  const core = trimmed.replace(/^[\s\-=<>*~#_.]+|[\s\-=<>*~#_.:]+$/g, '');
  if (core !== trimmed && !trimmed.startsWith('#') && PART.test(core)) return `## ${sectionName(core)}`;
  // Tablature in any shape: a string label or bar followed by dashes, a bare row of dashes and fret numbers, or a line that is mostly filler.
  const solid = line.replace(/\s/g, ''); const filler = (solid.match(/[-~_=]/g) ?? []).length;
  if (filler >= 6 && (filler * 2 >= solid.length || /^\s*(?:[eEBGDAdgba][#b]?)?\s*\|/.test(line) || /^[\s\-\d|hpbxHPBX/\\~()']+$/.test(line))) return '';
  if (bare && /^\|.*\|$/.test(trimmed) && !isChordLine(line)) return '';
  // Tab headers and the site's own tab pagination ("[Tab - Solo]", "Parte 1 de 8") go with the tablature.
  if (/^\s*\[\s*(?:tab|tablatura)\b[^\]]*\]\s*$/i.test(line) || /^\s*parte\s+\d+\s+de\s+\d+\s*$/i.test(line)) return '';
  // String labels are case-sensitive: both E and e are common in guitar tabs.
  if (/^\s*(?:[eBGDAE](?:[#b])?\s*)?[|:]\s*[-\d~hHpPbB\/\\xX().| :]+$/.test(line) && /[-\d]/.test(line)) return '';
  if (/^\s*[eBGDAE](?:[#b])?\s*[-|:][\d\s\-|~hHpPbB\/\\xX().:]+$/.test(line)) return '';
  if (/^\s*(?:```.*|~~~.*|(?:tablatura|tab)(?:\s+\d+)?\s*:?)\s*$/i.test(line)) return '';
  const heading = /^\s*(?:#{1,6}\s+(.+)|\{(?:c|comment|section):\s*(.+?)\})\s*$/i.exec(line);
  if (heading) return `## ${sectionName(heading[1] ?? heading[2] ?? '')}`;
  return partLabel(line) ?? line;
}

/** Shared, idempotent format for imported, edited and cached chord sheets. */
export function formatChordContent(text: string): string {
  const source = text.replace(/\r\n?/g, '\n').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\t/g, '    ').split('\n');
  dropHeader(source);
  const cleaned = source.map(cleanLine).join('\n');
  const lines = convertChordsAbove(cleaned).split('\n');
  const result: string[] = [];
  let section = '';
  for (const written of lines) {
    // Anything in brackets that is not a chord is a note ("[to chorus]"): it is shown as text instead of vanishing.
    const line = written.startsWith('## ') ? written : written.replace(/\[([^\]]+)\]/g, (_, inner: string) => { const chord = chordToken(inner); return chord ? `[${chord}]` : `(${inner})`; });
    if (line.startsWith('## ')) {
      section = line.slice(3);
      if (result.length && result.at(-1) !== '') result.push('');
      result.push(line);
      continue;
    }
    if (!line.trim()) { const last = result.at(-1); if (last && !last.startsWith('## ')) result.push(''); continue; }
    const lyrics = line.replace(/\[([^\]]+)\]/g, (token, chord: string) => parseChord(chord) ? '' : token).replace(/\((?:\d+x|x\d+|bis)\)/gi, '').trim();
    const hasChords = allChords(line).some((chord) => parseChord(chord));
    if (!section || (section === 'INTRO' && lyrics)) {
      section = !lyrics && hasChords ? 'INTRO' : 'VERSO';
      if (result.length && result.at(-1) !== '') result.push('');
      result.push(`## ${section}`);
    }
    result.push(line.trimStart());
  }
  // A part left empty (its tablature was removed) is dropped, so every sheet keeps the same clean outline.
  const tidy: string[] = [];
  result.forEach((line, i) => {
    if (line.startsWith('## ')) {
      const next = result.slice(i + 1).find((l) => l.trim());
      if (!next || next.startsWith('## ')) return;
    }
    if (!line.trim() && (!tidy.at(-1)?.trim())) return;
    tidy.push(line);
  });
  return tidy.join('\n').trim();
}