import { describe, expect, it } from 'vitest';
import { GUITAR, centsTo, detectPitch, midiFreq, readNote, steady } from './tuner';

/** A plucked string: fundamental with louder-than-usual overtones. */
function pluck(freq: number, rate = 48000, n = 8192): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; out[i] = 0.3 * (Math.sin(2 * Math.PI * freq * t) + 0.8 * Math.sin(2 * Math.PI * 2 * freq * t + 1) + 0.5 * Math.sin(2 * Math.PI * 3 * freq * t + 2)); }
  return out;
}

describe('afinador', () => {
  it('reconhece cada corda do violão com menos de 1 cent de erro', () => {
    for (const s of GUITAR) for (const rate of [44100, 48000]) {
      const freq = detectPitch(pluck(midiFreq(s.midi), rate), rate);
      expect(freq).not.toBeNull();
      expect(Math.abs(centsTo(freq ?? 0, s.midi))).toBeLessThan(1);
      const note = readNote(freq ?? 0);
      expect(`${note.name}${note.octave}`).toBe(`${s.name}${s.octave}`);
    }
  });
  it('mede quanto a corda está baixa ou alta', () => {
    const low = detectPitch(pluck(110 * 2 ** (-12 / 1200)), 48000) ?? 0;
    expect(readNote(low).name).toBe('A');
    expect(readNote(low).cents).toBeCloseTo(-12, 0);
    const high = detectPitch(pluck(329.63 * 2 ** (7 / 1200)), 48000) ?? 0;
    expect(readNote(high).cents).toBeCloseTo(7, 0);
  });
  it('lê a nota grave do exemplo (Lá 55 Hz)', () => {
    const note = readNote(detectPitch(pluck(55.1), 48000) ?? 0);
    expect(`${note.name}${note.octave}`).toBe('A1');
    expect(note.freq).toBeCloseTo(55.1, 1);
  });
  it('não mostra nota para silêncio nem para ruído', () => {
    expect(detectPitch(new Float32Array(8192), 48000)).toBeNull();
    let seed = 7; const noise = Float32Array.from({ length: 8192 }, () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; });
    expect(detectPitch(noise, 48000)).toBeNull();
  });
  it('afinando uma corda escolhida, a distância é sempre até ela', () => {
    expect(readNote(midiFreq(45) * 2 ** (-40 / 1200), 45).cents).toBeCloseTo(-40, 5);
    expect(readNote(104, 45).name).toBe('A');
  });
  it('uma leitura solta não mexe o ponteiro', () => {
    expect(steady([110, 110.1, 220, 110.05, 109.9])).toBeNull();
    expect(steady([110, 110.1, 110.2, 110.05, 109.9])).toBeCloseTo(110.05, 2);
    expect(steady([110])).toBeNull();
  });
});
