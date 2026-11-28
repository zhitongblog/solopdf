#!/usr/bin/env node
/**
 * solopdf CLI — same pdf.js engine as the app, so text extraction matches
 * what the viewer sees (single-engine rule from the design doc).
 *
 *   solopdf info <file.pdf|.fb2|.fbz|.tif> [--password pw]
 *   solopdf extract-text <file.pdf|.fb2|.fbz> [--pages 1-5] [--password pw]
 *   solopdf links <file.pdf> [--pages 1-5]      # hyperlinks → JSON
 *   solopdf attachments <file.pdf> [--extract d] # embedded files → JSON / disk
 *   solopdf layers <file.pdf>                   # optional content (OCG) → JSON
 *   solopdf export-annotations <file.pdf>       # sidecar -> JSON
 *   solopdf import-annotations <file.pdf> [--dry-run]  # PDF's own annots -> sidecar
 *   solopdf selftest <fixtures-dir>             # acceptance run over fixtures
 *   solopdf annotate <file.pdf> [--out x.pdf]   # sidecar -> real PDF annots
 *   solopdf to-images <file.pdf> --out-dir d    # pages -> PNG/JPEG
 *   solopdf search <dir> <query>                # across a folder of documents
 *   solopdf dict <word>                         # bundled offline dictionary
 *   solopdf translate "text" [--to zh-Hans]     # on-device translation (macOS)
 *   solopdf doc <…>                             # page ops, merge, compress, …
 *   solopdf cite <file.pdf> [--format bibtex|apa|gbt|json] [--online]
 *   solopdf compare old.pdf new.pdf [--json]    # text differences, page-aligned
 *   solopdf ask <file.pdf> "question"           # Ask AI via your own endpoint
 *   solopdf summarize <file.pdf> [--page N]     # AI summary (map-reduce)
 *   solopdf retrieve <file.pdf> "query"         # top-k page chunks, no model
 *   solopdf outlines <file.pdf> [--auto] [--out x.pdf] # read/detect/write PDF outlines
 *   solopdf extract-table <file.pdf> [--page 1] [--format md|csv|json] # table snip
 *   solopdf export-flashcards <file.pdf> [--format anki|obsidian]      # flashcards
 *   solopdf verify-signatures <file.pdf>        # verify PDF digital signatures
 *
 * Used by Claude/CI for self-testing (global rule #2) and by users for
 * scripting. Read-only EXCEPT the commands that name an explicit output
 * file; nothing here ever modifies its input.
 */
import { readFile } from 'node:fs/promises'
import { existsSync, statSync, readFileSync as require$readFileSync } from 'node:fs'
import path from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  parse, orderLinesForReading, pageLinks, normalizePageLabels, formatPageLabelRanges, exportSpec,
  pickTarget, guessLang, providerReady, translateWithProvider,
  genId, scanPdfAnnotations, buildImports, spliceImports, importSummary, needsLineFix, fixLineDirections,
  collectAttachments, uniqueNames, layerRows, findLockedOcgs, radioGroups,
  readCitationInput, extractCitation, formatCitation, fetchDoiMetadata, CITE_FORMATS, pageDeepLink, exportBibtexLibrary,
  compareDocuments,
  txtToBlocks, textFromItems, indexDocument, searchChunks, askDocument, summarizeDocument, summarizePage,
  aiProviderReady, citedPages, uiLangToTarget,
  pdfToMarkdown, splitByBookmarks, findRedactionRects, computeAutoCropMargins,
  detectOutlinesFromPages, sanitizeOutlineTree,
  extractTableFromItems, tableToMarkdown, tableToCsv,
  filterAnnotations, toAnkiTsv, toObsidianSr,
  suggestPdfFilename,
  extractLatexFromItems, buildTopicDigest, computeVisualDiff,
  citeKey, formatAuthorsShort, retrieveMultiDoc, buildComparisonMatrix,
} from '@solopdf/core'
import { formatOf, loadFb2, fb2InfoJson, tiffInfoJson, tiffPages } from './formats.mjs'

// piping into `head` etc. closes stdout early — exit quietly instead of crashing
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0) })

const args = process.argv.slice(2)
const cmd = args[0]

function flag(name) {
  const i = args.indexOf('--' + name)
  return i >= 0 ? args[i + 1] : undefined
}

function die(msg, code = 1) {
  console.error(msg)
  process.exit(code)
}

/** pdfjs-dist package root (for wasm/cmap/font assets — CCITT/JBIG2/JPX
 *  scanned PDFs need the wasm decoders even for text extraction) */
function pdfjsRoot() {
  const pkg = new URL(import.meta.resolve('pdfjs-dist/package.json')).pathname
  return path.dirname(pkg)
}

async function open(file, password = flag('password'), { soft = false } = {}) {
  if (!existsSync(file)) die(`文件不存在: ${file}`)
  const data = new Uint8Array(await readFile(file))
  const root = pdfjsRoot()
  const task = getDocument({
    data,
    password,
    // node has no DOM canvas; disable font rendering paths we don't need
    disableFontFace: true,
    useSystemFonts: true,
    verbosity: 0,
    wasmUrl: `file://${root}/wasm/`,
    cMapUrl: `${root}/cmaps/`,
    // the bundled cmaps are the packed .bcmap files — without this, every
    // non-embedded CJK font (UniGB-UCS2-H …) silently extracts as nothing
    cMapPacked: true,
    standardFontDataUrl: `file://${root}/standard_fonts/`,
  })
  try {
    return await task.promise
  } catch (e) {
    if (!soft && String(e?.name) === 'PasswordException') {
      die(`该 PDF 受密码保护（用 --password 提供密码）: ${e.message}`)
    }
    throw e
  }
}

function parsePages(spec, numPages) {
  if (!spec) return [1, numPages]
  const m = spec.match(/^(\d+)(?:-(\d+))?$/)
  if (!m) die(`--pages 格式: N 或 A-B`)
  const a = parseInt(m[1], 10)
  const b = m[2] ? parseInt(m[2], 10) : a
  return [Math.max(1, a), Math.min(numPages, b)]
}

async function pageText(doc, p) {
  const page = await doc.getPage(p)
  const tc = await page.getTextContent()
  let out = ''
  for (const it of tc.items) {
    if ('str' in it) out += it.str + (it.hasEOL ? '\n' : '')
  }
  return out
}

/** sidecar beside a document: same stem rule as the app (Rust file_stem) */
function sidecarOf(file) {
  return file.replace(/\.[^./\\]+$/, '') + '.annotations.md'
}

async function cmdInfo(file) {
  if (!existsSync(file)) die(`文件不存在: ${file}`)
  const fmt = formatOf(file)
  if (fmt === 'fb2') { console.log(JSON.stringify(await fb2InfoJson(file), null, 2)); return }
  if (fmt === 'tiff') { console.log(JSON.stringify(await tiffInfoJson(file), null, 2)); return }
  const doc = await open(file)
  const meta = await doc.getMetadata().catch(() => null)
  const outline = await doc.getOutline().catch(() => null)
  const countOutline = (items) =>
    !items ? 0 : items.reduce((n, it) => n + 1 + countOutline(it.items), 0)
  // printed page numbers (roman front matter, restarts): compact ranges of
  // "physical-range: first–last label"; null when the PDF has none
  const labels = normalizePageLabels(await doc.getPageLabels().catch(() => null), doc.numPages)
  console.log(JSON.stringify({
    file: path.resolve(file),
    pages: doc.numPages,
    fingerprint: doc.fingerprints?.[0] ?? null,
    title: meta?.info?.Title || null,
    producer: meta?.info?.Producer || null,
    encrypted: !!meta?.info?.IsEncrypted || !!flag('password'),
    outlineEntries: countOutline(outline),
    pageLabels: labels ? formatPageLabelRanges(labels) : null,
  }, null, 2))
}

async function cmdExtract(file) {
  if (!existsSync(file)) die(`文件不存在: ${file}`)
  const fmt = formatOf(file)
  if (fmt === 'tiff') die('TIFF 是图像，没有文字层——用 solopdf ocr 识别')
  if (fmt === 'fb2') {
    // FB2 has no pages: --pages counts chapters, same unit the reader uses
    const { book } = await loadFb2(file)
    const [a, b] = parsePages(flag('pages'), book.chapters.length)
    for (let c = a; c <= b; c++) {
      process.stdout.write(book.chapters[c - 1].text)
      process.stdout.write('\n\f\n')
    }
    return
  }
  const doc = await open(file)
  const [a, b] = parsePages(flag('pages'), doc.numPages)
  for (let p = a; p <= b; p++) {
    process.stdout.write(await pageText(doc, p))
    process.stdout.write('\n\f\n')
  }
}

/** every Link annotation, resolved the same way the viewer resolves a click */
async function cmdLinks(file) {
  const doc = await open(file)
  const [a, b] = parsePages(flag('pages'), doc.numPages)
  const links = []
  for (let p = a; p <= b; p++) {
    for (const l of await pageLinks(doc, p)) {
      const r = l.rect.map((n) => Math.round(n * 100) / 100)
      links.push(l.target.kind === 'external'
        ? { page: p, rect: r, url: l.target.url }
        : {
            page: p, rect: r, target: l.target.dest.page,
            fit: l.target.dest.fit,
            x: l.target.dest.x, y: l.target.dest.y,
          })
    }
  }
  const internal = links.filter((l) => l.target != null).length
  console.log(JSON.stringify({
    file: path.resolve(file),
    pages: [a, b],
    count: links.length,
    internal,
    external: links.length - internal,
    links,
  }, null, 2))
}

async function cmdExportAnnotations(file) {
  const sidecar = sidecarOf(file)
  if (!existsSync(sidecar)) die(`没有伴生批注文件: ${sidecar}`)
  const text = await readFile(sidecar, 'utf-8')
  const sc = parse(text)
  console.log(JSON.stringify(sc, null, 2))
}

/**
 * Annotations made in other apps (Acrobat / Preview / Zotero …) → sidecar.
 * Merges: marks already imported (anchor.src ref) are skipped, so running it
 * twice adds nothing. The PDF is only read; --dry-run writes nothing at all.
 */
async function cmdImportAnnotations(file) {
  const { writeFile } = await import('node:fs/promises')
  const doc = await open(file)
  const unsupported = []
  const pdf = await scanPdfAnnotations(doc, [1, doc.numPages], unsupported)
  // pdf.js normalizes /L — read the raw direction back for diagonal/arrowed lines
  if (needsLineFix(pdf)) fixLineDirections(pdf, new Uint8Array(await readFile(file)))
  const sidecar = file.replace(/\.pdf$/i, '') + '.annotations.md'
  const text = existsSync(sidecar) ? await readFile(sidecar, 'utf-8') : ''
  const sc = text.trim() ? parse(text) : null
  const existing = sc?.annotations ?? []
  const { annotations } = await buildImports(doc, pdf, existing, genId)
  const meta = sc?.meta.pdfName ? sc.meta : { version: 1, pdfName: path.basename(file) }
  const dryRun = args.includes('--dry-run')
  if (!dryRun && annotations.length) {
    await writeFile(sidecar, spliceImports(text, annotations, path.resolve(file), meta), 'utf-8')
  }
  console.log(JSON.stringify({
    file: path.resolve(file),
    sidecar: path.resolve(sidecar),
    dryRun,
    written: !dryRun && annotations.length > 0,
    ...importSummary(pdf, annotations, existing, unsupported),
  }, null, 2))
  await doc.destroy()
}

async function cmdFormFields(file) {
  const doc = await open(file)
  const fields = await doc.getFieldObjects()
  if (!fields) {
    console.log(JSON.stringify({ file, fields: null, note: '无 AcroForm 表单域' }))
    return
  }
  const out = {}
  for (const [name, objs] of Object.entries(fields)) {
    const f = objs[0]
    out[name] = { type: f.type, value: f.value ?? '', page: (f.page ?? -1) + 1 }
  }
  console.log(JSON.stringify({ file, count: Object.keys(out).length, fields: out }, null, 2))
}

