import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, LoaderCircle, Music2, Pause, Play, RotateCcw, X } from 'lucide-react';
import { Button } from './ui/button';
import { resolveAudioFile } from '@/lib/audio-files';
import { formatAudioTime, hasAudioSupport, parseAudioLink } from '@/lib/audio-support';
import type { Song } from '@/lib/store';
import { cn } from '@/lib/utils';

type Media = {
  song: Song;
  kind: 'file' | 'youtube' | 'direct';
  src: string;
  videoId?: string;
  label: string;
  offline: boolean;
};
type AudioContextValue = {
  media: Media | null;
  playing: boolean;
  loading: boolean;
  currentTime: number;
  duration: number;
  error: string;
  open: (song: Song) => void;
  toggle: (song?: Song) => void;
  close: () => void;
  seek: (seconds: number) => void;
  /** The audio's own clock at this instant. `currentTime` only follows it a few times per second, for display. */
  now: () => number;
  /** The song of the open sheet: its player stays on screen, ready, before anything is loaded. */
  offered: Song | null;
  offer: (song: Song | null) => void;
  rate: number;
  setRate: (rate: number) => void;
};
const AudioContext = createContext<AudioContextValue | null>(null);

export function useAudio() {
  const value = useContext(AudioContext);
  if (!value) throw new Error('AudioProvider ausente');
  return value;
}

