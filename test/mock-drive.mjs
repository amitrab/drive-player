// Minimal fake of the Drive v3 endpoints the app uses. Requires Bearer mock-token.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'media');
const FOLDER = 'application/vnd.google-apps.folder';
const testFiles = {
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
// Realistic-looking library for store screenshots: SHOTS=1 node test/mock-drive.mjs
const T = (n) => `http://localhost:8787/thumb/t${n}.jpg`;
const V = (id, name, parent, dur, date, thumb, extra = {}) => ({ id, name, mimeType: 'video/mp4', parent, file: 'demo.mp4', duration: dur, modifiedTime: date, thumbnailLink: T(thumb), ...extra });
const F = (id, name, parent, date, extra = {}) => ({ id, name, mimeType: FOLDER, parent, modifiedTime: date, ...extra });
const demoFiles = Object.fromEntries([
  F('g1', 'Family Trips', 'root', '2026-09-12T10:00:00Z'),
  F('g2', 'Conference Talks', 'root', '2026-07-02T10:00:00Z'),
  F('g3', 'Screen Recordings', 'root', '2026-10-20T10:00:00Z'),
  V('v1', 'Beach Day.mp4', 'root', 252000, '2026-08-14T10:00:00Z', 1),
  V('v2', 'Birthday Party 2026.mp4', 'root', 618000, '2026-10-03T10:00:00Z', 2),
  V('v3', 'Product Demo v3.mp4', 'root', 184000, '2026-11-02T10:00:00Z', 3),
  V('v4', 'Hiking the Ridge.mp4', 'root', 934000, '2026-06-21T10:00:00Z', 4),
  V('v5', 'Team Offsite Highlights.mp4', 'root', 421000, '2026-09-30T10:00:00Z', 5),
  V('v6', 'Cooking Pasta from Scratch.mp4', 'root', 757000, '2026-05-09T10:00:00Z', 6),
  V('v7', 'Lecture 12 - Graph Theory.mp4', 'root', 3012000, '2026-11-15T10:00:00Z', 7),
  V('v8', 'Drone Footage - Coast.mp4', 'root', 305000, '2026-07-18T10:00:00Z', 8),
  // shared drive "Design Team" > "Brand Videos"
  F('sdA', 'Design Team', undefined, '2026-01-01T10:00:00Z', { driveId: 'sdA' }),
  F('g4', 'Brand Videos', 'sdA', '2026-10-28T10:00:00Z', { driveId: 'sdA' }),
  V('b1', 'Brand Story 2026.mp4', 'g4', 142000, '2026-10-28T10:00:00Z', 9, { driveId: 'sdA' }),
  V('b2', 'Launch Teaser.mp4', 'g4', 47000, '2026-11-10T10:00:00Z', 10, { driveId: 'sdA' }),
  V('b3', 'Customer Interviews - Cut 1.mp4', 'g4', 538000, '2026-09-04T10:00:00Z', 4, { driveId: 'sdA' }),
  V('b4', 'Logo Animation.mp4', 'g4', 12000, '2026-08-19T10:00:00Z', 6, { driveId: 'sdA' }),
  V('b5', 'Conference Keynote Recap.mp4', 'g4', 1260000, '2026-10-05T10:00:00Z', 7, { driveId: 'sdA' }),
  V('b6', 'Social Cut - Vertical.mp4', 'g4', 31000, '2026-11-12T10:00:00Z', 2, { driveId: 'sdA' }),
  V('b7', 'Office Tour.mp4', 'g4', 205000, '2026-07-27T10:00:00Z', 8, { driveId: 'sdA' }),
  V('b8', 'Product Walkthrough.mp4', 'g4', 372000, '2026-09-22T10:00:00Z', 3, { driveId: 'sdA' }),
  V('b9', 'Founders Q&A.mp4', 'g4', 1745000, '2026-06-30T10:00:00Z', 5, { driveId: 'sdA' }),
  V('b10', 'Animated Explainer.mp4', 'g4', 96000, '2026-11-17T10:00:00Z', 1, { driveId: 'sdA' }),
].map((f) => [f.id, f]));
const files = process.env.SHOTS ? demoFiles : testFiles;
const driveList = process.env.SHOTS ? [{ id: 'sdA', name: 'Design Team' }] : [{ id: 'sd1', name: 'Team Videos' }];
export const log = [];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Range',
  'Access-Control-Expose-Headers': 'Content-Length' // matches googleapis.com: Content-Range is NOT exposed,
};
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const th = u.pathname.match(/^\/thumb\/(t\d+\.jpg)$/);
  if (th) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return fs.createReadStream(path.join(dir, 'thumbs', th[1])).pipe(res); }
  log.push(`${req.method} ${u.pathname} range=${req.headers.range ?? '-'}`);
  if (u.pathname === '/__log') { res.writeHead(200, cors); return res.end(log.join('\n')); }
  if (req.headers.authorization !== 'Bearer mock-token') { res.writeHead(401, cors); return res.end('{}'); }
  if (u.pathname === '/drive/v3/drives') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ drives: driveList })); }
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
    return res.end(JSON.stringify({ files: items.map(({ parent, file, duration, ...f }) => ({ ...f, videoMediaMetadata: { durationMillis: String(duration ?? 20000) } })) }));
  }
  const f = files[m[1]];
  if (m[1] === 'root') { res.writeHead(200, cors); return res.end(JSON.stringify({ id: 'root', name: 'My Drive' })); }
  if (!f) { res.writeHead(404, cors); return res.end('{}'); }
  if (u.searchParams.get('alt') !== 'media') { res.writeHead(200, cors); return res.end(JSON.stringify({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.file ? String(fs.statSync(path.join(dir, f.file)).size) : undefined, parents: f.parent ? [f.parent] : undefined, driveId: f.driveId, modifiedTime: f.modifiedTime, thumbnailLink: f.thumbnailLink, videoMediaMetadata: { durationMillis: String(f.duration ?? 20000) } })); }
  const p = path.join(dir, f.file), size = fs.statSync(p).size;
  const r = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  const start = r && r[1] ? +r[1] : 0, end = r && r[2] ? Math.min(+r[2], size - 1) : size - 1;
  res.writeHead(r ? 206 : 200, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...(r ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  fs.createReadStream(p, { start, end }).pipe(res);
}).listen(8787, () => console.log('mock drive on :8787'));