function itemsToReflowLines(items, pageW, pageH) {
  const frags = []
  for (const it of items) {
    if (!('str' in it) || !it.str || !it.str.trim()) continue
    frags.push({
      str: it.str,
      x: it.transform[4],
      yBase: it.transform[5],
      w: it.width,
      h: it.height || Math.abs(it.transform[3]) || 10,
    })
  }
  frags.sort((a, b) => b.yBase - a.yBase || a.x - b.x)
  const lines = []
  let cur = []
  const flush = () => {
    if (!cur.length) return
    cur.sort((a, b) => a.x - b.x)
    // Emit horizontally separated cells as distinct ReflowLines so pdfToMarkdown can reconstruct tables
    let cell = [cur[0]]
    const emitCell = (c) => {
      let text = ''
      let prevEnd = -1
      for (const f of c) {
        if (text && prevEnd >= 0) {
          const gap = f.x - prevEnd
          if (gap > f.h * 0.25 && !/[぀-ヿ㐀-鿿]$/.test(text) && !/^[぀-ヿ㐀-鿿]/.test(f.str)) text += ' '
        }
        text += f.str
        prevEnd = f.x + f.w
      }
      const x0 = c[0].x
      const x1 = Math.max(...c.map((f) => f.x + f.w))
      const h = Math.max(...c.map((f) => f.h))
      const yTopPdf = Math.max(...c.map((f) => f.yBase)) + h * 0.85
      lines.push({
        t: text,
        x: x0 / pageW,
        y: Math.min(Math.max(1 - yTopPdf / pageH, 0), 1),
        w: (x1 - x0) / pageW,
        h: h / pageH,
        fontSize: h / pageH,
      })
    }
    for (let i = 1; i < cur.length; i++) {
      const prev = cur[i - 1]
      const f = cur[i]
      if (f.x - (prev.x + prev.w) > Math.max(f.h * 1.8, pageW * 0.03)) {
        emitCell(cell)
        cell = [f]
      } else {
        cell.push(f)
      }
    }
    emitCell(cell)
    cur = []
  }
  for (const f of frags) {
    if (cur.length && Math.abs(f.yBase - cur[0].yBase) > Math.min(cur[0].h, f.h) * 0.5) flush()
    cur.push(f)
  }
  flush()
  return lines
}

async function cmdExportMd(file) {
  const { writeFile } = await import('node:fs/promises')
  const doc = await open(file)
  const outline = []
  const walk = async (items, depth) => {
    for (const it of items ?? []) {
      try {
        let dest = it.dest
        if (typeof dest === 'string') dest = await doc.getDestination(dest)
        if (Array.isArray(dest) && dest[0]) outline.push({ title: it.title ?? '', page: (await doc.getPageIndex(dest[0])) + 1, depth })
      } catch {}
      if (it.items?.length) await walk(it.items, depth + 1)
    }
  }
  await walk(await doc.getOutline().catch(() => null), 0)
  const pages = []
  const [a, b] = parsePages(flag('pages'), doc.numPages)
  for (let p = a; p <= b; p++) {
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    pages.push({ page: p, lines: itemsToReflowLines(tc.items, vp.width, vp.height) })
  }
  const stem = path.basename(file).replace(/\.pdf$/i, '')
  const md = pdfToMarkdown(pages, outline, { title: stem, includePageComments: true })
  const out = flag('out')
  if (out) {
    await writeFile(out, md, 'utf-8')
    console.error(`✓ ${out}`)
  } else {
    process.stdout.write(md)
  }
}

/** locate a Rust helper binary (SOLOPDF_<NAME>_BIN overrides) */
function nativeBin(name) {
  const key = name.toUpperCase().replace(/-/g, '_') // SOLOPDF_OCR
  const env = process.env[`${key}_BIN`] ?? process.env[`SOLOPDF_${key}_BIN`]
  if (env) return env
  const here = path.dirname(new URL(import.meta.url).pathname)
  const exe = process.platform === 'win32' ? `${name}.exe` : name
  // the NEWER of release/debug: a stale release build left over from an
  // older checkout would otherwise shadow the one just compiled
  const built = ['release', 'debug']
    .map((p) => path.resolve(here, `../../app/src-tauri/target/${p}/${exe}`))
    .filter((p) => existsSync(p))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return built[0] ?? exe // PATH
}

const ocrBin = () => nativeBin('solopdf-ocr')
const docBin = () => nativeBin('solopdf-doc')

/**
 * Get the canvas backend THROUGH pdf.js's own resolution root.
 *
 * pdf.js polyfills Path2D/DOMMatrix/ImageData by requiring @napi-rs/canvas
 * relative to itself. Under pnpm that can be a different physical copy from
 * the one this package depends on — and a Path2D from copy A handed to a
 * context from copy B fails deep inside the native module with
 * "Value is none of these types `String`, `Path`", which looks like a
 * corrupt PDF and is not. Resolving from pdf.js guarantees one instance.
 */
async function canvasBackend() {
  const { createRequire } = await import('node:module')
  const req = createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))
  return req('@napi-rs/canvas')
}

/**
 * OCR a scanned PDF (or an image) into a searchable PDF or Markdown.
 * Pages render via the same pdf.js engine, OCR runs in the native
 * solopdf-ocr binary (Vision on macOS, PP-OCR ONNX on Win/Linux).
 */
async function cmdOcr(file) {
  const { execFileSync } = await import('node:child_process')
  const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
  const os = await import('node:os')
  const out = flag('out') ?? file.replace(/\.(pdf|png|jpe?g)$/i, '') + '-ocr.pdf'
  const lang = flag('lang') ?? 'zh'
  const bin = ocrBin()

  if (/\.(png|jpe?g)$/i.test(file)) {
    // image → plain text on stdout (pipe to a file for MD)
    process.stdout.write(execFileSync(bin, ['image', file, '--lang', lang]).toString())
    return
  }

  const { createCanvas } = await canvasBackend()
  const doc = await open(file)
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'solopdf-ocr-'))
  const pages = []
  const wantMd = /\.md$/i.test(out)
  const mdParts = [`# ${path.basename(file).replace(/\.pdf$/i, '')}`, '']
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const vp1 = page.getViewport({ scale: 1 })
      const scale = Math.min(2200 / Math.max(vp1.width, vp1.height), 4)
      const vp = page.getViewport({ scale })
      const canvas = createCanvas(Math.floor(vp.width), Math.floor(vp.height))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport: vp }).promise
      const png = path.join(tmp, `p${p}.png`)
      await writeFile(png, canvas.toBuffer('image/png'))
      const lines = JSON.parse(execFileSync(bin, ['image', png, '--lang', lang, '--json']).toString())
      console.error(`  p.${p}/${doc.numPages}: ${lines.length} 行`)
      if (wantMd) {
        mdParts.push(`<!-- p.${p} -->`)
        for (const l of orderLinesForReading(lines)) mdParts.push(l.t)
        mdParts.push('')
      } else {
        // normalized image coords → PDF user space (same math as the app)
        pages.push({
          page: p - 1,
          lines: lines.map((l) => {
            const [ax, ay] = vp1.convertToPdfPoint(l.x * vp1.width, l.y * vp1.height)
            const [bx, by] = vp1.convertToPdfPoint((l.x + l.w) * vp1.width, (l.y + l.h) * vp1.height)
            return {
              text: l.t,
              x: Math.min(ax, bx), y: Math.min(ay, by),
              w: Math.abs(bx - ax), h: Math.abs(by - ay),
            }
          }),
        })
      }
    }
    if (wantMd) {
      await writeFile(out, mdParts.join('\n'))
    } else {
      const rj = path.join(tmp, 'results.json')
      await writeFile(rj, JSON.stringify(pages))
      execFileSync(bin, ['overlay', file, rj, out], { stdio: 'inherit' })
    }
    console.error(`✓ ${out}`)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}


// ── new commands ─────────────────────────────────────────────────────────

/**
 * Sidecar marks → real PDF annotations, in a copy. Uses the STORED quads
 * rather than re-resolving fingerprints: the CLI has no viewer to relocate
 * against, and a mark whose quads are gone is skipped rather than guessed at.
 */
async function cmdAnnotate(file) {
  const { execFileSync } = await import('node:child_process')
  const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
  const os = await import('node:os')
  const sidecar = sidecarOf(file)
  if (!existsSync(sidecar)) die(`没有伴生批注文件: ${sidecar}`)
  const sc = parse(await readFile(sidecar, 'utf-8'))
  const specs = []
  for (const a of sc.annotations) {
    // drawn marks (ink / shapes / text boxes) carry their geometry along
    const spec = exportSpec(a, { author: flag('author') ?? 'SoloPDF' })
    if (spec) specs.push(spec)
  }
  if (!specs.length) die('没有可导出的标注（都失效或没有坐标）')
  const out = flag('out') ?? file.replace(/\.pdf$/i, '') + '-annotated.pdf'
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'solopdf-annot-'))
  try {
    const json = path.join(tmp, 'annots.json')
    await writeFile(json, JSON.stringify(specs))
    execFileSync(docBin(), ['annotate', file, out, json], { stdio: 'inherit' })
    console.error(`✓ ${specs.length} 条标注 → ${out}`)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

/** Render pages to images with the same engine the app draws with. */
async function cmdToImages(file) {
  const { createCanvas } = await canvasBackend()
  const { writeFile, mkdir } = await import('node:fs/promises')
  const dir = flag('out-dir') ?? '.'
  const dpi = Number(flag('dpi') ?? 150)
  const fmt = (flag('format') ?? 'png').toLowerCase()
  await mkdir(dir, { recursive: true })
  if (formatOf(file) === 'tiff') {
    const tif = await tiffPages(file)
    const [a, b] = parsePages(flag('pages'), tif.pages.length)
    const stem = path.basename(file).replace(/\.tiff?$/i, '')
    for (let p = a; p <= b; p++) {
      const img = tif.rgba(tif.pages[p - 1])
      const canvas = createCanvas(img.width, img.height)
      const ctx = canvas.getContext('2d')
      const id = ctx.createImageData(img.width, img.height)
      id.data.set(img.data)
      ctx.putImageData(id, 0, 0)
      const name = path.join(dir, `${stem}-${String(p).padStart(3, '0')}.${fmt === 'jpeg' ? 'jpg' : 'png'}`)
      await writeFile(name, canvas.toBuffer(fmt === 'jpeg' ? 'image/jpeg' : 'image/png'))
      console.error(`✓ ${name}`)
    }
    return
  }
  const doc = await open(file)
  const [a, b] = parsePages(flag('pages'), doc.numPages)
  const stem = path.basename(file).replace(/\.pdf$/i, '')
  for (let p = a; p <= b; p++) {
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: dpi / 72 })
    const canvas = createCanvas(Math.floor(vp.width), Math.floor(vp.height))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport: vp }).promise
    const name = path.join(dir, `${stem}-${String(p).padStart(3, '0')}.${fmt === 'jpeg' ? 'jpg' : 'png'}`)
    await writeFile(name, canvas.toBuffer(fmt === 'jpeg' ? 'image/jpeg' : 'image/png'))
    console.error(`✓ ${name}`)
  }
}

/**
 * Search a folder the way the app searches the shelf: annotations first
 * (instant, and usually what you wanted), then document text.
 */
