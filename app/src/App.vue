<script setup lang="ts">
/**
 * Orchestrator: tabs ⇄ controllers ⇄ annotation managers.
 * Request flow for opening a file:
 *   openPath(path)
 *     ├── newTab() ................ reactive metadata
 *     ├── openDocument() .......... range transport + password dialog
 *     ├── new PdfViewerController . owns scroll DOM (non-reactive)
 *     ├── new AnnotationManager ... sidecar load + anchor resolve
 *     └── restorePosition() ....... path key, hash fallback (bg)
 * Split view (two panes, one document) lives in viewer/split.ts; two
 * different documents side by side in viewer/pair.ts; compare in compare.ts.
 */
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import {
  store, controllers, splitControllers, documents, annotManagers, epubBooks, txtBooks, comicBooks, initStore, newTab, closeTab,
  addRecent, savePosition, restorePosition, effectiveTheme, docPrefsFor, saveDocPrefs,
  addBookmark, removeBookmark, bookmarkAt, paperActive, labelOf, type TabState,
} from './store'
import { platform, isTauri, isMobile, openExternal } from './platform'
import { t } from './i18n'
import { exportMarkdown } from './export'
import { openDocument } from './viewer/loader'
import { PdfViewerController, type SelectionInfo, type PreviewRequest } from './viewer/controller'
import { navState, remember, jump, goBack, goForward, forgetNav } from './nav'
import { AnnotationManager, undoLabelText } from './annotations/manager'
import {
  openSplit, closeSplit, focusPane, startDividerDrag, splitAvailable, relayoutPanes,
} from './viewer/split'
import {
  pair, pairVisible, pairShown, inPair, partnerOf, pairable, openPair, closePair, focusPairTab,
  noteDriver, onPairScroll, setPairSync, startPairDividerDrag, relayoutPair,
} from './viewer/pair'
import { compareSession, compareFor, runCompare, gotoChange, stepChange, endCompare, compareCurrent } from './compare'
import CompareDialog from './components/CompareDialog.vue'
import { printDocument } from './print'
import { prepareLayers, layerConfig } from './layers'
import { scanAttachments, setAttachmentHost, openAttachmentData, attachView } from './attachments'
import { initWakeLock, setKeepAwake } from './wakelock'
import { setWindowFullscreen, watchFullscreenExit } from './fullscreen'
import { normalizePageLabels } from '@solopdf/core'
import CommandPalette, { type PaletteCommand } from './components/CommandPalette.vue'
import MultiAskModal from './components/MultiAskModal.vue'
import TabBar from './components/TabBar.vue'
import Toolbar from './components/Toolbar.vue'
import Sidebar from './components/Sidebar.vue'
import SearchBar from './components/SearchBar.vue'
import PasswordDialog from './components/PasswordDialog.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import HighlightPopover from './components/HighlightPopover.vue'
import OcrDialog from './components/OcrDialog.vue'
import ImageOcrDialog from './components/ImageOcrDialog.vue'
import ImagesToPdfModal from './components/ImagesToPdfModal.vue'
import BookView from './components/BookView.vue'
import ViewMenu from './components/ViewMenu.vue'
import AnnotToolLayer from './components/AnnotToolLayer.vue'
import DrawToolLayer from './components/DrawToolLayer.vue'
import DrawSelect from './components/DrawSelect.vue'
import { isDrawTool, penState, type DrawTool } from './annotations/drawing'
import DocTools from './components/doctools/DocTools.vue'
import ReadAloudBar from './components/ReadAloudBar.vue'
import DictPopup from './components/DictPopup.vue'
import TranslatePopup from './components/TranslatePopup.vue'
import StatsPanel from './components/StatsPanel.vue'
import LibraryView from './components/LibraryView.vue'
import LibrarySearch from './components/LibrarySearch.vue'
import ComicView from './components/ComicView.vue'
import LinkPreview from './components/LinkPreview.vue'
import PresentationView from './components/PresentationView.vue'
import ReadingRuler from './components/ReadingRuler.vue'
import MagnifierLoupe from './components/MagnifierLoupe.vue'
import CitePanel from './components/CitePanel.vue'
import QuickCiteModal from './components/QuickCiteModal.vue'
import { clipboardLog } from './clipboard'
import AskPanel from './components/AskPanel.vue'
import { aiState, aiSupported } from './ai'
import { noteOpened, captureCover, addToLibrary, setLibraryCite } from './library'
import { startStats, stopStats, noteTurn } from './stats'
import { speaker, startReading, stopReading } from './readaloud'
import type { AnnotationKind } from '@solopdf/core'

const scrollHost = ref<HTMLDivElement>()
const selection = ref<SelectionInfo | null>(null)
const searchOpen = ref(false)
const settingsOpen = ref(false)
const viewMenuOpen = ref(false)
/** armed annotation tool; 'none' means normal reading/selection */
const tool = ref<'none' | 'note' | 'region' | DrawTool>('none')
const drawTool = computed<DrawTool | null>(() => (isDrawTool(tool.value) ? tool.value : null))

/** toolbar: ✎/⬚ toggle their tool; 🖊 toggles the drawing group, arming the
 *  last drawing tool used */
function onToolButton(k: 'note' | 'region' | 'draw'): void {
  if (k === 'draw') tool.value = drawTool.value ? 'none' : store.settings.draw.tool
  else tool.value = tool.value === k ? 'none' : k
}
function switchDrawTool(k: DrawTool): void {
  tool.value = k
  store.settings.draw.tool = k
}
const docToolsOpen = ref(false)
const readAloud = ref(false)
const dictWord = ref<{ word: string; anchor: DOMRect | null } | null>(null)
/** translation panel; `sel` is a snapshot so "add as note" still has the
 *  selection after clicks inside the panel collapse the live one */
const translateReq = ref<{ text: string; anchor: DOMRect | null; sel: SelectionInfo | null; tabId: number } | null>(null)
const statsOpen = ref(false)
const citeOpen = ref(false)
const quickCiteOpen = ref(false)
const commandPaletteOpen = ref(false)
const multiAskPaths = ref<string[] | null>(null)

async function openPaperAtPage(path: string, page: number): Promise<void> {
  await openPath(path)
  const tab = store.tabs.find((x) => x.path === path)
  if (!tab) return
  store.activeTabId = tab.id
  const ctrl = controllers.get(tab.id)
  if (ctrl && page >= 1) {
    ctrl.scrollToPage(page)
    ctrl.settle()
  }
}
const rulerRef = ref<InstanceType<typeof ReadingRuler>>()
const loupeRef = ref<InstanceType<typeof MagnifierLoupe>>()
const citeRef = ref<InstanceType<typeof CitePanel>>()
const librarySearchOpen = ref(false)
const ocrOpen = ref(false)
const imageOcrPath = ref('')
const imageOcrBytes = ref<{ bytes: Uint8Array; name: string } | null>(null)
const imagesToPdfOpen = ref(false)
const chromeReveal = ref(false) // 图书模式下临时唤出标签栏/工具栏
const toast = ref('')
const noTextBanner = ref(false)
const pwRequest = ref<{ retry: boolean; resolve: (pw: string | null) => void } | null>(null)
const privacyAsk = ref<{ resolve: (strip: boolean) => void } | null>(null)
let privacyAsked = new Set<number>()

function showToast(msg: string): void {
  toast.value = msg
  setTimeout(() => { if (toast.value === msg) toast.value = '' }, 3200)
}

// ── theme ──
function applyTheme(): void {
  document.documentElement.classList.toggle('dark', effectiveTheme() === 'dark')
  applyPaper()
}
/** paper colour lives on <html data-paper> so the page tint (styles.css)
 *  reaches the reading view and presentation mode alike */
function applyPaper(): void {
  const p = paperActive()
  if (p === 'white') delete document.documentElement.dataset.paper
  else document.documentElement.dataset.paper = p
}
watch(() => store.settings.theme, applyTheme)
watch(() => [store.settings.paper, store.settings.darkPdf], applyPaper)
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme)

/**
 * TXT/EPUB 的进度记忆 hash 回退:微信/Files"用 SoloPDF 打开"每次拷进
 * Inbox 的路径都不同,路径键永远 miss——按内容 hash 补一次(PDF 那侧
 * restorePosition 已有同款逻辑)。顺便把 hash 记下,之后 savePosition
 * 会同时写 hash 键。
 */
function restoreBookByHash(tab: TabState, hadPos: boolean): void {
  void platform().fileHash(tab.path).then((h) => {
    store.hashes[tab.path] = h
    if (hadPos) return
    const byHash = store.positions[`hash:${h}`]
    if (byHash && store.tabs.some((x) => x.id === tab.id)) {
      tab.bookBlock = byHash.ratio || 0
      tab.currentPage = byHash.page
    }
  }).catch(() => {})
}

/** whole file, in pieces: one read_chunk call is capped at 64MB natively */
async function readWhole(path: string): Promise<Uint8Array> {
  const { size } = await platform().fileMeta(path)
  const STEP = 32 * 1024 * 1024
  if (size <= STEP) return await platform().readChunk(path, 0, size)
  const out = new Uint8Array(size)
  for (let off = 0; off < size; off += STEP) {
    out.set(await platform().readChunk(path, off, Math.min(STEP, size - off)), off)
  }
  return out
}

/** shelf cover from an image (FB2 cover binary) — scaled like PDF covers */
async function coverFromImage(path: string, bytes: Uint8Array, type: string): Promise<void> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }))
    const k = Math.min(1, 320 / bmp.width)
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    await captureCover(path, c)
  } catch { /* a missing cover is cosmetic */ }
}

