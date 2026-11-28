import { MOCK } from './config';
import { currentToken, getToken, hadSignedIn, signIn, signOut, trySilent } from './auth';
import { ancestors, FOLDER, getFile, getVideos, list, listSharedDrives, SHARED, type DriveItem, type Trail } from './drive';
import { registerSW } from './sw-bridge';

const app = document.getElementById('app')!;
const authBtn = document.getElementById('auth') as HTMLButtonElement;
const search = document.getElementById('search') as HTMLInputElement;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (ms?: string) => {
  if (!ms) return '';
  const s = Math.round(Number(ms) / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
};

// ---- progress storage (per file, localStorage) ----
type Prog = { t: number; d: number };
const progKey = (id: string) => 'p:' + id;
const getProg = (id: string): Prog | null => { try { return JSON.parse(localStorage.getItem(progKey(id)) || 'null'); } catch { return null; } };
const setProg = (id: string, p: Prog) => { try { localStorage.setItem(progKey(id), JSON.stringify(p)); } catch {} };

// ---- sorting (client-side; remembered in localStorage) ----
type SortKey = 'name' | 'date';
type Dir = 'asc' | 'desc';
let sortKey: SortKey = 'name';
let sortDir: Dir = 'asc';
try {
  const saved = JSON.parse(localStorage.getItem('sort') || 'null');
  if (saved && (saved.key === 'name' || saved.key === 'date') && (saved.dir === 'asc' || saved.dir === 'desc')) { sortKey = saved.key; sortDir = saved.dir; }
} catch {}
const saveSort = () => { try { localStorage.setItem('sort', JSON.stringify({ key: sortKey, dir: sortDir })); } catch {} };

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';

/** Folders first, then videos; each group ordered by the current sort. Items without a date sort last. */
function sorted(items: DriveItem[]): DriveItem[] {
  const sign = sortDir === 'asc' ? 1 : -1;
  const byName = (a: DriveItem, b: DriveItem) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const byDate = (a: DriveItem, b: DriveItem) => {
    if (!a.modifiedTime || !b.modifiedTime) return a.modifiedTime ? -1 : b.modifiedTime ? 1 : byName(a, b);
    return Date.parse(a.modifiedTime) - Date.parse(b.modifiedTime) || byName(a, b);
  };
  const cmp = sortKey === 'name' ? byName : byDate;
  const isF = (i: DriveItem) => (i.mimeType === FOLDER ? 0 : 1);
  return [...items].sort((a, b) => isF(a) - isF(b) || (sortKey === 'date' && (!a.modifiedTime || !b.modifiedTime) ? cmp(a, b) : sign * cmp(a, b)));
}

function sortBar(): string {
  const o = (v: SortKey, label: string) => `<option value="${v}" ${sortKey === v ? 'selected' : ''}>${label}</option>`;
  const dirLabel = sortKey === 'name' ? (sortDir === 'asc' ? 'A → Z' : 'Z → A') : sortDir === 'asc' ? 'Oldest first' : 'Newest first';
  return `<div class="sortbar"><label>Sort <select id="sk">${o('name', 'Name')}${o('date', 'Date modified')}</select></label><button id="sd" class="ghost" title="Toggle direction">${sortDir === 'asc' ? '↑' : '↓'} ${dirLabel}</button></div>`;
}

/** Render a grid with the sort bar; re-renders in place when the sort changes. */
function showItems(nav: string, items: DriveItem[], extra = '') {
  const draw = () => {
    app.innerHTML = `${nav}${extra}${sortBar()}<div class="grid">${sorted(items).map(card).join('')}</div>`;
    (document.getElementById('sk') as HTMLSelectElement).onchange = (e) => { sortKey = (e.target as HTMLSelectElement).value as SortKey; saveSort(); draw(); };
    (document.getElementById('sd') as HTMLButtonElement).onclick = () => { sortDir = sortDir === 'asc' ? 'desc' : 'asc'; saveSort(); draw(); };
  };
  draw();
}

let swReady: Promise<void> | null = null;
let refreshTimer: number | undefined;

function renderAuth() {
  const signed = !!currentToken();
  authBtn.hidden = false;
  authBtn.textContent = signed ? 'Sign out' : 'Sign in with Google';
  authBtn.className = signed ? 'ghost' : '';
  search.hidden = !signed;
}

authBtn.onclick = async () => {
  if (currentToken()) { signOut(); renderAuth(); location.hash = '#/'; return route(); }
  try { await signIn(); await onSignedIn(); } catch (e) { signInFailed(e); }
};

const SIGNIN_ERRORS: Record<string, string> = {
  popup_closed: 'Sign-in was cancelled.',
  popup_failed_to_open: 'Your browser blocked the sign-in popup. Allow popups for this site and try again.',
  access_denied: 'Access was not granted. Sign in again and approve read-only access to continue.',
};

/** Back to the signed-out screen (with its button) plus a friendly reason. */
async function signInFailed(e: unknown) {
  const raw = e instanceof Error ? e.message : String(e);
  await route();
  const box = document.querySelector('#app .center');
  if (box) box.insertAdjacentHTML('afterbegin', `<div class="err" style="margin-bottom:12px">${esc(SIGNIN_ERRORS[raw] ?? raw)}</div>`);
  else showError(e);
}

async function onSignedIn() {
  swReady ??= registerSW();
  await swReady;
  renderAuth();
  scheduleRefresh();
  route();
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  // Best-effort silent renewal; if Google needs interaction the button flips back to "Sign in".
  refreshTimer = window.setTimeout(async () => { await trySilent(); renderAuth(); }, 50 * 60 * 1000);
}

function showError(e: unknown) {
  app.innerHTML = `<div class="center err">${esc(e instanceof Error ? e.message : String(e))}</div>`;
}

let searchTimer: number | undefined;
search.oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    const q = search.value.trim();
    location.hash = q ? '#/search/' + encodeURIComponent(q) : '#/';
  }, 300);
};

