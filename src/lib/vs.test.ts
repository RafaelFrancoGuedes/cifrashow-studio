import { describe, expect, it } from 'vitest';
import { activePreset, applyPreset, channelGains, checkStems, clampRate, clampSemitones, cleanPrefs, countdownSeconds, countdownStep, keyDistance, marksFit, memoryPlan, pickSource, pitchFactor, suggestChannel, vsDisplayTranspose, vsKeyLabel, vsPosition, type VsPrefs } from './vs';

const stem = (name: string, over: Partial<{ size: number; duration: number; channelKey: string; label: string }> = {}) => ({ name, size: 3_000_000, duration: 200, ...suggestChannel(name), channelKey: suggestChannel(name).key, ...over });

describe('canais do VS', () => {
  it('sugere o canal pelo nome do arquivo', () => {
    expect(suggestChannel('01 - Voz Guia.mp3').key).toBe('voz_guia');
    expect(suggestChannel('DRUMS.wav').key).toBe('bateria');
    expect(suggestChannel('contrabaixo.mp3').key).toBe('baixo');
    expect(suggestChannel('Bass_final.ogg').key).toBe('baixo');
    expect(suggestChannel('violão.mp3').key).toBe('violao');
    expect(suggestChannel('Guitarra 2.m4a').key).toBe('guitarra');
    expect(suggestChannel('keys.mp3').key).toBe('teclado');
    expect(suggestChannel('Back Vocal.mp3').key).toBe('backing_vocal');
    expect(suggestChannel('metronomo.mp3').key).toBe('click');
    expect(suggestChannel('pasta/CLICK.mp3').key).toBe('click');
  });
  it('arquivo não reconhecido entra como outro com o nome do arquivo', () => {
    expect(suggestChannel('Efeito chuva.mp3')).toEqual({ key: 'outro', label: 'Efeito chuva' });
  });
  it('bloqueia mais de 16 canais, formato errado, arquivo grande e canais repetidos', () => {
    expect(checkStems(Array.from({ length: 17 }, (_, i) => stem(`faixa ${i}.mp3`))).errors.join()).toContain('no máximo 16');
    expect(checkStems([stem('video.mp4')]).errors.join()).toContain('não é MP3');
    expect(checkStems([stem('baixo.wav', { size: 60 * 1024 * 1024 })]).errors.join()).toContain('passa de 50 MB');
    expect(checkStems([stem('baixo.mp3'), stem('baixo 2.mp3')]).errors.join()).toContain('canais iguais');
    expect(checkStems([stem('baixo.mp3'), stem('baixo 2.mp3', { label: 'Baixo synth' })]).errors).toEqual([]);
    expect(checkStems([]).errors).toHaveLength(1);
  });
  it('avisa quando as durações divergem mais de meio segundo, sem bloquear', () => {
    expect(checkStems([stem('voz.mp3', { duration: 200 }), stem('baixo.mp3', { duration: 200.4 })]).warnings).toEqual([]);
    const check = checkStems([stem('voz.mp3', { duration: 200 }), stem('baixo.mp3', { duration: 203 })]);
    expect(check.errors).toEqual([]); expect(check.warnings.join()).toContain('durações diferentes');
  });
});

