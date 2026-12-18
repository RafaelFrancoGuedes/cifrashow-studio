import Dexie, { type Table } from 'dexie';
import { supabase } from '@/integrations/supabase/client';
import type { Song } from './store';

export type AudioOrigin = 'local' | 'shared';
export type ResolvedAudio = { blob: Blob; origin: AudioOrigin; name: string; offline: boolean };
type AudioRow = { key: string; name: string; type: string; blob: Blob; updatedAt: number };

class AudioFiles extends Dexie {
  files: Table<AudioRow, string>;
  constructor() {
    super('cifrashow-audio');
    this.version(1).stores({ files: '&key,updatedAt' });
    this.files = this.table('files');
  }
}
const db = new AudioFiles();

export async function savePersonalAudio(songId: string, file: File): Promise<void> {
  await db.files.put({ key: `personal:${songId}`, name: file.name, type: file.type, blob: file, updatedAt: Date.now() });
}

export async function removePersonalAudio(songId: string): Promise<void> {
  await db.files.delete(`personal:${songId}`);
}

export async function hasPersonalAudio(songId: string): Promise<boolean> {
  return !!(await db.files.get(`personal:${songId}`));
}

/**
 * Personal audio wins. A community file is copied to this device on its first successful read,
 * so later plays do not need internet and do not spend backend transfer again.
 */
export async function resolveAudioFile(song: Pick<Song, 'id' | 'audioPath' | 'audioName' | 'localAudioName'>): Promise<ResolvedAudio | null> {
  const personal = await db.files.get(`personal:${song.id}`);
  if (personal) return { blob: personal.blob, origin: 'local', name: personal.name, offline: true };
  if (song.audioPath) {
    const key = `shared:${song.audioPath}`;
    const cached = await db.files.get(key);
    if (cached) return { blob: cached.blob, origin: 'shared', name: cached.name, offline: true };
    const { data, error } = await supabase.storage.from('song-playbacks').download(song.audioPath);
    if (error) throw new Error(navigator.onLine ? 'Não foi possível baixar o playback da comunidade.' : 'Conecte-se à internet para baixar este playback pela primeira vez.');
    const name = song.audioName || 'Playback da comunidade';
    await db.files.put({ key, name, type: data.type, blob: data, updatedAt: Date.now() });
    return { blob: data, origin: 'shared', name, offline: true };
  }
  if (song.localAudioName) throw new Error(`“${song.localAudioName}” está somente no aparelho em que foi adicionado.`);
  return null;
}
