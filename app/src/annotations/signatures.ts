/**
 * Local vector signature library for Fill & Sign.
 *
 * Each signature stores normalized [0..1]×[0..1] strokes (top-left origin)
 * alongside its aspect ratio (width / height), ink color, and stroke width.
 * When stamped onto a PDF page, strokes are mapped directly into PDF user space
 * as a standard `ink` annotation — so signatures are 100% vector-sharp at any
 * zoom, persisted in `.annotations.md`, undoable in one step, erasable,
 * movable/resizable via DrawSelect, and baked cleanly on Copy-out export.
 */
import { ref } from 'vue'
import { drawBounds, type DrawData, type Quad } from '@solopdf/core'

export interface SavedSignature {
  id: string
  name: string
  color: string
  width: number
  /** width / height of the tight bounding box (clamped to [0.5, 8]) */
  aspect: number
  /** strokes in normalized [0..1]×[0..1] coords (x right, y down) */
  strokes: number[][]
  createdAt: string
}

const STORAGE_KEY = 'solopdf.signatures.v1'

function loadStored(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (s): s is SavedSignature =>
        s && typeof s.id === 'string' && Array.isArray(s.strokes) && s.strokes.length > 0,
    )
  } catch {
    return []
  }
}

export const signatures = ref<SavedSignature[]>(loadStored())

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(signatures.value))
  } catch { /* quota */ }
}

/** Normalize raw canvas-space strokes (x right, y down) into a SavedSignature. */
export function addSignature(input: {
  name: string
  color: string
  width: number
  rawStrokes: number[][]
}): SavedSignature | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const valid = input.rawStrokes.filter((s) => s.length >= 2)
  if (!valid.length) return null
  for (const s of valid) {
    for (let i = 0; i < s.length; i += 2) {
      if (s[i] < minX) minX = s[i]
      if (s[i] > maxX) maxX = s[i]
      if (s[i + 1] < minY) minY = s[i + 1]
      if (s[i + 1] > maxY) maxY = s[i + 1]
    }
  }
  const bw = Math.max(8, maxX - minX)
  const bh = Math.max(8, maxY - minY)
  const aspect = Math.min(8, Math.max(0.5, bw / bh))
  const strokes = valid.map((s) => {
    const out: number[] = []
    for (let i = 0; i < s.length; i += 2) {
      out.push(
        Math.round(((s[i] - minX) / bw) * 1000) / 1000,
        Math.round(((s[i + 1] - minY) / bh) * 1000) / 1000,
      )
    }
    return out
  })
  const sig: SavedSignature = {
    id: `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim() || `Signature ${signatures.value.length + 1}`,
    color: input.color,
    width: input.width,
    aspect: Math.round(aspect * 100) / 100,
    strokes,
    createdAt: new Date().toISOString(),
  }
  signatures.value = [sig, ...signatures.value]
  persist()
  return sig
}

export function removeSignature(id: string): void {
  signatures.value = signatures.value.filter((s) => s.id !== id)
  persist()
}

/** Build an SVG path `d` string for previewing a signature inside a box of w×h px. */
export function signatureSvgPath(sig: SavedSignature, w: number, h: number, pad = 4): string {
  const availW = Math.max(1, w - pad * 2)
  const availH = Math.max(1, h - pad * 2)
  let drawW = availW
  let drawH = drawW / sig.aspect
  if (drawH > availH) {
    drawH = availH
    drawW = drawH * sig.aspect
  }
  const ox = (w - drawW) / 2
  const oy = (h - drawH) / 2
  const parts: string[] = []
  for (const s of sig.strokes) {
    if (s.length < 2) continue
    parts.push(`M${(ox + s[0] * drawW).toFixed(1)},${(oy + s[1] * drawH).toFixed(1)}`)
    if (s.length === 2) {
      parts.push(`L${(ox + s[0] * drawW + 0.5).toFixed(1)},${(oy + s[1] * drawH).toFixed(1)}`)
    } else {
      for (let i = 2; i < s.length; i += 2) {
        parts.push(`L${(ox + s[i] * drawW).toFixed(1)},${(oy + s[i + 1] * drawH).toFixed(1)}`)
      }
    }
  }
  return parts.join(' ')
}

/**
 * Project a saved signature into PDF user space (y increases upward) centered
 * at `(cx, cy)` with target width `targetW` (in PDF points), or fitting a custom
 * dragged box `[x1, y1, x2, y2]`.
 */
export function projectSignatureToPdf(
  sig: SavedSignature,
  rect: { x1: number; y1: number; x2: number; y2: number },
): { draw: DrawData; quad: Quad } {
  const xMin = Math.min(rect.x1, rect.x2)
  const xMax = Math.max(rect.x1, rect.x2)
  const yMin = Math.min(rect.y1, rect.y2)
  const yMax = Math.max(rect.y1, rect.y2)
  const boxW = Math.max(24, xMax - xMin)
  const boxH = Math.max(12, yMax - yMin)
  // Keep signature aspect ratio centered inside the box
  let w = boxW
  let h = w / sig.aspect
  if (h > boxH) {
    h = boxH
    w = h * sig.aspect
  }
  const ox = xMin + (boxW - w) / 2
  const oy = yMin + (boxH - h) / 2
  const strokes = sig.strokes.map((s) => {
    const pts: number[] = []
    for (let i = 0; i < s.length; i += 2) {
      const px = ox + s[i] * w
      // normalized y is downward; PDF user space y is upward
      const py = oy + (1 - s[i + 1]) * h
      pts.push(Math.round(px * 100) / 100, Math.round(py * 100) / 100)
    }
    return pts
  })
  // Scale stroke width gently with signature size so small/large signatures stay balanced
  const scaledWidth = Math.max(0.8, Math.min(4, Math.round(sig.width * (w / 140) * 10) / 10))
  const draw: DrawData = { width: scaledWidth, strokes }
  return { draw, quad: drawBounds('ink', draw) }
}
