/**
 * vs-client.ts — camada de dados do player multipista (VS) do CifraShow.
 *
 * Destino no repo: `src/lib/vs-client.ts`.
 *
 * Responsabilidades:
 *  - CRUD de `song_vs` / `vs_stems` no Supabase (bucket privado `song-vs`);
 *  - descompactar o ZIP de stems no navegador, sem biblioteca nova
 *    (parse do diretório central + `DecompressionStream('deflate-raw')`);
 *  - duração de áudio via `<audio>` (metadados, sem decodificar o arquivo);
 *  - upload transacional-na-prática: o VS só vira `ready` com todos os
 *    stems no storage e registrados; qualquer erro marca `error`;
 *  - cache offline dos stems via Cache Storage (`cifrashow-vs-v1`).
 *
 * A lógica pura (limites, canais, formatos) vive em `@/lib/vs`; aqui só
 * usamos `checkStems`, `stemFormat` e `MAX_STEMS`, através de adaptadores
 * isolados no fim da seção de helpers — se a assinatura de lá mudar, é um
 * lugar só para ajustar.
 *
 * Todas as mensagens de erro voltadas ao usuário são em pt-BR.
 */

import { supabase } from '@/integrations/supabase/client';
import {
  MAX_STEMS as MAX_STEMS_RAW,
  checkStems as checkStemsRaw,
  stemFormat as stemFormatRaw,
} from '@/lib/vs';

/* ------------------------------------------------------------------ */
/* Constantes                                                          */
/* ------------------------------------------------------------------ */

export const VS_BUCKET = 'song-vs';
export const VS_CACHE_NAME = 'cifrashow-vs-v1';

/** Limite de stems por VS (vem da lógica pura; fallback defensivo). */
export const MAX_STEMS: number =
  typeof MAX_STEMS_RAW === 'number' && MAX_STEMS_RAW > 0 ? MAX_STEMS_RAW : 24;

/** Extensões de áudio aceitas como stem. */
const AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'wave',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'flac',
  'webm',
] as const;

const MIME_BY_EXTENSION: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  wave: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
  webm: 'audio/webm',
};

/** Teto de segurança contra ZIP-bomb ao descompactar (soma descompactada). */
const MAX_UNZIPPED_TOTAL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
/** Acima disso não calculamos checksum (evita duplicar o arquivo na RAM). */
const MAX_CHECKSUM_BYTES = 256 * 1024 * 1024; // 256 MiB
/** Downloads simultâneos ao baixar os buffers dos stems. */
const DOWNLOAD_CONCURRENCY = 3;

/**
 * As tabelas `song_vs`/`vs_stems` são novas e podem ainda não estar nos
 * tipos gerados do Supabase; usamos o cliente sem o genérico `Database`
 * para este módulo compilar antes e depois da regeneração dos tipos.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/* ------------------------------------------------------------------ */
/* Tipos públicos                                                      */
/* ------------------------------------------------------------------ */

export type VsStatus = 'processing' | 'ready' | 'error' | (string & {});
export type VsVisibility = 'private' | 'shared' | 'public' | (string & {});

export interface VsRecord {
  id: string;
  ownerId: string;
  /** Id da música na biblioteca/catálogo do app (texto livre). */
  songId: string;
  catalogId: string | null;
  title: string;
  artist: string | null;
  /** Tom original da gravação, ex.: "G", "F#m", "Bb". */
  originalKey: string | null;
  bpm: number | null;
  durationSeconds: number | null;
  source: string | null;
  visibility: VsVisibility;
  status: VsStatus;
  rightsAcceptedAt: string | null;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VsStemRecord {
  id: string;
  vsId: string;
  channelKey: string;
  label: string;
  sortOrder: number;
  storagePath: string;
  format: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  sampleRate: number | null;
  checksum: string | null;
  createdAt: string;
}

export interface SongVsWithStems {
  vs: VsRecord;
  stems: VsStemRecord[];
}

export interface UploadVsFileInput {
  file: File;
  channelKey: string;
  label: string;
  /** Duração em segundos (use `audioDuration` antes de chamar). */
  duration: number;
}

export type UploadVsPhase =
  | 'validating'
  | 'creating'
  | 'uploading'
  | 'registering'
  | 'finishing'
  | 'done';

export interface UploadVsProgress {
  phase: UploadVsPhase;
  /** Arquivos já enviados. */
  completed: number;
  total: number;
  /** 0–100. Durante o envio é por arquivo (o storage não expõe bytes). */
  percent: number;
  fileName?: string;
  label?: string;
}

export interface UploadVsInput {
  songId: string;
  title: string;
  artist: string;
  originalKey: string;
  bpm?: number | null;
  files: UploadVsFileInput[];
  onProgress?: (progress: UploadVsProgress) => void;
}

export interface DownloadedStem {
  id: string;
  channelKey: string;
  label: string;
  arrayBuffer: ArrayBuffer;
  /** Extras úteis para o player decodificar sem nova consulta. */
  format: string | null;
  durationSeconds: number | null;
  fromCache: boolean;
}

export interface VsOfflineSummary {
  vsId: string;
  stemCount: number;
  sizeBytes: number;
}

/* ------------------------------------------------------------------ */
/* Helpers internos                                                    */
/* ------------------------------------------------------------------ */

function fail(message: string): never {
  throw new Error(message);
}

/** Extrai uma mensagem legível de erros do Supabase/storage/rede. */
function detailOf(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const e = error as { message?: unknown; error_description?: unknown };
  if (typeof e.message === 'string' && e.message) return e.message;
  if (typeof e.error_description === 'string' && e.error_description) {
    return e.error_description;
  }
  return '';
}

function withDetail(prefix: string, error: unknown): Error {
  const detail = detailOf(error);
  return new Error(detail ? `${prefix} (${detail})` : prefix);
}

function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

function normalizeFormat(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let format = raw.trim().toLowerCase().replace(/^\./, '');
  if (format === 'mpeg' || format === 'mpga') format = 'mp3';
  if (format === 'x-wav' || format === 'wave') format = 'wav';
  if (format === 'x-m4a' || format === 'mp4') format = 'm4a';
  return (AUDIO_EXTENSIONS as readonly string[]).includes(format)
    ? format
    : null;
}

/**
 * Adaptador de `stemFormat` (@/lib/vs): aceita retorno string ou objeto
 * e argumento File ou nome; cai para a extensão do nome se preciso.
 */
function formatOfFile(file: File): string | null {
  const fn = stemFormatRaw as unknown as (
    arg: unknown,
  ) => unknown;
  for (const arg of [file, file.name]) {
    try {
      const result = fn(arg);
      const direct = normalizeFormat(result);
      if (direct) return direct;
      if (result && typeof result === 'object') {
        const obj = result as Record<string, unknown>;
        const fromObj =
          normalizeFormat(obj['format']) ??
          normalizeFormat(obj['ext']) ??
          normalizeFormat(obj['extension']);
        if (fromObj) return fromObj;
      }
    } catch {
      /* tenta o próximo formato de argumento */
    }
  }
  return normalizeFormat(extensionOf(file.name));
}

function isAudioFileName(name: string): boolean {
  return normalizeFormat(extensionOf(name)) !== null;
}

/**
 * Adaptador de `checkStems` (@/lib/vs): passa descritores completos de
 * cada stem e interpreta os formatos de retorno plausíveis
 * (void/true/[]/{ok:true} = válido; string/string[]/{ok:false} = erro).
 * Lança Error pt-BR com todos os problemas encontrados.
 */
function validateStemsWithPureLogic(files: UploadVsFileInput[]): void {
  const descriptors = files.map((f, index) => ({
    file: f.file,
    name: f.file.name,
    size: f.file.size,
    type: f.file.type,
    format: formatOfFile(f.file),
    channelKey: f.channelKey,
    label: f.label,
    duration: f.duration,
    durationSeconds: f.duration,
    sortOrder: index,
  }));

  let result: unknown;
  try {
    result = (checkStemsRaw as unknown as (arg: unknown) => unknown)(
      descriptors,
    );
  } catch (error) {
    // Se a lógica pura lança, a mensagem dela já é a validação.
    throw withDetail('Confira os stems antes de enviar.', error);
  }

  const problems: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === 'string' && value.trim()) problems.push(value.trim());
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      if (obj['ok'] === false || obj['valid'] === false) {
        collect(obj['errors'] ?? obj['error'] ?? obj['message'] ?? obj['problems']);
        if (problems.length === 0) problems.push('Stems inválidos.');
      } else if (Array.isArray(obj['errors']) && obj['errors'].length > 0) {
        collect(obj['errors']);
      }
    }
  };
  if (result === false) problems.push('Stems inválidos.');
  else collect(result);

  if (problems.length > 0) {
    fail(`Confira os stems antes de enviar: ${problems.join(' ')}`);
  }
}

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // Fallback apenas para navegadores muito antigos.
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function requireUserId(): Promise<string> {
  const { data, error } = await db.auth.getUser();
  const userId: string | undefined = data?.user?.id;
  if (error || !userId) {
    fail('Você precisa estar logado para usar os VS. Faça login e tente de novo.');
  }
  return userId as string;
}

