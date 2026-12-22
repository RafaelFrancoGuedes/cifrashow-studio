// Offline support: the single place that registers the app's service worker (/sw.js, generated at build).
// It never registers in development, inside the editor preview or on preview hosts, and `?sw=off` turns it off.

const PLATFORM_DOMAINS = ['.lovable.app', '.gpt-eng.com', '.gptengineer.run'];

/** True for Lovable preview and editor hosts, where a service worker would serve stale builds. */
export function isPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const label = host.split('.')[0] ?? '';
  if (PLATFORM_DOMAINS.some((domain) => host.endsWith(domain)) && (/^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label) || /^project--.+-dev$/.test(label))) return true;
  return ['lovableproject.com', 'lovableproject-dev.com', 'beta.lovable.dev'].some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** Pages worth keeping for offline: the app's own screens, never sign-in callbacks or band invitations. */
export function offlinePage(pathname: string): boolean {
  return pathname.startsWith('/') && !pathname.startsWith('/~oauth') && !pathname.startsWith('/api/') && !pathname.startsWith('/banda/');
}

let scope = '';

async function keep(paths: string[]) {
  if (!scope || !navigator.onLine) return;
  try {
    const cache = await caches.open(`workbox-runtime-${scope}`);
    for (const path of new Set(paths.filter(offlinePage))) {
      if (!(await cache.match(path))) await cache.add(path).catch(() => { /* the page stays online-only */ });
    }
  } catch { /* offline support is optional */ }
}

/** Keeps a visited screen so that it also opens without internet. */
export function rememberPage(pathname: string) { void keep([pathname]); }

export async function registerOffline() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const refused = !import.meta.env.PROD || window.self !== window.top || isPreviewHost(window.location.hostname) || new URLSearchParams(window.location.search).get('sw') === 'off';
  try {
    if (refused) {
      const all = await navigator.serviceWorker.getRegistrations();
      await Promise.all(all.filter((r) => [r.active, r.waiting, r.installing].some((w) => w && new URL(w.scriptURL).pathname === '/sw.js')).map((r) => r.unregister()));
      return;
    }
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    scope = registration.scope;
    await keep(['/', window.location.pathname]);
  } catch { /* without a service worker the app simply needs internet to open */ }
}
