// Streams Drive files to <video> by adding the OAuth token and forwarding Range.
let cfg = null; // { token, api }

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'config') cfg = e.data.config;
});

async function getConfig() {
  if (cfg && cfg.token) return cfg;
  // SW may have been restarted; ask a page for the current token.
  const clients = await self.clients.matchAll({ type: 'window' });
  await Promise.all(
    clients.map(
      (c) =>
        new Promise((resolve) => {
          const ch = new MessageChannel();
          const t = setTimeout(resolve, 1500);
          ch.port1.onmessage = (m) => {
            clearTimeout(t);
            if (m.data && m.data.token) cfg = m.data;
            resolve();
          };
          c.postMessage({ type: 'need-config' }, [ch.port2]);
        }),
    ),
  );
  return cfg;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const m = url.pathname.match(/\/stream\/([^/]+)$/);
  if (url.origin !== self.location.origin || !m) return;
  event.respondWith(stream(event.request, decodeURIComponent(m[1])));
});

const metaCache = new Map(); // id -> { size, type }

// googleapis.com does not expose Content-Range / Accept-Ranges to scripts (CORS), so we get the
// file size from metadata and construct Content-Range ourselves.
async function getMeta(id, c) {
  if (metaCache.has(id)) return metaCache.get(id);
  const r = await fetch(
    `${c.api}/files/${encodeURIComponent(id)}?fields=size,mimeType&supportsAllDrives=true`,
    { headers: { Authorization: 'Bearer ' + c.token } },
  );
  if (!r.ok) return { error: r.status };
  const j = await r.json();
  const meta = { size: Number(j.size), type: j.mimeType || 'video/mp4' };
  if (!Number.isFinite(meta.size)) return { error: 415 };
  metaCache.set(id, meta);
  return meta;
}

async function stream(req, id) {
  const c = await getConfig();
  if (!c || !c.token) return new Response('Not signed in', { status: 401 });
  const meta = await getMeta(id, c);
  if (meta.error) {
    if (meta.error === 401) cfg = null; // token expired; page will refresh
    return new Response('Drive error ' + meta.error, { status: meta.error });
  }
  const { size, type } = meta;

  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = m && m[1] !== '' ? Number(m[1]) : 0;
  let end = m && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m && m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); end = size - 1; } // suffix range
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }

  const upstream = await fetch(
    `${c.api}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: 'Bearer ' + c.token, Range: `bytes=${start}-${end}` } },
  );
  if (upstream.status === 401) cfg = null;
  if (!upstream.ok) return new Response('Drive error ' + upstream.status, { status: upstream.status });

  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
  if (upstream.status === 206) {
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(upstream.body, { status: 206, headers });
  }
  // Upstream ignored Range and sent the whole file: serve it as-is (no seeking).
  headers['Content-Length'] = String(size);
  return new Response(upstream.body, { status: 200, headers });
}
