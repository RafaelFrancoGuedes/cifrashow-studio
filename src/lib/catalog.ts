import { normalize } from './music-rules';

/** Music styles mapped to the listing pages of the chord sites we read. */
export const GENRES = [
  { id: 'sertanejo', label: 'Sertanejo', club: 'sertanejo', cifras: 'sertanejo' },
  { id: 'samba', label: 'Samba', club: 'samba', cifras: 'samba-e-pagode' },
  { id: 'pagode', label: 'Pagode', club: 'pagode', cifras: 'samba-e-pagode' },
  { id: 'mpb', label: 'MPB', club: 'mpb', cifras: 'mpb' },
  { id: 'gospel', label: 'Gospel', club: 'gospelreligioso', cifras: 'gospel' },
  { id: 'rock', label: 'Rock', club: 'rock', cifras: 'rockn-roll' },
  { id: 'forro', label: 'Forró', club: 'forro', cifras: 'forro' },
  { id: 'bossa-nova', label: 'Bossa Nova', club: 'bossa-nova', cifras: 'bossa-nova' },
  { id: 'pop', label: 'Pop', club: 'pop', cifras: 'pop-music' },
  { id: 'piseiro', label: 'Piseiro', club: 'piseiro', cifras: 'pisadinha' },
  { id: 'axe', label: 'Axé', club: 'axe', cifras: 'axe-music' },
  { id: 'reggae', label: 'Reggae', club: 'reggae', cifras: 'reggae' },
  { id: 'romantico', label: 'Romântico', club: 'romantico', cifras: 'romantica' },
  { id: 'jovem-guarda', label: 'Jovem Guarda', club: 'jovem-guarda', cifras: 'jovem-guarda' },
  { id: 'brega', label: 'Brega', club: 'brega', cifras: 'brega' },
  { id: 'arrocha', label: 'Arrocha', club: 'arrocha', cifras: 'arrocha' },
] as const;
export type Genre = (typeof GENRES)[number];
export function findGenre(text: string): Genre | undefined {
  const n = normalize(text).replace(/[^a-z0-9]+/g, '-');
  return GENRES.find((g) => g.id === n || normalize(g.label).replace(/\s+/g, '-') === n);
}

export const slugify = (s: string) => normalize(s).replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const unslug = (s: string) => s.split('-').filter(Boolean).map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ');
export const SITE_NAMES: Record<string, string> = { 'www.cifraclub.com.br': 'Cifra Club', 'www.cifras.com.br': 'Cifras', 'www.letras.mus.br': 'Letras', 'www.ultimate-guitar.com': 'Ultimate Guitar', 'tabs.ultimate-guitar.com': 'Ultimate Guitar' };
export const siteName = (url: string) => { try { const h = new URL(url).hostname; return SITE_NAMES[h] ?? h.replace(/^www\./, ''); } catch { return url; } };
/** Sites whose song pages we know how to read well, best first. */
const TRUSTED = ['www.cifraclub.com.br', 'www.cifras.com.br'];
export const siteRank = (url: string) => { try { const i = TRUSTED.indexOf(new URL(url).hostname); return i < 0 ? TRUSTED.length : i; } catch { return TRUSTED.length; } };

const CLUB_RESERVED = new Set(['estilos', 'explorar', 'academy', 'blog', 'letra', 'enviar', 'assine', 'ajuda', 'videos', 'novidades', 'afinador', 'metronomo', 'dicionario-de-acordes', 'pedir-videoaula', 'contribuir', 'top', 'mais-acessadas', 'listas']);
const CIFRAS_RESERVED = new Set(['cifra', 'cifras', 'genero', 'generos', 'album', 'albuns', 'contribuir', 'cifras-premium', 'afinador', 'metronomo', 'dicionario', 'novidades', 'mais-acessadas', 'anuncie', 'canal', 'tablatura', 'tablaturas', 'tablatura-baixo', 'teclado', 'ukulele', 'cavaquinho', 'cifra-viola', 'cifra-flauta', 'escalas-guitarra', 'letra', 'perfil']);

export type CatalogSong = { title: string; artist: string; sources: string[]; rank: number; catalogId?: string };
export type CatalogArtist = { name: string; url: string };
type Link = { parts: string[]; url: URL };

