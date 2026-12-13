import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SHARPS } from '@/lib/chords';
import { playTone } from '@/lib/audio';
import { GUITAR, IN_TUNE, detectPitch, midiFreq, readNote, steady, type Reading } from '@/lib/tuner';
import { cn } from '@/lib/utils';

type Mode = 'cromatico' | 'cordas';
const TICKS = [-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50];
const SWING = 52; // degrees of needle travel for 50 cents

function Gauge({ cents, tuned }: { cents: number | null; tuned: boolean }) {
  const angle = cents === null ? 0 : (Math.max(-50, Math.min(50, cents)) / 50) * SWING;
  return (
    <svg viewBox="0 0 300 180" className="w-full max-w-sm" role="img" aria-label="Ponteiro do afinador">
      {TICKS.map((t) => {
        const a = ((t / 50) * SWING * Math.PI) / 180; const long = t % 50 === 0 || t === 0;
        const r1 = long ? 128 : 136; const r2 = 150;
        return <line key={t} x1={150 + r1 * Math.sin(a)} y1={170 - r1 * Math.cos(a)} x2={150 + r2 * Math.sin(a)} y2={170 - r2 * Math.cos(a)} strokeWidth={t === 0 ? 3 : 1.5} className={t === 0 ? 'stroke-tuned' : 'stroke-muted-foreground'} />;
      })}
      <text x={18} y={96} fontSize={20} textAnchor="middle" className="fill-muted-foreground">♭</text>
      <text x={282} y={96} fontSize={20} textAnchor="middle" className="fill-muted-foreground">♯</text>
      <g style={{ transform: `rotate(${angle}deg)`, transformOrigin: '150px 170px', transition: 'transform 120ms linear' }} data-testid="tuner-needle" data-cents={cents === null ? '' : cents.toFixed(1)}>
        <line x1={150} y1={170} x2={150} y2={30} strokeWidth={3} strokeLinecap="round" className={cents === null ? 'stroke-border' : tuned ? 'stroke-tuned' : 'stroke-primary'} />
      </g>
      <circle cx={150} cy={170} r={7} className={tuned ? 'fill-tuned' : 'fill-muted-foreground'} />
    </svg>
  );
}

