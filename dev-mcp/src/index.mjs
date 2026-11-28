#!/usr/bin/env node
/**
 * SoloPDF MCP server (shipped artifact, global rule #4).
 * Lets Claude / any MCP client drive SoloPDF's domain functions headlessly:
 * same pdf.js engine as the app, same core sidecar parser.
 *
 * Read-only by default; annotation writes require --allow-write.
 *
 *   claude mcp add solopdf -- node /path/to/dev-mcp/src/index.mjs [--allow-write]
 */
import { readFile, writeFile, mkdtemp, rm, readdir, mkdir } from 'node:fs/promises'
import { existsSync, statSync } from 'node:fs'
import os from 'node:os'
import nodePath from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { gunzipSync } from 'fflate'
import {
  parse, upsertAnnotation, genId, normalize, pageLinks, normalizePageLabels, compactPageLabels, exportSpec,
  pickTarget, guessLang, providerReady, translateWithProvider,
  collectAttachments, uniqueNames, layerRows, findLockedOcgs, radioGroups,
  scanPdfAnnotations, buildImports, spliceImports, importSummary, importedRefs, needsLineFix, fixLineDirections,
  readCitationInput, extractCitation, formatCitation, fetchDoiMetadata, CITE_FORMATS, pageDeepLink, exportBibtexLibrary,
  compareDocuments,
  textFromItems, indexDocument, retrieve,
  pdfToMarkdown, findRedactionRects, computeAutoCropMargins, splitByBookmarks,
  detectOutlinesFromPages, sanitizeOutlineTree,
  extractTableFromItems, tableToMarkdown, tableToCsv,
  filterAnnotations, toAnkiTsv, toObsidianSr,
  suggestPdfFilename,
  extractLatexFromItems, buildTopicDigest, computeVisualDiff,
  citeKey, formatAuthorsShort, retrieveMultiDoc, buildComparisonMatrix,
} from '@solopdf/core'
import { inflateSync } from 'node:zlib'
// FB2 / TIFF go through the CLI's format module (same core parser as the app)
import { formatOf, loadFb2, fb2InfoJson, tiffInfoJson } from '../../cli/src/formats.mjs'

const ALLOW_WRITE = process.argv.includes('--allow-write')

function checkWrite() {
  if (!ALLOW_WRITE) throw new Error('写入操作需要以 --allow-write 参数启动 MCP 服务')
}

const server = new McpServer({ name: 'solopdf', version: '1.3.0' })

/** pdfjs-dist package root: its packed CMaps are what turn non-embedded CJK
 *  fonts (STSong-Light + UniGB-UCS2-H …) into text instead of nothing */
const PDFJS_ROOT = nodePath.dirname(new URL(import.meta.resolve('pdfjs-dist/package.json')).pathname)

async function open(path, password) {
  if (!existsSync(path)) throw new Error(`文件不存在: ${path}`)
  const data = new Uint8Array(await readFile(path))
  return await getDocument({
    data, password, disableFontFace: true, verbosity: 0,
    cMapUrl: `${PDFJS_ROOT}/cmaps/`, cMapPacked: true,
    standardFontDataUrl: `file://${PDFJS_ROOT}/standard_fonts/`,
  }).promise
}

/** sidecar beside a document — same stem rule as the app (Rust file_stem) */
function sidecarPath(docPath) {
  return docPath.replace(/\.[^./\\]+$/, '') + '.annotations.md'
}

const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] })

/**
 * A native helper (solopdf-doc / solopdf-ocr), same lookup rule as the CLI:
 * env override, else the NEWER of the release/debug builds (a stale release
 * build must not shadow the one just compiled), else PATH.
 */
function nativeBin(name, envKey) {
  if (process.env[envKey]) return process.env[envKey]
  const here = nodePath.dirname(new URL(import.meta.url).pathname)
  const exe = process.platform === 'win32' ? `${name}.exe` : name
  const built = ['release', 'debug']
    .map((p) => nodePath.resolve(here, `../../app/src-tauri/target/${p}/${exe}`))
    .filter((p) => existsSync(p))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return built[0] ?? exe
}
const docBin = () => nativeBin('solopdf-doc', 'SOLOPDF_DOC_BIN')
const ocrBin = () => nativeBin('solopdf-ocr', 'SOLOPDF_OCR_BIN')

/**
 * pdf.js polyfills its canvas globals from ITS OWN copy of @napi-rs/canvas;
 * rendering must use the same instance or the native module rejects the
 * Path2D. Resolving through pdf.js is what guarantees that.
 */
async function canvasBackend() {
  const { createRequire } = await import('node:module')
  const req = createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))
  return req('@napi-rs/canvas')
}

server.tool(
  'solopdf_info',
  '读取文档信息：PDF 页数、书签数、元数据、页码标签（印刷页码，如罗马数字前言；按物理页区间压缩给出，null=无标签）；' +
    'FB2/.fbz/.fb2.zip 返回书名/作者/编码/章节数/目录；TIFF 返回页数与每页尺寸/压缩方式',
  { path: z.string(), password: z.string().optional() },
  async ({ path, password }) => {
    if (!existsSync(path)) throw new Error(`文件不存在: ${path}`)
    if (formatOf(path) === 'fb2') return text(await fb2InfoJson(path))
    if (formatOf(path) === 'tiff') return text(await tiffInfoJson(path))
    const doc = await open(path, password)
    const meta = await doc.getMetadata().catch(() => null)
    const outline = await doc.getOutline().catch(() => null)
    const count = (items) => (!items ? 0 : items.reduce((n, it) => n + 1 + count(it.items), 0))
    const labels = normalizePageLabels(await doc.getPageLabels().catch(() => null), doc.numPages)
    const out = {
      pages: doc.numPages,
      title: meta?.info?.Title || null,
      producer: meta?.info?.Producer || null,
      outlineEntries: count(outline),
      // physical page numbers stay the addressing scheme everywhere else;
      // these are the numbers printed on the paper
      pageLabels: labels ? compactPageLabels(labels) : null,
    }
    await doc.destroy()
    return text(out)
  },
)

server.tool(
  'solopdf_extract_text',
  '提取 PDF 指定页文字（与应用同引擎，NFKC 归一化前的原始文本）；FB2 时 from/to 按章节计',
  { path: z.string(), from: z.number().int().min(1).default(1), to: z.number().int().min(1).default(1), password: z.string().optional() },
  async ({ path, from, to, password }) => {
    if (!existsSync(path)) throw new Error(`文件不存在: ${path}`)
    if (formatOf(path) === 'tiff') throw new Error('TIFF 是图像，没有文字层')
    if (formatOf(path) === 'fb2') {
      const { book } = await loadFb2(path)
      const hi = Math.min(to, book.chapters.length)
      let out = ''
      for (let c = Math.min(from, hi); c <= hi; c++) out += `--- ch.${c} ${book.chapters[c - 1].title} ---\n${book.chapters[c - 1].text}\n`
      return text(out)
    }
    const doc = await open(path, password)
    let out = ''
    const hi = Math.min(to, doc.numPages)
    for (let p = Math.min(from, hi); p <= hi; p++) {
      const page = await doc.getPage(p)
      const tc = await page.getTextContent()
      out += `--- p.${p} ---\n`
      for (const it of tc.items) if ('str' in it) out += it.str + (it.hasEOL ? '\n' : '')
      out += '\n'
    }
    await doc.destroy()
    return text(out)
  },
)

server.tool(
  'solopdf_cite',
  '论文引用信息（只读）：从 XMP/Info 元数据与前两页文字识别标题、作者、年份、DOI、arXiv 号，' +
  '生成 BibTeX / APA / GB/T 7714 引用。online=true 时才联网向 doi.org 查精确元数据（默认完全离线）',
  {
    path: z.string(),
    format: z.enum(['bibtex', 'apa', 'gbt', 'all']).default('all'),
    online: z.boolean().default(false),
    password: z.string().optional(),
  },
  async ({ path, format, online, password }) => {
    const doc = await open(path, password)
    let meta = extractCitation(await readCitationInput(doc, nodePath.basename(path)))
    await doc.destroy()
    let onlineError
    if (online) {
      try { meta = await fetchDoiMetadata(meta, (url, init) => fetch(url, init)) } catch (e) { onlineError = e.message }
    }
    const fmts = format === 'all' ? CITE_FORMATS : [format]
    return text({
      ...meta,
      link: pageDeepLink(nodePath.resolve(path), 1),
      citations: Object.fromEntries(fmts.map((f) => [f, formatCitation(meta, f)])),
      ...(onlineError ? { onlineError } : {}),
    })
  },
)