async function route() {
  if (!currentToken()) {
    app.innerHTML = `<div class="center">Sign in to browse and play videos from your Google Drive.<br><button id="cta" class="cta">Sign in with Google</button></div>`;
    document.getElementById('cta')!.onclick = () => authBtn.click();
    return;
  }
  const [, kind, arg = ''] = location.hash.split('/');
  try {
    if (kind === 'watch') return await watch(decodeURIComponent(arg));
    if (kind === 'opened') return await opened(arg.split(',').map(decodeURIComponent));
    if (kind === 'search') return await browse('root', decodeURIComponent(arg));
    if (kind === 'drives') return await drives();
    if (kind === 'shared') return await browse(SHARED);
    if (kind === 'folder') return await browse(decodeURIComponent(arg));
    return home();
  } catch (e) { showError(e); }
}

const HOME_TRAIL: Trail = { rootName: 'Home', rootHref: '#/', chain: [] };

function crumbs(trail: Trail, tail = ''): string {
  const parts = [`<a href="${trail.rootHref}">${esc(trail.rootName)}</a>`];
  trail.chain.forEach((c, i) => {
    parts.push(i === trail.chain.length - 1 && !tail ? `<span aria-current="page">${esc(c.name)}</span>` : `<a href="#/folder/${encodeURIComponent(c.id)}">${esc(c.name)}</a>`);
  });
  if (tail) parts.push(`<span aria-current="page">${esc(tail)}</span>`);
  if (!trail.chain.length && !tail) parts[0] = `<span aria-current="page">${esc(trail.rootName)}</span>`;
  return `<nav class="crumbs" aria-label="Breadcrumb">${parts.join('<span class="sep">/</span>')}</nav>`;
}

function tile(href: string, icon: string, name: string) {
  return `<a class="card" href="${href}"><div class="thumb">${icon}</div><div class="name">${name}</div></a>`;
}

function home() {
  app.innerHTML = `${crumbs(HOME_TRAIL)}<div class="grid">${tile('#/folder/root', '💾', 'My Drive')}${tile('#/drives', '🏢', 'Shared drives')}${tile('#/shared', '👥', 'Shared with me')}</div>`;
}

async function drives() {
  app.innerHTML = '<div class="center">Loading…</div>';
  const items = await listSharedDrives();
  const nav = crumbs({ rootName: 'Home', rootHref: '#/', chain: [] }, 'Shared drives');
  if (!items.length) { app.innerHTML = `${nav}<div class="center">You aren't a member of any shared drives.</div>`; return; }
  showItems(nav, items);
}

async function opened(ids: string[]) {
  app.innerHTML = '<div class="center">Loading…</div>';
  const { videos, skipped } = await getVideos(ids);
  const nav = crumbs(HOME_TRAIL, `Opened files (${videos.length})`);
  const note = skipped ? `<div class="crumbs">${skipped} selected item${skipped > 1 ? 's were' : ' was'} skipped (not a video or not accessible).</div>` : '';
  if (!videos.length) { app.innerHTML = `${nav}<div class="center">None of the selected files are videos.</div>`; return; }
  showItems(nav, videos, note);
}

async function browse(folderId: string, q = '') {
  app.innerHTML = '<div class="center">Loading…</div>';
  const [items, trail] = await Promise.all([list(folderId, q), q ? Promise.resolve(HOME_TRAIL) : ancestors(folderId).catch(() => HOME_TRAIL)]);
  const nav = crumbs(trail, q ? `Search: “${q}”` : '');
  if (!items.length) { app.innerHTML = `${nav}<div class="center">No videos or folders here.</div>`; return; }
  showItems(nav, items);
}

