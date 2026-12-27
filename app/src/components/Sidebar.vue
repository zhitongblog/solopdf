<script setup lang="ts">
/**
 * Sidebar: outline / thumbnails / bookmarks / annotations, plus two tabs that
 * exist only when the document has the thing: attachments (embedded files)
 * and layers (optional content).
 * Outline: full tree from doc.getOutline(); each entry's destination is
 * resolved through the same core resolver as in-page links, so a click lands
 * on the exact /XYZ spot (not just the page top) and is recorded in the
 * back/forward history.
 * Thumbnails: IntersectionObserver-driven lazy render at 0.18 scale.
 * Bookmarks: user-placed, from the store (never the sidecar — see store.ts).
 * Annotations: filterable by kind, colour, #tag and free text; sortable.
 * Annotations other apps left inside the PDF get an "Import" row on top
 * (the banner's permanent twin — it stays after the banner is dismissed).
 * Attachments: document-level + paperclip files; Open / Save (attachments.ts).
 * Layers: /Order tree with radio groups and locks (layers.ts); thumbnails
 * re-render when visibility changes.
 * Changes: only while the active document is being compared (compare.ts).
 */
import { computed, ref, watch, onBeforeUnmount, onMounted, nextTick } from 'vue'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  store, controllers, documents, annotManagers, labelOf,
  bookmarksFor, removeBookmark, renameBookmark, type Bookmark,
} from '../store'
import { t } from '../i18n'
import { jump } from '../nav'
import { openExternal, platform } from '../platform'
import { copyText } from '../clipboard'
import {
  resolveDestination,
  safeExternalUrl,
  SHAPE_KINDS,
  toAnkiTsv,
  toObsidianSr,
  type Annotation,
  type AnnotationKind,
  type LinkDest,
} from '@solopdf/core'
import { cssColor } from '../annotations/drawing'
import { attachView, openAttachment, saveAttachment, humanSize } from '../attachments'
import { layerView, layerConfig, toggleLayer, resetLayers } from '../layers'
import type { AttachmentInfo, AttachmentKind, LayerRow } from '@solopdf/core'
import { compareFor } from '../compare'
import ComparePanel from './ComparePanel.vue'

defineProps<{ importing?: boolean }>()
const emit = defineEmits<{ goto: [page: number, block?: number]; importPdf: []; toast: [msg: string] }>()

const tab = computed(() => store.activeTab)
// registries are plain Maps — touch store.docTick so these recompute on open
const ctrl = computed(() => { void store.docTick; return tab.value ? controllers.get(tab.value.id) : undefined })
const doc = computed(() => { void store.docTick; return tab.value ? documents.get(tab.value.id) : undefined })
const mgr = computed(() => { void store.docTick; return tab.value ? annotManagers.get(tab.value.id) : undefined })
/** the change list exists only while this document is being compared */
const comparing = computed(() => !!tab.value && !!compareFor(tab.value.id))

// ── which tab is showing ──
const attachments = computed<AttachmentInfo[]>(() => (tab.value ? attachView[tab.value.id]?.list ?? [] : []))
const attachScanning = computed(() => (tab.value ? attachView[tab.value.id]?.scanning ?? false : false))
const layers = computed(() => (tab.value ? layerView[tab.value.id] : undefined))
/** the remembered tab, unless this document has no attachments / layers */
const sbTab = computed(() => {
  const s = store.settings.sidebarTab
  if (s === 'attach' && !attachments.value.length) return 'outline'
  if (s === 'layers' && !layers.value) return 'outline'
  if (s === 'changes' && !comparing.value) return 'outline'
  return s
})
const tabsEl = ref<HTMLDivElement>()
// a tab switched on by the document (PageMode) may sit past the edge of a
// narrow tab strip — bring it into view
async function revealActiveTab(): Promise<void> {
  await nextTick()
  const strip = tabsEl.value
  const el = strip?.querySelector<HTMLElement>('.active')
  if (!strip || !el) return
  // scroll the strip only — scrollIntoView would also move the page
  if (el.offsetLeft + el.offsetWidth > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = el.offsetLeft + el.offsetWidth - strip.clientWidth
  } else if (el.offsetLeft < strip.scrollLeft) strip.scrollLeft = el.offsetLeft
}
watch(sbTab, revealActiveTab)
onMounted(revealActiveTab)

