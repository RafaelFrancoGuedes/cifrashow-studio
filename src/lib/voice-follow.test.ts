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
  it('a próxima frase é a linha de baixo: pouca evidência não pula partes', () => {
    expect(hear(0, 'outro amor')).toBe(0);
    expect(hear(5, 'gente cura')).toBe(5);
    expect(hear(5, 'amor')).toBe(5);
  });
  it('não trava: uma frase cantada com clareza mais abaixo leva a tela até lá', () => {
    expect(hear(0, 'a dor de amor é com outro amor')).toBe(21);
    expect(hear(5, 'que a gente cura')).toBe(25);
    expect(lineAt(words, 21)).toBe(7);
  });
  it('retoma no meio de uma música longa depois de várias linhas não ouvidas', () => {
    const lines = Array.from({ length: 14 }, (_, n) => `verso numero ${['um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze'][n]} da cantiga`);
    const long = lyricWords(parseContent([...lines, 'Depois da chuva o sol voltou a brilhar'].join('\n')));
    expect(follow(long, 5, spokenWords('depois da chuva o sol voltou'))).toBe(76);
    expect(follow(long, 5, spokenWords('sol voltou'))).toBe(5);
  });
  it('um ruído entendido como palavra no fim não segura a frase', () => {
    expect(hear(5, 'na vida noturna tum tum')).toBe(8);
  });
  it('um refrão repetido mais abaixo não puxa a tela para lá', () => {
    const song = lyricWords(parseContent(['Canta coração segue a canção', 'Luz da manhã me leva além', 'Quando o sol vem me encontrar', 'Abro a janela e deixo entrar', 'Toda esperança que ele traz', 'Canta coração segue a canção', 'Luz da manhã me leva além'].join('\n')));
    const at = follow(song, 5, spokenWords('canta coração segue a canção luz da manhã'));
    expect(at).toBe(8);
    expect(lineAt(song, at)).toBe(1);
    expect(follow(song, 5, spokenWords('canta coração segue a canção'))).toBe(5);
  });
  it('segue para a linha de baixo com poucas palavras', () => {
    expect(hear(5, 'na vida')).toBe(7);
    expect(lineAt(words, 8)).toBe(3);
  });
  it('retoma quando uma linha não foi ouvida', () => {
    expect(hear(5, 'com a flor da noite')).toBe(13);
    expect(hear(0, 'com a flor da noite')).toBe(13);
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
