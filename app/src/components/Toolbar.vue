<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { store, controllers, annotManagers, labelOf } from '../store'
import { resolvePageInput } from '@solopdf/core'
import { undoLabelText } from '../annotations/manager'
import { isMobile, isTauri } from '../platform'
import { t } from '../i18n'
import { navState, jump, goBack, goForward } from '../nav'
import { isDrawTool, TOOL_GLYPH, type DrawTool } from '../annotations/drawing'
import { splitAvailable } from '../viewer/split'

defineProps<{ bookmarked?: boolean; tool?: 'none' | 'note' | 'region' | DrawTool; speaking?: boolean; aiOpen?: boolean }>()
defineEmits<{
  search: []; settings: []; print: []; saveFilled: []; exportMd: []; ocr: []
  book: []; view: []; rotate: []; bookmark: []; tool: [kind: 'note' | 'region' | 'draw']; docTools: []; speak: []
  undo: []; redo: []; split: []; cite: []; ai: []
}>()

const tab = computed(() => store.activeTab)
const ctrl = computed(() => { void store.docTick; return tab.value ? controllers.get(tab.value.id) : undefined })
const nav = computed(() => (tab.value ? navState[tab.value.id] : undefined))
/** the page box shows the PRINTED label ("xii"); typing takes a label or a
 *  physical number (resolvePageInput has the precedence rules) */
// the manager is a plain object: its history is not reactive, but every
// write/undo bumps docTick, so these read it directly (a computed that only
// returns the same manager again would never re-trigger)
const undoState = computed(() => {
  void store.docTick
  const m = tab.value ? annotManagers.get(tab.value.id) : undefined
  const u = m?.nextUndo
  const r = m?.nextRedo
  return {
    canUndo: !!m?.canUndo,
    canRedo: !!m?.canRedo,
    undoTip: t('un.undo') + (u ? ' · ' + undoLabelText(u) : ''),
    redoTip: t('un.redo') + (r ? ' · ' + undoLabelText(r) : ''),
  }
})
const pageInput = ref('1')
const shownLabel = computed(() => (tab.value ? labelOf(tab.value, tab.value.currentPage) : '1'))
watch(shownLabel, (l) => { pageInput.value = l }, { immediate: true })
/** labelled docs show the physical position as a secondary "(35 / 400)" */
const labelled = computed(() => !!tab.value?.pageLabels)

// Enter jumps itself instead of relying on the blur it triggers: blur() on an
// input in an unfocused window fires no blur event. The blur that may follow
// finds the page already reached and does nothing.
function gotoPage(e: Event): void {
  const tb = tab.value
  const c = ctrl.value
  const el = e.target as HTMLInputElement
  if (!tb || !c) return
  // read the element, not the model: IME commits can land without an input event
  const n = resolvePageInput(el.value, tb.pageLabels, tb.numPages)
  // a real page change is a jump: it goes on the back/forward history
  if (n && n !== tb.currentPage) jump(tb.id, () => { c.scrollToPage(n); c.settle() })
  // on a miss (or a jump that lands on the same page / left side of a spread)
  // put the landed label back — on the element too, since the model may already
  // hold that same string
  pageInput.value = el.value = labelOf(tb, tb.currentPage)
}
function zoom(dir: 1 | -1): void {
  ctrl.value?.setZoom((ctrl.value.scale) * (dir > 0 ? 1.15 : 1 / 1.15))
}

// ── horizontal overflow cues (left/right arrows + one-time discoverability hint) ──
const barEl = ref<HTMLDivElement>()
const canLeft = ref(false)
const canRight = ref(false)
const showScrollHint = ref(false)
const moreOpen = ref(false)
let ro: ResizeObserver | null = null
let hintTimer: number | undefined

const HINT_KEY = 'solopdf.tbScrollHinted'

