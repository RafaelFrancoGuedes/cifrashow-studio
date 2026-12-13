import { SHARPS } from './chords';

export const A4 = 440;
export const midiFreq = (midi: number) => A4 * 2 ** ((midi - 69) / 12);
/** Distance in cents (hundredths of a semitone) from `freq` to the note `midi`: negative is flat, positive is sharp. */
export const centsTo = (freq: number, midi: number) => 1200 * Math.log2(freq / midiFreq(midi));

export type GuitarString = { midi: number; name: string; octave: number; label: string };
/** Standard guitar tuning, from the thickest string to the thinnest. */
export const GUITAR: GuitarString[] = [
  { midi: 40, name: 'E', octave: 2, label: 'Mi' }, { midi: 45, name: 'A', octave: 2, label: 'Lá' }, { midi: 50, name: 'D', octave: 3, label: 'Ré' },
  { midi: 55, name: 'G', octave: 3, label: 'Sol' }, { midi: 59, name: 'B', octave: 3, label: 'Si' }, { midi: 64, name: 'E', octave: 4, label: 'Mi' },
];

export type Reading = { freq: number; midi: number; name: string; octave: number; cents: number };
/** The note closest to `freq`, or the note `target` when one string is being tuned. */
export function readNote(freq: number, target?: number): Reading {
  const midi = target ?? Math.round(69 + 12 * Math.log2(freq / A4));
  return { freq, midi, name: SHARPS[((midi % 12) + 12) % 12] ?? 'A', octave: Math.floor(midi / 12) - 1, cents: centsTo(freq, midi) };
}
/** Within this many cents the string is in tune. */
export const IN_TUNE = 3;

/**
 * Fundamental frequency of a sound, in Hz, or null when there is no clear single note (silence, noise, talk).
 * YIN: the lag where the signal best repeats itself, refined between samples, which stays on the fundamental
 * even when a string's overtones are louder than it.
 */
export function detectPitch(buf: Float32Array, sampleRate: number, minHz = 50, maxHz = 1400): number | null {
  const n = buf.length;
  let power = 0;
  for (let i = 0; i < n; i++) power += (buf[i] ?? 0) ** 2;
  if (Math.sqrt(power / n) < 0.006) return null;
  const tauMax = Math.min(Math.floor(sampleRate / minHz), n >> 1); const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const w = n - tauMax;
  const cm = new Float32Array(tauMax + 2); cm[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax + 1 && tau + w <= n; tau++) {
    let sum = 0;
    for (let i = 0; i < w; i++) { const d = (buf[i] ?? 0) - (buf[i + tau] ?? 0); sum += d * d; }
    run += sum; cm[tau] = run ? (sum * tau) / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) if ((cm[t] ?? 1) < 0.12) { while (t + 1 <= tauMax && (cm[t + 1] ?? 1) < (cm[t] ?? 1)) t++; tau = t; break; }
  if (tau < 0) return null;
  const a = cm[tau - 1] ?? 1; const b = cm[tau] ?? 1; const c = cm[tau + 1] ?? 1;
  const bend = a - 2 * b + c;
  const exact = bend > 0 ? tau + (a - c) / (2 * bend) : tau;
  return sampleRate / exact;
}

/** Steady reading from the latest detections: the middle value, so one stray detection does not swing the needle. */
export function steady(recent: number[]): number | null {
  if (recent.length < 3) return null;
  const sorted = [...recent].sort((x, y) => x - y);
  const mid = sorted[sorted.length >> 1] ?? 0;
  // Detections spread over more than a semitone are not one held note.
  return (sorted[sorted.length - 1] ?? 0) / (sorted[0] ?? 1) > 1.06 ? null : mid;
}
