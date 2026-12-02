import { describe, expect, it } from 'vitest';
import { moveSong, settingsForSong, stageIndex } from './music-rules';
import { publicUrl, normalizeExtraction } from './search-rules';
import { newSong } from './store';
describe('regras de repertório e busca', () => {
  it('reordena músicas do setlist', () => expect(moveSong(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']));
  it('usa tom, capo e rolagem próprios do setlist', () => { const s = newSong({ id: 'x', transpose: 0, capo: 0, scrollSpeed: 1 }); expect(settingsForSong({ id: 'l', name: 'Show', songIds: ['x'], updatedAt: 1, overrides: { x: { transpose: 2, capo: 3, scrollSpeed: 1.5 } } }, s)).toEqual({ transpose: 2, capo: 3, scrollSpeed: 1.5 }); });
  it('não passa da primeira nem da última música', () => { expect(stageIndex(0, -1, 3)).toBe(0); expect(stageIndex(2, 1, 3)).toBe(2); });
  it('aceita só links HTTPS públicos', () => { expect(publicUrl.safeParse('https://example.com/cifra').success).toBe(true); expect(publicUrl.safeParse('http://localhost/x').success).toBe(false); });
  it('rejeita importação sem acordes', () => expect(() => normalizeExtraction({ title: 'A', artist: '', key: '', capo: 0, bpm: 0, content: 'só letra' })).toThrow());
});
describe('links de importação', () => {
  it('recusa texto que não é link sem quebrar a tela', () => { expect(publicUrl.safeParse('').success).toBe(false); expect(publicUrl.safeParse('nada').success).toBe(false); });
});
