<script setup lang="ts">
/**
 * ImagesToPdfModal — create a PDF from picked photos or live camera capture
 * directly from the bookshelf (no open PDF required).
 *
 * - Mobile (iOS / iPadOS / Android): native `<input capture="environment">`
 *   launches the rear document camera directly, and `<input multiple>` picks
 *   photos from the gallery; captured images are staged via platform().stageFile().
 * - Desktop (macOS / Windows / Linux): supports both multi-file image picker
 *   and built-in WebRTC camera preview + shutter capture.
 * - Reorder / delete pages, pick DPI, then invoke Rust `pdf_from_images`
 *   (Copy-out) and open the generated PDF immediately.
 */
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { isMobile, platform } from '../platform'
import { docOps, pickOpenPaths, pickSavePath } from '../platform/docops'
import { t } from '../i18n'

const emit = defineEmits<{
  close: []
  open: [path: string]
  toast: [msg: string]
}>()

interface ImageEntry {
  id: string
  name: string
  /** local path on desktop (from native file dialog) */
  path?: string
  /** in-memory bytes (from camera capture or mobile photo picker) */
  bytes?: Uint8Array
  /** object URL for thumbnail preview */
  previewUrl?: string
}

const mobile = isMobile()
const items = ref<ImageEntry[]>([])
const dpi = ref(150)
const busy = ref(false)
const cameraOpen = ref(false)
const cameraError = ref('')
const videoRef = ref<HTMLVideoElement>()
let stream: MediaStream | null = null
let seq = 0

function stopCamera(): void {
  if (stream) {
    for (const tr of stream.getTracks()) tr.stop()
    stream = null
  }
  cameraOpen.value = false
  cameraError.value = ''
}

function addFileBlobs(files: FileList | File[]): void {
  const list = Array.from(files)
  for (const f of list) {
    void (async () => {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase()
      const safeName = f.name && /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(f.name)
        ? f.name
        : `photo-${Date.now()}-${++seq}.${ext}`
      const previewUrl = URL.createObjectURL(f)
      items.value.push({
        id: `img_${Date.now()}_${++seq}`,
        name: safeName,
        bytes,
        previewUrl,
      })
    })()
  }
}

async function pickImages(): Promise<void> {
  if (mobile) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = true
    input.onchange = () => {
      if (input.files?.length) addFileBlobs(input.files)
    }
    input.click()
    return
  }
  const picked = await pickOpenPaths(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff'])
  for (const p of picked) {
    const name = p.split(/[\\/]/).pop() ?? 'image'
    items.value.push({ id: `img_${Date.now()}_${++seq}`, name, path: p })
  }
}

async function openCamera(): Promise<void> {
  if (mobile) {
    // Native rear camera capture on iOS / iPadOS / Android
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.setAttribute('capture', 'environment')
    input.onchange = () => {
      if (input.files?.length) addFileBlobs(input.files)
    }
    input.click()
    return
  }
  cameraError.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError.value = t('imgpdf.cameraUnsupported')
    return
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    })
    cameraOpen.value = true
    await nextTick()
    if (videoRef.value) {
      videoRef.value.srcObject = stream
      await videoRef.value.play().catch(() => {})
    }
  } catch (err) {
    cameraError.value = t('imgpdf.cameraDenied', { msg: String((err as Error)?.message ?? err) })
  }
}

async function snapPhoto(): Promise<void> {
  const v = videoRef.value
  if (!v || !v.videoWidth || !v.videoHeight) return
  const cv = document.createElement('canvas')
  cv.width = v.videoWidth
  cv.height = v.videoHeight
  const ctx = cv.getContext('2d')!
  ctx.drawImage(v, 0, 0)
  const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/jpeg', 0.92))
  if (!blob) return
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const previewUrl = URL.createObjectURL(blob)
  items.value.push({
    id: `cam_${Date.now()}_${++seq}`,
    name: `scan-${items.value.length + 1}.jpg`,
    bytes,
    previewUrl,
  })
  emit('toast', t('imgpdf.captured', { n: items.value.length }))
}

