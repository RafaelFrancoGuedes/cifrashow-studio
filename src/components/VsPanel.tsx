/**
 * VsPanel — seção de VS multipista na tela da cifra (CifraShow).
 *
 * Destino no repo: src/components/VsPanel.tsx
 * Stack: TanStack Start + React 19 + Tailwind. Sem libs novas além de
 * lucide-react e do Button existente (@/components/ui/button).
 *
 * ── Contrato assumido com o integrador ─────────────────────────────────────
 * Como as assinaturas exatas de algumas funções ainda serão fechadas na
 * integração, este painel foi escrito de forma defensiva (normaliza as
 * respostas) e assume o seguinte:
 *
 * '@/lib/vs-client'
 *   listSongVs(songId)            -> VsRecord[] (cada registro pode trazer
 *                                    `stems: VsStemRecord[]`; também aceito
 *                                    { vs, stems }[]). Erro de autenticação
 *                                    (401/auth/login na mensagem) vira o
 *                                    aviso "entre na sua conta".
 *   unzipStems(file)              -> File[] (também aceito { file, name }[],
 *                                    { blob, name }[] ou { files/stems: [] }).
 *   audioDuration(file)           -> segundos (number; aceito { duration }).
 *   uploadVs(payload)             -> VsRecord criado (ou { vs, stems } / id).
 *                                    payload = {
 *                                      songId, name, title, artist,
 *                                      originalKey, key, bpm (number | null),
 *                                      files: [{ file, channelKey, label,
 *                                                duration }],
 *                                      stems: StemDraftPayload[],
 *                                      rightsConfirmed: true,
 *                                      onProgress(progresso),
 *                                    }
 *                                    onProgress recebe { phase, completed,
 *                                    total, percent } com percent em 0–100.
 *   deleteVs(vsId)                -> remove o VS e seus canais.
 *   cacheVsOffline(vs, stems)     -> baixa o VS para uso offline.
 *   removeVsOffline(vsId)         -> apaga a cópia offline.
 *   isVsOffline(vsId, stems)      -> boolean (aceito { offline: boolean }).
 *   VsRecord: campos lidos de forma tolerante — id, name/title, originalKey/
 *   key, bpm, totalSizeBytes/sizeBytes/size, durationSec/duration,
 *   createdAt, stems. VsStemRecord idem para tamanho/duração de cada canal.
 *
 * '@/lib/vs'
 *   CHANNELS                      -> [{ key, label }]
 *   suggestChannel(fileName)      -> { key, label }
 *   checkStems(drafts)            -> { errors, warnings } (strings ou
 *                                    { message }). drafts = StemDraftPayload[]
 *                                    (ver tipo abaixo; inclui aliases
 *                                    size/duration/channel por tolerância).
 *   applyPreset(stems, prefs, preset) -> novo VsPrefs.
 *                                    preset ∈ 'sem_voz' | 'so_base' |
 *                                    'tudo'. Se a lib usar outros nomes,
 *                                    basta mapear em PRESETS abaixo.
 *   cleanPrefs(prefs)             -> VsPrefs limpo (um argumento só).
 *   clampSemitones(n) / clampRate(n) -> number dentro da faixa.
 *   VsPrefs = { semitones, rate, master?, channels }, com channels
 *   indexado pelo **id do canal** (vsState.stems[].id) e
 *   { gain (0–1.5), muted, solo } por canal.
 *
 * '@/lib/store'
 *   Song { id, title, artist, key, bpm, transpose, vsId?, vsPrefs?,
 *          audioSource? } e actions.patchSong(id, partial).
 *   audioSource: 'vs' para VS; 'link' para link/arquivo (valor assumido —
 *   se a store usar outro, trocar em SOURCE_LINK).
 *   Excluir o VS selecionado limpa com patchSong(id, { vsId: undefined }).
 *
 * '@/components/AudioPlayer'
 *   useAudio() com playing/toggle/close/rate/setRate e os novos
 *   openVs(song, vs, stems) e vsState { vsId, songId,
 *   stems: { id, channelKey, label }[], prefs, setPrefs, master,
 *   setMaster, pitchSupported } | null.
 *   O tom vive em prefs.semitones (fonte única): mudar o tom é
 *   setPrefs({ ...prefs, semitones }) — não há setSemitones no player.
 *   A velocidade do VS usa o rate/setRate globais do player.
 *   O master faz parte de VsPrefs (master?) e é persistido junto.
 *   Se o VS ativo é o desta música, quem diz é vsState.songId/vsId.
 *
 * Persistência: toda mudança no mixer (canais, preset, tom, velocidade)
 * grava actions.patchSong(song.id, { vsPrefs }) com debounce curto.
 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  Check,
  Download,
  FileArchive,
  Gauge,
  Layers,
  Loader2,
  Lock,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAudio } from '@/components/AudioPlayer'
import { actions, type Song } from '@/lib/store'
import {
  CHANNELS,
  activePreset,
  applyPreset,
  checkStems,
  clampRate,
  clampSemitones,
  cleanPrefs,
  suggestChannel,
  type VsPrefs,
} from '@/lib/vs'
import {
  audioDuration,
  cacheVsOffline,
  deleteVs,
  getOfflineVs,
  isVsOffline,
  listSongVs,
  removeVsOffline,
  unzipStems,
  uploadVs,
  type VsRecord,
  type VsStemRecord,
} from '@/lib/vs-client'

/* ------------------------------------------------------------------ tipos */

type SongPatch = Parameters<typeof actions.patchSong>[1]

const SOURCE_VS = 'vs'
const SOURCE_LINK = 'link'

const PRESETS = [
  { key: 'sem_voz', label: 'Sem voz guia' },
  { key: 'so_base', label: 'Só base' },
  { key: 'tudo', label: 'Tudo ligado' },
] as const

/** Canal em conferência, antes do envio. */
export interface StemDraft {
  /** Id local, só para a tela de conferência. */
  localId: string
  file: File
  /** Nome editável do canal (sem extensão, por padrão). */
  name: string
  fileName: string
  channelKey: string
  channelLabel: string
  durationSec: number | null
  sizeBytes: number
}

/** Forma enviada para checkStems/uploadVs (com aliases por tolerância). */
function draftPayload(draft: StemDraft) {
  // checkStems espera duration: number — duração ilegível vira 0 (e a
  // conferência local já bloqueia o envio nesse caso).
  const duration = draft.durationSec ?? 0
  return {
    file: draft.file,
    // name = nome do arquivo (com extensão); label = nome editável do canal.
    name: draft.fileName,
    label: draft.name.trim() || stripExtension(draft.fileName),
    fileName: draft.fileName,
    type: draft.file.type,
    channelKey: draft.channelKey,
    channel: draft.channelKey,
    channelLabel: draft.channelLabel,
    durationSec: duration,
    duration,
    durationSeconds: duration,
    sizeBytes: draft.sizeBytes,
    size: draft.sizeBytes,
  }
}

/** VS já normalizado para a lista, independente do formato cru da lib. */
interface VsListItem {
  id: string
  name: string
  originalKey?: string
  bpm: number | null
  totalSizeBytes: number | null
  durationSec: number | null
  createdAt?: string
  stems: VsStemRecord[]
  raw: VsRecord
}

interface ChannelOption {
  key: string
  label: string
}

/* ------------------------------------------------------- helpers genéricos */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null
}

