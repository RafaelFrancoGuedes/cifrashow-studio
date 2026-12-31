import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, LoaderCircle, Music2, Pause, Play, RotateCcw, X } from 'lucide-react';
import { Button } from './ui/button';
import { resolveAudioFile } from '@/lib/audio-files';
import { formatAudioTime, hasPlayableAudio, parseAudioLink } from '@/lib/audio-support';
import { openChosenSource } from '@/lib/audio-source';
import { pickSource } from '@/lib/vs';
import { toast } from 'sonner';
import type { Song } from '@/lib/store';
import { VsEngine } from '@/lib/vs-engine';
import { downloadStemBuffers, getOfflineVs, listSongVs, type VsRecord, type VsStemRecord } from '@/lib/vs-client';
import { channelGains, cleanPrefs, vsDisplayTranspose, type VsPrefs } from '@/lib/vs';
import { cn } from '@/lib/utils';

type Media = {
  song: Song;
  kind: 'file' | 'youtube' | 'direct' | 'vs';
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
  /** Play route: saved choice, else personal VS, then file, then link. */
  openSource: (song: Song) => void;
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
  openVs: (song: Song, vs: VsRecord, stems: VsStemRecord[]) => Promise<boolean>;
  vsState: { vsId: string; songId: string; stems: { id: string; channelKey: string; label: string }[]; prefs: VsPrefs; setPrefs: (p: VsPrefs) => void; master: number; setMaster: (n: number) => void; pitchSupported: boolean } | null;
  /** Effective sheet transpose while a VS plays (aligned to the VS key, never double-transposed). */
  vsDisplayShift: number | null;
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
  const engineRef = useRef<VsEngine | null>(null);
  const [vsState, setVsState] = useState<AudioContextValue['vsState']>(null);
  const [vsDisplayShift, setVsDisplayShift] = useState<number | null>(null);
  const vsPrefsRef = useRef<VsPrefs>(cleanPrefs(undefined));
  const now = useCallback(() => {
    if (kind.current === null) return 0;
    if (kind.current === 'vs') return engineRef.current?.now() ?? 0;
    if (kind.current !== 'youtube') return audioRef.current?.currentTime ?? 0;
    const clock = youtubeClock.current;
    return clock.time + (clock.playing ? Math.min(1.5, (performance.now() - clock.at) / 1000) * rateRef.current : 0);
  }, []);

  const youtubeCommand = useCallback((func: string, args: unknown[] = []) => {
    youtubeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), 'https://www.youtube-nocookie.com');
  }, []);

  // Single VS teardown: stop(), open() and openVs() all go through here so a
  // VS never keeps sounding (or shifting the sheet) under another audio.
  const clearVs = useCallback(() => {
    engineRef.current?.dispose(); engineRef.current = null;
    setVsState(null); setVsDisplayShift(null);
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
    clearVs();
    setMedia(null); setPlaying(false); setLoading(false); setError(''); setCurrentTime(0); setDuration(0); setExpanded(false); setRateState(1);
  }, [youtubeCommand, clearVs]);

  // The audio belongs to the screen it was started on: leaving the song or changing screens closes it.
  const path = useRouterState({ select: (state) => state.location.pathname });
  const lastPath = useRef(path);
  useEffect(() => { if (lastPath.current !== path) { lastPath.current = path; stop(); } }, [path, stop]);

  const close = useCallback(() => { stop(); offer(null); }, [stop]);
  const setRate = useCallback((next: number) => {
    if (kind.current === 'vs') engineRef.current?.setRate(next);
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
    clearVs();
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
  }, [youtubeCommand, clearVs]);


  const openVs = useCallback(async (song: Song, vs: VsRecord, stems: VsStemRecord[]): Promise<boolean> => {
    const id = ++request.current;
    autoplay.current = true;
    audioRef.current?.pause(); youtubeCommand('pauseVideo');
    clearVs();
    setPlaying(false); setLoading(true); setError(''); setCurrentTime(0); setDuration(vs.durationSeconds || 0); setExpanded(true);
    const prefs = cleanPrefs(song.vsPrefs); vsPrefsRef.current = prefs; setRateState(prefs.rate);
    setMedia({ song, kind: 'vs', src: '', label: `VS multipista · ${stems.length} canais`, offline: false });
    {
      try {
        const buffers = await downloadStemBuffers(stems);
        if (request.current !== id) return false;
        const engine = new VsEngine(); engineRef.current = engine;
        const { duration } = await engine.load(buffers);
        if (request.current !== id) { engine.dispose(); if (engineRef.current === engine) engineRef.current = null; return false; }
        engine.setSemitones(prefs.semitones); engine.setRate(prefs.rate); engine.setMaster(prefs.master ?? 1);
        const gains = channelGains(stems.map((s) => s.id), prefs);
        for (const s of stems) engine.setGain(s.id, gains[s.id] ?? 1);
        engine.onEnded = () => setPlaying(false);
        const applyPrefs = (next: VsPrefs) => {
          const clean = cleanPrefs(next); vsPrefsRef.current = clean;
          engine.setSemitones(clean.semitones); engine.setRate(clean.rate); setRateState(clean.rate);
          if (typeof clean.master === 'number') engine.setMaster(clean.master);
          const g = channelGains(stems.map((s) => s.id), clean);
          for (const s of stems) engine.setGain(s.id, g[s.id] ?? 1);
          setVsDisplayShift(vsDisplayTranspose(song, vs.originalKey ?? '', clean.semitones));
          setVsState((prev) => prev ? { ...prev, prefs: clean, master: clean.master ?? prev.master } : prev);
        };
        setVsState({ vsId: vs.id, songId: song.id, stems: stems.map((s) => ({ id: s.id, channelKey: s.channelKey, label: s.label })), prefs, setPrefs: applyPrefs, master: prefs.master ?? 1, setMaster: (n) => { engine.setMaster(n); setVsState((prev) => prev ? { ...prev, master: n } : prev); }, pitchSupported: engine.pitchSupported });
        setVsDisplayShift(vsDisplayTranspose(song, vs.originalKey ?? '', prefs.semitones));
        setDuration(duration); setLoading(false);
        await engine.play(0); if (request.current === id) setPlaying(true);
        return true;
      } catch (cause) {
        if (request.current !== id) return false;
        // No half-open VS left behind: mixer/shift from a previous VS must
        // not survive a failed open.
        clearVs();
        setLoading(false); setPlaying(false);
        setError(cause instanceof Error ? cause.message : 'Não foi possível abrir este VS.');
        return false;
      }
    }
  }, [youtubeCommand, clearVs]);

  // The play button's route: VS pessoal has priority (pickSource), with a
  // graceful fallback to file/link when the VS cannot start. The player
  // stays ready on screen; sound only starts from the tap, as browsers
  // block audio without a gesture.
  const openSource = useCallback((song: Song) => {
    if (pickSource(song) !== 'vs') { open(song); return; }
    const id = ++request.current;
    setPlaying(false); setLoading(true); setError(''); setCurrentTime(0); setDuration(0); setExpanded(true);
    setMedia({ song, kind: 'vs', src: '', label: 'VS multipista · preparando', offline: false });
    // A close or another open supersedes this route: never resurrect a
    // player the musician already dismissed while the VS was resolving.
    let vsStarted = false;
    const alive = () => request.current === id || (vsStarted && request.current === id + 1);
    void openChosenSource(song, {
      openPlain: (s) => { if (alive()) open(s); },
      openVs: (s, found) => { if (!alive()) return Promise.resolve(false); vsStarted = true; return openVs(s, found.vs, found.stems); },
      listVs: listSongVs,
      offlineVs: getOfflineVs,
      onFallback: () => toast.warning('Não consegui abrir o VS desta música; tocando o áudio de apoio.'),
    }).then((outcome) => {
      if (outcome === 'none' && alive()) {
        setLoading(false); setPlaying(false);
        setError('Não foi possível abrir o VS desta música. Confira a conexão ou baixe o VS para tocar offline.');
      }
    });
  }, [open, openVs]);

  // Keep the floating clock moving while a VS plays (now() stays exact for marking).
  useEffect(() => {
    if (media?.kind !== 'vs' || !playing) return;
    const timer = window.setInterval(() => setCurrentTime(engineRef.current?.now() ?? 0), 250);
    return () => window.clearInterval(timer);
  }, [media?.kind, playing]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element || !media || media.kind === 'youtube' || media.kind === 'vs' || !media.src) return;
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
    if (song && media?.song.id !== song.id) { openSource(song); return; }
    if (!media || loading) return;
    // A VS retry must stay a VS: never fall through to open(media.song),
    // which would swap the multitrack for the plain audio/link.
    if (media.kind === 'vs') {
      const engine = engineRef.current;
      if (!engine) { if (!loading) openSource(media.song); return; }
      if (playing) { engine.pause(); setPlaying(false); setCurrentTime(engine.now()); }
      else void engine.play().then(() => { setPlaying(true); setError(''); }).catch(() => setError('Toque no play para começar o VS.'));
      return;
    }
    if (error) { openSource(media.song); return; }
    if (media.kind === 'youtube') {
      if (playing) youtubeCommand('pauseVideo'); else youtubeCommand('playVideo');
      setPlaying(!playing);
      return;
    }
    const element = audioRef.current;
    if (!element) return;
    if (element.paused) void element.play().catch(() => setError('Toque no play para começar o áudio.'));
    else element.pause();
  }, [media, loading, error, playing, openSource, youtubeCommand]);

  const seek = (seconds: number) => {
    if (!media || !Number.isFinite(seconds)) return;
    if (media.kind === 'vs') { engineRef.current?.seek(seconds); }
    else if (media.kind === 'youtube') { youtubeCommand('seekTo', [seconds, true]); youtubeClock.current = { ...youtubeClock.current, time: seconds, at: performance.now() }; }
    else if (audioRef.current) audioRef.current.currentTime = seconds;
    setCurrentTime(seconds);
  };

  return <AudioContext.Provider value={{ media, playing, loading, currentTime, duration, error, open, openSource, toggle, close, seek, now, offered, offer, rate, setRate, openVs, vsState, vsDisplayShift }}>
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
  const label = media ? `${media.label}${media.offline ? ' · offline' : ''}` : pickSource(song) === 'vs' ? 'VS multipista · toque no play' : 'Áudio de apoio';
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
    {media?.kind === 'vs' && !!song.audioMarks?.length && !audio.error && <p className="px-1 pb-1 text-[11px] leading-snug text-muted-foreground">Se as marcas foram feitas em outra gravação e a cifra ficar deslocada, ajuste em Sincronizar → Mover tudo.</p>}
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
  if (!hasPlayableAudio(song)) return null;
  const active = audio.media?.song.id === song.id;
  const busy = active && audio.loading;
  const playing = active && audio.playing;
  const vs = pickSource(song) === 'vs';
  return <Button type="button" size={withLabel ? 'sm' : 'icon'} variant={active ? 'default' : 'secondary'} aria-label={playing ? `Pausar áudio de ${song.title}` : vs ? `Tocar VS de ${song.title}` : `Tocar áudio de ${song.title}`} onClick={() => audio.toggle(song)}>
    {busy ? <LoaderCircle className="animate-spin" /> : playing ? <Pause /> : <Play />}{withLabel && (playing ? 'Pausar áudio' : vs ? 'Tocar VS' : 'Ouvir áudio')}
  </Button>;
}