async function cmdSearch(dir, query) {
  const { readdir } = await import('node:fs/promises')
  const { normalize } = await import('@solopdf/core')
  if (!query) die('用法: solopdf search <dir> <query>')
  const q = normalize(query)
  const lower = query.toLowerCase()
  const entries = await readdir(dir, { withFileTypes: true })
  const pdfs = entries
    .filter((e) => e.isFile() && (/\.pdf$/i.test(e.name) || formatOf(e.name) === 'fb2'))
    .map((e) => path.join(dir, e.name))
  const hits = []

  for (const file of pdfs) {
    const sidecar = sidecarOf(file)
    if (!existsSync(sidecar)) continue
    for (const a of parse(await readFile(sidecar, 'utf-8')).annotations) {
      const hay = `${a.excerpt}\n${a.note}`
      if (hay.toLowerCase().includes(lower)) {
        hits.push({ file: path.basename(file), page: a.anchor.page, where: 'note', text: hay.replace(/\n/g, ' ').trim().slice(0, 120) })
      }
    }
  }
  for (const file of pdfs) {
    if (formatOf(file) === 'fb2') {
      // chapters stand in for pages, as in the reader
      let book
      try { ({ book } = await loadFb2(file)) } catch { continue }
      book.chapters.forEach((ch, i) => {
        const text = normalize(ch.text)
        let at = text.indexOf(q)
        while (at >= 0 && hits.length <= 500) {
          hits.push({ file: path.basename(file), page: i + 1, where: 'text', text: text.slice(Math.max(0, at - 30), at + q.length + 30) })
          at = text.indexOf(q, at + Math.max(1, q.length))
        }
      })
      if (hits.length > 500) break
      continue
    }
    let doc
    try { doc = await open(file, undefined, { soft: true }) } catch { continue } // e.g. encrypted: skip, do not abort the sweep
    for (let p = 1; p <= doc.numPages; p++) {
      const text = normalize(await pageText(doc, p))
      let at = text.indexOf(q)
      while (at >= 0) {
        hits.push({
          file: path.basename(file),
          page: p,
          where: 'text',
          text: text.slice(Math.max(0, at - 30), at + q.length + 30),
        })
        at = text.indexOf(q, at + Math.max(1, q.length))
        if (hits.length > 500) break
      }
      if (hits.length > 500) break
    }
    await doc.destroy()
    if (hits.length > 500) break
  }
  console.log(JSON.stringify({ query, documents: pdfs.length, hits }, null, 2))
}

/** Bundled offline dictionary — same shards the app ships. */
async function cmdDict(word) {
  const { gunzipSync } = await import('fflate')
  if (!word) die('用法: solopdf dict <词>')
  const here = path.dirname(new URL(import.meta.url).pathname)
  const dictDir = process.env.SOLOPDF_DICT_DIR ?? path.resolve(here, '../../app/public/dict')
  const FS = String.fromCharCode(31)
  const RS = String.fromCharCode(30)
  const shard = (bucket) => {
    const f = path.join(dictDir, `${bucket}.dic`)
    if (!existsSync(f)) return null
    const raw = new Uint8Array(require$readFileSync(f))
    const text = new TextDecoder().decode(raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw)
    const map = new Map()
    for (const line of text.split('\n')) {
      const at = line.indexOf(FS)
      if (at > 0) map.set(line.slice(0, at), line.slice(at + 1))
    }
    return map
  }
  const bucketOf = (w) => (w.codePointAt(0) ?? 0) % 128
  const lookup = (w) => {
    const m = shard(bucketOf(w))
    const blob = m?.get(w)
    if (!blob) return null
    if (blob.startsWith('>' + FS)) {
      const target = blob.slice(2)
      const other = shard(bucketOf(target))
      const real = other?.get(target)
      return real ? { word: target, records: real.split(RS).map((r) => r.split(FS)) } : null
    }
    return { word: w, records: blob.split(RS).map((r) => r.split(FS)) }
  }
  const chars = [...word]
  for (let n = Math.min(chars.length, 8); n >= 1; n--) {
    const hit = lookup(chars.slice(0, n).join(''))
    if (hit) {
      console.log(JSON.stringify({
        query: word,
        matched: hit.word,
        entries: hit.records.map(([trad, pron, def]) => ({ traditional: trad || null, pronunciation: pron || null, definition: def })),
      }, null, 2))
      return
    }
  }
  console.log(JSON.stringify({ query: word, matched: null, entries: [] }, null, 2))
}

/**
 * Translate text. Engine order matches the app: Apple's on-device
 * Translation (through the solopdf-ocr helper) first; then an online
 * provider, only when one is configured by flags or environment:
 *   --provider deepl  --key K            (or SOLOPDF_DEEPL_KEY)
 *   --provider openai --base-url U --model M [--key K]
 *                                        (or SOLOPDF_OPENAI_BASE_URL / _MODEL / _KEY)
 * --to defaults to the system language (English when the text already is).
 * --online skips the on-device engine. Prints JSON; exit 2 on failure.
 */
async function cmdTranslate(text) {
  const { spawnSync } = await import('node:child_process')
  if (text === '-') text = require$readFileSync(0, 'utf8')
  const sysLang = Intl.DateTimeFormat().resolvedOptions().locale || 'en'
  const { target, fallback } = pickTarget(flag('to') ?? '', sysLang, guessLang(text))
  const fb = flag('fallback') ?? fallback
  let native = null
  if (!args.includes('--online') && (process.platform === 'darwin')) {
    const r = spawnSync(ocrBin(), ['translate', '-', '--to', target, '--fallback', fb], {
      input: text, encoding: 'utf8',
    })
    if (r.error) native = { error: `solopdf-ocr not found (${r.error.code}) — cargo build --bin solopdf-ocr`, code: 'unavailable' }
    else {
      try { native = { ...JSON.parse(r.stdout.trim()), engine: 'apple' } } catch { native = { error: (r.stderr || r.stdout).trim(), code: 'failed' } }
    }
    if (!native.error || !['unavailable', 'unsupported'].includes(native.code)) {
      console.log(JSON.stringify(native, null, 2))
      process.exit(native.error ? 2 : 0)
    }
  }
  const kind = flag('provider') ?? (process.env.SOLOPDF_DEEPL_KEY ? 'deepl' : process.env.SOLOPDF_OPENAI_BASE_URL ? 'openai' : 'off')
  const cfg = kind === 'deepl'
    ? { kind, deeplKey: flag('key') ?? process.env.SOLOPDF_DEEPL_KEY }
    : { kind, baseUrl: flag('base-url') ?? process.env.SOLOPDF_OPENAI_BASE_URL, model: flag('model') ?? process.env.SOLOPDF_OPENAI_MODEL, apiKey: flag('key') ?? process.env.SOLOPDF_OPENAI_KEY }
  if (!providerReady(cfg)) {
    const out = native ?? { error: 'no translation engine: on-device translation needs macOS 15+; or pass --provider deepl|openai', code: 'noEngine' }
    console.log(JSON.stringify(out, null, 2))
    process.exit(2)
  }
  const res = await translateWithProvider(cfg, text, target, fb, async (req) => {
    const r = await fetch(req.url, {
      method: 'POST',
      headers: Object.fromEntries([...req.headers, ['Content-Type', 'application/json']]),
      body: req.body,
    })
    return { status: r.status, body: await r.text() }
  })
  console.log(JSON.stringify(res, null, 2))
  process.exit(res.error ? 2 : 0)
}

/**
 * Embedded files: document-level attachments + FileAttachment annotations,
 * listed exactly as the app's Attachments tab shows them. --extract writes
 * them (safe bare names, deduplicated) into a folder; the input is never
 * touched and nothing is ever executed.
 */
async function cmdAttachments(file) {
  const doc = await open(file)
  const all = await collectAttachments(doc)
  const out = flag('extract')
  let written = null
  if (out) {
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(out, { recursive: true })
    const names = uniqueNames(all.map((a) => a.info.name))
    written = []
    for (let i = 0; i < all.length; i++) {
      const dest = path.join(out, names[i])
      await writeFile(dest, all[i].content)
      written.push(path.resolve(dest))
    }
  }
  console.log(JSON.stringify({
    file: path.resolve(file),
    count: all.length,
    attachments: all.map((a, i) => ({ ...a.info, ...(written ? { written: written[i] } : {}) })),
  }, null, 2))
}

/** Optional content groups ("layers"): default visibility, locks, radio sets. */
async function cmdLayers(file) {
  const doc = await open(file)
  const config = await doc.getOptionalContentConfig()
  const has = config.getOrder() !== null
  const { inflateSync } = await import('node:zlib')
  const locked = has
    ? findLockedOcgs(new Uint8Array(await readFile(file)), (b) => new Uint8Array(inflateSync(b)))
    : []
  const rows = has ? layerRows(config, locked) : []
  console.log(JSON.stringify({
    file: path.resolve(file),
    count: rows.filter((r) => r.type === 'layer').length,
    radioGroups: has ? radioGroups(config) : [],
    layers: rows,
  }, null, 2))
}

// ── Ask AI (bring-your-own OpenAI-compatible endpoint; nothing is sent
//    unless --endpoint / SOLOPDF_AI_ENDPOINT names one) ──

/** page texts of a PDF, or chapters of a TXT (same split the app uses) */
async function docPages(file) {
  if (/\.txt$/i.test(file)) {
    if (!existsSync(file)) die(`文件不存在: ${file}`)
    const bytes = require$readFileSync(file)
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('gb18030').decode(bytes) }
    const by = new Map()
    for (const b of txtToBlocks(text).blocks) by.set(b.page, [...(by.get(b.page) ?? []), b.text])
    return { pages: [...by].map(([page, t]) => ({ page, text: t.join('\n\n') })), unit: 'chapter' }
  }
  const doc = await open(file)
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    pages.push({ page: p, text: textFromItems((await page.getTextContent()).items) })
  }
  await doc.destroy()
  return { pages, unit: 'page' }
}

function aiProvider() {
  const baseUrl = flag('endpoint') ?? process.env.SOLOPDF_AI_ENDPOINT ?? ''
  const model = flag('model') ?? process.env.SOLOPDF_AI_MODEL ?? ''
  const apiKey = flag('key') ?? process.env.SOLOPDF_AI_KEY ?? ''
  const p = { baseUrl, model, apiKey }
  if (!aiProviderReady(p)) {
    die('未配置 AI 服务：用 --endpoint <url> --model <name> [--key k]，或设置环境变量 ' +
      'SOLOPDF_AI_ENDPOINT / SOLOPDF_AI_MODEL / SOLOPDF_AI_KEY\n' +
      '例：--endpoint http://localhost:11434/v1 --model qwen2.5:7b（本机 Ollama，无需密钥）', 2)
  }
  return p
}

/** Node fetch, body streamed */
const nodeTransport = async (req, signal) => {
  const r = await fetch(req.url, {
    method: 'POST',
    headers: Object.fromEntries([...req.headers, ['Content-Type', 'application/json']]),
    body: req.body,
    signal,
  })
  const dec = new TextDecoder()
  return {
    status: r.status,
    chunks: (async function* () {
      if (!r.body) return
      for await (const c of r.body) yield dec.decode(c, { stream: true })
      const tail = dec.decode()
      if (tail) yield tail
    })(),
  }
}

/** run one AI task, streaming to stdout (or one JSON object with --json) */
async function runAi(file, task) {
  const provider = aiProvider()
  const json = args.includes('--json')
  const { pages, unit } = await docPages(file)
  const max = pages.reduce((m, p) => Math.max(m, p.page), 0)
  const doc = indexDocument(pages)
  const sysLang = Intl.DateTimeFormat().resolvedOptions().locale || 'en'
  const ctx = { docName: path.basename(file), unit, lang: flag('lang') ?? uiLangToTarget(sysLang) }
  const ac = new AbortController()
  process.on('SIGINT', () => ac.abort())
  let printed = ''
  const hooks = {
    signal: ac.signal,
    onText: json ? undefined : (t) => {
      // stream: print only what is new (the text only ever grows)
      if (t.startsWith(printed)) process.stdout.write(t.slice(printed.length))
      printed = t
    },
    onProgress: (done, total) => { if (total > 1) process.stderr.write(`\r[${done}/${total}] `) },
  }
  const r = await task(provider, doc, ctx, hooks)
  if (json) {
    console.log(JSON.stringify({
      answer: r.text ?? null,
      citations: r.text ? citedPages(r.text, max) : [],
      sources: r.sources,
      truncated: r.truncated ?? false,
      error: r.error ?? null,
    }, null, 2))
  } else {
    if (r.text && !printed) process.stdout.write(r.text)
    process.stdout.write('\n')
    if (r.text) {
      process.stderr.write(`\n引用: ${citedPages(r.text, max).map((p) => 'p.' + p).join(', ') || '—'}` +
        `  ·  发送: ${r.sources.map((p) => 'p.' + p).join(', ')}${r.truncated ? '（已按预算缩短）' : ''}\n`)
    }
    if (r.error) process.stderr.write(`错误 [${r.error.code}]: ${r.error.message}\n`)
  }
  process.exit(r.error ? 2 : 0)
}