/** SHA-256 em hex; retorna null se indisponível (nunca bloqueia o upload). */
async function sha256Hex(file: File): Promise<string | null> {
  try {
    if (!crypto?.subtle || file.size > MAX_CHECKSUM_BYTES) return null;
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await file.arrayBuffer(),
    );
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

/* Mapeamento linha do banco -> registro público (camelCase). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapVs(row: any): VsRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    songId: row.song_id,
    catalogId: row.catalog_id ?? null,
    title: row.title,
    artist: row.artist ?? null,
    originalKey: row.original_key ?? null,
    bpm: row.bpm ?? null,
    durationSeconds:
      row.duration_seconds == null ? null : Number(row.duration_seconds),
    source: row.source ?? null,
    visibility: row.visibility ?? 'private',
    status: row.status,
    rightsAcceptedAt: row.rights_accepted_at ?? null,
    deleted: Boolean(row.deleted),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStem(row: any): VsStemRecord {
  return {
    id: row.id,
    vsId: row.vs_id,
    channelKey: row.channel_key,
    label: row.label,
    sortOrder: row.sort_order ?? 0,
    storagePath: row.storage_path,
    format: row.format ?? null,
    sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes),
    durationSeconds:
      row.duration_seconds == null ? null : Number(row.duration_seconds),
    sampleRate: row.sample_rate ?? null,
    checksum: row.checksum ?? null,
    createdAt: row.created_at,
  };
}

/* ------------------------------------------------------------------ */
/* Listagem                                                            */
/* ------------------------------------------------------------------ */

/**
 * VS prontos (`status = 'ready'`, não deletados) de uma música,
 * mais recentes primeiro, cada um com seus stems em ordem de exibição.
 */
export async function listSongVs(
  songId: string,
): Promise<SongVsWithStems[]> {
  if (!songId?.trim()) fail('Informe a música para listar os VS.');

  const { data: vsRows, error: vsError } = await db
    .from('song_vs')
    .select('*')
    .eq('song_id', songId)
    .eq('status', 'ready')
    .eq('deleted', false)
    .order('created_at', { ascending: false });
  if (vsError) {
    throw withDetail('Não foi possível carregar os VS desta música.', vsError);
  }
  if (!vsRows || vsRows.length === 0) return [];

  const vsIds = vsRows.map((row: { id: string }) => row.id);
  const { data: stemRows, error: stemError } = await db
    .from('vs_stems')
    .select('*')
    .in('vs_id', vsIds)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (stemError) {
    throw withDetail('Não foi possível carregar os canais do VS.', stemError);
  }

  const stemsByVs = new Map<string, VsStemRecord[]>();
  for (const row of stemRows ?? []) {
    const stem = mapStem(row);
    const list = stemsByVs.get(stem.vsId) ?? [];
    list.push(stem);
    stemsByVs.set(stem.vsId, list);
  }

  return vsRows.map((row: unknown) => {
    const vs = mapVs(row);
    return { vs, stems: stemsByVs.get(vs.id) ?? [] };
  });
}

/* ------------------------------------------------------------------ */
/* ZIP sem biblioteca                                                  */
/* ------------------------------------------------------------------ */

const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_EOCD_SIGNATURE = 0x06054b50;

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crcTable[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Data/hora DOS do ZIP -> timestamp (ms); 0 se inválida. */
function dosDateTimeToMs(dosTime: number, dosDate: number): number {
  const seconds = (dosTime & 0x1f) * 2;
  const minutes = (dosTime >> 5) & 0x3f;
  const hours = (dosTime >> 11) & 0x1f;
  const day = dosDate & 0x1f;
  const month = ((dosDate >> 5) & 0x0f) - 1;
  const year = ((dosDate >> 9) & 0x7f) + 1980;
  if (day < 1 || month < 0 || month > 11) return 0;
  const ms = new Date(year, month, day, hours, minutes, seconds).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

async function inflateRaw(data: Uint8Array, entryName: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    fail(
      'Este navegador não consegue descompactar ZIP. ' +
        'Extraia os áudios e envie os arquivos soltos.',
    );
  }
  try {
    const stream = new Blob([data as BlobPart])
      .stream()
      .pipeThrough(
        new DecompressionStream('deflate-raw') as unknown as TransformStream<
          Uint8Array,
          Uint8Array
        >,
      );
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return fail(
      `O arquivo "${entryName}" está corrompido dentro do ZIP. ` +
        'Baixe o pacote de novo e tente outra vez.',
    );
  }
}

/**
 * Extrai os áudios de um ZIP de stems, sem biblioteca externa.
 *
 * Lê o diretório central (fim do arquivo), suporta os métodos
 * store (0) e deflate (8, via `DecompressionStream('deflate-raw')`),
 * confere tamanho e CRC-32 de cada entrada e ignora pastas,
 * `__MACOSX`, `.DS_Store` e arquivos que não são áudio.
 * Os `File` retornados têm só o nome base (sem a pasta do ZIP);
 * nomes repetidos ganham sufixo " (2)", " (3)" etc.
 *
 * Não impõe `MAX_STEMS` aqui: quem chama pode deixar o usuário
 * escolher um subconjunto; o limite é cobrado no `uploadVs`.
 */
export async function unzipStems(file: File): Promise<File[]> {
  if (!file || file.size === 0) {
    fail('O arquivo ZIP está vazio. Escolha o pacote de stems e tente de novo.');
  }

  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const corrupt = (detail?: string): never =>
    fail(
      'Não foi possível ler este ZIP — ele pode estar corrompido ou ' +
        `incompleto.${detail ? ` (${detail})` : ''} Baixe o pacote de novo.`,
    );

  if (buffer.byteLength < 22) corrupt('arquivo muito pequeno');

  // End of Central Directory: procura a assinatura de trás para frente,
  // respeitando o comentário final (até 64 KiB).
  const searchStart = Math.max(0, buffer.byteLength - (22 + 0xffff));
  let eocdOffset = -1;
  for (let i = buffer.byteLength - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) !== ZIP_EOCD_SIGNATURE) continue;
    const commentLength = view.getUint16(i + 20, true);
    if (i + 22 + commentLength === buffer.byteLength) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) corrupt('diretório central não encontrado');

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);

  if (
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  ) {
    fail(
      'Este ZIP usa o formato ZIP64 (arquivos muito grandes), que ainda ' +
        'não é suportado. Extraia os áudios e envie os arquivos soltos.',
    );
  }
  if (
    centralOffset + centralSize > buffer.byteLength ||
    centralOffset > eocdOffset
  ) {
    corrupt('diretório central fora do arquivo');
  }

  const decoder = new TextDecoder('utf-8');
  const files: File[] = [];
  const usedNames = new Map<string, number>();
  let totalUncompressed = 0;
  let offset = centralOffset;

  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > buffer.byteLength) corrupt('entrada truncada');
    if (view.getUint32(offset, true) !== ZIP_CENTRAL_SIGNATURE) {
      corrupt('assinatura de entrada inválida');
    }

    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const dosTime = view.getUint16(offset + 12, true);
    const dosDate = view.getUint16(offset + 14, true);
    const expectedCrc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.byteLength) corrupt('nome de entrada truncado');
    // Bit 11 = nome em UTF-8; sem ele assumimos UTF-8 mesmo assim
    // (nomes de canal costumam ser ASCII: Click, Bateria, Baixo...).
    const entryName = decoder
      .decode(bytes.subarray(nameStart, nameEnd))
      .replace(/\\/g, '/');

    offset = nameEnd + extraLength + commentLength;

    const baseName = entryName.split('/').filter(Boolean).pop() ?? '';
    const isDirectory = entryName.endsWith('/');
    const isMacJunk =
      entryName.startsWith('__MACOSX/') ||
      entryName.includes('/__MACOSX/') ||
      baseName === '.DS_Store' ||
      baseName.startsWith('._');
    if (isDirectory || isMacJunk || !baseName) continue;
    if (!isAudioFileName(baseName)) continue;

    if (flags & 0x0001) {
      fail(
        'Este ZIP está protegido por senha. Extraia os áudios sem senha ' +
          'e envie os arquivos soltos.',
      );
    }
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      fail(
        'Este ZIP usa o formato ZIP64 (arquivos muito grandes), que ainda ' +
          'não é suportado. Extraia os áudios e envie os arquivos soltos.',
      );
    }
    if (method !== 0 && method !== 8) {
      fail(
        `O arquivo "${baseName}" usa um método de compressão não suportado ` +
          `(método ${method}). Recompacte como ZIP comum (deflate) ou envie ` +
          'os áudios soltos.',
      );
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_UNZIPPED_TOTAL_BYTES) {
      fail(
        'Este ZIP descompactado passa de 2 GB e não pode ser aberto aqui. ' +
          'Envie os stems em pacotes menores.',
      );
    }

    // Cabeçalho local: o nome/extra daqui podem diferir do central,
    // então o início dos dados é calculado por ele.
    if (localHeaderOffset + 30 > buffer.byteLength) {
      corrupt(`cabeçalho local de "${baseName}" fora do arquivo`);
    }
    if (view.getUint32(localHeaderOffset, true) !== ZIP_LOCAL_SIGNATURE) {
      corrupt(`cabeçalho local de "${baseName}" inválido`);
    }
    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.byteLength) {
      corrupt(`dados de "${baseName}" truncados`);
    }

    const compressed = bytes.subarray(dataStart, dataEnd);
    const content =
      method === 0 ? new Uint8Array(compressed) : await inflateRaw(compressed, baseName);

    if (content.byteLength !== uncompressedSize) {
      corrupt(`tamanho de "${baseName}" não confere`);
    }
    if (crc32(content) !== expectedCrc) {
      corrupt(`CRC de "${baseName}" não confere`);
    }

    // Nome repetido (mesmo canal em pastas diferentes): desambigua.
    const seen = usedNames.get(baseName.toLowerCase()) ?? 0;
    usedNames.set(baseName.toLowerCase(), seen + 1);
    let finalName = baseName;
    if (seen > 0) {
      const dot = baseName.lastIndexOf('.');
      finalName =
        dot > 0
          ? `${baseName.slice(0, dot)} (${seen + 1})${baseName.slice(dot)}`
          : `${baseName} (${seen + 1})`;
    }

    const format = normalizeFormat(extensionOf(baseName));
    files.push(
      new File([content as BlobPart], finalName, {
        type: (format && MIME_BY_EXTENSION[format]) || 'application/octet-stream',
        lastModified: dosDateTimeToMs(dosTime, dosDate) || file.lastModified,
      }),
    );
  }

  if (files.length === 0) {
    fail(
      'Nenhum áudio foi encontrado dentro deste ZIP. ' +
        'Confira se o pacote tem os stems (MP3, WAV, M4A, OGG ou FLAC).',
    );
  }
  return files;
}

