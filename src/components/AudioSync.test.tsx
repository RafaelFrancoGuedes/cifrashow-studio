import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/lib/store';
import { AudioSyncBar } from './AudioSync';

const audio = vi.hoisted(() => ({
  media: null, playing: false, loading: false, currentTime: 0, rate: 1,
  open: vi.fn(), openSource: vi.fn(), toggle: vi.fn(), seek: vi.fn(),
  setRate: vi.fn(), now: () => 0,
}));
vi.mock('./AudioPlayer', () => ({ useAudio: () => audio }));

const tijolao: Song = {
  id: 'tijolao', title: 'Tijolão', artist: 'Jorge e Mateus', key: 'G', capo: 0, bpm: 119,
  content: '[G]Primeira linha\n[C]Segunda linha', favorite: false, playCount: 0,
  updatedAt: 0, transpose: 0, scrollSpeed: 1, vsId: 'vs-tijolao', audioSource: 'vs',
};

describe('Sincronizar ouvindo a gravação certa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem áudio tocando, abre a fonte escolhida (VS), não o link/arquivo', () => {
    render(<AudioSyncBar song={tijolao} content={tijolao.content} onDone={() => {}} />);
    expect(audio.openSource).toHaveBeenCalledWith(tijolao);
    expect(audio.open).not.toHaveBeenCalled();
  });
});
