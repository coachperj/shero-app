import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: { importScripts: ['push-sw.js'], skipWaiting: true, clientsClaim: true, cleanupOutdatedCaches: true, navigateFallback: null, navigateFallbackDenylist: [/^\/functions/] },
      manifest: {
        name: 'SHERO',
        short_name: 'SHERO',
        description: 'SHERO Studio app for members, coaches, admin and finance',
        theme_color: '#3f2141',
        background_color: '#3f2141',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
      },
    }),
  ],
});
