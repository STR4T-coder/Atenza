// @ts-check
import { defineConfig } from 'astro/config';
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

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
      'astro:build:done': async ({ dir }) => {
        const html = await readFile(new URL('index.html', dir), 'utf8')
        const headers = new URL('_headers', dir)
        const template = await readFile(headers, 'utf8')
        const hashes = new Set()
        for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
          if (body) {
            hashes.add(`'sha256-${createHash('sha256').update(body.replaceAll('\r\n', '\n')).digest('base64')}'`)
          }
        }
        const staging = process.env.PUBLIC_STAGING === 'true'
        const database = staging ? 'https://dvnsnsfcltfoysfslxnu.supabase.co' : 'https://wtipcfahcisbbifqtowl.supabase.co'
        const api = staging ? 'https://atenza-api-test.russelmarasigan6.workers.dev' : 'https://atenza-api.russelmarasigan6.workers.dev'
        if (process.env.GITHUB_ACTIONS && process.env.VITE_API_BASE &&
          (process.env.VITE_API_BASE !== api || process.env.VITE_SUPABASE_URL !== database)) {
          throw Error('Pages build destinations do not match the approved environment')
        }
        const policy = template.replace("script-src 'self'", `script-src 'self' ${[...hashes].join(' ')}`)
          .replace("connect-src 'self'", `connect-src 'self' ${database} ${api}`)
        await writeFile(headers, policy)
        await pwa[0].api.generateSW()
      },
    },
  }],
  vite: {
    envPrefix: ['VITE_', 'PUBLIC_'],
    plugins: /** @type {any} */ ([tailwindcss(), pwa]),
  },
});