describe('mixer', () => {
  const ids = ['voz', 'bat', 'bx', 'vio'];
  const prefs = (channels: VsPrefs['channels']): VsPrefs => ({ semitones: 0, rate: 1, channels });
  it('sem ajustes todos os canais soam no volume cheio', () => {
    expect(channelGains(ids, prefs({}))).toEqual({ voz: 1, bat: 1, bx: 1, vio: 1 });
  });
  it('mudo silencia só aquele canal e o volume é respeitado', () => {
    expect(channelGains(ids, prefs({ voz: { gain: 1, muted: true, solo: false }, vio: { gain: 0.4, muted: false, solo: false } }))).toEqual({ voz: 0, bat: 1, bx: 1, vio: 0.4 });
  });
  it('solo de um ou mais canais silencia os demais, e mudo vence o solo', () => {
    expect(channelGains(ids, prefs({ bx: { gain: 0.8, muted: false, solo: true } }))).toEqual({ voz: 0, bat: 0, bx: 0.8, vio: 0 });
    expect(channelGains(ids, prefs({ bx: { gain: 1, muted: false, solo: true }, bat: { gain: 1, muted: false, solo: true } }))).toEqual({ voz: 0, bat: 1, bx: 1, vio: 0 });
    expect(channelGains(ids, prefs({ bx: { gain: 1, muted: true, solo: true } }))['bx']).toBe(0);
  });
  it('presets mexem só em mudo e solo e guardam o volume', () => {
    const stems = [{ id: 'voz', channelKey: 'voz_guia' }, { id: 'bat', channelKey: 'bateria' }, { id: 'bx', channelKey: 'baixo' }, { id: 'vio', channelKey: 'violao' }];
    const start = prefs({ vio: { gain: 0.5, muted: false, solo: true } });
    expect(channelGains(ids, applyPreset(stems, start, 'sem_voz'))).toEqual({ voz: 0, bat: 1, bx: 1, vio: 0.5 });
    expect(channelGains(ids, applyPreset(stems, start, 'so_base'))).toEqual({ voz: 0, bat: 1, bx: 1, vio: 0 });
    expect(channelGains(ids, applyPreset(stems, start, 'sem_canal', 'bx'))).toEqual({ voz: 1, bat: 1, bx: 0, vio: 0.5 });
    expect(channelGains(ids, applyPreset(stems, applyPreset(stems, start, 'so_base'), 'tudo'))).toEqual({ voz: 1, bat: 1, bx: 1, vio: 0.5 });
  });
  it('preset vigente acende e mexer no canal na mão apaga (personalizado)', () => {
    const stems = [{ id: 'voz', channelKey: 'voz_guia' }, { id: 'bat', channelKey: 'bateria' }, { id: 'bx', channelKey: 'baixo' }, { id: 'vio', channelKey: 'violao' }];
    const semVoz = applyPreset(stems, prefs({}), 'sem_voz');
    expect(semVoz.preset).toBe('sem_voz');
    expect(activePreset(stems, semVoz)).toBe('sem_voz');
    expect(activePreset(stems, applyPreset(stems, prefs({}), 'so_base'))).toBe('so_base');
    expect(activePreset(stems, applyPreset(stems, prefs({}), 'tudo'))).toBe('tudo');
    // Manual mute/solo after the preset: no preset matches anymore.
    const manual = { ...semVoz, channels: { ...semVoz.channels, bat: { gain: 1, muted: true, solo: false } } };
    expect(activePreset(stems, manual)).toBeNull();
    // A manual change that lands exactly on another preset lights that one.
    const virouBase = { ...semVoz, channels: { ...semVoz.channels, vio: { gain: 1, muted: true, solo: false } } };
    expect(activePreset(stems, virouBase)).toBe('so_base');
    const solo = { ...semVoz, channels: { ...semVoz.channels, bx: { gain: 1, muted: false, solo: true } } };
    expect(activePreset(stems, solo)).toBeNull();
    // Volume alone does not turn the preset off.
    const volume = { ...semVoz, channels: { ...semVoz.channels, vio: { gain: 0.4, muted: false, solo: false } } };
    expect(activePreset(stems, volume)).toBe('sem_voz');
    // No guide voice (Tijolão): "sem voz" sounds like "tudo"; the clicked one stays lit.
    const tijolao = [{ id: 'click', channelKey: 'click' }, { id: 'vio', channelKey: 'violao' }];
    expect(activePreset(tijolao, applyPreset(tijolao, prefs({}), 'sem_voz'))).toBe('sem_voz');
    expect(activePreset(tijolao, applyPreset(tijolao, prefs({}), 'tudo'))).toBe('tudo');
    expect(cleanPrefs({ preset: 'sem_voz' }).preset).toBe('sem_voz');
    expect(cleanPrefs({ preset: 'outro' }).preset).toBeUndefined();
  });
  it('limpa preferências inválidas', () => {
    expect(cleanPrefs(undefined)).toEqual({ semitones: 0, rate: 1, channels: {} });
    expect(cleanPrefs({ semitones: 9, rate: 3, channels: { a: { gain: 7, muted: 1, solo: 0 } } })).toEqual({ semitones: 6, rate: 1.5, channels: { a: { gain: 1.5, muted: true, solo: false } } });
    expect(clampSemitones(-8)).toBe(-6); expect(clampRate(0.77)).toBe(0.75); expect(clampRate(0.1)).toBe(0.5);
  });
});

