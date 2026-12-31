export const SHARED_AUDIO_LIMIT = 8 * 1024 * 1024;
export const LOCAL_AUDIO_LIMIT = 40 * 1024 * 1024;
export const AUDIO_ACCEPT = '.mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/ogg';

export type AudioLink =
  | { kind: 'youtube'; url: string; videoId: string }
  | { kind: 'direct'; url: string };

/** Accepts only public HTTPS YouTube pages or direct links to a supported audio file. */
export function parseAudioLink(raw: string): AudioLink | null {
  const value = raw.trim();
  if (!value || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let videoId = '';
    if (host === 'youtu.be') videoId = url.pathname.split('/').filter(Boolean)[0] ?? '';
    else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      videoId = url.searchParams.get('v') ?? '';
      if (!videoId) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live'].includes(parts[0] ?? '')) videoId = parts[1] ?? '';
      }
    }
    if (videoId) return /^[\w-]{6,20}$/.test(videoId) ? { kind: 'youtube', url: value, videoId } : null;
    if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'youtu.be'].includes(host)) return null;
    return /\.(mp3|m4a|wav|ogg)$/i.test(url.pathname) ? { kind: 'direct', url: value } : null;
  } catch {
    return null;
  }
}

export type AudioFileLike = { name: string; size: number; type: string };
const EXTENSIONS = /\.(mp3|m4a|wav|ogg)$/i;
const MIME_TYPES = new Set(['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg']);

/** Files are checked again by Storage; this gives the musician an immediate, clear answer. */
export function audioFileProblem(file: AudioFileLike, limit: number): string | null {
  if (!EXTENSIONS.test(file.name) || (file.type && !MIME_TYPES.has(file.type))) return 'Use um arquivo MP3, M4A, WAV ou OGG.';
  if (file.size <= 0) return 'Este arquivo de áudio está vazio.';
  if (file.size > limit) return `O arquivo deve ter até ${Math.round(limit / 1024 / 1024)} MB.`;
  return null;
}

export function audioExtension(name: string): string {
  return name.match(EXTENSIONS)?.[1]?.toLowerCase() ?? 'mp3';
}

export function audioMime(file: AudioFileLike): string {
  if (MIME_TYPES.has(file.type)) return file.type;
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' }[audioExtension(file.name)] ?? 'audio/mpeg';
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function formatAudioSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function hasAudioSupport(song: { audioUrl?: string; audioPath?: string; localAudioName?: string }): boolean {
  return !!(song.audioUrl || song.audioPath || song.localAudioName);
}

/** Anything the play button can start: support audio or a personal VS. */
export function hasPlayableAudio(song: { audioUrl?: string; audioPath?: string; localAudioName?: string; vsId?: string }): boolean {
  return hasAudioSupport(song) || !!song.vsId;
}

const AUDIO_KEYS = ['audioUrl', 'audioPath', 'audioName', 'audioSize', 'localAudioName', 'localAudioSize'] as const;
/** The audio files attached to a song: the community playback and the personal file kept on this device. */
export type AudioFilesInfo = { audioPath?: string; audioName?: string; audioSize?: number; localAudioName?: string; localAudioSize?: number };

/** Copy of a song without any audio field, so a removed audio really leaves the saved song. */
export function withoutAudio<T extends object>(song: T): T {
  const copy = { ...song } as Record<string, unknown>;
  for (const key of AUDIO_KEYS) delete copy[key];
  return copy as T;
}

export function audioFilesOf(song: AudioFilesInfo): AudioFilesInfo {
  return {
    ...(song.audioPath ? { audioPath: song.audioPath } : {}), ...(song.audioName ? { audioName: song.audioName } : {}), ...(song.audioSize ? { audioSize: song.audioSize } : {}),
    ...(song.localAudioName ? { localAudioName: song.localAudioName } : {}), ...(song.localAudioSize ? { localAudioSize: song.localAudioSize } : {}),
  };
}
