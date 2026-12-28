/**
 * VsEngine — multitrack VS (backing track) player on Web Audio.
 *
 * No dependencies. Intended to live at `src/lib/vs-engine.ts` in CifraShow.
 *
 * Signal graph:
 *
 *   stem source -> stem gain --+--> music bus -> pitch shifter -> master -> destination
 *                              |
 *   click source -> stem gain -+--> click bus -> delay ----------> master -> destination
 *
 * Pitch / tempo model (independent controls, no external library):
 *   - Every BufferSource runs at `playbackRate = rate`, which moves tempo and
 *     pitch together.
 *   - A homemade granular (overlap-add) pitch shifter on the music bus then
 *     corrects the pitch by `-12 * log2(rate) + semitones`, i.e. it applies a
 *     pitch factor of `2^(semitones/12) / rate`. Net result: tempo follows
 *     `rate`, pitch follows `semitones` only.
 *   - The click channel (channelKey === "click", case-insensitive) bypasses
 *     the pitch shifter, as required, but passes through a DelayNode equal to
 *     the shifter's nominal latency so click and music stay aligned. The
 *     click's own pitch still follows `rate` (it is a transient; only its
 *     timing matters).
 *
 * Honest limits of the pitch shifter:
 *   - It is a simple two-grain overlap-add shifter (4096-sample window,
 *     ~85 ms at 48 kHz), not a phase vocoder or a commercial algorithm.
 *     Expect smeared transients, some warbling/chorus on sustained notes and
 *     shifted formants (voices get chipmunk/deep character). It sounds best
 *     within roughly +/-6 semitones and rate 0.5–1.5; wider settings are
 *     allowed but artifacts grow quickly.
 *   - Corrections smaller than 0.5 semitone are crossfaded with a dry path
 *     (delayed by the same latency) so that the exact-unity case
 *     (rate = 1, semitones = 0) is clean instead of comb-filtered. In that
 *     blend region the result is chorus-like and the pitch is approximate.
 *   - The music bus therefore always lags the timeline by ~2048 samples
 *     (~43 ms at 48 kHz) when the shifter is active; the click delay matches
 *     it, so stems stay in sync with each other. `now()` reports timeline
 *     position, not the (slightly later) moment sound leaves the speaker;
 *     output/base latency of the device is not compensated.
 *   - One shifter processes the summed music mix, not each stem. Per-stem
 *     gain/mute/solo (via setGain) still works because gains sit before the
 *     sum, but pitch artifacts apply to the mix as a whole.
 *   - The worklet is loaded from a Blob URL. A strict CSP without
 *     `worker-src blob:` (or an old browser without AudioWorklet) makes it
 *     fail; the engine then degrades gracefully: music plays without pitch
 *     correction (semitones have no effect, rate changes pitch along with
 *     tempo) and `pitchSupported` becomes false. Check it after `load()`.
 *
 * Other limits:
 *   - All stems are fully decoded into RAM (Float32 PCM). Budget roughly
 *     21 MB per minute per stereo stem at 44.1 kHz, so 10 stems x 4 min is
 *     ~850 MB — mind low-end phones. There is no streaming from disk/network.
 *   - `load()` is atomic: the previous stems keep playing until the new set
 *     is fully decoded; on failure the old state is untouched. Only the most
 *     recent concurrent `load()` wins; superseded ones reject.
 *   - `dispose()` is terminal: create a new VsEngine to play again.
 *
 * Usage:
 *   const engine = new VsEngine();
 *   await engine.load(stems, (done, total) => { ... });
 *   engine.setGain(clickStemId, 0.8);
 *   engine.setSemitones(-2);
 *   engine.setRate(0.9);
 *   await engine.play();
 */

export type VsStemBuffer = {
  id: string;
  channelKey: string;
  label: string;
  buffer: AudioBuffer;
};

export type VsStemInput = {
  id: string;
  channelKey: string;
  label: string;
  arrayBuffer: ArrayBuffer;
};

export type VsLoadProgress = (loaded: number, total: number) => void;

// Granular window of the pitch shifter, in samples. The worklet source below
// is generated from this constant so engine and processor never disagree.
const PITCH_WINDOW = 4096;
const PITCH_LATENCY_SAMPLES = PITCH_WINDOW / 2;
const CLICK_CHANNEL_KEY = 'click';

// Small scheduling headroom so every source starts on the exact same tick.
const START_LEAD_SECONDS = 0.05;

