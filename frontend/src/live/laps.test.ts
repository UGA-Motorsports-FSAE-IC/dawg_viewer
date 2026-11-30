import { describe, expect, it, vi } from 'vitest'
import type { TrackSettings } from '../analysis/settings'
import { DEFAULT_TRACK } from '../state/analysis'
import { createLapTimer, lapMarkers } from './laps'
import { LiveStore } from './store'

const BEACON = { lat: 40, lon: -75 }
// About 111 m per 0.001° of latitude.
const AT = { PosLat: BEACON.lat, PosLong: BEACON.lon }
const AWAY = { PosLat: BEACON.lat + 0.005, PosLong: BEACON.lon }

function fakeTrack(beacon: TrackSettings['beacon'] = BEACON) {
  let value: TrackSettings = { ...DEFAULT_TRACK, beacon, minLap: 10 }
  const fns = new Set<() => void>()
  return {
    get: () => value,
    set(v: TrackSettings) {
      value = v
      fns.forEach((f) => f())
    },
    subscribe(fn: () => void) {
      fns.add(fn)
      return () => fns.delete(fn)
    },
  }
}

// One row per second: at the beacon at each of `passes`, away otherwise.
function drive(store: LiveStore, from: number, to: number, passes: number[]) {
  const rows: Parameters<LiveStore['append']>[0][number][] = []
  for (let t = from; t <= to; t++) rows.push({ t, v: passes.includes(t) ? AT : AWAY })
  store.append(rows)
}

describe('createLapTimer', () => {
  it('records each pass and the lap times between them', () => {
    const store = new LiveStore(10000)
    const timer = createLapTimer(store, fakeTrack())
    drive(store, 0, 100, [5, 45, 80])
    const laps = timer.laps()
    expect(laps.crossings).toEqual([5, 45, 80])
    expect(laps.lastLap).toBe(35)
    expect(laps.bestLap).toBe(35)
  })

  it('picks up passes across appends and notifies only on a new crossing', () => {
    const store = new LiveStore(10000)
    const timer = createLapTimer(store, fakeTrack())
    const fn = vi.fn()
    timer.subscribe(fn)
    drive(store, 0, 20, [5])
    drive(store, 21, 30, [])
    expect(fn).toHaveBeenCalledTimes(1)
    drive(store, 31, 60, [50])
    expect(timer.laps().crossings).toEqual([5, 50])
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('ignores a pass sooner than the minimum lap', () => {
    const store = new LiveStore(10000)
    const timer = createLapTimer(store, fakeTrack())
    drive(store, 0, 60, [5, 9, 40])
    expect(timer.laps().crossings).toEqual([5, 40])
  })

  it('starts over when the data is cleared or the beacon moves', () => {
    const store = new LiveStore(10000)
    const track = fakeTrack()
    const timer = createLapTimer(store, track)
    drive(store, 0, 60, [5, 40])
    store.reset()
    expect(timer.laps().crossings).toEqual([])
    drive(store, 100, 160, [110])
    expect(timer.laps().crossings).toEqual([110])
    track.set({ ...track.get(), beacon: { lat: 41, lon: -75 } })
    expect(timer.laps().crossings).toEqual([])
  })

  it('times nothing without a beacon', () => {
    const store = new LiveStore(10000)
    const timer = createLapTimer(store, fakeTrack(null))
    drive(store, 0, 60, [5, 40])
    expect(timer.laps().crossings).toEqual([])
  })
})

describe('lapMarkers', () => {
  it('labels each crossing as the lap it starts', () => {
    expect(lapMarkers({ crossings: [5, 40], lastLap: 35, bestLap: 35, splits: [] })).toEqual([
      { x: 5, label: 'L1' },
      { x: 40, label: 'L2' },
    ])
  })
})

describe('createLapTimer sector splits', () => {
  const SPLIT = { lat: BEACON.lat + 0.002, lon: BEACON.lon }
  const AT_SPLIT = { PosLat: SPLIT.lat, PosLong: SPLIT.lon }
  // At the beacon at `passes`, at the split at `splits`, away otherwise.
  function lap(store: LiveStore, to: number, passes: number[], splits: number[]) {
    const rows: Parameters<LiveStore['append']>[0][number][] = []
    for (let t = 0; t <= to; t++)
      rows.push({ t, v: passes.includes(t) ? AT : splits.includes(t) ? AT_SPLIT : AWAY })
    store.append(rows)
  }

  it('records each pass of each split', () => {
    const store = new LiveStore(10000)
    const track = fakeTrack()
    track.set({ ...track.get(), sectors: [SPLIT] })
    const timer = createLapTimer(store, track)
    lap(store, 100, [5, 45, 80], [20, 60, 95])
    expect(timer.laps().splits).toEqual([
      { t: 20, k: 0 },
      { t: 60, k: 0 },
      { t: 95, k: 0 },
    ])
    expect(timer.laps().crossings).toEqual([5, 45, 80])
  })

  it('times again when the splits change', () => {
    const store = new LiveStore(10000)
    const track = fakeTrack()
    const timer = createLapTimer(store, track)
    lap(store, 100, [5, 45, 80], [20, 60, 95])
    expect(timer.laps().splits).toEqual([])
    track.set({ ...track.get(), sectors: [SPLIT] })
    expect(timer.laps().splits).toHaveLength(3)
    expect(timer.laps().crossings).toEqual([5, 45, 80])
  })
})