// ── outline ──
interface OutlineNode {
  title: string
  page: number | null
  /** exact destination (page + coordinates), when resolved */
  dest: LinkDest | null
  /** raw pdf.js dest for lazy resolution on large outlines */
  rawDest: unknown
  /** entries that point at a web page instead */
  url: string | null
  children: OutlineNode[]
  open: boolean
  depth: number
}
const outline = ref<OutlineNode[]>([])

function countOutline(items: any[]): number {
  let n = 0
  for (const it of items) {
    n++
    if (it.items?.length) n += countOutline(it.items)
  }
  return n
}

async function loadOutline(d: PDFDocumentProxy): Promise<void> {
  outline.value = []
  const raw = await d.getOutline().catch(() => null)
  if (!raw) return
  // On large books (1000+ pages, hundreds of outline items), resolving every
  // destination eagerly hammers the pdf.js worker with hundreds of sequential
  // getPageIndex IPC round-trips. Build the tree synchronously and resolve
  // destinations lazily on click when the outline is large.
  const eager = countOutline(raw) <= 80
  const build = async (items: any[], depth: number): Promise<OutlineNode[]> => {
    const out: OutlineNode[] = []
    for (const it of items) {
      const dest = eager && it.dest != null ? await resolveDestination(d, it.dest) : null
      out.push({
        title: it.title ?? '',
        page: dest?.page ?? null,
        dest,
        rawDest: it.dest ?? null,
        url: dest ? null : safeExternalUrl(it.url ?? it.unsafeUrl),
        children: it.items?.length ? await build(it.items, depth + 1) : [],
        open: depth < 1,
        depth,
      })
    }
    return out
  }
  outline.value = await build(raw, 0)
}

function flatten(nodes: OutlineNode[]): OutlineNode[] {
  const out: OutlineNode[] = []
  for (const n of nodes) {
    out.push(n)
    if (n.open && n.children.length) out.push(...flatten(n.children))
  }
  return out
}
const flatOutline = computed(() => flatten(outline.value))

// ── thumbnails ──
const thumbHost = ref<HTMLDivElement>()
let observer: IntersectionObserver | null = null
const renderedThumbs = new Set<number>()

async function setupThumbs(): Promise<void> {
  await nextTick()
  observer?.disconnect()
  renderedThumbs.clear()
  const host = thumbHost.value
  const d = doc.value
  if (!host || !d) return
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const el = e.target as HTMLElement
        const p = parseInt(el.dataset.page!, 10)
        if (renderedThumbs.has(p)) continue
        renderedThumbs.add(p)
        void renderThumb(d, p, el)
      }
    },
    { root: host, rootMargin: '200px' },
  )
  host.querySelectorAll('.thumb').forEach((el) => observer!.observe(el))
}

