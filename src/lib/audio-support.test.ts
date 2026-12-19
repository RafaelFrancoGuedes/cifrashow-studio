import { describe, expect, it } from 'vitest';
import { audioFileProblem, formatAudioTime, LOCAL_AUDIO_LIMIT, parseAudioLink, SHARED_AUDIO_LIMIT } from './audio-support';

describe('links de áudio', () => {
  it('reconhece os formatos comuns de YouTube', () => {
    expect(parseAudioLink('https://www.youtube.com/watch?v=abc123XYZ_-')?.kind).toBe('youtube');
    expect(parseAudioLink('https://youtu.be/abc123XYZ_-')?.kind).toBe('youtube');
    expect(parseAudioLink('https://www.youtube.com/shorts/abc123XYZ_-')?.kind).toBe('youtube');
  });

  it('aceita somente HTTPS e links diretos de áudio fora do YouTube', () => {
    expect(parseAudioLink('https://exemplo.com/playback.mp3')?.kind).toBe('direct');
    expect(parseAudioLink('http://exemplo.com/playback.mp3')).toBeNull();
    expect(parseAudioLink('https://exemplo.com/pagina')).toBeNull();
    expect(parseAudioLink('javascript:alert(1)')).toBeNull();
  });
});

describe('arquivos de playback', () => {
  const wav = { name: 'playback.wav', type: 'audio/wav', size: 1024 };
  it('aceita os formatos compatíveis dentro do limite', () => {
    expect(audioFileProblem(wav, SHARED_AUDIO_LIMIT)).toBeNull();
  });
  it('limita o playback comunitário a 8 MB sem limitar a versão pessoal ao mesmo tamanho', () => {
    const file = { ...wav, size: SHARED_AUDIO_LIMIT + 1 };
    expect(audioFileProblem(file, SHARED_AUDIO_LIMIT)).toContain('8 MB');
    expect(audioFileProblem(file, LOCAL_AUDIO_LIMIT)).toBeNull();
  });
  it('recusa arquivos que não são áudio', () => {
    expect(audioFileProblem({ name: 'nota.pdf', type: 'application/pdf', size: 100 }, SHARED_AUDIO_LIMIT)).toContain('MP3');
  });
});

it('formata o tempo do player sem valores inválidos', () => {
  expect(formatAudioTime(83.8)).toBe('1:23');
  expect(formatAudioTime(Number.NaN)).toBe('0:00');
});

import { withoutAudio, audioFilesOf } from './audio-support';
describe('removing audio from a song', () => {
  it('drops every audio field and keeps the rest', () => {
    const song = { id: 'a', title: 'T', audioUrl: 'https://youtu.be/abcdefgh', audioPath: 'u/c/f.mp3', audioName: 'f.mp3', audioSize: 10, localAudioName: 'meu.mp3', localAudioSize: 20 };
    expect(withoutAudio(song)).toEqual({ id: 'a', title: 'T' });
    expect(audioFilesOf(song)).toEqual({ audioPath: 'u/c/f.mp3', audioName: 'f.mp3', audioSize: 10, localAudioName: 'meu.mp3', localAudioSize: 20 });
    expect(audioFilesOf({ audioPath: '', audioName: '' })).toEqual({});
  });
});
