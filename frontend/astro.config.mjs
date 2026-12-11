// @ts-check
import { defineConfig } from 'astro/config';

import { VitePWA } from 'vite-plugin-pwa';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  integrations: [react()],

  vite: {
    envPrefix: ['VITE_', 'PUBLIC_'],
    plugins: /** @type {any} */ ([
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg'],
        manifest: {
          name: 'DIGITS Attendance',
          short_name: 'DIGITS',
          description: 'QR-code attendance for DIGITS organizations',
          theme_color: '#800020',
          background_color: '#121212',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: '/icons.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
          navigateFallback: '/index.html',
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.origin === 'https://fhlnfuypgylfabfjjjmz.supabase.co',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'supabase-api',
                networkTimeoutSeconds: 5,
              },
            },
          ],
        },
      }),
    ]),
  },
});