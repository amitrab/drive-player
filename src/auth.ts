import { CLIENT_ID, MOCK, SCOPE } from './config';

declare const google: any;

let token: string | null = null;
let expiresAt = 0;
let client: any = null;
let pending: ((t: string) => void) | null = null;
let pendingErr: ((e: Error) => void) | null = null;
const listeners: Array<(t: string) => void> = [];

// Token survives a page refresh via sessionStorage (this tab only, cleared when the tab closes).
try {
  const saved = JSON.parse(sessionStorage.getItem('tok') || 'null');
  if (saved && saved.exp > Date.now() + 30_000) { token = saved.t; expiresAt = saved.exp; }
} catch {}
export const hadSignedIn = () => { try { return localStorage.getItem('hasSignedIn') === '1'; } catch { return false; } };

export const onToken = (fn: (t: string) => void) => listeners.push(fn);
export const currentToken = () => (token && Date.now() < expiresAt - 30_000 ? token : null);

function loadGis(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof google !== 'undefined' && google.accounts) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Failed to load Google Identity Services'));
    document.head.appendChild(s);
  });
}

function setToken(t: string, expiresIn: number) {
  token = t;
  expiresAt = Date.now() + expiresIn * 1000;
  try { localStorage.setItem('hasSignedIn', '1'); sessionStorage.setItem('tok', JSON.stringify({ t, exp: expiresAt })); } catch {}
  listeners.forEach((fn) => fn(t));
}

/** Interactive sign-in (must be called from a click). */
export async function signIn(prompt: '' | 'none' = ''): Promise<string> {
  if (MOCK) { setToken('mock-token', 3600); return 'mock-token'; }
  if (!CLIENT_ID) throw new Error('Missing VITE_GOOGLE_CLIENT_ID (see .env.example)');
  await loadGis();
  if (!client) {
    client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r: any) => {
        if (r.error) return pendingErr?.(new Error(r.error_description || r.error));
        setToken(r.access_token, Number(r.expires_in));
        pending?.(r.access_token);
      },
      error_callback: (e: any) => pendingErr?.(new Error(e.type || 'auth error')),
    });
  }
  return new Promise((res, rej) => {
    pending = res; pendingErr = rej;
    client.requestAccessToken({ prompt });
  });
}

/** Try to get a token with no UI (works if the user is still signed in to Google and already granted access). */
export async function trySilent(): Promise<boolean> {
  if (currentToken()) return true;
  try {
    await Promise.race([signIn('none'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
    return true;
  } catch { return false; }
}

/** Returns a valid token, silently refreshing if the user signed in before. */
export async function getToken(): Promise<string> {
  return currentToken() ?? signIn();
}

export function signOut() {
  if (token && !MOCK && typeof google !== 'undefined') google.accounts.oauth2.revoke(token, () => {});
  token = null; expiresAt = 0;
  try { localStorage.removeItem('hasSignedIn'); sessionStorage.removeItem('tok'); } catch {}
}
