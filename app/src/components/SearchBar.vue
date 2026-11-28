<script setup lang="ts">
/**
 * In-document search.
 *   PDF: the controller's SearchSession (text layer, page by page).
 *   Chapter books (EPUB / MOBI / FB2): the chapter HTML's text, chapter by
 *   chapter; a hit jumps BookView to the chapter and marks the match there.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { store, controllers, annotManagers, labelOf, epubBooks, bookApis } from '../store'
import { SearchSession } from '../viewer/search'
import { t } from '../i18n'
import { jump as navJump } from '../nav'

const emit = defineEmits<{ close: []; toast: [msg: string] }>()
const input = ref<HTMLInputElement>()
const query = ref('')
const useRegex = ref(false)
const highlighting = ref(false)
/** page = PDF page, or 1-based chapter for books; nth = match index inside it */
const hits = ref<{ page: number; preview: string; nth?: number; at?: number; len?: number }[]>([])
const status = ref('')
const currentIdx = ref(-1)
let session: SearchSession | null = null
let bookRun = 0

const ctrl = computed(() => { void store.docTick; return store.activeTab ? controllers.get(store.activeTab.id) : undefined })
const book = computed(() => {
  void store.docTick
  const tab = store.activeTab
  return tab && !controllers.get(tab.id) ? epubBooks.get(tab.id) : undefined
})

const MAX_HITS = 500

/** chapter text exactly as BookView's DOM has it (matches are found there again) */
function chapterText(c: number): string {
  const b = book.value
  if (!b) return ''
  const doc = new DOMParser().parseFromString(`<body>${b.chapterHtml(c)}</body>`, 'text/html')
  return doc.body.textContent ?? ''
}

async function runBook(q: string): Promise<void> {
  const b = book.value
  if (!b) return
  const run = ++bookRun
  let re: RegExp | null = null
  if (useRegex.value) {
    try { re = new RegExp(q, 'gi') }
    catch (err) { status.value = t('se.regexErr', { msg: (err as Error).message }); return }
  }
  const needle = q.toLocaleLowerCase()
  const total = b.chapters.length
  const found: { page: number; preview: string; nth: number }[] = []
  for (let c = 1; c <= total && found.length < MAX_HITS; c++) {
    const text = chapterText(c)
    if (re) {
      re.lastIndex = 0
      let nth = 0
      let m: RegExpExecArray | null
      while ((m = re.exec(text)) !== null && found.length < MAX_HITS) {
        if (m[0].length === 0) { re.lastIndex++; continue }
        const at = m.index
        const pre = text.slice(Math.max(0, at - 24), at).replace(/\s+/g, ' ')
        const post = text.slice(at + m[0].length, at + m[0].length + 40).replace(/\s+/g, ' ')
        found.push({ page: c, nth, preview: `${pre}「${m[0]}」${post}` })
        nth++
      }
    } else {
      const hay = text.toLocaleLowerCase()
      let at = hay.indexOf(needle)
      let nth = 0
      while (at >= 0 && found.length < MAX_HITS) {
        const pre = text.slice(Math.max(0, at - 24), at).replace(/\s+/g, ' ')
        const post = text.slice(at + q.length, at + q.length + 40).replace(/\s+/g, ' ')
        found.push({ page: c, nth, preview: `${pre}${text.slice(at, at + q.length)}${post}` })
        nth++
        at = hay.indexOf(needle, at + Math.max(1, needle.length))
      }
    }
    if (c % 10 === 0) {
      hits.value = [...found]
      status.value = t('se.progressCh', { done: c, total, n: found.length })
      await new Promise((r) => setTimeout(r, 0))
      if (run !== bookRun) return
    }
  }
  if (run !== bookRun) return
  hits.value = found
  status.value = t('se.results', { n: found.length }) + (found.length >= MAX_HITS ? t('se.capped') : '')
}

