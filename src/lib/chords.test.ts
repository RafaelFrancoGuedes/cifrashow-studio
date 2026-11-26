import { describe, expect, it } from "vitest";
import { convertChordsAbove, simplifyChord, transposeChord, chordNotes } from "./chords";

describe("motor de cifras", () => {
  it("transpõe preservando qualidade e baixo", () => {
    expect(transposeChord("C/E", 2)).toBe("D/F#");
    expect(transposeChord("F#m7(b5)", 1)).toBe("Gm7(b5)");
    expect(transposeChord("A", 1, true)).toBe("Bb");
  });
  it("simplifica removendo extensões e baixo", () => {
    expect(simplifyChord("Cmaj7/E", "simplificada")).toBe("C");
    expect(simplifyChord("Am7", "iniciante")).toBe("Am");
  });
  it("lista as notas do acorde", () => {
    expect(chordNotes("Am7")).toEqual(["A", "C", "E", "G"]);
  });
  it("converte acordes acima da letra", () => {
    expect(convertChordsAbove("C    G\nTudo é perda")).toBe("[C]Tudo [G]é perda");
  });
});