async function cmdAsk(file, question) {
  if (!question) die('用法: solopdf ask <file.pdf> "问题" [--endpoint url --model m --key k] [--k 6] [--json]')
  const k = parseInt(flag('k') ?? '6', 10)
  await runAi(file, (p, doc, ctx, hooks) => askDocument(p, doc, question, ctx, nodeTransport, { ...hooks, k }))
}

async function cmdSummarize(file) {
  const budget = parseInt(flag('budget') ?? '48000', 10)
  const page = flag('page')
  await runAi(file, (p, doc, ctx, hooks) => page
    ? summarizePage(p, doc, parseInt(page, 10), ctx, nodeTransport, hooks)
    : summarizeDocument(p, doc, ctx, nodeTransport, { ...hooks, budgetChars: budget }))
}

/** top-k page chunks for a query — no model call, nothing leaves the machine */
async function cmdRetrieve(file, query) {
  if (!query) die('用法: solopdf retrieve <file.pdf> "query" [--k 6]')
  const { pages } = await docPages(file)
  const doc = indexDocument(pages)
  const hits = searchChunks(doc.index, query, parseInt(flag('k') ?? '6', 10))
  console.log(JSON.stringify(hits.map((h) => ({ page: h.chunk.page, score: +h.score.toFixed(3), text: h.chunk.text })), null, 2))
}

/** Everything the native document driver does, forwarded verbatim. */
async function cmdDoc(rest) {
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync(docBin(), rest, { stdio: 'inherit' })
  process.exit(r.status ?? 1)
}

/** Auto-detect whitespace margins across pages and crop into a new PDF. */
async function cmdAutoCrop(file) {
  const { execFileSync } = await import('node:child_process')
  const out = flag('out') ?? file.replace(/\.pdf$/i, '') + '-cropped.pdf'
  const paddingPt = Number(flag('padding') ?? 12)
  const doc = await open(file)
  const inputs = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    const lines = itemsToReflowLines(tc.items, vp.width, vp.height)
    if (lines.length) {
      inputs.push({ page: p, width: vp.width, height: vp.height, boxes: lines })
    }
  }
  await doc.destroy()
  const res = computeAutoCropMargins(inputs, { paddingPt })
  const argv = ['crop', file, out, '--margins', res.margins.join(',')]
  if (flag('password')) argv.push('--password', flag('password'))
  execFileSync(docBin(), argv, { stdio: 'inherit' })
  console.log(JSON.stringify({ file: path.resolve(file), out: path.resolve(out), ...res }, null, 2))
}

/** Split a PDF by its outline bookmarks into chapter PDFs. */
async function cmdSplitBookmarks(file) {
  const { execFileSync } = await import('node:child_process')
  const { mkdir } = await import('node:fs/promises')
  const outDir = flag('out-dir') ?? path.dirname(path.resolve(file))
  const maxDepth = Math.max(0, Number(flag('level') ?? 1) - 1)
  const doc = await open(file)
  const outline = []
  const walk = async (items, depth) => {
    for (const it of items ?? []) {
      try {
        let dest = it.dest
        if (typeof dest === 'string') dest = await doc.getDestination(dest)
        if (Array.isArray(dest) && dest[0]) outline.push({ title: it.title ?? '', page: (await doc.getPageIndex(dest[0])) + 1, depth })
      } catch {}
      if (it.items?.length) await walk(it.items, depth + 1)
    }
  }
  await walk(await doc.getOutline().catch(() => null), 0)
  const chapters = splitByBookmarks(outline, doc.numPages, { maxDepth })
  await doc.destroy()
  if (!chapters.length) die('该 PDF 没有可用的目录书签')
  await mkdir(outDir, { recursive: true })
  const argv = ['split', file, outDir, '--ranges', chapters.map((c) => c.rangeSpec).join(',')]
  if (flag('password')) argv.push('--password', flag('password'))
  execFileSync(docBin(), argv, { stdio: 'inherit' })
  console.log(JSON.stringify({ file: path.resolve(file), outDir: path.resolve(outDir), chapters }, null, 2))
}

/** Locate sensitive text (presets/terms/regex) and permanently redact from PDF streams. */
async function cmdRedactText(file) {
  const { execFileSync } = await import('node:child_process')
  const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
  const os = await import('node:os')
  const out = flag('out') ?? file.replace(/\.pdf$/i, '') + '-redacted.pdf'
  const terms = (flag('terms') ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
  const presets = (flag('presets') ?? 'phone,email,idcard').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
  const regex = flag('regex')
  const doc = await open(file)
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    const lines = itemsToReflowLines(tc.items, vp.width, vp.height)
    pages.push({
      page: p,
      width: vp.width,
      height: vp.height,
      spans: lines.map((l) => ({ text: l.t, x: l.x, y: l.y, w: l.w, h: l.h })),
    })
  }
  await doc.destroy()
  const matches = findRedactionRects(pages, { terms, presets, regex })
  if (args.includes('--dry-run')) {
    console.log(JSON.stringify({ count: matches.length, matches }, null, 2))
    return
  }
  if (!matches.length) {
    console.log(JSON.stringify({ count: 0, written: null }))
    return
  }
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'solopdf-redact-'))
  try {
    const json = path.join(tmp, 'rects.json')
    await writeFile(json, JSON.stringify(matches.map((m) => ({ page: m.page, rect: m.rect, color: [0, 0, 0], label: '' }))))
    const argv = ['redact', file, out, json]
    if (flag('password')) argv.push('--password', flag('password'))
    execFileSync(docBin(), argv, { stdio: 'inherit' })
    console.log(JSON.stringify({ count: matches.length, written: path.resolve(out), matches }, null, 2))
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

async function detectPdfOutlines(file, mode = 'auto', customRegex = undefined) {
  const doc = await open(file)
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    const items = tc.items
      .filter((it) => 'str' in it && it.str && it.str.trim())
      .map((it) => {
        const h = it.height || Math.abs(it.transform?.[3] ?? 0) || 12
        return {
          str: it.str,
          x: it.transform[4],
          y: vp.height - it.transform[5],
          width: it.width || 0,
          height: h,
          fontSize: h,
        }
      })
    pages.push({ page: p, width: vp.width, height: vp.height, items })
  }
  const numPages = doc.numPages
  await doc.destroy()
  const rawTree = detectOutlinesFromPages(pages, { mode, customRegex })
  return sanitizeOutlineTree(rawTree, numPages)
}

/**
 * Read existing PDF outlines, auto-detect headings into an outline tree,
 * or write an outline tree into a new PDF via solopdf-doc set-outlines.
 */
