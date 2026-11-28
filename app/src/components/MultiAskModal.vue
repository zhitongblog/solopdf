<script setup lang="ts">
/**
 * Cross-Paper Local RAG Q&A Modal.
 * Indexes the selected library PDFs locally via pdf.js + unified BM25,
 * streams a synthesized answer citing `[CiteKey, p.N]`, and jumps straight
 * into the cited paper & page on click.
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  askMultiDocuments,
  parseMultiCitations,
  textFromItems,
  uiLangToTarget,
  type MultiDocHit,
  type MultiDocInput,
  type PageText,
} from '@solopdf/core'
import { store } from '../store'
import { citeKeyOf, type LibraryItem } from '../library'
import { openDocument } from '../viewer/loader'
import { aiReady, aiSettings, endpointInfo, transport } from '../ai'
import { copyText } from '../clipboard'
import { currentLocale, t } from '../i18n'

const props = defineProps<{
  paths: string[]
}>()

const emit = defineEmits<{
  close: []
  openAt: [path: string, page: number]
  toast: [msg: string]
  settings: []
}>()

const items = computed<LibraryItem[]>(() =>
  props.paths.map((p) => store.library[p]).filter((x): x is LibraryItem => !!x && !x.missing),
)

const labelToPath = computed(() => {
  const m = new Map<string, string>()
  for (const it of items.value) m.set(citeKeyOf(it), it.path)
  return m
})

const validLabels = computed(() => new Set(labelToPath.value.keys()))
const ready = computed(() => { void store.settings.ai; return aiReady() })
const info = computed(() => endpointInfo())

const question = ref('')
const answer = ref('')
const errorMsg = ref('')
const hits = ref<MultiDocHit[]>([])
const status = ref('')
const busy = ref(false)
let cachedDocs: MultiDocInput[] | null = null
let abortCtrl: AbortController | null = null

async function ensureIndexed(): Promise<MultiDocInput[]> {
  if (cachedDocs) return cachedDocs
  const out: MultiDocInput[] = []
  const list = items.value.filter((it) => it.kind === 'pdf')
  for (let i = 0; i < list.length; i++) {
    const it = list[i]
    status.value = t('ma.indexing', { done: i + 1, total: list.length, name: it.name })
    try {
      const opened = await openDocument(it.path, async () => null)
      const pages: PageText[] = []
      const maxPages = Math.min(opened.doc.numPages, 80)
      for (let p = 1; p <= maxPages; p++) {
        const page = await opened.doc.getPage(p)
        const tc = await page.getTextContent()
        pages.push({ page: p, text: textFromItems(tc.items as { str?: string; hasEOL?: boolean }[]) })
      }
      await opened.doc.destroy()
      out.push({
        docId: it.path,
        label: citeKeyOf(it),
        title: it.cite?.title || it.name,
        pages,
      })
    } catch {
      // skip unreadable PDFs gracefully
    }
  }
  cachedDocs = out
  status.value = ''
  return out
}

async function runAsk(): Promise<void> {
  const q = question.value.trim()
  if (!q || busy.value || !ready.value) return
  busy.value = true
  errorMsg.value = ''
  answer.value = ''
  hits.value = []
  abortCtrl = new AbortController()
  try {
    const docs = await ensureIndexed()
    if (!docs.length) {
      errorMsg.value = t('ma.noText')
      return
    }
    status.value = t('ma.thinking')
    const s = aiSettings()
    const res = await askMultiDocuments(
      s.provider,
      docs,
      q,
      uiLangToTarget(currentLocale.value),
      transport(),
      {
        k: Math.max(8, s.topK),
        maxPerDoc: 3,
        signal: abortCtrl.signal,
        onText: (txt) => {
          status.value = ''
          answer.value = txt
        },
      },
    )
    hits.value = res.hits
    if (res.error) errorMsg.value = res.error.message
    else if (res.text) answer.value = res.text
  } catch (err) {
    if ((err as Error).name !== 'AbortError') errorMsg.value = String((err as Error).message ?? err)
  } finally {
    busy.value = false
    status.value = ''
    abortCtrl = null
  }
}

function stop(): void {
  abortCtrl?.abort()
}

function jumpToCite(label: string, page: number): void {
  const path = labelToPath.value.get(label)
  if (path) {
    emit('openAt', path, page)
    emit('close')
  }
}

async function copyAnswer(): Promise<void> {
  if (!answer.value) return
  emit('toast', (await copyText(answer.value)) ? t('ai.copied') : t('app.copyFail'))
}

const parsedLines = computed(() =>
  answer.value.split('\n').map((line) => parseMultiCitations(line, validLabels.value)),
)

onBeforeUnmount(() => abortCtrl?.abort())
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal ma-modal">
      <div class="ma-head">
        <h3>✨ {{ t('ma.title', { n: items.length }) }}</h3>
        <span class="ma-endpoint">{{ info.local ? '🔒' : '🌐' }} {{ info.model || info.host }}</span>
        <button class="lb-mini" @click="emit('close')">✕</button>
      </div>

      <div class="ma-papers">
        <span v-for="it in items" :key="it.path" class="lb-tag-pill" :title="it.cite?.title || it.name">
          {{ citeKeyOf(it) }}
        </span>
      </div>

      <div v-if="!ready" class="ma-off">
        <p>{{ t('ma.needAi') }}</p>
        <button class="primary" @click="emit('close'); emit('settings')">{{ t('tb.settings') }}</button>
      </div>

      <template v-else>
        <div class="ma-input-row">
          <input
            v-model="question"
            class="qc-input"
            :placeholder="t('ma.placeholder')"
            @keydown.enter="runAsk"
          />
          <button v-if="busy" @click="stop">{{ t('at.cancel') }}</button>
          <button v-else class="primary" :disabled="!question.trim()" @click="runAsk">{{ t('ma.ask') }}</button>
        </div>

        <div v-if="status" class="ma-status">{{ status }}</div>
        <div v-if="errorMsg" class="ma-error">{{ errorMsg }}</div>

        <div v-if="answer" class="ma-answer">
          <div v-for="(segs, li) in parsedLines" :key="li" class="ma-line">
            <template v-for="(seg, si) in segs" :key="si">
              <span v-if="seg.type === 'text'">{{ seg.text }}</span>
              <button
                v-else
                class="ma-cite-chip"
                @click="jumpToCite(seg.label, seg.page)"
              >{{ seg.label }}, p.{{ seg.page }}</button>
            </template>
          </div>
          <div class="ma-answer-foot">
            <button class="lb-mini" @click="copyAnswer">⧉ {{ t('hl.copy') }}</button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
