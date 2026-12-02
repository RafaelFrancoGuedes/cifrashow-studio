import { describe, expect, it } from 'vitest';
import { parseContent } from './chords';
import { fitLayout, measureSheet } from './sheet-layout';

describe('cifra ajustada à tela', () => {
  it('mede a linha mais larga contando acordes maiores que a sílaba', () => {
    expect(measureSheet(parseContent('[C]Olá [G7sus4]a')).chars).toBe(11);
    expect(measureSheet(parseContent('[C]Olá [G7sus4]a\n[Am]Uma linha mais comprida')).chars).toBe(23);
  });
  it('usa toda a largura do celular com a maior fonte que não quebra a linha', () => {
    const r = fitLayout({ width: 360, height: 640, chars: 30, heightEm: 200, min: 14, max: 40 });
    expect(r).toEqual({ fontSize: 20, columns: 1 });
  });
  it('não passa dos limites de fonte', () => {
    expect(fitLayout({ width: 2000, height: 1000, chars: 10, heightEm: 10, min: 14, max: 40 }).fontSize).toBe(40);
    expect(fitLayout({ width: 200, height: 600, chars: 60, heightEm: 100, min: 14, max: 40 }).fontSize).toBe(14);
  });
  it('divide em colunas na tela larga quando a música inteira cabe sem rolar', () => {
    expect(fitLayout({ width: 1240, height: 700, chars: 40, heightEm: 50, min: 14, max: 40 }).columns).toBe(2);
  });
  it('mantém uma coluna quando dividir deixaria a letra pequena demais', () => {
    expect(fitLayout({ width: 1240, height: 700, chars: 40, heightEm: 400, min: 14, max: 40 }).columns).toBe(1);
  });
});