async function cmdOutlines(file) {
  const { execFileSync } = await import('node:child_process')
  const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
  const os = await import('node:os')
  const out = flag('out')
  const importPath = flag('import')
  const mode = flag('mode') ?? 'auto'
  const customRegex = flag('regex')
  const auto = args.includes('--auto') || Boolean(flag('mode')) || Boolean(customRegex)
  const pw = flag('password')

  if (!out) {
    if (importPath) {
      const tree = JSON.parse(await readFile(importPath, 'utf-8'))
      console.log(JSON.stringify(tree, null, 2))
      return
    }
    if (auto) {
      const tree = await detectPdfOutlines(file, mode, customRegex)
      console.log(JSON.stringify(tree, null, 2))
      return
    }
    const argv = ['outlines', file]
    if (pw) argv.push('--password', pw)
    const stdout = execFileSync(docBin(), argv).toString()
    process.stdout.write(stdout.endsWith('\n') ? stdout : stdout + '\n')
    return
  }

  let tree
  if (importPath) {
    tree = JSON.parse(await readFile(importPath, 'utf-8'))
  } else {
    tree = await detectPdfOutlines(file, mode, customRegex)
  }

  const tmp = await mkdtemp(path.join(os.tmpdir(), 'solopdf-outlines-'))
  try {
    const json = path.join(tmp, 'outlines.json')
    await writeFile(json, JSON.stringify(tree, null, 2), 'utf-8')
    const argv = ['set-outlines', file, out, json]
    if (pw) argv.push('--password', pw)
    execFileSync(docBin(), argv, { stdio: 'inherit' })
    console.log(JSON.stringify({ file: path.resolve(file), out: path.resolve(out), count: tree.length, outlines: tree }, null, 2))
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

/**
 * Extract a structured 2D table from a PDF page or rectangular region
 * as Markdown, CSV, or JSON.
 */
async function cmdExtractTable(file) {
  const pageNum = Math.max(1, parseInt(flag('page') ?? '1', 10))
  const fmt = (flag('format') ?? 'md').toLowerCase()
  if (!['md', 'markdown', 'csv', 'json'].includes(fmt)) {
    die('--format 取值: md | csv | json')
  }
  const doc = await open(file)
  const p = Math.min(pageNum, doc.numPages)
  const page = await doc.getPage(p)
  const vp = page.getViewport({ scale: 1 })
  const tc = await page.getTextContent()

  let rect = undefined
  const rectSpec = flag('rect')
  if (rectSpec) {
    const nums = rectSpec.split(',').map((s) => parseFloat(s.trim()))
    if (nums.length !== 4 || nums.some(Number.isNaN)) {
      die('--rect 格式: x,y,w,h')
    }
    if (nums.every((n) => n >= 0 && n <= 1) && nums[2] <= 1 && nums[3] <= 1) {
      rect = {
        x: nums[0] * vp.width,
        y: nums[1] * vp.height,
        width: nums[2] * vp.width,
        height: nums[3] * vp.height,
      }
    } else {
      rect = { x: nums[0], y: nums[1], width: nums[2], height: nums[3] }
    }
  }

  const items = tc.items
    .filter((it) => 'str' in it && it.str && it.str.trim())
    .map((it) => {
      const h = it.height || Math.abs(it.transform?.[3] ?? 0) || 10
      return {
        str: it.str,
        x: it.transform[4],
        y: vp.height - it.transform[5] - h,
        width: it.width || 0,
        height: h,
      }
    })

  await doc.destroy()
  const rows = extractTableFromItems(items, rect, { yDirection: 'down' })
  if (fmt === 'json') {
    console.log(JSON.stringify(rows, null, 2))
  } else if (fmt === 'csv') {
    console.log(tableToCsv(rows))
  } else {
    console.log(tableToMarkdown(rows))
  }
}

/**
 * Export sidecar annotations as Anki TSV or Obsidian Spaced Repetition flashcards.
 */
async function cmdExportFlashcards(file) {
  const { writeFile } = await import('node:fs/promises')
  const sidecar = /\.annotations\.md$/i.test(file) ? file : sidecarOf(file)
  if (!existsSync(sidecar)) die(`没有伴生批注文件: ${sidecar}`)
  const sc = parse(await readFile(sidecar, 'utf-8'))
  const fmt = (flag('format') ?? 'anki').toLowerCase()
  if (!['anki', 'obsidian'].includes(fmt)) {
    die('--format 取值: anki | obsidian')
  }
  const tags = flag('tag')
    ? flag('tag').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    : undefined
  const colors = flag('color')
    ? flag('color').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    : undefined
  const cloze = args.includes('--cloze')

  const annots = tags || colors
    ? filterAnnotations(sc.annotations, { tags, colors })
    : sc.annotations

  const rawPdfName = sc.meta?.pdfName || path.basename(file).replace(/\.annotations\.md$/i, '.pdf')
  const docTitle = rawPdfName.replace(/\.[^.]+$/, '')
  const outText = fmt === 'obsidian'
    ? toObsidianSr(annots, { docTitle, fileName: rawPdfName })
    : toAnkiTsv(annots, { docTitle, fileName: rawPdfName, cloze })

  const outFile = flag('out')
  if (outFile) {
    await writeFile(outFile, outText, 'utf-8')
    console.error(`✓ ${outFile}`)
  } else {
    process.stdout.write(outText)
  }
}

/**
 * Verify PDF digital signatures via solopdf-doc verify-signatures.
 */
async function cmdVerifySignatures(file) {
  const { execFileSync } = await import('node:child_process')
  const argv = ['verify-signatures', file]
  if (flag('password')) argv.push('--password', flag('password'))
  const stdout = execFileSync(docBin(), argv).toString()
  process.stdout.write(stdout.endsWith('\n') ? stdout : stdout + '\n')
}

/**
 * Citation for a paper: offline from metadata + first pages; --online asks
 * doi.org for the exact record (the ONLY network request, and only on this
 * explicit flag). --format all|json prints every format / the raw fields.
 */
async function cmdCite(file) {
  const fmt = flag('format') ?? 'all'
  if (![...CITE_FORMATS, 'all', 'json'].includes(fmt)) die(`--format 取值: ${CITE_FORMATS.join(' | ')} | all | json`)
  const doc = await open(file)
  let meta = extractCitation(await readCitationInput(doc, path.basename(file)))
  let onlineError = null
  if (args.includes('--online')) {
    try {
      meta = await fetchDoiMetadata(meta, (url, init) => fetch(url, init))
    } catch (e) {
      onlineError = e.message
      console.error(`联网获取失败（已退回离线结果）: ${e.message}`)
    }
  }
  if (fmt === 'json') {
    console.log(JSON.stringify({
      file: path.resolve(file),
      ...meta,
      link: pageDeepLink(path.resolve(file), 1),
      citations: Object.fromEntries(CITE_FORMATS.map((f) => [f, formatCitation(meta, f)])),
      ...(onlineError ? { onlineError } : {}),
    }, null, 2))
  } else if (fmt === 'all') {
    for (const f of CITE_FORMATS) console.log(`── ${f} ──\n${formatCitation(meta, f)}\n`)
  } else {
    console.log(formatCitation(meta, fmt))
  }
  await doc.destroy()
}

/**
 * Smart PDF auto-rename: extract title / authors / year / DOI from metadata
 * and first pages, and compute a clean, filesystem-safe filename.
 * If --out-dir <dir> is provided, copies the PDF into <dir>/<suggested.pdf>
 * (preserving the copy-out rule: source file is never mutated).
 */
async function cmdAutoRename(file) {
  const { copyFile, mkdir } = await import('node:fs/promises')
  const template = flag('template') ?? '{year} - {author} - {title}'
  const doc = await open(file)
  const meta = extractCitation(await readCitationInput(doc, path.basename(file)))
  await doc.destroy()
  const { filename: suggested } = suggestPdfFilename(meta, template)
  const outDir = flag('out-dir')
  let copiedTo = null
  if (outDir) {
    await mkdir(outDir, { recursive: true })
    copiedTo = path.resolve(outDir, suggested)
    await copyFile(file, copiedTo)
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({
      file: path.resolve(file),
      suggested,
      template,
      ...(copiedTo ? { written: copiedTo } : {}),
      meta,
    }, null, 2))
  } else if (copiedTo) {
    console.log(copiedTo)
  } else {
    console.log(suggested)
  }
}

/**
 * Extract a mathematical expression / equation from a PDF page or rectangular region
 * as inline ($...$) or display ($$...$$) LaTeX.
 */
async function cmdExtractMath(file) {
  const pageNum = Math.max(1, parseInt(flag('page') ?? '1', 10))
  const block = args.includes('--block')
  const doc = await open(file)
  const p = Math.min(pageNum, doc.numPages)
  const page = await doc.getPage(p)
  const vp = page.getViewport({ scale: 1 })
  const tc = await page.getTextContent()

  let rect = undefined
  const rectSpec = flag('rect')
  if (rectSpec) {
    const nums = rectSpec.split(',').map((s) => parseFloat(s.trim()))
    if (nums.length !== 4 || nums.some(Number.isNaN)) {
      die('--rect 格式: x,y,w,h')
    }
    if (nums.every((n) => n >= 0 && n <= 1) && nums[2] <= 1 && nums[3] <= 1) {
      rect = {
        x: nums[0] * vp.width,
        y: nums[1] * vp.height,
        width: nums[2] * vp.width,
        height: nums[3] * vp.height,
      }
    } else {
      rect = { x: nums[0], y: nums[1], width: nums[2], height: nums[3] }
    }
  }

  const items = tc.items
    .filter((it) => 'str' in it && it.str && it.str.trim())
    .map((it) => {
      const h = it.height || Math.abs(it.transform?.[3] ?? 0) || 10
      return {
        str: it.str,
        x: it.transform[4],
        y: vp.height - it.transform[5] - h,
        width: it.width || 0,
        height: h,
      }
    })

  await doc.destroy()
  const res = extractLatexFromItems(items, rect, { yDirection: 'down', block })
  if (args.includes('--json')) {
    console.log(JSON.stringify({ file: path.resolve(file), page: p, ...res }, null, 2))
  } else {
    console.log(res.latex || res.body)
  }
}

/**
 * Cross-document local BM25 retrieval across multiple PDFs / a folder (no model call).
 */
async function cmdRetrieveMulti(rest) {
  const { readdir } = await import('node:fs/promises')
  const qIdx = rest.indexOf('--query')
  const query = qIdx >= 0 ? rest[qIdx + 1] : rest[rest.length - 1]
  if (!query || rest.length < 2) die('用法: solopdf retrieve-multi <dir-or-pdfs...> --query "问题" [--k 10] [--max-per-doc 3]')
  const k = Number(flag('k') ?? 10)
  const maxPerDoc = Number(flag('max-per-doc') ?? 3)
  const pdfs = []
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]
    if (t.startsWith('--')) { i++; continue }
    if (qIdx < 0 && i === rest.length - 1) break
    if (!existsSync(t)) die(`文件或目录不存在: ${t}`)
    const st = statSync(t)
    if (st.isDirectory()) {
      for (const e of await readdir(t, { withFileTypes: true })) {
        if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(path.join(t, e.name))
      }
    } else if (/\.pdf$/i.test(t)) pdfs.push(t)
  }
  const docs = []
  for (const f of pdfs) {
    try {
      const doc = await open(f, undefined, { soft: true })
      try {
        const meta = extractCitation(await readCitationInput(doc, path.basename(f), 2))
        const pages = []
        const maxP = Math.min(doc.numPages, 80)
        for (let p = 1; p <= maxP; p++) {
          const pg = await doc.getPage(p)
          const tc = await pg.getTextContent()
          pages.push({ page: p, text: textFromItems(tc.items) })
        }
        docs.push({ docId: path.resolve(f), label: citeKey(meta), title: meta.title || path.basename(f), pages })
      } finally { await doc.destroy() }
    } catch { /* skip unreadable */ }
  }
  const hits = retrieveMultiDoc(docs, query, { k, maxPerDoc })
  console.log(JSON.stringify({ query, docCount: docs.length, hits }, null, 2))
}

/**
 * Generate an offline Markdown literature comparison matrix from PDFs + companion .annotations.md.
 */
async function cmdCompareMatrix(targets) {
  const { readdir, writeFile } = await import('node:fs/promises')
  if (!targets.length) die('用法: solopdf compare-matrix <dir-or-pdfs...> [--out matrix.md] [--locale zh|en]')
  const outFile = flag('out')
  const locale = flag('locale') === 'en' ? 'en' : 'zh'
  const pdfs = []
  for (const t of targets) {
    if (t.startsWith('--')) break
    if (!existsSync(t)) die(`文件或目录不存在: ${t}`)
    const st = statSync(t)
    if (st.isDirectory()) {
      for (const e of await readdir(t, { withFileTypes: true })) {
        if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(path.join(t, e.name))
      }
    } else if (/\.pdf$/i.test(t)) pdfs.push(t)
  }
  const papers = []
  for (const f of pdfs) {
    try {
      const doc = await open(f, undefined, { soft: true })
      let meta
      try { meta = extractCitation(await readCitationInput(doc, path.basename(f), 2)) }
      finally { await doc.destroy() }
      const scPath = f.replace(/\.pdf$/i, '.annotations.md')
      let annotations
      if (existsSync(scPath)) {
        try { annotations = parse(await readFile(scPath, 'utf8')).annotations } catch { /* ignore */ }
      }
      papers.push({
        citeKey: citeKey(meta),
        title: meta.title || path.basename(f),
        authors: meta.authors?.length ? formatAuthorsShort(meta.authors) : undefined,
        year: meta.year,
        venue: meta.journal || (meta.arxiv ? `arXiv:${meta.arxiv}` : meta.publisher),
        doi: meta.doi,
        path: path.resolve(f),
        annotations,
      })
    } catch { /* skip */ }
  }
  const md = buildComparisonMatrix(papers, { locale })
  if (outFile) {
    await writeFile(outFile, md, 'utf8')
    console.log(JSON.stringify({ out: path.resolve(outFile), count: papers.length }))
  } else {
    process.stdout.write(md)
  }
}

/**
 * Scan one or more PDF files / folders, extract citation metadata from each
 * PDF's XMP/Info + first 2 pages, and emit a single deduplicated `.bib` file.
 */
async function cmdExportBib(targets) {
  const { readdir, writeFile } = await import('node:fs/promises')
  if (!targets.length) die('用法: solopdf export-bib <dir-or-pdfs...> [--out references.bib] [--json]')
  const pdfs = []
  for (const t of targets) {
    if (t.startsWith('--')) break
    if (!existsSync(t)) die(`文件或目录不存在: ${t}`)
    const st = statSync(t)
    if (st.isDirectory()) {
      const entries = await readdir(t, { withFileTypes: true })
      for (const e of entries) {
        if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(path.join(t, e.name))
      }
    } else if (/\.pdf$/i.test(t)) {
      pdfs.push(t)
    }
  }
  const items = []
  for (const f of pdfs) {
    try {
      const doc = await open(f, undefined, { soft: true })
      try {
        const meta = extractCitation(await readCitationInput(doc, path.basename(f), 2))
        items.push({ file: path.resolve(f), meta })
      } finally {
        await doc.destroy()
      }
    } catch {
      /* encrypted or unreadable PDF — skip */
    }
  }
  const { bib, keys } = exportBibtexLibrary(items.map((x) => ({ meta: x.meta })))
  const outIdx = args.indexOf('--out')
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null
  if (outPath) {
    await writeFile(outPath, bib, 'utf8')
    console.log(JSON.stringify({ out: path.resolve(outPath), count: items.length, keys }, null, 2))
  } else if (args.includes('--json')) {
    console.log(JSON.stringify({ count: items.length, keys, bib }, null, 2))
  } else {
    process.stdout.write(bib)
  }
}

/**
 * Aggregate sidecar .annotations.md files across a folder or explicit list of PDFs
 * into a cross-document #tag topic digest Markdown literature review.
 */
async function cmdExportDigest(targets) {
  const { readdir, writeFile } = await import('node:fs/promises')
  if (!targets.length) die('用法: solopdf export-digest <dir-or-files...> [--group-by tag|document] [--tag t1,t2] [--out digest.md] [--json]')
  const sidecars = []
  for (const t of targets) {
    if (t.startsWith('--')) break
    if (!existsSync(t)) die(`文件或目录不存在: ${t}`)
    const st = statSync(t)
    if (st.isDirectory()) {
      const entries = await readdir(t, { withFileTypes: true })
      for (const e of entries) {
        if (e.isFile() && /\.annotations\.md$/i.test(e.name)) {
          sidecars.push(path.join(t, e.name))
        }
      }
    } else if (/\.annotations\.md$/i.test(t)) {
      sidecars.push(t)
    } else {
      const sc = sidecarOf(t)
      if (existsSync(sc)) sidecars.push(sc)
    }
  }
  const docs = []
  for (const scFile of sidecars) {
    const parsed = parse(await readFile(scFile, 'utf-8'))
    if (!parsed.annotations.length) continue
    const rawName = parsed.meta?.pdfName || path.basename(scFile).replace(/\.annotations\.md$/i, '.pdf')
    const docTitle = rawName.replace(/\.[^.]+$/, '')
    const pdfCandidate = scFile.replace(/\.annotations\.md$/i, '.pdf')
    docs.push({
      docTitle,
      filePath: existsSync(pdfCandidate) ? path.resolve(pdfCandidate) : rawName,
      annotations: parsed.annotations,
    })
  }
  const groupBy = flag('group-by') === 'document' ? 'document' : 'tag'
  const filterTags = flag('tag')
    ? flag('tag').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    : undefined
  const res = buildTopicDigest(docs, {
    groupBy,
    tags: filterTags,
  })
  const outFile = flag('out')
  if (outFile) {
    await writeFile(outFile, res.markdown, 'utf-8')
    console.error(`✓ ${outFile}`)
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(res, null, 2))
  } else if (!outFile) {
    process.stdout.write(res.markdown)
  }
}

