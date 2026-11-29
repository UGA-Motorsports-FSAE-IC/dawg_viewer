import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MUTED } from './canvas'
import { mountTrackMap, type TrackMapOptions } from './trackMap'

// A stand-in 2D context that records the colour of every stroke, so a test can
// tell the grey whole-session trace apart from the coloured lap highlights.
function recordingContext(strokes: string[]) {
  const ctx: Record<string, unknown> = { strokeStyle: '', fillStyle: '' }
  for (const fn of ['setTransform', 'clearRect', 'fillRect', 'strokeRect', 'beginPath', 'moveTo']) {
    ctx[fn] = () => {}
  }
  for (const fn of ['lineTo', 'arc', 'fill', 'fillText']) ctx[fn] = () => {}
  ctx.stroke = () => strokes.push(String(ctx.strokeStyle))
  return ctx as unknown as CanvasRenderingContext2D
}

class Observer {
  observe() {}
  disconnect() {}
}

class FakePath {
  moveTo() {}
  lineTo() {}
}

const n = 200
const lat = Float64Array.from({ length: n }, (_, i) => 33 + Math.sin(i / 20) * 0.001)
const lon = Float64Array.from({ length: n }, (_, i) => -84 + Math.cos(i / 20) * 0.001)

function draw(patch: Partial<TrackMapOptions>) {
  const strokes: string[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    recordingContext(strokes) as never,
  )
  const host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { value: 400 })
  Object.defineProperty(host, 'clientHeight', { value: 300 })
  const map = mountTrackMap(host, {
    track: () => ({ lat, lon, n }),
    highlights: () => [{ start: 50, end: 100, slot: 0 }],
    cursor: () => [],
    beacon: () => null,
    ...patch,
  })
  map.destroy()
  return strokes
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.stubGlobal('Path2D', FakePath)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('track map whole-session trace', () => {
  it('draws the whole session under the laps by default', () => {
    expect(draw({})).toContain(MUTED)
  })

  it('leaves the whole session out when the trace is hidden, keeping the laps', () => {
    const strokes = draw({ showTrace: () => false })
    expect(strokes).not.toContain(MUTED)
    expect(strokes.length).toBeGreaterThan(0)
  })
})

describe('track map redraws', () => {
  it('builds the whole trace again only when the data or the map view changes', () => {
    let built = 0
    vi.stubGlobal(
      'Path2D',
      class extends FakePath {
        constructor() {
          super()
          built++
        }
      },
    )
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      fn(0)
      return 0
    })
    const strokes: string[] = []
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      recordingContext(strokes) as never,
    )
    const host = document.createElement('div')
    let width = 400
    Object.defineProperty(host, 'clientWidth', { get: () => width })
    Object.defineProperty(host, 'clientHeight', { value: 300 })
    const resized: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class extends Observer {
        constructor(fn: () => void) {
          super()
          resized.push(fn)
        }
      },
    )
    let data = { lat, lon, n }
    const map = mountTrackMap(host, {
      track: () => data,
      highlights: () => [],
      cursor: () => [],
      beacon: () => null,
    })
    expect(built).toBe(1)
    map.redraw()
    map.redraw()
    expect(built).toBe(1)
    expect(strokes).toEqual([MUTED, MUTED, MUTED])
    data = { ...data, n: n - 1 }
    map.redraw()
    expect(built).toBe(2)
    data = { ...data, lat: lat.slice() }
    map.redraw()
    expect(built).toBe(3)
    host
      .querySelectorAll('canvas')[1]
      .dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 200, clientY: 150 }))
    expect(built).toBe(4)
    width = 500
    for (const fn of resized) fn()
    expect(built).toBe(5)
    map.destroy()
  })
})

describe('track map wheel', () => {
  function mount() {
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      fn(0)
      return 0
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      recordingContext([]) as never,
    )
    const host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { value: 400 })
    Object.defineProperty(host, 'clientHeight', { value: 300 })
    let mid: [number, number] = [0, 0]
    let corner: [number, number] = [0, 0]
    const onPick = vi.fn()
    const map = mountTrackMap(host, {
      track: () => ({ lat, lon, n }),
      highlights: () => [],
      cursor: () => [],
      beacon: () => null,
      pickActive: () => true,
      onPick,
    })
    const canvases = host.querySelectorAll('canvas')
    const cv = canvases[canvases.length - 1]
    cv.setPointerCapture = () => {}
    // Picks far from the trace return the map position under the pointer.
    const at = (clientX: number, clientY: number): [number, number] => {
      cv.dispatchEvent(new MouseEvent('pointerdown', { clientX, clientY }))
      cv.dispatchEvent(new MouseEvent('pointerup', { clientX, clientY }))
      return onPick.mock.lastCall as [number, number]
    }
    const view = () => {
      mid = at(200, 150)
      corner = at(1000, 150)
      return { lon: mid[1], span: corner[1] - mid[1] }
    }
    const wheel = (init: WheelEventInit) =>
      cv.dispatchEvent(new WheelEvent('wheel', { clientX: 200, clientY: 150, ...init }))
    return { map, view, wheel }
  }

  it('zooms by scroll distance, like the plots', () => {
    const { map, view, wheel } = mount()
    const before = view()
    for (let i = 0; i < 25; i++) wheel({ deltaY: -4 })
    const after = view()
    expect(after.span / before.span).toBeCloseTo(0.8)
    expect(after.lon).toBeCloseTo(before.lon)
    map.destroy()
  })

  it('pans on a sideways swipe without zooming', () => {
    const { map, view, wheel } = mount()
    const before = view()
    wheel({ deltaX: 100 })
    const after = view()
    expect(after.span).toBeCloseTo(before.span)
    // A tenth of the 400 px wide map; span covers 800 px.
    expect((after.lon - before.lon) / before.span).toBeCloseTo(40 / 800)
    map.destroy()
  })

  it('does nothing for a wheel event with no movement', () => {
    const { map, view, wheel } = mount()
    const before = view()
    wheel({})
    expect(view()).toEqual(before)
    map.destroy()
  })
})