/** Audio is a separate layer: no scrolling, voice-following or band command reads its state. */
export function AudioProvider({ children }: { children: ReactNode }) {
  const [media, setMedia] = useState<Media | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [offered, offer] = useState<Song | null>(null);
  const [rate, setRateState] = useState(1);
  const audioRef = useRef<HTMLAudioElement>(null);
  const youtubeRef = useRef<HTMLIFrameElement>(null);
  const objectUrl = useRef('');
  const request = useRef(0);
  const autoplay = useRef(false);
  // YouTube reports its position only now and then; between reports the clock is carried forward.
  const youtubeClock = useRef({ time: 0, at: 0, playing: false });
  const kind = useRef<Media['kind'] | null>(null); kind.current = media?.kind ?? null;
  const rateRef = useRef(rate); rateRef.current = rate;
  const now = useCallback(() => {
    if (kind.current === null) return 0;
    if (kind.current !== 'youtube') return audioRef.current?.currentTime ?? 0;
    const clock = youtubeClock.current;
    return clock.time + (clock.playing ? Math.min(1.5, (performance.now() - clock.at) / 1000) * rateRef.current : 0);
  }, []);

  const youtubeCommand = useCallback((func: string, args: unknown[] = []) => {
    youtubeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com');
  }, []);

  const stop = useCallback(() => {
    request.current += 1;
    autoplay.current = false;
    audioRef.current?.pause();
    youtubeCommand('pauseVideo');
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = '';
    if (audioRef.current) audioRef.current.playbackRate = 1;
    youtubeClock.current = { time: 0, at: 0, playing: false };
    setMedia(null); setPlaying(false); setLoading(false); setError(''); setCurrentTime(0); setDuration(0); setExpanded(false); setRateState(1);
  }, [youtubeCommand]);

  // The audio belongs to the screen it was started on: leaving the song or changing screens closes it.
  const path = useRouterState({ select: (state) => state.location.pathname });
  const lastPath = useRef(path);
  useEffect(() => { if (lastPath.current !== path) { lastPath.current = path; stop(); } }, [path, stop]);

  const close = useCallback(() => { stop(); offer(null); }, [stop]);
  const setRate = useCallback((next: number) => {
    if (audioRef.current) audioRef.current.playbackRate = next;
    youtubeCommand('setPlaybackRate', [next]);
    setRateState(next);
  }, [youtubeCommand]);

  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);

  const open = useCallback((song: Song) => {
    const id = ++request.current;
    autoplay.current = true;
    audioRef.current?.pause();
    youtubeCommand('pauseVideo');
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = '';
    youtubeClock.current = { time: 0, at: 0, playing: false };
    setPlaying(false); setLoading(true); setError(''); setCurrentTime(0); setDuration(0); setExpanded(false); setRateState(1);
    setMedia({ song, kind: 'file', src: '', label: 'Preparando áudio', offline: false });
    void (async () => {
      try {
        const file = await resolveAudioFile(song);
        if (request.current !== id) return;
        if (file) {
          const src = URL.createObjectURL(file.blob);
          objectUrl.current = src;
          setMedia({ song, kind: 'file', src, label: file.origin === 'local' ? 'Áudio pessoal' : 'Playback da comunidade', offline: true });
        } else {
          const link = parseAudioLink(song.audioUrl ?? '');
          if (!link) throw new Error('Esta cifra ainda não tem um áudio disponível.');
          if (link.kind === 'youtube') {
            setMedia({ song, kind: 'youtube', src: link.url, videoId: link.videoId, label: 'YouTube · precisa de internet', offline: false });
          } else setMedia({ song, kind: 'direct', src: link.url, label: 'Áudio por link · precisa de internet', offline: false });
        }
        setLoading(false);
      } catch (cause) {
        if (request.current !== id) return;
        setLoading(false); setPlaying(false);
        setError(cause instanceof Error ? cause.message : 'Não foi possível abrir este áudio.');
      }
    })();
  }, [youtubeCommand]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element || !media || media.kind === 'youtube' || !media.src) return;
    element.src = media.src;
    element.load();
    if (autoplay.current) void element.play().catch(() => { setPlaying(false); setError('Toque no play para começar o áudio.'); });
  }, [media]);

  useEffect(() => {
    if (media?.kind !== 'youtube' || !media.videoId) return;
    const origin = 'https://www.youtube-nocookie.com';
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== youtubeRef.current?.contentWindow) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        const info = data?.info;
        if (!info || typeof info !== 'object') return;
        if (typeof info.currentTime === 'number') { youtubeClock.current = { ...youtubeClock.current, time: info.currentTime, at: performance.now() }; setCurrentTime(info.currentTime); }
        if (typeof info.duration === 'number') setDuration(info.duration);
        if (typeof info.playerState === 'number') {
          youtubeClock.current = { time: now(), at: performance.now(), playing: info.playerState === 1 };
          setPlaying(info.playerState === 1);
        }
      } catch { /* YouTube also emits unrelated messages. */ }
    };
    window.addEventListener('message', receive);
    const timer = window.setInterval(() => youtubeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: media.song.id }), origin), 1000);
    return () => { window.removeEventListener('message', receive); window.clearInterval(timer); };
  }, [media?.kind, media?.videoId, media?.song.id, now]);

  const toggle = useCallback((song?: Song) => {
    if (song && media?.song.id !== song.id) { open(song); return; }
    if (!media || loading) return;
    if (error) { open(media.song); return; }
    if (media.kind === 'youtube') {
      if (playing) youtubeCommand('pauseVideo'); else youtubeCommand('playVideo');
      setPlaying(!playing);
      return;
    }
    const element = audioRef.current;
    if (!element) return;
    if (element.paused) void element.play().catch(() => setError('Toque no play para começar o áudio.'));
    else element.pause();
  }, [media, loading, error, playing, open, youtubeCommand]);

  const seek = (seconds: number) => {
    if (!media || !Number.isFinite(seconds)) return;
    if (media.kind === 'youtube') { youtubeCommand('seekTo', [seconds, true]); youtubeClock.current = { ...youtubeClock.current, time: seconds, at: performance.now() }; }
    else if (audioRef.current) audioRef.current.currentTime = seconds;
    setCurrentTime(seconds);
  };

  return <AudioContext.Provider value={{ media, playing, loading, currentTime, duration, error, open, toggle, close, seek, now, offered, offer, rate, setRate }}>
    {children}
    <audio
      ref={audioRef}
      className="hidden"
      preload="metadata"
      onPlay={() => { setPlaying(true); setError(''); }}
      onPause={() => setPlaying(false)}
      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
      onEnded={() => setPlaying(false)}
      onError={() => { if (media?.src && media.kind !== 'youtube') { setPlaying(false); setError('Não foi possível tocar este áudio. Confira o arquivo ou a conexão.'); } }}
    />
    <FloatingAudioPlayer expanded={expanded} setExpanded={setExpanded} youtubeRef={youtubeRef} autoplay={autoplay} />
  </AudioContext.Provider>;
}

