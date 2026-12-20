/**
 * After a new version goes live, a page still running the previous build asks
 * for code files by their old names, which are gone, and the screen it was
 * opening fails ("error loading dynamically imported module"). The fix is to
 * load the page again, which picks up the new build. Once only: if it fails
 * again within a minute something else is wrong, and the error screen shows.
 */

const KEY = 'bt-new-build-reload';
const WINDOW_MS = 60_000;

/** The wording each browser uses for a code file that couldn't be fetched. */
export function isStaleBuildError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? err ?? '');
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading chunk \d+ failed/i.test(msg);
}

/** Loads the page again for the new build, unless that was just tried. True when reloading. */
export function reloadForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // No session storage: reloading could loop, so show the error instead.
    return false;
  }
  window.location.reload();
  return true;
}

/** Vite reports a failed preload of a screen's code or styles here: reload for the new build. */
export function installStaleBuildReload() {
  window.addEventListener('vite:preloadError', (e) => {
    if (reloadForNewBuild()) e.preventDefault();
  });
}

/** The entry script this page is running, e.g. /assets/index-AbC123.js (none in dev). */
function runningEntry(): string | null {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return el ? new URL(el.src, location.href).pathname : null;
}

/**
 * Whether a newer build is live than the one this page runs. An iPhone's
 * home-screen app can keep a page from weeks before (a rider hit a crash on
 * 2026-12-20 running the 2026-10-29 build, which couldn't read the ride the new
 * build had saved), and nothing in it asks for a missing file, so the preload
 * check never fires. Reads the site's own index.html (static hosting, no server
 * cost), never cached.
 */
export async function newerBuildLive(): Promise<boolean> {
  const mine = runningEntry();
  if (!mine) return false;
  try {
    const res = await fetch(`/?build-check=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const live = (await res.text()).match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
    return Boolean(live && live !== mine);
  } catch {
    return false;
  }
}

const CHECK_KEY = 'bt-build-checked';
const CHECK_EVERY_MS = 30 * 60_000;

/**
 * At launch and whenever the app comes back to the front (at most every half
 * hour), reloads into a newer build if one is live, but never mid-ride or in a
 * convoy, where a reload would cost the rider more than an old build does.
 */
export function installBuildCheck(busy: () => boolean) {
  const check = async () => {
    try {
      const last = Number(sessionStorage.getItem(CHECK_KEY) || 0);
      if (Date.now() - last < CHECK_EVERY_MS) return;
      sessionStorage.setItem(CHECK_KEY, String(Date.now()));
    } catch {
      return;
    }
    if (busy() || !(await newerBuildLive()) || busy()) return;
    reloadForNewBuild();
  };
  setTimeout(check, 4000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
}
