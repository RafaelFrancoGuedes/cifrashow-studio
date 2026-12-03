import { describe, expect, it } from 'vitest';
import { moveSong, sheetFor, stageIndex } from './music-rules';
import { catalogKeys, searchWords } from './shared-catalog';
import { publicUrl, normalizeExtraction } from './search-rules';
import { newSong } from './store';
describe('regras de repertório e busca', () => {
  it('reordena músicas do setlist', () => expect(moveSong(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']));
  it('mostra a cifra com o tom e a simplificação salvos na música', () => {
    const s = newSong({ content: '[Am7]Lua [G]cheia', transpose: 2, capo: 0, level: 'simplificada' });
    expect(sheetFor(s, false)).toBe('[Bm]Lua [A]cheia');
  });
  it('desconta o capotraste das formas mostradas', () => expect(sheetFor(newSong({ content: '[G]Sol', transpose: 0, capo: 2 }), false)).toBe('[F]Sol'));
  it('não passa da primeira nem da última música', () => { expect(stageIndex(0, -1, 3)).toBe(0); expect(stageIndex(2, 1, 3)).toBe(2); });
  it('aceita só links HTTPS públicos', () => { expect(publicUrl.safeParse('https://example.com/cifra').success).toBe(true); expect(publicUrl.safeParse('http://localhost/x').success).toBe(false); });
  it('rejeita importação sem acordes', () => expect(() => normalizeExtraction({ title: 'A', artist: '', key: '', capo: 0, bpm: 0, content: 'só letra' })).toThrow());
});
describe('links de importação', () => {
  it('recusa texto que não é link sem quebrar a tela', () => { expect(publicUrl.safeParse('').success).toBe(false); expect(publicUrl.safeParse('nada').success).toBe(false); });
});
describe('acervo compartilhado', () => {
  it('trata a mesma música escrita de jeitos diferentes como uma só', () => expect(catalogKeys('Évidências', 'Chitãozinho & Xororó')).toEqual(catalogKeys('evidencias ', 'chitaozinho e xororo')));
  it('busca por palavras sem curingas', () => expect(searchWords('Deixa  Bruno%_')).toEqual(['deixa', 'bruno']));
});
