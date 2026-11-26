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
