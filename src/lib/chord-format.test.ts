import { describe, expect, it } from 'vitest';
import { formatChordContent } from './chord-format';
import { normalizeExtraction } from './search-rules';

describe('padrão único de cifras', () => {
  it('remove tablaturas preservando os acordes da introdução', () => {
    expect(formatChordContent('[Intro] C G\ne|---0-2-3---|\nB|---1-0-0---|\nG|---0-0-0---|\nD|---2-0-0---|\nA|---3-2-2---|\nE|-----3-3---|\n[Verso]\n[C]Minha [G]canção')).toBe('## INTRO\n[C] [G]\n\n## VERSO\n[C]Minha [G]canção');
  });
  it('padroniza nomes de partes sem alterar letra ou acordes', () => {
    expect(formatChordContent('Introdução:\n[C] [Am7]\nEstrofe 1:\n[C]Olá\nCoro:\n[G]Mundo\nOutro:\n[C]')).toBe('## INTRO\n[C] [Am7]\n\n## VERSO 1\n[C]Olá\n\n## REFRÃO\n[G]Mundo\n\n## FINAL\n[C]');
  });
  it('separa introdução instrumental e letra quando não há títulos', () => {
    expect(formatChordContent('[C] [G]\n\n[C]Uma [G]canção')).toBe('## INTRO\n[C] [G]\n\n## VERSO\n[C]Uma [G]canção');
  });
  it('mantém o mesmo resultado ao padronizar novamente', () => {
    const formatted = formatChordContent('intro: Am7 D/F#\n\nestrofe:\nAm7  D/F#\nUma canção\nrefrão:\n[G]Olá');
    expect(formatChordContent(formatted)).toBe(formatted);
  });
  it('não inventa acordes quando a importação contém apenas tablatura', () => {
    expect(() => normalizeExtraction({ title: 'Teste', artist: '', key: '', capo: 0, bpm: 0, content: '[Intro]\ne|--0-2-3--|\nB|--1-0-0--|' })).toThrow('acordes reconhecíveis');
  });
  it('aplica o padrão na extração de uma cifra baixada', () => {
    expect(normalizeExtraction({ title: 'Teste', artist: '', key: 'C', capo: 0, bpm: 0, content: '[Intro] C G\ne|--0-2--|\nRefrão:\n[C]Olá' }).content).toBe('## INTRO\n[C] [G]\n\n## REFRÃO\n[C]Olá');
  });
});