/** Guitar tuner: listens to a string and shows, on a needle, how far it is from the note. */
export function Tuner() {
  const [mode, setMode] = useState<Mode>('cromatico');
  const [on, setOn] = useState(false);
  const [target, setTarget] = useState<number | null>(null);
  const [sound, setSound] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const goal = useRef<number | null>(null); goal.current = mode === 'cordas' ? target : null;
  const quietUntil = useRef(0);

  useEffect(() => {
    if (!on) return;
    let dead = false; let raf = 0; let stream: MediaStream | undefined; let audio: AudioContext | undefined;
    const fail = (message: string) => { if (dead) return; toast.error(message); setOn(false); };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { fail('Este navegador não dá acesso ao microfone.'); return; }
      try {
        // Raw sound: the phone's voice filters would bend or cut the string's note.
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      } catch { fail('Microfone bloqueado. Libere o microfone para o CifraShow e tente de novo.'); return; }
      if (dead) { stream.getTracks().forEach((t) => t.stop()); return; }
      audio = new AudioContext();
      const analyser = audio.createAnalyser(); analyser.fftSize = 8192;
      audio.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const recent: number[] = []; let last = 0; let heardAt = 0;
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (now - last < 50) return;
        last = now;
        if (now < quietUntil.current) { recent.length = 0; return; }
        analyser.getFloatTimeDomainData(buf);
        const freq = detectPitch(buf, audio?.sampleRate ?? 48000);
        if (freq === null) { if (now - heardAt > 400) recent.length = 0; if (now - heardAt > 1500) setReading(null); return; }
        heardAt = now; recent.push(freq); if (recent.length > 5) recent.shift();
        let value = steady(recent); if (value === null) return;
        const want = goal.current;
        // A string's overtone can win for a moment: bring it back to the chosen string's octave.
        if (want !== null) { const base = midiFreq(want); while (value > base * 1.5) value /= 2; while (value < base / 1.5) value *= 2; }
        setReading(readNote(value, want ?? undefined));
      };
      raf = requestAnimationFrame(tick);
    })();
    return () => { dead = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); void audio?.close(); setReading(null); };
  }, [on]);

  const pick = (midi: number) => {
    setTarget(midi); setReading(null);
    if (sound) { quietUntil.current = performance.now() + 3200; playTone(midiFreq(midi)); }
  };
  const tuned = reading !== null && Math.abs(reading.cents) <= IN_TUNE;
  const chosen = GUITAR.find((s) => s.midi === target);
  const shown = reading ?? (mode === 'cordas' && chosen ? { name: chosen.name, octave: chosen.octave } : null);
  const hint = !on ? 'Ligue o microfone e toque uma corda.'
    : mode === 'cordas' && target === null ? 'Escolha uma corda para afinar.'
    : !reading ? 'Toque a corda…'
    : tuned ? 'Afinado' : reading.cents < 0 ? 'Baixo — aperte a corda' : 'Alto — afrouxe a corda';

  return (
    <div className="flex flex-col items-center gap-3" data-testid="tuner">
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Tabs value={mode} onValueChange={(v) => { setMode(v as Mode); setReading(null); }} className="min-w-0">
          <TabsList className="w-full"><TabsTrigger value="cromatico" className="flex-1">Cromático</TabsTrigger><TabsTrigger value="cordas" className="flex-1">Corda a corda</TabsTrigger></TabsList>
        </Tabs>
        <Button variant={on ? 'default' : 'secondary'} onClick={() => setOn(!on)} aria-pressed={on} className="shrink-0">{on ? <Mic /> : <MicOff />}{on ? 'Ouvindo' : 'Ligar'}</Button>
      </div>

      <div className="flex h-24 flex-col items-center justify-end">
        <div className={cn('font-display text-6xl font-bold leading-none', tuned ? 'text-tuned' : reading ? 'text-foreground' : 'text-muted-foreground')} data-testid="tuner-note">
          {shown ? <>{shown.name}<sub className="text-2xl font-semibold">{shown.octave}</sub></> : '–'}
        </div>
        <div className="mt-1 h-5 font-mono text-sm text-muted-foreground" data-testid="tuner-hz">
          {reading ? `${reading.freq.toFixed(1).replace('.', ',')} Hz · ${reading.cents > 0 ? '+' : ''}${Math.round(reading.cents)} cents` : ''}
        </div>
      </div>

      <Gauge cents={reading ? reading.cents : null} tuned={tuned} />
      <p className={cn('h-6 text-sm font-semibold', tuned ? 'text-tuned' : 'text-muted-foreground')} role="status">{hint}</p>

      {mode === 'cromatico' ? (
        <div className="grid w-full grid-cols-12 text-center font-mono text-xs" aria-hidden>
          {SHARPS.map((n) => <span key={n} className={cn('border-b-2 pb-1', reading?.name === n ? (tuned ? 'border-tuned font-bold text-tuned' : 'border-primary font-bold text-foreground') : 'border-transparent text-muted-foreground')}>{n}</span>)}
        </div>
      ) : (
        <>
          <div className="grid w-full grid-cols-6 gap-1.5">
            {GUITAR.map((s, i) => {
              const active = target === s.midi;
              return (
                <button key={s.midi} type="button" onClick={() => pick(s.midi)} aria-pressed={active} aria-label={`${6 - i}ª corda, ${s.label} (${s.name}${s.octave})`}
                  className={cn('flex flex-col items-center gap-1 rounded-xl border py-2 transition-colors focus-visible:outline-2 focus-visible:outline-ring', active ? (tuned ? 'border-tuned bg-tuned/15 text-tuned' : 'border-primary bg-accent text-accent-foreground') : 'border-border bg-surface text-muted-foreground')}>
                  <span className="font-mono text-base font-bold">{s.name}<sub className="text-[0.65em]">{s.octave}</sub></span>
                  <span className="text-xs">{s.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 self-start">
            <Switch id="tuner-sound" checked={sound} onCheckedChange={setSound} />
            <Label htmlFor="tuner-sound">Tocar o som da corda ao escolher</Label>
          </div>
        </>
      )}
    </div>
  );
}
