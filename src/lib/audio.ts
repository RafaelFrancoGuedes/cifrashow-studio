import { chordIntervals, noteIndex, parseChord } from "./chords";
let ctx: AudioContext | null = null;
export function playChord(chord: string) {
  const p = parseChord(chord);
  if (!p) return;
  ctx ??= new AudioContext();
  const root = 48 + noteIndex(p.root);
  const midis = chordIntervals(p.quality).map((i) => root + i);
  if (p.bass) midis.unshift(36 + noteIndex(p.bass));
  const now = ctx.currentTime;
  midis.forEach((m, i) => {
    const o = ctx!.createOscillator(); const g = ctx!.createGain();
    o.type = "triangle"; o.frequency.value = 440 * 2 ** ((m - 69) / 12);
    const t = now + i * 0.045;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 1.9);
  });
}
export function click(accent: boolean) {
  ctx ??= new AudioContext();
  const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime;
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.07);
}
