import { noteIndex, transposeChord } from './chords';

/** Pure rules of the multitrack player (VS): channels, upload checks, mixer, key, memory and stage countdown. */
export const MAX_STEMS = 16;
export const STEM_SIZE_LIMIT = 50 * 1024 * 1024;
export const VS_SIZE_LIMIT = 300 * 1024 * 1024;
export const VS_FORMATS = ['mp3', 'wav', 'm4a', 'ogg'] as const;
export type VsFormat = (typeof VS_FORMATS)[number];
export const VS_ACCEPT = '.zip,.mp3,.m4a,.wav,.ogg,application/zip,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/ogg';

export const CHANNELS = [
  { key: 'voz_guia', label: 'Voz guia', words: ['voz guia', 'guia', 'guide', 'lead vocal', 'lead vox', 'vocal', 'voz', 'vox', 'voice'] },
  { key: 'backing_vocal', label: 'Backing vocal', words: ['backing', 'back vocal', 'bgv', 'bv', 'coro', 'coral', 'choir', 'vocais'] },
  { key: 'click', label: 'Click', words: ['click', 'clique', 'metronomo', 'metronome', 'cue'] },
  { key: 'bateria', label: 'Bateria', words: ['bateria', 'drums', 'drum', 'batera', 'kit'] },
  { key: 'percussao', label: 'Percussão', words: ['percussao', 'percussion', 'perc', 'pandeiro', 'zabumba', 'conga', 'shaker', 'loop'] },
  { key: 'baixo', label: 'Baixo', words: ['contrabaixo', 'baixo', 'bass'] },
  { key: 'violao', label: 'Violão', words: ['violao', 'acoustic', 'ac guitar', 'acustico', 'viola'] },
  { key: 'guitarra', label: 'Guitarra', words: ['guitarra', 'electric', 'guitar', 'gtr', 'eg'] },
  { key: 'teclado', label: 'Teclado', words: ['teclado', 'keys', 'keyboard', 'piano', 'synth', 'pad', 'organ', 'orgao', 'sanfona', 'acordeon'] },
  { key: 'cordas', label: 'Cordas', words: ['cordas', 'strings', 'violino', 'cello'] },
  { key: 'metais', label: 'Metais', words: ['metais', 'brass', 'horns', 'sax', 'trompete', 'trombone'] },
  { key: 'outro', label: 'Outro', words: [] as string[] },
] as const;
export type ChannelKey = (typeof CHANNELS)[number]['key'];
export const channelLabel = (key: string) => CHANNELS.find((c) => c.key === key)?.label ?? 'Outro';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function stemFormat(name: string): VsFormat | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return VS_FORMATS.find((f) => f === ext) ?? null;
}
/** Guesses the channel from the file name; an unknown name becomes a free channel that keeps the file's name. */
export function suggestChannel(fileName: string): { key: ChannelKey; label: string } {
  const base = (fileName.split('/').pop() ?? fileName);
  const name = ` ${plain(base)} `;
  let best: { key: ChannelKey; label: string; at: number; size: number } | null = null;
  for (const channel of CHANNELS) for (const word of channel.words) {
    const at = name.indexOf(` ${word} `);
    // The longest word wins ("contrabaixo" over "baixo", "back vocal" over "vocal"), then the earliest.
    if (at >= 0 && (!best || word.length > best.size || (word.length === best.size && at < best.at))) best = { key: channel.key, label: channel.label, at, size: word.length };
  }
  if (best) return { key: best.key, label: best.label };
  return { key: 'outro', label: base.replace(/\.[a-z0-9]+$/i, '').slice(0, 60).trim() || 'Outro' };
}

