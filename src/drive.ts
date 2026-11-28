import { DRIVE_API } from './config';
import { getToken } from './auth';

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  parents?: string[];
  driveId?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  videoMediaMetadata?: { durationMillis?: string; width?: number; height?: number };
}

export const FOLDER = 'application/vnd.google-apps.folder';
/** Virtual folder id for "Shared with me". */
export const SHARED = 'shared-with-me';
const FIELDS = 'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,videoMediaMetadata)';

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
  const kinds = `(mimeType='${FOLDER}' or mimeType contains 'video/')`;
  const base = search
    ? `name contains '${esc(search)}' and mimeType contains 'video/'`
    : folderId === SHARED
      ? `sharedWithMe=true and ${kinds}`
      : `'${esc(folderId)}' in parents and ${kinds}`;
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
  return api<DriveItem>(`/files/${encodeURIComponent(id)}`, { fields: 'id,name,mimeType,size,parents,driveId', supportsAllDrives: 'true' });
}

export interface Crumb { id: string; name: string }
const meta = new Map<string, DriveItem>();
let rootId: string | null = null;

async function cached(id: string): Promise<DriveItem> {
  let m = meta.get(id);
  if (!m) { m = await getFile(id); meta.set(id, m); }
  return m;
}

export interface Trail { rootName: string; rootHref: string; chain: Crumb[] }

/**
 * Breadcrumb trail for a folder id. The root is My Drive, a shared drive's parent ("Shared drives"),
 * or "Shared with me" when the chain ends at an item with no visible parent.
 */
export async function ancestors(id: string): Promise<Trail> {
  const mine: Trail = { rootName: 'My Drive', rootHref: '#/folder/root', chain: [] };
  if (id === 'root') return mine;
  if (id === SHARED) return { rootName: 'Home', rootHref: '#/', chain: [{ id: SHARED, name: 'Shared with me' }] };
  rootId ??= (await getFile('root')).id;
  const chain: Crumb[] = [];
  let cur: string | undefined = id;
  let top: DriveItem | undefined;
  for (let i = 0; cur && cur !== rootId && cur !== 'root' && i < 20; i++) {
    const m = await cached(cur);
    top = m;
    chain.unshift({ id: m.id, name: m.name });
    cur = m.parents?.[0];
  }
  if (cur === rootId || cur === 'root') return { ...mine, chain };
  // Chain ended without reaching My Drive.
  if (top?.driveId) return { rootName: 'Shared drives', rootHref: '#/drives', chain };
  return { rootName: 'Shared with me', rootHref: '#/shared', chain };
}

/** Videos among the given file IDs (used for Drive "Open with" multi-select). Non-videos and inaccessible files are skipped. */
export async function getVideos(ids: string[]): Promise<{ videos: DriveItem[]; skipped: number }> {
  const res = await Promise.all(
    ids.map((id) =>
      api<DriveItem>(`/files/${encodeURIComponent(id)}`, { fields: 'id,name,mimeType,size,modifiedTime,thumbnailLink,videoMediaMetadata', supportsAllDrives: 'true' }).catch(() => null),
    ),
  );
  const videos = res.filter((f): f is DriveItem => !!f && f.mimeType.startsWith('video/'));
  return { videos, skipped: ids.length - videos.length };
}

/** Shared drives the user is a member of, as folder-like items (a shared drive's id works as a folder id). */
export async function listSharedDrives(): Promise<DriveItem[]> {
  const out: DriveItem[] = [];
  let pageToken = '';
  do {
    const r = await api<{ drives: { id: string; name: string }[]; nextPageToken?: string }>('/drives', {
      fields: 'nextPageToken,drives(id,name)',
      pageSize: '100',
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...r.drives.map((d) => ({ id: d.id, name: d.name, mimeType: FOLDER })));
    pageToken = r.nextPageToken ?? '';
  } while (pageToken);
  return out;
}