function updateOverflow(): void {
  const el = barEl.value
  if (!el) { canLeft.value = false; canRight.value = false; return }
  const max = el.scrollWidth - el.clientWidth
  canLeft.value = el.scrollLeft > 4
  canRight.value = max > 4 && el.scrollLeft < max - 4
  if (canRight.value && !showScrollHint.value && !localStorage.getItem(HINT_KEY)) {
    showScrollHint.value = true
    localStorage.setItem(HINT_KEY, '1')
    clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => { showScrollHint.value = false }, 5500)
  }
}

function dismissHint(): void {
  if (showScrollHint.value) {
    showScrollHint.value = false
    clearTimeout(hintTimer)
  }
}

function scrollBar(dir: -1 | 1): void {
  const el = barEl.value
  if (!el) return
  dismissHint()
  el.scrollBy({ left: dir * Math.max(180, el.clientWidth * 0.55), behavior: 'smooth' })
}

function onBarWheel(e: WheelEvent): void {
  const el = barEl.value
  if (!el || (!canLeft.value && !canRight.value)) return
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    e.preventDefault()
    el.scrollLeft += e.deltaY
    dismissHint()
  }
}

onMounted(() => {
  void nextTick(updateOverflow)
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => updateOverflow())
    if (barEl.value) ro.observe(barEl.value)
  }
  window.addEventListener('resize', updateOverflow)
})

watch(() => [tab.value?.id, store.docTick], () => {
  void nextTick(() => {
    if (ro && barEl.value) { ro.disconnect(); ro.observe(barEl.value) }
    updateOverflow()
  })
})

onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('resize', updateOverflow)
  clearTimeout(hintTimer)
})
</script>