server.tool(
  'solopdf_links',
  '列出 PDF 的超链接（只读）：所在页、区域（PDF 坐标）、内部目标页与落点坐标，或外部 URL',
  {
    path: z.string(),
    from: z.number().int().min(1).default(1),
    to: z.number().int().min(1).optional(),
    password: z.string().optional(),
  },
  async ({ path, from, to, password }) => {
    const doc = await open(path, password)
    const hi = Math.min(to ?? doc.numPages, doc.numPages)
    const links = []
    for (let p = Math.min(from, hi); p <= hi; p++) {
      for (const l of await pageLinks(doc, p)) {
        const rect = l.rect.map((n) => Math.round(n * 100) / 100)
        links.push(l.target.kind === 'external'
          ? { page: p, rect, url: l.target.url }
          : { page: p, rect, target: l.target.dest.page, fit: l.target.dest.fit, x: l.target.dest.x, y: l.target.dest.y })
      }
    }
    await doc.destroy()
    const internal = links.filter((l) => l.target != null).length
    return text({ pages: [from, hi], count: links.length, internal, external: links.length - internal, links })
  },
)

server.tool(
  'solopdf_compare',
  '比较两个 PDF（只读，与应用「比较文档」同一算法）：按页文字相似度对齐（识别新增/删除的整页），'
    + '词级差异（中文按字），返回差异列表：类型 insert/delete/change、旧/新文档页码与文字；'
    + 'noTextA/noTextB 列出没有文字层、无法按文字比较的页（扫描件需先 OCR）',
  {
    a: z.string().describe('旧版本 PDF 路径'),
    b: z.string().describe('新版本 PDF 路径'),
    password: z.string().optional(),
    passwordB: z.string().optional(),
    limit: z.number().int().min(1).max(5000).default(500).describe('最多返回多少条差异'),
  },
  async ({ a, b, password, passwordB, limit }) => {
    const docA = await open(a, password)
    const docB = await open(b, passwordB ?? password)
    const pagesOf = async (doc) => {
      const pages = []
      for (let p = 1; p <= doc.numPages; p++) {
        const tc = await (await doc.getPage(p)).getTextContent()
        pages.push(tc.items.filter((it) => 'str' in it).map((it) => ({ str: it.str, hasEOL: !!it.hasEOL })))
      }
      return pages
    }
    const r = compareDocuments(await pagesOf(docA), await pagesOf(docB))
    await docA.destroy()
    await docB.destroy()
    return text({
      pagesA: r.pagesA,
      pagesB: r.pagesB,
      stats: r.stats,
      total: r.changes.length,
      noTextA: r.noTextA,
      noTextB: r.noTextB,
      // page alignment: a null side = the page exists only in the other file
      pairs: r.pairs.map((p) => [p.a, p.b]),
      changes: r.changes.slice(0, limit).map((c) => ({
        id: c.id,
        kind: c.kind,
        ...(c.pageInserted ? { pageInserted: c.pageInserted } : {}),
        ...(c.pageDeleted ? { pageDeleted: c.pageDeleted } : {}),
        a: { page: c.a.page, text: c.a.text },
        b: { page: c.b.page, text: c.b.text },
      })),
    })
  },
)

server.tool(
  'solopdf_read_annotations',
  '读取 PDF 的 .annotations.md 伴生批注（结构化 JSON）',
  { path: z.string() },
  async ({ path }) => {
    const sc = sidecarPath(path)
    if (!existsSync(sc)) return text({ annotations: [], note: '没有伴生批注文件' })
    return text(parse(await readFile(sc, 'utf-8')))
  },
)

server.tool(
  'solopdf_search',
  '在 PDF 全文中搜索（NFKC 归一化，返回页码与上下文）',
  { path: z.string(), query: z.string(), password: z.string().optional(), limit: z.number().int().default(20) },
  async ({ path, query, password, limit }) => {
    const doc = await open(path, password)
    const norm = (s) => s.normalize('NFKC').replace(/\s+/g, '')
    const q = norm(query)
    const hits = []
    for (let p = 1; p <= doc.numPages && hits.length < limit; p++) {
      const page = await doc.getPage(p)
      const tc = await page.getTextContent()
      let t = ''
      for (const it of tc.items) if ('str' in it) t += it.str
      t = norm(t)
      let from = 0
      while (hits.length < limit) {
        const at = t.indexOf(q, from)
        if (at < 0) break
        hits.push({ page: p, context: t.slice(Math.max(0, at - 20), at + q.length + 20) })
        from = at + q.length
      }
    }
    await doc.destroy()
    return text({ query, hits })
  },
)

server.tool(
  'solopdf_search_library',
  '在一个文件夹里跨文档搜索：先搜伴生批注（快），再搜正文',
  {
    dir: z.string(),
    query: z.string(),
    limit: z.number().int().default(50),
  },
  async ({ dir, query, limit }) => {
    const q = normalize(query)
    const lower = query.toLowerCase()
    const entries = await readdir(dir, { withFileTypes: true })
    const pdfs = entries.filter((e) => e.isFile() && /\.pdf$/i.test(e.name)).map((e) => nodePath.join(dir, e.name))
    const hits = []
    for (const file of pdfs) {
      const sc = sidecarPath(file)
      if (!existsSync(sc)) continue
      for (const a of parse(await readFile(sc, 'utf-8')).annotations) {
        const hay = `${a.excerpt}\n${a.note}`
        if (hay.toLowerCase().includes(lower)) {
          hits.push({ file: nodePath.basename(file), page: a.anchor.page, where: 'note', text: hay.replace(/\n/g, ' ').trim().slice(0, 160) })
        }
      }
    }
    for (const file of pdfs) {
      if (hits.length >= limit) break
      let doc
      try { doc = await open(file) } catch { continue }
      for (let p = 1; p <= doc.numPages && hits.length < limit; p++) {
        const page = await doc.getPage(p)
        const tc = await page.getTextContent()
        let t = ''
        for (const it of tc.items) if ('str' in it) t += it.str
        t = normalize(t)
        let at = t.indexOf(q)
        while (at >= 0 && hits.length < limit) {
          hits.push({ file: nodePath.basename(file), page: p, where: 'text', text: t.slice(Math.max(0, at - 30), at + q.length + 30) })
          at = t.indexOf(q, at + Math.max(1, q.length))
        }
      }
      await doc.destroy()
    }
    return text({ query, documents: pdfs.length, hits })
  },
)

server.tool(
  'solopdf_page_image',
  '把某一页渲染成 PNG 文件（与应用同引擎），返回写出的路径',
  {
    path: z.string(),
    page: z.number().int().min(1),
    out: z.string(),
    dpi: z.number().int().min(36).max(600).default(150),
    password: z.string().optional(),
  },
  async ({ path, page, out, dpi, password }) => {
    const { createCanvas } = await canvasBackend()
    const doc = await open(path, password)
    const p = await doc.getPage(Math.min(page, doc.numPages))
    const vp = p.getViewport({ scale: dpi / 72 })
    const canvas = createCanvas(Math.floor(vp.width), Math.floor(vp.height))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await p.render({ canvasContext: ctx, viewport: vp }).promise
    await writeFile(out, canvas.toBuffer('image/png'))
    await doc.destroy()
    return text({ written: out, width: canvas.width, height: canvas.height })
  },
)

