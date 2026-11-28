<script setup lang="ts">
/**
 * Global Command Palette (⌘K / Ctrl+K).
 * Unified fuzzy launcher for open tabs, current document outline & bookmarks,
 * library papers, and SoloPDF actions/tools.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { formatAuthorsShort } from '@solopdf/core'
import { store, documents } from '../store'
import { t } from '../i18n'

export interface PaletteCommand {
  id: string
  group: 'action' | 'tab' | 'outline' | 'bookmark' | 'paper'
  icon: string
  title: string
  sub?: string
  shortcut?: string
  run: () => void
}

const props = defineProps<{
  commands: PaletteCommand[]
}>()

const emit = defineEmits<{
  close: []
  openPath: [path: string]
  switchTab: [id: number]
  gotoPage: [page: number]
}>()

const inputEl = ref<HTMLInputElement>()
const query = ref('')
const activeIdx = ref(0)
const outlineCmds = ref<PaletteCommand[]>([])

async function loadActiveOutline(): Promise<void> {
  outlineCmds.value = []
  const active = store.activeTab
  if (!active || active.kind !== 'pdf') return
  const doc = documents.get(active.id)
  if (!doc) return
  try {
    const raw = await doc.getOutline()
    if (!raw?.length) return
    const out: PaletteCommand[] = []
    const walk = async (items: typeof raw, depth: number): Promise<void> => {
      for (const item of items) {
        let page: number | null = null
        try {
          let dest = item.dest
          if (typeof dest === 'string') dest = await doc.getDestination(dest)
          if (Array.isArray(dest) && dest[0]) {
            page = (await doc.getPageIndex(dest[0])) + 1
          }
        } catch { /* ignore broken dest */ }
        if (page) {
          const p = page
          out.push({
            id: `ol:${depth}:${p}:${item.title}`,
            group: 'outline',
            icon: '§',
            title: `${'  '.repeat(Math.min(depth, 3))}${item.title}`,
            sub: `p.${p}`,
            run: () => emit('gotoPage', p),
          })
        }
        if (item.items?.length && out.length < 300) await walk(item.items, depth + 1)
      }
    }
    await walk(raw, 0)
    outlineCmds.value = out
  } catch { /* ignore */ }
}

const allItems = computed<PaletteCommand[]>(() => {
  void store.docTick
  void store.library
  void store.bookmarks
  const items: PaletteCommand[] = []

  // 1. Open tabs
  for (const tb of store.tabs) {
    items.push({
      id: `tab:${tb.id}`,
      group: 'tab',
      icon: '📄',
      title: tb.name,
      sub: `p.${tb.currentPage}/${tb.numPages || '?'}`,
      run: () => emit('switchTab', tb.id),
    })
  }

  // 2. Built-in commands / tools
  items.push(...props.commands)

  // 3. Current document bookmarks & outline
  const active = store.activeTab
  if (active) {
    const bms = store.bookmarks[active.path] ?? []
    for (const bm of bms) {
      items.push({
        id: `bm:${bm.page}:${bm.at}`,
        group: 'bookmark',
        icon: '🔖',
        title: bm.label || `p.${bm.page}`,
        sub: `p.${bm.page}`,
        run: () => emit('gotoPage', bm.page),
      })
    }
    items.push(...outlineCmds.value)
  }

  // 4. Library papers
  const papers = Object.values(store.library)
    .filter((it) => !it.missing)
    .sort((a, b) => (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt))
  for (const it of papers) {
    const subParts: string[] = []
    if (it.cite?.authors?.length) subParts.push(formatAuthorsShort(it.cite.authors))
    if (it.cite?.year) subParts.push(String(it.cite.year))
    if (it.cite?.journal) subParts.push(it.cite.journal)
    items.push({
      id: `paper:${it.path}`,
      group: 'paper',
      icon: '📚',
      title: it.cite?.title || it.name,
      sub: subParts.join(' · ') || it.name,
      run: () => emit('openPath', it.path),
    })
  }

  return items
})

const filtered = computed<PaletteCommand[]>(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return allItems.value.slice(0, 40)
  const terms = q.split(/\s+/).filter(Boolean)
  const scored: Array<{ cmd: PaletteCommand; score: number }> = []
  for (const cmd of allItems.value) {
    const hay = `${cmd.title} ${cmd.sub ?? ''}`.toLowerCase()
    if (!terms.every((term) => hay.includes(term))) continue
    let score = 0
    if (cmd.title.toLowerCase().startsWith(q)) score += 10
    else if (cmd.title.toLowerCase().includes(q)) score += 5
    if (cmd.group === 'action') score += 3
    else if (cmd.group === 'tab') score += 2
    scored.push({ cmd, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, 40).map((s) => s.cmd)
})

watch(filtered, () => { activeIdx.value = 0 })

onMounted(() => {
  void nextTick(() => inputEl.value?.focus())
  void loadActiveOutline()
})

function execute(cmd: PaletteCommand): void {
  emit('close')
  cmd.run()
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') { e.preventDefault(); emit('close'); return }
  if (!filtered.value.length) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIdx.value = (activeIdx.value + 1) % filtered.value.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIdx.value = (activeIdx.value - 1 + filtered.value.length) % filtered.value.length
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const cur = filtered.value[activeIdx.value]
    if (cur) execute(cur)
  }
}

function groupLabel(g: PaletteCommand['group']): string {
  return t(`cp.group.${g}`)
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')" @keydown="onKeydown">
    <div class="modal qc-modal cp-modal">
      <div class="qc-top">
        <input
          ref="inputEl"
          v-model="query"
          class="qc-input"
          :placeholder="t('cp.placeholder')"
        />
      </div>
      <div class="qc-list" v-if="filtered.length">
        <div
          v-for="(cmd, idx) in filtered" :key="cmd.id"
          class="qc-row" :class="{ active: idx === activeIdx }"
          @mouseenter="activeIdx = idx"
          @click="execute(cmd)"
        >
          <span class="cp-icon">{{ cmd.icon }}</span>
          <div class="qc-row-main">
            <div class="qc-title">{{ cmd.title }}</div>
            <div v-if="cmd.sub" class="qc-sub">{{ cmd.sub }}</div>
          </div>
          <span class="cp-badge">{{ groupLabel(cmd.group) }}</span>
          <kbd v-if="cmd.shortcut" class="cp-kbd">{{ cmd.shortcut }}</kbd>
        </div>
      </div>
      <div v-else class="qc-empty">{{ t('cp.empty') }}</div>
      <div class="qc-foot">{{ t('cp.hint') }}</div>
    </div>
  </div>
</template>
