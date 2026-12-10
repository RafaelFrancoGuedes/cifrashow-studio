import { allChords, convertChordsAbove, isChordLine, parseChord } from './chords';

const PART = /^(intro(?:dução)?|intr\.?|verse|pre[- ]?chorus|chorus|bridge|verso|estrofe|primeira parte|segunda parte|parte(?:\s+\d+)?|pré[- ]?refrão|refrão|ponte|solo|final|interlúdio|outro|coro)(?:\s+(\d+))?$/i;

const KEY_LINE = /^\s*tom\s*:\s*[A-G][#b]?m?\s*$/i;

function sectionName(value: string): string {
  const clean = value.trim().replace(/:$/, '').trim();
  const match = PART.exec(clean);
  if (!match) return clean.toUpperCase();
  const name = (match[1] ?? '').toLowerCase();
  const canonical = /^intr/.test(name) ? 'INTRO' : /^(verso|verse|estrofe|primeira parte|segunda parte|parte)/.test(name) ? 'VERSO' : /^pr[ée]/.test(name) ? 'PRÉ-REFRÃO' : /^(refrão|coro|chorus)$/.test(name) ? 'REFRÃO' : name === 'bridge' ? 'PONTE' : name === 'outro' ? 'FINAL' : name.toUpperCase();
  return canonical + (match[2] ? ` ${match[2]}` : '');
}

/** Shared, idempotent format for imported, edited and cached chord sheets. */
export function formatChordContent(text: string): string {
  const source = text.replace(/\r\n?/g, '\n').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\t/g, '    ').split('\n');
  // A title line the site left on top ("Artista - Música", or a name right above "Tom: G") is not part of the song.
  const top = source.findIndex((l) => l.trim()); const head = source[top] ?? ''; const below = source[top + 1] ?? '';
  if (top >= 0 && !/[[\]|:]/.test(head) && !head.trimStart().startsWith('#') && !isChordLine(head) && !PART.test(head.trim()) && (KEY_LINE.test(below) || (/\S\s+[-–—]\s+\S/.test(head) && !below.trim()))) source[top] = '';
  const cleaned = source.map((raw) => {
    const line = raw.trimEnd();
    // The key is kept with the song, and chord dictionaries ("Am = X 0 2 2 1 0") are replaced by the app's own diagrams.
    if (KEY_LINE.test(line) || /^\s*[-=_*~.]{4,}(?:\s*acordes\s*[-=_*~.]{3,})?\s*$/i.test(line) || /^\s*[A-G][^\s=]*\s*=\s*[xX\d](?:\s*[xX\d])+\s*$/.test(line)) return '';
    // Tablature in any shape: a string label or bar followed by dashes, or a bare row of dashes and fret numbers.
    const dashes = line.split('-').length - 1;
    if (dashes >= 6 && (/^\s*(?:[eEBGDAdgba][#b]?)?\s*\|/.test(line) || /^[\s\-\d|hpbxHPBX/\\~()']+$/.test(line))) return '';
    // Tab headers and the site's own tab pagination ("[Tab - Solo]", "Parte 1 de 8") go with the tablature.
    if (/^\s*\[\s*(?:tab|tablatura)\b[^\]]*\]\s*$/i.test(line) || /^\s*parte\s+\d+\s+de\s+\d+\s*$/i.test(line)) return '';
    // String labels are case-sensitive: both E and e are common in guitar tabs.
    if (/^\s*(?:[eBGDAE](?:[#b])?\s*)?[|:]\s*[-\d~hHpPbB\/\\xX().| :]+$/.test(line) && /[-\d]/.test(line)) return '';
    if (/^\s*[eBGDAE](?:[#b])?\s*[-|:][\d\s\-|~hHpPbB\/\\xX().:]+$/.test(line)) return '';
    if (/^\s*(?:```.*|~~~.*|(?:tablatura|tab)(?:\s+\d+)?\s*:?)\s*$/i.test(line)) return '';
    const heading = /^\s*(?:#{1,6}\s+(.+)|\{(?:c|comment|section):\s*(.+?)\})\s*$/i.exec(line);
    if (heading) return `## ${sectionName(heading[1] ?? heading[2] ?? '')}`;
    const labelled = /^\s*\[([^\]]+)\]\s*:?[ \t]*(.*)$/.exec(line);
    if (labelled && PART.test(labelled[1] ?? '')) return `## ${sectionName(labelled[1] ?? '')}\n${labelled[2] ?? ''}`;
    const plain = /^\s*([^:]+):\s*(.*)$/.exec(line);
    if (plain && PART.test(plain[1] ?? '')) return `## ${sectionName(plain[1] ?? '')}\n${plain[2] ?? ''}`;
    if (PART.test(line.trim())) return `## ${sectionName(line)}`;
    return line;
  }).join('\n');
  const lines = convertChordsAbove(cleaned).split('\n');
  const result: string[] = [];
  let section = '';
  for (const line of lines) {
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