import { allChords, convertChordsAbove, parseChord } from './chords';

const PART = /^(intro(?:dução)?|verso|estrofe|primeira parte|segunda parte|parte(?:\s+\d+)?|pré[- ]?refrão|refrão|ponte|solo|final|interlúdio|outro|coro)(?:\s+(\d+))?$/i;

function sectionName(value: string): string {
  const clean = value.trim().replace(/:$/, '').trim();
  const match = PART.exec(clean);
  if (!match) return clean.toUpperCase();
  const name = (match[1] ?? '').toLowerCase();
  const canonical = /intro/.test(name) ? 'INTRO' : /^(verso|estrofe|primeira parte|segunda parte|parte)/.test(name) ? 'VERSO' : /pré/.test(name) ? 'PRÉ-REFRÃO' : /^(refrão|coro)$/.test(name) ? 'REFRÃO' : name === 'outro' ? 'FINAL' : name.toUpperCase();
  return canonical + (match[2] ? ` ${match[2]}` : '');
}

/** Shared, idempotent format for imported, edited and cached chord sheets. */
export function formatChordContent(text: string): string {
  const cleaned = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n').map((raw) => {
    const line = raw.trimEnd();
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
    const lyrics = line.replace(/\[([^\]]+)\]/g, (token, chord: string) => parseChord(chord) ? '' : token).trim();
    const hasChords = allChords(line).some((chord) => parseChord(chord));
    if (!section || (section === 'INTRO' && lyrics)) {
      section = !lyrics && hasChords ? 'INTRO' : 'VERSO';
      if (result.length && result.at(-1) !== '') result.push('');
      result.push(`## ${section}`);
    }
    result.push(line.trimStart());
  }
  return result.join('\n').trim();
}