/* ------------------------------------------------------------------ */
/* Duração do áudio                                                    */
/* ------------------------------------------------------------------ */

/**
 * Duração em segundos via metadados de um `<audio>` temporário
 * (não decodifica o arquivo inteiro). Rejeita em pt-BR se o
 * navegador não reconhecer o formato.
 */
export function audioDuration(file: File): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    if (!file || file.size === 0) {
      reject(new Error(`O arquivo "${file?.name ?? ''}" está vazio.`));
      return;
    }
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
    };
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const timer = window.setTimeout(() => {
      settle(() =>
        reject(
          new Error(
            `Demorou demais para ler "${file.name}". ` +
              'Confira se o arquivo não está corrompido.',
          ),
        ),
      );
    }, 20_000);

    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const { duration } = audio;
      if (Number.isFinite(duration) && duration > 0) {
        settle(() => resolve(duration));
        return;
      }
      // Alguns WebM/OGG reportam Infinity até "buscar" o fim.
      audio.ondurationchange = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          settle(() => resolve(audio.duration));
        }
      };
      try {
        audio.currentTime = Number.MAX_SAFE_INTEGER;
      } catch {
        settle(() =>
          reject(
            new Error(`Não foi possível ler a duração de "${file.name}".`),
          ),
        );
      }
    };
    audio.onerror = () => {
      settle(() =>
        reject(
          new Error(
            `Não foi possível ler "${file.name}". ` +
              'O formato pode não ser suportado neste navegador — ' +
              'prefira MP3, WAV ou M4A.',
          ),
        ),
      );
    };
    audio.src = url;
  });
}