// ── open/close ──
async function openPath(rawPath: string, jumpTo?: { page: number; annot?: string }): Promise<void> {
  // Phones hand us a throwaway path (picker temp dir, or a fresh Inbox copy
  // on every "open with"). Import once into our own Library folder so the
  // path — and with it the sidecar, the reading position and the shelf entry
  // — survives the next launch. Desktop returns the path unchanged.
  let path = rawPath
  let importError = ''
  try {
    path = await platform().importDocument(rawPath)
  } catch (err) {
    importError = String((err as Error).message ?? err)
    showToast(t('app.importFail', { msg: importError }))
  }
  // focus existing tab for same path
  const existing = store.tabs.find((t) => t.path === path)
  if (existing) {
    store.activeTabId = existing.id
    if (jumpTo) jumpAfterLoad(existing.id, jumpTo)
    return
  }
  const tab = newTab(path)
  await nextTick() // let the scroll host for this tab mount

  // ── DjVu:页面在 Rust 侧解码成 PNG,前端当"图片页"读 ──
  if (tab.kind === 'djvu') {
    try {
      const { DjvuBook } = await import('./book/djvu')
      const bk = new DjvuBook()
      await bk.load(path)
      comicBooks.set(tab.id, bk)
      tab.numPages = bk.pages.length
      const pos = store.positions[path]
      tab.currentPage = jumpTo?.page ?? pos?.page ?? 1
      restoreBookByHash(tab, !!(jumpTo || pos))
      store.docTick++
      addRecent(path)
      noteOpened(tab)
    } catch (err) {
      const raw = String((err as Error)?.message ?? err)
      const msg = raw.startsWith('djvu') ? t('dj.' + raw) : raw
      tab.loadError = msg
      showToast(t('app.openFail', { msg }))
    }
    return
  }

  // ── TIFF:UTIF 纯 JS 解码(G4 传真/LZW/Deflate/JPEG),和漫画/DjVu 同一个图片页视图 ──
  if (tab.kind === 'tiff') {
    try {
      const bytes = await readWhole(path)
      const { TiffBook } = await import('./book/tiff')
      const bk = new TiffBook()
      await bk.load(bytes)
      comicBooks.set(tab.id, bk)
      tab.numPages = bk.pages.length
      const pos = store.positions[path]
      tab.currentPage = Math.min(jumpTo?.page ?? pos?.page ?? 1, bk.pages.length)
      restoreBookByHash(tab, !!(jumpTo || pos))
      store.docTick++
      addRecent(path)
      noteOpened(tab)
      // shelf cover after the first page is on screen
      if (isTauri()) setTimeout(() => { try { void captureCover(path, bk.coverCanvas()) } catch { /* cosmetic */ } }, 400)
    } catch (err) {
      const raw = String((err as Error)?.message ?? err)
      const msg = raw.startsWith('tiff') ? t('tf.' + raw) : raw
      tab.loadError = msg
      showToast(t('app.openFail', { msg }))
    }
    return
  }

  // ── 漫画(CBZ/CBR):整包读进来 → 排序图片条目 → 专用视图 ──
  if (tab.kind === 'comic') {
    try {
      const meta = await platform().fileMeta(path)
      const bytes = await platform().readChunk(path, 0, meta.size)
      const { ComicBook } = await import('./book/comic')
      const cb = new ComicBook()
      await cb.load(bytes, path)
      comicBooks.set(tab.id, cb)
      tab.numPages = cb.pages.length
      const pos = store.positions[path]
      tab.currentPage = jumpTo?.page ?? pos?.page ?? 1
      restoreBookByHash(tab, !!(jumpTo || pos))
      store.docTick++
      addRecent(path)
      noteOpened(tab)
    } catch (err) {
      const msg = (err as Error)?.message === 'archiveEmpty'
        ? t('cm.noImages')
        : String((err as Error)?.message ?? err)
      tab.loadError = msg
      showToast(t('app.openFail', { msg }))
    }
    return
  }

  // ── TXT:解码(UTF-8 → GBK 回退)→ 章节/段落 → 图书视图 ──
  if (tab.kind === 'txt') {
    try {
      const meta = await platform().fileMeta(path)
      const bytes = await platform().readChunk(path, 0, meta.size)
      let text: string
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = new TextDecoder('gb18030').decode(bytes) // 网文 TXT 常见 GBK/GB18030
      }
      const { txtToBlocks } = await import('@solopdf/core')
      const book = txtToBlocks(text)
      txtBooks.set(tab.id, book)
      tab.numPages = Math.max(book.toc.length, 1)
      const mgr = new AnnotationManager(path, tab.name, false)
      annotManagers.set(tab.id, mgr)
      mgr.onChange = () => { store.docTick++ }
      await mgr.load()
      tab.sidecarLocation = mgr.sidecarLocation
      const pos = store.positions[path]
      tab.currentPage = jumpTo?.page ?? pos?.page ?? 1
      if (!jumpTo && pos) tab.bookBlock = pos.ratio || 0
      restoreBookByHash(tab, !!(jumpTo || pos))
      tab.bookMode = true
      store.docTick++
      addRecent(path)
      noteOpened(tab)
    } catch (err) {
      tab.loadError = String((err as Error)?.message ?? err)
      showToast(t('app.openFail', { msg: tab.loadError }))
    }
    return
  }

  // ── EPUB / MOBI / AZW3 / FB2:只有图书视图,无 pdf.js 管线 ──
  if (tab.kind === 'epub' || tab.kind === 'mobi' || tab.kind === 'fb2') {
    try {
      const bytes = await readWhole(path)
      let bk: import('./book/epub').EpubBook | import('./book/mobi').MobiBook | import('./book/fb2').Fb2Book
      if (tab.kind === 'fb2') {
        const { Fb2Book } = await import('./book/fb2')
        const f = new Fb2Book()
        f.load(bytes)
        bk = f
        const cover = f.coverBytes()
        if (cover && isTauri()) void coverFromImage(path, cover.bytes, cover.type)
      } else if (tab.kind === 'mobi') {
        const { MobiBook } = await import('./book/mobi')
        const m = new MobiBook()
        m.load(bytes)
        bk = m
      } else {
        const { EpubBook } = await import('./book/epub')
        const e = new EpubBook()
        e.load(bytes)
        bk = e
      }
      epubBooks.set(tab.id, bk)
      if (bk.title) tab.name = bk.title
      // chapters are the page unit for these books — the shelf's progress
      // bar needs the count before BookView mounts
      tab.numPages = bk.chapters.length
      const mgr = new AnnotationManager(path, tab.name, false)
      annotManagers.set(tab.id, mgr)
      mgr.onChange = () => { store.docTick++ }
      await mgr.load()
      tab.sidecarLocation = mgr.sidecarLocation
      const pos = store.positions[path]
      tab.currentPage = jumpTo?.page ?? pos?.page ?? 1
      restoreBookByHash(tab, !!(jumpTo || pos))
      tab.bookMode = true
      store.docTick++
      addRecent(path)
      noteOpened(tab)
    } catch (err) {
      const raw = String((err as Error)?.message ?? err)
      // the MOBI/FB2 readers speak in codes so the message can be translated
      const msg = raw.startsWith('mobi') ? t('mb.' + raw) : raw.startsWith('fb2') ? t('fb.' + raw) : raw
      tab.loadError = msg
      showToast(t('app.openFail', { msg }))
    }
    return
  }

  try {
    const askPassword = (retry: boolean): Promise<string | null> => {
      tab.encrypted = true
      return new Promise((resolve) => { pwRequest.value = { retry, resolve } })
    }
    const { doc } = await openDocument(path, async (retry) => {
      const pw = await askPassword(retry)
      pwRequest.value = null
      if (pw === null) closeTab(tab.id)
      return pw
    })
    if (!store.tabs.find((t) => t.id === tab.id)) { void doc.destroy(); return } // cancelled
    documents.set(tab.id, doc)
    tab.numPages = doc.numPages

    const host = hostFor(tab.id)
    if (!host) throw new Error('internal: render host missing')
    const ctrl = new PdfViewerController(doc, host, effectiveTheme)
    ctrl.darkPdf = store.settings.darkPdf
    // per-document view state (rotation/crop) + global layout preference,
    // applied BEFORE init() so the first layout pass is already correct
    ctrl.scrollMode = store.settings.scrollMode
    ctrl.spread = store.settings.spread
    ctrl.coverAlone = store.settings.coverAlone
    const prefs = docPrefsFor(path)
    if (prefs.rotation) ctrl.rotation = prefs.rotation
    if (prefs.pageRotations) ctrl.setPageRotations(prefs.pageRotations)
    if (prefs.crop) ctrl.crop = prefs.crop
    // layers: saved visibility must be in place before the first paint
    ctrl.ocConfig = await prepareLayers(tab, doc)
    controllers.set(tab.id, ctrl)
    wireController(tab, ctrl)
    await ctrl.init()
    // embedded files (document-level now, paperclips in the background);
    // a PDF that asks for its attachments / layers panel gets it shown
    void scanAttachments(tab, doc).then(async () => {
      const mode = await doc.getPageMode().catch(() => null)
      if (!store.settings.sidebarOpen || store.activeTabId !== tab.id) return
      if (mode === 'UseAttachments' && attachView[tab.id]?.list.length) store.settings.sidebarTab = 'attach'
      else if (mode === 'UseOC' && ctrl.ocConfig) store.settings.sidebarTab = 'layers'
    }).catch(() => {})
    // printed page numbers — display only, never written anywhere
    void doc.getPageLabels()
      .then((l) => { tab.pageLabels = normalizePageLabels(l, doc.numPages) })
      .catch(() => {})

    const mgr = new AnnotationManager(path, tab.name, tab.stripExcerpts)
    annotManagers.set(tab.id, mgr)
    store.docTick++
    mgr.onChange = (annots) => {
      // both panes when split — a highlight made in one shows in the other
      void controllers.get(tab.id)?.setAnnotations(annots)
      void splitControllers.get(tab.id)?.setAnnotations(annots)
      store.docTick++ // 图书模式的内联高亮靠它重渲染
    }
    await mgr.load()
    tab.sidecarLocation = mgr.sidecarLocation
    // annotations other apps left inside the PDF → import banner (background:
    // deferred & skipped on huge 200+ page docs so opening stays instant)
    void mgr.scanPdf(doc, { background: true }).then(() => { store.docTick++ }).catch(() => {})

    addRecent(path)
    noteOpened(tab)
    restorePosition(tab)
    if (jumpTo) jumpAfterLoad(tab.id, jumpTo)
    // shelf cover: one extra small render, after the page the reader wanted
    void ctrl.renderToCanvas(1, 0.35).then((c) => captureCover(path, c)).catch(() => {})
    // academic shelf metadata: cache title/authors/year/DOI in the background
    if (!store.library[path]?.cite) {
      void import('@solopdf/core')
        .then(async ({ readCitationInput, extractCitation }) => {
          const inp = await readCitationInput(doc as never, tab.name)
          const meta = extractCitation(inp)
          if (store.library[path] && !store.library[path].cite) setLibraryCite(path, meta)
        })
        .catch(() => {})
    }
  } catch (err) {
    // an import failure is the real cause when the open then fails too —
    // showing only "no such file" would send debugging the wrong way
    tab.loadError = importError
      ? `${t('app.importFail', { msg: importError })}`
      : String((err as Error)?.message ?? err)
    showToast(t('app.openFail', { msg: tab.loadError }))
  }
}

// ── annotations from other apps (Acrobat / Preview / Zotero …) ──
/** pending imports for the banner; 0 once dismissed (until more turn up) */
const importBanner = computed(() => {
  void store.docTick
  const tab = store.activeTab
  if (!tab || tab.kind !== 'pdf' || tab.bookMode) return 0
  const n = annotManagers.get(tab.id)?.pendingImports.length ?? 0
  return n > (docPrefsFor(tab.path).importDismissed ?? 0) ? n : 0
})
const importing = ref(false)

