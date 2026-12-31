import { describe, expect, it, vi } from 'vitest';
import { openChosenSource, type SourceSong } from './audio-source';
import { hasPlayableAudio } from './audio-support';
import { lineAtTime } from './audio-sync';
import type { SongVsWithStems } from './vs-client';

const stem = (vsId: string, label: string, i: number) => ({
  id: `${vsId}-stem-${i}`, vsId, channelKey: label.toLowerCase(), label, sortOrder: i,
  storagePath: `u/${vsId}/${i}.mp3`, format: 'mp3', sizeBytes: 1_000_000,
  durationSeconds: 170.9, sampleRate: 44100, checksum: null, createdAt: '',
});
const vsWith = (id: string, labels: string[]): SongVsWithStems => ({
  vs: {
    id, ownerId: 'u', songId: 'tijolao', catalogId: null, title: 'Tijolão', artist: 'Jorge e Mateus',
    originalKey: null, bpm: 119, durationSeconds: 170.9, source: 'upload', visibility: 'private',
    status: 'ready', rightsAcceptedAt: '2026-12-31', deleted: false, createdAt: '', updatedAt: '',
  },
  stems: labels.map((label, i) => stem(id, label, i)),
});

// The reference case: Tijolão with its personal 10-channel VS loaded and
// no sync marks yet, exactly as Rafael tested it on the device.
const TIJOLAO_CHANNELS = ['CLICK 119', 'Percussão', 'Piano', 'Sanfona', 'Violão LR', 'Violão Solo', 'Marimba', 'FX Intro', 'FX Reverse', 'Loop'];
const tijolao: SourceSong & { audioMarks?: { line: number; time: number }[] } = { id: 'tijolao', vsId: 'vs-tijolao', audioSource: 'vs' };

function deps(overrides: Partial<Parameters<typeof openChosenSource>[1]> = {}) {
  return {
    openPlain: vi.fn(),
    openVs: vi.fn(async () => true),
    listVs: vi.fn(async () => [vsWith('vs-tijolao', TIJOLAO_CHANNELS)]),
    offlineVs: vi.fn(async () => null),
    onFallback: vi.fn(),
    ...overrides,
  };
}

describe('prioridade da fonte no play', () => {
  it('Tijolão só com VS pessoal: o play abre o VS de 10 canais, sem marcas', async () => {
    const d = deps();
    expect(hasPlayableAudio(tijolao)).toBe(true);
    await expect(openChosenSource(tijolao, d)).resolves.toBe('vs');
    expect(d.openVs).toHaveBeenCalledOnce();
    expect(vi.mocked(d.openVs).mock.calls[0]?.[1].stems).toHaveLength(10);
    expect(d.openPlain).not.toHaveBeenCalled();
  });

  it('VS tem prioridade sobre arquivo e link quando não há escolha salva', async () => {
    const d = deps();
    const { audioSource: _choice, ...rest } = tijolao;
    const song = { ...rest, localAudioName: 'meu.mp3', audioUrl: 'https://youtu.be/abcdefgh' };
    await expect(openChosenSource(song, d)).resolves.toBe('vs');
    expect(d.openPlain).not.toHaveBeenCalled();
  });

  it('escolha salva do usuário é respeitada mesmo havendo VS', async () => {
    const d = deps();
    const song = { ...tijolao, audioSource: 'link' as const, audioUrl: 'https://youtu.be/abcdefgh' };
    await expect(openChosenSource(song, d)).resolves.toBe('plain');
    expect(d.openPlain).toHaveBeenCalledWith(song);
    expect(d.listVs).not.toHaveBeenCalled();
  });

  it('sem VS, arquivo vem antes do link; sem nada, nenhuma fonte', async () => {
    const d = deps();
    await expect(openChosenSource({ id: 'a', localAudioName: 'a.mp3', audioUrl: 'https://youtu.be/abcdefgh' }, d)).resolves.toBe('plain');
    await expect(openChosenSource({ id: 'b' }, d)).resolves.toBe('none');
    expect(hasPlayableAudio({ id: 'b' } as SourceSong)).toBe(false);
  });

  it('offline: lista falha e o VS baixado no aparelho abre', async () => {
    const d = deps({
      listVs: vi.fn(async () => { throw new Error('sem rede'); }),
      offlineVs: vi.fn(async () => vsWith('vs-tijolao', TIJOLAO_CHANNELS)),
    });
    await expect(openChosenSource(tijolao, d)).resolves.toBe('vs');
    expect(d.offlineVs).toHaveBeenCalledWith('vs-tijolao');
  });

  it('VS que não abre cai para o áudio de apoio, com aviso', async () => {
    const d = deps({ openVs: vi.fn(async () => false) });
    const song = { ...tijolao, audioUrl: 'https://youtu.be/abcdefgh' };
    await expect(openChosenSource(song, d)).resolves.toBe('fallback');
    expect(d.onFallback).toHaveBeenCalledWith(song);
    expect(d.openPlain).toHaveBeenCalledWith(song);
  });

  it('VS apagado e sem áudio de apoio: nenhuma fonte, sem travar', async () => {
    const d = deps({ listVs: vi.fn(async () => []) });
    await expect(openChosenSource(tijolao, d)).resolves.toBe('none');
    expect(d.openPlain).not.toHaveBeenCalled();
  });
});

describe('cifra correndo pelo relógio do VS (Tijolão com marcas de teste)', () => {
  it('a linha ativa avança conforme o tempo do VS', () => {
    // Marks as Rafael would make them listening to the VS itself.
    const marks = [
      { line: 0, time: 1.0 }, { line: 4, time: 14.0 }, { line: 8, time: 38.5 },
      { line: 12, time: 62.0 }, { line: 16, time: 95.0 }, { line: 20, time: 140.0 },
    ];
    const vsClock = [0, 1.0, 13.9, 14.0, 61.9, 62.0, 139.9, 140.0, 170.9];
    expect(vsClock.map((t) => lineAtTime(marks, t))).toEqual([null, 0, 0, 4, 8, 12, 16, 20, 20]);
  });

  it('sem marcas nada corre: marcar uma vez ouvindo o VS é o passo que falta', () => {
    expect(lineAtTime([], 30)).toBeNull();
  });
});
