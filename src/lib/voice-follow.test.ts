import { describe, expect, it } from 'vitest';
import { parseContent } from './chords';
import { follow, lineAt, lyricWords, sameWord, spokenWords } from './voice-follow';

const sheet = ['## VERSO', '[Am]Doente de amor procurei remédio', 'Na vida no[G]turna', 'Com a flor da [F]noite', '[Dm] [G] [C]', '## REFRÃO', 'A dor de amor é com outro amor', 'Que a gente cura'].join('\n');
const blocks = parseContent(sheet);
const words = lyricWords(blocks);
const hear = (cursor: number, text: string) => follow(words, cursor, spokenWords(text).slice(-6));

describe('rolagem pela voz', () => {
  it('lê só a letra, sem acordes nem partes', () => {
    expect(words.map((w) => w.word).slice(0, 5)).toEqual(['doente', 'de', 'amor', 'procurei', 'remedio']);
    expect(words.some((w) => ['am', 'dm', 'verso', 'refrao'].includes(w.word))).toBe(false);
  });
  it('avança conforme as palavras são cantadas', () => {
    let c = hear(0, 'doente de amor'); expect(c).toBe(3);
    c = hear(c, 'doente de amor procurei remédio'); expect(c).toBe(5);
    c = hear(c, 'procurei remédio na vida noturna'); expect(c).toBe(8);
    expect(lineAt(words, c)).toBe(3);
  });
  it('não sai do lugar com barulho ou fala fora da letra', () => {
    expect(hear(3, 'boa noite pessoal obrigado')).toBe(3);
    expect(hear(3, '')).toBe(3);
  });
  it('não pula para frente por uma palavra solta', () => {
    expect(hear(0, 'amor')).toBe(0);
    expect(hear(0, 'noite')).toBe(0);
  });
  it('repetir o que já foi ouvido não adianta a letra', () => {
    expect(hear(3, 'doente de amor')).toBe(3);
  });
  it('aceita a palavra entendida com uma letra errada', () => {
    expect(hear(3, 'de amor procurey')).toBe(4);
  });
  it('lê só de cima para baixo: nunca volta para um trecho anterior', () => {
    expect(hear(18, 'doente de amor procurei remédio')).toBe(18);
    expect(hear(8, 'doente de amor')).toBe(8);
  });
  it('acompanha quando o cantor pula para um trecho abaixo', () => {
    expect(hear(0, 'a dor de amor é com outro amor')).toBe(21);
  });
  it('entende a frase mesmo com uma palavra perdida ou sobrando', () => {
    expect(hear(0, 'doente amor procurei')).toBe(4);
    expect(hear(0, 'doente de um amor procurei')).toBe(4);
  });
  it('compara as palavras pelo som, como são cantadas', () => {
    expect(sameWord('cantar', 'canta')).toBe(true);
    expect(sameWord('voce', 'vose')).toBe(true);
    expect(sameWord('falou', 'falo')).toBe(true);
    expect(sameWord('amor', 'dor')).toBe(false);
    expect(hear(5, 'na vida nuturna')).toBe(8);
  });
  it('uma palavra ainda pela metade não trava o que já foi entendido', () => {
    expect(hear(3, 'de amor procurei re')).toBe(4);
  });
  it('leva o solo ao meio da tela antes da próxima estrofe', () => {
    expect(lineAt(words, 13, blocks)).toBe(4);
    expect(lineAt(words, 14, blocks)).toBe(6);
  });
  it('sem nada cantado não há linha para centralizar', () => {
    expect(lineAt(words, 0)).toBeNull();
  });
});
