// @ts-check
import { defineConfig } from 'astro/config';

import { VitePWA } from 'vite-plugin-pwa';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

const pwa = VitePWA({
  registerType: 'autoUpdate',
  injectRegister: false,
  manifest: {
    name: 'Atenza · DIGITS Attendance',
    short_name: 'Atenza',
    description: 'QR-code attendance for DIGITS organizations',
    theme_color: '#812440',
    background_color: '#f8f7f5',
    display: 'standalone',
    start_url: '/',
    icons: [{ src: '/atenza.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  },
  workbox: {
    // Static shell only. Never cache authenticated responses or scan writes.
    globPatterns: ['{index.html,img/campus.svg}', '_astro/*.{js,css,woff2}'],
    globIgnores: ['_astro/*Admin*.js', '_astro/AnalyticsPage.*', '_astro/BulkImportPage.*', '_astro/ArchivePage.*'],
    dontCacheBustURLsMatching: /_astro\//,
    navigateFallback: '/index.html',
  },
})

export default defineConfig({
  integrations: [react(), {
    name: 'atenza-shell',
    hooks: {
      // Vite closes before Astro renders the static SPA entry point.
      'astro:build:done': async () => { await pwa[0].api.generateSW() },
    },
  }],
  vite: {
    envPrefix: ['VITE_', 'PUBLIC_'],
    plugins: /** @type {any} */ ([tailwindcss(), pwa]),
  },
});