/* ------------------------------------------------------------------ */
/* Upload                                                              */
/* ------------------------------------------------------------------ */

/**
 * Envia um VS completo. Exige usuário logado (a pasta no bucket é o
 * `auth.uid()`). Fluxo:
 *  1. valida entrada + `checkStems` da lógica pura;
 *  2. cria `song_vs` com `status='processing'` e
 *     `rights_accepted_at = now` (o aceite de direitos é pré-condição
 *     da UI; aqui registramos o instante do envio);
 *  3. sobe cada arquivo para `${uid}/${vsId}/${stemId}.${format}` e
 *     registra a linha em `vs_stems`;
 *  4. só então marca `status='ready'`.
 *
 * Em qualquer erro depois da criação: marca `status='error'`, remove
 * os arquivos/linhas parciais (best-effort) e relança em pt-BR.
 * Nunca sobra um VS `ready` incompleto.
 */
export async function uploadVs(input: UploadVsInput): Promise<VsRecord> {
  const report = (
    phase: UploadVsPhase,
    completed: number,
    extra?: Partial<UploadVsProgress>,
  ) => {
    const total = input.files?.length ?? 0;
    const percent =
      phase === 'done'
        ? 100
        : total > 0
          ? Math.min(95, Math.round((completed / total) * 100))
          : 0;
    try {
      input.onProgress?.({ phase, completed, total, percent, ...extra });
    } catch {
      /* progresso é cosmético: nunca derruba o upload */
    }
  };

  /* ---- validação local (antes de tocar no banco) ---- */
  report('validating', 0);
  if (!input.songId?.trim()) fail('Escolha a música antes de enviar o VS.');
  if (!input.title?.trim()) fail('Dê um título ao VS antes de enviar.');
  if (!input.files || input.files.length === 0) {
    fail('Adicione pelo menos um stem (canal) antes de enviar.');
  }
  if (input.files.length > MAX_STEMS) {
    fail(
      `Este VS tem ${input.files.length} canais e o limite é ${MAX_STEMS}. ` +
        'Remova canais ou junte os parecidos (ex.: backing vocals num canal só).',
    );
  }
  if (
    input.bpm != null &&
    (!Number.isFinite(input.bpm) || input.bpm <= 0 || input.bpm > 400)
  ) {
    fail('O BPM informado não parece válido. Confira e tente de novo.');
  }

  const prepared = input.files.map((item, index) => {
    const label = item.label?.trim();
    const channelKey = item.channelKey?.trim();
    if (!item.file || item.file.size === 0) {
      fail(`O canal ${index + 1} está sem arquivo ou com arquivo vazio.`);
    }
    if (!channelKey) fail(`Escolha o tipo do canal ${index + 1} (ex.: bateria, baixo).`);
    if (!label) fail(`Dê um nome ao canal ${index + 1} (ex.: "Bateria").`);
    if (!Number.isFinite(item.duration) || item.duration <= 0) {
      fail(`Não foi possível ler a duração de "${item.file.name}".`);
    }
    const format = formatOfFile(item.file);
    if (!format) {
      fail(
        `"${item.file.name}" não é um áudio suportado. ` +
          'Use MP3, WAV, M4A, OGG ou FLAC.',
      );
    }
    return { ...item, label, channelKey, format };
  });

  validateStemsWithPureLogic(prepared);

  const userId = await requireUserId();
  const durationSeconds = Math.max(...prepared.map((f) => f.duration));
  const nowIso = new Date().toISOString();

  /* ---- cria o registro em processing ---- */
  report('creating', 0);
  const { data: vsRow, error: vsError } = await db
    .from('song_vs')
    .insert({
      owner_id: userId,
      song_id: input.songId,
      catalog_id: null,
      title: input.title.trim(),
      artist: input.artist?.trim() || null,
      original_key: input.originalKey?.trim() || null,
      bpm: input.bpm == null ? null : Math.round(input.bpm),
      duration_seconds: durationSeconds,
      source: 'upload',
      visibility: 'private',
      status: 'processing',
      rights_accepted_at: nowIso,
      deleted: false,
    })
    .select('*')
    .single();
  if (vsError || !vsRow) {
    throw withDetail(
      'Não foi possível iniciar o envio do VS. Tente de novo.',
      vsError,
    );
  }
  const vsId: string = vsRow.id;

  const uploadedPaths: string[] = [];
  const insertedStemIds: string[] = [];

  try {
    for (let index = 0; index < prepared.length; index++) {
      const item = prepared[index];
      if (!item) continue;
      const stemId = randomUuid();
      const storagePath = `${userId}/${vsId}/${stemId}.${item.format}`;

      report('uploading', index, {
        fileName: item.file.name,
        label: item.label,
      });

      const { error: uploadError } = await db.storage
        .from(VS_BUCKET)
        .upload(storagePath, item.file, {
          contentType:
            item.file.type || MIME_BY_EXTENSION[item.format] || 'audio/mpeg',
          cacheControl: '3600',
          upsert: false,
        });
      if (uploadError) {
        throw withDetail(
          `Falha ao enviar o canal "${item.label}". ` +
            'Confira a conexão e tente de novo.',
          uploadError,
        );
      }
      uploadedPaths.push(storagePath);

      report('registering', index, {
        fileName: item.file.name,
        label: item.label,
      });
      const { error: stemError } = await db.from('vs_stems').insert({
        id: stemId,
        vs_id: vsId,
        channel_key: item.channelKey,
        label: item.label,
        sort_order: index,
        storage_path: storagePath,
        format: item.format,
        size_bytes: item.file.size,
        duration_seconds: item.duration,
        sample_rate: null,
        checksum: await sha256Hex(item.file),
      });
      if (stemError) {
        throw withDetail(
          `Falha ao registrar o canal "${item.label}". Tente de novo.`,
          stemError,
        );
      }
      insertedStemIds.push(stemId);
      report('uploading', index + 1, {
        fileName: item.file.name,
        label: item.label,
      });
    }

    /* ---- só agora vira ready ---- */
    report('finishing', prepared.length);
    const { data: readyRow, error: readyError } = await db
      .from('song_vs')
      .update({
        status: 'ready',
        duration_seconds: durationSeconds,
        updated_at: new Date().toISOString(),
      })
      .eq('id', vsId)
      .eq('owner_id', userId)
      .select('*')
      .single();
    if (readyError || !readyRow) {
      throw withDetail(
        'Os canais subiram, mas não foi possível concluir o VS. Tente de novo.',
        readyError,
      );
    }

    report('done', prepared.length);
    return mapVs(readyRow);
  } catch (error) {
    // Marca error e limpa o parcial: nada de ready incompleto nem
    // arquivos órfãos comendo cota. Tudo best-effort — o erro que
    // importa é o original.
    try {
      await db
        .from('song_vs')
        .update({ status: 'error', updated_at: new Date().toISOString() })
        .eq('id', vsId)
        .eq('owner_id', userId);
    } catch {
      /* segue para a limpeza */
    }
    if (insertedStemIds.length > 0) {
      try {
        await db.from('vs_stems').delete().in('id', insertedStemIds);
      } catch {
        /* best-effort */
      }
    }
    if (uploadedPaths.length > 0) {
      try {
        await db.storage.from(VS_BUCKET).remove(uploadedPaths);
      } catch {
        /* best-effort */
      }
    }
    if (error instanceof Error) throw error;
    throw withDetail('Falha ao enviar o VS. Tente de novo.', error);
  }
}

