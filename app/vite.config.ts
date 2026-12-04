import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Dev-only fixtures API so the full UI can run and be E2E-tested in a plain
 * browser (Unzoo) without Tauri:
 *   GET  /__fixtures            -> JSON list of readable test-fixtures (PDF,
 *                                  EPUB, FB2/FBZ, TIFF, comics, …)
 *   GET  /__fixtures/<name>     -> the file, with HTTP Range support
 *   GET  /__sidecar?p=<abs>     -> sidecar text ('' if absent)
 *   PUT  /__sidecar?p=<abs>     -> write sidecar text
 * Never shipped: only registered by configureServer (vite dev).
 */
const DOC_RE = /\.(pdf|epub|txt|cbz|cbr|mobi|azw3|djvu?|fb2|fbz|tiff?)$|\.fb2\.zip$/i
const MIME: Record<string, string> = {
  pdf: 'application/pdf', epub: 'application/epub+zip', txt: 'text/plain; charset=utf-8',
  fb2: 'application/x-fictionbook+xml', fbz: 'application/zip', zip: 'application/zip',
  tif: 'image/tiff', tiff: 'image/tiff', cbz: 'application/vnd.comicbook+zip',
}
const mimeOf = (f: string): string => MIME[f.toLowerCase().split('.').pop() ?? ''] ?? 'application/octet-stream'

function fixturesApi(): Plugin {
  const FIXTURES = path.resolve(__dirname, '../test-fixtures')
  return {
    name: 'solopdf-fixtures-api',
    configureServer(server) {
      server.middlewares.use('/__fixtures', (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x')
        const rel = decodeURIComponent(url.pathname.replace(/^\//, ''))
        if (!rel) {
          const list = fs.readdirSync(FIXTURES).filter((f) => DOC_RE.test(f))
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(list))
          return
        }
        const file = path.join(FIXTURES, rel)
        if (!file.startsWith(FIXTURES)) return next()
        if (req.method === 'PUT') {
          const chunks: Buffer[] = []
          req.on('data', (c) => chunks.push(c))
          req.on('end', () => {
            fs.writeFileSync(file, Buffer.concat(chunks))
            res.end('ok')
          })
          return
        }
        if (!fs.existsSync(file)) return next()
        const stat = fs.statSync(file)
        const range = req.headers.range
        if (range) {
          const m = range.match(/bytes=(\d+)-(\d*)/)
          if (m) {
            const start = parseInt(m[1], 10)
            const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1
            res.statusCode = 206
            res.setHeader('content-range', `bytes ${start}-${end}/${stat.size}`)
            res.setHeader('accept-ranges', 'bytes')
            res.setHeader('content-length', end - start + 1)
            res.setHeader('content-type', mimeOf(file))
            fs.createReadStream(file, { start, end }).pipe(res)
            return
          }
        }
        res.setHeader('accept-ranges', 'bytes')
        res.setHeader('content-length', stat.size)
        res.setHeader('content-type', mimeOf(file))
        fs.createReadStream(file).pipe(res)
      })
      // region screenshots live in <stem>.annotations.assets/ beside the PDF
      server.middlewares.use('/__asset', (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x')
        const p = url.searchParams.get('p')
        if (!p) return next()
        const file = path.resolve(p)
        if (!file.startsWith(FIXTURES)) {
          res.statusCode = 403
          res.end('forbidden')
          return
        }
        if (req.method === 'PUT') {
          fs.mkdirSync(path.dirname(file), { recursive: true })
          const chunks: Buffer[] = []
          req.on('data', (c) => chunks.push(c))
          req.on('end', () => {
            fs.writeFileSync(file, Buffer.concat(chunks))
            res.end('ok')
          })
          return
        }
        if (req.method === 'GET') {
          if (!fs.existsSync(file)) {
            res.statusCode = 404
            res.end('missing')
            return
          }
          res.setHeader('content-type', 'image/png')
          fs.createReadStream(file).pipe(res)
          return
        }
        next()
      })
      server.middlewares.use('/__sidecar', (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x')
        const p = url.searchParams.get('p')
        if (!p) return next()
        // sandbox to test-fixtures for the dev API
        const file = path.resolve(p)
        if (!file.startsWith(FIXTURES)) {
          res.statusCode = 403
          res.end('forbidden')
          return
        }
        if (req.method === 'GET') {
          res.setHeader('content-type', 'text/plain; charset=utf-8')
          res.end(fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '')
        } else if (req.method === 'PUT') {
          let body = ''
          req.setEncoding('utf-8')
          req.on('data', (c) => (body += c))
          req.on('end', () => {
            fs.writeFileSync(file, body, 'utf-8')
            res.end('ok')
          })
        } else next()
      })
    },
  }
}

/**
 * A Web Worker is its own JS realm, so the polyfills main.ts installs never
 * reach the pdf.js worker. On an old Android WebView that shows up as a
 * document which opens forever with no on-screen error, while logcat says
 * "Promise.try is not a function" from pdf.worker.js. Injecting the very
 * same shim file as the worker bundle's banner keeps one source of truth.
 */
const SHIMS = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'src/shims.js'),
  'utf8',
)

export default defineConfig({
  plugins: [vue(), fixturesApi()],
  worker: {
    format: 'es',
    rollupOptions: { output: { banner: SHIMS } },
  },
  resolve: {
    alias: {
      // app consumes core TS sources directly (HMR); CLI/MCP use core/dist
      '@solopdf/core': path.resolve(__dirname, '../core/src/index.ts'),
    },
  },
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
  },
  build: {
    // Safari 15.6 (iOS 15.8, e.g. iPad mini 4) does not support ES2022 class
    // static initialization blocks (`static { ... }`), which pdfjs-dist 5.x
    // ships in both pdf.mjs and pdf.worker.mjs. Targeting safari15 ensures
    // esbuild lowers them so older iOS WebViews don't hit a SyntaxError white screen.
    target: ['es2020', 'safari15'],
  },
})