async function importPdfAnnots(): Promise<void> {
  const tab = store.activeTab
  const mgr = tab && annotManagers.get(tab.id)
  const doc = tab && documents.get(tab.id)
  if (!tab || !mgr || !doc || importing.value) return
  importing.value = true
  try {
    const n = await mgr.importFromPdf(doc, controllers.get(tab.id))
    tab.sidecarLocation = mgr.sidecarLocation
    showToast(n ? t('imp.done', { n, file: mgr.sidecarLocation.split('/').pop()! }) : t('imp.none'))
  } catch (err) {
    showToast(t('app.annotSaveFail', { msg: (err as Error).message }))
  } finally {
    importing.value = false
  }
}
function dismissImport(): void {
  const tab = store.activeTab
  if (tab) saveDocPrefs(tab.path, { importDismissed: importBanner.value })
}

/** who set the current selection — only that controller may clear it */
let selOwner: PdfViewerController | null = null

/**
 * Host callbacks for a viewer controller. Shared by the main pane and the
 * split pane (viewer/split.ts); with split off `controllers.get(tab.id)` is
 * always `ctrl`, so the gate below is a no-op for the single-pane path.
 */
function wireController(tab: TabState, ctrl: PdfViewerController): void {
  ctrl.onVisiblePage = (p) => {
    if (controllers.get(tab.id) !== ctrl) return // the unfocused pane doesn't drive the page box
    // two documents side by side: the pane being driven keeps the other in step
    onPairScroll(tab.id)
    if (p !== tab.currentPage) noteTurn()
    tab.currentPage = p
  }
  ctrl.onSelection = (sel) => {
    if (sel) {
      if (store.activeTabId !== tab.id) return
      selection.value = sel
      selOwner = ctrl
    } else if (selOwner === ctrl || !selOwner) {
      // a pane (or background tab) that never owned the selection must not
      // wipe the one the user just made in the other pane
      selection.value = null
      selOwner = null
    }
  }
  ctrl.onFormsDirty = () => { tab.formsDirty = true }
  ctrl.onBeforeJump = () => remember(tab.id)
  ctrl.onExternalLink = (url) => { void openExternal(url) }
  ctrl.onPreview = (req) => onLinkPreview(tab.id, req)
  ctrl.onAttachment = (a) => { void openAttachmentData(tab.id, a) }
}

// ── split view ──
// Same-document split and a two-document pair are alternatives: asking for
// one while the other is on screen replaces it.
async function toggleSplit(dir?: 'row' | 'col'): Promise<void> {
  const tab = store.activeTab
  if (!tab || tab.kind !== 'pdf') return
  if (pairVisible.value) { await closePair(); return }
  if (tab.split && (!dir || dir === tab.split.dir)) void closeSplit(tab)
  else void openSplit(tab, dir ?? store.settings.splitDir, (c) => wireController(tab, c))
}
async function setSplit(dir: 'row' | 'col' | null): Promise<void> {
  const tab = store.activeTab
  if (!tab) return
  if (inPair(tab.id)) await closePair()
  if (dir === null) void closeSplit(tab)
  else void openSplit(tab, dir, (c) => wireController(tab, c))
}

// ── two documents side by side / compare ──
/** put open tab `id` on the right of the active document */
async function pairWith(id: number, side: 'right' | 'left' = 'right'): Promise<void> {
  const cur = store.activeTab
  if (!cur || cur.id === id) return
  const ok = side === 'right'
    ? await openPair(cur.id, id, { focus: cur.id })
    : await openPair(id, cur.id, { focus: cur.id })
  if (!ok) showToast(t('pair.cant'))
}
const compareDialog = ref<{ a?: number; b?: number } | null>(null)
function openCompare(b?: number): void {
  viewMenuOpen.value = false
  const cur = store.activeTab
  compareDialog.value = { a: cur?.kind === 'pdf' ? cur.id : undefined, b }
}
/** CompareDialog: open a file as a tab, resolve to its id once loaded */
async function openForCompare(path: string): Promise<number | null> {
  const before = store.activeTabId
  await openPath(path)
  const tab = store.tabs.find((x) => x.path === path) ?? store.activeTab
  if (before && store.tabs.some((x) => x.id === before)) store.activeTabId = before
  return tab && documents.has(tab.id) ? tab.id : null
}
/** dragging a tab onto the document area: left or right half */
const dropSide = ref<'left' | 'right' | null>(null)
function dragTabId(e: DragEvent): boolean {
  return !!e.dataTransfer?.types.includes('application/x-solopdf-tab')
}
function onDragOver(e: DragEvent): void {
  if (!dragTabId(e) || !splitAvailable.value || !pdfViewActive.value) return
  e.preventDefault()
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  dropSide.value = e.clientX > r.left + r.width / 2 ? 'right' : 'left'
}
function onDragLeave(e: DragEvent): void {
  const to = e.relatedTarget as Node | null
  if (!to || !(e.currentTarget as HTMLElement).contains(to)) dropSide.value = null
}
function onDrop(e: DragEvent): void {
  const side = dropSide.value
  dropSide.value = null
  if (!dragTabId(e) || !side) return
  e.preventDefault()
  const id = Number(e.dataTransfer!.getData('application/x-solopdf-tab'))
  if (id && id !== store.activeTabId && pairable(id)) void pairWith(id, side)
}

function jumpAfterLoad(tabId: number, jump: { page: number; annot?: string }): void {
  setTimeout(() => {
    const tab = store.tabs.find((x) => x.id === tabId)
    if (tab && tab.kind !== 'pdf') { tab.bookBlock = 0; tab.currentPage = jump.page; return }
    const ctrl = controllers.get(tabId)
    if (!ctrl) return
    if (jump.annot) ctrl.flashAnnotation(jump.annot)
    else ctrl.scrollToPage(jump.page)
  }, 350)
}

function hostFor(tabId: number): HTMLElement | null {
  return document.querySelector(`.pv-scroll[data-tab="${tabId}"]`)
}

async function pickAndOpen(): Promise<void> {
  const files = await platform().pickFiles()
  if (!files) return
  if (platform().kind === 'web') {
    // web mode: pickFiles returns the fixtures list; open the first not-yet-open
    const fresh = files.find((f) => !store.tabs.some((t) => t.path === f))
    if (fresh) await openPath(fresh)
    return
  }
  for (const f of files) await openPath(f)
}

function onCloseTab(id: number): void {
  const tab = store.tabs.find((t) => t.id === id)
  if (tab) savePosition(tab)
  if (preview.value?.tabId === id) preview.value = null
  forgetNav(id)
  closeTab(id)
}

// ── link / smart-reference preview ──
const preview = ref<{ tabId: number; req: PreviewRequest } | null>(null)
let previewHideTimer = 0
let previewHovered = false

/** controller → preview: a request shows it; null means the pointer left the
 *  link — hide after a grace period so the pointer can reach the popup */
function onLinkPreview(tabId: number, req: PreviewRequest | null): void {
  clearTimeout(previewHideTimer)
  if (req) {
    if (store.activeTabId !== tabId) return
    previewHovered = false
    preview.value = { tabId, req }
    return
  }
  if (!preview.value || preview.value.req.touch) return
  previewHideTimer = window.setTimeout(() => {
    if (!previewHovered && !preview.value?.req.touch) preview.value = null
  }, 250)
}
function onPreviewHover(inside: boolean): void {
  previewHovered = inside
  clearTimeout(previewHideTimer)
  if (!inside && preview.value && !preview.value.req.touch) {
    previewHideTimer = window.setTimeout(() => { if (!previewHovered) preview.value = null }, 200)
  }
}
/** a mouse preview is pinned to where the link WAS: scrolling retires it */
function onAnyScroll(): void {
  if (preview.value && !preview.value.req.touch && !previewHovered) preview.value = null
}
function followPreview(): void {
  const p = preview.value
  preview.value = null
  if (!p) return
  if (p.req.url) { void openExternal(p.req.url); return }
  if (p.req.dest) controllers.get(p.tabId)?.goToDest(p.req.dest)
}

async function openPreviewPaper(path: string, sideBySide: boolean): Promise<void> {
  preview.value = null
  if (sideBySide) {
    const id = await openForCompare(path)
    if (id) await pairWith(id, 'right')
    return
  }
  await openPath(path)
}

async function pinPreviewToSplit(): Promise<void> {
  const p = preview.value
  preview.value = null
  if (!p?.req.dest) return
  const tab = store.tabs.find((x) => x.id === p.tabId)
  if (!tab || tab.kind !== 'pdf' || tab.bookMode) return
  if (pairVisible.value) await closePair()
  if (!tab.split) {
    await openSplit(tab, store.settings.splitDir, (c) => wireController(tab, c))
  }
  const peer = splitControllers.get(tab.id)
  if (peer) peer.goToDest(p.req.dest)
}

// ── back / forward ──
const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
/** the tab whose history the keys/buttons act on: a PDF in page view */
function navTab(): TabState | undefined {
  const tab = store.activeTab
  return tab && tab.kind === 'pdf' && !tab.bookMode && controllers.has(tab.id) ? tab : undefined
}
const scrubState = ref<{ active: boolean; page: number; pct: number } | null>(null)

function scrubCalc(e: PointerEvent): { page: number; pct: number } | null {
  const tab = store.activeTab
  if (!tab || tab.kind !== 'pdf' || tab.numPages <= 1) return null
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
  const page = Math.max(1, Math.min(tab.numPages, Math.round(1 + ratio * (tab.numPages - 1))))
  return { page, pct: Math.round(ratio * 100) }
}

function onProgressDown(e: PointerEvent): void {
  const calc = scrubCalc(e)
  if (!calc) return
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  scrubState.value = { active: true, ...calc }
}

function onProgressMove(e: PointerEvent): void {
  const calc = scrubCalc(e)
  if (!calc) return
  if (scrubState.value?.active) {
    scrubState.value = { active: true, ...calc }
  } else if (e.pointerType === 'mouse') {
    scrubState.value = { active: false, ...calc }
  }
}

function onProgressUp(e: PointerEvent): void {
  const s = scrubState.value
  if (!s?.active) return
  const calc = scrubCalc(e) ?? s
  scrubState.value = null
  const tab = store.activeTab
  if (!tab || tab.kind !== 'pdf') return
  controllers.get(tab.id)?.scrollToPage(calc.page)
}

function onProgressLeave(): void {
  if (!scrubState.value?.active) scrubState.value = null
}

function navBack(): void { const tab = navTab(); if (tab) goBack(tab.id) }
function navForward(): void { const tab = navTab(); if (tab) goForward(tab.id) }
/** mouse buttons 4/5 (back/forward) — and keep the webview from navigating */
function onMouseNav(e: MouseEvent): void {
  if (e.button !== 3 && e.button !== 4) return
  e.preventDefault()
  if (e.type !== 'mouseup') return
  if (e.button === 3) navBack()
  else navForward()
}