/**
 * Pixel-by-pixel visual comparison of two PDFs (Red/Cyan overlay + hotspots).
 */
async function cmdVisualDiff(fileA, fileB) {
  if (!fileB) die('用法: solopdf visual-diff <old.pdf> <new.pdf> [--page 1] [--mode anaglyph|tint|diff-only] [--threshold 28] [--out out.png] [--json]')
  const { createCanvas } = await canvasBackend()
  const { writeFile } = await import('node:fs/promises')
  const pageNum = Math.max(1, parseInt(flag('page') ?? '1', 10))
  const dpi = Number(flag('dpi') ?? 120)
  const threshold = Number(flag('threshold') ?? 28)
  const mode = flag('mode') ?? 'anaglyph'

  const docA = await open(fileA)
  const docB = await open(fileB, flag('password-b') ?? flag('password'))
  const pgA = await docA.getPage(Math.min(pageNum, docA.numPages))
  const pgB = await docB.getPage(Math.min(pageNum, docB.numPages))
  const scale = dpi / 72
  const vpA = pgA.getViewport({ scale })
  const vpB = pgB.getViewport({ scale })
  const w = Math.max(Math.floor(vpA.width), Math.floor(vpB.width))
  const h = Math.max(Math.floor(vpA.height), Math.floor(vpB.height))

  const cA = createCanvas(w, h)
  const ctxA = cA.getContext('2d')
  ctxA.fillStyle = '#ffffff'
  ctxA.fillRect(0, 0, w, h)
  await pgA.render({ canvasContext: ctxA, viewport: vpA }).promise

  const cB = createCanvas(w, h)
  const ctxB = cB.getContext('2d')
  ctxB.fillStyle = '#ffffff'
  ctxB.fillRect(0, 0, w, h)
  await pgB.render({ canvasContext: ctxB, viewport: vpB }).promise

  const imgA = ctxA.getImageData(0, 0, w, h)
  const imgB = ctxB.getImageData(0, 0, w, h)
  const res = computeVisualDiff(imgA.data, w, h, imgB.data, w, h, { mode, threshold })

  const outPng = flag('out')
  if (outPng) {
    const cOut = createCanvas(w, h)
    const ctxOut = cOut.getContext('2d')
    const outData = ctxOut.createImageData(w, h)
    outData.data.set(res.rgba)
    ctxOut.putImageData(outData, 0, 0)
    await writeFile(outPng, cOut.toBuffer('image/png'))
  }
  await docA.destroy()
  await docB.destroy()

  console.log(JSON.stringify({
    a: path.resolve(fileA),
    b: path.resolve(fileB),
    page: pageNum,
    width: res.width,
    height: res.height,
    diffPixels: res.diffPixels,
    totalPixels: res.totalPixels,
    diffRatio: +res.diffRatio.toFixed(6),
    hotspots: res.hotspots,
    ...(outPng ? { written: path.resolve(outPng) } : {}),
  }, null, 2))
}

/** text items of every page, the same filter the viewer applies */
async function compareInput(doc) {
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    pages.push(tc.items.filter((it) => 'str' in it).map((it) => ({ str: it.str, hasEOL: !!it.hasEOL })))
  }
  return pages
}

/** compare two PDFs → change list (same core algorithm as the app's compare view) */
async function cmdCompare(fileA, fileB) {
  if (!fileB) die('用法: solopdf compare <old.pdf> <new.pdf> [--json] [--visual] [--password pw] [--password-b pw]')
  if (args.includes('--visual')) {
    await cmdVisualDiff(fileA, fileB)
    return
  }
  const docA = await open(fileA)
  const docB = await open(fileB, flag('password-b') ?? flag('password'))
  const r = compareDocuments(await compareInput(docA), await compareInput(docB))
  await docA.destroy()
  await docB.destroy()
  if (args.includes('--json')) {
    // spans are item offsets for the viewer; the CLI reports pages + text
    console.log(JSON.stringify({
      a: path.resolve(fileA),
      b: path.resolve(fileB),
      pagesA: r.pagesA,
      pagesB: r.pagesB,
      stats: r.stats,
      noTextA: r.noTextA,
      noTextB: r.noTextB,
      pairs: r.pairs,
      changes: r.changes.map((c) => ({
        id: c.id,
        kind: c.kind,
        ...(c.pageInserted ? { pageInserted: c.pageInserted } : {}),
        ...(c.pageDeleted ? { pageDeleted: c.pageDeleted } : {}),
        a: { page: c.a.page, text: c.a.text },
        b: { page: c.b.page, text: c.b.text },
      })),
    }, null, 2))
    return
  }
  const KIND = { insert: '新增', delete: '删除', change: '修改' }
  const q = (s) => `「${s.length > 120 ? s.slice(0, 119) + '…' : s}」`
  console.log(`${path.basename(fileA)} (${r.pagesA} 页) → ${path.basename(fileB)} (${r.pagesB} 页)`)
  const st = r.stats
  console.log(`${r.changes.length} 处差异：修改 ${st.changed} · 新增 ${st.inserted} · 删除 ${st.deleted}` +
    (st.insertedPages ? ` · 新增页 ${st.insertedPages}` : '') + (st.deletedPages ? ` · 删除页 ${st.deletedPages}` : ''))
  if (r.noTextA.length || r.noTextB.length) {
    console.log(`注意：以下页面没有文字层，无法按文字比较（可先 OCR）：` +
      (r.noTextA.length ? ` 旧 p.${r.noTextA.join(',')}` : '') + (r.noTextB.length ? ` 新 p.${r.noTextB.join(',')}` : ''))
  }
  console.log('')
  for (const c of r.changes) {
    const where = `p.${c.a.page} → p.${c.b.page}`
    if (c.pageInserted) console.log(`#${c.id} 新增整页  ${where}  新文档第 ${c.pageInserted} 页 ${q(c.b.text)}`)
    else if (c.pageDeleted) console.log(`#${c.id} 删除整页  ${where}  旧文档第 ${c.pageDeleted} 页 ${q(c.a.text)}`)
    else if (c.kind === 'change') console.log(`#${c.id} ${KIND[c.kind]}  ${where}  ${q(c.a.text)} → ${q(c.b.text)}`)
    else if (c.kind === 'insert') console.log(`#${c.id} ${KIND[c.kind]}  ${where}  + ${q(c.b.text)}`)
    else console.log(`#${c.id} ${KIND[c.kind]}  ${where}  - ${q(c.a.text)}`)
  }
}