describe('tom do VS e da cifra', () => {
  it('distância entre tons pelo caminho mais curto, com relativo menor', () => {
    expect(keyDistance('G', 'A')).toBe(2); expect(keyDistance('G', 'F')).toBe(-2); expect(keyDistance('C', 'F#')).toBe(6);
    expect(keyDistance('Em', 'G')).toBe(0); expect(keyDistance('Am', 'Bm')).toBe(2); expect(keyDistance('G', '')).toBeNull();
  });
  it('não transpõe duas vezes: a cifra já ajustada ao link alinha com o tom do VS antes dos semitons', () => {
    // Cifra escrita em G, exibida em F (−2) para casar com o link do YouTube; o VS foi gravado em G.
    const song = { key: 'G', transpose: -2 };
    expect(vsDisplayTranspose(song, 'G', 0)).toBe(0);
    expect(vsDisplayTranspose(song, 'G', -1)).toBe(-1);
    // VS gravado em A: a cifra sobe 2 para A, e +1 leva a A#.
    expect(vsDisplayTranspose(song, 'A', 0)).toBe(2);
    expect(vsDisplayTranspose(song, 'A', 1)).toBe(3);
    // Mesmo tom do link: igual ao que já estava na tela.
    expect(vsDisplayTranspose(song, 'F', 0)).toBe(-2);
  });
  it('sem tom do VS conhecido a base é a transposição salva', () => {
    expect(vsDisplayTranspose({ key: 'G', transpose: -2 }, '', 1)).toBe(-1);
  });
  it('voltar ao original restaura exatamente e os dados salvos não mudam', () => {
    const song = Object.freeze({ key: 'G', transpose: -2 });
    vsDisplayTranspose(song, 'A', 3);
    expect(vsDisplayTranspose(song, 'A', 0)).toBe(2);
    expect(song).toEqual({ key: 'G', transpose: -2 });
  });
  it('mostra o tom original e o tom tocado', () => {
    expect(vsKeyLabel('G', 0, false)).toBe('Tom original: G');
    expect(vsKeyLabel('G', -1, false)).toBe('Tom original: G · Tocando em: F# (−1)');
    expect(vsKeyLabel('', 2, false)).toBe('Tom +2');
  });
  it('o fator de tom não depende da velocidade', () => {
    expect(pitchFactor(12 as number)).toBeCloseTo(2 ** 0.5, 6);
    expect(pitchFactor(-1)).toBeCloseTo(0.943874, 5); expect(pitchFactor(0)).toBe(1);
  });
});

describe('relógio, memória e palco', () => {
  it('a posição segue o relógio do áudio e compensa a velocidade', () => {
    expect(vsPosition(10, 100, 104, 1, 200)).toBe(14);
    expect(vsPosition(10, 100, 104, 0.75, 200)).toBe(13);
    expect(vsPosition(10, 100, 99, 1, 200)).toBe(10);
    expect(vsPosition(199, 100, 110, 1, 200)).toBe(200);
  });
  it('10 canais estéreo de 4 minutos a 48 kHz ocupam cerca de 920 MB e são reduzidos conforme o aparelho', () => {
    const stems = Array.from({ length: 10 }, () => ({ duration: 240 }));
    expect(Math.round(memoryPlan(stems, 8).bytes / 1e6)).toBe(922);
    expect(memoryPlan(stems, 8).mode).toBe('full');
    expect(memoryPlan(stems, 4).mode).toBe('mono');
    expect(memoryPlan(stems, undefined).mode).toBe('reduced');
    expect(memoryPlan(stems, 0.5).mode).toBe('refuse');
    expect(memoryPlan([{ duration: 240 }, { duration: 240 }], 2).mode).toBe('full');
    expect(memoryPlan(stems, 4).message).toContain('mono');
  });
  it('contagem regressiva configurável', () => {
    expect(countdownSeconds('off', 120)).toBe(0); expect(countdownSeconds(undefined, 120)).toBe(0);
    expect(countdownSeconds('2', 0)).toBe(2); expect(countdownSeconds('4', 0)).toBe(4);
    expect(countdownSeconds('beats', 120)).toBe(2); expect(countdownSeconds('beats', 0)).toBe(4);
    expect(countdownStep('4', 4, 3.9)).toBe(4); expect(countdownStep('4', 4, 0.2)).toBe(1); expect(countdownStep('4', 4, 0)).toBe(0);
    expect(countdownStep('beats', 2, 1.1)).toBe(3);
  });
  it('avisa quando as marcações não cabem no VS', () => {
    expect(marksFit([{ time: 10 }, { time: 180 }], 200)).toBe(true);
    expect(marksFit([{ time: 10 }, { time: 210 }], 200)).toBe(false);
    expect(marksFit(undefined, 200)).toBe(true);
  });
  it('escolhe a fonte de áudio salva quando ela ainda existe', () => {
    expect(pickSource({})).toBeNull();
    expect(pickSource({ audioUrl: 'x' })).toBe('link');
    expect(pickSource({ audioUrl: 'x', vsId: 'v' })).toBe('vs');
    expect(pickSource({ audioUrl: 'x', vsId: 'v', audioSource: 'link' })).toBe('link');
    expect(pickSource({ audioUrl: 'x', audioSource: 'vs' })).toBe('link');
    expect(pickSource({ localAudioName: 'a.mp3', audioUrl: 'x' })).toBe('file');
  });
});