/** phone pill: shown for a while after each jump */
const pillShown = ref(false)
let pillTimer = 0
const activeNav = computed(() => navState[store.activeTabId])
watch(() => activeNav.value?.at, (at) => {
  clearTimeout(pillTimer)
  pillShown.value = !!at && Date.now() - at < 10000
  if (pillShown.value) pillTimer = window.setTimeout(() => { pillShown.value = false }, 10000)
})
watch(() => store.activeTabId, () => { preview.value = null })

// ── highlight ──
async function highlightSelection(
  color: string,
  kind: AnnotationKind = 'highlight',
  note = '',
  selOverride?: SelectionInfo,
): Promise<void> {
  const sel = selOverride ?? selection.value
  const tab = store.activeTab
  if (!sel || !tab) return
  const mgr = annotManagers.get(tab.id)
  const ctrl = controllers.get(tab.id) // epub 标签页没有 controller
  if (!mgr) return
  // encrypted privacy prompt — once per doc
  if (tab.encrypted && !privacyAsked.has(tab.id)) {
    privacyAsked.add(tab.id)
    const strip = await new Promise<boolean>((resolve) => { privacyAsk.value = { resolve } })
    privacyAsk.value = null
    tab.stripExcerpts = strip
    mgr.stripExcerpts = strip
  }
  try {
    await mgr.addFromSelection(sel, color, note, kind)
    if (ctrl) ctrl.clearSelection()
    else { window.getSelection()?.removeAllRanges(); selection.value = null }
    showToast(t('app.highlighted', { file: mgr.sidecarLocation.split('/').pop()! }))
  } catch (err) {
    showToast(t('app.annotSaveFail', { msg: (err as Error).message }))
  }
}

/** popover ✎: mark the selection AND open the note editor for it */
const pendingNote = ref<{ color: string; kind: AnnotationKind; text: string } | null>(null)
function askNoteForSelection(color: string, kind: AnnotationKind): void {
  pendingNote.value = { color, kind, text: '' }
}
async function saveSelectionNote(): Promise<void> {
  const p = pendingNote.value
  if (!p) return
  pendingNote.value = null
  await highlightSelection(p.color, p.kind, p.text.trim())
}

function defineSelection(): void {
  const sel = selection.value
  if (!sel?.text.trim()) return
  dictWord.value = { word: sel.text.trim().slice(0, 40), anchor: sel.clientRect ?? null }
}

function translateSelection(): void {
  const sel = selection.value
  const tab = store.activeTab
  if (!sel?.text.trim() || !tab) return
  translateReq.value = {
    text: sel.text.trim().slice(0, 5000),
    anchor: sel.clientRect ?? null,
    sel: { ...sel, quads: sel.quads.map((q) => ({ ...q })) },
    tabId: tab.id,
  }
}

/** translation panel → a highlight of the original with the translation as its note */
async function addTranslationNote(translation: string): Promise<void> {
  const req = translateReq.value
  translateReq.value = null
  if (!req?.sel || store.activeTabId !== req.tabId) {
    showToast(t('tr.noSelection'))
    return
  }
  await highlightSelection(store.settings.defaultColor, 'highlight', translation, req.sel)
}

// ── Ask AI ──
const phoneLayout = (): boolean => isMobile() || window.innerWidth < 700

/** selection popover → "explain with AI": hand the passage to the panel */
function explainSelection(): void {
  const sel = selection.value
  const tab = store.activeTab
  if (!sel?.text.trim() || !tab) return
  aiState.pending = { tabId: tab.id, text: sel.text.trim().slice(0, 4000), page: sel.page }
  aiState.open = true
}

/**
 * A [p.N] citation was clicked. Page view: a real jump, recorded in the
 * back/forward history (⌥← returns). Book views move by page/chapter like a
 * bookmark does. On a phone the sheet steps aside so the page is visible.
 */
function aiGoto(page: number): void {
  const tab = store.activeTab
  if (!tab) return
  if (tab.kind === 'pdf' && !tab.bookMode) {
    const ctrl = controllers.get(tab.id)
    if (ctrl) jump(tab.id, () => { ctrl.scrollToPage(page); ctrl.settle() })
  } else {
    tab.currentPage = page
    tab.bookBlock = 0
  }
  if (phoneLayout()) aiState.open = false
}

function toggleAi(): void {
  aiState.open = !aiState.open
}

// the desktop panel narrows the reading area: re-fit like the sidebar does
watch(() => aiState.open, () => {
  if (phoneLayout()) return
  const tab = store.activeTab
  if (tab?.split) void relayoutPanes(tab)
  else void refitActive()
})

async function copySelection(textOverride?: string): Promise<void> {
  const text = textOverride ?? selection.value?.text
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    showToast(t('app.copied'))
  } catch {
    showToast(t('app.copyFail'))
  }
}

/** Right-click context menu on selected text (desktop): copy, annotate, and web search (Google / Baidu). */
const selMenu = ref<{ text: string; x: number; y: number } | null>(null)

function onViewerContextMenu(e: MouseEvent): void {
  if (isMobile() || tool.value !== 'none') return
  const text = selection.value?.text.trim() || window.getSelection()?.toString().trim() || ''
  if (!text) return
  e.preventDefault()
  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 230))
  const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 280))
  selMenu.value = { text, x, y }
}

function copySelMenu(): void {
  const text = selMenu.value?.text
  selMenu.value = null
  if (text) void copySelection(text)
}

function copySelAsMdQuote(): void {
  const text = selMenu.value?.text
  const page = selection.value?.page ?? store.activeTab?.currentPage ?? 1
  const tab = store.activeTab
  selMenu.value = null
  if (!text || !tab) return
  const link = `solopdf://open?file=${encodeURIComponent(tab.path)}&page=${page}`
  const quoted = text.split(/\r?\n/).map((l) => `> ${l}`).join('\n')
  const md = `${quoted}\n>\n> — [${tab.name}, p.${page}](${link})`
  void copySelection(md)
}

function searchSelectionWeb(engine: 'google' | 'scholar' | 'baidu'): void {
  const text = selMenu.value?.text
  selMenu.value = null
  if (!text) return
  const q = encodeURIComponent(text)
  const url = engine === 'google'
    ? `https://www.google.com/search?q=${q}`
    : engine === 'scholar'
      ? `https://scholar.google.com/scholar?q=${q}`
      : `https://www.baidu.com/s?wd=${q}`
  void openExternal(url)
}

const paletteCommands = computed<PaletteCommand[]>(() => {
  const tab = store.activeTab
  const isPdf = tab?.kind === 'pdf' && !tab.bookMode
  const cmds: PaletteCommand[] = [
    { id: 'act:open', group: 'action', icon: '📂', title: t('tab.open'), shortcut: '⌘O', run: () => void pickAndOpen() },
    { id: 'act:quickcite', group: 'action', icon: '❝', title: t('qc.title'), shortcut: '⌘⇧K', run: () => { quickCiteOpen.value = true } },
    { id: 'act:settings', group: 'action', icon: '⚙', title: t('tb.settings'), shortcut: '⌘,', run: () => { settingsOpen.value = true } },
    { id: 'act:sidebar', group: 'action', icon: '◧', title: t('tb.sidebar'), shortcut: '⌘B', run: () => { store.settings.sidebarOpen = !store.settings.sidebarOpen } },
    { id: 'act:libsearch', group: 'action', icon: '🔎', title: t('ls.title'), run: () => { librarySearchOpen.value = true } },
  ]
  if (tab) {
    cmds.push(
      { id: 'act:search', group: 'action', icon: '🔍', title: t('tb.search'), shortcut: '⌘F', run: () => { searchOpen.value = true } },
      { id: 'act:ai', group: 'action', icon: '✨', title: t('ai.title'), shortcut: '⌘J', run: () => toggleAi() },
      { id: 'act:bookmark', group: 'action', icon: '🔖', title: t('tb.bookmark'), shortcut: '⌘D', run: () => toggleBookmark() },
      { id: 'act:print', group: 'action', icon: '🖨', title: t('tb.print'), shortcut: '⌘P', run: () => void doPrint() },
      { id: 'act:fs', group: 'action', icon: '⤢', title: readingFs.value ? t('vm.exitFullscreen') : t('vm.fullscreen'), shortcut: 'F11', run: () => void setReadingFs(!readingFs.value) },
      { id: 'act:ruler', group: 'action', icon: '📏', title: t('ra.ruler'), shortcut: 'L', run: () => toggleRuler() },
    )
  }
  if (isPdf) {
    cmds.push(
      { id: 'act:split', group: 'action', icon: '◫', title: t('vm.split'), shortcut: '⌘\\', run: () => toggleSplit() },
      { id: 'act:present', group: 'action', icon: '▶', title: t('vm.present'), shortcut: 'F5', run: () => startPresentation() },
      { id: 'act:ocr', group: 'action', icon: '🔤', title: t('ocr.title'), run: () => { ocrOpen.value = true } },
      { id: 'act:doctools', group: 'action', icon: '🛠', title: t('dt.title'), run: () => { docToolsOpen.value = true } },
      { id: 'act:compare', group: 'action', icon: '⇆', title: t('cmp.title'), run: () => { compareDialog.value = { a: tab.id } } },
    )
  }
  return cmds
})

// ── bookmarks ──
const currentBookmark = computed(() => {
  void store.bookmarks
  const tab = store.activeTab
  return tab ? bookmarkAt(tab.path, tab.currentPage) : undefined
})

function toggleBookmark(): void {
  const tab = store.activeTab
  if (!tab) return
  const existing = bookmarkAt(tab.path, tab.currentPage)
  if (existing) {
    removeBookmark(tab.path, existing.at)
    showToast(t('app.bookmarkRemoved'))
    return
  }
  const ctrl = controllers.get(tab.id)
  addBookmark(tab.path, {
    page: tab.currentPage,
    block: tab.kind === 'pdf' && !tab.bookMode ? undefined : tab.bookBlock,
    ratio: ctrl?.getPosition().ratio,
    // a bookmark with no name is a page number you have to remember; default
    // to the page so the list is at least scannable
    label: t('app.bookmarkLabel', { page: labelOf(tab, tab.currentPage) }),
  })
  showToast(t('app.bookmarkAdded'))
}

function gotoBookmark(page: number, block?: number): void {
  const tab = store.activeTab
  if (!tab) return
  if (tab.bookMode || tab.kind !== 'pdf') {
    tab.currentPage = page
    if (block != null) tab.bookBlock = block
    return
  }
  const ctrl = controllers.get(tab.id)
  if (ctrl) jump(tab.id, () => { ctrl.scrollToPage(page); ctrl.settle() })
}

