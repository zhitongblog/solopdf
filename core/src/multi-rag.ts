/**
 * Cross-document local BM25 RAG & Paper Comparison Matrix.
 *
 * Pure logic — shared by the desktop/mobile app, CLI, and MCP server:
 *   1. retrieveMultiDoc(): unified BM25 across multiple papers with per-doc
 *      diversity cap so one long document doesn't drown out shorter ones.
 *   2. askMultiDocuments(): streams a synthesized answer citing `[CiteKey, p.N]`.
 *   3. parseMultiCitations(): parses `[CiteKey, p.N]` into clickable chips.
 *   4. buildComparisonMatrix(): offline Markdown literature comparison table
 *      synthesizing metadata + `.annotations.md` reading-card fields.
 */
import {
  buildIndex,
  chunkPages,
  retrieve,
  runChat,
  type AiError,
  type AiProvider,
  type ChatMessage,
  type Chunk,
  type PageText,
  type StreamTransport,
  type TaskHooks,
} from './ai.js'
import type { Annotation } from './types.js'

export interface MultiDocInput {
  /** stable identifier (file path or slug) */
  docId: string
  /** short citation label shown in prompts and `[label, p.N]` chips (e.g. citeKey) */
  label: string
  title?: string
  pages: readonly PageText[]
}

export interface MultiDocHit {
  docId: string
  label: string
  title?: string
  page: number
  score: number
  text: string
}

export interface MultiRetrieveOptions {
  /** total chunks to return across all documents (default 10) */
  k?: number
  /** max chunks from any single document (default 3) */
  maxPerDoc?: number
  /** chunk size in chars (default 1100) */
  maxChars?: number
}

/**
 * Retrieve top-k relevant passages across multiple documents using a single
 * unified BM25 index (so IDF reflects cross-paper term specificity), with a
 * per-document cap to guarantee multi-paper coverage.
 */
export function retrieveMultiDoc(
  docs: readonly MultiDocInput[],
  query: string,
  opts: MultiRetrieveOptions = {},
): MultiDocHit[] {
  const k = Math.max(1, opts.k ?? 10)
  const maxPerDoc = Math.max(1, opts.maxPerDoc ?? 3)
  const maxChars = opts.maxChars ?? 1100

  const allChunks: Chunk[] = []
  const owners: Array<{ docId: string; label: string; title?: string }> = []

  for (const doc of docs) {
    const chunks = chunkPages(doc.pages, { maxChars })
    for (const c of chunks) {
      allChunks.push({ id: allChunks.length, page: c.page, text: c.text })
      owners.push({ docId: doc.docId, label: doc.label, title: doc.title })
    }
  }
  if (!allChunks.length) return []

  const index = buildIndex(allChunks)
  // Over-fetch before applying per-doc diversity cap
  const raw = retrieve(index, query, Math.min(allChunks.length, k * 4))
  const perDoc = new Map<string, number>()
  const picked: MultiDocHit[] = []

  for (const item of raw) {
    const owner = owners[item.chunk.id]
    if (!owner) continue
    const count = perDoc.get(owner.docId) ?? 0
    if (count >= maxPerDoc) continue
    perDoc.set(owner.docId, count + 1)
    picked.push({
      docId: owner.docId,
      label: owner.label,
      title: owner.title,
      page: item.chunk.page,
      score: item.score,
      text: item.chunk.text,
    })
    if (picked.length >= k) break
  }
  return picked
}

export function buildMultiAskMessages(
  question: string,
  hits: readonly MultiDocHit[],
  language = 'English',
): ChatMessage[] {
  const excerpts = hits
    .map((h) => `[${h.label}, p.${h.page}]${h.title ? ` (${h.title})` : ''}\n${h.text}`)
    .join('\n\n---\n\n')
  return [
    {
      role: 'system',
      content:
        `You are a precise research assistant answering questions across multiple PDF documents. ` +
        `Answer in ${language}. Ground every claim in the provided excerpts and cite sources strictly as [CiteKey, p.N] ` +
        `(for example: [Smith2024, p.5]). Compare and contrast papers when relevant. ` +
        `If the excerpts do not contain enough evidence, say so clearly.`,
    },
    {
      role: 'user',
      content: `Excerpts from selected papers:\n\n${excerpts}\n\nQuestion: ${question}`,
    },
  ]
}

export interface MultiAskResult {
  text?: string
  error?: AiError
  hits: MultiDocHit[]
}

export async function askMultiDocuments(
  provider: AiProvider,
  docs: readonly MultiDocInput[],
  question: string,
  language: string,
  send: StreamTransport,
  hooks: TaskHooks & MultiRetrieveOptions = {},
): Promise<MultiAskResult> {
  const hits = retrieveMultiDoc(docs, question, hooks)
  if (!hits.length) {
    return { error: { code: 'empty', message: 'selected documents have no searchable text' }, hits: [] }
  }
  const messages = buildMultiAskMessages(question, hits, language)
  const r = await runChat(provider, messages, send, hooks)
  return { ...r, hits }
}

