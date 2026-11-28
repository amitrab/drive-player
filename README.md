# Drive Player

Static (no backend) video player for Google Drive. Google Identity Services gives the browser a
short-lived token; a service worker (`public/sw.js`) adds it to `/stream/<fileId>` requests and
forwards `Range`, so a plain `<video>` can stream and seek.

## Privacy & security
- No backend: the browser talks only to Google (sign-in + Drive API). The host serves static files and sees nothing.
- Read-only scope (`drive.readonly`): the app cannot modify, delete or share your files.
- The access token is kept in this tab's `sessionStorage` (cleared when the tab closes) so a refresh doesn't sign you out. It expires after ~1 hour; the app then tries a silent re-sign-in.
- No client secret is used or needed; the OAuth client ID is public by design.
- Watch progress is stored in this browser's `localStorage` only.

## Setup
1. Google Cloud: enable Drive API, create an OAuth client (Web application), add
   `http://localhost:5173` (and your deployed origin) as an authorized JavaScript origin.
2. `cp .env.example .env.local` and set `VITE_GOOGLE_CLIENT_ID`.
3. `npm run dev`  (build: `npm run build`, deploy `dist/` to any static host)

## GitHub Pages
Pushing to `main` deploys via `.github/workflows/pages.yml` (Settings → Pages → Source: GitHub Actions).
Set the repo variable `VITE_GOOGLE_CLIENT_ID` (Settings → Secrets and variables → Actions → Variables)
and add `https://<user>.github.io` as an authorized JavaScript origin on the OAuth client.

## Test without Google
`npm run mock` then open `http://localhost:5173/?mock` — uses a fake Drive server with sample videos.

## Store listing assets (`store/`)
Icons, the 220×140 card banner and 1280×800 screenshots for the Google Workspace Marketplace listing.
Screenshots use generated demo data, never real Drive content:
`./test/make-demo-media.sh && SHOTS=1 npm run mock`, then open `http://localhost:5173/?mock`.
