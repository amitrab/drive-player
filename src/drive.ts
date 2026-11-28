import { DRIVE_API } from './config';
import { getToken } from './auth';

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  parents?: string[];
  thumbnailLink?: string;
  videoMediaMetadata?: { durationMillis?: string; width?: number; height?: number };
}

export const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'nextPageToken,files(id,name,mimeType,size,thumbnailLink,videoMediaMetadata)';

async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = `${DRIVE_API}${path}?${new URLSearchParams(params)}`;
  let res = await fetch(url, { headers: { Authorization: 'Bearer ' + (await getToken()) } });
  if (res.status === 401) throw new Error('Session expired — sign in again');
  if (!res.ok) throw new Error(`Drive API ${res.status}`);
  return res.json();
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Folders + videos inside a folder ('root' for My Drive), or a name search across Drive. */
export async function list(folderId: string, search = ''): Promise<DriveItem[]> {
  const base = search
    ? `name contains '${esc(search)}' and mimeType contains 'video/'`
    : `'${esc(folderId)}' in parents and (mimeType='${FOLDER}' or mimeType contains 'video/')`;
  const out: DriveItem[] = [];
  let pageToken = '';
  do {
    const r = await api<{ files: DriveItem[]; nextPageToken?: string }>('/files', {
      q: `${base} and trashed=false`,
      fields: FIELDS,
      pageSize: '200',
      orderBy: 'folder,name_natural',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...r.files);
    pageToken = r.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

export async function getFile(id: string): Promise<DriveItem> {
  return api<DriveItem>(`/files/${encodeURIComponent(id)}`, { fields: 'id,name,mimeType,size,parents', supportsAllDrives: 'true' });
}

export interface Crumb { id: string; name: string }
const meta = new Map<string, DriveItem>();
let rootId: string | null = null;

async function cached(id: string): Promise<DriveItem> {
  let m = meta.get(id);
  if (!m) { m = await getFile(id); meta.set(id, m); }
  return m;
}

/** Folder chain from My Drive down to `id` (excluding My Drive itself). Stops early for shared items with no visible parent. */
export async function ancestors(id: string): Promise<Crumb[]> {
  if (id === 'root') return [];
  rootId ??= (await getFile('root')).id;
  const chain: Crumb[] = [];
  let cur: string | undefined = id;
  for (let i = 0; cur && cur !== rootId && cur !== 'root' && i < 20; i++) {
    const m = await cached(cur);
    chain.unshift({ id: m.id, name: m.name });
    cur = m.parents?.[0];
  }
  return chain;
}

/** Videos among the given file IDs (used for Drive "Open with" multi-select). Non-videos and inaccessible files are skipped. */
export async function getVideos(ids: string[]): Promise<{ videos: DriveItem[]; skipped: number }> {
  const res = await Promise.all(
    ids.map((id) =>
      api<DriveItem>(`/files/${encodeURIComponent(id)}`, { fields: 'id,name,mimeType,size,thumbnailLink,videoMediaMetadata', supportsAllDrives: 'true' }).catch(() => null),
    ),
  );
  const videos = res.filter((f): f is DriveItem => !!f && f.mimeType.startsWith('video/'));
  return { videos, skipped: ids.length - videos.length };
}