/** Markdown links with their visible text split into clean pieces (images, counters and menu words removed). */
export function markdownLinks(markdown: string): Link[] {
  const out: Link[] = [];
  const re = /\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const m of markdown.matchAll(re)) {
    let url: URL; try { url = new URL(m[2] ?? ''); } catch { continue; }
    url.hash = '';
    const parts = (m[1] ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, '\n').replace(/\\+/g, '\n').replace(/\*\*/g, '').replace(/&amp;/g, '&')
      .split('\n').map((p) => p.trim()).filter((p) => p && !/^\d+$/.test(p) && !/^op[cç][oõ]es$/i.test(p) && !/^[\d.,]+\s*[A-G][#b]?m?$/.test(p));
    out.push({ parts, url });
  }
  return out;
}
const segs = (u: URL) => u.pathname.split('/').filter(Boolean);
const clean = (u: URL) => `${u.origin}${u.pathname.replace(/\/?$/, u.hostname === 'www.cifraclub.com.br' ? '/' : '')}`;

/** The artist slug of a chord-site URL (artist page or song page), when the URL belongs to a known site. */
export function artistSlugFromUrl(raw: string): string | null {
  let u: URL; try { u = new URL(raw); } catch { return null; }
  const s = segs(u);
  if (u.hostname === 'www.cifras.com.br') { if (s[0] === 'cifra' && s[1]) return s[1]; return s.length === 1 && s[0] && !CIFRAS_RESERVED.has(s[0]) ? s[0] : null; }
  if (u.hostname === 'www.cifraclub.com.br') return s[0] && !CLUB_RESERVED.has(s[0]) && !s[0].includes('.') ? s[0] : null;
  return null;
}
/** Is this URL a single song's chord page on a known site? */
export function isSongUrl(raw: string): boolean {
  let u: URL; try { u = new URL(raw); } catch { return false; }
  const s = segs(u);
  if (u.hostname === 'www.cifras.com.br') return s.length === 3 && s[0] === 'cifra';
  if (u.hostname === 'www.cifraclub.com.br') return s.length === 2 && !CLUB_RESERVED.has(s[0] ?? '') && !(s[1] ?? '').includes('.');
  return true;
}

/** Every song listed on an artist page, in the page's order (most played first). */
export function artistSongsFromMarkdown(markdown: string, pageUrl: string, artist: string): CatalogSong[] {
  const page = new URL(pageUrl); const slug = artistSlugFromUrl(pageUrl);
  if (!slug) return [];
  const seen = new Map<string, CatalogSong>();
  for (const { parts, url } of markdownLinks(markdown)) {
    if (url.hostname !== page.hostname) continue;
    const s = segs(url);
    const ok = page.hostname === 'www.cifras.com.br' ? s.length === 3 && s[0] === 'cifra' && s[1] === slug : s.length === 2 && s[0] === slug && !(s[1] ?? '').includes('.');
    if (!ok) continue;
    const href = clean(url); if (seen.has(href)) continue;
    seen.set(href, { title: parts[0] ?? unslug(s.at(-1) ?? ''), artist, sources: [href], rank: seen.size + 1 });
  }
  return [...seen.values()];
}
/** The page's main heading, used as the artist or style name. */
export const pageHeading = (markdown: string) => /^#\s+(.+)$/m.exec(markdown)?.[1]?.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim() ?? '';

/** Songs in a style page's ranking (title and artist on each item). */
export function styleSongsFromMarkdown(markdown: string): CatalogSong[] {
  const seen = new Map<string, CatalogSong>();
  for (const { parts, url } of markdownLinks(markdown)) {
    if (url.hostname !== 'www.cifraclub.com.br' || !isSongUrl(url.href) || parts.length < 2) continue;
    const href = clean(url); if (seen.has(href)) continue;
    seen.set(href, { title: parts[0] ?? '', artist: parts[1] ?? unslug(segs(url)[0] ?? ''), sources: [href], rank: seen.size + 1 });
  }
  return [...seen.values()];
}
/** Artists linked from a style page, in the page's order (top artists first). */
export function styleArtistsFromMarkdown(markdown: string): CatalogArtist[] {
  const seen = new Map<string, CatalogArtist>();
  for (const { parts, url } of markdownLinks(markdown)) {
    const s = segs(url);
    const isArtist = (url.hostname === 'www.cifras.com.br' && s.length === 1 && !CIFRAS_RESERVED.has(s[0] ?? '')) || (url.hostname === 'www.cifraclub.com.br' && s.length === 1 && !CLUB_RESERVED.has(s[0] ?? '') && !(s[0] ?? '').includes('.'));
    const name = parts.at(-1);
    if (!isArtist || !name || name.length > 80) continue;
    const key = artistKey(name); if (seen.has(key)) continue;
    seen.set(key, { name, url: clean(url) });
  }
  return [...seen.values()];
}

export const artistKey = (name: string) => normalize(name).replace(/\s*&\s*/g, ' e ').replace(/\s+/g, ' ');

/** Is the typed text this artist's name? Connectives and punctuation don't count ("jorge mateus" = "Jorge & Mateus"). */
export function sameArtist(query: string, name: string) {
  const key = (s: string) => artistKey(s).split(/[^a-z0-9]+/).filter((w) => w && w !== 'e').join('');
  const q = key(query);
  return q.length >= 2 && q === key(name);
}

/** Joins lists from several sites: the same song becomes one entry with every source, best site first. */
export function mergeSongs(lists: CatalogSong[][]): CatalogSong[] {
  const byKey = new Map<string, CatalogSong>();
  for (const list of lists) for (const song of list) {
    const key = `${normalize(song.title)}|${artistKey(song.artist)}`;
    const old = byKey.get(key);
    if (!old) { byKey.set(key, { ...song, sources: [...song.sources] }); continue; }
    old.rank = Math.min(old.rank, song.rank);
    old.sources = [...new Set([...old.sources, ...song.sources])].sort((a, b) => siteRank(a) - siteRank(b));
  }
  return [...byKey.values()].sort((a, b) => a.rank - b.rank);
}

/** "Boate Azul - Bruno & Marrone - Cifra Club" / "EVIDÊNCIAS CHORDS by X @ Ultimate-Guitar.Com" → title and artist. */
export function splitPageTitle(raw: string): { title: string; artist: string } {
  let base = (raw.split('|')[0] ?? '').replace(/\s+@\s+.*$/, '').replace(/\s+[-–—]\s+(cifra club|cifras?(\.com\.br)?|letras\.mus\.br|ultimate guitar.*|cifra e ritmos.*|cifra simplificada.*)\s*$/i, '').trim();
  const by = /^(.*?)\s+(?:ukulele\s+)?(?:chords|tabs|chords\s*&\s*tabs|cifra|cifras|acordes)\s+(?:by|de|por)\s+(.+)$/i.exec(base);
  if (by) return { title: titleCase(by[1] ?? ''), artist: (by[2] ?? '').trim() };
  base = base.replace(/\s*\((cifra|cifras|chords|acordes)[^)]*\)\s*$/i, '').replace(/^(cifra|cifras)\s+(da música\s+|de\s+|do\s+|da\s+)?/i, '').replace(/\s+(cifras?\s+e\s+tablaturas|cifras?|chords|acordes)$/i, '').trim();
  const [title = '', ...rest] = base.split(/\s+[-–—]\s+/);
  return { title: titleCase(title.replace(/^["“]|["”]$/g, '').trim()), artist: rest.join(' - ').replace(/\s+(cifras?|chords|acordes)$/i, '').trim() };
}
/** "EVIDÊNCIAS" → "Evidências"; mixed-case titles are kept as written. */
const titleCase = (s: string) => s === s.toUpperCase() && /[A-ZÀ-Ú]{3}/.test(s) ? s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;

const NOT_CHORDS = /(^|\.)(youtube\.com|youtu\.be|scribd\.com|instagram\.com|facebook\.com|tiktok\.com|spotify\.com|deezer\.com|music\.apple\.com|wikipedia\.org|letras\.mus\.br|letras\.com|vagalume\.com\.br|revista\.cifras\.com\.br|pinterest\.com)$/;
/** Pages that never hold a usable chord sheet (videos, lyrics-only sites, news). */
export const isChordSite = (url: string) => { try { return !NOT_CHORDS.test(new URL(url).hostname); } catch { return false; } };
/** Does a found title/artist actually match what the user typed? At least half of the query words must appear. */
export function matchesQuery(query: string, text: string) {
  const words = normalize(query).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (!words.length) return true;
  const hay = normalize(text);
  return words.filter((w) => hay.includes(w)).length >= Math.ceil(words.length / 2);
}