async function cmdSelftest(dir) {
  // acceptance sweep over the standard fixture set (design doc test plan)
  const cases = [
    { f: 'chinese-wikipedia-hanzi.pdf', minPages: 20, expectText: '漢字文化圈' },
    { f: 'toc-pdf-spec-iso32000.pdf', minPages: 700, expectOutline: 800 },
    { f: 'scanned-sherlock-1892.pdf', minPages: 300 },
    { f: 'scanned-no-textlayer.pdf', minPages: 10, expectNoText: true },
    { f: 'form-irs-w9.pdf', minPages: 6 },
    { f: 'encrypted-password-solopdf.pdf', minPages: 20, password: 'solopdf' },
    { f: 'large-britannica-v1.pdf', minPages: 1000, optional: true },
    { f: 'fb2-cyrillic-1251.fb2', minChapters: 6, expectText: 'Я помню чудное мгновенье' },
    { f: 'fb2-chinese.fbz', minChapters: 2, expectText: '床前明月光' },
    { f: 'tiff-mixed-3p.tiff', minPages: 3 },
  ]
  let pass = 0, fail = 0, skip = 0
  for (const c of cases) {
    const file = path.join(dir, c.f)
    if (!existsSync(file)) {
      if (c.optional) { console.log(`SKIP ${c.f} (缺文件，可选)`); skip++; continue }
      console.log(`FAIL ${c.f}: 文件不存在`); fail++; continue
    }
    try {
      if (formatOf(file) === 'fb2') {
        const { book } = await loadFb2(file)
        const problems = []
        if (book.chapters.length < c.minChapters) problems.push(`章节 ${book.chapters.length} < ${c.minChapters}`)
        if (!book.chapters.some((ch) => ch.text.includes(c.expectText))) problems.push(`未找到「${c.expectText}」`)
        if (problems.length) { console.log(`FAIL ${c.f}: ${problems.join('; ')}`); fail++ }
        else { console.log(`PASS ${c.f} (${book.chapters.length} 章, ${book.encoding})`); pass++ }
        continue
      }
      if (formatOf(file) === 'tiff') {
        const tif = await tiffPages(file)
        const problems = []
        if (tif.pages.length < c.minPages) problems.push(`页数 ${tif.pages.length} < ${c.minPages}`)
        for (const [i, ifd] of tif.pages.entries()) {
          const img = tif.rgba(ifd)
          if (img.data.length !== img.width * img.height * 4) problems.push(`第 ${i + 1} 页解码失败`)
        }
        if (problems.length) { console.log(`FAIL ${c.f}: ${problems.join('; ')}`); fail++ }
        else { console.log(`PASS ${c.f} (${tif.pages.length} 页，全部解码)`); pass++ }
        continue
      }
      const data = new Uint8Array(await readFile(file))
      const doc = await getDocument({ data, password: c.password, disableFontFace: true, verbosity: 0 }).promise
      const problems = []
      if (doc.numPages < c.minPages) problems.push(`页数 ${doc.numPages} < ${c.minPages}`)
      if (c.expectText) {
        const t1 = (await pageText(doc, 1)).normalize('NFKC')
        if (!t1.includes(c.expectText)) problems.push(`第 1 页未找到「${c.expectText}」`)
      }
      if (c.expectNoText) {
        const t1 = (await pageText(doc, 1)).trim()
        if (t1.length > 0) problems.push(`预期无文字层但提取到 ${t1.length} 字符`)
      }
      if (c.expectOutline) {
        const outline = await doc.getOutline()
        const count = (items) => !items ? 0 : items.reduce((n, it) => n + 1 + count(it.items), 0)
        const n = count(outline)
        if (n < c.expectOutline) problems.push(`书签 ${n} < ${c.expectOutline}`)
      }
      if (problems.length) { console.log(`FAIL ${c.f}: ${problems.join('; ')}`); fail++ }
      else { console.log(`PASS ${c.f} (${doc.numPages} 页)`); pass++ }
      await doc.destroy()
    } catch (e) {
      console.log(`FAIL ${c.f}: ${e.message}`)
      fail++
    }
  }

  // v1.0.0 feature self-tests (outlines, extract-table, export-flashcards, nup/booklet/grayscale/resize, cert-sign + verify-signatures)
  const { execFileSync } = await import('node:child_process')
  const { writeFile, mkdtemp, rm } = await import('node:fs/promises')
  const os = await import('node:os')
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'solopdf-selftest-'))
  try {
    const samplePdf = path.join(dir, 'compare-contract-v1.pdf')
    const smartPdf = existsSync(path.join(dir, 'smart-refs-paper.pdf')) ? path.join(dir, 'smart-refs-paper.pdf') : samplePdf

    // 1. outlines --auto & set-outlines / outlines roundtrip
    try {
      const autoTree = await detectPdfOutlines(smartPdf, 'auto')
      const outlineJson = path.join(tmp, 'outlines.json')
      const outlinedPdf = path.join(tmp, 'outlined.pdf')
      const customTree = autoTree.length ? autoTree : [{ title: 'Chapter 1', page: 1, children: [{ title: '1.1 Intro', page: 1, children: [] }] }]
      await writeFile(outlineJson, JSON.stringify(customTree), 'utf-8')
      execFileSync(docBin(), ['set-outlines', samplePdf, outlinedPdf, outlineJson], { stdio: 'pipe' })
      const readBack = JSON.parse(execFileSync(docBin(), ['outlines', outlinedPdf]).toString())
      if (!Array.isArray(readBack) || readBack.length < 1) throw new Error('set-outlines / outlines 往返为空')
      console.log(`PASS v1.0 outlines (--auto 检测 ${autoTree.length} 项, set-outlines 往返 ${readBack.length} 项)`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.0 outlines: ${e.message}`)
      fail++
    }

    // 2. extract-table
    try {
      const doc = await open(samplePdf)
      const page = await doc.getPage(1)
      const vp = page.getViewport({ scale: 1 })
      const tc = await page.getTextContent()
      const items = tc.items
        .filter((it) => 'str' in it && it.str && it.str.trim())
        .map((it) => {
          const h = it.height || Math.abs(it.transform?.[3] ?? 0) || 10
          return { str: it.str, x: it.transform[4], y: vp.height - it.transform[5] - h, width: it.width || 0, height: h }
        })
      await doc.destroy()
      const rows = extractTableFromItems(items, undefined, { yDirection: 'down' })
      const md = tableToMarkdown(rows)
      const csv = tableToCsv(rows)
      if (!rows.length || !md.includes('|') || !csv.length) throw new Error('表格提取结果为空')
      console.log(`PASS v1.0 extract-table (${rows.length} 行, Markdown/CSV 生成正常)`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.0 extract-table: ${e.message}`)
      fail++
    }

    // 3. export-flashcards
    try {
      const scPath = path.join(dir, 'chinese-wikipedia-hanzi.annotations.md')
      const sc = parse(await readFile(scPath, 'utf-8'))
      const anki = toAnkiTsv(sc.annotations, { docTitle: 'chinese-wikipedia-hanzi', fileName: 'chinese-wikipedia-hanzi.pdf', cloze: true })
      const obsidian = toObsidianSr(sc.annotations, { docTitle: 'chinese-wikipedia-hanzi', fileName: 'chinese-wikipedia-hanzi.pdf' })
      if (!anki.startsWith('#separator:tab') || !anki.includes('{{c1::') || !obsidian.includes('\n?\n')) {
        throw new Error('Anki TSV 或 Obsidian SR 格式不符预期')
      }
      console.log(`PASS v1.0 export-flashcards (Anki TSV + Obsidian SR 导出 ${sc.annotations.length} 张卡片)`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.0 export-flashcards: ${e.message}`)
      fail++
    }

    // 4. doc nup, booklet, grayscale, resize
    try {
      const nupPdf = path.join(tmp, 'nup.pdf')
      const bookletPdf = path.join(tmp, 'booklet.pdf')
      const grayPdf = path.join(tmp, 'gray.pdf')
      const resizedPdf = path.join(tmp, 'resized.pdf')
      execFileSync(docBin(), ['nup', samplePdf, nupPdf, '--cols', '2', '--rows', '1', '--border', '1'], { stdio: 'pipe' })
      execFileSync(docBin(), ['booklet', samplePdf, bookletPdf, '--border', '1'], { stdio: 'pipe' })
      execFileSync(docBin(), ['grayscale', samplePdf, grayPdf, '--whiten', '1'], { stdio: 'pipe' })
      execFileSync(docBin(), ['resize', samplePdf, resizedPdf, '--size', 'A4'], { stdio: 'pipe' })
      for (const f of [nupPdf, bookletPdf, grayPdf, resizedPdf]) {
        if (!existsSync(f) || statSync(f).size < 100) throw new Error(`输出文件异常: ${f}`)
      }
      console.log(`PASS v1.0 doc nup / booklet / grayscale / resize`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.0 doc layout ops: ${e.message}`)
      fail++
    }

    // 5. doc cert-sign + verify-signatures roundtrip
    try {
      const signedPdf = path.join(tmp, 'signed.pdf')
      execFileSync(docBin(), [
        'cert-sign', samplePdf, signedPdf,
        '--signer', 'SoloPDF Selftest',
        '--reason', 'Automated v1.0 Verification',
        '--location', 'Localhost',
        '--page', '1',
        '--rect', '50,50,180,50',
      ], { stdio: 'pipe' })
      const sigs = JSON.parse(execFileSync(docBin(), ['verify-signatures', signedPdf]).toString())
      if (!Array.isArray(sigs) || sigs.length !== 1) throw new Error(`签名数量异常: ${sigs?.length}`)
      if (sigs[0].signerName !== 'SoloPDF Selftest' || !sigs[0].byteRangeValid || !sigs[0].digestValid || !sigs[0].coversWholeDocument || sigs[0].status !== 'valid') {
        throw new Error(`签名校验未通过: ${JSON.stringify(sigs[0])}`)
      }
      console.log(`PASS v1.0 cert-sign + verify-signatures (signer=${sigs[0].signerName}, status=${sigs[0].status})`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.0 cert-sign + verify-signatures: ${e.message}`)
      fail++
    }

    // 6. v1.1 Stirling suite: auto-rename, split-2up, single-page, detect/remove-blank, overlay, attachments, pipeline
    try {
      const doc = await open(samplePdf)
      const citeMeta = extractCitation(await readCitationInput(doc, path.basename(samplePdf)))
      await doc.destroy()
      const { filename: suggested } = suggestPdfFilename(citeMeta)
      if (!suggested.endsWith('.pdf') || suggested.length < 5) {
        throw new Error(`auto-rename 建议文件名异常: ${suggested}`)
      }

      const split2upPdf = path.join(tmp, 'split2up.pdf')
      const singlePagePdf = path.join(tmp, 'single-page.pdf')
      const overlayPdf = path.join(tmp, 'overlay.pdf')
      const attachPdf = path.join(tmp, 'attach.pdf')
      const noAttachPdf = path.join(tmp, 'no-attach.pdf')
      const attachTxt = path.join(tmp, 'note.txt')
      await writeFile(attachTxt, 'Hello SoloPDF Attachment!\n', 'utf-8')

      execFileSync(docBin(), ['split-2up', samplePdf, split2upPdf, '--only-wide', '0'], { stdio: 'pipe' })
      execFileSync(docBin(), ['single-page', samplePdf, singlePagePdf, '--gap', '12', '--border', '1'], { stdio: 'pipe' })
      const blankInfo = JSON.parse(execFileSync(docBin(), ['detect-blank', samplePdf]).toString())
      if (!Array.isArray(blankInfo.blankPages)) throw new Error('detect-blank 返回异常')
      execFileSync(docBin(), ['overlay', samplePdf, overlayPdf, samplePdf, '--under', '1', '--repeat', '1'], { stdio: 'pipe' })

      execFileSync(docBin(), ['attachments-add', samplePdf, attachPdf, attachTxt], { stdio: 'pipe' })
      const listed = JSON.parse(execFileSync(docBin(), ['attachments-list', attachPdf]).toString())
      if (!Array.isArray(listed) || listed.length < 1 || listed[0].name !== 'note.txt') {
        throw new Error(`attachments-list 异常: ${JSON.stringify(listed)}`)
      }
      execFileSync(docBin(), ['attachments-remove', attachPdf, noAttachPdf], { stdio: 'pipe' })
      const listedAfter = JSON.parse(execFileSync(docBin(), ['attachments-list', noAttachPdf]).toString())
      if (!Array.isArray(listedAfter) || listedAfter.length !== 0) {
        throw new Error(`attachments-remove 异常: ${JSON.stringify(listedAfter)}`)
      }

      const pipeSpecFile = path.join(tmp, 'pipeline.json')
      const pipeOutPdf = path.join(tmp, 'pipeline-out.pdf')
      await writeFile(pipeSpecFile, JSON.stringify([
        { op: 'split_2up', direction: 'vertical', onlyWide: false, rtl: false, overlap: 0 },
        { op: 'grayscale', whiten: false },
        { op: 'page_numbers', format: '{n}/{total}', position: 'bottom-center', startAt: 1, fontSize: 10 },
      ]), 'utf-8')
      execFileSync(docBin(), ['pipeline', samplePdf, pipeOutPdf, pipeSpecFile], { stdio: 'pipe' })

      for (const f of [split2upPdf, singlePagePdf, overlayPdf, attachPdf, noAttachPdf, pipeOutPdf]) {
        if (!existsSync(f) || statSync(f).size < 100) throw new Error(`v1.1 输出文件异常: ${f}`)
      }
      console.log(`PASS v1.1 Stirling suite (auto-rename="${suggested}", split-2up, single-page, overlay, attachments, pipeline)`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.1 Stirling suite: ${e.message}`)
      fail++
    }

    // 7. v1.1.0 Scan Mastery Phase 2 (deskew, binarize), Batch Pipeline, Visual Diff, Math Snip, Topic Digest
    try {
      const deskewPdf = path.join(tmp, 'deskewed.pdf')
      const binarizePdf = path.join(tmp, 'binarized.pdf')
      const batchOutDir = path.join(tmp, 'batch-out')
      const batchSpecFile = path.join(tmp, 'batch-steps.json')
      await writeFile(batchSpecFile, JSON.stringify([
        { op: 'grayscale', whiten_bg: true },
        { op: 'page_numbers', format: '{n}/{total}', position: 'bottom-center', start_number: 1, font_size: 10 },
      ]), 'utf-8')

      const deskewOut = JSON.parse(execFileSync(docBin(), ['deskew', samplePdf, deskewPdf]).toString())
      if (!existsSync(deskewPdf) || !Array.isArray(deskewOut.angles)) {
        throw new Error('doc deskew 失败')
      }
      execFileSync(docBin(), ['binarize', samplePdf, binarizePdf, '--window', '15', '--k', '0.2'], { stdio: 'pipe' })
      if (!existsSync(binarizePdf) || statSync(binarizePdf).size < 100) {
        throw new Error('doc binarize 失败')
      }
      const batchRes = JSON.parse(
        execFileSync(docBin(), ['batch-pipeline', batchOutDir, batchSpecFile, samplePdf, smartPdf]).toString(),
      )
      if (!Array.isArray(batchRes.outputs) || batchRes.outputs.length !== 2) {
        throw new Error(`doc batch-pipeline 输出数量异常: ${JSON.stringify(batchRes)}`)
      }

      // Math snip + Topic digest + Visual diff
      const mathRes = extractLatexFromItems([
        { str: 'E', x: 10, y: 10, width: 8, height: 12 },
        { str: '=', x: 22, y: 10, width: 8, height: 12 },
        { str: 'mc', x: 34, y: 10, width: 14, height: 12 },
        { str: '2', x: 49, y: 6, width: 5, height: 7 },
      ], undefined, { yDirection: 'down' })
      if (!mathRes.latex.includes('mc^2')) throw new Error(`extractLatexFromItems 异常: ${mathRes.latex}`)

      const scPath = path.join(dir, 'chinese-wikipedia-hanzi.annotations.md')
      const sc = parse(await readFile(scPath, 'utf-8'))
      const digest = buildTopicDigest([{ docTitle: 'Hanzi', filePath: 'chinese-wikipedia-hanzi.pdf', annotations: sc.annotations }])
      if (!digest.markdown.includes('# ') || digest.totalAnnotations < 1) {
        throw new Error('buildTopicDigest 生成异常')
      }

      const v1Pdf = path.join(dir, 'form-irs-w9.pdf')
      const v2Pdf = path.join(dir, 'scanned-no-textlayer.pdf')
      const { createCanvas } = await canvasBackend()
      const dA = await open(v1Pdf)
      const dB = await open(v2Pdf)
      const pA = await dA.getPage(1)
      const pB = await dB.getPage(1)
      const vp = pA.getViewport({ scale: 1 })
      const w = Math.floor(vp.width)
      const h = Math.floor(vp.height)
      const cA = createCanvas(w, h)
      const cB = createCanvas(w, h)
      const xA = cA.getContext('2d')
      const xB = cB.getContext('2d')
      xA.fillStyle = '#fff'; xA.fillRect(0, 0, w, h)
      xB.fillStyle = '#fff'; xB.fillRect(0, 0, w, h)
      await pA.render({ canvasContext: xA, viewport: vp }).promise
      await pB.render({ canvasContext: xB, viewport: pB.getViewport({ scale: 1 }) }).promise
      const vdiff = computeVisualDiff(xA.getImageData(0, 0, w, h).data, w, h, xB.getImageData(0, 0, w, h).data, w, h)
      await dA.destroy()
      await dB.destroy()
      if (vdiff.diffPixels <= 0 || vdiff.hotspots.length < 1) {
        throw new Error(`computeVisualDiff 未检测到差异: diffPixels=${vdiff.diffPixels}`)
      }
      console.log(`PASS v1.1.0 Complete Suite (deskew, binarize, batch-pipeline, math-snip, topic-digest, visual-diff Δ=${(vdiff.diffRatio * 100).toFixed(2)}%)`)
      pass++
    } catch (e) {
      console.log(`FAIL v1.1.0 Complete Suite: ${e.message}`)
      fail++
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }

  console.log(`\n${pass} pass, ${fail} fail, ${skip} skip`)
  process.exit(fail ? 1 : 0)
}

