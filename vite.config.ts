import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

// The app version is the last row of VERSIONS.md (one row per change, so Perj can say "go back to version N").
const APP_VERSION = (() => { try { return readFileSync('VERSIONS.md', 'utf8').match(/^\| (\d+) \|/gm)?.pop()?.match(/\d+/)?.[0] ?? ''; } catch { return ''; } })();

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: { globPatterns: ['**/*.{png,webmanifest}'], importScripts: ['push-sw.js'], skipWaiting: true, clientsClaim: true, cleanupOutdatedCaches: true, navigateFallback: null, navigateFallbackDenylist: [/^\/functions/] },
      manifest: {
        name: 'SHERO',
        short_name: 'SHERO',
        description: 'SHERO Studio app for members, coaches, admin and finance',
        theme_color: '#3f2141',
        background_color: '#3f2141',
        display: 'standalone',
        start_url: '/',
        id: '/',
        scope: '/',
        orientation: 'portrait',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