/* ------------------------------------------------------------------ */
/* Excluir / renomear / remover canal                                  */
/* ------------------------------------------------------------------ */

/**
 * Exclui um VS: soft delete em `song_vs` (`deleted = true`), remove os
 * arquivos do storage, as linhas de `vs_stems` e a cópia offline.
 * O soft delete vem primeiro: se a remoção dos arquivos falhar, o VS
 * já sumiu da lista (nunca fica um `ready` apontando para o vazio).
 */
export async function deleteVs(vsId: string): Promise<void> {
  if (!vsId?.trim()) fail('Informe qual VS excluir.');
  const userId = await requireUserId();

  const { data: vsRow, error: vsError } = await db
    .from('song_vs')
    .select('id, owner_id, deleted')
    .eq('id', vsId)
    .maybeSingle();
  if (vsError) throw withDetail('Não foi possível localizar o VS.', vsError);
  if (!vsRow) fail('Este VS não foi encontrado (pode já ter sido excluído).');
  if (vsRow.owner_id !== userId) {
    fail('Você só pode excluir VS enviados por você.');
  }

  const { data: stemRows, error: stemError } = await db
    .from('vs_stems')
    .select('id, storage_path')
    .eq('vs_id', vsId);
  if (stemError) {
    throw withDetail('Não foi possível listar os canais do VS.', stemError);
  }
  const paths: string[] = (stemRows ?? [])
    .map((row: { storage_path?: string }) => row.storage_path)
    .filter((p: unknown): p is string => typeof p === 'string' && p.length > 0);

  if (!vsRow.deleted) {
    const { error: deleteError } = await db
      .from('song_vs')
      .update({ deleted: true, updated_at: new Date().toISOString() })
      .eq('id', vsId)
      .eq('owner_id', userId);
    if (deleteError) {
      throw withDetail('Não foi possível excluir o VS. Tente de novo.', deleteError);
    }
  }

  if (paths.length > 0) {
    const { error: removeError } = await db.storage
      .from(VS_BUCKET)
      .remove(paths);
    if (removeError) {
      throw withDetail(
        'O VS foi excluído da lista, mas os arquivos não puderam ser ' +
          'removidos do armazenamento. Tente excluir de novo mais tarde.',
        removeError,
      );
    }
  }

  // Linhas dos stems e cópia offline: limpeza best-effort, o VS já sumiu.
  try {
    await db.from('vs_stems').delete().eq('vs_id', vsId);
  } catch {
    /* best-effort */
  }
  try {
    await removeVsOffline(vsId);
  } catch {
    /* best-effort */
  }
}