async function renderThumb(d: PDFDocumentProxy, pageNum: number, el: HTMLElement): Promise<void> {
  try {
    const oc = tab.value ? layerConfig(tab.value.id) : null
    const page = await d.getPage(pageNum)
    const vp = page.getViewport({ scale: 0.18 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(vp.width * 2)
    canvas.height = Math.floor(vp.height * 2)
    canvas.style.width = `${vp.width}px`
    canvas.style.height = `${vp.height}px`
    await page.render({
      canvasContext: canvas.getContext('2d', { alpha: false })!,
      viewport: vp,
      transform: [2, 0, 0, 2, 0, 0],
      ...(oc ? { optionalContentConfigPromise: Promise.resolve(oc) } : {}),
    } as any).promise
    // first render replaces the placeholder; a layer change replaces the canvas
    ;(el.querySelector('.thumb-ph') ?? el.querySelector('canvas'))?.replaceWith(canvas)
    try { page.cleanup() } catch { /* ignore */ }
  } catch { /* thumb render failure is cosmetic */ }
}

// layer visibility changed: re-render the thumbnails already drawn
watch(() => layers.value?.tick, () => {
  const host = thumbHost.value
  const d = doc.value
  if (!host || !d) return
  for (const p of renderedThumbs) {
    const el = host.querySelector<HTMLElement>(`.thumb[data-page="${p}"]`)
    if (el) void renderThumb(d, p, el)
  }
})

// ── attachments ──
const KIND_ICON: Record<AttachmentKind, string> = {
  pdf: '📄', book: '📘', image: '🖼', risky: '⚠️', other: '📎',
}
function openTip(a: AttachmentInfo): string {
  return a.kind === 'other' ? t('ef.openOsTip') : t('ef.openTabTip')
}
function openAtt(a: AttachmentInfo): void {
  if (!tab.value) return
  void openAttachment(tab.value.id, a)
  // phone sheet: get out of the way of the tab that is about to open
  if (a.kind !== 'risky') closeIfNarrow()
}
function saveAtt(a: AttachmentInfo): void {
  if (tab.value) void saveAttachment(tab.value.id, a)
}

// ── layers ──
function onLayerToggle(r: Extract<LayerRow, { type: 'layer' }>, e: Event): void {
  const input = e.target as HTMLInputElement
  if (!tab.value) return
  const res = toggleLayer(tab.value.id, r.id, input.checked)
  if (!res.ok) {
    input.checked = r.visible
    if (res.reason === 'locked') emit('toast', t('ly.lockedTip'))
    else if (res.reason === 'radio-locked') emit('toast', t('ly.radioLockedTip'))
  }
}

// ── bookmarks ──
const bookmarks = computed<Bookmark[]>(() => {
  void store.bookmarks
  return tab.value ? bookmarksFor(tab.value.path) : []
})
const bmEditing = ref<number | null>(null)
const bmLabel = ref('')

function gotoBookmark(b: Bookmark): void {
  emit('goto', b.page, b.block)
  closeIfNarrow()
}
function startBmEdit(b: Bookmark): void {
  bmEditing.value = b.at
  bmLabel.value = b.label
}
function saveBmEdit(b: Bookmark): void {
  if (tab.value) renameBookmark(tab.value.path, b.at, bmLabel.value.trim() || b.label)
  bmEditing.value = null
}

// ── annotations tab ──
const editingId = ref<string | null>(null)
const editText = ref('')
const editColor = ref('yellow')
const editKind = ref<AnnotationKind>('highlight')
const EDIT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const
/** text marks can swap between each other; pins and captures keep their kind */
const TEXT_KINDS: AnnotationKind[] = ['highlight', 'underline', 'strike', 'squiggly']
const annots = ref<Annotation[]>([])
/** 'shape' groups rect/ellipse/line/arrow — four chips for four outlines
 *  would crowd the filter row on a phone */
const filterKind = ref<'all' | 'shape' | AnnotationKind>('all')
const filterColor = ref<'all' | string>('all')
const filterTag = ref<string>('')
const query = ref('')
const sortBy = ref<'page' | 'recent'>('page')
const previews = ref<Record<string, string>>({})

const TAG_RE = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu

function tagsOf(a: Annotation): string[] {
  return [...a.note.matchAll(TAG_RE)].map((m) => m[1])
}

function syncAnnots(): void {
  annots.value = mgr.value ? [...mgr.value.annotations] : []
  void loadPreviews()
}

/** region screenshots and drawings get a thumbnail in the list — that's
 *  the whole point. assetUrl() is cached, so asking again is cheap, and a
 *  redrawn mark hands back a fresh URL. */
async function loadPreviews(): Promise<void> {
  const m = mgr.value
  if (!m) return
  for (const a of annots.value) {
    if (!a.image) continue
    const url = await m.assetUrl(a)
    if (url && previews.value[a.id] !== url) previews.value = { ...previews.value, [a.id]: url }
  }
}

watch(mgr, (m) => {
  previews.value = {}
  syncAnnots()
  if (m) {
    const prev = m.onChange
    m.onChange = (a) => { prev(a); syncAnnots() }
  }
}, { immediate: true })

/** annotations in the PDF itself not yet imported into the sidecar */
const pdfPending = computed(() => { void store.docTick; void annots.value; return mgr.value?.pendingImports.length ?? 0 })

/** "Alice Chen · 2024-03-01" for marks imported from another app */
function sourceLine(a: Annotation): string {
  const s = a.anchor.src
  if (!s) return ''
  return [s.author, s.date?.slice(0, 10)].filter(Boolean).join(' · ') || t('imp.fromPdf')
}

const allTags = computed(() => {
  const set = new Set<string>()
  for (const a of annots.value) for (const g of tagsOf(a)) set.add(g)
  return [...set].sort()
})

const usedColors = computed(() => [...new Set(annots.value.map((a) => a.color))])

const shownAnnots = computed(() => {
  const q = query.value.trim().toLowerCase()
  let list = annots.value.filter((a) => {
    const kind = a.kind ?? 'highlight'
    if (filterKind.value === 'shape') {
      if (!SHAPE_KINDS.includes(kind)) return false
    } else if (filterKind.value !== 'all' && kind !== filterKind.value) return false
    if (filterColor.value !== 'all' && a.color !== filterColor.value) return false
    if (filterTag.value && !tagsOf(a).includes(filterTag.value)) return false
    if (q && !(a.excerpt + '\n' + a.note).toLowerCase().includes(q)) return false
    return true
  })
  list = [...list]
  if (sortBy.value === 'page') list.sort((a, b) => a.anchor.page - b.anchor.page)
  else list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  return list
})

const KIND_GLYPH: Record<string, string> = {
  highlight: '▮', underline: 'U̲', strike: 'S̶', squiggly: '∿', note: '✎', region: '⬚',
  ink: '✏︎', textbox: 'T', rect: '▭', ellipse: '◯', line: '╱', arrow: '↗', shape: '◇',
}
const KINDS: (AnnotationKind | 'all' | 'shape')[] = [
  'all', 'highlight', 'underline', 'strike', 'squiggly', 'note', 'region', 'ink', 'textbox', 'shape',
]

/** pen colours are hex, not one of the four named swatches */
function swatchStyle(c: string): Record<string, string> {
  return c.startsWith('#') ? { background: cssColor(c) } : {}
}

function closeIfNarrow(): void {
  if (window.innerWidth < 700) store.settings.sidebarOpen = false
}
/** every sidebar jump goes through the tab's back/forward history */
function jumpPage(p: number): void {
  const c = ctrl.value
  if (tab.value && c) jump(tab.value.id, () => { c.scrollToPage(p); c.settle() })
  closeIfNarrow()
}
async function followOutline(n: OutlineNode): Promise<void> {
  if (!n.dest && n.rawDest != null && doc.value) {
    n.dest = await resolveDestination(doc.value, n.rawDest)
    if (n.dest) {
      n.page = n.dest.page
      n.url = null
    }
  }
  if (n.url) { void openExternal(n.url); return }
  if (n.dest) ctrl.value?.goToDest(n.dest)
  else if (n.page) { jumpPage(n.page); return }
  else return
  closeIfNarrow()
}
function jumpTo(a: Annotation): void {
  if (a.orphan) return
  const c = ctrl.value
  if (tab.value && c) jump(tab.value.id, () => c.flashAnnotation(a.id))
  closeIfNarrow()
}
function startEdit(a: Annotation): void {
  editingId.value = a.id
  editText.value = a.note
  editColor.value = a.color
  editKind.value = a.kind ?? 'highlight'
}
async function saveEdit(a: Annotation): Promise<void> {
  // one save = one undo step, whatever combination of fields changed
  const patch: { note?: string; color?: string; kind?: AnnotationKind } = {}
  if (editText.value !== a.note) patch.note = editText.value
  if (editColor.value !== a.color) patch.color = editColor.value
  if (editKind.value !== (a.kind ?? 'highlight')) patch.kind = editKind.value
  if (Object.keys(patch).length) await mgr.value?.update(a.id, patch)
  editingId.value = null
}
async function removeAnnot(a: Annotation): Promise<void> {
  await mgr.value?.remove(a.id)
}

async function insertReadingCard(): Promise<void> {
  const tb = tab.value
  const m = mgr.value
  if (!tb || !m) return
  const a = await m.addNote(tb.currentPage || 1, 48, 720, t('sb.readCardTpl'))
  editingId.value = a.id
  editText.value = a.note
  editColor.value = a.color
  editKind.value = a.kind ?? 'note'
  emit('toast', t('sb.readCardAdded'))
}

async function copyFilteredMarkdown(): Promise<void> {
  const tb = tab.value
  if (!tb || !shownAnnots.value.length) return
  const docTitle = tb.name.replace(/\.[^.]+$/, '')
  const encoded = encodeURIComponent(tb.path || tb.name)
  const blocks = shownAnnots.value.map((a) => {
    const p = a.anchor.page
    const label = labelOf(tb, p)
    const link = `[p.${label}](solopdf://open?path=${encoded}&page=${p})`
    const lines: string[] = []
    if (a.excerpt) lines.push(`> ${a.excerpt.replace(/\r?\n/g, '\n> ')}`)
    if (a.note) lines.push(a.note)
    lines.push(`— ${link}`)
    return lines.join('\n\n')
  })
  const md = `# ${docTitle}\n\n${blocks.join('\n\n---\n\n')}\n`
  const ok = await copyText(md)
  if (ok) emit('toast', t('sb.copiedMd', { n: shownAnnots.value.length }))
}

async function quickExportFlashcards(fmt: 'anki' | 'obsidian'): Promise<void> {
  if (!shownAnnots.value.length) return
  const docTitle = (tab.value?.name ?? 'Document').replace(/\.[^.]+$/, '')
  if (fmt === 'anki') {
    const tsv = toAnkiTsv(shownAnnots.value, { docTitle })
    await platform().saveText(`${docTitle}-anki.tsv`, tsv)
    emit('toast', t('dt.ae.flashcardsDone', { fmt: 'Anki TSV' }))
  } else {
    const md = toObsidianSr(shownAnnots.value, { docTitle })
    await platform().saveText(`${docTitle}-flashcards.md`, md)
    emit('toast', t('dt.ae.flashcardsDone', { fmt: 'Obsidian SR' }))
  }
}

// reload sidebar data when the document changes
watch([doc, sbTab], async ([d]) => {
  if (!d) return
  if (sbTab.value === 'outline') await loadOutline(d)
  if (sbTab.value === 'thumbs') await setupThumbs()
}, { immediate: true })

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div class="sidebar" v-if="tab">
    <div class="sidebar-tabs" ref="tabsEl">
      <button :class="{ active: sbTab === 'outline' }" @click="store.settings.sidebarTab = 'outline'">{{ t('sb.outline') }}</button>
      <button :class="{ active: sbTab === 'thumbs' }" @click="store.settings.sidebarTab = 'thumbs'">{{ t('sb.thumbs') }}</button>
      <button :class="{ active: sbTab === 'marks' }" @click="store.settings.sidebarTab = 'marks'">{{ t('sb.marks') }}</button>
      <button :class="{ active: sbTab === 'annots' }" @click="store.settings.sidebarTab = 'annots'">{{ t('sb.annots') }}</button>
      <button
        v-if="attachments.length" data-sb="attach" :class="{ active: sbTab === 'attach' }"
        :title="t('ef.tabTip', { n: attachments.length })" @click="store.settings.sidebarTab = 'attach'"
      >{{ t('sb.attach') }} <span class="sb-count">{{ attachments.length }}</span></button>
      <button
        v-if="layers" data-sb="layers" :class="{ active: sbTab === 'layers' }"
        :title="t('ly.tabTip')" @click="store.settings.sidebarTab = 'layers'"
      >{{ t('sb.layers') }}</button>
      <button
        v-if="comparing"
        class="sb-changes-tab"
        :class="{ active: sbTab === 'changes' }"
        @click="store.settings.sidebarTab = 'changes'"
      >{{ t('sb.changes') }}</button>
    </div>

    <ComparePanel v-if="sbTab === 'changes'" />

    <div class="sidebar-body" v-else-if="sbTab === 'outline'">
      <div v-if="!flatOutline.length" class="annot-empty">{{ t('sb.noOutline') }}</div>
      <div
        v-for="(n, i) in flatOutline"
        :key="i"
        class="outline-item"
        :style="{ paddingLeft: `${n.depth * 14}px` }"
      >
        <span
          class="outline-toggle"
          @click.stop="n.open = !n.open"
        >{{ n.children.length ? (n.open ? '▾' : '▸') : '' }}</span>
        <span class="ol-title" :title="n.url ?? n.title" @click="followOutline(n)">{{ n.title }}</span>
        <span class="ol-page" v-if="n.page">{{ labelOf(tab, n.page) }}</span>
      </div>
    </div>

    <div class="sidebar-body" v-else-if="sbTab === 'thumbs'" ref="thumbHost">
      <div
        v-for="p in tab.numPages"
        :key="p"
        class="thumb"
        :class="{ current: p === tab.currentPage }"
        :data-page="p"
        @click="jumpPage(p)"
      >
        <div class="thumb-ph" style="width: 110px; height: 150px"></div>
        <div class="thumb-num">
          {{ labelOf(tab, p) }}<span v-if="labelOf(tab, p) !== String(p)" class="thumb-phys"> · {{ p }}</span>
        </div>
      </div>
    </div>

    <div class="sidebar-body" v-else-if="sbTab === 'attach'">
      <div v-for="a in attachments" :key="a.id" class="att-item" :data-att="a.id">
        <div class="att-head">
          <span class="att-icon" aria-hidden="true">{{ KIND_ICON[a.kind] }}</span>
          <span class="att-name" :title="a.name">{{ a.name }}</span>
        </div>
        <div v-if="a.description" class="att-desc">{{ a.description }}</div>
        <div class="att-meta">
          <span>{{ humanSize(a.size) }}</span>
          <button
            v-if="a.page" class="att-page" :title="t('ef.gotoPage')"
            @click="jumpPage(a.page)"
          >📎 p.{{ labelOf(tab, a.page) }}</button>
          <span style="flex: 1"></span>
          <button v-if="a.kind !== 'risky'" class="att-btn" data-act="open" :title="openTip(a)" @click="openAtt(a)">{{ t('ef.open') }}</button>
          <button class="att-btn" data-act="save" :title="t('ef.saveTip')" @click="saveAtt(a)">{{ t('ef.save') }}</button>
        </div>
        <div v-if="a.kind === 'risky'" class="att-warn">{{ t('ef.riskyNote') }}</div>
      </div>
      <div v-if="attachScanning" class="att-scan">{{ t('ef.scanning') }}</div>
    </div>

    <div class="sidebar-body" v-else-if="sbTab === 'layers' && layers">
      <div class="ly-bar">
        <span class="ly-hint">{{ t('ly.hint') }}</span>
        <button v-if="layers.changed" class="ly-reset" @click="resetLayers(tab.id)">{{ t('ly.reset') }}</button>
      </div>
      <template v-for="(r, i) in layers.rows" :key="r.type === 'layer' ? r.id : `h${i}`">
        <div v-if="r.type === 'heading'" class="ly-heading" :style="{ paddingLeft: `${r.depth * 16 + 4}px` }">{{ r.name }}</div>
        <label
          v-else class="ly-row" :class="{ locked: r.locked, off: !r.visible }"
          :style="{ paddingLeft: `${r.depth * 16 + 4}px` }" :data-layer="r.id"
          :title="r.locked ? t('ly.lockedTip') : r.radio !== null ? t('ly.radioTip') : ''"
        >
          <input
            type="checkbox" class="ly-check" :class="{ radio: r.radio !== null }"
            :checked="r.visible" :disabled="r.locked" @change="onLayerToggle(r, $event)"
          />
          <span class="ly-name">{{ r.name }}</span>
          <span v-if="r.locked" class="ly-lock" aria-hidden="true">🔒</span>
        </label>
      </template>
    </div>

    <div class="sidebar-body" v-else-if="sbTab === 'marks'">
      <div v-if="!bookmarks.length" class="annot-empty">{{ t('sb.noMarks') }}</div>
      <div v-for="b in bookmarks" :key="b.at" class="bm-item" @click="gotoBookmark(b)">
        <template v-if="bmEditing === b.at">
          <input
            v-model="bmLabel" class="bm-input" @click.stop
            @keydown.enter="saveBmEdit(b)" @keydown.esc="bmEditing = null"
          />
          <button @click.stop="saveBmEdit(b)">{{ t('sb.save') }}</button>
        </template>
        <template v-else>
          <span class="bm-star">★</span>
          <span class="bm-label" :title="b.label">{{ b.label }}</span>
          <span class="bm-page" :title="`${b.page} / ${tab.numPages}`">p.{{ labelOf(tab, b.page) }}</span>
          <button class="bm-btn" :title="t('sb.rename')" @click.stop="startBmEdit(b)">✎</button>
          <button class="bm-btn" :title="t('sb.delete')" @click.stop="removeBookmark(tab.path, b.at)">✕</button>
        </template>
      </div>
    </div>

    <div class="sidebar-body annots-body" v-else>
      <div v-if="pdfPending" class="annot-import">
        <span>{{ t('imp.sidebar', { n: pdfPending }) }}</span>
        <button :disabled="importing" @click="emit('importPdf')">{{ t('imp.action') }}</button>
      </div>
      <div class="annot-filters">
        <input class="af-search" v-model="query" :placeholder="t('sb.search')" />
        <div class="af-chips">
          <button
            v-for="k in KINDS" :key="k"
            class="af-chip" :class="{ on: filterKind === k }"
            :title="k === 'all' ? t('sb.allKinds') : t('hl.kind.' + k)"
            @click="filterKind = k"
          >{{ k === 'all' ? t('sb.all') : KIND_GLYPH[k] }}</button>
        </div>
        <div class="af-chips" v-if="usedColors.length > 1">
          <button class="af-chip" :class="{ on: filterColor === 'all' }" @click="filterColor = 'all'">{{ t('sb.all') }}</button>
          <button
            v-for="c in usedColors" :key="c"
            class="af-chip af-color" :class="[`sw-${c}`, { on: filterColor === c }]"
            :style="swatchStyle(c)"
            @click="filterColor = c"
          />
        </div>
        <div class="af-chips" v-if="allTags.length">
          <button class="af-chip" :class="{ on: !filterTag }" @click="filterTag = ''">{{ t('sb.all') }}</button>
          <button
            v-for="g in allTags" :key="g"
            class="af-chip" :class="{ on: filterTag === g }"
            @click="filterTag = filterTag === g ? '' : g"
          >#{{ g }}</button>
        </div>
        <div class="af-sort">
          <button :class="{ on: sortBy === 'page' }" @click="sortBy = 'page'">{{ t('sb.byPage') }}</button>
          <button :class="{ on: sortBy === 'recent' }" @click="sortBy = 'recent'">{{ t('sb.byRecent') }}</button>
          <span style="flex: 1"></span>
          <button
            :title="t('sb.readCardTip')"
            @click="insertReadingCard"
          >📝 {{ t('sb.readCard') }}</button>
          <button
            v-if="shownAnnots.length"
            :title="t('sb.copyMdTip')"
            @click="copyFilteredMarkdown"
          >📋 {{ t('sb.copyMd') }}</button>
          <button
            v-if="shownAnnots.length"
            :title="t('dt.ae.exportAnki')"
            @click="quickExportFlashcards('anki')"
          >🗂 Anki</button>
          <button
            v-if="shownAnnots.length"
            :title="t('dt.ae.exportObsidian')"
            @click="quickExportFlashcards('obsidian')"
          >🧠 SR</button>
        </div>
      </div>

      <div v-if="!annots.length" class="annot-empty">
        <span v-html="t('sb.annotEmpty')"></span>
      </div>
      <div v-else-if="!shownAnnots.length" class="annot-empty">{{ t('sb.noMatch') }}</div>
      <div
        v-for="a in shownAnnots"
        :key="a.id"
        class="annot-item"
        :class="{ orphan: a.orphan }"
        @click="jumpTo(a)"
      >
        <img v-if="previews[a.id]" class="ai-thumb" :src="previews[a.id]" alt="" />
        <div class="ai-excerpt" v-if="a.excerpt">{{ a.excerpt }}</div>
        <div class="ai-textbox" v-if="a.kind === 'textbox' && editingId !== a.id" :style="{ color: cssColor(a.color) }">{{ a.note }}</div>
        <template v-if="editingId === a.id">
          <textarea v-model="editText" @click.stop @keydown.enter.meta="saveEdit(a)" />
          <div class="ai-style" @click.stop>
            <button
              v-for="c in EDIT_COLORS" :key="c"
              class="swatch" :class="[`sw-${c}`, { on: editColor === c }]"
              :title="t('hl.' + c)"
              @click="editColor = c"
            />
            <template v-if="TEXT_KINDS.includes(a.kind ?? 'highlight')">
              <span class="ai-style-sep" />
              <button
                v-for="k in TEXT_KINDS" :key="k"
                class="ai-kind-btn" :class="{ on: editKind === k }"
                :title="t('hl.kind.' + k)"
                @click="editKind = k"
              >{{ KIND_GLYPH[k] }}</button>
            </template>
          </div>
          <div class="ai-meta">
            <button @click.stop="saveEdit(a)">{{ t('sb.save') }}</button>
            <button @click.stop="editingId = null">{{ t('sb.cancel') }}</button>
          </div>
        </template>
        <template v-else>
          <div class="ai-note" v-if="a.note && a.kind !== 'textbox'">{{ a.note }}</div>
          <div class="ai-meta">
            <span class="ai-kind" :class="`sw-${a.color}`" :style="swatchStyle(a.color)">{{ KIND_GLYPH[a.kind ?? 'highlight'] ?? '•' }}</span>
            <span :title="`${a.anchor.page} / ${tab.numPages}`">p.{{ labelOf(tab, a.anchor.page) }}</span>
            <span v-if="a.orphan" :title="t('sb.orphanTip')">{{ t('sb.orphan') }}</span>
            <span v-if="a.anchor.src" class="ai-src" :title="t('imp.fromPdf')">{{ sourceLine(a) }}</span>
            <span style="flex: 1"></span>
            <button @click.stop="startEdit(a)">{{ t('sb.edit') }}</button>
            <button @click.stop="removeAnnot(a)">{{ t('sb.delete') }}</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