server.tool(
  'solopdf_translate',
  '翻译一段文字（只读）。macOS 15+ 用本机 Apple 翻译（离线）；否则仅当环境变量配置了服务时联网：' +
    'SOLOPDF_DEEPL_KEY，或 SOLOPDF_OPENAI_BASE_URL + SOLOPDF_OPENAI_MODEL [+ SOLOPDF_OPENAI_KEY]。' +
    'to 省略 = 系统语言（原文已是该语言时译成英文）',
  { text: z.string(), to: z.string().optional(), fallback: z.string().optional() },
  async ({ text: input, to, fallback }) => {
    const sysLang = Intl.DateTimeFormat().resolvedOptions().locale || 'en'
    const picked = pickTarget(to ?? '', sysLang, guessLang(input))
    const fb = fallback ?? picked.fallback
    let native = null
    if (process.platform === 'darwin') {
      const r = spawnSync(ocrBin(), ['translate', '-', '--to', picked.target, '--fallback', fb], {
        input, encoding: 'utf8',
      })
      if (!r.error) {
        try { native = { ...JSON.parse(r.stdout.trim()), engine: 'apple' } } catch { native = { error: (r.stderr || r.stdout).trim(), code: 'failed' } }
        if (!native.error || !['unavailable', 'unsupported'].includes(native.code)) return text(native)
      }
    }
    const cfg = process.env.SOLOPDF_DEEPL_KEY
      ? { kind: 'deepl', deeplKey: process.env.SOLOPDF_DEEPL_KEY }
      : { kind: 'openai', baseUrl: process.env.SOLOPDF_OPENAI_BASE_URL, model: process.env.SOLOPDF_OPENAI_MODEL, apiKey: process.env.SOLOPDF_OPENAI_KEY }
    if (!providerReady(cfg)) {
      return text(native ?? { error: 'no translation engine (needs macOS 15+, or a provider configured via env)', code: 'noEngine' })
    }
    return text(await translateWithProvider(cfg, input, picked.target, fb, async (req) => {
      const r = await fetch(req.url, {
        method: 'POST',
        headers: Object.fromEntries([...req.headers, ['Content-Type', 'application/json']]),
        body: req.body,
      })
      return { status: r.status, body: await r.text() }
    }))
  },
)

server.tool(
  'solopdf_retrieve',
  '检索文档中与问题最相关的页段落（只读，不调用任何模型、不联网）：本地 BM25（中日韩按双字切分），' +
    '返回 top-k 段落及其页码，供外部 LLM 回答时引用 [p.N]。与应用「问 AI」同一检索实现',
  {
    path: z.string(),
    query: z.string(),
    k: z.number().int().min(1).max(50).default(6),
    password: z.string().optional(),
  },
  async ({ path, query, k, password }) => {
    const doc = await open(path, password)
    const pages = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      pages.push({ page: p, text: textFromItems((await page.getTextContent()).items) })
    }
    const numPages = doc.numPages
    await doc.destroy()
    const idx = indexDocument(pages)
    const hits = retrieve(idx.index, query, k)
    return text({
      pages: numPages,
      chunks: idx.index.chunks.length,
      // score 0 = no lexical match; these are the opening pages as a fallback
      results: hits.map((h) => ({ page: h.chunk.page, score: +h.score.toFixed(3), text: h.chunk.text })),
    })
  },
)

server.tool(
  'solopdf_define',
  '查内置离线词典（CC-CEDICT，中英），按最长前缀匹配',
  { word: z.string() },
  async ({ word }) => {
    const here = nodePath.dirname(new URL(import.meta.url).pathname)
    const dictDir = process.env.SOLOPDF_DICT_DIR ?? nodePath.resolve(here, '../../app/public/dict')
    const FS = String.fromCharCode(31)
    const RS = String.fromCharCode(30)
    const cache = new Map()
    const shard = async (bucket) => {
      if (cache.has(bucket)) return cache.get(bucket)
      const f = nodePath.join(dictDir, `${bucket}.dic`)
      if (!existsSync(f)) { cache.set(bucket, null); return null }
      const raw = new Uint8Array(await readFile(f))
      const t = new TextDecoder().decode(raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw)
      const map = new Map()
      for (const line of t.split('\n')) {
        const at = line.indexOf(FS)
        if (at > 0) map.set(line.slice(0, at), line.slice(at + 1))
      }
      cache.set(bucket, map)
      return map
    }
    const bucketOf = (w) => (w.codePointAt(0) ?? 0) % 128
    const lookup = async (w) => {
      const m = await shard(bucketOf(w))
      const blob = m?.get(w)
      if (!blob) return null
      if (blob.startsWith('>' + FS)) {
        const target = blob.slice(2)
        const other = await shard(bucketOf(target))
        const real = other?.get(target)
        return real ? { word: target, blob: real } : null
      }
      return { word: w, blob }
    }
    const chars = [...word]
    for (let n = Math.min(chars.length, 8); n >= 1; n--) {
      const hit = await lookup(chars.slice(0, n).join(''))
      if (hit) {
        return text({
          query: word,
          matched: hit.word,
          entries: hit.blob.split(RS).map((r) => {
            const [trad, pron, def] = r.split(FS)
            return { traditional: trad || null, pronunciation: pron || null, definition: def }
          }),
        })
      }
    }
    return text({ query: word, matched: null, entries: [] })
  },
)

// ── annotations made in other apps (Acrobat / Preview / Zotero …) ──────────

/** like open(), plus the CMaps non-embedded CJK fonts need — excerpts of a
 *  highlight on Chinese text come back empty without them */
async function openForImport(path, password) {
  if (!existsSync(path)) throw new Error(`文件不存在: ${path}`)
  const data = new Uint8Array(await readFile(path))
  const root = nodePath.dirname(new URL(import.meta.resolve('pdfjs-dist/package.json')).pathname)
  const doc = await getDocument({
    data: data.slice(), password, disableFontFace: true, verbosity: 0,
    cMapUrl: `${root}/cmaps/`, cMapPacked: true, standardFontDataUrl: `file://${root}/standard_fonts/`,
  }).promise
  return { doc, data }
}

/** scan + plan an import against the current sidecar (shared by both tools) */
async function planImport(path, password) {
  const { doc, data } = await openForImport(path, password)
  try {
    const unsupported = []
    const pdf = await scanPdfAnnotations(doc, [1, doc.numPages], unsupported)
    if (needsLineFix(pdf)) fixLineDirections(pdf, data)
    const sc = sidecarPath(path)
    const text = existsSync(sc) ? await readFile(sc, 'utf-8') : ''
    const parsed = text.trim() ? parse(text) : null
    const existing = parsed?.annotations ?? []
    const { annotations } = await buildImports(doc, pdf, existing, genId)
    return { pdf, unsupported, sc, text, parsed, existing, annotations }
  } finally {
    await doc.destroy()
  }
}

server.tool(
  'solopdf_pdf_annotations',
  '列出 PDF 文件内已有的注释（Acrobat/预览/Zotero 等其他应用留下的高亮、下划线、便签、手绘、图形…；只读）。' +
  '每条含所在页、类型、作者、日期、颜色、批注内容、划线下的原文，以及是否已导入 SoloPDF 伴生文件',
  { path: z.string(), password: z.string().optional() },
  async ({ path, password }) => {
    const { pdf, unsupported, existing, annotations } = await planImport(path, password)
    const preview = new Map(annotations.map((a) => [a.anchor.src.ref, a]))
    const imported = importedRefs(existing)
    return text({
      count: pdf.length,
      pending: annotations.length,
      unsupported: unsupported.map((u) => `${u.subtype}@p.${u.page}`),
      annotations: pdf.map((p) => ({
        ref: p.ref,
        page: p.page,
        subtype: p.subtype,
        author: p.author,
        date: p.date,
        color: p.color,
        contents: p.contents,
        inReplyTo: p.inReplyTo ?? null,
        // what the import would write (null for replies — they join their parent's note)
        kind: preview.get(p.ref)?.kind ?? null,
        excerpt: preview.get(p.ref)?.excerpt ?? null,
        imported: imported.has(p.ref),
      })),
    })
  },
)

server.tool(
  'solopdf_attachments',
  '列出 PDF 的嵌入附件（只读）：文档级附件 + 页面上的回形针（FileAttachment 注释）；含名称、大小、说明、所在页、类型（pdf/book/image 可在 SoloPDF 打开，risky=可执行文件只可另存，other=交给系统）。导出到磁盘用 solopdf_extract_attachment（需 --allow-write）',
  { path: z.string(), password: z.string().optional() },
  async ({ path, password }) => {
    const doc = await open(path, password)
    const all = await collectAttachments(doc)
    await doc.destroy()
    return text({ count: all.length, attachments: all.map((a) => a.info) })
  },
)

