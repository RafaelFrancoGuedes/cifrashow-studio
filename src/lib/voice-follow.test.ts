import { describe, expect, it } from 'vitest';
import { parseContent } from './chords';
import { follow, lineAt, lyricWords, spokenWords } from './voice-follow';

const sheet = ['## VERSO', '[Am]Doente de amor procurei remédio', 'Na vida no[G]turna', 'Com a flor da [F]noite', '[Dm] [G] [C]', '## REFRÃO', 'A dor de amor é com outro amor', 'Que a gente cura'].join('\n');
const words = lyricWords(parseContent(sheet));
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
  it('reencontra o cantor quando ele volta ao começo', () => {
    expect(hear(18, 'doente de amor procurei remédio')).toBe(5);
  });
  it('sem nada cantado não há linha para centralizar', () => {
    expect(lineAt(words, 0)).toBeNull();
  });
});
