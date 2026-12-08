import { isIP } from 'node:net'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// Vite also serves LAN UI previews; never forward their AI requests to loopback.
const apiProxy = () => ({
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
    bypass(req, res) {
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || '')
      if (!local || !host) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ error: { code: 'access_denied' } }))
        return false
      }
    },
  },
})

function productionApiOrigin(mode) {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const input = loadEnv(mode, root, 'VITE_API_BASE_URL')
    .VITE_API_BASE_URL?.trim()
    .replace(/\/$/, '')
  const url = URL.parse(input || '')
  if (
    !url ||
    url.protocol !== 'https:' ||
    input !== url.origin ||
    url.port ||
    !url.hostname.includes('.') ||
    isIP(url.hostname) ||
    /(?:^|\.)(?:localhost|local|invalid)\.?$/.test(url.hostname)
  ) {
    throw new Error('Set VITE_API_BASE_URL to the public HTTPS API origin without a path or port.')
  }
  return url.origin
}

export default defineConfig(({ mode }) => ({
  base: './',
  ...(mode === 'android-production' && {
    envPrefix: [],
  }),
  define: {
    __GASO_PDF_DIAGNOSTICS__: process.env.GASO_PDF_DIAGNOSTICS === '1',
    ...(mode === 'android-production' && {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(productionApiOrigin(mode)),
    }),
  },
  plugins: [
    vue(),
    mode === 'android-production' && {
      name: 'android-production-html',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'gaso-build', content: 'android-production' } },
      ],
    },
    VitePWA({
      disable: ['native', 'android-production'].includes(mode),
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: './',
        name: 'GASO Document AI',
        short_name: 'GASO Document AI',
        description: 'Dokumentu digitalizācijas lietotnes pamats.',
        lang: 'lv',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6fafc',
        theme_color: '#f6fafc',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Interface precache; public OCR assets are cached only on demand.
        globPatterns: ['index.html', 'assets/*.{js,mjs,css,woff2,ttf}', 'icons/*.png', 'icon.svg'],
        globIgnores: ['assets/PdfPreview-*', 'assets/pdf.worker.min-*'],
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [/^\/$/, /\/index\.html$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              /\/assets\/(PdfPreview-|pdf\.worker\.min-)/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'gaso-pdf-preview',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 9, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.origin === self.location.origin && url.pathname.includes('/ocr/v7-fast-4-1-0/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'gaso-ocr-v7-fast-4-1-0',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 16 },
            },
          },
        ],
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { port: 5173, strictPort: true, proxy: apiProxy() },
  preview: { port: 4173, strictPort: true, proxy: apiProxy() },
}))
