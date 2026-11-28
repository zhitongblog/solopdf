/**
 * Incremental full-text search: page by page, yielding batches so the UI
 * stays responsive on 1000-page documents. CJK-safe (uses the same
 * normalized index as anchoring).
 */
import type { PdfViewerController } from './controller'
import { normalize } from '@solopdf/core'

export interface SearchHit {
  page: number
  /** char offset in normalized page text */
  at: number
  /** match length in normalized page text */
  len: number
  /** matched substring in normalized page text */
  matchText: string
  /** short preview with the hit in context */
  preview: string
}

export class SearchSession {
  private cancelled = false
  hits: SearchHit[] = []
  error = ''

  constructor(
    private ctrl: PdfViewerController,
    public query: string,
    public opts: { regex?: boolean } = {},
  ) {}

  cancel(): void {
    this.cancelled = true
  }

  /** run over all pages; onProgress fires per page batch */
  async run(onProgress: (hits: SearchHit[], donePages: number, total: number) => void): Promise<void> {
    let re: RegExp | null = null
    let q = ''
    if (this.opts.regex) {
      const raw = this.query.trim()
      if (!raw) return
      try {
        re = new RegExp(raw, 'gi')
      } catch (err) {
        this.error = (err as Error).message
        onProgress([], 0, 0)
        return
      }
    } else {
      q = normalize(this.query)
      if (!q) return
    }
    const total = this.ctrl.numPages
    for (let p = 1; p <= total; p++) {
      if (this.cancelled) return
      const idx = await this.ctrl.getPageIndex(p)
      if (re) {
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(idx.text)) !== null) {
          const at = m.index
          const len = m[0].length
          if (len === 0) {
            re.lastIndex++
            continue
          }
          const lo = Math.max(0, at - 16)
          const hi = Math.min(idx.text.length, at + len + 16)
          this.hits.push({
            page: p,
            at,
            len,
            matchText: m[0],
            preview:
              (lo > 0 ? '…' : '') + idx.text.slice(lo, at) + '「' + m[0] + '」' + idx.text.slice(at + len, hi) + (hi < idx.text.length ? '…' : ''),
          })
          if (this.hits.length >= 500) break
        }
      } else {
        let from = 0
        while (true) {
          const at = idx.text.indexOf(q, from)
          if (at < 0) break
          const lo = Math.max(0, at - 16)
          const hi = Math.min(idx.text.length, at + q.length + 16)
          const matchText = idx.text.slice(at, at + q.length)
          this.hits.push({
            page: p,
            at,
            len: q.length,
            matchText,
            preview:
              (lo > 0 ? '…' : '') + idx.text.slice(lo, at) + '「' + matchText + '」' + idx.text.slice(at + q.length, hi) + (hi < idx.text.length ? '…' : ''),
          })
          from = at + Math.max(1, q.length)
          if (this.hits.length >= 500) break // sanity cap, surfaced in UI
        }
      }
      // yield to UI every 5 pages
      if (p % 5 === 0) {
        onProgress(this.hits, p, total)
        await new Promise((r) => setTimeout(r, 0))
      }
      if (this.hits.length >= 500) break
    }
    onProgress(this.hits, total, total)
  }
}