function pickString(
  obj: Record<string, unknown> | null,
  keys: string[],
): string | undefined {
  if (!obj) return undefined
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'string' && value.trim() !== '') return value
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return undefined
}

function pickNumber(
  obj: Record<string, unknown> | null,
  keys: string[],
): number | null {
  if (!obj) return null
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value.replace(',', '.'))
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

function pickArray(
  obj: Record<string, unknown> | null,
  keys: string[],
): unknown[] | null {
  if (!obj) return null
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[]
  }
  return null
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  const record = asRecord(error)
  const message = pickString(record, ['message', 'error', 'detail'])
  if (message) return message
  if (typeof error === 'string' && error.trim() !== '') return error
  return 'Algo deu errado. Tente de novo.'
}

function isAuthError(error: unknown): boolean {
  const record = asRecord(error)
  const status = pickNumber(record, ['status', 'statusCode', 'code'])
  if (status === 401 || status === 403) return true
  return /auth|unauthor|login|log in|logad[oa]|401|jwt|session|sess[aã]o|entrar na conta|not authenticated/i.test(
    errorMessage(error),
  )
}

const numberFmt = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${numberFmt.format(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${numberFmt.format(bytes / (1024 * 1024))} MB`
  return `${numberFmt.format(bytes / (1024 * 1024 * 1024))} GB`
}

function formatDuration(totalSec: number | null | undefined): string {
  if (totalSec === null || totalSec === undefined || !Number.isFinite(totalSec)) {
    return '—'
  }
  const sec = Math.max(0, Math.round(totalSec))
  const min = Math.floor(sec / 60)
  const rest = sec % 60
  return `${min}:${String(rest).padStart(2, '0')}`
}

function formatRate(rate: number): string {
  return `${rate.toFixed(2).replace('.', ',')}×`
}

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || fileName
}

function isZipFile(file: File): boolean {
  return (
    /\.zip$/i.test(file.name) ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed'
  )
}

/* ------------------------------------------- normalização das respostas */

function normalizeChannelOptions(): ChannelOption[] {
  const raw = CHANNELS as unknown
  if (!Array.isArray(raw)) return []
  const options: ChannelOption[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim() !== '') {
      options.push({ key: item, label: item })
      continue
    }
    const record = asRecord(item)
    const key = pickString(record, ['key', 'id', 'value'])
    if (!key) continue
    options.push({ key, label: pickString(record, ['label', 'name']) ?? key })
  }
  return options
}

function stemSizeBytes(stem: unknown): number {
  return (
    pickNumber(asRecord(stem), ['sizeBytes', 'size_bytes', 'size', 'bytes']) ?? 0
  )
}

function stemDurationSec(stem: unknown): number | null {
  return pickNumber(asRecord(stem), [
    'durationSec',
    'duration_sec',
    'durationSeconds',
    'duration',
  ])
}

function normalizeVsEntry(entry: unknown, index: number): VsListItem | null {
  const entryRecord = asRecord(entry)
  if (!entryRecord) return null

  // Aceita o registro direto ou embrulhado em { vs } / { record } / { data }.
  const wrapped =
    asRecord(entryRecord['vs']) ??
    asRecord(entryRecord['record']) ??
    asRecord(entryRecord['data'])
  const record = wrapped ?? entryRecord

  const stemsRaw =
    pickArray(entryRecord, ['stems', 'channels', 'vs_stems']) ??
    pickArray(record, ['stems', 'channels', 'vs_stems']) ??
    []
  const stems = stemsRaw as VsStemRecord[]

  const id = pickString(record, ['id', 'vsId', 'vs_id']) ?? `vs-${index + 1}`
  const name =
    pickString(record, ['name', 'title', 'label']) ?? `VS ${index + 1}`

  const declaredSize = pickNumber(record, [
    'totalSizeBytes',
    'total_size_bytes',
    'sizeBytes',
    'size_bytes',
    'size',
  ])
  const stemsSize = stems.reduce((sum, stem) => sum + stemSizeBytes(stem), 0)
  const totalSizeBytes = declaredSize ?? (stemsSize > 0 ? stemsSize : null)

  const declaredDuration = pickNumber(record, [
    'durationSec',
    'duration_sec',
    'durationSeconds',
    'duration',
  ])
  const stemsDuration = stems.reduce<number | null>((max, stem) => {
    const duration = stemDurationSec(stem)
    if (duration === null) return max
    return max === null ? duration : Math.max(max, duration)
  }, null)

  const originalKey = pickString(record, ['originalKey', 'original_key', 'key'])
  const createdAt = pickString(record, ['createdAt', 'created_at'])
  return {
    id,
    name,
    ...(originalKey ? { originalKey } : {}),
    bpm: pickNumber(record, ['bpm']),
    totalSizeBytes,
    durationSec: declaredDuration ?? stemsDuration,
    ...(createdAt ? { createdAt } : {}),
    stems,
    raw: record as unknown as VsRecord,
  }
}

function normalizeVsList(result: unknown): VsListItem[] {
  const record = asRecord(result)
  if (record && 'error' in record && record['error']) {
    throw record['error']
  }
  const list = Array.isArray(result)
    ? result
    : (pickArray(record, ['items', 'data', 'vs', 'records']) ?? [])
  return list
    .map((entry, index) => normalizeVsEntry(entry, index))
    .filter((item): item is VsListItem => item !== null)
}

/** Extrai o id de um VS recém-enviado, em qualquer formato de retorno. */
function extractVsId(result: unknown): string | null {
  if (typeof result === 'string' && result.trim() !== '') return result
  const item = normalizeVsEntry(result, 0)
  if (!item || item.id.startsWith('vs-')) {
    // Id sintético da normalização não serve como id real.
    const record = asRecord(result)
    return pickString(record, ['id', 'vsId', 'vs_id']) ?? null
  }
  return item.id
}

function fileFromUnknown(value: unknown): File | null {
  if (value instanceof File) return value
  const record = asRecord(value)
  if (!record) return null
  if (record['file'] instanceof File) return record['file']
  const blob =
    record['blob'] instanceof Blob
      ? record['blob']
      : record['data'] instanceof Blob
        ? record['data']
        : null
  const name = pickString(record, ['name', 'fileName', 'filename', 'path'])
  if (blob && name) {
    return new File([blob], name.split('/').pop() ?? name, {
      type: blob.type,
    })
  }
  return null
}

function normalizeUnzipped(result: unknown): File[] {
  const record = asRecord(result)
  const list = Array.isArray(result)
    ? result
    : (pickArray(record, ['files', 'stems', 'items', 'entries']) ?? [])
  return list
    .map(fileFromUnknown)
    .filter((file): file is File => file !== null)
}

function normalizeDuration(result: unknown): number | null {
  if (typeof result === 'number' && Number.isFinite(result)) return result
  return pickNumber(asRecord(result), [
    'durationSec',
    'duration_sec',
    'durationSeconds',
    'duration',
    'seconds',
  ])
}

function normalizeOffline(result: unknown): boolean {
  if (typeof result === 'boolean') return result
  const record = asRecord(result)
  if (record) {
    for (const key of ['offline', 'cached', 'isOffline', 'downloaded']) {
      if (typeof record[key] === 'boolean') return record[key] as boolean
    }
  }
  return false
}

function normalizeMessages(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const messages: string[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim() !== '') {
      messages.push(item)
      continue
    }
    const message = pickString(asRecord(item), ['message', 'text', 'detail'])
    if (message) messages.push(message)
  }
  return messages
}

/** Progresso de upload em 0–100, ou null se o formato não for reconhecido. */
function normalizeProgress(value: unknown): number | null {
  const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)))
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(value <= 1 ? value * 100 : value)
  }
  const record = asRecord(value)
  if (!record) return null
  const percent = pickNumber(record, ['percent', 'percentage', 'progressPercent'])
  // O vs-client emite percent já em 0–100: 1 é 1%, não 100%.
  if (percent !== null) return clamp(percent)
  const progress = pickNumber(record, ['progress', 'ratio'])
  if (progress !== null) return clamp(progress <= 1 ? progress * 100 : progress)
  const loaded = pickNumber(record, ['loaded', 'sent', 'uploadedBytes'])
  const total = pickNumber(record, ['total', 'totalBytes', 'size'])
  if (loaded !== null && total !== null && total > 0) {
    return clamp((loaded / total) * 100)
  }
  return null
}

/* ------------------------------------------------- conferência dos canais */

let draftCounter = 0

async function makeDraft(
  file: File,
  channelOptions: ChannelOption[],
): Promise<StemDraft> {
  let channelKey = ''
  let channelLabel = ''
  try {
    const suggestion: unknown = suggestChannel(file.name)
    if (typeof suggestion === 'string') {
      channelKey = suggestion
    } else {
      const record = asRecord(suggestion)
      channelKey = pickString(record, ['key', 'id', 'value']) ?? ''
      channelLabel = pickString(record, ['label', 'name']) ?? ''
    }
  } catch {
    // Sem sugestão: o usuário escolhe no select.
  }
  const known = channelOptions.find((option) => option.key === channelKey)
  // 'outro' mantém o rótulo do arquivo que suggestChannel devolveu; só os
  // canais conhecidos usam o rótulo da lista.
  if (known && channelKey !== 'outro') channelLabel = known.label
  if (!channelKey) {
    // Sem sugestão, nunca chutar a primeira opção da lista em silêncio:
    // cai em 'outro' com o nome do arquivo, editável no select.
    channelKey = 'outro'
    channelLabel = stripExtension(file.name)
  }

  let durationSec: number | null = null
  try {
    durationSec = normalizeDuration(await audioDuration(file))
  } catch {
    durationSec = null
  }

  draftCounter += 1
  return {
    localId: `draft-${Date.now()}-${draftCounter}`,
    file,
    name: stripExtension(file.name),
    fileName: file.name,
    channelKey,
    channelLabel: channelLabel || channelKey,
    durationSec,
    sizeBytes: file.size,
  }
}

async function filesToDrafts(
  files: File[],
  channelOptions: ChannelOption[],
): Promise<{ drafts: StemDraft[]; failures: string[] }> {
  const audioFiles: File[] = []
  const failures: string[] = []

  for (const file of files) {
    if (isZipFile(file)) {
      try {
        const extracted = normalizeUnzipped(await unzipStems(file))
        if (extracted.length === 0) {
          failures.push(`${file.name}: nenhum áudio encontrado no ZIP.`)
        } else {
          audioFiles.push(...extracted)
        }
      } catch (error) {
        failures.push(`${file.name}: ${errorMessage(error)}`)
      }
    } else {
      audioFiles.push(file)
    }
  }

  const drafts: StemDraft[] = []
  for (const file of audioFiles) {
    drafts.push(await makeDraft(file, channelOptions))
  }
  return { drafts, failures }
}

/* ------------------------------------------------------------ componente */

const inputClass =
  'h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

export function VsPanel({ song }: { song: Song }) {
  const audio = useAudio()
  const { vsState, openVs, toggle, close, playing, rate, setRate } = audio

  const uid = useId().replace(/:/g, '')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const channelOptions = useMemo(normalizeChannelOptions, [])

  /* lista de VS */
  const [items, setItems] = useState<VsListItem[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [authRequired, setAuthRequired] = useState(false)
  const [offlineMap, setOfflineMap] = useState<Record<string, boolean>>({})
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  /* mensagens na tela (sem depender de toast) */
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  /* adicionar VS */
  const [showAdd, setShowAdd] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [drafts, setDrafts] = useState<StemDraft[]>([])
  const [vsName, setVsName] = useState('VS original')
  const [originalKey, setOriginalKey] = useState(song.key ?? '')
  const [bpmText, setBpmText] = useState(
    song.bpm !== null && song.bpm !== undefined ? String(song.bpm) : '',
  )
  const [rightsConfirmed, setRightsConfirmed] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)

  /* ---------------------------------------------------------- derivados */

  const source = song.audioSource === SOURCE_VS ? SOURCE_VS : SOURCE_LINK
  const selectedItem = items.find((item) => item.id === song.vsId) ?? null
  const totalSizeBytes = items.reduce<number | null>((sum, item) => {
    if (item.totalSizeBytes === null) return sum
    return (sum ?? 0) + item.totalSizeBytes
  }, null)

  // Quem diz se o VS carregado é o desta música é o próprio vsState.
  const vsActiveHere = vsState != null && vsState.songId === song.id

  const currentRate =
    typeof rate === 'number' && Number.isFinite(rate) && rate > 0
      ? rate
      : (vsState?.prefs?.rate ?? 1)

  const draftCheck = useMemo(() => {
    if (drafts.length === 0) return { errors: [] as string[], warnings: [] as string[] }
    try {
      const result: unknown = checkStems(
        drafts.map(draftPayload) as unknown as Parameters<typeof checkStems>[0],
      )
      const record = asRecord(result)
      return {
        errors: normalizeMessages(record?.['errors']),
        warnings: normalizeMessages(record?.['warnings']),
      }
    } catch {
      // Conferência indisponível não trava o envio: valem as validações
      // locais (ao menos um canal, canal escolhido, direitos confirmados).
      return {
        errors: [] as string[],
        warnings: [
          'Não foi possível conferir os canais automaticamente. Revise nomes, canais e durações antes de enviar.',
        ],
      }
    }
  }, [drafts])

  const draftsTotalSize = drafts.reduce((sum, draft) => sum + draft.sizeBytes, 0)
  const draftsDuration = drafts.reduce<number | null>((max, draft) => {
    if (draft.durationSec === null) return max
    return max === null ? draft.durationSec : Math.max(max, draft.durationSec)
  }, null)
  const localDraftErrors = useMemo(() => {
    const errors: string[] = []
    if (drafts.some((draft) => !draft.channelKey)) {
      errors.push('Escolha o canal de todos os arquivos.')
    }
    if (drafts.some((draft) => draft.name.trim() === '')) {
      errors.push('Dê um nome a todos os canais.')
    }
    for (const draft of drafts) {
      if (draft.durationSec === null || draft.durationSec <= 0) {
        errors.push(
          `Não foi possível ler a duração de “${draft.fileName}”. Remova esse canal ou envie o arquivo em outro formato (MP3, WAV, M4A, OGG ou FLAC).`,
        )
      }
    }
    return errors
  }, [drafts])

  const allDraftErrors = useMemo(
    () => [...new Set([...localDraftErrors, ...draftCheck.errors])],
    [localDraftErrors, draftCheck.errors],
  )

  const canUpload =
    drafts.length > 0 &&
    allDraftErrors.length === 0 &&
    rightsConfirmed &&
    !uploading &&
    !preparing

  /* ------------------------------------------------------ persistência */

  const patchSong = useCallback(
    (partial: SongPatch) => {
      try {
        const result: unknown = actions.patchSong(song.id, partial)
        if (result instanceof Promise) {
          result.catch(() => {
            setError('Não foi possível salvar essa alteração na música.')
          })
        }
      } catch {
        setError('Não foi possível salvar essa alteração na música.')
      }
    },
    [song.id],
  )

  const clean = useCallback((prefs: VsPrefs): VsPrefs => {
    try {
      return cleanPrefs(prefs)
    } catch {
      return prefs
    }
  }, [])

  const pendingPrefsRef = useRef<VsPrefs | null>(null)
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flushPrefs = useCallback(() => {
    if (persistTimerRef.current !== null) {
      clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    const pending = pendingPrefsRef.current
    pendingPrefsRef.current = null
    if (pending) patchSong({ vsPrefs: pending } as SongPatch)
  }, [patchSong])

  const schedulePersistPrefs = useCallback(
    (prefs: VsPrefs) => {
      pendingPrefsRef.current = clean(prefs)
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current)
      }
      persistTimerRef.current = setTimeout(flushPrefs, 350)
    },
    [clean, flushPrefs],
  )

  // Não perde o último ajuste se a tela fechar logo depois de mexer no mixer.
  useEffect(() => flushPrefs, [flushPrefs])

  /* ------------------------------------------------------------ lista */

  const refreshList = useCallback(
    async (options?: { silent?: boolean }): Promise<VsListItem[]> => {
      if (!options?.silent) setListLoading(true)
      try {
        const result: unknown = await listSongVs(song.id)
        const list = normalizeVsList(result)
        setItems(list)
        setAuthRequired(false)

        const offlineEntries = await Promise.all(
          list.map(async (item) => {
            try {
              return [
                item.id,
                normalizeOffline(await isVsOffline(item.id, item.stems)),
              ] as const
            } catch {
              return [item.id, false] as const
            }
          }),
        )
        setOfflineMap(Object.fromEntries(offlineEntries))
        return list
      } catch (loadError) {
        // Offline (or session unconfirmed): a VS already downloaded to this
        // device must still list and play — rebuild it from local cache.
        const downloaded = song.vsId ? await getOfflineVs(song.vsId).catch(() => null) : null
        if (downloaded) {
          const item: VsListItem = {
            id: downloaded.vs.id,
            name: downloaded.vs.title || 'VS baixado neste aparelho',
            ...(downloaded.vs.originalKey ? { originalKey: downloaded.vs.originalKey } : {}),
            bpm: downloaded.vs.bpm,
            totalSizeBytes: downloaded.stems.reduce((sum, s) => sum + (s.sizeBytes ?? 0), 0) || null,
            durationSec: downloaded.vs.durationSeconds,
            stems: downloaded.stems,
            raw: downloaded.vs,
          }
          setItems([item])
          setOfflineMap({ [item.id]: true })
          setAuthRequired(false)
          return [item]
        }
        if (isAuthError(loadError)) {
          setAuthRequired(true)
          setItems([])
        } else {
          setError(
            `Não foi possível carregar os VS desta música: ${errorMessage(loadError)}`,
          )
        }
        return []
      } finally {
        setListLoading(false)
      }
    },
    [song.id, song.vsId],
  )

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  // Ao trocar de música, o formulário volta aos padrões dela.
  const formSongIdRef = useRef(song.id)
  useEffect(() => {
    if (formSongIdRef.current === song.id) return
    formSongIdRef.current = song.id
    setDrafts([])
    setRightsConfirmed(false)
    setShowAdd(false)
    setConfirmDeleteId(null)
    setVsName('VS original')
    setOriginalKey(song.key ?? '')
    setBpmText(
      song.bpm !== null && song.bpm !== undefined ? String(song.bpm) : '',
    )
  }, [song.id, song.vsId, song.key, song.bpm])

  /* -------------------------------------------------- fonte de áudio */

  function chooseSource(next: typeof SOURCE_VS | typeof SOURCE_LINK) {
    setError(null)
    setNotice(null)
    if (next === SOURCE_LINK) {
      patchSong({ audioSource: SOURCE_LINK } as SongPatch)
      return
    }
    if (items.length === 0) {
      setShowAdd(true)
      setNotice(
        authRequired
          ? 'Entre na sua conta para adicionar um VS a esta música.'
          : 'Esta música ainda não tem VS. Adicione um abaixo para usar essa fonte.',
      )
      return
    }
    patchSong({
      audioSource: SOURCE_VS,
      ...(song.vsId || !items[0] ? {} : { vsId: items[0].id }),
    } as SongPatch)
  }

  function selectVs(item: VsListItem) {
    patchSong({ vsId: item.id, audioSource: SOURCE_VS } as SongPatch)
    setNotice(`“${item.name}” é o VS selecionado desta música.`)
  }

  /* ------------------------------------------------------- tocar VS */

  async function playVs(item: VsListItem) {
    setError(null)
    setNotice(null)

    // Já é o VS carregado no player: alterna play/pause sem recarregar.
    if (vsActiveHere && vsState?.vsId === item.id) {
      try {
        await toggle()
      } catch (toggleError) {
        setError(errorMessage(toggleError))
      }
      return
    }

    setBusyKey(`play:${item.id}`)
    try {
      // Seleciona antes de abrir: o player lê vsId/vsPrefs da música.
      patchSong({ vsId: item.id, audioSource: SOURCE_VS } as SongPatch)
      await openVs(song, item.raw, item.stems)
    } catch (playError) {
      setError(
        isAuthError(playError)
          ? 'Entre na sua conta para tocar o VS desta música.'
          : `Não foi possível tocar o VS: ${errorMessage(playError)}`,
      )
      if (isAuthError(playError)) setAuthRequired(true)
    } finally {
      setBusyKey(null)
    }
  }

  /* ----------------------------------------------------- excluir VS */

  async function removeVs(item: VsListItem) {
    setBusyKey(`delete:${item.id}`)
    setError(null)
    setNotice(null)
    try {
      await deleteVs(item.id)
      if (offlineMap[item.id]) {
        try {
          await removeVsOffline(item.id)
        } catch {
          // A cópia offline é secundária; a exclusão principal já foi feita.
        }
      }
      if (vsActiveHere && vsState?.vsId === item.id) {
        try {
          close()
        } catch {
          // Player já fechado.
        }
      }
      setConfirmDeleteId(null)
      const remaining = await refreshList({ silent: true })
      if (song.vsId === item.id) {
        if (remaining.length > 0) {
          patchSong({ vsId: remaining[0]?.id, audioSource: SOURCE_VS } as SongPatch)
        } else {
          patchSong({
            vsId: undefined,
            audioSource: SOURCE_LINK,
          } as unknown as SongPatch)
        }
      }
      setNotice(`VS “${item.name}” excluído.`)
    } catch (deleteError) {
      setError(
        isAuthError(deleteError)
          ? 'Entre na sua conta para excluir um VS.'
          : `Não foi possível excluir o VS: ${errorMessage(deleteError)}`,
      )
      if (isAuthError(deleteError)) setAuthRequired(true)
    } finally {
      setBusyKey(null)
    }
  }

  /* -------------------------------------------------------- offline */

  async function toggleOffline(item: VsListItem) {
    const isOffline = offlineMap[item.id] === true
    setBusyKey(`offline:${item.id}`)
    setError(null)
    setNotice(null)
    try {
      if (isOffline) {
        await removeVsOffline(item.id)
        setOfflineMap((prev) => ({ ...prev, [item.id]: false }))
        setNotice(`Cópia offline de “${item.name}” removida deste aparelho.`)
      } else {
        await cacheVsOffline(item.raw, item.stems)
        setOfflineMap((prev) => ({ ...prev, [item.id]: true }))
        setNotice(
          `“${item.name}” baixado. Dá para tocar sem internet neste aparelho.`,
        )
      }
    } catch (offlineError) {
      setError(
        isAuthError(offlineError)
          ? 'Entre na sua conta para baixar o VS para uso offline.'
          : `Não foi possível ${isOffline ? 'remover a cópia offline' : 'baixar o VS'}: ${errorMessage(offlineError)}`,
      )
      if (isAuthError(offlineError)) setAuthRequired(true)
    } finally {
      setBusyKey(null)
    }
  }

  /* -------------------------------------------------- adicionar VS */

  async function handleFiles(fileList: FileList | File[] | null) {
    const files = fileList ? Array.from(fileList) : []
    if (files.length === 0) return
    setError(null)
    setNotice(null)
    setPreparing(true)
    try {
      const { drafts: newDrafts, failures } = await filesToDrafts(
        files,
        channelOptions,
      )
      if (newDrafts.length > 0) {
        setDrafts((prev) => [...prev, ...newDrafts])
        setShowAdd(true)
      }
      if (failures.length > 0) {
        setError(failures.join(' '))
      } else if (newDrafts.length === 0) {
        setError('Nenhum arquivo de áudio foi reconhecido.')
      }
    } catch (prepareError) {
      setError(
        `Não foi possível ler os arquivos: ${errorMessage(prepareError)}`,
      )
    } finally {
      setPreparing(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  function updateDraft(localId: string, partial: Partial<StemDraft>) {
    setDrafts((prev) =>
      prev.map((draft) =>
        draft.localId === localId ? { ...draft, ...partial } : draft,
      ),
    )
  }

  function cancelAdd() {
    setDrafts([])
    setRightsConfirmed(false)
    setUploadProgress(null)
    setShowAdd(false)
  }

  async function submitUpload() {
    if (!canUpload) return
    setError(null)
    setNotice(null)
    setUploading(true)
    setUploadProgress(null)

    const previousIds = new Set(items.map((item) => item.id))
    const bpmParsed = bpmText.trim() === '' ? null : Number(bpmText.replace(',', '.'))
    const bpm =
      bpmParsed !== null && Number.isFinite(bpmParsed) && bpmParsed > 0
        ? bpmParsed
        : null
    const name = vsName.trim() || 'VS'
    const key = originalKey.trim()

    try {
      const payload = {
        songId: song.id,
        name,
        title: name,
        artist: song.artist ?? '',
        originalKey: key,
        key,
        bpm,
        files: drafts.map((draft) => ({
          file: draft.file,
          channelKey: draft.channelKey,
          label: draft.name.trim() || stripExtension(draft.fileName),
          duration: draft.durationSec ?? 0,
        })),
        stems: drafts.map(draftPayload),
        rightsConfirmed: true,
        onProgress: (progress: unknown) => {
          const percent = normalizeProgress(progress)
          if (percent !== null) setUploadProgress(percent)
        },
      }
      const result: unknown = await uploadVs(
        payload as unknown as Parameters<typeof uploadVs>[0],
      )

      const list = await refreshList({ silent: true })
      const uploadedId =
        extractVsId(result) ??
        list.find((item) => !previousIds.has(item.id))?.id ??
        list[0]?.id ??
        null

      patchSong({
        ...(uploadedId ? { vsId: uploadedId } : {}),
        audioSource: SOURCE_VS,
      } as SongPatch)

      setDrafts([])
      setRightsConfirmed(false)
      setShowAdd(false)
      setNotice(
        `VS “${name}” enviado e selecionado como fonte desta música. Toque em Tocar VS para ouvir e ajustar o mixer.`,
      )
    } catch (uploadError) {
      setError(
        isAuthError(uploadError)
          ? 'Entre na sua conta para enviar um VS.'
          : `Não foi possível enviar o VS: ${errorMessage(uploadError)}`,
      )
      if (isAuthError(uploadError)) setAuthRequired(true)
    } finally {
      setUploading(false)
      setUploadProgress(null)
    }
  }

  /* ------------------------------------------------------------ mixer */

  const mixerStems = vsState?.stems ?? []
  const anySolo = mixerStems.some(
    (stem) => vsState?.prefs?.channels?.[stem.id]?.solo === true,
  )

  function basePrefs(): VsPrefs {
    // Fonte única: semitones/master vêm das prefs atuais do player, para
    // nenhum ajuste (canal, preset, velocidade) reverter tom ou master
    // nem apagar o master da persistência.
    return {
      semitones: vsState?.prefs?.semitones ?? 0,
      rate: currentRate,
      channels: vsState?.prefs?.channels ?? {},
      master: vsState?.master ?? vsState?.prefs?.master ?? 1,
      ...(vsState?.prefs?.preset ? { preset: vsState.prefs.preset } : {}),
    }
  }

  function channelPrefs(stemId: string) {
    const entry = vsState?.prefs?.channels?.[stemId]
    return {
      gain:
        typeof entry?.gain === 'number' && Number.isFinite(entry.gain)
          ? Math.min(1.5, Math.max(0, entry.gain))
          : 1,
      muted: entry?.muted === true,
      solo: entry?.solo === true,
    }
  }

  function applyPrefs(next: VsPrefs) {
    if (!vsState) return
    const cleaned = clean(next)
    vsState.setPrefs(cleaned)
    schedulePersistPrefs(cleaned)
  }

  function updateChannel(
    stemId: string,
    partial: Partial<{ gain: number; muted: boolean; solo: boolean }>,
  ) {
    const prefs = basePrefs()
    // Mexer em mudo/solo na mão vira mix personalizado: o preset apaga.
    // Só volume não apaga, porque preset nunca mexeu em volume.
    const { preset: _preset, ...withoutPreset } = prefs
    applyPrefs({
      ...('muted' in partial || 'solo' in partial ? withoutPreset : prefs),
      channels: {
        ...prefs.channels,
        [stemId]: { ...channelPrefs(stemId), ...partial },
      },
    })
  }

  function runPreset(presetKey: (typeof PRESETS)[number]['key']) {
    if (!vsState) return
    setError(null)
    try {
      const base = basePrefs()
      const result: unknown = applyPreset(
        vsState.stems as unknown as Parameters<typeof applyPreset>[0],
        base,
        presetKey as Parameters<typeof applyPreset>[2],
      )
      const next = (asRecord(result) ? result : base) as VsPrefs
      applyPrefs({
        ...next,
        semitones: base.semitones,
        rate: currentRate,
        ...(typeof base.master === 'number' ? { master: base.master } : {}),
        channels: next.channels ?? {},
      })
    } catch (presetError) {
      setError(`Não foi possível aplicar o preset: ${errorMessage(presetError)}`)
    }
  }

  function changeSemitones(nextRaw: number) {
    if (!vsState) return
    let next = Math.round(nextRaw)
    try {
      next = Math.round(clampSemitones(next))
    } catch {
      // Mantém o valor e aplica a faixa da tela abaixo.
    }
    next = Math.min(6, Math.max(-6, next))
    // Tom mora em prefs.semitones: setPrefs é o único caminho.
    applyPrefs({ ...basePrefs(), semitones: next })
  }

  function changeMaster(nextRaw: number) {
    if (!vsState) return
    const next = Math.min(1.5, Math.max(0, nextRaw))
    vsState.setMaster(next)
    schedulePersistPrefs({ ...basePrefs(), master: next })
  }

  function changeRate(nextRaw: number) {
    let next = Math.round(nextRaw * 100) / 100
    try {
      next = Math.round(clampRate(next) * 100) / 100
    } catch {
      // Mantém o valor e aplica a faixa da tela abaixo.
    }
    next = Math.min(1.5, Math.max(0.5, next))
    setRate(next)
    if (vsState) schedulePersistPrefs({ ...basePrefs(), rate: next })
  }

  const semitones = vsState?.prefs?.semitones ?? 0
  const master =
    typeof vsState?.master === 'number' && Number.isFinite(vsState.master)
      ? Math.min(1.5, Math.max(0, vsState.master))
      : 1
  const mixerOriginalKey =
    selectedItem?.originalKey ?? (song.key ? song.key : null)

  /* -------------------------------------------------------------- tela */

  return (
    <section
      aria-label="VS multipista"
      className="space-y-3 rounded-xl border bg-card p-3 text-card-foreground shadow-sm sm:p-4"
    >
      {/* Cabeçalho + escolha da fonte */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Layers className="h-5 w-5 shrink-0" aria-hidden />
            VS multipista
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {listLoading
              ? 'Carregando os VS desta música…'
              : authRequired
                ? 'VS ficam salvos na sua conta.'
                : items.length === 0
                  ? 'Nenhum VS nesta música ainda.'
                  : `${items.length} ${items.length === 1 ? 'VS' : 'VS'} · ${formatBytes(totalSizeBytes)} no total`}
          </p>
        </div>

        <div className="space-y-1">
          <div
            role="group"
            aria-label="Fonte de áudio"
            className="inline-flex rounded-lg border bg-muted p-1"
          >
            <Button
              type="button"
              size="sm"
              variant={source === SOURCE_VS ? 'default' : 'ghost'}
              aria-pressed={source === SOURCE_VS}
              onClick={() => chooseSource(SOURCE_VS)}
            >
              VS
            </Button>
            <Button
              type="button"
              size="sm"
              variant={source === SOURCE_LINK ? 'default' : 'ghost'}
              aria-pressed={source === SOURCE_LINK}
              onClick={() => chooseSource(SOURCE_LINK)}
            >
              Link ou arquivo
            </Button>
          </div>
          <p className="text-right text-[11px] text-muted-foreground">
            A fonte vale para a próxima reprodução.
          </p>
        </div>
      </div>

      {/* Erro / aviso na tela */}
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{error}</p>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6 shrink-0"
            aria-label="Fechar aviso de erro"
            onClick={() => setError(null)}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border bg-muted/60 p-3 text-sm"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{notice}</p>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6 shrink-0"
            aria-label="Fechar aviso"
            onClick={() => setNotice(null)}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      ) : null}

      {authRequired ? (
        <div className="space-y-2 rounded-lg border border-dashed p-4 text-center">
          <Lock className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">Entre na sua conta para usar VS</p>
          <p className="mx-auto max-w-md text-xs text-muted-foreground">
            Os VS desta música ficam guardados na sua conta. Depois de entrar,
            você pode enviar os canais, tocar no mixer e baixar para usar
            offline. A cifra e o link ou arquivo continuam funcionando sem
            login.
          </p>
        </div>
      ) : (
        <>
          {/* Lista de VS */}
          {listLoading ? (
            <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Carregando VS…
            </p>
          ) : items.length === 0 && !showAdd ? (
            <div className="space-y-3 rounded-lg border border-dashed p-4 text-center">
              <Music2 className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden />
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Envie um ZIP com os canais separados (bateria, baixo, violão,
                voz guia…) ou selecione vários áudios de uma vez. Depois você
                controla volume, mudo e solo de cada canal no mixer.
              </p>
              <Button type="button" onClick={() => setShowAdd(true)}>
                <Plus className="mr-2 h-4 w-4" aria-hidden />
                Adicionar VS
              </Button>
            </div>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => {
                const isSelected = song.vsId === item.id
                const isOffline = offlineMap[item.id] === true
                const isActive = vsActiveHere && vsState?.vsId === item.id
                const meta = [
                  item.stems.length > 0
                    ? `${item.stems.length} ${item.stems.length === 1 ? 'canal' : 'canais'}`
                    : null,
                  item.durationSec !== null
                    ? formatDuration(item.durationSec)
                    : null,
                  item.totalSizeBytes !== null
                    ? formatBytes(item.totalSizeBytes)
                    : null,
                  item.originalKey ? `Tom ${item.originalKey}` : null,
                  item.bpm !== null ? `${item.bpm} BPM` : null,
                  formatDate(item.createdAt),
                ].filter((part): part is string => part !== null)

                return (
                  <li
                    key={item.id}
                    className={`space-y-2 rounded-lg border p-3 ${
                      isSelected ? 'border-primary ring-1 ring-primary' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-sm font-medium">
                        {item.name}
                      </p>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                          <Check className="h-3 w-3" aria-hidden />
                          Selecionado
                        </span>
                      ) : null}
                      {isOffline ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                          <WifiOff className="h-3 w-3" aria-hidden />
                          Offline
                        </span>
                      ) : null}
                    </div>

                    {meta.length > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {meta.join(' · ')}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyKey !== null && busyKey !== `play:${item.id}`}
                        onClick={() => void playVs(item)}
                      >
                        {busyKey === `play:${item.id}` ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                        ) : isActive && playing ? (
                          <Pause className="mr-2 h-4 w-4" aria-hidden />
                        ) : (
                          <Play className="mr-2 h-4 w-4" aria-hidden />
                        )}
                        {isActive ? (playing ? 'Pausar' : 'Continuar') : 'Tocar VS'}
                      </Button>

                      {!isSelected ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => selectVs(item)}
                        >
                          Selecionar
                        </Button>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => void toggleOffline(item)}
                      >
                        {busyKey === `offline:${item.id}` ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                        ) : isOffline ? (
                          <WifiOff className="mr-2 h-4 w-4" aria-hidden />
                        ) : (
                          <Download className="mr-2 h-4 w-4" aria-hidden />
                        )}
                        {isOffline ? 'Remover offline' : 'Baixar offline'}
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={busyKey !== null}
                        onClick={() => setConfirmDeleteId(item.id)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                        Excluir
                      </Button>
                    </div>

                    {confirmDeleteId === item.id ? (
                      <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
                        <p className="text-sm">
                          Excluir “{item.name}” e todos os canais dele? A cifra
                          não é apagada.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busyKey !== null}
                            onClick={() => void removeVs(item)}
                          >
                            {busyKey === `delete:${item.id}` ? (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                              <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                            )}
                            Excluir definitivamente
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyKey !== null}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}

          {/* Adicionar VS */}
          {!showAdd && items.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setShowAdd(true)}
            >
              <Plus className="mr-2 h-4 w-4" aria-hidden />
              Adicionar outro VS
            </Button>
          ) : null}

          {showAdd ? (
            <div className="space-y-3 rounded-lg border p-3">
              <div
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  void handleFiles(event.dataTransfer.files)
                }}
                className={`space-y-2 rounded-lg border border-dashed p-4 text-center ${
                  dragging ? 'border-primary bg-primary/5' : ''
                }`}
              >
                <FileArchive
                  className="mx-auto h-6 w-6 text-muted-foreground"
                  aria-hidden
                />
                <p className="text-sm">
                  Arraste um ZIP com os canais ou vários áudios para cá
                </p>
                <p className="text-xs text-muted-foreground">
                  ZIP, MP3, WAV, OGG, M4A, FLAC ou AAC. Um arquivo por canal.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={preparing || uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {preparing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Upload className="mr-2 h-4 w-4" aria-hidden />
                  )}
                  {drafts.length > 0
                    ? 'Adicionar mais arquivos'
                    : 'Escolher arquivos'}
                </Button>
                {preparing ? (
                  <p className="text-xs text-muted-foreground">
                    Descompactando e medindo a duração dos canais…
                  </p>
                ) : null}
              </div>

              {drafts.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      Conferir canais ({drafts.length})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(draftsTotalSize)}
                      {draftsDuration !== null
                        ? ` · maior canal ${formatDuration(draftsDuration)}`
                        : ''}
                    </p>
                  </div>

                  <ul className="space-y-2">
                    {drafts.map((draft) => {
                      // 'outro' (desconhecido) é opção válida e aparece com
                      // o rótulo do arquivo, mesmo se CHANNELS já tiver um
                      // 'outro' genérico.
                      const options =
                        draft.channelKey === 'outro'
                          ? [
                              {
                                key: 'outro',
                                label: draft.channelLabel || 'Outro',
                              },
                              ...channelOptions.filter(
                                (option) => option.key !== 'outro',
                              ),
                            ]
                          : channelOptions.some(
                                (option) => option.key === draft.channelKey,
                              )
                            ? channelOptions
                            : [
                                {
                                  key: draft.channelKey,
                                  label:
                                    draft.channelLabel || draft.channelKey,
                                },
                                ...channelOptions,
                              ]
                      return (
                        <li
                          key={draft.localId}
                          className="space-y-2 rounded-md border bg-muted/30 p-2"
                        >
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <label
                                    htmlFor={`${uid}-draft-name-${draft.localId}`}
                                    className="mb-1 block text-xs font-medium"
                                  >
                                    Nome do canal
                                  </label>
                                  <input
                                    id={`${uid}-draft-name-${draft.localId}`}
                                    className={inputClass}
                                    value={draft.name}
                                    disabled={uploading}
                                    onChange={(event) =>
                                      updateDraft(draft.localId, {
                                        name: event.target.value,
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`${uid}-draft-channel-${draft.localId}`}
                                    className="mb-1 block text-xs font-medium"
                                  >
                                    Canal
                                  </label>
                                  <select
                                    id={`${uid}-draft-channel-${draft.localId}`}
                                    className={inputClass}
                                    value={draft.channelKey}
                                    disabled={uploading}
                                    onChange={(event) => {
                                      const option = options.find(
                                        (candidate) =>
                                          candidate.key === event.target.value,
                                      )
                                      updateDraft(draft.localId, {
                                        channelKey: event.target.value,
                                        channelLabel:
                                          option?.label ?? event.target.value,
                                      })
                                    }}
                                  >
                                    {options.map((option) => (
                                      <option key={option.key} value={option.key}>
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                              <p className="truncate text-xs text-muted-foreground">
                                {draft.fileName} ·{' '}
                                {formatDuration(draft.durationSec)} ·{' '}
                                {formatBytes(draft.sizeBytes)}
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                              aria-label={`Remover canal ${draft.name}`}
                              disabled={uploading}
                              onClick={() =>
                                setDrafts((prev) =>
                                  prev.filter(
                                    (candidate) =>
                                      candidate.localId !== draft.localId,
                                  ),
                                )
                              }
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>

                  {allDraftErrors.length > 0 ? (
                    <div
                      role="alert"
                      className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                    >
                      {allDraftErrors.map((message) => (
                        <p key={message} className="flex items-start gap-2">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0"
                            aria-hidden
                          />
                          <span>{message}</span>
                        </p>
                      ))}
                    </div>
                  ) : null}

                  {draftCheck.warnings.length > 0 ? (
                    <div className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                      {draftCheck.warnings.map((message) => (
                        <p key={message} className="flex items-start gap-2">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0"
                            aria-hidden
                          />
                          <span>{message}</span>
                        </p>
                      ))}
                    </div>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor={`${uid}-vs-name`}
                        className="mb-1 block text-xs font-medium"
                      >
                        Nome do VS
                      </label>
                      <input
                        id={`${uid}-vs-name`}
                        className={inputClass}
                        value={vsName}
                        disabled={uploading}
                        placeholder="Ex.: VS original"
                        onChange={(event) => setVsName(event.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-original-key`}
                        className="mb-1 block text-xs font-medium"
                      >
                        Tom original do VS
                      </label>
                      <input
                        id={`${uid}-original-key`}
                        className={inputClass}
                        value={originalKey}
                        disabled={uploading}
                        placeholder={song.key ?? 'Ex.: G'}
                        onChange={(event) => setOriginalKey(event.target.value)}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${uid}-bpm`}
                        className="mb-1 block text-xs font-medium"
                      >
                        BPM (opcional)
                      </label>
                      <input
                        id={`${uid}-bpm`}
                        className={inputClass}
                        type="number"
                        inputMode="decimal"
                        min={20}
                        max={300}
                        step="0.1"
                        value={bpmText}
                        disabled={uploading}
                        placeholder="Ex.: 120"
                        onChange={(event) => setBpmText(event.target.value)}
                      />
                    </div>
                  </div>

                  <label
                    htmlFor={`${uid}-rights`}
                    className="flex cursor-pointer items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm"
                  >
                    <input
                      id={`${uid}-rights`}
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      checked={rightsConfirmed}
                      disabled={uploading}
                      onChange={(event) =>
                        setRightsConfirmed(event.target.checked)
                      }
                    />
                    <span>
                      <span className="flex items-center gap-1 font-medium">
                        <ShieldCheck className="h-4 w-4" aria-hidden />
                        Direitos de uso
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Confirmo que tenho os direitos ou a autorização
                        necessária para usar e enviar estes áudios, e que eles
                        serão usados apenas para o meu estudo e as minhas
                        apresentações. Não envie VS de terceiros sem permissão.
                      </span>
                    </span>
                  </label>

                  {uploading ? (
                    <div className="space-y-1">
                      <div
                        role="progressbar"
                        aria-label="Progresso do envio do VS"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={uploadProgress ?? undefined}
                        className="h-2 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className={`h-full rounded-full bg-primary transition-all ${
                            uploadProgress === null ? 'animate-pulse' : ''
                          }`}
                          style={{
                            width: `${uploadProgress ?? 40}%`,
                          }}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {uploadProgress === null
                          ? 'Enviando os canais…'
                          : `Enviando os canais… ${uploadProgress}%`}
                      </p>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => void submitUpload()}
                    >
                      {uploading ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <Upload className="mr-2 h-4 w-4" aria-hidden />
                      )}
                      {uploading ? 'Enviando…' : 'Enviar VS'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={uploading}
                      onClick={cancelAdd}
                    >
                      Cancelar
                    </Button>
                    {!rightsConfirmed && !uploading ? (
                      <p className="text-xs text-muted-foreground">
                        Marque a confirmação de direitos para liberar o envio.
                      </p>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={preparing}
                    onClick={cancelAdd}
                  >
                    Fechar
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </>
      )}

      {/* Mixer do VS ativo nesta música */}
      {vsActiveHere && vsState ? (
        <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
              Mixer do VS
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Ajustes salvos automaticamente nesta música.
            </p>
          </div>

          <div
            role="group"
            aria-label="Presets do mixer"
            className="grid grid-cols-3 gap-2"
          >
            {PRESETS.map((preset) => {
              const active = activePreset(vsState.stems, basePrefs()) === preset.key
              return (
                <Button
                  key={preset.key}
                  type="button"
                  size="sm"
                  variant={active ? 'default' : 'outline'}
                  aria-pressed={active}
                  className="h-auto min-h-9 whitespace-normal px-2 py-2 text-xs"
                  onClick={() => runPreset(preset.key)}
                >
                  {preset.label}
                </Button>
              )
            })}
          </div>

          {vsState.pitchSupported === false ? (
            <p
              role="note"
              className="flex items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-xs"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              Neste aparelho o tom não pôde ser alterado; o VS toca no tom
              original.
            </p>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-3">
            {/* Tom */}
            <div className="space-y-1 rounded-md border bg-background/70 p-2">
              <p className="text-xs font-medium">
                Tom{' '}
                <span className="font-normal text-muted-foreground">
                  {mixerOriginalKey ? `(original ${mixerOriginalKey})` : ''}
                </span>
              </p>
              <div className="flex items-center justify-between gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Baixar um semitom"
                  disabled={semitones <= -6}
                  onClick={() => changeSemitones(semitones - 1)}
                >
                  <Minus className="h-4 w-4" aria-hidden />
                </Button>
                <span className="min-w-14 text-center text-sm font-semibold tabular-nums">
                  {semitones > 0 ? `+${semitones}` : semitones}
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    {semitones === 0
                      ? 'tom original'
                      : `${Math.abs(semitones)} ${Math.abs(semitones) === 1 ? 'semitom' : 'semitons'} ${semitones > 0 ? 'acima' : 'abaixo'}`}
                  </span>
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Subir um semitom"
                  disabled={semitones >= 6}
                  onClick={() => changeSemitones(semitones + 1)}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label="Voltar ao tom original"
                  title="Voltar ao tom original"
                  disabled={semitones === 0}
                  onClick={() => changeSemitones(0)}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </div>

            {/* Velocidade */}
            <div className="space-y-1 rounded-md border bg-background/70 p-2">
              <p className="flex items-center gap-1 text-xs font-medium">
                <Gauge className="h-3.5 w-3.5" aria-hidden />
                Velocidade
              </p>
              <div className="flex items-center justify-between gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Diminuir a velocidade"
                  disabled={currentRate <= 0.5}
                  onClick={() => changeRate(currentRate - 0.05)}
                >
                  <Minus className="h-4 w-4" aria-hidden />
                </Button>
                <span className="min-w-14 text-center text-sm font-semibold tabular-nums">
                  {formatRate(currentRate)}
                  <span className="block text-[10px] font-normal text-muted-foreground">
                    {currentRate === 1 ? 'velocidade original' : 'do andamento'}
                  </span>
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-8 w-8"
                  aria-label="Aumentar a velocidade"
                  disabled={currentRate >= 1.5}
                  onClick={() => changeRate(currentRate + 0.05)}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label="Voltar a velocidade para 1,00×"
                  title="Voltar para 1,00×"
                  disabled={currentRate === 1}
                  onClick={() => changeRate(1)}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </div>

            {/* Master */}
            <div className="space-y-1 rounded-md border bg-background/70 p-2">
              <label
                htmlFor={`${uid}-master`}
                className="flex items-center justify-between text-xs font-medium"
              >
                <span className="flex items-center gap-1">
                  <Volume2 className="h-3.5 w-3.5" aria-hidden />
                  Master
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {Math.round(master * 100)}%
                </span>
              </label>
              <input
                id={`${uid}-master`}
                type="range"
                min={0}
                max={1.5}
                step={0.01}
                value={master}
                aria-label="Volume master do VS"
                className="h-8 w-full accent-primary"
                onChange={(event) =>
                  changeMaster(event.target.valueAsNumber)
                }
              />
            </div>
          </div>

          {/* Canais */}
          {mixerStems.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Carregando os canais do VS…
            </p>
          ) : (
            <ul className="space-y-2">
              {mixerStems.map((stem, index) => {
                const prefs = channelPrefs(stem.id)
                const silenced = prefs.muted || (anySolo && !prefs.solo)
                return (
                  <li
                    key={stem.id}
                    className={`space-y-1 rounded-md border bg-background/70 p-2 ${
                      silenced ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-sm font-medium">
                        {stem.label || stem.channelKey}
                        {stem.label && stem.channelKey ? (
                          <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                            {stem.channelKey}
                          </span>
                        ) : null}
                        {silenced ? (
                          <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                            silenciado
                          </span>
                        ) : null}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant={prefs.muted ? 'destructive' : 'outline'}
                        aria-pressed={prefs.muted}
                        aria-label={`${prefs.muted ? 'Desmutar' : 'Mutar'} ${stem.label || stem.channelKey}`}
                        onClick={() =>
                          updateChannel(stem.id, { muted: !prefs.muted })
                        }
                      >
                        {prefs.muted ? (
                          <VolumeX className="mr-1 h-3.5 w-3.5" aria-hidden />
                        ) : null}
                        Mudo
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={prefs.solo ? 'default' : 'outline'}
                        aria-pressed={prefs.solo}
                        aria-label={`${prefs.solo ? 'Desligar solo de' : 'Solo em'} ${stem.label || stem.channelKey}`}
                        onClick={() =>
                          updateChannel(stem.id, { solo: !prefs.solo })
                        }
                      >
                        Solo
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <Volume2
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <label
                        htmlFor={`${uid}-gain-${index}`}
                        className="sr-only"
                      >
                        Volume de {stem.label || stem.channelKey}
                      </label>
                      <input
                        id={`${uid}-gain-${index}`}
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.01}
                        value={prefs.gain}
                        className="h-8 min-w-0 flex-1 accent-primary"
                        onChange={(event) =>
                          updateChannel(stem.id, {
                            gain: Math.min(
                              1.5,
                              Math.max(0, event.target.valueAsNumber),
                            ),
                          })
                        }
                      />
                      <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        {Math.round(prefs.gain * 100)}%
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        multiple
        accept=".zip,application/zip,audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac"
        aria-label="Arquivos do VS: ZIP ou áudios dos canais"
        onChange={(event) => void handleFiles(event.target.files)}
      />
    </section>
  )
}

export default VsPanel
