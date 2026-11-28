const params = new URLSearchParams(location.search);
export const MOCK = params.has('mock');
export const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
export const DRIVE_API = MOCK
  ? (params.get('mock') || 'http://localhost:8787') + '/drive/v3'
  : 'https://www.googleapis.com/drive/v3';
export const SCOPE = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.install', // lets the app appear in Drive's "Open with" menu
].join(' ');