// ── focus refresh (external SoloMD edits) ──
function onFocus(): void {
  const tab = store.activeTab
  if (!tab) return
  void annotManagers.get(tab.id)?.refresh()
}

// ── undo / redo (annotation edits of the active document) ──
async function undoAnnot(dir: 'undo' | 'redo'): Promise<void> {
  const tab = store.activeTab
  const mgr = tab && annotManagers.get(tab.id)
  if (!mgr) return
  const r = dir === 'undo' ? await mgr.undo() : await mgr.redo()
  if (r.ok) showToast(t(dir === 'undo' ? 'un.undone' : 'un.redone', { action: undoLabelText(r.label) }))
  else if (r.reason === 'empty') showToast(t(dir === 'undo' ? 'un.nothingUndo' : 'un.nothingRedo'))
  else if (r.reason === 'conflict') showToast(t('un.conflict'))
  else if (r.reason === 'error') showToast(t('app.annotSaveFail', { msg: r.message ?? '' }))
}

/**
 * ⌘Z / ⇧⌘Z on macOS; Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z elsewhere. Returns
 * 'undo' | 'redo' for an undo chord, null otherwise. Text fields keep their
 * own native undo — the caller checks isTyping first.
 */
function undoChord(e: KeyboardEvent): 'undo' | 'redo' | null {
  if (e.altKey) return null
  const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod) return null
  const k = e.key.toLowerCase()
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
  if (k === 'y' && !IS_MAC && !e.shiftKey) return 'redo'
  return null
}

// ── keyboard ──
function onKey(e: KeyboardEvent): void {
  const mod = e.metaKey || e.ctrlKey
  const tab = store.activeTab
  const ctrl = tab ? controllers.get(tab.id) : undefined
  if (presenting.value) return // PresentationView owns the keyboard
  // modal dialogs: Esc closes them, and no reader shortcut (L, j/k, ⌘Z …)
  // fires behind them
  if (citeOpen.value || compareDialog.value) {
    if (e.key === 'Escape') { citeOpen.value = false; compareDialog.value = null }
    return
  }
  // full screen: F11 (Windows/Linux habit) or ⌃⌘F (macOS standard) — checked
  // before ⌘F so the macOS chord doesn't open search
  if (e.key === 'F11' || (e.metaKey && e.ctrlKey && e.key.toLowerCase() === 'f')) {
    e.preventDefault(); void setReadingFs(!readingFs.value); return
  }
  // presentation: F5 (PowerPoint/Keynote habit) or ⌘⇧P / Ctrl+Shift+P —
  // checked before ⌘P (print), which it would otherwise shadow
  if (e.key === 'F5' || (mod && e.shiftKey && e.key.toLowerCase() === 'p')) {
    e.preventDefault(); startPresentation(); return
  }
  // back/forward: ⌥←/⌥→ everywhere, ⌘[ / ⌘] on a Mac
  if (!isTyping(e) && !e.shiftKey) {
    const back = (e.altKey && !mod && e.key === 'ArrowLeft') || ((IS_MAC ? e.metaKey : e.ctrlKey) && e.key === '[')
    const fwd = (e.altKey && !mod && e.key === 'ArrowRight') || ((IS_MAC ? e.metaKey : e.ctrlKey) && e.key === ']')
    if (back || fwd) {
      if (navTab()) { e.preventDefault(); back ? navBack() : navForward() }
      return
    }
  }
  const chord = undoChord(e)
  if (chord) {
    if (isTyping(e) || !tab || !annotManagers.get(tab.id)) return
    e.preventDefault()
    void undoAnnot(chord)
    return
  }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); quickCiteOpen.value = !quickCiteOpen.value; return }
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); commandPaletteOpen.value = !commandPaletteOpen.value; return }
  if (mod && e.key === 'o') { e.preventDefault(); void pickAndOpen() }
  else if (mod && e.key === 'f') { e.preventDefault(); if (tab) searchOpen.value = true }
  else if (mod && e.key === 'w') { e.preventDefault(); if (tab) onCloseTab(tab.id) }
  else if (mod && e.key === 'p') { e.preventDefault(); void doPrint() }
  else if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); ctrl?.setZoom(ctrl.scale * 1.15) }
  else if (mod && e.key === '-') { e.preventDefault(); ctrl?.setZoom(ctrl.scale / 1.15) }
  else if (mod && e.key === '0') { e.preventDefault(); ctrl?.setZoom('width') }
  else if (mod && e.key === ',') { e.preventDefault(); settingsOpen.value = !settingsOpen.value }
  else if (mod && e.key === 'b') { e.preventDefault(); store.settings.sidebarOpen = !store.settings.sidebarOpen }
  else if (mod && e.key === 'd') { e.preventDefault(); toggleBookmark() }
  else if (mod && !e.shiftKey && e.key.toLowerCase() === 'j') { e.preventDefault(); if (tab) toggleAi() }
  else if (mod && e.key === '\\') {
    e.preventDefault()
    if (splitAvailable.value && tab?.kind === 'pdf' && !tab.bookMode) toggleSplit()
  }
  else if (!mod && !e.altKey && (e.key === 'l' || e.key === 'L') && !isTyping(e)) {
    if (rulerTarget.value.id) { e.preventDefault(); toggleRuler() }
  }
  else if (!mod && e.key === 'Escape') {
    // Esc peels one layer: an open panel first, then full-screen reading
    if (searchOpen.value || settingsOpen.value || viewMenuOpen.value || translateReq.value) {
      searchOpen.value = false; settingsOpen.value = false; viewMenuOpen.value = false; translateReq.value = null
    } else if (aiState.open) aiState.open = false
    else if (readingFs.value) void setReadingFs(false)
  }
  else if (!mod && tab && ctrl && !tab.bookMode && !isTyping(e)) {
    if (e.key === 'j' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); ctrl.turnPage(1) }
    else if (e.key === 'k' || e.key === 'PageUp') { e.preventDefault(); ctrl.turnPage(-1) }
    else if (e.key === 'ArrowRight' && ctrl.scrollMode === 'paged') { e.preventDefault(); ctrl.turnPage(1) }
    else if (e.key === 'ArrowLeft' && ctrl.scrollMode === 'paged') { e.preventDefault(); ctrl.turnPage(-1) }
    else if (e.key === 'Home') ctrl.scrollToPage(1)
    else if (e.key === 'End') ctrl.scrollToPage(tab.numPages)
    else if (e.key === 'r' || e.key === 'R') { rotateDoc(e.key === 'R' ? -90 : 90) }
    else if (e.key === 'a') { toggleAutoScroll() }
  }
}
function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable
}

function rotateDoc(delta: number): void {
  const tab = store.activeTab
  const ctrl = tab && controllers.get(tab.id)
  if (!tab || !ctrl) return
  ctrl.rotateBy(delta)
  saveDocPrefs(tab.path, {
    rotation: ctrl.rotation || undefined,
    pageRotations: Object.keys(ctrl.pageRotations()).length ? ctrl.pageRotations() : undefined,
  })
  store.docTick++
}

function toggleAutoScroll(): void {
  const tab = store.activeTab
  const ctrl = tab && controllers.get(tab.id)
  if (!ctrl) return
  if (ctrl.autoScrolling) ctrl.stopAutoScroll()
  else ctrl.setAutoScroll(store.settings.autoScrollSpeed)
  store.docTick++
}

async function saveFilledForm(): Promise<void> {
  const tab = store.activeTab
  const ctrl = tab && controllers.get(tab.id)
  if (!tab || !ctrl) return
  try {
    const bytes = await ctrl.saveFilled()
    const suggested = tab.name.replace(/\.pdf$/i, '') + '-filled.pdf'
    const dest = await platform().savePdf(suggested, bytes)
    if (dest) showToast(t('app.saved', { file: dest.split('/').pop()! }))
  } catch (err) {
    showToast(t('app.saveFail', { msg: (err as Error).message }))
  }
}

async function exportMd(): Promise<void> {
  const tab = store.activeTab
  const doc = tab && documents.get(tab.id)
  if (!tab || !doc) return
  try {
    const mgr = annotManagers.get(tab.id)
    const md = await exportMarkdown(doc, tab.name, mgr?.annotations ?? [])
    const suggested = tab.name.replace(/\.pdf$/i, '') + '.md'
    const dest = await platform().saveText(suggested, md)
    if (dest) showToast(t('app.exported', { file: dest.split('/').pop()! }))
  } catch (err) {
    showToast(t('app.exportFail', { msg: (err as Error).message }))
  }
}

// ── full-screen reading + presentation ──
/** hides tab bar / toolbar / sidebar around the PDF view; the layout
 *  (zoom, spread, scroll mode) stays exactly as it was */
const readingFs = ref(false)
const presenting = ref<{
  tabId: number
  page: number
  /** reading position to put back on exit, to the pixel */
  pos: { page: number; ratio: number }
} | null>(null)
const pdfViewActive = computed(() => {
  void store.docTick
  const tab = store.activeTab
  return !!tab && tab.kind === 'pdf' && !tab.bookMode && !tab.loadError && controllers.has(tab.id)
})
const chromeHidden = computed(() => readingFs.value && pdfViewActive.value)

// ── reading aids ──
/** the ruler reads text: the PDF view (either pane) or the reflowed book view */
const rulerTarget = computed(() => {
  void store.docTick
  const tab = store.activeTab
  if (!tab || tab.loadError || tab.kind === 'comic' || tab.kind === 'djvu') return { id: 0, book: false }
  return { id: tab.id, book: tab.bookMode || tab.kind !== 'pdf' }
})
function toggleRuler(): void {
  const a = store.settings.aids
  a.ruler = !a.ruler
  showToast(t(a.ruler ? 'ra.rulerOn' : 'ra.rulerOff'))
}
/** the loupe magnifies rendered PDF pages, on a desktop, with no tool armed */
const loupeEnabled = computed(() => !isMobile() && pdfViewActive.value && !presenting.value && tool.value === 'none')

/** re-fit after the chrome around the scroll host appears/disappears — no
 *  window resize event fires for that, and the position must survive it */
async function refitActive(): Promise<void> {
  if (pairVisible.value) { await relayoutPair(); return }
  const tab = store.activeTab
  const ctrl = tab && controllers.get(tab.id)
  if (!ctrl) return
  const pos = ctrl.getPosition()
  await nextTick()
  ctrl.onResize()
  ctrl.restorePosition(pos)
}

async function setReadingFs(on: boolean): Promise<void> {
  if (on === readingFs.value) return
  if (on && !pdfViewActive.value) return
  readingFs.value = on
  viewMenuOpen.value = false
  if (!presenting.value) void setWindowFullscreen(on)
  await refitActive()
}