function moveItem(i: number, delta: -1 | 1): void {
  const j = i + delta
  if (j < 0 || j >= items.value.length) return
  const arr = [...items.value]
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
  items.value = arr
}

function removeItem(i: number): void {
  const [removed] = items.value.splice(i, 1)
  if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
}

async function buildPdf(): Promise<void> {
  if (!items.value.length || busy.value) return
  const suggested = `scan-${new Date().toISOString().slice(0, 10)}.pdf`
  const dest = await pickSavePath(suggested, 'pdf')
  if (dest === undefined) return
  busy.value = true
  try {
    const paths: string[] = []
    for (const it of items.value) {
      if (it.path) {
        paths.push(it.path)
      } else if (it.bytes) {
        paths.push(await platform().stageFile(it.name, it.bytes))
      }
    }
    if (!paths.length) return
    const out = await docOps.fromImages(paths, dest, dpi.value)
    stopCamera()
    emit('toast', t('dt.saved', { file: out.split(/[\\/]/).pop() ?? out }))
    emit('open', out)
    emit('close')
  } catch (err) {
    emit('toast', String((err as Error)?.message ?? err))
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => {
  stopCamera()
  for (const it of items.value) {
    if (it.previewUrl) URL.revokeObjectURL(it.previewUrl)
  }
})
</script>

<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="imgpdf-modal" @click.stop>
      <header class="dt-head">
        <h3>📷 {{ t('imgpdf.title') }}</h3>
        <button class="dt-close" @click="emit('close')">✕</button>
      </header>

      <div class="imgpdf-body">
        <div class="imgpdf-actions">
          <button class="primary" :disabled="busy" @click="openCamera">
            📷 {{ cameraOpen ? t('imgpdf.cameraActive') : t('imgpdf.takePhoto') }}
          </button>
          <button :disabled="busy" @click="pickImages">🖼 {{ t('imgpdf.pickImages') }}</button>
          <span style="flex: 1"></span>
          <label class="imgpdf-dpi">
            <span>DPI</span>
            <input type="number" min="72" max="600" step="6" v-model.number="dpi" />
          </label>
        </div>

        <p v-if="cameraError" class="ocr-error">{{ cameraError }}</p>

        <div v-if="cameraOpen" class="imgpdf-cam">
          <video ref="videoRef" autoplay playsinline muted class="imgpdf-video"></video>
          <div class="imgpdf-cam-bar">
            <button class="primary" @click="snapPhoto">📸 {{ t('imgpdf.snap') }}</button>
            <button @click="stopCamera">{{ t('imgpdf.stopCam') }}</button>
          </div>
        </div>

        <div v-if="!items.length && !cameraOpen" class="imgpdf-empty">
          {{ t('imgpdf.emptyHint') }}
        </div>

        <div v-else-if="items.length" class="imgpdf-list">
          <div v-for="(it, i) in items" :key="it.id" class="imgpdf-row">
            <span class="dt-list-idx">{{ i + 1 }}</span>
            <img v-if="it.previewUrl" :src="it.previewUrl" class="imgpdf-thumb" alt="" />
            <span v-else class="imgpdf-thumb imgpdf-thumb-ph">🖼</span>
            <span class="dt-list-name" :title="it.path || it.name">{{ it.name }}</span>
            <button :disabled="i === 0" :title="t('imgpdf.moveUp')" @click="moveItem(i, -1)">↑</button>
            <button :disabled="i === items.length - 1" :title="t('imgpdf.moveDown')" @click="moveItem(i, 1)">↓</button>
            <button :title="t('sb.delete')" @click="removeItem(i)">✕</button>
          </div>
        </div>
      </div>

      <div class="dt-footer">
        <span class="sr-sub" style="margin-right: auto" v-if="items.length">
          {{ t('imgpdf.count', { n: items.length }) }}
        </span>
        <button @click="emit('close')">{{ t('sb.cancel') }}</button>
        <button class="primary" :disabled="busy || !items.length" @click="buildPdf">
          {{ busy ? t('dt.working') : t('imgpdf.create') }}
        </button>
      </div>
    </div>
  </div>
</template>