export type StemDraft = { name: string; size: number; duration: number; channelKey: string; label: string };
export type StemCheck = { errors: string[]; warnings: string[] };
const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
/** Errors block the upload; warnings ask the musician to confirm. */
export function checkStems(stems: StemDraft[]): StemCheck {
  const errors: string[] = []; const warnings: string[] = [];
  if (!stems.length) errors.push('Escolha pelo menos um arquivo de áudio.');
  if (stems.length > MAX_STEMS) errors.push(`Um VS pode ter no máximo ${MAX_STEMS} canais; foram escolhidos ${stems.length}.`);
  let total = 0;
  for (const stem of stems) {
    total += stem.size;
    if (!stemFormat(stem.name)) errors.push(`“${stem.name}” não é MP3, WAV, M4A ou OGG.`);
    else if (stem.size <= 0) errors.push(`“${stem.name}” está vazio.`);
    else if (stem.size > STEM_SIZE_LIMIT) errors.push(`“${stem.name}” passa de ${mb(STEM_SIZE_LIMIT)}. Converta para MP3 ou OGG.`);
    if (!stem.label.trim()) errors.push(`Dê um nome ao canal de “${stem.name}”.`);
    else if (stem.label.trim().length > 60) errors.push(`O nome do canal de “${stem.name}” deve ter até 60 letras.`);
    if (stem.duration <= 0 && stemFormat(stem.name)) errors.push(`Não foi possível ler o áudio de “${stem.name}”.`);
  }
  if (total > VS_SIZE_LIMIT) errors.push(`O VS inteiro deve ter até ${mb(VS_SIZE_LIMIT)}; este tem ${mb(total)}. Converta os canais para MP3 ou OGG.`);
  const names = new Map<string, number>();
  for (const stem of stems) { const k = `${stem.channelKey}|${plain(stem.label)}`; names.set(k, (names.get(k) ?? 0) + 1); }
  for (const [k, n] of names) if (n > 1) errors.push(`Há ${n} canais iguais (“${stems.find((s) => `${s.channelKey}|${plain(s.label)}` === k)?.label.trim()}”). Mude o nome de um deles.`);
  const lengths = stems.map((s) => s.duration).filter((d) => d > 0);
  if (lengths.length > 1 && Math.max(...lengths) - Math.min(...lengths) > 0.5) warnings.push(`Os canais têm durações diferentes (de ${Math.min(...lengths).toFixed(1).replace('.', ',')} s a ${Math.max(...lengths).toFixed(1).replace('.', ',')} s). Eles começam juntos, mas confira se são da mesma gravação.`);
  if (stems.some((s) => stemFormat(s.name) === 'wav')) warnings.push('Arquivos WAV são pesados para enviar e guardar. MP3 ou OGG soam igual no ensaio e ocupam bem menos.');
  return { errors, warnings };
}

export type ChannelMix = { gain: number; muted: boolean; solo: boolean };
export type MixerPreset = 'tudo' | 'sem_voz' | 'so_base';
export type VsPrefs = { semitones: number; rate: number; channels: Record<string, ChannelMix>; master?: number; preset?: MixerPreset };
export const DEFAULT_MIX: ChannelMix = { gain: 1, muted: false, solo: false };
export const DEFAULT_PREFS: VsPrefs = { semitones: 0, rate: 1, channels: {} };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampSemitones = (n: number) => clamp(Math.round(Number.isFinite(n) ? n : 0), -6, 6);
/** 0.50x to 1.50x in steps of 0.05. */
export const clampRate = (n: number) => clamp(Math.round((Number.isFinite(n) ? n : 1) * 20) / 20, 0.5, 1.5);
export function cleanPrefs(raw: unknown): VsPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<VsPrefs>;
  const channels: Record<string, ChannelMix> = {};
  for (const [id, mix] of Object.entries(p.channels && typeof p.channels === 'object' ? p.channels : {})) {
    if (!mix || typeof mix !== 'object') continue;
    channels[id] = { gain: clamp(Number.isFinite(mix.gain) ? mix.gain : 1, 0, 1.5), muted: !!mix.muted, solo: !!mix.solo };
  }
  return { semitones: clampSemitones(p.semitones ?? 0), rate: clampRate(p.rate ?? 1), channels, ...(typeof p.master === 'number' && Number.isFinite(p.master) ? { master: clamp(p.master, 0, 1.5) } : {}), ...(p.preset === 'tudo' || p.preset === 'sem_voz' || p.preset === 'so_base' ? { preset: p.preset } : {}) };
}
export const mixOf = (prefs: VsPrefs, id: string): ChannelMix => prefs.channels[id] ?? DEFAULT_MIX;
/** Mixing-desk rule: a muted channel is silent; when any channel is in solo, only the solo ones sound. */
export function channelGains(ids: string[], prefs: VsPrefs): Record<string, number> {
  const anySolo = ids.some((id) => mixOf(prefs, id).solo);
  const out: Record<string, number> = {};
  for (const id of ids) { const m = mixOf(prefs, id); out[id] = m.muted || (anySolo && !m.solo) ? 0 : m.gain; }
  return out;
}
export type Preset = 'tudo' | 'sem_voz' | 'so_base' | 'sem_canal';
type StemRef = { id: string; channelKey: string };
/** Quick mixes. Volumes are kept; only mute and solo change. */
export function applyPreset(stems: StemRef[], prefs: VsPrefs, preset: Preset, stemId?: string): VsPrefs {
  const channels: Record<string, ChannelMix> = {};
  for (const stem of stems) {
    const muted = preset === 'sem_voz' ? stem.channelKey === 'voz_guia'
      : preset === 'so_base' ? !['bateria', 'baixo', 'click'].includes(stem.channelKey)
      : preset === 'sem_canal' ? stem.id === stemId : false;
    channels[stem.id] = { gain: mixOf(prefs, stem.id).gain, muted, solo: false };
  }
  const { preset: _previous, ...rest } = prefs;
  return preset === 'sem_canal' ? { ...rest, channels } : { ...rest, channels, preset };
}