function FloatingAudioPlayer({ expanded, setExpanded, youtubeRef, autoplay }: { expanded: boolean; setExpanded: (value: boolean) => void; youtubeRef: React.RefObject<HTMLIFrameElement | null>; autoplay: React.MutableRefObject<boolean> }) {
  const audio = useAudio();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const media = audio.media;
  const song = media?.song ?? audio.offered;
  if (!song) return null;
  const show = path.startsWith('/show/');
  const reader = path.startsWith('/cifra/') || path === '/ver';
  const shell = path === '/' || path === '/buscar' || path.startsWith('/setlist') || path === '/praticar' || path === '/conta';
  const position = show || reader ? 'bottom-[3.75rem]' : shell ? 'bottom-20 md:bottom-4' : 'bottom-4';
  const label = media ? `${media.label}${media.offline ? ' · offline' : ''}` : 'Áudio de apoio';
  return <aside aria-label="Player de áudio" className={cn('fixed inset-x-3 z-40 mx-auto max-w-xl rounded-2xl border bg-card/95 p-1.5 shadow-[var(--shadow-soft)] backdrop-blur', !show && !reader && 'md:left-auto md:right-4 md:mx-0 md:w-[28rem]', position)}>
    {media?.kind === 'youtube' && media.videoId && <div className={cn('overflow-hidden rounded-xl bg-background', expanded ? 'mb-1.5 aspect-video' : 'absolute h-px w-px opacity-0')}>
      <iframe
        ref={youtubeRef}
        className="size-full"
        title={`Vídeo de ${media.song.title}`}
        src={`https://www.youtube-nocookie.com/embed/${media.videoId}?enablejsapi=1&playsinline=1&rel=0${autoplay.current ? '&autoplay=1' : ''}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        onLoad={() => {
          youtubeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: media.song.id }), 'https://www.youtube-nocookie.com');
          if (autoplay.current) youtubeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), 'https://www.youtube-nocookie.com');
        }}
      />
    </div>}
    {expanded && <div className="mb-1.5 min-w-0 px-1">
      <p className="truncate text-sm font-bold">{song.title}</p>
      <p className="truncate text-xs text-muted-foreground">{label}</p>
    </div>}
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-1.5">
      <Button size="icon" className="size-9 shrink-0 rounded-lg" aria-label={audio.error ? 'Tentar áudio novamente' : audio.playing ? 'Pausar áudio' : 'Tocar áudio'} disabled={audio.loading} onClick={() => audio.toggle(media ? undefined : song)}>
        {audio.loading ? <LoaderCircle className="animate-spin" /> : audio.error ? <RotateCcw /> : audio.playing ? <Pause /> : <Music2 />}
      </Button>
      {audio.error
        ? <p role="alert" className="min-w-0 truncate px-1 text-xs text-destructive" title={audio.error}>{audio.error}</p>
        : <input type="range" aria-label="Posição do áudio" min={0} max={Math.max(0, audio.duration)} step={1} value={Math.min(audio.currentTime, Math.max(0, audio.duration))} disabled={!media || !audio.duration || audio.loading} onChange={(event) => audio.seek(Number(event.target.value))} className="h-2 w-full min-w-0 accent-primary" />}
      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{formatAudioTime(audio.currentTime)}{audio.duration ? ` / ${formatAudioTime(audio.duration)}` : ''}</span>
      <div className="flex shrink-0 items-center">
        <Button size="icon" variant="ghost" className="size-8" aria-expanded={expanded} aria-label={expanded ? 'Recolher player de áudio' : 'Abrir player de áudio'} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronDown /> : <ChevronUp />}</Button>
        <Button size="icon" variant="ghost" className="size-8" aria-label="Fechar player de áudio" onClick={audio.close}><X /></Button>
      </div>
    </div>
  </aside>;
}

/** Small play shortcut used by the library, reader and stage header. */
export function AudioPlayButton({ song, withLabel = false }: { song: Song; withLabel?: boolean }) {
  const audio = useAudio();
  if (!hasAudioSupport(song)) return null;
  const active = audio.media?.song.id === song.id;
  const busy = active && audio.loading;
  const playing = active && audio.playing;
  return <Button type="button" size={withLabel ? 'sm' : 'icon'} variant={active ? 'default' : 'secondary'} aria-label={playing ? `Pausar áudio de ${song.title}` : `Tocar áudio de ${song.title}`} onClick={() => audio.toggle(song)}>
    {busy ? <LoaderCircle className="animate-spin" /> : playing ? <Pause /> : <Play />}{withLabel && (playing ? 'Pausar áudio' : 'Ouvir áudio')}
  </Button>;
}