function startPresentation(): void {
  const tab = store.activeTab
  const ctrl = tab && controllers.get(tab.id)
  if (!tab || !ctrl || tab.kind !== 'pdf' || presenting.value) return
  viewMenuOpen.value = false
  searchOpen.value = false
  selection.value = null
  if (ctrl.autoScrolling) { ctrl.stopAutoScroll(); store.docTick++ }
  // ask the controller, not tab.currentPage: that one trails the scroll by a frame
  const pos = ctrl.getPosition()
  presenting.value = { tabId: tab.id, page: pos.page, pos }
  setKeepAwake(true) // nobody wants the deck to dim mid-talk
  if (!readingFs.value) void setWindowFullscreen(true)
}

function stopPresentation(): void {
  const p = presenting.value
  if (!p) return
  presenting.value = null
  setKeepAwake(store.settings.keepAwake)
  if (!readingFs.value) void setWindowFullscreen(false)
  // the window changes size under the reading view as it leaves full
  // screen: put the reader back now, and again once the resize has landed
  const ctrl = controllers.get(p.tabId)
  if (!ctrl) return
  ctrl.restorePosition(p.pos)
  setTimeout(() => { if (controllers.get(p.tabId) === ctrl) ctrl.restorePosition(p.pos) }, 450)
}

// the window left full screen on its own (browser Esc, green button)
const unwatchFs = watchFullscreenExit(() => {
  if (presenting.value) stopPresentation()
  else if (readingFs.value) void setReadingFs(false)
})
// full screen belongs to the PDF view: switching to a book/comic tab ends it
watch(pdfViewActive, (on) => { if (!on && readingFs.value) void setReadingFs(false) })
watch(() => store.activeTabId, () => { if (presenting.value) stopPresentation() })

// ── 图书模式 ──
function toggleBookMode(): void {
  const tab = store.activeTab
  if (!tab || tab.kind !== 'pdf') return
  tab.bookMode = !tab.bookMode
  chromeReveal.value = false
  if (!tab.bookMode) {
    // 回原版式:跳到图书里读到的页
    selection.value = null
    controllers.get(tab.id)?.scrollToPage(tab.currentPage)
  }
}

// ── OCR ──
function onOcrDone(dest: string, kind: 'pdf' | 'md'): void {
  ocrOpen.value = false
  showToast(t('app.ocrDone', { file: dest.split('/').pop()! }))
  // open the searchable copy right away so the user can verify search/copy
  if (kind === 'pdf') void openPath(dest)
}

async function pickImageForOcr(): Promise<void> {
  if (isMobile()) {
    // iOS: a native file input surfaces the system sheet with 拍照 /
    // 照片图库 / 浏览 — camera capture included, no extra plugin needed
    // (requires NSCameraUsageDescription in Info.plist)
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async () => {
      const f = input.files?.[0]
      if (!f) return
      imageOcrBytes.value = { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name || 'photo.jpg' }
    }
    input.click()
    return
  }
  const { open } = await import('@tauri-apps/plugin-dialog')
  const sel = await open({
    multiple: false,
    filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg'] }],
  })
  if (typeof sel === 'string') imageOcrPath.value = sel
}

async function doPrint(): Promise<void> {
  const tab = store.activeTab
  const doc = tab && documents.get(tab.id)
  if (!tab || !doc) return
  showToast(t('app.printPrep'))
  try {
    await printDocument(doc, undefined, layerConfig(tab.id), {
      path: tab.path,
      name: tab.name,
      formsDirty: tab.formsDirty,
      encrypted: tab.encrypted,
    })
  } catch (err) {
    showToast(t('app.printFail', { msg: (err as Error).message }))
  }
}

// ── deep links (solopdf://open?file=…&page=…&annot=…) ──
function handleDeepLink(url: string): void {
  try {
    const u = new URL(url)
    if (u.protocol !== 'solopdf:') return
    const file = u.searchParams.get('file')
    const page = parseInt(u.searchParams.get('page') ?? '1', 10)
    const annot = u.searchParams.get('annot') ?? undefined
    if (file) void openPath(decodeURIComponent(file), { page, annot })
  } catch { /* malformed link — ignore */ }
}

// ── no-text-layer banner: show when current page has no text ──
let bannerTimer = 0
watch(
  () => [store.activeTabId, store.activeTab?.currentPage],
  () => {
    clearTimeout(bannerTimer)
    bannerTimer = window.setTimeout(() => {
      const tab = store.activeTab
      if (!tab) { noTextBanner.value = false; return }
      const pageEl = controllers.get(tab.id)?.pageElement(tab.currentPage)
      noTextBanner.value = pageEl?.getAttribute('data-has-text') === '0'
    }, 400)
  },
)

let resizeTimer = 0
function onResize(): void {
  clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => {
    for (const c of controllers.values()) c.onResize()
    for (const c of splitControllers.values()) c.onResize()
  }, 150)
}

