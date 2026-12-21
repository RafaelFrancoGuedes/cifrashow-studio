import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { actions, newSong, storage, type Song } from './store';
import { duplicateSong, normalize } from './music-rules';
import { artistKey } from './catalog';

/** Song chosen in a list: known title/artist, its shared catalog entry when there is one, and every page that has it, best first. */
export type ImportItem = { title: string; artist: string; sources: string[]; catalogId?: string };
export type JobStatus = 'waiting' | 'importing' | 'done' | 'skipped' | 'error';
export type Job = ImportItem & { key: string; status: JobStatus; message?: string; songId?: string };
type Extracted = { title: string; artist: string; key: string; capo: number; bpm: number; content: string; sourceUrl: string; catalogId?: string; audioUrl?: string; audioPath?: string; audioName?: string; audioSize?: number; audioMarks?: { line: number; time: number }[] };
export type Extract = (input: { data: { url?: string; catalogId?: string; title?: string; artist?: string } }) => Promise<{ song: Extracted | null; error: string | null }>;

export const itemKey = (title: string, artist: string) => `${normalize(title)}|${artistKey(artist)}`;
/** The library song matching a found song, if it was already saved. */
export const inLibrary = (songs: Song[], title: string, artist: string) => duplicateSong(songs, title, artist) ?? songs.find((s) => normalize(s.title) === normalize(title) && artistKey(s.artist) === artistKey(artist));

/** Saves an imported sheet unless the same song is already in the library (the user's edits win). */
export function saveImported(data: Partial<Song>): { id: string; existed: boolean } {
  const existing = inLibrary(storage.snapshot().songs, data.title ?? '', data.artist ?? '');
  if (existing) return { id: existing.id, existed: true };
  const song = newSong(data); actions.saveSong(song); return { id: song.id, existed: false };
}

const CONCURRENCY = 3;
let jobs: Job[] = [];
let stopped = false;
let extract: Extract | null = null;
let active = 0;
const listeners = new Set<() => void>();
const emit = () => { jobs = [...jobs]; listeners.forEach((l) => l()); };
const patch = (key: string, p: Partial<Job>) => { jobs = jobs.map((j) => (j.key === key ? { ...j, ...p } : j)); emit(); };

async function run(job: Job) {
  const existing = inLibrary(storage.snapshot().songs, job.title, job.artist);
  if (existing) { patch(job.key, { status: 'skipped', songId: existing.id, message: 'Já estava na biblioteca' }); return; }
  patch(job.key, { status: 'importing' });
  let message = 'Não foi possível importar.';
  const targets = [...(job.catalogId ? [{ catalogId: job.catalogId }] : []), ...job.sources.slice(0, 3).map((url) => ({ url }))];
  for (const target of targets) {
    if (stopped || !extract) { message = 'Cancelada'; break; }
    try {
      const r = await extract({ data: { ...target, ...(job.title ? { title: job.title } : {}), ...(job.artist ? { artist: job.artist } : {}) } });
      if (r.song) { const saved = saveImported(r.song); patch(job.key, { status: saved.existed ? 'skipped' : 'done', songId: saved.id, message: saved.existed ? 'Já estava na biblioteca' : 'Salva' }); return; }
      message = r.error ?? message;
      if (/créditos/.test(message)) { stopped = true; break; }
    } catch { message = 'Sem conexão ou sessão expirada.'; }
  }
  patch(job.key, { status: 'error', message });
}
function pump() {
  while (!stopped && active < CONCURRENCY) {
    const next = jobs.find((j) => j.status === 'waiting');
    if (!next) break;
    active++;
    void run(next).finally(() => {
      active--;
      if (!stopped) pump();
      if (active === 0 && !jobs.some((j) => j.status === 'waiting' || j.status === 'importing')) {
        const done = jobs.filter((j) => j.status === 'done').length; const failed = jobs.filter((j) => j.status === 'error').length;
        if (jobs.length > 1) toast.success(`Download concluído: ${done} nova${done === 1 ? '' : 's'}${failed ? `, ${failed} com erro` : ''}.`);
      }
    });
  }
}

export const importQueue = {
  /** Adds songs to the download line; songs already queued or saved are not downloaded again. */
  add(items: ImportItem[], fn: Extract) {
    extract = fn; stopped = false;
    const busy = (k: string) => jobs.some((j) => j.key === k && (j.status === 'waiting' || j.status === 'importing' || j.status === 'done'));
    const fresh = new Map<string, Job>();
    for (const i of items) { const key = itemKey(i.title, i.artist); if ((i.sources.length || i.catalogId) && !busy(key) && !fresh.has(key)) fresh.set(key, { ...i, key, status: 'waiting' }); }
    jobs = [...jobs.filter((j) => !fresh.has(j.key)), ...fresh.values()];
    emit(); pump();
  },
  stop() { stopped = true; jobs = jobs.map((j) => (j.status === 'waiting' ? { ...j, status: 'error', message: 'Cancelada' } : j)); emit(); },
  clear() { jobs = jobs.filter((j) => j.status === 'waiting' || j.status === 'importing'); emit(); },
  snapshot: () => jobs,
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const EMPTY: Job[] = [];
export function useImportJobs(): Job[] { return useSyncExternalStore(subscribe, () => jobs, () => EMPTY); }
export function queueProgress(list: Job[]) {
  const finished = list.filter((j) => j.status !== 'waiting' && j.status !== 'importing').length;
  return { total: list.length, finished, running: list.some((j) => j.status === 'waiting' || j.status === 'importing'), done: list.filter((j) => j.status === 'done').length, failed: list.filter((j) => j.status === 'error').length };
}
