import { defineConfig } from 'vite';

// BASE_PATH is set in CI to "/<repo>/" for GitHub Pages; "/" elsewhere.
export default defineConfig({ base: process.env.BASE_PATH ?? '/' });
