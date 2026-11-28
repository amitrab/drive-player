// Minimal fake of the Drive v3 endpoints the app uses. Requires Bearer mock-token.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'media');
const FOLDER = 'application/vnd.google-apps.folder';
const files = {
  f1: { id: 'f1', name: 'sample.mp4', mimeType: 'video/mp4', parent: 'root', file: 'sample.mp4', modifiedTime: '2026-01-10T12:00:00Z' },
  f5: { id: 'f5', name: 'zeta.mp4', mimeType: 'video/mp4', parent: 'root', file: 'sample.mp4', modifiedTime: '2025-12-01T12:00:00Z' },
  f6: { id: 'f6', name: 'alpha 10.mp4', mimeType: 'video/mp4', parent: 'root', file: 'sample.mp4', modifiedTime: '2026-06-01T12:00:00Z' },
  f7: { id: 'f7', name: 'alpha 2.mp4', mimeType: 'video/mp4', parent: 'root', file: 'sample.mp4' },
  d1: { id: 'd1', name: 'Trips', mimeType: FOLDER, parent: 'root', modifiedTime: '2026-03-05T12:00:00Z' },
  f2: { id: 'f2', name: 'beach.mp4', mimeType: 'video/mp4', parent: 'd1', file: 'Trips/beach.mp4' },
  // shared drive "Team Videos" (its id doubles as its root folder id) with a subfolder and a video
  sd1: { id: 'sd1', name: 'Team Videos', mimeType: FOLDER, driveId: 'sd1' },
  d2: { id: 'd2', name: 'Offsite', mimeType: FOLDER, parent: 'sd1', driveId: 'sd1' },
  f3: { id: 'f3', name: 'keynote.mp4', mimeType: 'video/mp4', parent: 'd2', driveId: 'sd1', file: 'sample.mp4' },
  // shared with me: no visible parent
  f4: { id: 'f4', name: 'shared-clip.mp4', mimeType: 'video/mp4', shared: true, file: 'sample.mp4' },
};
export const log = [];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Range',
  'Access-Control-Expose-Headers': 'Content-Length' // matches googleapis.com: Content-Range is NOT exposed,
};
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  log.push(`${req.method} ${u.pathname} range=${req.headers.range ?? '-'}`);
  if (u.pathname === '/__log') { res.writeHead(200, cors); return res.end(log.join('\n')); }
  if (req.headers.authorization !== 'Bearer mock-token') { res.writeHead(401, cors); return res.end('{}'); }
  if (u.pathname === '/drive/v3/drives') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ drives: [{ id: 'sd1', name: 'Team Videos' }] })); }
  const m = u.pathname.match(/^\/drive\/v3\/files(?:\/([^/]+))?$/);
  if (!m) { res.writeHead(404, cors); return res.end(); }
  res.setHeader('Content-Type', 'application/json');
  if (!m[1]) {
    const q = u.searchParams.get('q') || '';
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    const name = q.match(/name contains '([^']+)'/)?.[1];
    const items = Object.values(files).filter((f) =>
      q.includes('sharedWithMe=true') ? f.shared : parent ? f.parent === parent : name ? f.name.includes(name) && f.mimeType !== FOLDER : false);
    res.writeHead(200, cors);
    return res.end(JSON.stringify({ files: items.map(({ parent, file, ...f }) => ({ ...f, videoMediaMetadata: { durationMillis: '20000' } })) }));
  }
  const f = files[m[1]];
  if (m[1] === 'root') { res.writeHead(200, cors); return res.end(JSON.stringify({ id: 'root', name: 'My Drive' })); }
  if (!f) { res.writeHead(404, cors); return res.end('{}'); }
  if (u.searchParams.get('alt') !== 'media') { res.writeHead(200, cors); return res.end(JSON.stringify({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.file ? String(fs.statSync(path.join(dir, f.file)).size) : undefined, parents: f.parent ? [f.parent] : undefined, driveId: f.driveId, modifiedTime: f.modifiedTime, videoMediaMetadata: { durationMillis: '20000' } })); }
  const p = path.join(dir, f.file), size = fs.statSync(p).size;
  const r = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  const start = r && r[1] ? +r[1] : 0, end = r && r[2] ? Math.min(+r[2], size - 1) : size - 1;
  res.writeHead(r ? 206 : 200, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...(r ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  fs.createReadStream(p, { start, end }).pipe(res);
}).listen(8787, () => console.log('mock drive on :8787'));
