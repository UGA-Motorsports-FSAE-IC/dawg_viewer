import { describe, expect, it } from 'vitest'
import { trackFromLog, type LogTrackInput } from './simtrack'

const n = 400
const base = (): LogTrackInput => ({
  time: Float64Array.from({ length: n }, (_, i) => i / 50),
  distance: Float64Array.from({ length: n }, (_, i) => i * 0.3),
  speed: new Float64Array(n).fill(15),
  latG: Float64Array.from({ length: n }, (_, i) => Math.sin(i / 30)),
  gps: null,
})

describe('trackFromLog', () => {
  it('needs more than 20 m and at least 20 samples', () => {
    expect(trackFromLog(base(), 0, 19)).toBeNull()
    const quick = base()
    quick.distance = Float64Array.from({ length: n }, (_, i) => i * 3)
    expect(trackFromLog(quick, 0, 18)).toBeNull()
    expect(trackFromLog(quick, 0, 19)).not.toBeNull()
  })

  it('keeps curvature finite through gaps in the speed and repeated distances', () => {
    const log = base()
    log.speed!.fill(NaN, 100, 120)
    log.distance.fill(log.distance[200], 200, 210)
    const track = trackFromLog(log, 0, n - 1, { source: 'accel' })!
    expect(track.k.length).toBe(track.s.length)
    expect(track.k.every(Number.isFinite)).toBe(true)
    expect(Math.max(...track.k.map(Math.abs))).toBeGreaterThan(0)
  })
})
