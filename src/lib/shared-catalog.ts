import { artistKey } from './catalog';
import { normalize } from './music-rules';
import { allChords, parseChord } from './chords';

/** A song of the shared CifraShow catalog, as search lists show it. */
export type SharedHit = { id: string; title: string; artist: string; key: string };
/** An artist of the shared catalog that matches a search, with how many songs it has there. */
export type SharedArtist = { name: string; songs: number };

/** Keys that make one catalog entry per song: same title and artist, however they are written. */
export function catalogKeys(title: string, artist: string) {
  const titleKey = normalize(title); const artist_key = artistKey(artist);
  return { title_key: titleKey, artist_key, search_key: `${titleKey} ${artist_key}`.trim() };
}

/** Words of a search, each matched anywhere in title or artist; wildcard characters are dropped. */
export const searchWords = (query: string) => normalize(query).replace(/[%_,()\\]/g, ' ').split(/\s+/).filter((w) => w.length > 0).slice(0, 6);

/** Only sheets with real chords enter the catalog. */
export const hasChords = (content: string) => allChords(content).some((c) => parseChord(c));
