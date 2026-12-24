import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Gauge, ListMusic, Maximize2, Mic, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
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
import { AudioPlayButton } from '@/components/AudioPlayer';
import { useAudioFollow } from '@/hooks/use-audio-follow';
export const Route = createFileRoute('/show/$id')({ head: () => ({ meta: [{ title: 'Modo Show — CifraShow' }, { name: 'description', content: 'Tela cheia para tocar o repertório em sequência.' }, { property: 'og:title', content: 'Modo Show — CifraShow' }, { property: 'og:description', content: 'Cifras grandes, rolagem e controles para palco.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: Show });
function Show() {
  const { id } = Route.useParams(); const nav = useNavigate();
  const list = useStore((s) => s.setlists.find((x) => x.id === id)); const all = useStore((s) => s.songs); const { flats, fontSize } = useStore((s) => s.settings);
  const songs = useMemo(() => list?.songIds.map((sid) => all.find((s) => s.id === sid)).filter((s): s is Song => !!s) ?? [], [list, all]);
  const [i, setI] = useState(0); const [playing, setPlaying] = useState(false); const [voice, setVoice] = useState(false); const [picker, setPicker] = useState(false); const [manual, setManual] = useState<number | null>(null); const [clock, setClock] = useState(''); const [hint, setHint] = useState(false);
  const fitted = useRef(Math.max(22, fontSize + 5)); const page = useRef<HTMLElement>(null);
  const song = songs[i];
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
  useEffect(() => { try { if (localStorage.getItem('cifrashow:swipe-hint')) return; localStorage.setItem('cifrashow:swipe-hint', '1'); } catch { return; } setHint(true); const t = setTimeout(() => setHint(false), 5000); return () => clearTimeout(t); }, []);
  const resize = (d: number) => setManual(Math.max(16, Math.min(56, Math.round((manual ?? fitted.current) + d))));
  useEffect(() => { const t = () => setClock(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })); t(); const x = setInterval(t, 30000); return () => clearInterval(x); }, []);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); go(1); } if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); } if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [songs.length]);
  useEffect(() => { const el = document.documentElement; const had = [el.classList.contains('dark'), el.classList.contains('palco')]; el.classList.add('dark', 'palco'); return () => { el.classList.toggle('dark', had[0]); el.classList.toggle('palco', had[1]); }; }, []);
  if (!list || !song) return <div className="grid min-h-screen place-items-center p-6 text-center"><div><p className="mb-4">Adicione músicas ao repertório antes do show.</p><Button asChild><Link to="/setlists">Setlists</Link></Button></div></div>;
  const content = sheetFor(song, flats); const following = songs[i + 1];
  // Changes made on stage are saved to the song, so the reader and every setlist show the same settings.
  const patch = (p: Partial<Song>) => actions.patchSong(song.id, p);
  const previous = songs[i - 1];
  return <div className="relative min-h-screen overflow-x-clip bg-background pb-44 text-foreground"><header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur"><Button variant="ghost" size="icon" aria-label="Sair do show" onClick={() => { if (confirm('Sair do Modo Show?')) void nav({ to: '/setlist/$id', params: { id } }); }}><X /></Button><div className="min-w-0 flex-1"><p className="text-xs font-bold text-muted-foreground">MÚSICA {i + 1} DE {songs.length} · {clock}</p><h1 className="truncate text-xl font-extrabold">{song.title}</h1></div><span className="font-mono text-lg font-bold text-chord">{transposeChord(song.key, song.transpose, flats)}</span><AudioPlayButton song={song} /><Button size="icon" variant="ghost" aria-label="Lista do show" onClick={() => setPicker(true)}><ListMusic /></Button></header>
    {bandState && <BandControl state={bandState} />}
    {following && <div aria-hidden className="pointer-events-none fixed right-3 top-1/2 z-20 max-w-[45vw] -translate-y-1/2 rounded-xl border bg-card px-4 py-3 text-right opacity-[var(--turn-next,0)]"><p className="text-xs font-bold text-muted-foreground">Próxima</p><p className="truncate text-lg font-extrabold">{following.title}</p></div>}
    {previous && <div aria-hidden className="pointer-events-none fixed left-3 top-1/2 z-20 max-w-[45vw] -translate-y-1/2 rounded-xl border bg-card px-4 py-3 opacity-[var(--turn-prev,0)]"><p className="text-xs font-bold text-muted-foreground">Anterior</p><p className="truncate text-lg font-extrabold">{previous.title}</p></div>}
    <main ref={page} data-testid="show-page" className="w-full touch-pan-y select-none px-4 py-4 will-change-transform sm:px-8"><p className="mb-4 text-muted-foreground">{song.artist}{song.capo ? ` · Capo ${song.capo}` : ''}</p><ChordSheet content={content} fontSize={manual ?? fitted.current} {...(manual === null ? { fit: { min: 15, max: 44, reserve: 210 } } : {})} onLayout={(l) => { fitted.current = l.fontSize; }} /></main>
    {hint && songs.length > 1 && <div role="status" className="pointer-events-none fixed inset-x-0 bottom-36 z-40 mx-auto w-fit rounded-full border bg-card px-4 py-2 text-sm font-semibold">Deslize para o lado para trocar de música</div>}
    <nav className="fixed inset-x-2 bottom-2 z-40 mx-auto max-w-3xl rounded-2xl border bg-card p-1.5 sm:p-2" aria-label="Controles do show">
      <div className="flex items-center gap-3 px-2 pb-2 pt-1">
        <Gauge className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <Slider aria-label="Velocidade da rolagem" min={0.5} max={3} step={0.1} value={[song.scrollSpeed]} onValueChange={([v]) => patch({ scrollSpeed: v ?? 1 })} className="flex-1" />
        <span className="w-10 shrink-0 text-right font-mono text-sm font-bold">{song.scrollSpeed.toFixed(1)}x</span>
      </div>
      <div className="flex items-center justify-between gap-0.5 sm:gap-1">
      <Button size="icon" className="size-10 sm:size-12" variant="secondary" aria-label="Anterior" onClick={() => go(-1)} disabled={i === 0}><ChevronLeft /></Button>
      <Button size="icon" className="size-8 sm:size-10" variant="ghost" aria-label="Baixar tom" onClick={() => patch({ transpose: song.transpose - 1 })}>−½</Button>
      <Button size="icon" className="size-8 sm:size-10" variant="ghost" aria-label="Subir tom" onClick={() => patch({ transpose: song.transpose + 1 })}>+½</Button>
      <Button size="icon" className="size-12 sm:size-14" aria-label={playing ? 'Pausar rolagem' : 'Iniciar rolagem'} onClick={() => { setVoice(false); setPlaying(!playing); }}>{playing ? <Pause /> : <Play />}</Button>
      <Button size="icon" className={voice ? 'size-10 animate-pulse sm:size-12' : 'size-10 sm:size-12'} variant={voice ? 'default' : 'secondary'} aria-pressed={voice} aria-label="Rolar pela voz" onClick={() => { setPlaying(false); setVoice(!voice); }}><Mic /></Button>
      <Button size="icon" className="size-8 sm:size-10" variant="ghost" aria-label="Diminuir fonte" onClick={() => resize(-2)}><Minus /></Button>
      <Button size="icon" className="size-8 sm:size-10" variant="ghost" aria-label="Aumentar fonte" onClick={() => resize(2)}><Plus /></Button>
      <Button size="icon" className="size-8 sm:size-10" variant={manual === null ? 'secondary' : 'ghost'} aria-pressed={manual === null} aria-label="Ajustar à tela" onClick={() => setManual(null)}><Maximize2 /></Button>
      <Button size="icon" className="size-10 sm:size-12" variant="secondary" aria-label="Próxima" onClick={() => go(1)} disabled={i === songs.length - 1}><ChevronRight /></Button>
      </div>
    </nav>
    <Drawer open={picker} onOpenChange={setPicker}><DrawerContent><DrawerHeader><DrawerTitle>Ir para música</DrawerTitle></DrawerHeader><div className="max-h-[60vh] overflow-auto px-4 pb-8"><h2 className="py-2 font-bold">{list.name}</h2>{songs.map((s, n) => <button key={s.id} className="flex min-h-14 w-full items-center gap-3 border-b text-left" onClick={() => { setI(n); setPicker(false); setPlaying(false); window.scrollTo({ top: 0 }); }}><b className="w-8 font-mono">{n + 1}</b>{s.title}</button>)}<h2 className="pb-2 pt-6 font-bold">Trocar repertório</h2>{repertoires.filter((r) => r.id !== id && r.songIds.length > 0).map((r) => <Link key={r.id} to="/show/$id" params={{ id: r.id }} className="flex min-h-14 items-center gap-3 border-b font-semibold" onClick={() => { setI(0); setPicker(false); setPlaying(false); window.scrollTo({ top: 0 }); }}><ListMusic />{r.name}</Link>)}</div></DrawerContent></Drawer>
  </div>;
}
