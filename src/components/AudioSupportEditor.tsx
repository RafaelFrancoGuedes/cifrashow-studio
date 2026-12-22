import { useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { HardDrive, LoaderCircle, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useAccount } from './AccountSync';
import { supabase } from '@/integrations/supabase/client';
import { removePersonalAudio, savePersonalAudio } from '@/lib/audio-files';
import { AUDIO_ACCEPT, LOCAL_AUDIO_LIMIT, SHARED_AUDIO_LIMIT, audioExtension, audioFileProblem, audioFilesOf, audioMime, formatAudioSize, parseAudioLink, withoutAudio, type AudioFilesInfo } from '@/lib/audio-support';
import { contributePlayback } from '@/lib/catalog-audio.functions';
import { actions, storage, uid, type Song } from '@/lib/store';
import { useShareSong } from '@/hooks/use-share-song';

/** One compact block of the reader menu: a link, the community playback and the personal file of this device. Every change is saved at once. */
export function AudioSupportEditor({ song }: { song: Song }) {
  const { user } = useAccount();
  const contribute = useServerFn(contributePlayback);
  const share = useShareSong();
  const sharedInput = useRef<HTMLInputElement>(null);
  const localInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'shared' | 'local'>('');
  const [link, setLink] = useState(song.audioUrl ?? '');
  const songId = song.id;
  const files = audioFilesOf(song);
  const typed = link.trim();
  const parsed = typed ? parseAudioLink(typed) : null;
  const linkChanged = typed !== (song.audioUrl ?? '');

  // Swaps the saved song's audio fields, starting from what is saved now so nothing else is lost.
  const store = (change: (now: Song) => { url: string; files: AudioFilesInfo }) => {
    const now = storage.snapshot().songs.find((s) => s.id === songId);
    if (!now) return;
    const next = change(now);
    actions.replaceSong({ ...withoutAudio(now), ...(next.url ? { audioUrl: next.url } : {}), ...next.files });
  };
  const onFiles = (next: AudioFilesInfo) => store((now) => ({ url: now.audioUrl ?? '', files: next }));
  const saveLink = () => {
    if (typed && !parsed) { toast.error('Confira o link: use um link do YouTube ou direto para um arquivo MP3, M4A, WAV ou OGG.'); return; }
    store((now) => ({ url: typed, files: audioFilesOf(now) }));
    // A link is shared with the other musicians when the sheet has (or gets) its catalog entry.
    if (typed) void share(songId);
    toast.success(typed ? 'Link salvo' : 'Link removido');
  };
  const ensureCatalog = () => share(songId);

  const shareFile = async (file: File) => {
    const problem = audioFileProblem(file, SHARED_AUDIO_LIMIT);
    if (problem) { toast.error(problem); return; }
    if (!user) { toast.error('Entre na sua conta para compartilhar um playback.'); return; }
    setBusy('shared');
    let path = '';
    try {
      const catalogId = await ensureCatalog();
      if (!catalogId) throw new Error('Salve a cifra com título e acordes antes de compartilhar o playback.');
      path = `${user.id}/${catalogId}/${uid()}.${audioExtension(file.name)}`;
      const sent = await supabase.storage.from('song-playbacks').upload(path, file, { contentType: audioMime(file) });
      if (sent.error) { path = ''; throw new Error('Não foi possível enviar o arquivo. Confira a conexão e tente de novo.'); }
      const result = await contribute({ data: { catalogId, path, fileName: file.name.slice(0, 160), size: file.size } });
      if (result.status === 'exists') {
        await supabase.storage.from('song-playbacks').remove([path]);
        const { audioSize: _size, ...rest } = files; void _size;
        onFiles({ ...rest, audioPath: result.path, audioName: result.name });
        toast.info('Esta cifra já tinha um playback da comunidade. Guarde a sua versão só neste aparelho.');
      } else {
        onFiles({ ...files, audioPath: path, audioName: file.name, audioSize: file.size });
        toast.success('Playback compartilhado com todos os músicos');
      }
    } catch (cause) {
      if (path) void supabase.storage.from('song-playbacks').remove([path]);
      toast.error(cause instanceof Error && cause.message ? cause.message : 'Não foi possível compartilhar o playback agora.');
    } finally { setBusy(''); }
  };

  const keepFile = async (file: File) => {
    const problem = audioFileProblem(file, LOCAL_AUDIO_LIMIT);
    if (problem) { toast.error(problem); return; }
    setBusy('local');
    try {
      await savePersonalAudio(songId, file);
      onFiles({ ...files, localAudioName: file.name, localAudioSize: file.size });
    } catch { toast.error('Não foi possível guardar o áudio neste aparelho.'); }
    finally { setBusy(''); }
  };

  const removeLocal = async () => {
    await removePersonalAudio(songId).catch(() => {});
    const { localAudioName: _name, localAudioSize: _size, ...rest } = files; void _name; void _size;
    onFiles(rest);
  };

  const pick = (handler: (file: File) => Promise<void>) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (file) void handler(file);
  };

  return (
    <section aria-label="Áudio de apoio" className="space-y-3 rounded-xl border bg-card p-3">
      <div>
        <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); saveLink(); }}>
          <Input aria-label="Link do YouTube ou do áudio" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link do YouTube ou de um áudio" maxLength={2000} />
          {linkChanged && <Button size="sm" className="h-9">Salvar link</Button>}
        </form>
        {typed && <p className={parsed ? 'mt-1 text-xs text-muted-foreground' : 'mt-1 text-xs text-destructive'}>
          {parsed ? (parsed.kind === 'youtube' ? 'Vídeo do YouTube reconhecido. Precisa de internet para tocar.' : 'Link de áudio reconhecido. Precisa de internet para tocar.') : 'Use um link https do YouTube ou direto para um arquivo MP3, M4A, WAV ou OGG.'}
        </p>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold"><Users className="size-4 shrink-0" /> Playback da comunidade</p>
          <p className="truncate text-xs text-muted-foreground">{files.audioPath ? `${files.audioName || 'Playback'}${files.audioSize ? ` · ${formatAudioSize(files.audioSize)}` : ''}` : 'Até 8 MB. Fica para todos os músicos.'}</p>
        </div>
        {!files.audioPath && <Button type="button" size="sm" variant="secondary" disabled={!!busy} onClick={() => sharedInput.current?.click()}>{busy === 'shared' ? <LoaderCircle className="animate-spin" /> : null} Enviar</Button>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold"><HardDrive className="size-4 shrink-0" /> Só neste aparelho</p>
          <p className="truncate text-xs text-muted-foreground">{files.localAudioName ? `${files.localAudioName}${files.localAudioSize ? ` · ${formatAudioSize(files.localAudioSize)}` : ''}` : 'Outro tom ou a sua versão, até 40 MB.'}</p>
        </div>
        {files.localAudioName
          ? <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => void removeLocal()}><Trash2 /> Remover</Button>
          : <Button type="button" size="sm" variant="secondary" disabled={!!busy} onClick={() => localInput.current?.click()}>{busy === 'local' ? <LoaderCircle className="animate-spin" /> : null} Escolher</Button>}
      </div>
      <input ref={sharedInput} type="file" accept={AUDIO_ACCEPT} className="hidden" aria-label="Arquivo do playback da comunidade" onChange={pick(shareFile)} />
      <input ref={localInput} type="file" accept={AUDIO_ACCEPT} className="hidden" aria-label="Arquivo de áudio só neste aparelho" onChange={pick(keepFile)} />
    </section>
  );
}