/**
 * Which quick mix the channels currently match, for lighting its button.
 * Derived from the real mute/solo state, so a manual channel change turns
 * the preset off (custom mix); the stored preset only breaks ties when two
 * presets produce the same mix (e.g. "sem voz" on a VS with no guide voice
 * sounds exactly like "tudo ligado").
 */
export function activePreset(stems: StemRef[], prefs: VsPrefs): MixerPreset | null {
  if (!stems.length) return null;
  const matches = (preset: MixerPreset) => {
    const expected = applyPreset(stems, prefs, preset).channels;
    return stems.every((stem) => {
      const now = mixOf(prefs, stem.id); const want = expected[stem.id];
      return !!want && now.muted === want.muted && now.solo === want.solo;
    });
  };
  const found = (['sem_voz', 'so_base', 'tudo'] as MixerPreset[]).filter(matches);
  if (!found.length) return null;
  return prefs.preset && found.includes(prefs.preset) ? prefs.preset : (found[0] ?? null);
}

const root = (key: string): number => {
  const m = key.trim().match(/^([A-G][#b]?)(.*)$/);
  if (!m) return -1;
  const i = noteIndex(m[1] ?? '');
  if (i < 0) return -1;
  // A minor key is compared through its relative major, so Em and G count as the same key.
  return /^m(?!aj)/.test(m[2] ?? '') ? (i + 3) % 12 : i;
};
/** Semitones from one key to another, by the shortest way (-5 to +6); null when a key is unknown. */
export function keyDistance(from: string, to: string): number | null {
  const a = root(from), b = root(to);
  if (a < 0 || b < 0) return null;
  const d = (b - a + 12) % 12;
  return d > 6 ? d - 12 : d;
}
/**
 * How much the sheet is transposed on screen while the VS plays. The library sheet may already be transposed to match
 * a link in another key, so the saved transpose is NOT added: the sheet is first aligned with the key the VS was
 * recorded in and only then moved by the semitones chosen in the player. Nothing saved is rewritten.
 * Without a known VS key the saved transpose is the base.
 */
export function vsDisplayTranspose(song: { key: string; transpose: number }, vsKey: string, semitones: number): number {
  const base = keyDistance(song.key, vsKey);
  return (base ?? song.transpose) + clampSemitones(semitones);
}
export function vsKeyLabel(vsKey: string, semitones: number, flats: boolean): string {
  const s = clampSemitones(semitones);
  if (!vsKey.trim() || keyDistance(vsKey, vsKey) === null) return s === 0 ? 'Tom original' : `Tom ${s > 0 ? '+' : '−'}${Math.abs(s)}`;
  return s === 0 ? `Tom original: ${vsKey}` : `Tom original: ${vsKey} · Tocando em: ${transposeChord(vsKey, s, flats)} (${s > 0 ? '+' : '−'}${Math.abs(s)})`;
}
/** Pitch factor the shifter must apply so the key moves by `semitones` whatever the playback speed. */
export const pitchFactor = (semitones: number) => 2 ** (clampSemitones(semitones) / 12);

/** Position in the song (in 1.00x song seconds) from the audio hardware clock. */
export function vsPosition(offset: number, startedAt: number, clock: number, rate: number, duration: number): number {
  return clamp(offset + Math.max(0, clock - startedAt) * rate, 0, Math.max(0, duration));
}

export type MemoryPlan = { mode: 'full' | 'mono' | 'reduced' | 'refuse'; bytes: number; budget: number; message: string };
const bytesOf = (stems: { duration: number }[], rate: number, channels: number) => stems.reduce((sum, s) => sum + Math.ceil(s.duration * rate) * 4 * channels, 0);
/**
 * Decoded audio is uncompressed: 10 stereo channels of 4 minutes at 48 kHz take about 920 MB.
 * The plan keeps the VS inside what the device can hold: stereo, then every channel in mono, then mono at 24 kHz.
 * `deviceGb` comes from the browser when it tells; phones that do not tell are treated as 2 GB.
 */
export function memoryPlan(stems: { duration: number }[], deviceGb: number | undefined, sampleRate = 48000): MemoryPlan {
  const gb = deviceGb && deviceGb > 0 ? deviceGb : 2;
  const budget = Math.round(gb * 1024 * 1024 * 1024 * 0.2);
  const full = bytesOf(stems, sampleRate, 2);
  if (full <= budget) return { mode: 'full', bytes: full, budget, message: '' };
  const mono = bytesOf(stems, sampleRate, 1);
  if (mono <= budget) return { mode: 'mono', bytes: mono, budget, message: 'Este VS é grande para a memória do aparelho: os canais vão tocar em mono.' };
  const reduced = bytesOf(stems, 24000, 1);
  if (reduced <= budget) return { mode: 'reduced', bytes: reduced, budget, message: 'Este VS é grande para a memória do aparelho: vai tocar em mono, com qualidade reduzida.' };
  return { mode: 'refuse', bytes: reduced, budget, message: 'Este VS é grande demais para a memória deste aparelho. Use menos canais ou uma música mais curta.' };
}

export type Countdown = 'off' | '2' | '4' | 'beats';
export const COUNTDOWNS: { value: Countdown; label: string }[] = [
  { value: 'off', label: 'Sem contagem' }, { value: '2', label: '2 segundos' }, { value: '4', label: '4 segundos' }, { value: 'beats', label: '4 tempos (BPM)' },
];
/** Seconds to wait before the song starts; four beats need the song's BPM and fall back to 4 seconds. */
export function countdownSeconds(setting: Countdown | undefined, bpm: number | undefined): number {
  if (!setting || setting === 'off') return 0;
  if (setting === '2') return 2;
  if (setting === '4') return 4;
  return bpm && bpm >= 30 && bpm <= 300 ? Math.round((4 * 60 / bpm) * 100) / 100 : 4;
}
/** What the countdown shows: 4, 3, 2, 1 for beats and whole seconds otherwise. */
export function countdownStep(setting: Countdown, total: number, left: number): number {
  if (total <= 0 || left <= 0) return 0;
  const steps = setting === 'beats' ? 4 : Math.round(total);
  return Math.min(steps, Math.max(1, Math.ceil((left / total) * steps)));
}

/** True when every mark falls inside the audio; marks made on a longer recording need "mover tudo". */
export function marksFit(marks: { time: number }[] | undefined, duration: number): boolean {
  if (!marks?.length || duration <= 0) return true;
  return marks.every((m) => m.time < duration);
}

export const OCCASIONS = ['Barzinho', 'Casamento', 'Aniversário', 'Louvor', 'Piseiro', 'Pagode', 'MPB', 'Flashback'] as const;

export type AudioSource = 'vs' | 'link' | 'file';
/** Which audio a song plays: the saved choice when it still exists, else VS, then a file, then the link. */
export function pickSource(song: { vsId?: string; audioSource?: AudioSource; audioUrl?: string; audioPath?: string; localAudioName?: string }): AudioSource | null {
  const has = { vs: !!song.vsId, file: !!(song.audioPath || song.localAudioName), link: !!song.audioUrl };
  if (song.audioSource && has[song.audioSource]) return song.audioSource;
  return has.vs ? 'vs' : has.file ? 'file' : has.link ? 'link' : null;
}
