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

async function stream(req, id) {
  const c = await getConfig();
  if (!c || !c.token) return new Response('Not signed in', { status: 401 });
  const headers = { Authorization: 'Bearer ' + c.token };
  const range = req.headers.get('range');
  if (range) headers.Range = range;
  const upstream = await fetch(
    `${c.api}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
    { headers },
  );
  if (upstream.status === 401) cfg = null; // token expired; page will refresh
  // Rebuild response so media element gets clean, same-origin headers.
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  if (!out.has('accept-ranges')) out.set('accept-ranges', 'bytes');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