<template>
  <div class="toolbar-wrap" v-if="tab">
    <button
      v-if="canLeft"
      class="tb-scroll-btn tb-scroll-left"
      :title="t('tb.scrollLeft')"
      :aria-label="t('tb.scrollLeft')"
      @click="scrollBar(-1)"
    >‹</button>
    <div
      ref="barEl"
      class="toolbar"
      @scroll="updateOverflow(); dismissHint()"
      @wheel="onBarWheel"
    >
    <button class="sidebar-btn tb-icon-btn" :title="t('tb.sidebar')" @click="store.settings.sidebarOpen = !store.settings.sidebarOpen">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><rect x="2" y="3" width="14" height="12" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 3v12" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
    <div class="sep" />
    <button v-if="nav?.back" class="nav-back" :title="t('nav.backTip')" @click="goBack(tab.id)">↩</button>
    <button v-if="nav?.fwd" class="nav-fwd" :title="t('nav.forwardTip')" @click="goForward(tab.id)">↪</button>
    <div class="page-nav">
      <button :title="t('tb.prev')" @click="ctrl?.turnPage(-1)">‹</button>
      <input
        v-model="pageInput"
        class="page-box"
        :class="{ labelled }"
        :inputmode="labelled ? 'text' : 'numeric'"
        enterkeyhint="go"
        :title="labelled ? t('tb.pageLabelTip') : ''"
        @focus="($event.target as HTMLInputElement).select()"
        @keydown.enter="gotoPage($event); ($event.target as HTMLInputElement).blur()"
        @blur="gotoPage"
      />
      <span v-if="labelled" class="page-phys">({{ tab.currentPage }} / {{ tab.numPages }})</span>
      <span v-else class="page-phys">/ {{ tab.numPages }}</span>
      <button :title="t('tb.next')" @click="ctrl?.turnPage(1)">›</button>
    </div>
    <div class="sep" />
    <button :title="t('tb.zoomOut')" @click="zoom(-1)">−</button>
    <button :title="t('tb.zoomIn')" @click="zoom(1)">+</button>
    <button class="tb-hide-mobile" :title="t('tb.fitWidthTip')" @click="ctrl?.setZoom('width')">{{ t('tb.fitWidth') }}</button>
    <button class="tb-hide-mobile" :title="t('tb.fitPageTip')" @click="ctrl?.setZoom('page')">{{ t('tb.fitPage') }}</button>
    <button class="rotate-btn tb-hide-mobile" :title="t('tb.rotate')" @click="$emit('rotate')"><svg class="rot-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.46-3.54" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12.5 1.5v3.5H9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <button
      class="view-btn"
      :class="{ active: ctrl?.autoScrolling }"
      :title="t('tb.viewTip')"
      @click="$emit('view')"
    >{{ t('tb.view') }}</button>
    <button
      v-if="splitAvailable && !tab.bookMode"
      class="split-btn tb-hide-mobile"
      :class="{ active: !!tab.split }"
      :title="t('tb.splitTip')"
      @click="$emit('split')"
    >{{ tab.split?.dir === 'col' ? '⬒' : '◫' }}</button>
    <div class="sep tb-hide-mobile" />
    <button class="tb-icon-btn tb-hide-mobile" :class="{ active: bookmarked }" :title="t('tb.bookmark')" @click="$emit('bookmark')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M5 2.5h8a1 1 0 0 1 1 1v12l-5-3-5 3v-12a1 1 0 0 1 1-1Z" :fill="bookmarked ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
    </button>
    <button class="tb-icon-btn tb-hide-mobile" :class="{ active: tool === 'note' }" :title="t('tb.noteTool')" @click="$emit('tool', 'note')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M3 4.5A2 2 0 0 1 5 2.5h8a2 2 0 0 1 2 2v6.2L11.2 14.5H5a2 2 0 0 1-2-2v-8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M11 14.5V11a.5.5 0 0 1 .5-.5H15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
    </button>
    <button class="tb-icon-btn tb-hide-mobile" :class="{ active: tool === 'region' }" :title="t('tb.regionTool')" @click="$emit('tool', 'region')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.6 2"/></svg>
    </button>
    <!-- one button for the whole drawing group: pen, eraser, text box,
         shapes — the tools themselves live in the draw bar it opens -->
    <button
      class="draw-btn tb-icon-btn"
      :class="{ active: tool && isDrawTool(tool) }"
      :title="t('tb.drawTool')"
      @click="$emit('tool', 'draw')"
    >
      <span v-if="tool && isDrawTool(tool)">{{ TOOL_GLYPH[tool] }}</span>
      <svg v-else viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M12.6 2.8a1.7 1.7 0 0 1 2.4 2.4L6.2 14l-3.2.8.8-3.2 8.8-8.8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
    </button>
    <span class="undo-group tb-hide-mobile">
      <button class="undo-btn" :disabled="!undoState.canUndo" :title="undoState.undoTip" :aria-label="t('un.undo')" @click="$emit('undo')">↶</button>
      <button class="redo-btn" :disabled="!undoState.canRedo" :title="undoState.redoTip" :aria-label="t('un.redo')" @click="$emit('redo')">↷</button>
    </span>
    <button
      class="book-toggle tb-icon-btn tb-hide-mobile"
      :class="{ active: tab.bookMode }"
      :title="t('tb.bookTip')"
      @click="$emit('book')"
    >
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M2.5 4.2A1.7 1.7 0 0 1 4.2 2.5H9v12.8H4.2a1.7 1.7 0 0 0-1.7 1.2V4.2Zm13 0a1.7 1.7 0 0 0-1.7-1.7H9v12.8h4.8a1.7 1.7 0 0 1 1.7 1.2V4.2Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/></svg>
    </button>
    <div class="grow" />
    <button
      v-if="tab.formsDirty"
      class="save-filled"
      :title="t('tb.saveFilledTip')"
      @click="$emit('saveFilled')"
    >{{ t('tb.saveFilled') }}</button>
    <span class="hint tb-hide-mobile" :title="tab.sidecarLocation">{{ tab.encrypted ? '🔒 ' : '' }}{{ tab.sidecarLocation ? t('tb.annotTo') + tab.sidecarLocation.split('/').pop() : '' }}</span>
    <div class="sep tb-hide-mobile" />
    <button v-if="isTauri()" class="tb-icon-btn tb-hide-mobile" :title="t('tb.docTools')" @click="$emit('docTools')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10" y="2.5" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="2.5" y="10" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10" y="10" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
    <button v-if="isTauri()" class="tb-hide-mobile" :title="t('tb.ocrTip')" @click="$emit('ocr')">{{ t('tb.ocr') }}</button>
    <button class="tb-hide-mobile" :title="t('tb.exportMdTip')" @click="$emit('exportMd')">MD↓</button>
    <button class="cite-btn tb-icon-btn tb-hide-mobile" :title="t('tb.cite')" @click="$emit('cite')">❝</button>
    <button class="tb-icon-btn tb-hide-mobile" :class="{ active: speaking }" :title="t('tb.speak')" @click="$emit('speak')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M3 7h2.8L9.5 3.8v10.4L5.8 11H3V7Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12.2 6.6a3.5 3.5 0 0 1 0 4.8M14.2 4.6a6.2 6.2 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
    <button class="ask-btn tb-hide-mobile" :class="{ active: aiOpen }" :title="t('ai.open')" data-testid="tb-ai" @click="$emit('ai')">AI</button>
    <button class="tb-icon-btn" :title="t('tb.search')" @click="$emit('search')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="4.8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M11.7 11.7 15 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
    </button>
    <button class="tb-icon-btn tb-hide-mobile" :title="t('tb.print')" @click="$emit('print')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M5 6.5V3h8v3.5M5 12H3.5a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1V11a1 1 0 0 1-1 1H13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><rect x="5" y="10.5" width="8" height="4.8" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
    <button class="tb-icon-btn tb-hide-mobile" :title="t('tb.settings')" @click="$emit('settings')">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><circle cx="9" cy="9" r="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 2.5v1.6M9 13.9v1.6M2.5 9h1.6M13.9 9h1.6M4.4 4.4l1.1 1.1M12.5 12.5l1.1 1.1M13.6 4.4l-1.1 1.1M5.5 12.5l-1.1 1.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
    <button class="tb-icon-btn tb-more-btn" :class="{ active: moreOpen }" aria-label="More" @click="moreOpen = !moreOpen">
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><circle cx="4" cy="9" r="1.4" fill="currentColor"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/><circle cx="14" cy="9" r="1.4" fill="currentColor"/></svg>
    </button>
    </div>
    <div v-if="moreOpen" class="menu-mask tb-more-mask" @click.self="moreOpen = false">
      <div class="tb-more-sheet" @click.stop>
        <div class="vm-grabber" aria-hidden="true" />
        <div class="tb-more-grid">
          <button :class="{ active: bookmarked }" @click="moreOpen = false; $emit('bookmark')">
            <svg viewBox="0 0 18 18" width="20" height="20"><path d="M5 2.5h8a1 1 0 0 1 1 1v12l-5-3-5 3v-12a1 1 0 0 1 1-1Z" :fill="bookmarked ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
            <span>{{ t('tb.bookmark') }}</span>
          </button>
          <button :class="{ active: tool === 'note' }" @click="moreOpen = false; $emit('tool', 'note')">
            <svg viewBox="0 0 18 18" width="20" height="20"><path d="M3 4.5A2 2 0 0 1 5 2.5h8a2 2 0 0 1 2 2v6.2L11.2 14.5H5a2 2 0 0 1-2-2v-8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
            <span>{{ t('tb.noteTool') }}</span>
          </button>
          <button :class="{ active: tool === 'region' }" @click="moreOpen = false; $emit('tool', 'region')">
            <svg viewBox="0 0 18 18" width="20" height="20"><rect x="3" y="3" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.6 2"/></svg>
            <span>{{ t('tb.regionTool') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('rotate')">
            <svg viewBox="0 0 16 16" width="19" height="19"><path d="M13 8a5 5 0 1 1-1.46-3.54" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12.5 1.5v3.5H9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>{{ t('tb.rotate') }}</span>
          </button>
          <button :class="{ active: tab.bookMode }" @click="moreOpen = false; $emit('book')">
            <svg viewBox="0 0 18 18" width="20" height="20"><path d="M2.5 4.2A1.7 1.7 0 0 1 4.2 2.5H9v12.8H4.2a1.7 1.7 0 0 0-1.7 1.2V4.2Zm13 0a1.7 1.7 0 0 0-1.7-1.7H9v12.8h4.8a1.7 1.7 0 0 1 1.7 1.2V4.2Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/></svg>
            <span>{{ t('tb.bookTip') }}</span>
          </button>
          <button @click="moreOpen = false; ctrl?.setZoom('width')">
            <svg viewBox="0 0 18 18" width="20" height="20"><path d="M2.5 9h13M5.5 6l-3 3 3 3M12.5 6l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>{{ t('tb.fitWidth') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('undo')" :disabled="!undoState.canUndo">
            <span style="font-size:20px;line-height:20px;">↶</span>
            <span>{{ t('un.undo') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('redo')" :disabled="!undoState.canRedo">
            <span style="font-size:20px;line-height:20px;">↷</span>
            <span>{{ t('un.redo') }}</span>
          </button>
        </div>
        <div class="tb-more-list">
          <button v-if="isTauri()" @click="moreOpen = false; $emit('docTools')">
            <svg viewBox="0 0 18 18" width="17" height="17"><rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10" y="2.5" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="2.5" y="10" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10" y="10" width="5.5" height="5.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
            <span>{{ t('tb.docTools') }}</span>
          </button>
          <button v-if="isTauri()" @click="moreOpen = false; $emit('ocr')">
            <span class="tb-more-badge">OCR</span>
            <span>{{ t('tb.ocrTip') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('exportMd')">
            <span class="tb-more-badge">MD</span>
            <span>{{ t('tb.exportMdTip') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('cite')">
            <span class="tb-more-badge">❝</span>
            <span>{{ t('tb.cite') }}</span>
          </button>
          <button :class="{ active: speaking }" @click="moreOpen = false; $emit('speak')">
            <svg viewBox="0 0 18 18" width="17" height="17"><path d="M3 7h2.8L9.5 3.8v10.4L5.8 11H3V7Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12.2 6.6a3.5 3.5 0 0 1 0 4.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
            <span>{{ t('tb.speak') }}</span>
          </button>
          <button :class="{ active: aiOpen }" @click="moreOpen = false; $emit('ai')">
            <span class="tb-more-badge">AI</span>
            <span>{{ t('ai.open') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('print')">
            <svg viewBox="0 0 18 18" width="17" height="17"><path d="M5 6.5V3h8v3.5M5 12H3.5a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1V11a1 1 0 0 1-1 1H13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><rect x="5" y="10.5" width="8" height="4.8" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
            <span>{{ t('tb.print') }}</span>
          </button>
          <button @click="moreOpen = false; $emit('settings')">
            <svg viewBox="0 0 18 18" width="17" height="17"><circle cx="9" cy="9" r="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 2.5v1.6M9 13.9v1.6M2.5 9h1.6M13.9 9h1.6M4.4 4.4l1.1 1.1M12.5 12.5l1.1 1.1M13.6 4.4l-1.1 1.1M5.5 12.5l-1.1 1.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            <span>{{ t('tb.settings') }}</span>
          </button>
        </div>
      </div>
    </div>
    <button
      v-if="canRight"
      class="tb-scroll-btn tb-scroll-right"
      :class="{ pulse: showScrollHint }"
      :title="t('tb.scrollRight')"
      :aria-label="t('tb.scrollRight')"
      @click="scrollBar(1)"
    >›</button>
    <div v-if="showScrollHint && canRight" class="tb-scroll-hint" @click="scrollBar(1)">
      {{ t('tb.scrollHint') }} ›
    </div>
  </div>
</template>