server.tool(
  'solopdf_layers',
  '列出 PDF 的图层（可选内容 OCG，只读）：按文档 /Order 排列的图层与分组标题、默认可见性、是否锁定、所属单选组（同组只能开一个）',
  { path: z.string(), password: z.string().optional() },
  async ({ path, password }) => {
    const doc = await open(path, password)
    const config = await doc.getOptionalContentConfig()
    const has = config.getOrder() !== null
    const locked = has
      ? findLockedOcgs(new Uint8Array(await readFile(path)), (b) => inflateSync(b))
      : []
    const rows = has ? layerRows(config, locked) : []
    await doc.destroy()
    return text({
      count: rows.filter((r) => r.type === 'layer').length,
      radioGroups: has ? radioGroups(config) : [],
      layers: rows,
    })
  },
)

function itemsToLinesMcp(items, pageW, pageH) {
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
    let cell = [cur[0]]
    const emitCell = (c) => {
      let str = ''
      let prevEnd = -1
      for (const f of c) {
        if (str && prevEnd >= 0) {
          const gap = f.x - prevEnd
          if (gap > f.h * 0.25 && !/[぀-ヿ㐀-鿿]$/.test(str) && !/^[぀-ヿ㐀-鿿]/.test(f.str)) str += ' '
        }
        str += f.str
        prevEnd = f.x + f.w
      }
      const x0 = c[0].x
      const x1 = Math.max(...c.map((f) => f.x + f.w))
      const h = Math.max(...c.map((f) => f.h))
      const yTopPdf = Math.max(...c.map((f) => f.yBase)) + h * 0.85
      lines.push({
        t: str,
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

server.tool(
  'solopdf_export_markdown',
  '将 PDF 转换为结构化 Markdown（只读）：自动识别标题层级（结合书签与字号）、段落、列表与对齐表格',
  {
    path: z.string(),
    from: z.number().int().min(1).default(1),
    to: z.number().int().min(1).optional(),
    password: z.string().optional(),
  },
  async ({ path, from, to, password }) => {
    const doc = await open(path, password)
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
    const hi = Math.min(to ?? doc.numPages, doc.numPages)
    const pages = []
    for (let p = Math.min(from, hi); p <= hi; p++) {
      const page = await doc.getPage(p)
      const vp = page.getViewport({ scale: 1 })
      const tc = await page.getTextContent()
      pages.push({ page: p, lines: itemsToLinesMcp(tc.items, vp.width, vp.height) })
    }
    await doc.destroy()
    const stem = nodePath.basename(path).replace(/\.pdf$/i, '')
    return text(pdfToMarkdown(pages, outline, { title: stem }))
  },
)

async function detectOutlinesMcp(path, password, mode = 'auto', customRegex = undefined) {
  const doc = await open(path, password)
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

server.tool(
  'solopdf_outlines',
  '读取 PDF 现有目录书签（Outlines），或根据正文字号梯度与中英文章节正则自动识别生成目录树（只读）',
  {
    path: z.string(),
    password: z.string().optional(),
    auto: z.boolean().default(false).describe('true = 自动从正文识别目录；false = 读取 PDF 现有书签'),
    mode: z.enum(['auto', 'fontsize', 'regex']).default('auto'),
    customRegex: z.string().optional(),
  },
  async ({ path, password, auto, mode, customRegex }) => {
    if (auto) {
      const outlines = await detectOutlinesMcp(path, password, mode, customRegex)
      return text({ auto: true, mode, count: outlines.length, outlines })
    }
    const argv = ['outlines', path]
    if (password) argv.push('--password', password)
    const stdout = execFileSync(docBin(), argv).toString()
    const outlines = JSON.parse(stdout || '[]')
    return text({ auto: false, count: outlines.length, outlines })
  },
)

server.tool(
  'solopdf_extract_table',
  '从 PDF 指定页或矩形区域提取结构化二维表格，返回 Markdown 表格、CSV 或 JSON 二维数组（只读）',
  {
    path: z.string(),
    page: z.number().int().min(1).default(1),
    rect: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional().describe('可选区域 [x, y, width, height]（支持 0..1 归一化坐标或 PDF 点坐标）'),
    format: z.enum(['md', 'csv', 'json']).default('md'),
    password: z.string().optional(),
  },
  async ({ path, page: pageNum, rect: rectTuple, format, password }) => {
    const doc = await open(path, password)
    const p = Math.min(pageNum, doc.numPages)
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()

    let rect = undefined
    if (rectTuple) {
      const [rx, ry, rw, rh] = rectTuple
      if ([rx, ry, rw, rh].every((n) => n >= 0 && n <= 1) && rw <= 1 && rh <= 1) {
        rect = { x: rx * vp.width, y: ry * vp.height, width: rw * vp.width, height: rh * vp.height }
      } else {
        rect = { x: rx, y: ry, width: rw, height: rh }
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
    if (format === 'json') return text({ page: p, rowCount: rows.length, rows })
    if (format === 'csv') return text(tableToCsv(rows))
    return text(tableToMarkdown(rows))
  },
)

server.tool(
  'solopdf_export_flashcards',
  '将 PDF 伴生批注 (.annotations.md) 导出为 Anki TSV 或 Obsidian Spaced Repetition 闪卡（支持按 #标签、颜色过滤及 Cloze 挖空；只读）',
  {
    path: z.string(),
    format: z.enum(['anki', 'obsidian']).default('anki'),
    tags: z.array(z.string()).optional(),
    colors: z.array(z.string()).optional(),
    cloze: z.boolean().default(false),
  },
  async ({ path, format, tags, colors, cloze }) => {
    const scPath = /\.annotations\.md$/i.test(path) ? path : sidecarPath(path)
    if (!existsSync(scPath)) return text({ cards: 0, content: '', note: '没有伴生批注文件' })
    const sc = parse(await readFile(scPath, 'utf-8'))
    const filtered = (tags && tags.length) || (colors && colors.length)
      ? filterAnnotations(sc.annotations, { tags, colors })
      : sc.annotations
    const rawPdfName = sc.meta?.pdfName || nodePath.basename(path).replace(/\.annotations\.md$/i, '.pdf')
    const docTitle = rawPdfName.replace(/\.[^.]+$/, '')
    const content = format === 'obsidian'
      ? toObsidianSr(filtered, { docTitle, fileName: rawPdfName })
      : toAnkiTsv(filtered, { docTitle, fileName: rawPdfName, cloze })
    return text(content)
  },
)

server.tool(
  'solopdf_verify_signatures',
  '校验 PDF 中的数字签名（PKCS#7 / CMS 签名域、签署人、签署时间、ByteRange 完整性与是否覆盖全文档；只读）',
  {
    path: z.string(),
    password: z.string().optional(),
  },
  async ({ path, password }) => {
    const argv = ['verify-signatures', path]
    if (password) argv.push('--password', password)
    const stdout = execFileSync(docBin(), argv).toString()
    const signatures = JSON.parse(stdout || '[]')
    return text({ count: signatures.length, signatures })
  },
)

server.tool(
  'solopdf_auto_rename',
  '基于 PDF 元数据与前几页标题/作者/年份/DOI 自动生成规范文件名建议（如 "2017 - Vaswani et al. - Attention Is All You Need.pdf"；只读）',
  {
    path: z.string(),
    template: z.string().default('{year} - {author} - {title}'),
    password: z.string().optional(),
  },
  async ({ path, template, password }) => {
    const doc = await open(path, password)
    const meta = extractCitation(await readCitationInput(doc, nodePath.basename(path)))
    await doc.destroy()
    const { filename: suggested } = suggestPdfFilename(meta, template)
    return text({
      file: nodePath.resolve(path),
      suggested,
      template,
      meta,
    })
  },
)

server.tool(
  'solopdf_detect_blank_pages',
  '检测 PDF 中的空白页或近乎纯白的扫描页（返回 1-based 空白页页码列表；只读）',
  {
    path: z.string(),
    threshold: z.number().min(0).max(0.2).default(0.005),
    password: z.string().optional(),
  },
  async ({ path, threshold, password }) => {
    const argv = ['detect-blank', path, '--threshold', String(threshold)]
    if (password) argv.push('--password', password)
    const stdout = execFileSync(docBin(), argv).toString()
    return text(JSON.parse(stdout || '{"blankPages":[]}'))
  },
)

server.tool(
  'solopdf_extract_math',
  '从 PDF 指定页或矩形选区识别数学公式并转换为 LaTeX（自动识别上下标空间排布、分式与希腊/数学符号；只读）',
  {
    path: z.string(),
    page: z.number().int().min(1).default(1),
    rect: z.object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
    }).optional(),
    block: z.boolean().default(false),
    password: z.string().optional(),
  },
  async ({ path, page, rect, block, password }) => {
    const doc = await open(path, password)
    const p = Math.min(page, doc.numPages)
    const pg = await doc.getPage(p)
    const vp = pg.getViewport({ scale: 1 })
    const tc = await pg.getTextContent()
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
    return text({ page: p, ...res })
  },
)

server.tool(
  'solopdf_export_bib',
  '批量导出 BibTeX 文献库（只读）：扫描文件夹或多个 PDF，自动提取每篇论文的 XMP/Info 与首页元数据并生成自动去重 citeKey 的 .bib 文本',
  {
    paths: z.array(z.string()).min(1).describe('PDF 文件或文件夹路径列表'),
  },
  async ({ paths }) => {
    const pdfs = []
    for (const p of paths) {
      if (!existsSync(p)) continue
      const st = statSync(p)
      if (st.isDirectory()) {
        const entries = await readdir(p, { withFileTypes: true })
        for (const e of entries) {
          if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(nodePath.join(p, e.name))
        }
      } else if (/\.pdf$/i.test(p)) {
        pdfs.push(p)
      }
    }
    const items = []
    for (const f of pdfs) {
      try {
        const doc = await open(f)
        try {
          const meta = extractCitation(await readCitationInput(doc, nodePath.basename(f), 2))
          items.push({ file: nodePath.resolve(f), meta })
        } finally {
          await doc.destroy()
        }
      } catch {
        /* skip encrypted or unreadable PDF */
      }
    }
    const { bib, keys } = exportBibtexLibrary(items.map((x) => ({ meta: x.meta })))
    return text({ count: items.length, keys, bib })
  },
)

server.tool(
  'solopdf_retrieve_multi',
  '跨多篇 PDF 本地 BM25 检索（只读，不调外部模型）：对文件夹或多个 PDF 建立联合索引并返回按单篇上限去重后的最相关原文片段与 [CiteKey, p.N]',
  {
    paths: z.array(z.string()).min(1).describe('PDF 文件或文件夹路径列表'),
    query: z.string().min(1).describe('检索问题或关键词'),
    k: z.number().int().min(1).max(30).default(10),
    maxPerDoc: z.number().int().min(1).max(10).default(3),
  },
  async ({ paths, query, k, maxPerDoc }) => {
    const pdfs = []
    for (const p of paths) {
      if (!existsSync(p)) continue
      const st = statSync(p)
      if (st.isDirectory()) {
        for (const e of await readdir(p, { withFileTypes: true })) {
          if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(nodePath.join(p, e.name))
        }
      } else if (/\.pdf$/i.test(p)) pdfs.push(p)
    }
    const docs = []
    for (const f of pdfs) {
      try {
        const doc = await open(f)
        try {
          const meta = extractCitation(await readCitationInput(doc, nodePath.basename(f), 2))
          const pages = []
          const maxP = Math.min(doc.numPages, 80)
          for (let p = 1; p <= maxP; p++) {
            const pg = await doc.getPage(p)
            const tc = await pg.getTextContent()
            pages.push({ page: p, text: textFromItems(tc.items) })
          }
          docs.push({ docId: nodePath.resolve(f), label: citeKey(meta), title: meta.title || nodePath.basename(f), pages })
        } finally { await doc.destroy() }
      } catch { /* skip unreadable */ }
    }
    const hits = retrieveMultiDoc(docs, query, { k, maxPerDoc })
    return text({ query, docCount: docs.length, hits })
  },
)

server.tool(
  'solopdf_compare_matrix',
  '离线多论文对比矩阵生成（只读）：提取多篇 PDF 元数据及同目录 .annotations.md 精读笔记，生成带 solopdf:// 深链的 Markdown 对比表格',
  {
    paths: z.array(z.string()).min(1).describe('PDF 文件或文件夹路径列表'),
    locale: z.enum(['zh', 'en']).default('zh'),
  },
  async ({ paths, locale }) => {
    const pdfs = []
    for (const p of paths) {
      if (!existsSync(p)) continue
      const st = statSync(p)
      if (st.isDirectory()) {
        for (const e of await readdir(p, { withFileTypes: true })) {
          if (e.isFile() && /\.pdf$/i.test(e.name)) pdfs.push(nodePath.join(p, e.name))
        }
      } else if (/\.pdf$/i.test(p)) pdfs.push(p)
    }
    const papers = []
    for (const f of pdfs) {
      try {
        const doc = await open(f)
        let meta
        try { meta = extractCitation(await readCitationInput(doc, nodePath.basename(f), 2)) }
        finally { await doc.destroy() }
        const scPath = f.replace(/\.pdf$/i, '.annotations.md')
        let annotations
        if (existsSync(scPath)) {
          try { annotations = parse(await readFile(scPath, 'utf8')).annotations } catch { /* ignore */ }
        }
        papers.push({
          citeKey: citeKey(meta),
          title: meta.title || nodePath.basename(f),
          authors: meta.authors?.length ? formatAuthorsShort(meta.authors) : undefined,
          year: meta.year,
          venue: meta.journal || (meta.arxiv ? `arXiv:${meta.arxiv}` : meta.publisher),
          doi: meta.doi,
          path: nodePath.resolve(f),
          annotations,
        })
      } catch { /* skip */ }
    }
    return text({ count: papers.length, markdown: buildComparisonMatrix(papers, { locale }) })
  },
)

server.tool(
  'solopdf_export_digest',
  '跨文档 #标签 专题综述生成（只读）：聚合文件夹或多个 PDF 的 .annotations.md 伴生批注，按 #标签 或文档分组生成带目录与原文深链的 Markdown 文献综述',
  {
    paths: z.array(z.string()).min(1).describe('PDF 文件、.annotations.md 文件或文件夹路径列表'),
    groupBy: z.enum(['tag', 'document']).default('tag'),
    filterTags: z.array(z.string()).optional(),
    title: z.string().optional(),
  },
  async ({ paths, groupBy, filterTags, title }) => {
    const sidecars = []
    for (const t of paths) {
      if (!existsSync(t)) continue
      const st = statSync(t)
      if (st.isDirectory()) {
        const entries = await readdir(t, { withFileTypes: true })
        for (const e of entries) {
          if (e.isFile() && /\.annotations\.md$/i.test(e.name)) {
            sidecars.push(nodePath.join(t, e.name))
          }
        }
      } else if (/\.annotations\.md$/i.test(t)) {
        sidecars.push(t)
      } else {
        const sc = sidecarPath(t)
        if (existsSync(sc)) sidecars.push(sc)
      }
    }
    const docs = []
    for (const scFile of sidecars) {
      const parsed = parse(await readFile(scFile, 'utf-8'))
      if (!parsed.annotations.length) continue
      const rawName = parsed.meta?.pdfName || nodePath.basename(scFile).replace(/\.annotations\.md$/i, '.pdf')
      const docTitle = rawName.replace(/\.[^.]+$/, '')
      const pdfCandidate = scFile.replace(/\.annotations\.md$/i, '.pdf')
      docs.push({
        docTitle,
        filePath: existsSync(pdfCandidate) ? nodePath.resolve(pdfCandidate) : rawName,
        annotations: parsed.annotations,
      })
    }
    return text(buildTopicDigest(docs, { groupBy, tags: filterTags, title }))
  },
)

server.tool(
  'solopdf_visual_diff',
  '像素级视觉页面对比（只读）：将两份 PDF 的指定页渲染并逐像素比对，返回差异像素数、差异百分比与 16×16 连通区域变动热点框（适用于扫描件、CAD 图纸、公章与微调排版比对）',
  {
    a: z.string().describe('旧版本 PDF 路径'),
    b: z.string().describe('新版本 PDF 路径'),
    pageA: z.number().int().min(1).default(1),
    pageB: z.number().int().min(1).optional(),
    dpi: z.number().int().min(36).max(300).default(120),
    threshold: z.number().int().min(1).max(255).default(28),
    password: z.string().optional(),
    passwordB: z.string().optional(),
  },
  async ({ a, b, pageA, pageB, dpi, threshold, password, passwordB }) => {
    const { createCanvas } = await canvasBackend()
    const docA = await open(a, password)
    const docB = await open(b, passwordB ?? password)
    const pgA = await docA.getPage(Math.min(pageA, docA.numPages))
    const pgB = await docB.getPage(Math.min(pageB ?? pageA, docB.numPages))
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
    const res = computeVisualDiff(imgA.data, w, h, imgB.data, w, h, { threshold })
    await docA.destroy()
    await docB.destroy()
    return text({
      pageA,
      pageB: pageB ?? pageA,
      width: res.width,
      height: res.height,
      diffPixels: res.diffPixels,
      totalPixels: res.totalPixels,
      diffRatio: +res.diffRatio.toFixed(6),
      hotspots: res.hotspots,
    })
  },
)

if (ALLOW_WRITE) {
  server.tool(
    'solopdf_extract_attachment',
    '把 PDF 的嵌入附件写到目录（需 --allow-write）。id 取自 solopdf_attachments；省略 id = 全部导出。文件名经过清洗（去目录、去保留字符、重名加序号），只写文件，从不执行',
    { path: z.string(), outDir: z.string(), id: z.string().optional(), password: z.string().optional() },
    async ({ path, outDir, id, password }) => {
      const doc = await open(path, password)
      const all = await collectAttachments(doc)
      await doc.destroy()
      const picked = id ? all.filter((a) => a.info.id === id) : all
      if (!picked.length) throw new Error(id ? `没有这个附件: ${id}` : '该 PDF 没有附件')
      await mkdir(outDir, { recursive: true })
      const names = uniqueNames(picked.map((a) => a.info.name))
      const written = []
      for (let i = 0; i < picked.length; i++) {
        const dest = nodePath.join(outDir, names[i])
        await writeFile(dest, picked[i].content)
        written.push({ id: picked[i].info.id, path: nodePath.resolve(dest), size: picked[i].info.size })
      }
      return text({ written })
    },
  )

  server.tool(
    'solopdf_import_annotations',
    '把 PDF 内其他应用留下的注释导入伴生批注文件（需 --allow-write；PDF 本身不改；已导入的不会重复导入；dryRun=true 只预览）',
    { path: z.string(), dryRun: z.boolean().default(false), password: z.string().optional() },
    async ({ path, dryRun, password }) => {
      const { pdf, unsupported, sc, text: before, parsed, existing, annotations } = await planImport(path, password)
      const meta = parsed?.meta.pdfName ? parsed.meta : { version: 1, pdfName: path.split('/').pop() }
      const written = !dryRun && annotations.length > 0
      if (written) await writeFile(sc, spliceImports(before, annotations, path, meta), 'utf-8')
      return text({ sidecar: sc, dryRun, written, ...importSummary(pdf, annotations, existing, unsupported) })
    },
  )

  server.tool(
    'solopdf_add_annotation',
    '向 PDF 的伴生批注文件追加一条批注（需 --allow-write 启动）',
    {
      path: z.string(),
      page: z.number().int().min(1),
      note: z.string(),
      excerpt: z.string().default(''),
    },
    async ({ path, page, note, excerpt }) => {
      const sc = sidecarPath(path)
      const existing = existsSync(sc) ? await readFile(sc, 'utf-8') : ''
      const name = path.split('/').pop()
      const a = {
        id: genId(),
        anchor: { page, quads: [], pre: '', post: '', text: excerpt || undefined },
        excerpt,
        note,
        color: 'yellow',
        createdAt: new Date().toISOString(),
      }
      const updated = upsertAnnotation(existing, a, path, { version: 1, pdfName: name })
      await writeFile(sc, updated, 'utf-8')
      return text({ written: sc, id: a.id })
    },
  )

  server.tool(
    'solopdf_export_annotated_pdf',
    '把伴生批注写成标准 PDF 注释，导出一份副本（原文件不动；需 --allow-write）',
    { path: z.string(), out: z.string(), author: z.string().default('SoloPDF') },
    async ({ path, out, author }) => {
      const sc = sidecarPath(path)
      if (!existsSync(sc)) throw new Error(`没有伴生批注文件: ${sc}`)
      const specs = []
      for (const a of parse(await readFile(sc, 'utf-8')).annotations) {
        // drawn marks (ink / shapes / text boxes) carry their geometry along
        const spec = exportSpec(a, { author })
        if (spec) specs.push(spec)
      }
      if (!specs.length) throw new Error('没有可导出的标注')
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-mcp-'))
      try {
        const json = nodePath.join(tmp, 'annots.json')
        await writeFile(json, JSON.stringify(specs))
        execFileSync(docBin(), ['annotate', path, out, json])
        return text({ written: out, annotations: specs.length })
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )

  server.tool(
    'solopdf_pages',
    '页面操作：保留/重排指定页并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      keep: z.string().describe('页码列表，如 "1,3-5"'),
      rotate: z.number().int().optional(),
      password: z.string().optional(),
    },
    async ({ path, out, keep, rotate, password }) => {
      const argv = ['pages', path, out, '--keep', keep]
      if (rotate) argv.push('--rotate', String(rotate))
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: out })
    },
  )

  server.tool(
    'solopdf_merge',
    '合并多个 PDF 为一个新文件（需 --allow-write）',
    { out: z.string(), inputs: z.array(z.string()).min(2) },
    async ({ out, inputs }) => {
      execFileSync(docBin(), ['merge', out, ...inputs])
      return text({ written: out, merged: inputs.length })
    },
  )

  server.tool(
    'solopdf_watermark',
    '为 PDF 添加文字水印（支持中文/CJK、平铺 tile、旋转、置底）或 PNG 图片水印并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      text: z.string().optional(),
      image: z.string().optional(),
      position: z.string().default('tile'),
      opacity: z.number().min(0.02).max(1).default(0.22),
      rotate: z.number().default(45),
      fontSize: z.number().default(42),
      under: z.boolean().default(false),
      pages: z.string().optional(),
      password: z.string().optional(),
    },
    async ({ path, out, text: wmText, image, position, opacity, rotate, fontSize, under, pages, password }) => {
      const argv = [
        'watermark', path, out,
        '--pos', position,
        '--opacity', String(opacity),
        '--rotate', String(rotate),
        '--font-size', String(fontSize),
        '--under', under ? '1' : '0',
      ]
      if (wmText) argv.push('--text', wmText)
      if (image) argv.push('--image', image)
      if (pages) argv.push('--pages', pages)
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: out })
    },
  )

  server.tool(
    'solopdf_page_numbers',
    '为 PDF 添加页码或 Bates 编号（支持 {n}、{n}/{total}、DOC-{n:06} 及奇偶页外侧对齐）并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      format: z.string().default('{n} / {total}'),
      position: z.string().default('bottom-center'),
      start: z.number().int().min(1).default(1),
      from: z.number().int().min(1).default(1),
      to: z.number().int().min(0).default(0),
      fontSize: z.number().default(10),
      margin: z.number().default(28),
      password: z.string().optional(),
    },
    async ({ path, out, format, position, start, from, to, fontSize, margin, password }) => {
      const argv = [
        'page-numbers', path, out,
        '--format', format,
        '--pos', position,
        '--start', String(start),
        '--from', String(from),
        '--to', String(to),
        '--font-size', String(fontSize),
        '--margin', String(margin),
      ]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: out })
    },
  )

  server.tool(
    'solopdf_crop',
    '永久裁切 PDF 页面边距（同时更新 /CropBox 与 /MediaBox）并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      margins: z.string().describe('上,右,下,左（单位 pt，如 "20,15,20,15"）或单个统一数值'),
      pages: z.string().optional(),
      password: z.string().optional(),
    },
    async ({ path, out, margins, pages, password }) => {
      const argv = ['crop', path, out, '--margins', margins]
      if (pages) argv.push('--pages', pages)
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: out })
    },
  )

  server.tool(
    'solopdf_extract_images',
    '从 PDF 无损提取内嵌原始图片（JPEG 直出 / PNG 含透明通道）到指定目录（需 --allow-write）',
    {
      path: z.string(),
      outDir: z.string(),
      minDim: z.number().int().min(1).default(32),
      password: z.string().optional(),
    },
    async ({ path, outDir, minDim, password }) => {
      const argv = ['extract-images', path, outDir, '--min-dim', String(minDim)]
      if (password) argv.push('--password', password)
      const stdout = execFileSync(docBin(), argv).toString()
      return text(JSON.parse(stdout))
    },
  )

  server.tool(
    'solopdf_sanitize',
    '清理 PDF 隐私元数据（/Info、XMP）、JavaScript 脚本、注释、内嵌附件或表单并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      annotations: z.boolean().default(false),
      attachments: z.boolean().default(false),
      forms: z.boolean().default(false),
      password: z.string().optional(),
    },
    async ({ path, out, annotations, attachments, forms, password }) => {
      const argv = [
        'sanitize', path, out,
        '--annots', annotations ? '1' : '0',
        '--attachments', attachments ? '1' : '0',
        '--forms', forms ? '1' : '0',
      ]
      if (password) argv.push('--password', password)
      const stdout = execFileSync(docBin(), argv).toString()
      return text({ written: out, report: JSON.parse(stdout) })
    },
  )

  server.tool(
    'solopdf_flatten',
    '将 PDF 中的注释、签名与表单外观固化到页面内容流中，移除可编辑控件并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      password: z.string().optional(),
    },
    async ({ path, out, password }) => {
      const argv = ['flatten', path, out]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: out })
    },
  )

  server.tool(
    'solopdf_redact',
    '密文涂黑真脱敏：指定 PDF 物理坐标矩形列表，从底层内容流剔除区域内文字、绘制黑框并清理元数据（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      rects: z.array(
        z.object({
          page: z.number().int().min(1),
          rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        }),
      ).min(1),
      password: z.string().optional(),
    },
    async ({ path, out, rects, password }) => {
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-redact-'))
      try {
        const json = nodePath.join(tmp, 'rects.json')
        await writeFile(json, JSON.stringify(rects))
        const argv = ['redact', path, out, json]
        if (password) argv.push('--password', password)
        execFileSync(docBin(), argv)
        return text({ written: out, redactedRects: rects.length })
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )

  server.tool(
    'solopdf_split_by_bookmarks',
    '按 PDF 目录书签章节自动拆分为多个独立 PDF 文件（需 --allow-write）',
    {
      path: z.string(),
      outDir: z.string(),
      maxDepth: z.number().int().min(0).max(2).default(0),
      password: z.string().optional(),
    },
    async ({ path, outDir, maxDepth, password }) => {
      const doc = await open(path, password)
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
      if (!chapters.length) throw new Error('该 PDF 没有可用的目录书签')
      await mkdir(outDir, { recursive: true })
      const argv = ['split', path, outDir, '--ranges', chapters.map((c) => c.rangeSpec).join(',')]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ outDir, chapters })
    },
  )

  server.tool(
    'solopdf_redact_by_text',
    '按敏感词或隐私预设（phone/email/idcard/bankcard/ipv4）在 PDF 中定位坐标并执行真脱敏涂黑（需 --allow-write）',
    {
      path: z.string(),
      out: z.string(),
      terms: z.array(z.string()).default([]),
      presets: z.array(z.enum(['phone', 'email', 'idcard', 'bankcard', 'ipv4'])).default(['phone', 'email', 'idcard']),
      regex: z.string().optional(),
      password: z.string().optional(),
    },
    async ({ path, out, terms, presets, regex, password }) => {
      const doc = await open(path, password)
      const pages = []
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p)
        const vp = page.getViewport({ scale: 1 })
        const tc = await page.getTextContent()
        const lines = itemsToLinesMcp(tc.items, vp.width, vp.height)
        pages.push({
          page: p,
          width: vp.width,
          height: vp.height,
          spans: lines.map((l) => ({ text: l.t, x: l.x, y: l.y, w: l.w, h: l.h })),
        })
      }
      await doc.destroy()
      const matches = findRedactionRects(pages, { terms, presets, regex })
      if (!matches.length) return text({ count: 0, written: null })
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-redact-'))
      try {
        const json = nodePath.join(tmp, 'rects.json')
        await writeFile(json, JSON.stringify(matches.map((m) => ({ page: m.page, rect: m.rect, color: [0, 0, 0], label: '' }))))
        const argv = ['redact', path, out, json]
        if (password) argv.push('--password', password)
        execFileSync(docBin(), argv)
        return text({ written: out, count: matches.length, matches })
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )

  server.tool(
    'solopdf_write_outlines',
    '将目录书签树写入 PDF 副本（支持直接传入 outlines 数组或开启 auto 自动识别生成；需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      outlines: z.array(z.any()).optional(),
      auto: z.boolean().default(false),
      mode: z.enum(['auto', 'fontsize', 'regex']).default('auto'),
      customRegex: z.string().optional(),
      password: z.string().optional(),
    },
    async ({ path, outputPath, outlines, auto, mode, customRegex, password }) => {
      checkWrite()
      const tree = outlines && outlines.length
        ? outlines
        : (auto || !outlines ? await detectOutlinesMcp(path, password, mode, customRegex) : [])
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-outlines-'))
      try {
        const json = nodePath.join(tmp, 'outlines.json')
        await writeFile(json, JSON.stringify(tree, null, 2), 'utf-8')
        const argv = ['set-outlines', path, outputPath, json]
        if (password) argv.push('--password', password)
        execFileSync(docBin(), argv)
        return text({ written: outputPath, count: tree.length, outlines: tree })
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )

  server.tool(
    'solopdf_nup',
    '多合一拼版（2合1 / 4合1 / 6合1 / 9合1）：通过 Form XObject 矢量无损缩放排版并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      cols: z.number().int().min(1).max(6).default(2),
      rows: z.number().int().min(1).max(6).default(2),
      landscape: z.boolean().optional(),
      margin: z.number().min(0).default(18),
      gap: z.number().min(0).default(12),
      border: z.boolean().default(false),
      password: z.string().optional(),
    },
    async ({ path, outputPath, cols, rows, landscape, margin, gap, border, password }) => {
      checkWrite()
      const argv = [
        'nup', path, outputPath,
        '--cols', String(cols),
        '--rows', String(rows),
        '--margin', String(margin),
        '--gap', String(gap),
        '--border', border ? '1' : '0',
      ]
      if (landscape !== undefined) argv.push('--landscape', landscape ? '1' : '0')
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, cols, rows })
    },
  )

  server.tool(
    'solopdf_booklet',
    '骑马钉小册子折页拼版（自动补齐 4 的倍数页、正反面左右页序配对）并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      border: z.boolean().default(false),
      password: z.string().optional(),
    },
    async ({ path, outputPath, border, password }) => {
      checkWrite()
      const argv = ['booklet', path, outputPath, '--border', border ? '1' : '0']
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath })
    },
  )

  server.tool(
    'solopdf_grayscale',
    '文档灰度化与扫描底色漂白（支持内容流色彩操作符转灰度与扫描件底色去灰提亮）并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      whiten: z.boolean().default(false),
      password: z.string().optional(),
    },
    async ({ path, outputPath, whiten, password }) => {
      checkWrite()
      const argv = ['grayscale', path, outputPath, '--whiten', whiten ? '1' : '0']
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, whiten })
    },
  )

  server.tool(
    'solopdf_resize_pages',
    '统一页面尺寸（支持 A4 / A3 / Letter / Legal 或自定义宽高 pt，自动居中缩放原页内容）并另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      size: z.enum(['A4', 'A3', 'Letter', 'Legal']).optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      password: z.string().optional(),
    },
    async ({ path, outputPath, size, width, height, password }) => {
      checkWrite()
      const argv = ['resize', path, outputPath]
      if (size) argv.push('--size', size)
      if (width) argv.push('--width', String(width))
      if (height) argv.push('--height', String(height))
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, size: size ?? null, width: width ?? null, height: height ?? null })
    },
  )

  server.tool(
    'solopdf_cert_sign',
    '使用数字证书对 PDF 进行加密签名（支持外部 .p12/.pfx 证书或内置自签名 X.509 证书，写入真实 /ByteRange 与 /Contents 摘要及可视化印章外观；需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      signerName: z.string(),
      reason: z.string().optional(),
      location: z.string().optional(),
      page: z.number().int().min(1).optional(),
      rect: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      p12Path: z.string().optional(),
      passphrase: z.string().optional(),
      password: z.string().optional(),
    },
    async ({ path, outputPath, signerName, reason, location, page, rect, p12Path, passphrase, password }) => {
      checkWrite()
      const argv = ['cert-sign', path, outputPath, '--signer', signerName]
      if (reason) argv.push('--reason', reason)
      if (location) argv.push('--location', location)
      if (page) argv.push('--page', String(page))
      if (rect) argv.push('--rect', rect.join(','))
      if (p12Path) argv.push('--p12', p12Path)
      if (passphrase) argv.push('--pass', passphrase)
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, signerName })
    },
  )

  server.tool(
    'solopdf_split_2up',
    '双页扫描件中缝切分（De-nup）：将左右或上下合扫的双联页拆分为独立单页，支持跳过单页封面（onlyWide）、古籍日漫从右到左页序（rtl）与中缝重叠留白（overlap pt）（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      direction: z.enum(['vertical', 'horizontal']).default('vertical'),
      onlyWide: z.boolean().default(true),
      rtl: z.boolean().default(false),
      overlap: z.number().default(0),
      password: z.string().optional(),
    },
    async ({ path, outputPath, direction, onlyWide, rtl, overlap, password }) => {
      checkWrite()
      const argv = [
        'split-2up', path, outputPath,
        '--direction', direction,
        '--only-wide', onlyWide ? '1' : '0',
        '--rtl', rtl ? '1' : '0',
        '--overlap', String(overlap),
      ]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, direction, onlyWide, rtl, overlap })
    },
  )

  server.tool(
    'solopdf_single_page',
    '多页拼接为单张连续长页（PDF to Single Large Page）：保持全部矢量文字与图形不栅格化，可配置页间距与分割线（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      gap: z.number().min(0).default(12),
      border: z.boolean().default(true),
      password: z.string().optional(),
    },
    async ({ path, outputPath, gap, border, password }) => {
      checkWrite()
      const argv = ['single-page', path, outputPath, '--gap', String(gap), '--border', border ? '1' : '0']
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, gap, border })
    },
  )

  server.tool(
    'solopdf_remove_blank_pages',
    '自动检测并移除 PDF 中的空白页或近似纯白扫描页，另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      threshold: z.number().min(0).max(0.2).default(0.005),
      password: z.string().optional(),
    },
    async ({ path, outputPath, threshold, password }) => {
      checkWrite()
      const argv = ['remove-blank', path, outputPath, '--threshold', String(threshold)]
      if (password) argv.push('--password', password)
      const stdout = execFileSync(docBin(), argv).toString()
      return text({ written: outputPath, ...JSON.parse(stdout || '{}') })
    },
  )

  server.tool(
    'solopdf_overlay',
    'PDF 矢量信纸/底图叠印（Overlay PDF）：将另一份 PDF 作为背景底图（under=true）或前景套印（under=false）矢量叠加到当前文档各页（需 --allow-write）',
    {
      path: z.string(),
      overlayPath: z.string(),
      outputPath: z.string(),
      under: z.boolean().default(true),
      repeat: z.boolean().default(true),
      password: z.string().optional(),
    },
    async ({ path, overlayPath, outputPath, under, repeat, password }) => {
      checkWrite()
      const argv = [
        'overlay', path, outputPath, overlayPath,
        '--under', under ? '1' : '0',
        '--repeat', repeat ? '1' : '0',
      ]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, overlayPath, under, repeat })
    },
  )

  server.tool(
    'solopdf_add_attachments',
    '向 PDF 嵌入一个或多个文档级附件（写入 /Names -> /EmbeddedFiles），另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      files: z.array(z.string()).min(1),
      password: z.string().optional(),
    },
    async ({ path, outputPath, files, password }) => {
      checkWrite()
      const argv = ['attachments-add', path, outputPath, ...files]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, added: files.length })
    },
  )

  server.tool(
    'solopdf_remove_attachments',
    '从 PDF 中剥离指定名称或全部文档级嵌入附件，另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      names: z.array(z.string()).default([]),
      password: z.string().optional(),
    },
    async ({ path, outputPath, names, password }) => {
      checkWrite()
      const argv = ['attachments-remove', path, outputPath]
      if (names.length > 0) argv.push('--names', names.join(','))
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, removedNames: names.length ? names : 'all' })
    },
  )

  server.tool(
    'solopdf_pipeline',
    '多步自动化 PDF 流水线（Pipeline）：在内存中顺序串联执行多个 PDF 处理步骤（如 remove_blank -> split_2up -> grayscale -> page_numbers -> compress），一次输出最终 PDF（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      steps: z.array(z.record(z.string(), z.any())).min(1),
      password: z.string().optional(),
    },
    async ({ path, outputPath, steps, password }) => {
      checkWrite()
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-pipe-'))
      try {
        const specPath = nodePath.join(tmp, 'steps.json')
        await writeFile(specPath, JSON.stringify(steps), 'utf-8')
        const argv = ['pipeline', path, outputPath, specPath]
        if (password) argv.push('--password', password)
        execFileSync(docBin(), argv)
        return text({ written: outputPath, stepsCount: steps.length })
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )

  server.tool(
    'solopdf_deskew',
    '扫描件自动纠偏与黑边清理（Auto-Deskew）：通过水平投影方差最大化自动检测每页扫描图像的倾斜角并双线性插值旋转扶正，同时去除四周扫描黑框，另存为新文件（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      maxAngle: z.number().min(2).max(25).default(12),
      cleanBorders: z.boolean().default(true),
      password: z.string().optional(),
    },
    async ({ path, outputPath, maxAngle, cleanBorders, password }) => {
      checkWrite()
      const argv = [
        'deskew', path, outputPath,
        '--max-angle', String(maxAngle),
        '--clean-borders', cleanBorders ? '0.02' : '0',
      ]
      if (password) argv.push('--password', password)
      const stdout = execFileSync(docBin(), argv).toString()
      return text(JSON.parse(stdout || JSON.stringify({ path: outputPath, angles: [] })))
    },
  )

  server.tool(
    'solopdf_binarize',
    '扫描件自适应黑白二值化（Sauvola Adaptive Binarization）：使用积分图加速的局部阈值算法消除手机拍照阴影与底色不均，输出锐利黑白 PDF（需 --allow-write）',
    {
      path: z.string(),
      outputPath: z.string(),
      window: z.number().int().min(3).max(60).default(31),
      k: z.number().min(0.02).max(0.6).default(0.2),
      cleanBorders: z.boolean().default(true),
      password: z.string().optional(),
    },
    async ({ path, outputPath, window, k, cleanBorders, password }) => {
      checkWrite()
      const argv = [
        'binarize', path, outputPath,
        '--window', String(window),
        '--k', String(k),
        '--clean-borders', cleanBorders ? '0.02' : '0',
      ]
      if (password) argv.push('--password', password)
      execFileSync(docBin(), argv)
      return text({ written: outputPath, window, k, cleanBorders })
    },
  )

  server.tool(
    'solopdf_batch_pipeline',
    '多文件批量自动化 PDF 流水线（Batch Pipeline）：对多个输入 PDF 批量执行同一套内存流水线步骤并输出到目标文件夹，原文件永不修改（需 --allow-write）',
    {
      paths: z.array(z.string()).min(1),
      outputDir: z.string(),
      steps: z.array(z.record(z.string(), z.any())).min(1),
      password: z.string().optional(),
    },
    async ({ paths, outputDir, steps, password }) => {
      checkWrite()
      const tmp = await mkdtemp(nodePath.join(os.tmpdir(), 'solopdf-bpipe-'))
      try {
        const specPath = nodePath.join(tmp, 'steps.json')
        await writeFile(specPath, JSON.stringify(steps), 'utf-8')
        const argv = ['batch-pipeline', outputDir, specPath, ...paths]
        if (password) argv.push('--password', password)
        const stdout = execFileSync(docBin(), argv).toString()
        return text(JSON.parse(stdout || JSON.stringify({ outputs: [] })))
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
    },
  )
}

const transport = new StdioServerTransport()
await server.connect(transport)