export type MultiCiteSegment =
  | { type: 'text'; text: string }
  | { type: 'cite'; label: string; page: number; raw: string }

/**
 * Parse `[CiteKey, p.12]` or `[CiteKey p.12]` citations in a multi-doc AI
 * answer into clickable segments matched against known document labels.
 */
export function parseMultiCitations(
  text: string,
  validLabels?: ReadonlySet<string>,
): MultiCiteSegment[] {
  const re = /\[([^\[\],\n]{1,60}?)(?:,\s*|\s+)p\.?\s*(\d+)\]/gi
  const out: MultiCiteSegment[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0
    const label = m[1].trim()
    const page = parseInt(m[2], 10)
    if (!Number.isFinite(page) || page < 1) continue
    if (validLabels && !validLabels.has(label)) continue
    if (idx > last) out.push({ type: 'text', text: text.slice(last, idx) })
    out.push({ type: 'cite', label, page, raw: m[0] })
    last = idx + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

// ── Paper Comparison Matrix (Offline Markdown) ──────────────────────────

export interface MatrixPaperInput {
  citeKey: string
  title: string
  authors?: string
  year?: number
  venue?: string
  doi?: string
  path?: string
  annotations?: readonly Annotation[]
}

function escapeCell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()
}

function extractFieldFromNotes(
  annotations: readonly Annotation[] | undefined,
  patterns: RegExp[],
): string {
  if (!annotations?.length) return ''
  const hits: string[] = []
  for (const a of annotations) {
    const body = `${a.note || ''}\n${a.excerpt || ''}`
    for (const line of body.split(/\r?\n/)) {
      const clean = line.replace(/^[\s\-*#]+/, '').trim()
      for (const re of patterns) {
        const m = clean.match(re)
        if (m && m[1]?.trim()) {
          hits.push(m[1].trim())
          break
        }
      }
    }
  }
  return hits.slice(0, 2).join('; ').slice(0, 180)
}

function fallbackHighlights(annotations: readonly Annotation[] | undefined): string {
  if (!annotations?.length) return '—'
  const parts = annotations
    .map((a) => (a.note?.trim() || a.excerpt?.trim() || '').replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, 2)
  if (!parts.length) return '—'
  const joined = parts.join(' / ')
  return joined.length > 160 ? joined.slice(0, 157) + '…' : joined
}

/**
 * Build a clean Markdown Literature Comparison Matrix from selected papers
 * and their companion `.annotations.md` notes (zero network required).
 */
export function buildComparisonMatrix(
  papers: readonly MatrixPaperInput[],
  opts: { title?: string; locale?: 'zh' | 'en' } = {},
): string {
  const zh = (opts.locale ?? 'zh') === 'zh'
  const heading = opts.title || (zh ? '文献对比矩阵' : 'Literature Comparison Matrix')
  const cols = zh
    ? ['论文', '年份 / 期刊', '研究问题', '核心方法', '实验结论', '局限与启发']
    : ['Paper', 'Year / Venue', 'Research Question', 'Method', 'Key Findings', 'Limitations / Notes']

  const lines: string[] = [
    `# ${heading}`,
    '',
    `> ${zh ? `共对比 ${papers.length} 篇文献 · 由 SoloPDF 生成` : `${papers.length} papers compared · Generated by SoloPDF`}`,
    '',
    `| ${cols.join(' | ')} |`,
    `| ${cols.map(() => '---').join(' | ')} |`,
  ]

  const rqPats = [/(?:研究问题|问题|research question|problem|motivation)[：:]\s*(.+)/i]
  const methodPats = [/(?:核心方法|方法|method|approach|architecture)[：:]\s*(.+)/i]
  const findingPats = [/(?:实验结论|结论|结果|findings?|results?|conclusion)[：:]\s*(.+)/i]
  const limitPats = [/(?:局限|启发|limitations?|future work|takeaway)[：:]\s*(.+)/i]

  for (const p of papers) {
    const link = p.path
      ? `[${escapeCell(p.title)}](solopdf://open?file=${encodeURIComponent(p.path)}&page=1)`
      : escapeCell(p.title)
    const paperCol = `**${escapeCell(p.citeKey)}**<br>${link}${p.authors ? `<br>*${escapeCell(p.authors)}*` : ''}`
    const venueCol = escapeCell([p.year ? String(p.year) : '', p.venue || ''].filter(Boolean).join(' · ') || '—')
    const rq = escapeCell(extractFieldFromNotes(p.annotations, rqPats) || '—')
    const method = escapeCell(extractFieldFromNotes(p.annotations, methodPats) || '—')
    const finding = escapeCell(extractFieldFromNotes(p.annotations, findingPats) || fallbackHighlights(p.annotations))
    const limit = escapeCell(extractFieldFromNotes(p.annotations, limitPats) || '—')
    lines.push(`| ${paperCol} | ${venueCol} | ${rq} | ${method} | ${finding} | ${limit} |`)
  }

  lines.push('')
  return lines.join('\n')
}
