import type { Frame } from './canvas'

/** Overlapping dots counted per pixel; more than this look solid anyway. */
const MAX_COUNT = 255

/** The colour of a pixel under 0, 1, 2... dots, as RGBA bytes in a Uint32. */
function pixelColors(ctx: CanvasRenderingContext2D, color: string, alpha: number): Uint32Array {
  ctx.fillStyle = color // reads back as #rrggbb whatever form it was given in
  const rgb = parseInt(String(ctx.fillStyle).slice(1), 16)
  const bytes = new Uint8Array((MAX_COUNT + 1) * 4)
  for (let n = 1; n <= MAX_COUNT; n++)
    bytes.set([rgb >> 16, rgb >> 8, rgb, Math.round(255 * (1 - (1 - alpha) ** n))], n * 4)
  return new Uint32Array(bytes.buffer)
}

/**
 * Draws tens of thousands of see-through 2 px dots. Dots are counted per pixel
 * and painted as one image, because a fillRect for each costs 10 times as
 * much. Overlapping dots come out as solid as if they were drawn in turn.
 */
export function createDots() {
  const canvas = document.createElement('canvas')
  const layer = canvas.getContext('2d', { willReadFrequently: true })
  let counts = new Uint8ClampedArray(0)
  let image: ImageData | null = null
  let frame: Frame = { left: 0, top: 0, width: 0, height: 0 }
  let width = 0
  let height = 0
  let dpr = 1
  let size = 2

  return {
    /** Starts an empty layer covering `f`, in CSS pixels. */
    begin(f: Frame) {
      dpr = window.devicePixelRatio || 1
      size = Math.max(1, Math.round(2 * dpr))
      frame = f
      width = Math.ceil(f.width * dpr)
      height = Math.ceil(f.height * dpr)
      if (canvas.width === width && canvas.height === height && image) {
        counts.fill(0)
        return
      }
      canvas.width = width
      canvas.height = height
      counts = new Uint8ClampedArray(width * height)
      image = layer?.createImageData(width, height) ?? null
    },

    /** Adds a dot centred on (x, y), in the same CSS pixels as the frame. */
    add(x: number, y: number) {
      const left = Math.round((x - frame.left) * dpr - size / 2)
      const top = Math.round((y - frame.top) * dpr - size / 2)
      const x0 = Math.max(0, left)
      const x1 = Math.min(width, left + size)
      const y1 = Math.min(height, top + size)
      for (let row = Math.max(0, top); row < y1; row++)
        for (let i = row * width + x0; i < row * width + x1; i++) counts[i]++
    },

    /** Draws the dots on `ctx`, each one `alpha` solid. */
    paint(ctx: CanvasRenderingContext2D, color: string, alpha: number) {
      if (!layer || !image) return
      const colors = pixelColors(layer, color, alpha)
      const pixels = new Uint32Array(image.data.buffer)
      for (let i = 0; i < pixels.length; i++) pixels[i] = colors[counts[i]]
      layer.putImageData(image, 0, 0)
      ctx.drawImage(canvas, frame.left, frame.top, width / dpr, height / dpr)
    },
  }
}
