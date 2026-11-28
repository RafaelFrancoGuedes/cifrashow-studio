import { useEffect, useRef } from 'react';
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