function card(it: DriveItem) {
  if (it.mimeType === FOLDER)
    return `<a class="card" href="#/folder/${encodeURIComponent(it.id)}"><div class="thumb">📁</div><div class="name">${esc(it.name)}${dateLine(it)}</div></a>`;
  const p = getProg(it.id);
  const pct = p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
  const thumb = it.thumbnailLink ? `background-image:url('${esc(it.thumbnailLink)}')` : '';
  return `<a class="card" href="#/watch/${encodeURIComponent(it.id)}"><div class="thumb" style="${thumb}">${it.thumbnailLink ? '' : '🎞️'}<span class="dur">${fmt(it.videoMediaMetadata?.durationMillis)}</span>${pct ? `<div class="bar" style="width:${pct}%"></div>` : ''}</div><div class="name">${esc(it.name)}${dateLine(it)}</div></a>`;
}

const dateLine = (it: DriveItem) => (it.modifiedTime ? `<div class="meta">${esc(fmtDate(it.modifiedTime))}</div>` : '');

async function watch(id: string) {
  app.innerHTML = '<div class="center">Loading…</div>';
  const f = await getFile(id);
  await getToken();
  await swReady;
  const trail = f.parents?.[0] ? await ancestors(f.parents[0]).catch(() => HOME_TRAIL) : { rootName: 'Shared with me', rootHref: '#/shared', chain: [] };
  app.innerHTML = `${crumbs(trail, f.name)}<video id="v" controls autoplay playsinline></video>
    <div class="below">
      <h1 class="title">${esc(f.name)}</h1>
      <div class="tools">
        <a class="btn" href="javascript:history.back()">← Back</a>
        <label class="spd">Speed <select id="spd">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => `<option ${s === 1 ? 'selected' : ''}>${s}×</option>`).join('')}</select></label>
      </div>
      <div class="hint">Space play · ←/→ ±10s · F fullscreen · M mute</div>
      <div id="verr" class="err"></div>
    </div>`;
  const v = document.getElementById('v') as HTMLVideoElement;
  const base = import.meta.env.BASE_URL;
  v.src = `${base}stream/${encodeURIComponent(id)}`;
  const p = getProg(id);
  v.addEventListener('loadedmetadata', () => { if (p && p.t > 5 && p.t < v.duration - 10) v.currentTime = p.t; });
  let last = 0;
  v.addEventListener('timeupdate', () => {
    if (Date.now() - last > 2000 && v.duration) { last = Date.now(); setProg(id, { t: v.currentTime, d: v.duration }); }
  });
  v.addEventListener('error', async () => {
    const box = document.getElementById('verr')!;
    // Probe the stream to tell "can't read the file" apart from "browser can't decode it".
    let status = 0;
    try { status = (await fetch(v.src, { headers: { Range: 'bytes=0-0' } })).status; } catch {}
    const open = `<a href="https://drive.google.com/file/d/${encodeURIComponent(id)}/view" target="_blank" rel="noopener" style="color:var(--acc)">Open in Google Drive</a>`;
    if (status === 401) box.innerHTML = 'Your session expired. Click “Sign in with Google” again.';
    else if (status === 403 || status === 404) box.innerHTML = `Drive won't let this app read the file (HTTP ${status}). ${open}`;
    else if (status === 206 || status === 200) box.innerHTML = `Your browser can't play this video format (common with .mkv or HEVC/H.265). ${open}`;
    else box.innerHTML = `Couldn't load the video (${status || 'network error'}). Try reloading. ${open}`;
  });
  (document.getElementById('spd') as HTMLSelectElement).onchange = (e) => { v.playbackRate = parseFloat((e.target as HTMLSelectElement).value); };
}

document.addEventListener('keydown', (e) => {
  const v = document.getElementById('v') as HTMLVideoElement | null;
  if (!v || (e.target as HTMLElement).matches('input,select')) return;
  if (e.key === ' ') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
  else if (e.key === 'ArrowRight') v.currentTime += 10;
  else if (e.key === 'ArrowLeft') v.currentTime -= 10;
  else if (e.key === 'f') document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen();
  else if (e.key === 'm') v.muted = !v.muted;
});

// Drive "Open with" passes ?state={"ids":["<fileId>"],"action":"open"}
try {
  const st = new URLSearchParams(location.search).get('state');
  const ids: string[] = (st && JSON.parse(st).ids) || [];
  if (ids.length) {
    const u = new URL(location.href);
    u.searchParams.delete('state');
    u.hash = ids.length === 1 ? '#/watch/' + encodeURIComponent(ids[0]) : '#/opened/' + ids.map(encodeURIComponent).join(',');
    history.replaceState(null, '', u);
  }
} catch {}

window.addEventListener('hashchange', route);
renderAuth();
(async () => {
  if (MOCK) { await signIn(); return onSignedIn(); } // auto sign-in for tests
  // Refresh / return visit: reuse the saved token, or try a silent sign-in, before asking the user to click.
  let ok = !!currentToken();
  if (!ok && hadSignedIn()) {
    app.innerHTML = '<div class="center">Signing in…</div>';
    ok = await trySilent();
  }
  if (ok) await onSignedIn();
  else route();
})();