// position autosave every 5s + on unload
let posTimer = 0
onMounted(async () => {
  await initStore()
  setAttachmentHost({ open: (p) => openPath(p), toast: showToast })
  // phones: sidebar starts closed regardless of persisted desktop preference
  if (window.innerWidth < 700) store.settings.sidebarOpen = false
  applyTheme()
  initWakeLock()
  setKeepAwake(store.settings.keepAwake)
  startStats()
  // a phone that lost its settings still has its books
  void platform().listImported().then((paths) => {
    for (const p of paths) addToLibrary(p)
  }).catch(() => {})
  window.addEventListener('keydown', onKey)
  window.addEventListener('focus', onFocus)
  window.addEventListener('resize', onResize)
  window.addEventListener('mousedown', onMouseNav)
  window.addEventListener('mouseup', onMouseNav)
  window.addEventListener('auxclick', onMouseNav)
  document.addEventListener('scroll', onAnyScroll, true)
  posTimer = window.setInterval(() => {
    const t = store.activeTab
    if (!t) return
    savePosition(t)
    // the other document of a visible pair is being read too
    const other = pairVisible.value ? store.tabs.find((x) => x.id === partnerOf(t.id)) : undefined
    if (other) savePosition(other)
  }, 5000)

  // E2E harness — used by browser tests and by the native debug bridge
  ;(window as any).__solopdf = {
    open: (name: string) =>
      openPath(name.startsWith('/') ? name : `/Volumes/Dev/code/pdf/test-fixtures/${name}`),
    openLink: (url: string) => handleDeepLink(url),
    store,
    controllers,
    splitControllers,
    toggleSplit,
    setSplit,
    focusPane: (pane: 0 | 1) => { const t = store.activeTab; if (t) focusPane(t, pane) },
    // two documents side by side + compare (viewer/pair.ts, compare.ts)
    pair,
    pairWith,
    openPair,
    closePair,
    setPairSync,
    focusPairTab,
    runCompare,
    compareSession,
    compareCurrent,
    gotoChange,
    stepChange,
    endCompare,
    openCompare,
    annotManagers,
    documents,
    printDocument,
    layers: await import('./layers'),
    attachments: await import('./attachments'),
    webDownloads: (await import('./platform/web')).webDownloads,
    exportMd,
    ocr: await import('./ocr'),
    openImageOcr: (p: string) => { imageOcrPath.value = p },
    toggleBookMode,
    ai: { state: aiState, module: await import('./ai'), explainSelection, goto: aiGoto, toggle: toggleAi },
    rotateDoc,
    toggleAutoScroll,
    toggleBookmark,
    highlightSelection,
    setReadingFs,
    readingFs,
    startPresentation,
    stopPresentation,
    presenting,
    importPdfAnnots,
    importBanner,
    undo: () => undoAnnot('undo'),
    redo: () => undoAnnot('redo'),
    toast: () => toast.value,
    setTool: (k: 'none' | 'note' | 'region' | DrawTool) => { tool.value = k },
    penState,
    openDocTools: () => { docToolsOpen.value = true },
    setReadAloud: (on: boolean) => { readAloud.value = on },
    lookupWord: (w: string) => { dictWord.value = { word: w, anchor: null } },
    translateSelection,
    translateText: (text: string) => { translateReq.value = { text, anchor: null, sel: null, tabId: store.activeTabId } },
    translateReq,
    setTranslateStub: async (on: boolean) => (await import('./translate')).setTranslateStub(on),
    openStats: () => { statsOpen.value = true },
    openLibrarySearch: () => { librarySearchOpen.value = true },
    readAloudRef: readAloud,
    tts: { speaker, startReading, stopReading },
    epubBooks,
    comicBooks,
    closeTab,
    navBack,
    navForward,
    navState,
    preview,
    followPreview,
    toggleRuler,
    ruler: {
      move: (dir: 1 | -1) => rulerRef.value?.move(dir),
      snapAt: (x: number, y: number) => rulerRef.value?.snapAt(x, y),
      info: () => rulerRef.value?.info(),
    },
    loupe: {
      show: (x: number, y: number) => loupeRef.value?.show(x, y),
      hide: () => loupeRef.value?.hide(),
      info: () => loupeRef.value?.info(),
    },
    openCite: () => { citeOpen.value = true },
    cite: () => citeRef.value,
    clipboard: clipboardLog,
  }

  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    // deep links + files passed by OS (file association / second instance)
    const { listen } = await import('@tauri-apps/api/event')
    // RunEvent::Opened delivers file:// URLs (Finder double-click, iOS Files
    // "open with") — both live (event) and buffered-at-cold-launch
    // (startup_files) arrivals need the same decode to a plain path
    const openOsFile = (f: string): void => {
      if (f.startsWith('solopdf://')) handleDeepLink(f)
      else if (f.startsWith('file://')) void openPath(decodeURIComponent(f.replace(/^file:\/\//, '')))
      // content:// (Android "open with") goes through openPath untouched —
      // the importer turns it into a path we own
      else void openPath(f)
    }
    // Android delivers "open with" through the deep-link plugin's URL event
    // rather than RunEvent::Opened, which only exists on Apple platforms.
    // getCurrent() covers the cold-launch case: the plugin reads the launch
    // intent in load(), which happens before this listener exists.
    if (/Android/i.test(navigator.userAgent)) {
      const dl = await import('@tauri-apps/plugin-deep-link')
      await dl.onOpenUrl((urls) => { for (const u of urls) openOsFile(u) }).catch(() => {})
      const launched = await dl.getCurrent().catch(() => null)
      for (const u of launched ?? []) openOsFile(u)
    }
    await listen<string[]>('solopdf://open-files', (e) => {
      for (const f of e.payload) openOsFile(f)
    })
    await listen<string>('solopdf://menu', (e) => {
      const tab = store.activeTab
      const ctrl = tab ? controllers.get(tab.id) : undefined
      switch (e.payload) {
        case 'open': void pickAndOpen(); break
        case 'print': void doPrint(); break
        case 'close-tab': if (tab) onCloseTab(tab.id); break
        case 'find': if (tab) searchOpen.value = true; break
        case 'settings': settingsOpen.value = !settingsOpen.value; break
        case 'zoom-in': ctrl?.setZoom(ctrl.scale * 1.15); break
        case 'zoom-out': ctrl?.setZoom(ctrl.scale / 1.15); break
        case 'zoom-fit': ctrl?.setZoom('width'); break
      }
    })
    const args = await invoke<string[]>('startup_files')
    for (const f of args) openOsFile(f)
    // Optional silent update check for non-store desktop builds (opt-in via Settings)
    if (store.settings.updateCheck) {
      setTimeout(async () => {
        const { isStoreBuild, checkForUpdate } = await import('./updater')
        if (isStoreBuild()) return
        const res = await checkForUpdate()
        if (res.status === 'update' && res.latest) {
          showToast(t('st.updateToast', { v: res.latest }))
        }
      }, 4000)
    }
    // debug bridge polling (only when app launched with SOLOPDF_DEBUG=1)
    if (await invoke<boolean>('debug_enabled')) {
      setInterval(async () => {
        const cmds = await invoke<[number, string][]>('debug_poll')
        for (const [id, js] of cmds) {
          let out: string
          try {
            const val = await new Function(`return (async () => { ${js} })()`)()
            out = typeof val === 'string' ? val : JSON.stringify(val) ?? 'undefined'
          } catch (e) {
            out = 'ERR: ' + String(e)
          }
          await invoke('debug_report', { id, result: out })
        }
      }, 200)
    }
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('focus', onFocus)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('mousedown', onMouseNav)
  window.removeEventListener('mouseup', onMouseNav)
  window.removeEventListener('auxclick', onMouseNav)
  document.removeEventListener('scroll', onAnyScroll, true)
  unwatchFs()
  stopStats()
  clearTimeout(resizeTimer)
  clearInterval(posTimer)
})

watch(() => store.settings.keepAwake, (on) => setKeepAwake(on))
// speech that keeps reading a document you navigated away from is a bug
watch(() => store.activeTabId, () => { readAloud.value = false })

// zoom / dark-pdf / layout propagation
watch(() => store.settings.darkPdf, (m) => {
  for (const c of controllers.values()) c.setDarkPdf(m)
  for (const c of splitControllers.values()) c.setDarkPdf(m)
})
watch(() => store.settings.theme, () => {
  for (const c of controllers.values()) c.setDarkPdf(store.settings.darkPdf)
  for (const c of splitControllers.values()) c.setDarkPdf(store.settings.darkPdf)
})
watch(() => store.settings.scrollMode, (m) => {
  for (const c of controllers.values()) c.setScrollMode(m)
})
watch(() => [store.settings.spread, store.settings.coverAlone] as const, ([sp, ca]) => {
  for (const c of controllers.values()) c.setSpread(sp, ca)
})
// the sidebar squeezes the content area on desktop: re-fit split panes
watch(() => store.settings.sidebarOpen, () => {
  const tab = store.activeTab
  if (tab?.split) void relayoutPanes(tab)
  if (pairVisible.value) void relayoutPair()
})
</script>

<template>
  <div class="app" :class="{ 'reading-fs': chromeHidden }">
    <TabBar
      v-if="(!store.activeTab?.bookMode || chromeReveal) && !chromeHidden"
      @new="pickAndOpen"
      @close="onCloseTab"
      @pair="(id) => pairWith(id)"
      @compare="(id) => openCompare(id)"
      @unpair="closePair()"
    />
    <div class="app-main" :class="{ 'ask-open': aiState.open && !!store.activeTab && !chromeHidden && !phoneLayout() }">
      <div
        v-if="store.settings.sidebarOpen && store.activeTab && store.activeTab.kind === 'pdf' && !chromeHidden"
        class="sidebar-backdrop"
        @click="store.settings.sidebarOpen = false"
      ></div>
      <Sidebar
        v-if="store.settings.sidebarOpen && store.activeTab && store.activeTab.kind === 'pdf' && !chromeHidden"
        :importing="importing"
        @goto="gotoBookmark"
        @import-pdf="importPdfAnnots"
        @toast="showToast"
      />
      <div
        class="app-content"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <Toolbar
          v-if="store.activeTab && store.activeTab.kind === 'pdf' && (!store.activeTab.bookMode || chromeReveal) && !chromeHidden"
          @search="searchOpen = !searchOpen"
          @settings="settingsOpen = true"
          @print="doPrint"
          @save-filled="saveFilledForm"
          @export-md="exportMd"
          @ocr="ocrOpen = true"
          @book="toggleBookMode"
          @view="viewMenuOpen = !viewMenuOpen"
          @rotate="rotateDoc(90)"
          @bookmark="toggleBookmark"
          @doc-tools="docToolsOpen = true"
          @speak="readAloud = !readAloud"
          @undo="undoAnnot('undo')"
          @redo="undoAnnot('redo')"
          @split="toggleSplit()"
          @cite="citeOpen = true"
          @ai="toggleAi"
          :ai-open="aiState.open"
          :speaking="readAloud"
          @tool="onToolButton"
          :bookmarked="!!currentBookmark"
          :tool="tool"
        />
        <LibraryView
          v-if="!store.tabs.length"
          @pick="pickAndOpen"
          @open="openPath"
          @ocr-image="pickImageForOcr"
          @images-to-pdf="imagesToPdfOpen = true"
          @search="librarySearchOpen = true"
          @ask-multi="(paths) => { multiAskPaths = paths }"
          @settings="settingsOpen = true"
          @toast="showToast"
        />
        <!-- display:contents until two documents are side by side (pair.ts) -->
        <div
          class="pv-stage"
          :class="pairVisible && pair ? ['pv-pair', `pv-pair-${pair.dir}`] : null"
          :style="pairVisible && pair ? { '--pair-ratio': pair.ratio } : undefined"
          @contextmenu="onViewerContextMenu"
        >
        <template v-for="tab in store.tabs" :key="tab.id">
          <div
            v-show="(tab.id === store.activeTabId || pairShown(tab.id)) && !tab.bookMode"
            class="pv-panes"
            :class="[
              tab.split ? ['pv-split', `pv-split-${tab.split.dir}`] : null,
              pairShown(tab.id) ? [pair?.a === tab.id ? 'pv-slot-a' : 'pv-slot-b', { 'pv-pair-focused': tab.id === store.activeTabId }] : null,
            ]"
            :style="tab.split ? { '--split-ratio': tab.split.ratio } : undefined"
            :data-pane-tab="tab.id"
            @pointerdown.capture="focusPairTab(tab.id); noteDriver(tab.id)"
            @wheel.passive="noteDriver(tab.id)"
            @touchstart.passive="noteDriver(tab.id)"
          >
            <div
              class="pv-scroll"
              :class="{ 'pv-focused': tab.split?.focus === 0 }"
              :data-tab="tab.id"
              @pointerdown.capture="focusPane(tab, 0)"
            >
              <div v-if="tab.loadError" class="welcome">
                <h1>{{ t('app.cantOpen') }}</h1>
                <p>{{ tab.loadError }}</p>
                <button class="open-btn" @click="onCloseTab(tab.id)">{{ t('app.closeTab') }}</button>
              </div>
            </div>
            <template v-if="tab.split">
              <div
                class="pv-divider"
                role="separator"
                :aria-orientation="tab.split.dir === 'row' ? 'vertical' : 'horizontal'"
                :title="t('sp.dragTip')"
                @pointerdown="startDividerDrag(tab, $event)"
                @dblclick="tab.split.ratio = 0.5; relayoutPanes(tab)"
              ></div>
              <div
                class="pv-scroll pv-split-pane"
                :class="{ 'pv-focused': tab.split.focus === 1 }"
                :data-split-tab="tab.id"
                @pointerdown.capture="focusPane(tab, 1)"
              ></div>
            </template>
            <div v-if="pairShown(tab.id)" class="pv-pair-label" @pointerdown.stop>
              <span v-if="compareFor(tab.id)" class="cmp-tag" :class="compareSession?.a === tab.id ? 'cmp-tag-a' : 'cmp-tag-b'">
                {{ compareSession?.a === tab.id ? t('cmp.tagOld') : t('cmp.tagNew') }}
              </span>
              <span class="pv-pair-name" :title="tab.path">{{ tab.name }}</span>
              <button
                v-if="pair?.b === tab.id"
                class="pv-pair-close"
                :title="t('sp.closePair')"
                @click.stop="closePair()"
              >×</button>
            </div>
            <!-- last child: the split layout keys off :first-child; inside the
                 panes so it sits under the toolbar at any toolbar height -->
            <div v-if="importBanner && tab.id === store.activeTabId" class="import-banner" role="status">
              <span class="ib-text">{{ t('imp.banner', { n: importBanner }) }}</span>
              <button class="ib-go" :disabled="importing" @click="importPdfAnnots">{{ t('imp.action') }}</button>
              <button class="ib-close" :title="t('imp.dismiss')" :aria-label="t('imp.dismiss')" @click="dismissImport">✕</button>
            </div>
          </div>
          <ComicView
            v-if="tab.kind === 'comic' || tab.kind === 'djvu' || tab.kind === 'tiff'"
            v-show="tab.id === store.activeTabId"
            :tab-id="tab.id"
            @chrome="chromeReveal = !chromeReveal"
            @ocr="(bytes: Uint8Array, name: string) => { imageOcrBytes = { bytes, name } }"
          />
          <BookView
            v-else-if="tab.bookMode"
            v-show="tab.id === store.activeTabId"
            :tab-id="tab.id"
            :source="tab.kind === 'mobi' || tab.kind === 'fb2' ? 'epub' : tab.kind"
            @selection="(s) => { selection = s; selOwner = null }"
            @ocr="ocrOpen = true"
            @search="searchOpen = true"
            @chrome="chromeReveal = !chromeReveal"
            @undo="undoAnnot('undo')"
            @redo="undoAnnot('redo')"
            @ai="toggleAi"
          />
        </template>
          <div
            v-if="pairVisible && pair"
            class="pv-divider pv-pair-divider"
            role="separator"
            :aria-orientation="pair.dir === 'row' ? 'vertical' : 'horizontal'"
            :title="t('sp.dragTip')"
            @pointerdown="startPairDividerDrag($event)"
            @dblclick="pair.ratio = 0.5; relayoutPair()"
          ></div>
        </div>
        <div v-if="dropSide" class="pair-drop" :class="`pair-drop-${dropSide}`">
          <span>{{ dropSide === 'right' ? t('tab.dropRight') : t('tab.dropLeft') }}</span>
        </div>
        <div v-if="noTextBanner" class="notext-banner">
          {{ t('app.noTextLayer') }}
          <button v-if="isTauri()" class="banner-ocr-btn" @click="ocrOpen = true">{{ t('app.ocrBanner') }}</button>
        </div>
        <SearchBar v-if="searchOpen && store.activeTab" @close="searchOpen = false" @toast="showToast" />
        <div
          v-if="store.activeTab && store.activeTab.kind === 'pdf' && !store.activeTab.bookMode && store.activeTab.numPages > 1"
          class="pv-progress"
          :class="{ 'is-scrubbing': scrubState?.active }"
          role="progressbar"
          :aria-valuemin="1"
          :aria-valuemax="store.activeTab.numPages"
          :aria-valuenow="scrubState?.active ? scrubState.page : store.activeTab.currentPage"
          @pointerdown="onProgressDown"
          @pointermove="onProgressMove"
          @pointerup="onProgressUp"
          @pointercancel="onProgressLeave"
          @pointerleave="onProgressLeave"
        >
          <div
            v-if="scrubState"
            class="pv-progress-bubble"
            :style="{ left: `${Math.min(92, Math.max(8, scrubState.pct))}%` }"
          >
            {{ scrubState.page }} / {{ store.activeTab.numPages }} · {{ scrubState.pct }}%
          </div>
          <div
            class="pv-progress-fill"
            :style="{ width: `${scrubState?.active ? scrubState.pct : Math.min(100, Math.max(0, (store.activeTab.currentPage / store.activeTab.numPages) * 100))}%` }"
          ></div>
        </div>
        <button
          v-if="pillShown && activeNav?.back && navTab()"
          class="nav-pill"
          :title="t('nav.backTip')"
          @click="navBack()"
        >← {{ t('nav.back') }}</button>
        <button
          v-if="chromeHidden"
          class="fs-exit-btn"
          :title="t('fs.exit')"
          @click="setReadingFs(false)"
        >⤡</button>
      </div>
      <AskPanel
        v-if="aiState.open && store.activeTab && !chromeHidden"
        @close="aiState.open = false"
        @goto="aiGoto"
        @toast="showToast"
        @settings="settingsOpen = true"
        @undo="undoAnnot('undo')"
      />
    </div>

    <ReadingRuler
      ref="rulerRef"
      :tab-id="rulerTarget.id"
      :book="rulerTarget.book"
      :disabled="!!presenting"
    />
    <MagnifierLoupe ref="loupeRef" :tab-id="store.activeTabId" :enabled="loupeEnabled" />

    <HighlightPopover
      v-if="selection && tool === 'none' && !translateReq && !selMenu"
      :selection="selection"
      @pick="highlightSelection"
      @note="askNoteForSelection"
      @copy="copySelection()"
      @define="defineSelection"
      @translate="translateSelection"
      :explain="store.settings.ai.enabled && aiSupported(store.activeTab?.kind)"
      @explain="explainSelection"
    />

    <div v-if="selMenu" class="tab-menu-mask" @click="selMenu = null" @contextmenu.prevent="selMenu = null">
      <div class="tab-menu" :style="{ left: `${selMenu.x}px`, top: `${selMenu.y}px` }" @click.stop @mousedown.prevent>
        <div class="tab-menu-title">{{ selMenu.text }}</div>
        <button @click="copySelMenu">⧉ {{ t('hl.copy') }}</button>
        <button @click="copySelAsMdQuote">❝ {{ t('hl.copyMdQuote') }}</button>
        <button v-if="selection" @click="selMenu = null; void highlightSelection(store.settings.defaultColor, 'highlight')">▮ {{ t('hl.kind.highlight') }}</button>
        <button v-if="selection" @click="selMenu = null; defineSelection()">📖 {{ t('hl.define') }}</button>
        <button v-if="selection" @click="selMenu = null; translateSelection()">{{ t('hl.translateGlyph') }} {{ t('hl.translate') }}</button>
        <button v-if="selection && store.settings.ai.enabled && aiSupported(store.activeTab?.kind)" @click="selMenu = null; explainSelection()">AI {{ t('ai.explain') }}</button>
        <div class="tab-menu-sep" />
        <button @click="searchSelectionWeb('google')">🔍 {{ t('hl.searchGoogle') }}</button>
        <button @click="searchSelectionWeb('scholar')">🎓 {{ t('hl.searchScholar') }}</button>
        <button @click="searchSelectionWeb('baidu')">🔍 {{ t('hl.searchBaidu') }}</button>
      </div>
    </div>

    <TranslatePopup
      v-if="translateReq"
      :text="translateReq.text"
      :anchor="translateReq.anchor"
      @close="translateReq = null"
      @toast="showToast"
      @add-note="addTranslationNote"
      @define="(w) => { translateReq = null; dictWord = { word: w, anchor: null } }"
      @settings="translateReq = null; settingsOpen = true"
    />

    <DictPopup
      v-if="dictWord"
      :word="dictWord.word"
      :anchor="dictWord.anchor"
      @close="dictWord = null"
      @toast="showToast"
    />

    <LinkPreview
      v-if="preview && preview.tabId === store.activeTabId"
      :req="preview.req"
      :tab-id="preview.tabId"
      @follow="followPreview"
      @close="preview = null"
      @hover="onPreviewHover"
      @open-paper="openPreviewPaper"
      @pin-split="pinPreviewToSplit"
      @toast="showToast"
    />
    <QuickCiteModal
      v-if="quickCiteOpen"
      @close="quickCiteOpen = false"
      @open="(p) => openPath(p)"
      @toast="showToast"
    />
    <CommandPalette
      v-if="commandPaletteOpen"
      :commands="paletteCommands"
      @close="commandPaletteOpen = false"
      @open-path="(p) => openPath(p)"
      @switch-tab="(id) => { store.activeTabId = id }"
      @goto-page="aiGoto"
    />
    <MultiAskModal
      v-if="multiAskPaths"
      :paths="multiAskPaths"
      @close="multiAskPaths = null"
      @open-at="openPaperAtPage"
      @toast="showToast"
      @settings="settingsOpen = true"
    />

    <AnnotToolLayer
      v-if="(tool === 'note' || tool === 'region') && store.activeTab && store.activeTab.kind === 'pdf' && !store.activeTab.bookMode"
      :tab-id="store.activeTab.id"
      :tool="tool"
      @cancel="tool = 'none'"
      @done="(m) => { tool = 'none'; showToast(m) }"
    />
    <DrawToolLayer
      v-if="drawTool && store.activeTab && store.activeTab.kind === 'pdf' && !store.activeTab.bookMode"
      :key="store.activeTab.id"
      :tab-id="store.activeTab.id"
      :tool="drawTool"
      @switch="switchDrawTool"
      @cancel="tool = 'none'"
      @toast="showToast"
    />
    <DrawSelect
      v-if="tool === 'none' && store.activeTab && store.activeTab.kind === 'pdf' && !store.activeTab.bookMode && !store.activeTab.loadError"
      :key="'sel' + store.activeTab.id"
      :tab-id="store.activeTab.id"
      @toast="showToast"
    />

    <div v-if="pendingNote" class="modal-mask" @click.self="pendingNote = null">
      <div class="modal at-editor">
        <h3>{{ t('at.noteTitle') }}</h3>
        <textarea
          v-model="pendingNote.text"
          :placeholder="t('at.placeholder')"
          rows="4"
          autofocus
          @keydown.enter.meta="saveSelectionNote()"
        ></textarea>
        <div class="modal-actions">
          <button @click="pendingNote = null">{{ t('at.cancel') }}</button>
          <button class="primary" @click="saveSelectionNote()">{{ t('at.save') }}</button>
        </div>
      </div>
    </div>

    <PasswordDialog
      v-if="pwRequest"
      :retry="pwRequest.retry"
      @submit="(pw) => pwRequest!.resolve(pw)"
      @cancel="pwRequest!.resolve(null)"
    />

    <div v-if="privacyAsk" class="modal-mask">
      <div class="modal">
        <h3>{{ t('pv.title') }}</h3>
        <p class="modal-note">{{ t('pv.body') }}</p>
        <div class="modal-actions">
          <button @click="privacyAsk!.resolve(true)">{{ t('pv.strip') }}</button>
          <button class="primary" @click="privacyAsk!.resolve(false)">{{ t('pv.normal') }}</button>
        </div>
      </div>
    </div>

    <ViewMenu
      v-if="viewMenuOpen && store.activeTab && store.activeTab.kind === 'pdf'"
      :reading-fs="readingFs"
      @close="viewMenuOpen = false"
      @toast="showToast"
      @split="setSplit"
      @pair="(id) => { viewMenuOpen = false; pairWith(id) }"
      @compare="openCompare()"
      @fullscreen="setReadingFs(!readingFs)"
      @present="startPresentation"
      @cite="viewMenuOpen = false; citeOpen = true"
    />
    <PresentationView
      v-if="presenting"
      :key="presenting.tabId"
      :tab-id="presenting.tabId"
      :start-page="presenting.page"
      @exit="stopPresentation"
    />
    <ReadAloudBar v-if="readAloud && store.activeTab" @close="readAloud = false" />

    <DocTools
      v-if="docToolsOpen && store.activeTab && store.activeTab.kind === 'pdf'"
      @close="docToolsOpen = false"
      @toast="showToast"
      @open="(p) => { docToolsOpen = false; void openPath(p) }"
    />
    <LibrarySearch
      v-if="librarySearchOpen"
      @close="librarySearchOpen = false"
      @toast="showToast"
      @open="(p, page, annot) => { librarySearchOpen = false; void openPath(p, { page, annot }) }"
    />
    <CitePanel
      v-if="citeOpen && store.activeTab && documents.has(store.activeTab.id)"
      ref="citeRef"
      @close="citeOpen = false"
      @toast="showToast"
    />
    <CompareDialog
      v-if="compareDialog"
      :initial-a="compareDialog.a"
      :initial-b="compareDialog.b"
      :opener="openForCompare"
      @close="compareDialog = null"
      @toast="showToast"
    />
    <StatsPanel v-if="statsOpen" @close="statsOpen = false" @toast="showToast" />
    <SettingsPanel
      v-if="settingsOpen"
      @close="settingsOpen = false"
      @stats="settingsOpen = false; statsOpen = true"
    />
    <OcrDialog v-if="ocrOpen && store.activeTab" @close="ocrOpen = false" @done="onOcrDone" />
    <ImageOcrDialog
      v-if="imageOcrPath"
      :path="imageOcrPath"
      @close="imageOcrPath = ''"
      @toast="showToast"
    />
    <ImagesToPdfModal
      v-if="imagesToPdfOpen"
      @close="imagesToPdfOpen = false"
      @open="(p) => openPath(p)"
      @toast="showToast"
    />
    <ImageOcrDialog
      v-if="imageOcrBytes"
      :bytes="imageOcrBytes.bytes"
      :name="imageOcrBytes.name"
      @close="imageOcrBytes = null"
      @toast="showToast"
    />
    <div v-if="toast" class="toast">{{ toast }}</div>
  </div>
</template>