/** Renomeia um canal (ex.: "Violão LR" -> "Violão base"). */
export async function renameStem(
  stemId: string,
  label: string,
): Promise<VsStemRecord> {
  const clean = label?.trim();
  if (!stemId?.trim()) fail('Informe qual canal renomear.');
  if (!clean) fail('O nome do canal não pode ficar vazio.');
  if (clean.length > 80) fail('O nome do canal é longo demais (máx. 80 letras).');
  await requireUserId();

  const { data, error } = await db
    .from('vs_stems')
    .update({ label: clean })
    .eq('id', stemId)
    .select('*')
    .single();
  if (error || !data) {
    throw withDetail('Não foi possível renomear o canal.', error);
  }
  return mapStem(data);
}

/**
 * Remove um canal de um VS `ready`, apagando a linha e o arquivo.
 * Não deixa remover o último canal (aí o certo é excluir o VS inteiro)
 * e recalcula a duração do VS pelos canais restantes.
 */
export async function removeStem(stem: VsStemRecord): Promise<void> {
  if (!stem?.id) fail('Informe qual canal remover.');
  const userId = await requireUserId();

  const { data: stemRow, error: stemError } = await db
    .from('vs_stems')
    .select('*')
    .eq('id', stem.id)
    .maybeSingle();
  if (stemError) throw withDetail('Não foi possível localizar o canal.', stemError);
  if (!stemRow) fail('Este canal não foi encontrado (pode já ter sido removido).');

  const vsId: string = stemRow.vs_id;
  const storagePath: string | null = stemRow.storage_path ?? stem.storagePath;

  const { data: siblings, error: siblingsError } = await db
    .from('vs_stems')
    .select('id, duration_seconds')
    .eq('vs_id', vsId);
  if (siblingsError) {
    throw withDetail('Não foi possível conferir os canais do VS.', siblingsError);
  }
  if (!siblings || siblings.length <= 1) {
    fail(
      'Este é o único canal do VS. Para removê-lo, exclua o VS inteiro.',
    );
  }

  // Linha primeiro: se o storage falhar depois, sobra arquivo órfão,
  // mas o VS nunca aponta para um canal que não existe mais.
  const { error: deleteError } = await db
    .from('vs_stems')
    .delete()
    .eq('id', stem.id);
  if (deleteError) {
    throw withDetail('Não foi possível remover o canal. Tente de novo.', deleteError);
  }

  const remainingDurations = siblings
    .filter((row: { id: string }) => row.id !== stem.id)
    .map((row: { duration_seconds?: number | string | null }) =>
      row.duration_seconds == null ? 0 : Number(row.duration_seconds),
    )
    .filter((d: number) => Number.isFinite(d) && d > 0);
  if (remainingDurations.length > 0) {
    try {
      await db
        .from('song_vs')
        .update({
          duration_seconds: Math.max(...remainingDurations),
          updated_at: new Date().toISOString(),
        })
        .eq('id', vsId)
        .eq('owner_id', userId);
    } catch {
      /* duração é informativa; não desfaz a remoção */
    }
  }

  if (storagePath) {
    const { error: removeError } = await db.storage
      .from(VS_BUCKET)
      .remove([storagePath]);
    if (removeError) {
      throw withDetail(
        'O canal foi removido do VS, mas o arquivo não pôde ser apagado ' +
          'do armazenamento.',
        removeError,
      );
    }
  }

  try {
    await removeStemFromOfflineCache(vsId, stem.id);
  } catch {
    /* best-effort */
  }
}

/* ------------------------------------------------------------------ */
/* Cache offline (Cache Storage)                                       */
/* ------------------------------------------------------------------ */

/**
 * Chave lógica de cada stem no cache: `vs:${vsId}:${stemId}`
 * (e `vs:${vsId}:__manifest__` para o manifesto do VS).
 *
 * A Cache Storage só aceita chaves http(s), então a chave lógica é
 * materializada como URL sintética que nunca vai para a rede:
 * `https://cifrashow.local/vs/${vsId}/${stemId}`.
 */
const MANIFEST_STEM_ID = '__manifest__';

function cacheKeyUrl(vsId: string, stemId: string): string {
  return (
    'https://cifrashow.local/vs/' +
    `${encodeURIComponent(vsId)}/${encodeURIComponent(stemId)}`
  );
}

/** Inverso de `cacheKeyUrl`; null se a chave não é de VS. */
function parseCacheKey(
  url: string,
): { vsId: string; stemId: string } | null {
  try {
    const { pathname } = new URL(url);
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length !== 3 || parts[0] !== 'vs') return null;
    return {
      vsId: decodeURIComponent(parts[1] ?? ''),
      stemId: decodeURIComponent(parts[2] ?? ''),
    };
  } catch {
    return null;
  }
}

async function openVsCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    return await caches.open(VS_CACHE_NAME);
  } catch {
    return null;
  }
}

function requireCache(cache: Cache | null): Cache {
  if (!cache) {
    fail(
      'O armazenamento offline não está disponível neste navegador. ' +
        'Use o Chrome/Edge atualizado, em conexão segura (HTTPS).',
    );
  }
  return cache as Cache;
}

interface VsOfflineManifest {
  vsId: string;
  stemIds: string[];
  sizeBytes: number;
  cachedAt: string;
  /** Full metadata so the downloaded VS can be listed and played with no
   * network and no confirmed session — only what is on the device. */
  vs?: VsRecord;
  stems?: VsStemRecord[];
}

