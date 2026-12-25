import { describe, expect, it } from 'vitest';
import { addMark, cleanMarks, editMark, fillMarks, formatMarkTime, lineAfter, lineAtTime, markableLines, nextMarkLine, parseMarkTime, removeMark, sameLineLayout, shiftMarks, undoMark } from './audio-sync';
import { parseContent } from './chords';

const marks = [{ line: 1, time: 12 }, { line: 2, time: 18 }, { line: 5, time: 40 }];

describe('sincronização do áudio com a cifra', () => {
  it('não mostra linha nenhuma durante a introdução, antes da primeira marcação', () => {
    expect(lineAtTime(marks, 5)).toBeNull();
  });
  it('mostra a última linha marcada até aquele momento do áudio', () => {
    expect(lineAtTime(marks, 12)).toBe(1);
    expect(lineAtTime(marks, 39)).toBe(2);
    expect(lineAtTime(marks, 300)).toBe(5);
  });
  it('ao arrastar o áudio para trás, volta para a linha daquele momento', () => {
    expect(lineAtTime(marks, 13)).toBe(1);
  });
  it('a linha só acende no instante marcado, nunca adiantada', () => {
    expect(lineAtTime(marks, 11.99)).toBeNull();
    expect(lineAtTime(marks, 17.9)).toBe(1);
    expect(lineAtTime(marks, 18)).toBe(2);
  });
  it('a marcação guarda o instante exato do toque, em centésimos de segundo', () => {
    expect(addMark([], 1, 12.347)).toEqual([{ line: 1, time: 12.35 }]);
  });
  it('cada marcação desce exatamente uma linha, sem olhar as marcações antigas', () => {
    const lines = [1, 2, 4, 5, 7];
    expect(lineAfter(lines, 1)).toBe(2);
    expect(lineAfter(lines, 2)).toBe(4);
    expect(lineAfter(lines, 7)).toBeNull();
  });
  it('remarcar uma linha já marcada substitui o tempo dela e mantém as outras linhas', () => {
    const again = addMark(marks, 1, 13.2);
    expect(again).toEqual([{ line: 1, time: 13.2 }, { line: 2, time: 18 }, { line: 5, time: 40 }]);
    expect(again.filter((m) => m.line === 1)).toHaveLength(1);
  });
  it('ao abrir a marcação ou mover o áudio, retoma na linha de baixo da que está tocando', () => {
    const lines = [1, 2, 4, 5, 7];
    expect(nextMarkLine(lines, [], 0)).toBe(1);
    expect(nextMarkLine(lines, marks, 20)).toBe(4);
    expect(nextMarkLine(lines, marks, 41)).toBe(7);
    expect(nextMarkLine(lines, [...marks, { line: 7, time: 50 }], 60)).toBeNull();
  });
  it('remarcar uma linha troca o tempo dela e descarta marcações fora de ordem', () => {
    expect(addMark(marks, 2, 20)).toEqual([{ line: 1, time: 12 }, { line: 2, time: 20 }, { line: 5, time: 40 }]);
    expect(addMark(marks, 4, 15)).toEqual([{ line: 1, time: 12 }, { line: 4, time: 15 }, { line: 5, time: 40 }]);
  });
  it('desfazer tira a marcação da linha de cima, volta a marcar nela e recua o áudio um pouco', () => {
    expect(undoMark(marks, null)).toEqual({ marks: marks.slice(0, 2), line: 5, seek: 37 });
    expect(undoMark(marks, 4)).toEqual({ marks: [{ line: 1, time: 12 }, { line: 5, time: 40 }], line: 2, seek: 15 });
    expect(undoMark([], 3)).toEqual({ marks: [], line: 3, seek: 0 });
  });
  it('descarta marcações inválidas ou fora de ordem vindas de fora', () => {
    expect(cleanMarks([{ line: 2, time: 9 }, { line: 1, time: 3 }, { line: 1, time: 20 }, { line: -1, time: 1 }, { line: 3, time: 'x' }, null])).toEqual([{ line: 1, time: 3 }, { line: 2, time: 9 }]);
    expect(cleanMarks('nada')).toEqual([]);
  });
  it('só linhas de letra ou de acordes podem ser marcadas', () => {
    expect(markableLines(parseContent('## VERSO\n[C]Um\n\n[G]Dois'))).toEqual([1, 3]);
  });
  it('a marcação só vale enquanto a cifra mantém as mesmas linhas', () => {
    expect(sameLineLayout('## VERSO\n[C]Um\n[G]Dois', '## VERSO\n[C]Um só\n[G]Dois')).toBe(true);
    expect(sameLineLayout('## VERSO\n[C]Um\n[G]Dois', '## VERSO\n[C]Um\n[G]Dois\n[F]Três')).toBe(false);
  });
});

describe('ajuste fino da sincronização', () => {
  it('marcando só o começo de cada parte, as linhas do meio dividem o tempo por igual', () => {
    const filled = fillMarks([1, 2, 3, 4, 5], [{ line: 1, time: 10 }, { line: 5, time: 30 }]);
    expect(filled).toEqual([{ line: 1, time: 10 }, { line: 2, time: 15 }, { line: 3, time: 20 }, { line: 4, time: 25 }, { line: 5, time: 30 }]);
    expect(lineAtTime(filled, 21)).toBe(3);
  });
  it('linhas já marcadas uma a uma não mudam', () => {
    expect(fillMarks([1, 2, 5], marks)).toEqual(marks);
  });
  it('informar os segundos de uma linha troca só o tempo dela', () => {
    expect(editMark(marks, 2, 19.25)).toEqual([{ line: 1, time: 12 }, { line: 2, time: 19.25 }, { line: 5, time: 40 }]);
    expect(editMark(marks, 4, 30)).toEqual([{ line: 1, time: 12 }, { line: 2, time: 18 }, { line: 4, time: 30 }, { line: 5, time: 40 }]);
  });
  it('recusa um tempo que passaria da linha de cima ou da linha de baixo', () => {
    expect(editMark(marks, 2, 11)).toBeNull();
    expect(editMark(marks, 2, 40)).toBeNull();
  });
  it('mover todas as marcações adianta ou atrasa a música inteira, sem passar do início do áudio', () => {
    expect(shiftMarks(marks, 0.5)).toEqual([{ line: 1, time: 12.5 }, { line: 2, time: 18.5 }, { line: 5, time: 40.5 }]);
    expect(shiftMarks(marks, -20)).toEqual([{ line: 1, time: 0 }, { line: 2, time: 6 }, { line: 5, time: 28 }]);
  });
  it('tirar a marcação de uma linha mantém as outras', () => {
    expect(removeMark(marks, 2)).toEqual([{ line: 1, time: 12 }, { line: 5, time: 40 }]);
  });
  it('lê e mostra o tempo em minutos e segundos ou só em segundos', () => {
    expect(parseMarkTime('1:23,5')).toBe(83.5);
    expect(parseMarkTime('83.5')).toBe(83.5);
    expect(parseMarkTime('0:07')).toBe(7);
    expect(parseMarkTime('1:75')).toBeNull();
    expect(parseMarkTime('abc')).toBeNull();
    expect(formatMarkTime(83.5)).toBe('1:23,50');
    expect(formatMarkTime(7)).toBe('0:07,00');
    expect(parseMarkTime(formatMarkTime(12.35))).toBe(12.35);
  });
});
