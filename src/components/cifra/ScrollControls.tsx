import type { ReactNode } from 'react';
import { Mic, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

/** Same compact scrolling controls for the reader and stage; callers own their behaviour. */
export function ScrollControls({ label, playing, voice, speed, onPlay, onVoice, onSpeed, before, after }: {
  label: string;
  playing: boolean;
  voice: boolean;
  speed: number;
  onPlay: () => void;
  onVoice: () => void;
  onSpeed: (speed: number) => void;
  before?: ReactNode;
  after?: ReactNode;
}) {
  return <div role="group" aria-label={label} className="fixed inset-x-3 bottom-2 z-30 mx-auto flex max-w-xl items-center gap-2 rounded-2xl border bg-card/95 p-1.5 pr-3 shadow-[var(--shadow-soft)] backdrop-blur">
    {before}
    <Button size="icon" className="size-9 shrink-0 rounded-lg" onClick={onPlay} aria-label={playing ? 'Pausar rolagem' : 'Iniciar rolagem'}>{playing ? <Pause /> : <Play />}</Button>
    <Button size="icon" variant={voice ? 'default' : 'secondary'} className={cn('size-9 shrink-0 rounded-lg', voice && 'animate-pulse')} aria-pressed={voice} aria-label="Rolar pela voz" onClick={onVoice}><Mic /></Button>
    <Slider aria-label="Velocidade da rolagem" min={0.5} max={3} step={0.1} value={[speed]} onValueChange={([value]) => onSpeed(value ?? 1)} className="min-w-0 flex-1" />
    <span className="w-9 shrink-0 text-right font-mono text-xs">{speed.toFixed(1)}x</span>
    {after}
  </div>;
}