// Accepted control ranges (values outside are clamped, non-finite ignored).
const MIN_RATE = 0.25;
const MAX_RATE = 2;
const MIN_SEMITONES = -12;
const MAX_SEMITONES = 12;
const MAX_GAIN = 4;

// Parallel decodeAudioData calls during load(): fast, without decoding a
// whole 10-stem pack at once.
const DECODE_CONCURRENCY = 3;
const WORKLET_LOAD_TIMEOUT_MS = 5000;

type InternalStem = VsStemBuffer & { gainNode: GainNode | null };

type ActiveSource = {
  source: AudioBufferSourceNode;
  stemId: string;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isClickChannel(channelKey: string): boolean {
  return channelKey.trim().toLowerCase() === CLICK_CHANNEL_KEY;
}

/** Inline AudioWorklet processor: two-grain overlap-add pitch shifter. */
function buildPitchWorkletSource(): string {
  return `
const WINDOW = ${PITCH_WINDOW};
const BUFFER_SIZE = 32768;
const MASK = BUFFER_SIZE - 1;

// Full wet beyond 0.5 semitone of correction; exact unity stays dry/clean.
function wetFor(factor) {
  const semis = Math.abs(12 * Math.log2(Math.min(8, Math.max(0.125, factor))));
  return Math.min(1, semis / 0.5);
}

class VsPitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{
      name: 'pitchFactor',
      defaultValue: 1,
      minValue: 0.125,
      maxValue: 8,
      automationRate: 'k-rate',
    }];
  }

  constructor(options) {
    super();
    this.buffers = [new Float32Array(BUFFER_SIZE), new Float32Array(BUFFER_SIZE)];
    this.write = 0;
    this.phase = 0;
    const initial =
      options && options.processorOptions ? options.processorOptions.initialFactor : 1;
    this.wet = wetFor(initial || 1);
    this.wetCoeff = 1 - Math.exp(-1 / (0.03 * sampleRate));
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'flush') {
        this.buffers[0].fill(0);
        this.buffers[1].fill(0);
        this.phase = 0;
      }
    };
  }

  read(channel, delay) {
    const pos = this.write - delay;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const buf = this.buffers[channel];
    const a = buf[i0 & MASK];
    const b = buf[(i0 + 1) & MASK];
    return a + (b - a) * frac;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const frames = output[0].length;
    let factor = parameters.pitchFactor[0] || 1;
    factor = Math.min(8, Math.max(0.125, factor));
    const targetWet = wetFor(factor);
    // Read pointers move at "factor" relative to the write pointer, so the
    // grain delay changes by (1 - factor) samples per sample.
    const phaseStep = (1 - factor) / WINDOW;
    const inChannels = input ? input.length : 0;

    for (let i = 0; i < frames; i++) {
      for (let ch = 0; ch < 2; ch++) {
        const srcCh = inChannels === 0 ? -1 : Math.min(ch, inChannels - 1);
        this.buffers[ch][this.write] = srcCh < 0 ? 0 : input[srcCh][i];
      }

      this.wet += (targetWet - this.wet) * this.wetCoeff;

      // Two grains half a window apart; Hann weights sum to 1.
      const w1 = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase);
      const d1 = this.phase * WINDOW;
      const d2 = ((this.phase + 0.5) % 1) * WINDOW;

      for (let ch = 0; ch < output.length; ch++) {
        const bufCh = Math.min(ch, 1);
        const wetSample = w1 * this.read(bufCh, d1) + (1 - w1) * this.read(bufCh, d2);
        const drySample = this.read(bufCh, WINDOW / 2);
        output[ch][i] = drySample * (1 - this.wet) + wetSample * this.wet;
      }

      this.phase += phaseStep;
      this.phase -= Math.floor(this.phase);
      this.write = (this.write + 1) & MASK;
    }
    return true;
  }
}

registerProcessor('vs-pitch-shifter', VsPitchShifter);
`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class VsEngine {
  /** Called once when playback reaches the end naturally (not on pause/seek). */
  onEnded: (() => void) | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private clickBus: GainNode | null = null;
  private clickDelay: DelayNode | null = null;
  private pitchNode: AudioWorkletNode | null = null;
  private pitchRouteReady = false;
  private pitchSetupPromise: Promise<void> | null = null;
  private pitchSupportedValue: boolean;

  private stems: InternalStem[] = [];
  private activeSources: ActiveSource[] = [];
  private gainById = new Map<string, number>();

  private masterValue = 1;
  private semitonesValue = 0;
  private rateValue = 1;

  private durationValue = 0;
  private playingValue = false;
  private pausedPosition = 0;
  private startOffset = 0;
  private startedAtCtxTime = 0;

  private disposed = false;
  // Invalidates stale onended callbacks whenever sources are recreated.
  private sessionSeq = 0;
  // Only the latest load() may swap stems in.
  private loadSeq = 0;
  // A pause/load/dispose during play()'s awaits cancels that play().
  private playSeq = 0;

  constructor() {
    // Optimistic feature check; the definitive answer is known after load(),
    // when the worklet module has actually been loaded (CSP can block it).
    this.pitchSupportedValue =
      typeof globalThis.AudioContext !== 'undefined' &&
      typeof globalThis.AudioWorkletNode !== 'undefined';
  }

  get playing(): boolean {
    return this.playingValue;
  }

  get duration(): number {
    return this.durationValue;
  }

  /** False when AudioWorklet is unavailable/blocked: pitch correction is off. */
  get pitchSupported(): boolean {
    return this.pitchSupportedValue;
  }

  get semitones(): number {
    return this.semitonesValue;
  }

  get rate(): number {
    return this.rateValue;
  }

  /**
   * Decode and install a new set of stems. The caller's ArrayBuffers are
   * copied before decoding (decodeAudioData detaches what it receives), so
   * they remain usable afterwards. Playback of the previous set continues
   * until the new one is ready, then stops with position reset to 0.
   */
  async load(
    stems: VsStemInput[],
    onProgress?: VsLoadProgress,
  ): Promise<{ duration: number }> {
    this.assertUsable();
    if (!Array.isArray(stems) || stems.length === 0) {
      throw new Error('Nenhuma pista informada para carregar.');
    }
    const seenIds = new Set<string>();
    for (const stem of stems) {
      if (!stem || typeof stem.id !== 'string' || stem.id.length === 0) {
        throw new Error('Pista sem identificador válido.');
      }
      if (seenIds.has(stem.id)) {
        throw new Error(`Identificador de pista duplicado: "${stem.id}".`);
      }
      seenIds.add(stem.id);
      const data = stem.arrayBuffer;
      if (!data || typeof data.slice !== 'function' || data.byteLength === 0) {
        throw new Error(
          `A pista "${stem.label || stem.id}" está vazia ou inválida.`,
        );
      }
    }

    const ctx = this.ensureContext();
    const loadToken = ++this.loadSeq;
    this.playSeq++; // a pending play() must not start over the new stems

    // Pitch routing setup runs alongside decoding; it never rejects
    // (failure degrades to no pitch correction).
    const pitchReady = this.ensurePitchRoute();

    const decoded: VsStemBuffer[] = new Array(stems.length);
    let nextIndex = 0;
    let completed = 0;
    const errors: Error[] = [];

    const worker = async (): Promise<void> => {
      while (errors.length === 0) {
        const index = nextIndex++;
        if (index >= stems.length) return;
        const stem = stems[index];
        if (!stem) return;
        try {
          // Copy first: decodeAudioData consumes (detaches) its input.
          const copy = stem.arrayBuffer.slice(0);
          const buffer = await ctx.decodeAudioData(copy);
          decoded[index] = {
            id: stem.id,
            channelKey: typeof stem.channelKey === 'string' ? stem.channelKey : '',
            label: stem.label || stem.id,
            buffer,
          };
          completed++;
          if (onProgress) {
            try {
              onProgress(completed, stems.length);
            } catch {
              // A broken progress callback must not fail the load.
            }
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          errors.push(
            new Error(
              `Não foi possível decodificar a pista "${stem.label || stem.id}". ` +
                `Verifique se o arquivo de áudio está íntegro. (${detail})`,
            ),
          );
          return;
        }
      }
    };

    const workers: Promise<void>[] = [];
    const workerCount = Math.min(DECODE_CONCURRENCY, stems.length);
    for (let i = 0; i < workerCount; i++) workers.push(worker());
    await Promise.all(workers);
    await pitchReady;

    if (this.disposed) {
      throw new Error('Este player já foi descartado (dispose). Crie um novo VsEngine.');
    }
    if (errors.length > 0) throw errors[0];
    if (loadToken !== this.loadSeq) {
      throw new Error('Carregamento substituído por outro mais recente.');
    }

    // Swap in the new stems only now that everything decoded successfully.
    this.stopPlayback();
    for (const old of this.stems) {
      old.gainNode?.disconnect();
    }
    this.stems = decoded.map((stem) => {
      const gainNode = ctx.createGain();
      gainNode.gain.value = this.gainById.get(stem.id) ?? 1;
      gainNode.connect(
        isClickChannel(stem.channelKey) ? this.clickBus! : this.musicBus!,
      );
      return { ...stem, gainNode };
    });
    this.durationValue = this.stems.reduce(
      (max, stem) => Math.max(max, stem.buffer.duration),
      0,
    );
    this.pausedPosition = 0;
    this.startOffset = 0;

    return { duration: this.durationValue };
  }

  /**
   * Start or resume playback. Without an offset, resumes from the paused
   * position (restarting from 0 if already at the end). With an offset,
   * (re)starts at that position. Calling play() while already playing
   * without an offset is a no-op.
   */
  async play(offsetSeconds?: number): Promise<void> {
    this.assertUsable();
    if (this.stems.length === 0) {
      throw new Error('Nenhuma pista carregada. Chame load() antes de play().');
    }
    if (this.playingValue && offsetSeconds === undefined) return;

    const ctx = this.ensureContext();
    const playToken = ++this.playSeq;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        throw new Error(
          'Não foi possível iniciar o áudio. Toque na tela e tente novamente.',
        );
      }
    }
    await this.ensurePitchRoute();

    // A pause(), load() or dispose() during the awaits cancels this play().
    if (this.disposed || playToken !== this.playSeq) return;
    if (this.stems.length === 0) return;
    if (this.playingValue && offsetSeconds === undefined) return;

    let target: number;
    if (offsetSeconds !== undefined && Number.isFinite(offsetSeconds)) {
      target = clamp(offsetSeconds, 0, this.durationValue);
    } else if (this.pausedPosition >= this.durationValue - 0.001) {
      target = 0; // play() at the end restarts, like a media player
    } else {
      target = this.pausedPosition;
    }

    if (target >= this.durationValue) {
      this.stopPlayback();
      this.pausedPosition = this.durationValue;
      this.fireEnded();
      return;
    }
    this.startSources(target);
  }

  pause(): void {
    this.playSeq++; // cancel a play() still waiting on resume/worklet
    if (!this.playingValue) return;
    this.pausedPosition = this.now();
    this.stopPlayback();
  }

  /** Move the playhead; recreates sources when playing. */
  seek(seconds: number): void {
    if (this.disposed || !Number.isFinite(seconds)) return;
    const target = clamp(seconds, 0, this.durationValue);
    if (!this.playingValue) {
      this.pausedPosition = target;
      return;
    }
    if (target >= this.durationValue) {
      this.stopPlayback();
      this.pausedPosition = this.durationValue;
      this.fireEnded();
      return;
    }
    this.startSources(target);
  }

  /** Current timeline position in seconds, exact w.r.t. ctx.currentTime. */
  now(): number {
    if (this.playingValue && this.ctx) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime);
      return clamp(
        this.startOffset + elapsed * this.rateValue,
        0,
        this.durationValue,
      );
    }
    return this.pausedPosition;
  }

  /** Per-stem gain (0 = mute). May be set before load(); it is remembered. */
  setGain(id: string, gain: number): void {
    if (this.disposed || !Number.isFinite(gain)) return;
    const value = clamp(gain, 0, MAX_GAIN);
    this.gainById.set(id, value);
    const stem = this.stems.find((s) => s.id === id);
    if (stem?.gainNode && this.ctx) {
      stem.gainNode.gain.setTargetAtTime(value, this.ctx.currentTime, 0.015);
    }
  }

  setMaster(gain: number): void {
    if (this.disposed || !Number.isFinite(gain)) return;
    this.masterValue = clamp(gain, 0, MAX_GAIN);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.masterValue,
        this.ctx.currentTime,
        0.015,
      );
    }
  }

  /** Pitch shift in semitones (-12..+12), tempo unchanged. */
  setSemitones(n: number): void {
    if (this.disposed || !Number.isFinite(n)) return;
    this.semitonesValue = clamp(n, MIN_SEMITONES, MAX_SEMITONES);
    this.updatePitchFactor();
  }

  /** Tempo multiplier (0.25..2), pitch unchanged when pitchSupported. */
  setRate(rate: number): void {
    if (this.disposed || !Number.isFinite(rate)) return;
    const value = clamp(rate, MIN_RATE, MAX_RATE);
    if (value === this.rateValue) return;

    if (this.playingValue && this.ctx) {
      // Re-anchor the position math before changing the rate so now() stays
      // exact. If sources have not started yet (scheduling lead), keep the
      // future start time and just change their rate.
      if (this.ctx.currentTime >= this.startedAtCtxTime) {
        this.startOffset = this.now();
        this.startedAtCtxTime = this.ctx.currentTime;
      }
      for (const { source } of this.activeSources) {
        source.playbackRate.value = value;
      }
    }
    this.rateValue = value;
    this.updatePitchFactor();
  }

  /** Stop everything, release buffers and close the AudioContext. Terminal. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadSeq++;
    this.playSeq++;
    this.stopPlayback();

    for (const stem of this.stems) {
      stem.gainNode?.disconnect();
    }
    // Dropping every reference is what releases the decoded PCM to the GC.
    this.stems = [];
    this.gainById.clear();
    this.durationValue = 0;
    this.pausedPosition = 0;
    this.startOffset = 0;
    this.onEnded = null;
    this.pitchSupportedValue = false;

    this.musicBus?.disconnect();
    this.clickBus?.disconnect();
    this.clickDelay?.disconnect();
    this.pitchNode?.disconnect();
    this.masterGain?.disconnect();
    this.musicBus = null;
    this.clickBus = null;
    this.clickDelay = null;
    this.pitchNode = null;
    this.masterGain = null;
    this.pitchSetupPromise = null;
    this.pitchRouteReady = false;

    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }

  // ------------------------------------------------------------------ setup

  private assertUsable(): void {
    if (this.disposed) {
      throw new Error('Este player já foi descartado (dispose). Crie um novo VsEngine.');
    }
  }

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;

    const ctor =
      globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!ctor) {
      throw new Error('Web Audio não é suportado neste navegador.');
    }

    let ctx: AudioContext;
    try {
      ctx = new ctor({ latencyHint: 'interactive' });
    } catch {
      throw new Error(
        'Não foi possível criar o contexto de áudio. Feche outras abas com áudio e tente novamente.',
      );
    }

    this.ctx = ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterValue;
    this.masterGain.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    // musicBus is connected to master (directly or via the pitch shifter)
    // by ensurePitchRoute(), which load()/play() always await first.

    this.clickBus = ctx.createGain();
    this.clickDelay = ctx.createDelay(1);
    this.clickDelay.delayTime.value = 0;
    this.clickBus.connect(this.clickDelay);
    this.clickDelay.connect(this.masterGain);

    return ctx;
  }

  /** Pitch factor the shifter must apply: 2^(semitones/12) / rate. */
  private currentPitchFactor(): number {
    return Math.pow(2, this.semitonesValue / 12) / this.rateValue;
  }

  private updatePitchFactor(): void {
    if (!this.pitchNode || !this.ctx) return;
    const param = this.pitchNode.parameters.get('pitchFactor');
    if (param) {
      param.setTargetAtTime(
        clamp(this.currentPitchFactor(), 0.125, 8),
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  /**
   * Load the worklet and route the music bus. Never rejects: any failure
   * (no AudioWorklet, CSP blocking blob:, timeout) degrades to direct
   * routing without pitch correction.
   */
  private ensurePitchRoute(): Promise<void> {
    if (this.pitchRouteReady) return Promise.resolve();
    if (this.pitchSetupPromise) return this.pitchSetupPromise;

    this.pitchSetupPromise = (async () => {
      const ctx = this.ctx;
      const musicBus = this.musicBus;
      const master = this.masterGain;
      if (!ctx || !musicBus || !master) return;

      let node: AudioWorkletNode | null = null;
      const workletAvailable =
        typeof ctx.audioWorklet !== 'undefined' &&
        typeof globalThis.AudioWorkletNode !== 'undefined' &&
        typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function';

      if (workletAvailable) {
        let url: string | null = null;
        try {
          url = URL.createObjectURL(
            new Blob([buildPitchWorkletSource()], {
              type: 'application/javascript',
            }),
          );
          await withTimeout(
            ctx.audioWorklet.addModule(url),
            WORKLET_LOAD_TIMEOUT_MS,
            'Tempo esgotado ao carregar o processador de pitch.',
          );
          if (!this.disposed) {
            node = new AudioWorkletNode(ctx, 'vs-pitch-shifter', {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [2],
              parameterData: { pitchFactor: this.currentPitchFactor() },
              processorOptions: { initialFactor: this.currentPitchFactor() },
            });
            node.onprocessorerror = () => this.handlePitchFailure();
          }
        } catch {
          node = null;
        } finally {
          if (url) URL.revokeObjectURL(url);
        }
      }

      if (this.disposed) {
        node?.disconnect();
        return;
      }

      if (node) {
        this.pitchNode = node;
        this.pitchSupportedValue = true;
        musicBus.connect(node);
        node.connect(master);
        if (this.clickDelay) {
          // Align click with the shifter's nominal latency.
          this.clickDelay.delayTime.value =
            PITCH_LATENCY_SAMPLES / ctx.sampleRate;
        }
        this.updatePitchFactor();
      } else {
        this.pitchSupportedValue = false;
        musicBus.connect(master);
        if (this.clickDelay) this.clickDelay.delayTime.value = 0;
        console.warn(
          '[VsEngine] AudioWorklet indisponível ou bloqueado: ' +
            'tocando sem correção de pitch (semitons ignorados; ' +
            'a velocidade altera o tom junto).',
        );
      }
      this.pitchRouteReady = true;
    })();

    return this.pitchSetupPromise;
  }

  /** The worklet crashed mid-playback: reroute music directly to master. */
  private handlePitchFailure(): void {
    if (this.disposed || !this.pitchNode || !this.musicBus || !this.masterGain) {
      return;
    }
    try {
      this.musicBus.disconnect(this.pitchNode);
    } catch {
      // Already disconnected; nothing to undo.
    }
    this.pitchNode.disconnect();
    this.pitchNode = null;
    this.pitchSupportedValue = false;
    this.musicBus.connect(this.masterGain);
    if (this.clickDelay && this.ctx) {
      this.clickDelay.delayTime.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    }
    console.warn(
      '[VsEngine] O processador de pitch falhou: ' +
        'continuando sem correção de pitch.',
    );
  }

  // -------------------------------------------------------------- playback

  /** (Re)create every BufferSource and start them all on the same tick. */
  private startSources(offset: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.stopSources();

    // Flush stale audio from the pitch delay line and the click delay so a
    // seek/restart never bleeds the previous position.
    this.pitchNode?.port.postMessage({ type: 'flush' });
    this.resetClickDelay();

    const session = ++this.sessionSeq;
    const when = ctx.currentTime + START_LEAD_SECONDS;
    this.startOffset = offset;
    this.startedAtCtxTime = when;
    this.pausedPosition = offset;
    this.playingValue = true;

    // The longest stem defines the end of the song.
    let longestId: string | null = null;
    let longestDuration = -1;
    for (const stem of this.stems) {
      if (stem.buffer.duration > longestDuration) {
        longestDuration = stem.buffer.duration;
        longestId = stem.id;
      }
    }

    for (const stem of this.stems) {
      if (!stem.gainNode) continue;
      // Stems already finished at this offset simply stay silent.
      if (offset >= stem.buffer.duration) continue;
      const source = ctx.createBufferSource();
      source.buffer = stem.buffer;
      source.playbackRate.value = this.rateValue;
      source.connect(stem.gainNode);
      if (stem.id === longestId) {
        source.onended = () => this.handleNaturalEnd(session);
      }
      source.start(when, offset);
      this.activeSources.push({ source, stemId: stem.id });
    }

    if (this.activeSources.length === 0) {
      // Defensive: offset < duration guarantees the longest stem starts.
      this.playingValue = false;
      this.pausedPosition = this.durationValue;
      this.fireEnded();
    }
  }

  private resetClickDelay(): void {
    const ctx = this.ctx;
    if (!ctx || !this.clickBus || !this.masterGain) return;
    // A fresh DelayNode has an empty buffer; the old one is discarded.
    this.clickDelay?.disconnect();
    this.clickDelay = ctx.createDelay(1);
    this.clickDelay.delayTime.value = this.pitchNode
      ? PITCH_LATENCY_SAMPLES / ctx.sampleRate
      : 0;
    this.clickBus.connect(this.clickDelay);
    this.clickDelay.connect(this.masterGain);
  }

  private stopSources(): void {
    for (const { source } of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Source may have already ended; stopping again is harmless to skip.
      }
      source.disconnect();
    }
    this.activeSources = [];
  }

  private stopPlayback(): void {
    this.sessionSeq++; // invalidate any pending onended
    this.playingValue = false;
    this.stopSources();
  }

  private handleNaturalEnd(session: number): void {
    if (session !== this.sessionSeq || !this.playingValue) return;
    this.playingValue = false;
    this.pausedPosition = this.durationValue;
    this.stopSources();
    this.fireEnded();
  }

  private fireEnded(): void {
    if (!this.onEnded) return;
    try {
      this.onEnded();
    } catch (error) {
      console.error('[VsEngine] Erro no callback onEnded:', error);
    }
  }
}