function run(): void {
  session?.cancel()
  bookRun++
  hits.value = []
  currentIdx.value = -1
  status.value = ''
  const q = query.value.trim()
  if (!q) return
  if (book.value) {
    status.value = t('se.searching')
    void runBook(q)
    return
  }
  const c = ctrl.value
  if (!c) return
  session = new SearchSession(c, query.value, { regex: useRegex.value })
  status.value = t('se.searching')
  void session.run((h, done, total) => {
    if (session?.error) {
      status.value = t('se.regexErr', { msg: session.error })
      return
    }
    hits.value = h.map((x) => ({ page: x.page, preview: x.preview, at: x.at, len: x.len }))
    status.value = done < total
      ? t('se.progress', { done, total, n: h.length })
      : t('se.results', { n: h.length }) + (h.length >= MAX_HITS ? t('se.capped') : '')
  })
}

async function highlightAll(): Promise<void> {
  const c = ctrl.value
  const tab = store.activeTab
  const mgr = tab ? annotManagers.get(tab.id) : undefined
  if (!c || !mgr || !hits.value.length || highlighting.value) return
  highlighting.value = true
  try {
    const batch: Array<{ page: number; quads: { x1: number; y1: number; x2: number; y2: number }[]; pre: string; post: string; text: string }> = []
    for (const h of hits.value) {
      if (h.at === undefined || !h.len) continue
      const span = await c.quadsForTextSpan(h.page, h.at, h.at + h.len)
      if (span) batch.push({ page: h.page, ...span })
    }
    const added = await mgr.addBatchHighlights(batch, store.settings.defaultColor)
    if (added > 0) emit('toast', t('se.highlightedAll', { n: added }))
  } catch (err) {
    emit('toast', t('app.annotSaveFail', { msg: (err as Error).message }))
  } finally {
    highlighting.value = false
  }
}

function jump(i: number): void {
  const h = hits.value[i]
  if (!h) return
  const first = currentIdx.value < 0
  currentIdx.value = i
  const tab = store.activeTab
  if (!tab) return
  if (book.value) {
    const api = bookApis.get(tab.id)
    const go = (): void => { void api?.reveal?.(h.page, query.value.trim(), h.nth ?? 0) }
    if (first) navJump(tab.id, go)
    else go()
    return
  }
  const c = ctrl.value
  if (!c) return
  // only the first hit of a search is a history jump — Back then returns to
  // where the reader was before searching, not to the previous hit
  if (first) navJump(tab.id, () => { c.scrollToPage(h.page); c.settle() })
  else { c.scrollToPage(h.page); c.settle() }
}
function next(dir: 1 | -1): void {
  if (!hits.value.length) return
  jump((currentIdx.value + dir + hits.value.length) % hits.value.length)
}

function hitLabel(page: number): string {
  return book.value ? t('se.chapter', { n: page }) : 'p.' + labelOf(store.activeTab, page)
}

onMounted(() => input.value?.focus())
onBeforeUnmount(() => {
  bookRun++
  const tab = store.activeTab
  if (tab) bookApis.get(tab.id)?.clearReveal?.()
})
</script>

<template>
  <div class="searchbar" data-testid="searchbar">
    <div class="row">
      <input
        ref="input"
        v-model="query"
        :placeholder="t('se.placeholder')"
        @keydown.enter.exact="hits.length ? next(1) : run()"
        @keydown.enter.shift="next(-1)"
        @keydown.esc="emit('close')"
      />
      <button
        class="se-toggle"
        :class="{ on: useRegex }"
        :title="t('se.regex')"
        @click="useRegex = !useRegex; if (query.trim()) run()"
      >.*</button>
      <button :title="t('se.prev')" @click="next(-1)">↑</button>
      <button :title="t('se.next')" @click="next(1)">↓</button>
      <button :title="t('se.close')" @click="emit('close')">×</button>
    </div>
    <div class="search-status search-status-row" v-if="status">
      <span>{{ status }}</span>
      <button
        v-if="ctrl && hits.length"
        class="se-hl-all"
        :disabled="highlighting"
        :title="t('se.highlightAll')"
        @click="highlightAll"
      >▮ {{ t('se.highlightAll') }}</button>
    </div>
    <div class="results" v-if="hits.length">
      <div
        v-for="(h, i) in hits"
        :key="i"
        class="search-hit"
        :class="{ current: i === currentIdx }"
        @click="jump(i)"
      >
        <span class="sh-page">{{ hitLabel(h.page) }}</span>{{ h.preview }}
      </div>
    </div>
  </div>
</template>
