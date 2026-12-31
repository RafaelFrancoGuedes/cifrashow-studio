import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@/lib/store';
import { useShowAudio } from './use-show-audio';

const audio = vi.hoisted(() => ({ close: vi.fn(), offer: vi.fn() }));
vi.mock('@/components/AudioPlayer', () => ({ useAudio: () => audio }));
const song: Song = { id: 'one', title: 'Um', artist: 'Teste', key: 'G', capo: 0, bpm: 80, content: '[G]Letra', favorite: false, playCount: 0, updatedAt: 0, transpose: 0, scrollSpeed: 1, audioUrl: 'https://example.com/song.mp3' };

describe('áudio no Modo Show', () => {
  beforeEach(() => vi.clearAllMocks());
  it('oferece o player quando a música tem áudio, sem começar a reprodução', () => {
    const { unmount } = renderHook(() => useShowAudio(song));
    expect(audio.offer).toHaveBeenLastCalledWith(song);
    unmount();
  });
  it('oferece o player para música só com VS pessoal (caso Tijolão)', () => {
    const { audioUrl: _url, ...rest } = song;
    const vsOnly = { ...rest, title: 'Tijolão', vsId: 'vs-tijolao', audioSource: 'vs' as const };
    const { unmount } = renderHook(() => useShowAudio(vsOnly));
    expect(audio.offer).toHaveBeenLastCalledWith(vsOnly);
    unmount();
  });
  it('não mostra o player para uma música sem áudio', () => {
    const { audioUrl: _url, ...silent } = song;
    const { unmount } = renderHook(() => useShowAudio(silent));
    expect(audio.offer).toHaveBeenLastCalledWith(null);
    unmount();
  });
  it('fecha o áudio anterior quando troca de música e ao sair do Show', () => {
    const { rerender, unmount } = renderHook(({ current }) => useShowAudio(current), { initialProps: { current: song } });
    audio.close.mockClear();
    const next = { ...song, id: 'two' };
    rerender({ current: next });
    expect(audio.close).toHaveBeenCalled();
    expect(audio.offer).toHaveBeenLastCalledWith(next);
    audio.close.mockClear();
    unmount();
    expect(audio.close).toHaveBeenCalledOnce();
  });
  it('não interrompe o áudio ao ajustar tom ou velocidade da mesma música', () => {
    const { rerender, unmount } = renderHook(({ current }) => useShowAudio(current), { initialProps: { current: song } });
    audio.close.mockClear();
    const adjusted = { ...song, transpose: 2, scrollSpeed: 0.6 };
    rerender({ current: adjusted });
    expect(audio.close).not.toHaveBeenCalled();
    expect(audio.offer).toHaveBeenLastCalledWith(adjusted);
    unmount();
  });
});