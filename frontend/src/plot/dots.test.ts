import { afterEach, expect, it, vi } from 'vitest'
import { createDots } from './dots'

afterEach(() => vi.unstubAllGlobals())

// Records the image handed to the layer canvas; jsdom has no canvas of its own.
function setup() {
  let painted: ImageData | undefined
  const layer = {
    fillStyle: '',
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: (image: ImageData) => void (painted = image),
  }
  const canvas = { width: 0, height: 0, getContext: () => layer }
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  const ctx = { drawImage: vi.fn() }
  const pixel = (x: number, y: number) => {
    const at = (y * painted!.width + x) * 4
    return Array.from(painted!.data.slice(at, at + 4))
  }
  return { dots: createDots(), ctx: ctx as unknown as CanvasRenderingContext2D, pixel }
}

const frame = { left: 50, top: 10, width: 20, height: 20 }

it('paints a 2 px dot, more solid where dots overlap', () => {
  const { dots, ctx, pixel } = setup()
  dots.begin(frame)
  dots.add(55, 15)
  dots.add(56, 15)
  dots.paint(ctx, '#60a5fa', 0.5)
  expect(pixel(4, 4)).toEqual([0x60, 0xa5, 0xfa, 128])
  expect(pixel(5, 5)).toEqual([0x60, 0xa5, 0xfa, 191]) // 1 - 0.5²
  expect(pixel(7, 4)[3]).toBe(0)
  expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 50, 10, 20, 20)
})

it('clips dots at the frame and starts empty each time', () => {
  const { dots, ctx, pixel } = setup()
  dots.begin(frame)
  dots.add(50, 10) // half off the corner
  dots.add(70, 30)
  dots.add(500, -500)
  dots.paint(ctx, '#ffffff', 1)
  expect(pixel(0, 0)[3]).toBe(255)
  expect(pixel(0, 1)[3]).toBe(0)
  expect(pixel(19, 19)[3]).toBe(255)
  dots.begin(frame)
  dots.paint(ctx, '#ffffff', 1)
  expect(pixel(0, 0)[3]).toBe(0)
})