async function readManifest(
  cache: Cache,
  vsId: string,
): Promise<VsOfflineManifest | null> {
  try {
    const response = await cache.match(cacheKeyUrl(vsId, MANIFEST_STEM_ID));
    if (!response) return null;
    const parsed = (await response.json()) as VsOfflineManifest;
    if (!parsed || !Array.isArray(parsed.stemIds)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeManifest(
  cache: Cache,
  manifest: VsOfflineManifest,
): Promise<void> {
  await cache.put(
    cacheKeyUrl(manifest.vsId, MANIFEST_STEM_ID),
    new Response(JSON.stringify(manifest), {
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

/** Remove um stem da cópia offline e atualiza o manifesto. */
async function removeStemFromOfflineCache(
  vsId: string,
  stemId: string,
): Promise<void> {
  const cache = await openVsCache();
  if (!cache) return;
  await cache.delete(cacheKeyUrl(vsId, stemId));
  const manifest = await readManifest(cache, vsId);
  if (!manifest || !manifest.stemIds.includes(stemId)) return;
  const stemIds = manifest.stemIds.filter((id) => id !== stemId);
  if (stemIds.length === 0) {
    await cache.delete(cacheKeyUrl(vsId, MANIFEST_STEM_ID));
    return;
  }
  // Recalcula o tamanho pelo que restou de fato no cache.
  let sizeBytes = 0;
  for (const id of stemIds) {
    const response = await cache.match(cacheKeyUrl(vsId, id));
    if (response) sizeBytes += (await response.arrayBuffer()).byteLength;
  }
  await writeManifest(cache, { ...manifest, stemIds, sizeBytes });
}

/* ------------------------------------------------------------------ */
/* Download dos buffers (cache primeiro, storage depois)               */
/* ------------------------------------------------------------------ */

async function downloadOneStem(
  stem: VsStemRecord,
  cache: Cache | null,
): Promise<DownloadedStem> {
  if (cache && stem.vsId) {
    try {
      const cached = await cache.match(cacheKeyUrl(stem.vsId, stem.id));
      if (cached) {
        const arrayBuffer = await cached.arrayBuffer();
        if (arrayBuffer.byteLength > 0) {
          return {
            id: stem.id,
            channelKey: stem.channelKey,
            label: stem.label,
            arrayBuffer,
            format: stem.format,
            durationSeconds: stem.durationSeconds,
            fromCache: true,
          };
        }
        // Entrada vazia/corrompida: descarta e baixa do storage.
        await cache.delete(cacheKeyUrl(stem.vsId, stem.id));
      }
    } catch {
      /* cache ilegível não pode impedir o download */
    }
  }

  if (!stem.storagePath) {
    fail(`O canal "${stem.label}" não tem arquivo associado.`);
  }
  const { data, error } = await db.storage
    .from(VS_BUCKET)
    .download(stem.storagePath);
  if (error || !data) {
    throw withDetail(
      `Não foi possível baixar o canal "${stem.label}". ` +
        'Confira a conexão e se você está logado.',
      error,
    );
  }
  const arrayBuffer = await (data as Blob).arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    fail(`O canal "${stem.label}" veio vazio do armazenamento.`);
  }
  return {
    id: stem.id,
    channelKey: stem.channelKey,
    label: stem.label,
    arrayBuffer,
    format: stem.format,
    durationSeconds: stem.durationSeconds,
    fromCache: false,
  };
}

/**
 * Baixa os buffers de todos os stems (para decodificar no player),
 * preferindo a cópia offline quando existir. Mantém a ordem recebida
 * e limita a concorrência para não estourar rede/memória no celular.
 * Não grava no cache: offline é decisão explícita (`cacheVsOffline`).
 */
export async function downloadStemBuffers(
  stems: VsStemRecord[],
): Promise<DownloadedStem[]> {
  if (!stems || stems.length === 0) {
    fail('Este VS não tem canais para baixar.');
  }
  const cache = await openVsCache();
  const results = new Array<DownloadedStem>(stems.length);
  let nextIndex = 0;

  const worker = async (): Promise<void> => {
    while (nextIndex < stems.length) {
      const index = nextIndex;
      nextIndex += 1;
      const stem = stems[index];
      if (stem) results[index] = await downloadOneStem(stem, cache);
    }
  };

  const workers = Array.from(
    { length: Math.min(DOWNLOAD_CONCURRENCY, stems.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

/* ------------------------------------------------------------------ */
/* Offline: baixar / remover / tamanho / estado                        */
/* ------------------------------------------------------------------ */

/**
 * Baixa o VS inteiro para uso offline (Cache Storage
 * `cifrashow-vs-v1`, chave lógica `vs:${vsId}:${stemId}` por stem,
 * mais um manifesto com a lista de canais).
 *
 * É tudo-ou-nada: se algum canal falhar, as entradas novas desta
 * chamada são removidas e o erro sobe em pt-BR — `isVsOffline`
 * nunca aponta para uma cópia pela metade.
 */
export async function cacheVsOffline(
  vs: VsRecord,
  stems: VsStemRecord[],
): Promise<VsOfflineSummary> {
  if (!vs?.id) fail('Informe qual VS baixar para uso offline.');
  if (!stems || stems.length === 0) {
    fail('Este VS não tem canais para baixar.');
  }
  const foreign = stems.find((stem) => stem.vsId && stem.vsId !== vs.id);
  if (foreign) {
    fail('A lista de canais não pertence a este VS. Recarregue a página.');
  }

  const cache = requireCache(await openVsCache());
  const addedKeys: string[] = [];
  let sizeBytes = 0;

  try {
    for (const stem of stems) {
      const key = cacheKeyUrl(vs.id, stem.id);
      const existing = await cache.match(key);
      if (existing) {
        const existingSize = (await existing.arrayBuffer()).byteLength;
        if (existingSize > 0) {
          sizeBytes += existingSize;
          continue;
        }
        await cache.delete(key);
      }

      // Um por vez: stem WAV é grande, não seguramos todos na RAM.
      const downloaded = await downloadOneStem({ ...stem, vsId: vs.id }, null);
      const format = normalizeFormat(stem.format);
      await cache.put(
        key,
        new Response(downloaded.arrayBuffer, {
          headers: {
            'Content-Type':
              (format && MIME_BY_EXTENSION[format]) || 'application/octet-stream',
            'X-Vs-Id': vs.id,
            'X-Stem-Id': stem.id,
            'X-Channel-Key': stem.channelKey,
            'X-Stem-Label': encodeURIComponent(stem.label),
            'X-Size-Bytes': String(downloaded.arrayBuffer.byteLength),
            'X-Cached-At': new Date().toISOString(),
          },
        }),
      );
      addedKeys.push(key);
      sizeBytes += downloaded.arrayBuffer.byteLength;
    }

    await writeManifest(cache, {
      vsId: vs.id,
      stemIds: stems.map((stem) => stem.id),
      sizeBytes,
      cachedAt: new Date().toISOString(),
      vs,
      stems,
    });
  } catch (error) {
    for (const key of addedKeys) {
      try {
        await cache.delete(key);
      } catch {
        /* best-effort */
      }
    }
    if (
      error instanceof DOMException &&
      (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      fail(
        'Não há espaço livre neste aparelho para baixar o VS. ' +
          'Apague downloads antigos e tente de novo.',
      );
    }
    if (error instanceof Error) throw error;
    throw withDetail('Não foi possível baixar o VS para uso offline.', error);
  }

  return { vsId: vs.id, stemCount: stems.length, sizeBytes };
}

/**
 * Apaga a cópia offline de um VS (stems + manifesto).
 * Retorna quantos canais foram removidos; 0 se não havia cópia.
 */
export async function removeVsOffline(vsId: string): Promise<number> {
  if (!vsId?.trim()) fail('Informe qual VS remover do offline.');
  const cache = await openVsCache();
  if (!cache) return 0;

  let removed = 0;
  for (const request of await cache.keys()) {
    const parsed = parseCacheKey(request.url);
    if (!parsed || parsed.vsId !== vsId) continue;
    if (await cache.delete(request)) {
      if (parsed.stemId !== MANIFEST_STEM_ID) removed += 1;
    }
  }
  return removed;
}

/** Tamanho real da cópia offline em bytes (0 se não houver). */
export async function vsOfflineSize(vsId: string): Promise<number> {
  if (!vsId?.trim()) return 0;
  const cache = await openVsCache();
  if (!cache) return 0;

  let total = 0;
  for (const request of await cache.keys()) {
    const parsed = parseCacheKey(request.url);
    if (!parsed || parsed.vsId !== vsId) continue;
    if (parsed.stemId === MANIFEST_STEM_ID) continue;
    const response = await cache.match(request);
    if (response) total += (await response.arrayBuffer()).byteLength;
  }
  return total;
}

/**
 * O VS está disponível offline por completo?
 * Com `stems`, confere canal a canal; sem, usa o manifesto gravado
 * no download (e, na falta dele, qualquer canal presente conta).
 */
export async function isVsOffline(
  vsId: string,
  stems?: VsStemRecord[],
): Promise<boolean> {
  if (!vsId?.trim()) return false;
  const cache = await openVsCache();
  if (!cache) return false;

  const hasEntry = async (stemId: string): Promise<boolean> => {
    const response = await cache.match(cacheKeyUrl(vsId, stemId));
    if (!response) return false;
    return (await response.arrayBuffer()).byteLength > 0;
  };

  if (stems && stems.length > 0) {
    for (const stem of stems) {
      if (!(await hasEntry(stem.id))) return false;
    }
    return true;
  }

  const manifest = await readManifest(cache, vsId);
  if (manifest && manifest.stemIds.length > 0) {
    for (const stemId of manifest.stemIds) {
      if (!(await hasEntry(stemId))) return false;
    }
    return true;
  }

  for (const request of await cache.keys()) {
    const parsed = parseCacheKey(request.url);
    if (parsed?.vsId === vsId && parsed.stemId !== MANIFEST_STEM_ID) {
      return true;
    }
  }
  return false;
}

/**
 * Rebuilds a downloaded VS from this device alone (Cache Storage manifest,
 * or the per-stem headers for copies saved before the manifest carried
 * metadata). Lets the panel list and play an own/downloaded VS offline,
 * with no network and no confirmed session. Null when not downloaded.
 */
export async function getOfflineVs(vsId: string): Promise<SongVsWithStems | null> {
  if (!vsId?.trim()) return null;
  const cache = await openVsCache();
  if (!cache) return null;
  if (!(await isVsOffline(vsId))) return null;

  const manifest = await readManifest(cache, vsId);
  if (manifest?.vs && manifest.stems && manifest.stems.length > 0) {
    return { vs: manifest.vs, stems: manifest.stems };
  }

  const stems: VsStemRecord[] = [];
  for (const request of await cache.keys()) {
    const parsed = parseCacheKey(request.url);
    if (!parsed || parsed.vsId !== vsId || parsed.stemId === MANIFEST_STEM_ID) continue;
    const response = await cache.match(request);
    if (!response) continue;
    const label = response.headers.get('X-Stem-Label');
    stems.push({
      id: parsed.stemId,
      vsId,
      channelKey: response.headers.get('X-Channel-Key') ?? 'outro',
      label: label ? decodeURIComponent(label) : parsed.stemId,
      sortOrder: stems.length,
      storagePath: '',
      format: null,
      sizeBytes: Number(response.headers.get('X-Size-Bytes')) || null,
      durationSeconds: null,
      sampleRate: null,
      checksum: null,
      createdAt: response.headers.get('X-Cached-At') ?? '',
    });
  }
  if (stems.length === 0) return null;
  return {
    vs: {
      id: vsId, ownerId: '', songId: '', catalogId: null,
      title: 'VS baixado neste aparelho', artist: null, originalKey: null,
      bpm: null, durationSeconds: null, source: 'offline',
      visibility: 'private', status: 'ready', rightsAcceptedAt: null,
      deleted: false, createdAt: manifest?.cachedAt ?? '', updatedAt: manifest?.cachedAt ?? '',
    },
    stems,
  };
}
