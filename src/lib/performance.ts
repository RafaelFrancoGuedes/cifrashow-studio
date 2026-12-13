import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { parseContent } from './chords';
import { formatChordContent } from './chord-format';
import { follow, lineAt, lyricWords, spokenWords, type VoiceStop } from './voice-follow';
export function useAutoScroll(playing: boolean, speed: number, onEnd?: () => void) {
  const sp = useRef(speed); sp.current = speed;
  const end = useRef(onEnd); end.current = onEnd;
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), acc = 0;
    const tick = (t: number) => {
      acc += Math.min(t - last, 100) / 1000 * 22 * sp.current; last = t;
      if (acc >= 1) { const px = Math.floor(acc); acc -= px; window.scrollBy(0, px); }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) { end.current?.(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined; let disposed = false;
    const request = async () => { if (document.visibilityState !== 'visible') return; try { const next = await navigator.wakeLock.request('screen'); if (disposed) await next.release(); else lock = next; } catch { /* unavailable */ } };
    void request(); document.addEventListener('visibilitychange', request);
    return () => { disposed = true; document.removeEventListener('visibilitychange', request); void lock?.release(); };
  }, [on]);
}

/**
 * Turn pages with a sideways swipe, like a book: the page follows the finger, tilts on its spine and
 * flips when released past a quarter of the width (or flicked). Vertical scrolling stays native.
 * Writes --turn-next / --turn-prev (0..1) on the page's parent so hints can follow the drag.
 */
export function usePageSwipe(page: RefObject<HTMLElement | null>, options: { enabled: boolean; canPrev: boolean; canNext: boolean; onTurn: (direction: 1 | -1) => void }) {
  const opts = useRef(options); opts.current = options;
  useEffect(() => {
    const node = page.current; if (!node || !options.enabled) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let start: { x: number; y: number; t: number; id: number } | null = null;
    let axis: 'x' | 'y' | null = null; let dx = 0; let busy = false;
    const hint = (x: number) => {
      const p = Math.min(1, Math.abs(x) / (node.clientWidth * 0.25));
      node.parentElement?.style.setProperty('--turn-next', x < 0 ? String(p) : '0');
      node.parentElement?.style.setProperty('--turn-prev', x > 0 ? String(p) : '0');
    };
    const place = (x: number, animate: boolean) => {
      const w = node.clientWidth || 1; const p = Math.max(-1, Math.min(1, x / w));
      node.style.transition = animate ? 'transform 280ms cubic-bezier(.2,.75,.25,1), opacity 280ms ease' : 'none';
      node.style.transformOrigin = x < 0 ? 'left center' : 'right center';
      node.style.transform = x === 0 ? '' : `perspective(1600px) translateX(${x}px) rotateY(${p * -18}deg)`;
      node.style.opacity = String(1 - Math.abs(p) * 0.45);
      hint(animate ? 0 : x);
    };
    const reset = () => { start = null; axis = null; dx = 0; };
    const down = (e: PointerEvent) => {
      if (busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if ((e.target as HTMLElement | null)?.closest('[data-chord-key],button,a,input,select,textarea,[role="dialog"]')) return;
      start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; axis = null; dx = 0;
    };
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const mx = e.clientX - start.x; const my = e.clientY - start.y;
      if (!axis) {
        if (Math.hypot(mx, my) < 10) return;
        axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y';
        if (axis === 'x') try { node.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      }
      if (axis !== 'x') return;
      dx = mx;
      const blocked = (dx < 0 && !opts.current.canNext) || (dx > 0 && !opts.current.canPrev);
      place(blocked ? dx * 0.2 : dx, false);
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      if (axis !== 'x') { reset(); return; }
      const w = node.clientWidth || 1; const speed = Math.abs(dx) / Math.max(1, performance.now() - start.t);
      const direction: 1 | -1 = dx < 0 ? 1 : -1;
      const allowed = direction === 1 ? opts.current.canNext : opts.current.canPrev;
      const commit = allowed && (Math.abs(dx) > w * 0.25 || (speed > 0.55 && Math.abs(dx) > 40));
      reset();
      if (!commit) { place(0, true); return; }
      if (reduce) { place(0, false); opts.current.onTurn(direction); return; }
      busy = true; place(direction === 1 ? -w : w, true);
      window.setTimeout(() => {
        opts.current.onTurn(direction);
        place(direction === 1 ? w * 0.5 : -w * 0.5, false);
        requestAnimationFrame(() => requestAnimationFrame(() => { place(0, true); busy = false; }));
      }, 260);
    };
    const cancel = (e: PointerEvent) => { if (start && e.pointerId === start.id) { if (axis === 'x') place(0, true); reset(); } };
    node.addEventListener('pointerdown', down); node.addEventListener('pointermove', move); node.addEventListener('pointerup', up); node.addEventListener('pointercancel', cancel);
    return () => { node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', cancel); };
  }, [page, options.enabled]);
}

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; abort: () => void;
};
/**
 * Scroll by the singer's voice, like karaoke: the browser's speech recognition is compared with the lyrics and the
 * line being sung is kept in the middle of the screen. The page moves only on words that match the lyrics.
 * `songKey` restarts the position (a new song); `onStop` reports why listening could not go on.
 */
export function useVoiceFollow(on: boolean, content: string, songKey: string, onStop: (reason: VoiceStop) => void) {
  const sheet = useMemo(() => { const blocks = parseContent(formatChordContent(content)); return { blocks, words: lyricWords(blocks) }; }, [content]);
  const list = useRef(sheet); list.current = sheet;
  const stop = useRef(onStop); stop.current = onStop;
  useEffect(() => {
    if (!on) return;
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) { stop.current('unsupported'); return; }
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cursor = 0; let line: number | null = null; let marked: Element | null = null; let dead = false; let timer = 0;
    const show = () => {
      const next = lineAt(list.current.words, cursor, list.current.blocks); if (next === null || next === line) return;
      line = next;
      const el = document.querySelector(`[data-testid="chord-sheet"] [data-line="${next}"]`); if (!el) return;
      marked?.classList.remove('singing-line'); el.classList.add('singing-line'); marked = el;
      el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    };
    const rec = new Ctor(); rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
    rec.onresult = (event) => {
      const n = event.results.length; const latest = event.results[n - 1]; if (!latest) return;
      const before = n > 1 ? event.results[n - 2]?.[0]?.transcript ?? '' : '';
      // Every reading the recognizer offers for the latest phrase is tried; the one that moves least wins, so the page never runs ahead of the singer.
      let moved = cursor;
      for (let a = 0; a < latest.length; a++) {
        const at = follow(list.current.words, cursor, spokenWords(`${before} ${latest[a]?.transcript ?? ''}`).slice(-7));
        if (at > cursor && (moved === cursor || at < moved)) moved = at;
      }
      if (moved !== cursor) { cursor = moved; show(); }
    };
    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') { dead = true; stop.current('denied'); }
      else if (event.error === 'network') { dead = true; stop.current('network'); }
    };
    // The browser ends listening after a silence: keep it going for the whole song.
    const begin = () => { if (dead) return; try { rec.start(); } catch { /* already listening */ } };
    rec.onend = () => { if (!dead) timer = window.setTimeout(begin, 250); };
    begin();
    return () => { dead = true; window.clearTimeout(timer); rec.onresult = null; rec.onend = null; rec.onerror = null; try { rec.abort(); } catch { /* not started */ } marked?.classList.remove('singing-line'); };
  }, [on, songKey]);
}
