import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ListMusic, Maximize2, Minus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollControls } from '@/components/cifra/ScrollControls';
import { ChordSheet } from '@/components/cifra/ChordSheet';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { actions, useStore, type Song } from '@/lib/store';
import { transposeChord } from '@/lib/chords';
import { sheetFor, stageIndex } from '@/lib/music-rules';
import { useAutoScroll, usePageSwipe, useVoiceFollow, useWakeLock } from '@/lib/performance';
import { voiceStopMessage } from '@/lib/voice-follow';
import { BandControl, useBandLeader } from '@/components/BandSession';
import { initialBandState } from '@/lib/band-session';
import { toast } from 'sonner';
import { useShowAudio } from '@/hooks/use-show-audio';
import { useAudioFollow } from '@/hooks/use-audio-follow';
import { useAudio } from '@/components/AudioPlayer';
import { countdownSeconds } from '@/lib/vs';
export const Route = createFileRoute('/show/$id')({ head: () => ({ meta: [{ title: 'Modo Show — CifraShow' }, { name: 'description', content: 'Tela cheia para tocar o repertório em sequência.' }, { property: 'og:title', content: 'Modo Show — CifraShow' }, { property: 'og:description', content: 'Cifras grandes, rolagem e controles para palco.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: Show });
function Show() {
  const { id } = Route.useParams(); const nav = useNavigate();
  const list = useStore((s) => s.setlists.find((x) => x.id === id)); const all = useStore((s) => s.songs); const { flats, fontSize } = useStore((s) => s.settings);
  const songs = useMemo(() => list?.songIds.map((sid) => all.find((s) => s.id === sid)).filter((s): s is Song => !!s) ?? [], [list, all]);
  const [i, setI] = useState(0); const [playing, setPlaying] = useState(false); const [voice, setVoice] = useState(false); const [picker, setPicker] = useState(false); const [manual, setManual] = useState<number | null>(null); const [clock, setClock] = useState('');
  const fitted = useRef(Math.max(22, fontSize + 5)); const page = useRef<HTMLElement>(null);
  const song = songs[i];
  const [bars, setBars] = useState(false);
  const [countdown, setCountdown] = useState(0); const [countMode, setCountMode] = useState<'off' | '2' | '4' | 'beats'>('off');
  const [autoNext, setAutoNext] = useState(false);
  const audio = useAudio();
  useEffect(() => { if (!countdown) return; const x = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000); return () => clearInterval(x); }, [countdown > 0]);
  useEffect(() => { if (autoNext && audio.media?.kind === 'vs' && !audio.playing && audio.duration > 0 && audio.currentTime >= audio.duration - 0.3 && i < songs.length - 1) go(1); }, [autoNext, audio.playing, audio.currentTime, audio.duration, audio.media?.kind]);
  useShowAudio(song);
  useEffect(() => { setBars(false); }, [song?.id]);
  const repertoires = useStore((s) => s.setlists);
  const bandState = useMemo(() => song ? { ...initialBandState(song, list?.name ?? "Show", songs, i, flats), playing, voice } : null, [song, list?.name, songs, i, flats, playing, voice]);
  useBandLeader(bandState);
  useEffect(() => { setI(0); setPlaying(false); }, [id]);
  useWakeLock(true);
  const go = (d: number) => { setPlaying(false); setI((x) => stageIndex(x, d, songs.length)); window.scrollTo({ top: 0 }); };
  // At the end the song stays on screen: the next one comes only when the musician turns the page.
  useAutoScroll(playing, song?.scrollSpeed ?? 1, () => setPlaying(false));
  useVoiceFollow(voice && !!song, song ? sheetFor(song, flats) : '', song?.id ?? '', (reason) => { setVoice(false); toast.error(voiceStopMessage[reason]); });
  useAudioFollow(song, !playing && !voice, song ? sheetFor(song, flats) : '');
  usePageSwipe(page, { enabled: !!song, canPrev: i > 0, canNext: i < songs.length - 1, onTurn: (d) => go(d) });
  const resize = (d: number) => setManual(Math.max(16, Math.min(56, Math.round((manual ?? fitted.current) + d))));
  useEffect(() => { const t = () => setClock(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })); t(); const x = setInterval(t, 30000); return () => clearInterval(x); }, []);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); go(1); } if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); } if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [songs.length]);
  useEffect(() => { const el = document.documentElement; const had = [el.classList.contains('dark'), el.classList.contains('palco')]; el.classList.add('dark', 'palco'); return () => { el.classList.toggle('dark', had[0]); el.classList.toggle('palco', had[1]); }; }, []);
  if (!list || !song) return <div className="grid min-h-screen place-items-center p-6 text-center"><div><p className="mb-4">Adicione músicas ao repertório antes do show.</p><Button asChild><Link to="/setlists">Setlists</Link></Button></div></div>;
  const content = sheetFor(audio.vsDisplayShift !== null && audio.vsState?.songId === song.id ? { ...song, transpose: audio.vsDisplayShift } : song, flats); const following = songs[i + 1];
  // Changes made on stage are saved to the song, so the reader and every setlist show the same settings.
  const patch = (p: Partial<Song>) => actions.patchSong(song.id, p);
  const previous = songs[i - 1];
  return <div className="relative min-h-screen overflow-x-clip bg-background pb-28 text-foreground"><header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-2 py-2 backdrop-blur"><Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Sair do show" onClick={() => { if (confirm('Sair do Modo Show?')) void nav({ to: '/setlist/$id', params: { id } }); }}><X /></Button><div className="min-w-0 flex-1"><p className="text-[10px] font-bold text-muted-foreground">MÚSICA {i + 1} DE {songs.length} · {clock}</p><h1 className="truncate text-lg font-extrabold leading-tight">{song.title}</h1></div><span className="shrink-0 rounded-md bg-secondary px-2 py-1 font-mono text-sm font-bold text-chord">{transposeChord(song.key, song.transpose, flats)}</span><Button size="icon" variant="ghost" className="size-9 shrink-0" aria-label="Lista do show" onClick={() => setPicker(true)}><ListMusic /></Button></header>
    {bandState && <BandControl state={bandState} />}
    {bars && <div className="flex flex-wrap items-center gap-2 border-b bg-surface px-3 py-2 text-sm">
      <span className="font-semibold">Tom</span>
      <Button size="icon" className="size-9" variant="outline" aria-label="Baixar tom" onClick={() => patch({ transpose: song.transpose - 1 })}><Minus /></Button>
      <span className="font-mono font-bold text-chord">{transposeChord(song.key, song.transpose, flats)}</span>
      <Button size="icon" className="size-9" variant="outline" aria-label="Subir tom" onClick={() => patch({ transpose: song.transpose + 1 })}><Plus /></Button>
      <Button size="icon" className="size-9" variant="outline" aria-label="Diminuir fonte" onClick={() => resize(-2)}>A−</Button>
      <Button size="icon" className="size-9" variant="outline" aria-label="Aumentar fonte" onClick={() => resize(2)}>A+</Button>
      <Button size="sm" className="h-9" variant={manual === null ? 'default' : 'secondary'} aria-pressed={manual === null} aria-label="Ajustar à tela" onClick={() => setManual(null)}><Maximize2 /> Ajustar à tela</Button>
      <span className="font-semibold">Contagem</span>
      {(['off', '2', '4', 'beats'] as const).map((m) => <Button key={m} size="sm" className="h-9" variant={countMode === m ? 'default' : 'secondary'} onClick={() => { setCountMode(m); setCountdown(countdownSeconds(m, song.bpm ?? undefined)); }}>{m === 'off' ? 'Não' : m === 'beats' ? '4 tempos' : `${m}s`}</Button>)}
      <Button size="sm" className="h-9" variant={autoNext ? 'default' : 'secondary'} aria-pressed={autoNext} onClick={() => setAutoNext(!autoNext)}>Próxima automática</Button>
      {following && <span className="text-muted-foreground">A seguir: <b className="text-foreground">{following.title}</b></span>}
    </div>}
    {countdown > 0 && <button type="button" aria-label="Pular contagem" onClick={() => setCountdown(0)} className="fixed inset-0 z-40 grid place-items-center bg-background/80"><span className="text-8xl font-extrabold">{countdown}</span><span className="absolute bottom-24 text-sm font-semibold">Toque para pular</span></button>}
    <button type="button" aria-expanded={bars} onClick={() => setBars(!bars)} className="flex h-9 w-full items-center justify-center gap-1 border-b bg-surface text-xs font-semibold text-muted-foreground hover:text-foreground">
      {bars ? <><ChevronUp className="size-4" /> Recolher menu</> : <><ChevronDown className="size-4" /> Mostrar menu</>}
    </button>
    {following && <div aria-hidden className="pointer-events-none fixed right-3 top-1/2 z-20 max-w-[45vw] -translate-y-1/2 rounded-xl border bg-card px-4 py-3 text-right opacity-[var(--turn-next,0)]"><p className="text-xs font-bold text-muted-foreground">Próxima</p><p className="truncate text-lg font-extrabold">{following.title}</p></div>}
    {previous && <div aria-hidden className="pointer-events-none fixed left-3 top-1/2 z-20 max-w-[45vw] -translate-y-1/2 rounded-xl border bg-card px-4 py-3 opacity-[var(--turn-prev,0)]"><p className="text-xs font-bold text-muted-foreground">Anterior</p><p className="truncate text-lg font-extrabold">{previous.title}</p></div>}
    <main ref={page} data-testid="show-page" className="w-full touch-pan-y select-none px-3 py-4 will-change-transform sm:px-6 lg:px-10"><p className="mb-3 text-sm text-muted-foreground">{song.artist}{song.capo ? ` · Capo ${song.capo}` : ''}</p><ChordSheet content={content} fontSize={manual ?? fitted.current} {...(manual === null ? { fit: { min: 15, max: 44, reserve: 150 } } : {})} onLayout={(l) => { fitted.current = l.fontSize; }} /></main>
    <ScrollControls label="Controles do show" playing={playing} voice={voice} speed={song.scrollSpeed} onPlay={() => { setVoice(false); setPlaying(!playing); }} onVoice={() => { setPlaying(false); setVoice(!voice); }} onSpeed={(speed) => patch({ scrollSpeed: speed })}
      before={<Button size="icon" className="size-9 shrink-0 rounded-lg" variant="secondary" aria-label="Anterior" onClick={() => go(-1)} disabled={i === 0}><ChevronLeft /></Button>}
      after={<Button size="icon" className="size-9 shrink-0 rounded-lg" variant="secondary" aria-label="Próxima" onClick={() => go(1)} disabled={i === songs.length - 1}><ChevronRight /></Button>}
    />
    <Drawer open={picker} onOpenChange={setPicker}><DrawerContent><DrawerHeader><DrawerTitle>Ir para música</DrawerTitle></DrawerHeader><div className="max-h-[60vh] overflow-auto px-4 pb-8"><h2 className="py-2 font-bold">{list.name}</h2>{songs.map((s, n) => <button key={s.id} className="flex min-h-14 w-full items-center gap-3 border-b text-left" onClick={() => { setI(n); setPicker(false); setPlaying(false); window.scrollTo({ top: 0 }); }}><b className="w-8 font-mono">{n + 1}</b>{s.title}</button>)}<h2 className="pb-2 pt-6 font-bold">Trocar repertório</h2>{repertoires.filter((r) => r.id !== id && r.songIds.length > 0).map((r) => <Link key={r.id} to="/show/$id" params={{ id: r.id }} className="flex min-h-14 items-center gap-3 border-b font-semibold" onClick={() => { setI(0); setPicker(false); setPlaying(false); window.scrollTo({ top: 0 }); }}><ListMusic />{r.name}</Link>)}</div></DrawerContent></Drawer>
  </div>;
}
