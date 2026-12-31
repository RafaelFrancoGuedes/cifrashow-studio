import { hasAudioSupport } from './audio-support';
import { pickSource, type AudioSource } from './vs';
import type { SongVsWithStems } from './vs-client';

export type SourceSong = {
  id: string;
  vsId?: string;
  audioSource?: AudioSource;
  audioUrl?: string;
  audioPath?: string;
  localAudioName?: string;
};

export type OpenSourceDeps<S extends SourceSong> = {
  /** Opens the personal/community file or the link (the pre-VS path). */
  openPlain: (song: S) => void;
  /** Opens the multitrack VS; resolves false when it could not start. */
  openVs: (song: S, found: SongVsWithStems) => Promise<boolean>;
  listVs: (songId: string) => Promise<SongVsWithStems[]>;
  offlineVs: (vsId: string) => Promise<SongVsWithStems | null>;
  /** The VS was the chosen source but failed; plain audio took over. */
  onFallback?: (song: S) => void;
};

export type OpenSourceOutcome = 'vs' | 'plain' | 'fallback' | 'none';

/**
 * The one play route of a song: the saved choice when it still exists,
 * otherwise the personal VS first, then a file, then the link
 * (`pickSource`). A VS that cannot be found or started never leaves a
 * dead player: with plain audio available it falls back to it, and the
 * offline copy is tried whenever the online list fails (no network or
 * no confirmed session on stage).
 */
export async function openChosenSource<S extends SourceSong>(song: S, deps: OpenSourceDeps<S>): Promise<OpenSourceOutcome> {
  const source = pickSource(song);
  if (source !== 'vs' || !song.vsId) {
    if (source === null) return 'none';
    deps.openPlain(song);
    return 'plain';
  }
  let found: SongVsWithStems | null = null;
  try {
    found = (await deps.listVs(song.id)).find((item) => item.vs.id === song.vsId && item.stems.length > 0) ?? null;
  } catch {
    found = null;
  }
  if (!found) found = await deps.offlineVs(song.vsId).catch(() => null);
  if (found && found.stems.length > 0 && (await deps.openVs(song, found))) return 'vs';
  if (hasAudioSupport(song)) {
    deps.onFallback?.(song);
    deps.openPlain(song);
    return 'fallback';
  }
  return 'none';
}
