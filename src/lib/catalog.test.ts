import { describe, expect, it } from 'vitest';
import { artistSongsFromMarkdown, isChordSite, isSongUrl, matchesQuery, mergeSongs, sameArtist, splitPageTitle, styleArtistsFromMarkdown, styleSongsFromMarkdown } from './catalog';
import { quickExtract } from './search-rules';

describe('busca por artista e estilo', () => {
  it('lista todas as músicas da página do artista, na ordem do site e sem repetir', () => {
    const md = '# Jorge e Mateus\n01. 1 [Os Anjos Cantam](https://www.cifras.com.br/cifra/jorge-e-mateus/os-anjos-cantam)\n[![Ukulele](x.svg)](https://www.cifras.com.br/ukulele/jorge-e-mateus/os-anjos-cantam)\n[Duas Metades](https://www.cifras.com.br/cifra/jorge-e-mateus/duas-metades)\n[Os Anjos Cantam](https://www.cifras.com.br/cifra/jorge-e-mateus/os-anjos-cantam#videoaula)\n[Outro artista](https://www.cifras.com.br/cifra/luan-santana/te-esperando)';
    expect(artistSongsFromMarkdown(md, 'https://www.cifras.com.br/jorge-e-mateus', 'Jorge e Mateus').map((s) => s.title)).toEqual(['Os Anjos Cantam', 'Duas Metades']);
  });
  it('lê título e artista das músicas em alta de um estilo', () => {
    const md = '01. [![Capa](img.jpg)\\\\\n    \\\\\n    01\\\\\n    \\\\\n    Boate Azul\\\\\n    \\\\\n    Bruno & Marrone\\\\\n    \\\\\n    Opções](https://www.cifraclub.com.br/bruno-e-marrone/boate-azul/)';
    expect(styleSongsFromMarkdown(md)).toEqual([{ title: 'Boate Azul', artist: 'Bruno & Marrone', sources: ['https://www.cifraclub.com.br/bruno-e-marrone/boate-azul/'], rank: 1 }]);
  });
  it('lista artistas do estilo sem duplicar nomes escritos com & ou e', () => {
    const md = '[![x](a.jpg)\\\\\nBruno & Marrone](https://www.cifraclub.com.br/bruno-e-marrone/) [Bruno e Marrone](https://www.cifras.com.br/bruno-e-marrone) [Estilos](https://www.cifraclub.com.br/estilos/)';
    expect(styleArtistsFromMarkdown(md).map((a) => a.name)).toEqual(['Bruno & Marrone']);
  });
  it('junta a mesma música de vários sites com a melhor fonte primeiro', () => {
    const merged = mergeSongs([[{ title: 'Pirraça', artist: 'Jorge e Mateus', sources: ['https://www.cifras.com.br/cifra/jorge-e-mateus/pirraca'], rank: 3 }], [{ title: 'Pirraça', artist: 'Jorge & Mateus', sources: ['https://www.cifraclub.com.br/jorge-e-mateus/pirraca/'], rank: 1 }]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.sources[0]).toContain('cifraclub');
    expect(merged[0]?.rank).toBe(1);
  });
  it('separa páginas de música de páginas de artista', () => {
    expect(isSongUrl('https://www.cifraclub.com.br/bruno-e-marrone/boate-azul/')).toBe(true);
    expect(isSongUrl('https://www.cifraclub.com.br/bruno-e-marrone/')).toBe(false);
    expect(isSongUrl('https://www.cifras.com.br/jorge-e-mateus')).toBe(false);
  });
  it('lê título e artista do título da página', () => {
    expect(splitPageTitle('Boate Azul - Bruno & Marrone - Cifra Club')).toEqual({ title: 'Boate Azul', artist: 'Bruno & Marrone' });
  });
});

describe('importação rápida', () => {
  it('lê a cifra do bloco de texto da página, sem tablatura e sem linhas em branco duplicadas', () => {
    const pairs = Array.from({ length: 8 }, (_, i) => `            Cm\n\u200bLinha ${i} da letra aqui`).join('\n\n');
    const md = `# BoateAzul\nTom: Cm\n\`\`\`\n[Intro] Fm  Bb\n\n[Tab - Solo]\nParte 1 de 2\nE|---3-4---|\nB|-6-----4-|\n\n[Primeira Parte]\n\n${pairs}\n\`\`\``;
    const song = quickExtract(md, 'Boate Azul - Bruno & Marrone - Cifra Club');
    expect(song?.title).toBe('Boate Azul');
    expect(song?.artist).toBe('Bruno & Marrone');
    expect(song?.key).toBe('Cm');
    expect(song?.content).not.toMatch(/Tab|Parte 1|\|-/);
    expect(song?.content.startsWith('## INTRO\n[Fm] [Bb]\n\n## VERSO\nLinha 0')).toBe(true);
    expect(song?.content).not.toContain('\n\n[');
  });
  it('não usa o atalho quando a página não tem uma cifra clara', () => {
    expect(quickExtract('# Letra\nSó letra sem acordes', 'Letra')).toBeNull();
  });
});

describe('resultados da busca por música', () => {
  it('entende títulos de sites estrangeiros e títulos em maiúsculas', () => {
    expect(splitPageTitle('EVIDÊNCIAS CHORDS by Chitãozinho & Xororó @ Ultimate-Guitar.Com')).toEqual({ title: 'Evidências', artist: 'Chitãozinho & Xororó' });
    expect(splitPageTitle('EVIDÊNCIAS – Chitãozinho e Xororó – Cifra e ritmos simplificados')).toEqual({ title: 'Evidências', artist: 'Chitãozinho e Xororó' });
  });
  it('descarta músicas que não têm a ver com o que foi digitado', () => {
    expect(matchesQuery('evidências', 'Disritmia Martinho da Vila')).toBe(false);
    expect(matchesQuery('evidencias chitaozinho', 'Evidências Chitãozinho & Xororó')).toBe(true);
  });
  it('ignora vídeos e sites só de letra', () => {
    expect(isChordSite('https://www.youtube.com/watch?v=1')).toBe(false);
    expect(isChordSite('https://www.cifraclub.com.br/a/b/')).toBe(true);
  });
});

describe('busca única de música e artista', () => {
  it('reconhece o nome do artista mesmo sem "e", "&" ou acentos', () => {
    expect(sameArtist('jorge mateus', 'Jorge & Mateus')).toBe(true);
    expect(sameArtist('chitaozinho e xororo', 'Chitãozinho & Xororó')).toBe(true);
    expect(sameArtist('Legião Urbana', 'legiao-urbana'.replace(/-/g, ' '))).toBe(true);
  });
  it('não trata o nome de uma música como artista', () => {
    expect(sameArtist('Evidências', 'Chitãozinho & Xororó')).toBe(false);
    expect(sameArtist('jorge', 'Jorge & Mateus')).toBe(false);
    expect(sameArtist('e', 'E')).toBe(false);
  });
});
