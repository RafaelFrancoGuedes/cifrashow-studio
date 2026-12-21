import { describe, expect, it } from 'vitest';
import { addMark, cleanMarks, lineAtTime, markableLines, nextMarkLine, sameLineLayout, undoMark } from './audio-sync';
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