const file = args[1]
switch (cmd) {
  case 'info': await cmdInfo(file ?? die('用法: solopdf info <file.pdf>')); break
  case 'extract-text': await cmdExtract(file ?? die('用法: solopdf extract-text <file.pdf>')); break
  case 'links': await cmdLinks(file ?? die('用法: solopdf links <file.pdf> [--pages A-B]')); break
  case 'attachments': await cmdAttachments(file ?? die('用法: solopdf attachments <file.pdf> [--extract dir]')); break
  case 'layers': await cmdLayers(file ?? die('用法: solopdf layers <file.pdf>')); break
  case 'export-annotations': await cmdExportAnnotations(file ?? die('用法: solopdf export-annotations <file.pdf>')); break
  case 'import-annotations': await cmdImportAnnotations(file ?? die('用法: solopdf import-annotations <file.pdf> [--dry-run]')); break
  case 'form-fields': await cmdFormFields(file ?? die('用法: solopdf form-fields <file.pdf>')); break
  case 'export-md': await cmdExportMd(file ?? die('用法: solopdf export-md <file.pdf>')); break
  case 'ocr': await cmdOcr(file ?? die('用法: solopdf ocr <file.pdf|img> [--out x.pdf|x.md] [--lang zh|ja|en]')); break
  case 'annotate': await cmdAnnotate(file ?? die('用法: solopdf annotate <file.pdf> [--out x.pdf]')); break
  case 'to-images': await cmdToImages(file ?? die('用法: solopdf to-images <file.pdf> --out-dir <dir>')); break
  case 'search': await cmdSearch(file ?? die('用法: solopdf search <dir> <query>'), args[2]); break
  case 'dict': await cmdDict(file ?? die('用法: solopdf dict <词>')); break
  case 'translate': await cmdTranslate(file ?? die('用法: solopdf translate "文字"|- [--to zh-Hans] [--online] [--provider deepl|openai …]')); break
  case 'doc': await cmdDoc(args.slice(1)); break
  case 'auto-crop': await cmdAutoCrop(file ?? die('用法: solopdf auto-crop <file.pdf> [--out x.pdf] [--padding 12]')); break
  case 'split-bookmarks': await cmdSplitBookmarks(file ?? die('用法: solopdf split-bookmarks <file.pdf> [--out-dir d] [--level 1|2]')); break
  case 'redact-text': await cmdRedactText(file ?? die('用法: solopdf redact-text <file.pdf> [--out x.pdf] [--terms a,b] [--presets phone,email,idcard] [--dry-run]')); break
  case 'outlines': await cmdOutlines(file ?? die('用法: solopdf outlines <file.pdf> [--auto] [--mode auto|fontsize|regex] [--regex pattern] [--import tree.json] [--out out.pdf] [--password pw]')); break
  case 'extract-table': await cmdExtractTable(file ?? die('用法: solopdf extract-table <file.pdf> [--page 1] [--rect x,y,w,h] [--format md|csv|json] [--password pw]')); break
  case 'extract-math': await cmdExtractMath(file ?? die('用法: solopdf extract-math <file.pdf> [--page 1] [--rect x,y,w,h] [--block] [--json] [--password pw]')); break
  case 'export-flashcards': await cmdExportFlashcards(file ?? die('用法: solopdf export-flashcards <file.pdf> [--format anki|obsidian] [--tag tag] [--color color] [--cloze] [--out file]')); break
  case 'export-digest': await cmdExportDigest(args.slice(1)); break
  case 'export-bib': await cmdExportBib(args.slice(1)); break
  case 'retrieve-multi': await cmdRetrieveMulti(args.slice(1)); break
  case 'compare-matrix': await cmdCompareMatrix(args.slice(1)); break
  case 'verify-signatures': await cmdVerifySignatures(file ?? die('用法: solopdf verify-signatures <file.pdf> [--password pw]')); break
  case 'cite': await cmdCite(file ?? die('用法: solopdf cite <file.pdf> [--format bibtex|apa|gbt|all|json] [--online]')); break
  case 'auto-rename': await cmdAutoRename(file ?? die('用法: solopdf auto-rename <file.pdf> [--template "{year} - {author} - {title}"] [--out-dir dir] [--json]')); break
  case 'compare': await cmdCompare(file ?? die('用法: solopdf compare <old.pdf> <new.pdf> [--json] [--visual]'), args[2]); break
  case 'visual-diff': await cmdVisualDiff(file ?? die('用法: solopdf visual-diff <old.pdf> <new.pdf> [--page 1] [--out diff.png]'), args[2]); break
  case 'ask': await cmdAsk(file ?? die('用法: solopdf ask <file.pdf> "问题"'), args[2]); break
  case 'summarize': await cmdSummarize(file ?? die('用法: solopdf summarize <file.pdf> [--page N]')); break
  case 'retrieve': await cmdRetrieve(file ?? die('用法: solopdf retrieve <file.pdf> "query"'), args[2]); break
  case 'selftest': await cmdSelftest(file ?? die('用法: solopdf selftest <fixtures-dir>')); break
  default:
    console.log(`solopdf — SoloPDF 命令行工具（与应用同一渲染引擎）

用法:
  solopdf info <file.pdf> [--password pw]          文档信息（页数/书签/页码标签/元数据）
                                                   也支持 .fb2/.fbz/.fb2.zip（章节/目录/编码）与 .tif/.tiff（页数/尺寸/压缩）
  solopdf extract-text <file.pdf> [--pages A-B]    提取文字（FB2：--pages 按章节）
  solopdf links <file.pdf> [--pages A-B]           超链接列表（页、区域、内部目标页或 URL）→ JSON
  solopdf attachments <file.pdf> [--extract dir]   嵌入附件（文档级 + 回形针注释）→ JSON；--extract 导出到目录
  solopdf layers <file.pdf>                        图层（可选内容 OCG）：默认可见性、锁定、单选组 → JSON
  solopdf export-annotations <file.pdf>            批注伴生文件 → JSON
  solopdf import-annotations <file.pdf> [--dry-run]  PDF 内已有的注释（Acrobat/预览等）→ 伴生文件（可重复执行，不重复导入）
  solopdf form-fields <file.pdf>                   AcroForm 表单域与当前值 → JSON
  solopdf export-md <file.pdf>                     全文导出为 Markdown（stdout）
  solopdf outlines <file.pdf> [--auto] [--mode auto|fontsize|regex] [--regex pat] [--import tree.json] [--out out.pdf]
                                                   读取/智能生成/写入 PDF 目录书签（Outlines）
  solopdf extract-table <file.pdf> [--page 1] [--rect x,y,w,h] [--format md|csv|json]
                                                   页面或框选区域表格提取（Markdown / CSV / JSON）
  solopdf extract-math <file.pdf> [--page 1] [--rect x,y,w,h] [--block] [--json]
                                                   页面或框选区域数学公式识别与 LaTeX 转换（$...$ / $$...$$）
  solopdf export-flashcards <file.pdf> [--format anki|obsidian] [--tag t] [--color c] [--cloze] [--out file]
                                                   伴生批注导出为 Anki TSV 或 Obsidian SR 闪卡
  solopdf export-digest <dir-or-files...> [--group-by tag|document] [--tag t1,t2] [--out digest.md]
                                                   跨文档 #标签 专题综述导出（生成带目录与深链的 Markdown 文献综述）
  solopdf export-bib <dir-or-pdfs...> [--out references.bib] [--json]
                                                   批量扫描 PDF 元数据并导出自动去重的 BibTeX 文献库（.bib）
  solopdf visual-diff <old.pdf> <new.pdf> [--page 1] [--mode anaglyph|tint|diff-only] [--out diff.png]
                                                   像素级视觉叠印对比（红/青差分图 + 变动热点框选 + 差异百分比）
  solopdf verify-signatures <file.pdf>             校验 PDF 数字签名（ByteRange 完整性、篡改检测、签署人信息）
  solopdf ocr <file.pdf|img> [--out x.pdf|x.md]    本地 OCR：扫描件 → 可搜索 PDF / Markdown
  solopdf annotate <file.pdf> [--out x.pdf]        伴生批注 → 标准 PDF 注释（副本）
  solopdf to-images <file.pdf> --out-dir <dir>     页面 → PNG/JPEG（--dpi 150 --pages A-B；TIFF 按原尺寸）
  solopdf search <dir> <query>                     跨文件搜索（批注优先，再正文）
  solopdf dict <词>                                内置离线词典（CC-CEDICT）
  solopdf translate "文字" [--to zh-Hans]          翻译：macOS 用本机 Apple 翻译；可选 --provider deepl|openai
  solopdf cite <file.pdf> [--format bibtex|apa|gbt|json] [--online]
                                                   引用信息（DOI/arXiv/标题/作者/年份；--online 才联网查 doi.org）
  solopdf auto-rename <file.pdf> [--template tpl] [--out-dir dir] [--json]
                                                   智能重命名建议（基于标题/作者/年份/DOI 生成规范文件名，可选输出副本）
  solopdf doc <子命令> …                            页面/合并/拆分/压缩/加密/拼版/双页中缝切分/空白页清理/流水线（solopdf-doc）
  solopdf compare <old.pdf> <new.pdf> [--json]     比较两版文档：按页对齐，列出新增/删除/修改的文字
  solopdf ask <file.pdf> "问题"                     问 AI：检索相关页 → 你的 OpenAI 兼容服务，带 [p.N] 引用
  solopdf summarize <file.pdf> [--page N]          AI 摘要（长文档 map-reduce，--budget 字数上限）
  solopdf retrieve <file.pdf> "query" [--k 6]      本地 BM25 检索最相关的页段落 → JSON（不调用模型）
      AI 服务：--endpoint url --model m [--key k]，或 SOLOPDF_AI_ENDPOINT / SOLOPDF_AI_MODEL / SOLOPDF_AI_KEY
  solopdf selftest <fixtures-dir>                  标准测试集验收

  solopdf doc 的子命令：pages / merge / split / annotate / compress /
  images-to-pdf / protect / unprotect / watermark / page-numbers / crop /
  extract-images / sanitize / flatten / redact / outlines / set-outlines /
  nup / booklet / grayscale / resize / verify-signatures / cert-sign /
  split-2up / single-page / detect-blank / remove-blank / overlay /
  deskew / binarize / attachments-list / attachments-add / attachments-remove /
  pipeline / batch-pipeline / info / djvu-info / djvu-page`)
    process.exit(cmd ? 1 : 0)
}
