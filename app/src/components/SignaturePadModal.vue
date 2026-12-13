<script setup lang="ts">
/**
 * SignaturePadModal — draw a reusable vector signature with mouse, touch, or
 * Apple Pencil, then save it into the local signature library.
 */
import { onMounted, ref } from 'vue'
import { finishStroke } from '@solopdf/core'
import { t } from '../i18n'
import { addSignature, type SavedSignature } from '../annotations/signatures'

const emit = defineEmits<{
  saved: [sig: SavedSignature]
  close: []
}>()

const SIG_COLORS = ['#1f1f1f', '#1e63d6', '#c62828'] as const
const SIG_WIDTHS = [1.5, 2.2, 3.2] as const

const canvasRef = ref<HTMLCanvasElement>()
const name = ref('')
const color = ref<string>(SIG_COLORS[0])
const width = ref<number>(SIG_WIDTHS[1])
const strokes = ref<number[][]>([])
let activeStroke: number[] | null = null
let activePointerId = -1

const PAD_W = 460
const PAD_H = 190

function redraw(): void {
  const cv = canvasRef.value
  if (!cv) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  if (cv.width !== Math.round(PAD_W * dpr) || cv.height !== Math.round(PAD_H * dpr)) {
    cv.width = Math.round(PAD_W * dpr)
    cv.height = Math.round(PAD_H * dpr)
  }
  const ctx = cv.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cv.width, cv.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // subtle baseline guide
  ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)'
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(24, PAD_H - 42)
  ctx.lineTo(PAD_W - 24, PAD_H - 42)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.strokeStyle = color.value
  ctx.lineWidth = width.value
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const all = activeStroke ? [...strokes.value, activeStroke] : strokes.value
  for (const s of all) {
    if (s.length < 2) continue
    ctx.beginPath()
    ctx.moveTo(s[0], s[1])
    if (s.length === 2) {
      ctx.lineTo(s[0] + 0.5, s[1])
    } else {
      for (let i = 2; i < s.length - 2; i += 2) {
        const mx = (s[i] + s[i + 2]) / 2
        const my = (s[i + 1] + s[i + 3]) / 2
        ctx.quadraticCurveTo(s[i], s[i + 1], mx, my)
      }
      ctx.lineTo(s[s.length - 2], s[s.length - 1])
    }
    ctx.stroke()
  }
}

function pointOf(e: PointerEvent): [number, number] {
  const rect = canvasRef.value!.getBoundingClientRect()
  const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * PAD_W
  const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * PAD_H
  return [x, y]
}

function onDown(e: PointerEvent): void {
  if (e.button > 0) return
  e.preventDefault()
  activePointerId = e.pointerId
  try { canvasRef.value?.setPointerCapture(e.pointerId) } catch { /* ignore */ }
  const [x, y] = pointOf(e)
  activeStroke = [x, y]
  redraw()
}

function onMove(e: PointerEvent): void {
  if (!activeStroke || e.pointerId !== activePointerId) return
  e.preventDefault()
  const samples = (e.getCoalescedEvents?.() ?? []).length ? e.getCoalescedEvents() : [e]
  for (const s of samples) {
    const [x, y] = pointOf(s)
    const lx = activeStroke[activeStroke.length - 2]
    const ly = activeStroke[activeStroke.length - 1]
    if (Math.hypot(x - lx, y - ly) >= 1.5) activeStroke.push(x, y)
  }
  redraw()
}

function onUp(e: PointerEvent): void {
  if (!activeStroke || e.pointerId !== activePointerId) return
  e.preventDefault()
  const simplified = activeStroke.length > 4 ? finishStroke(activeStroke, null).points : activeStroke
  strokes.value = [...strokes.value, simplified]
  activeStroke = null
  activePointerId = -1
  redraw()
}

function clearPad(): void {
  strokes.value = []
  activeStroke = null
  redraw()
}

function pickColor(c: string): void {
  color.value = c
  redraw()
}

function pickWidth(w: number): void {
  width.value = w
  redraw()
}

function save(): void {
  if (!strokes.value.length) return
  const sig = addSignature({
    name: name.value,
    color: color.value,
    width: width.value,
    rawStrokes: strokes.value,
  })
  if (sig) emit('saved', sig)
}

onMounted(redraw)
</script>

<template>
  <div class="modal-mask" @click.self="emit('close')" @pointerdown.stop>
    <div class="sig-modal" @click.stop>
      <header class="dt-head">
        <h3>✍ {{ t('sig.newTitle') }}</h3>
        <button class="dt-close" @click="emit('close')">✕</button>
      </header>
      <div class="sig-body">
        <div class="sig-pad-wrap">
          <canvas
            ref="canvasRef"
            class="sig-canvas"
            @pointerdown="onDown"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="onUp"
          />
          <div v-if="!strokes.length" class="sig-placeholder">{{ t('sig.drawHere') }}</div>
        </div>
        <div class="sig-controls">
          <div class="sig-colors">
            <button
              v-for="c in SIG_COLORS" :key="c"
              class="swatch dt-swatch" :class="{ on: color === c }"
              :style="{ background: c }"
              @click="pickColor(c)"
            />
          </div>
          <div class="sig-widths">
            <button
              v-for="w in SIG_WIDTHS" :key="w"
              class="dt-size" :class="{ on: width === w }"
              @click="pickWidth(w)"
            ><i :style="{ width: 3 + w * 2 + 'px', height: 3 + w * 2 + 'px', background: color }"></i></button>
          </div>
          <input
            v-model="name"
            class="sig-name-input"
            :placeholder="t('sig.namePlaceholder')"
            maxlength="32"
          />
          <button @click="clearPad" :disabled="!strokes.length">{{ t('sig.clear') }}</button>
        </div>
      </div>
      <div class="dt-footer">
        <button @click="emit('close')">{{ t('sb.cancel') }}</button>
        <button class="primary" :disabled="!strokes.length" @click="save">{{ t('sig.save') }}</button>
      </div>
    </div>
  </div>
</template>
