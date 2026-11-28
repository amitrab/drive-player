import { MOCK } from './config';
import { currentToken, getToken, signIn, signOut } from './auth';
import { ancestors, FOLDER, getFile, getVideos, list, type Crumb, type DriveItem } from './drive';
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
  try { await signIn(); await onSignedIn(); } catch (e) { showError(e); }
};

async function onSignedIn() {
  swReady ??= registerSW();
  await swReady;
  renderAuth();
  scheduleRefresh();
  route();
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => signIn().catch(() => renderAuth()), 50 * 60 * 1000);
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
    app.innerHTML = `<div class="center">Sign in to browse and play videos from your Google Drive.</div>`;
    return;
  }
  const [, kind, arg = ''] = location.hash.split('/');
  try {
    if (kind === 'watch') return await watch(decodeURIComponent(arg));
    if (kind === 'opened') return await opened(arg.split(',').map(decodeURIComponent));
    if (kind === 'search') return await browse('root', decodeURIComponent(arg));
    return await browse(kind === 'folder' ? decodeURIComponent(arg) : 'root');
  } catch (e) { showError(e); }
}

function crumbs(chain: Crumb[], tail = ''): string {
  const parts = [`<a href="#/">My Drive</a>`];
  chain.forEach((c, i) => {
    parts.push(i === chain.length - 1 && !tail ? `<span aria-current="page">${esc(c.name)}</span>` : `<a href="#/folder/${encodeURIComponent(c.id)}">${esc(c.name)}</a>`);
  });
  if (tail) parts.push(`<span aria-current="page">${esc(tail)}</span>`);
  if (!chain.length && !tail) parts[0] = '<span aria-current="page">My Drive</span>';
  return `<nav class="crumbs" aria-label="Breadcrumb">${parts.join('<span class="sep">/</span>')}</nav>`;
}

async function opened(ids: string[]) {
  app.innerHTML = '<div class="center">Loading…</div>';
  const { videos, skipped } = await getVideos(ids);
  const nav = `<nav class="crumbs" aria-label="Breadcrumb"><a href="#/">My Drive</a><span class="sep">/</span><span aria-current="page">Opened files (${videos.length})</span></nav>`;
  const note = skipped ? `<div class="crumbs">${skipped} selected item${skipped > 1 ? 's were' : ' was'} skipped (not a video or not accessible).</div>` : '';
  app.innerHTML = videos.length ? `${nav}${note}<div class="grid">${videos.map(card).join('')}</div>` : `${nav}<div class="center">None of the selected files are videos.</div>`;
}

async function browse(folderId: string, q = '') {
  app.innerHTML = '<div class="center">Loading…</div>';
  const [items, chain] = await Promise.all([list(folderId, q), q ? Promise.resolve([]) : ancestors(folderId).catch(() => [])]);
  const nav = crumbs(chain, q ? `Search: “${q}”` : '');
  if (!items.length) { app.innerHTML = `${nav}<div class="center">No videos or folders here.</div>`; return; }
  app.innerHTML = `${nav}<div class="grid">${items.map(card).join('')}</div>`;
}

function card(it: DriveItem) {
  if (it.mimeType === FOLDER)
    return `<a class="card" href="#/folder/${encodeURIComponent(it.id)}"><div class="thumb">📁</div><div class="name">${esc(it.name)}</div></a>`;
  const p = getProg(it.id);
  const pct = p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
  const thumb = it.thumbnailLink ? `background-image:url('${esc(it.thumbnailLink)}')` : '';
  return `<a class="card" href="#/watch/${encodeURIComponent(it.id)}"><div class="thumb" style="${thumb}">${it.thumbnailLink ? '' : '🎞️'}<span class="dur">${fmt(it.videoMediaMetadata?.durationMillis)}</span>${pct ? `<div class="bar" style="width:${pct}%"></div>` : ''}</div><div class="name">${esc(it.name)}</div></a>`;
}

async function watch(id: string) {
  app.innerHTML = '<div class="center">Loading…</div>';
  const f = await getFile(id);
  await getToken();
  await swReady;
  const chain = f.parents?.[0] ? await ancestors(f.parents[0]).catch(() => []) : [];
  app.innerHTML = `${crumbs(chain, f.name)}<video id="v" controls autoplay playsinline></video>
    <div class="title">${esc(f.name)}</div>
    <div class="tools"><a href="javascript:history.back()" style="color:var(--acc)">← Back</a>
      Speed <select id="spd">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => `<option ${s === 1 ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <span>Space play · ←/→ ±10s · F fullscreen · M mute</span></div>
    <div id="verr" class="err"></div>`;
  const v = document.getElementById('v') as HTMLVideoElement;
  const base = import.meta.env.BASE_URL;
  v.src = `${base}stream/${encodeURIComponent(id)}`;
  const p = getProg(id);
  v.addEventListener('loadedmetadata', () => { if (p && p.t > 5 && p.t < v.duration - 10) v.currentTime = p.t; });
  let last = 0;
  v.addEventListener('timeupdate', () => {
    if (Date.now() - last > 2000 && v.duration) { last = Date.now(); setProg(id, { t: v.currentTime, d: v.duration }); }
  });
  v.addEventListener('error', () => {
    document.getElementById('verr')!.textContent = 'Could not play this file in the browser (unsupported format or expired session).';
  });
  (document.getElementById('spd') as HTMLSelectElement).onchange = (e) => { v.playbackRate = Number((e.target as HTMLSelectElement).value); };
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
route();
if (MOCK) authBtn.click(); // auto sign-in for tests
