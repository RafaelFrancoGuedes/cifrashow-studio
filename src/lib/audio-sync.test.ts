import { describe, expect, it } from 'vitest';
import { addMark, cleanMarks, editMark, fillMarks, formatMarkTime, lineAtTime, markableLines, nextMarkLine, parseMarkTime, removeMark, sameLineLayout, shiftMarks, undoMark } from './audio-sync';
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
  it('a próxima linha a marcar é a de baixo da que está tocando', () => {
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
  it('desfazer tira a última marcação e volta o áudio um pouco antes da anterior', () => {
    expect(undoMark(marks, 41)).toEqual({ marks: marks.slice(0, 2), seek: 17 });
    expect(undoMark([], 3)).toEqual({ marks: [], seek: 0 });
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
    expect(formatMarkTime(83.5)).toBe('1:23,5');
    expect(formatMarkTime(7)).toBe('0:07,0');
  });
});
