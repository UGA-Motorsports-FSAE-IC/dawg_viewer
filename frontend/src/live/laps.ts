import { useSyncExternalStore } from 'react'
import { lowerBound, validFix } from '../analysis/track'
import type { TrackSettings } from '../analysis/settings'
import { track } from '../state/analysis'
import { store } from './connection'
import type { LiveStore } from './store'

export const LAT = ['PosLat', 'Lat', 'Latitude']
export const LON = ['PosLong', 'PosLon', 'Lon', 'Longitude']

/** Start/finish crossings seen so far, with the lap times between them. */
export interface LiveLaps {
  /** Times of each start/finish crossing, oldest first. Lap n runs from crossings[n - 1]. */
  crossings: readonly number[]
  lastLap: number
  bestLap: number
  /** Times the car passed each sector split (k is its index in track.sectors), oldest first. */
  splits: readonly { t: number; k: number }[]
}

export interface LapTimer {
  laps(): LiveLaps
  /** Called when a crossing is added or the laps are cleared. */
  subscribe(fn: () => void): () => void
  dispose(): void
}

type Column = (names: string[]) => Float64Array | null

const EMPTY: LiveLaps = { crossings: [], lastLap: NaN, bestLap: NaN, splits: [] }
/** A split passed again within this many seconds is the same pass. */
const SPLIT_GAP_S = 3

/**
 * Times laps on live data against the start/finish beacon: a lap ends at the
 * closest fix to the beacon in each pass within `radius`, and passes less
 * than `minLap` after the last crossing are ignored. Works through new rows
 * as they arrive, so it keeps timing whether or not anything shows the laps.
 * Moving the beacon or clearing the data starts over.
 */
export function createLapTimer(
  store: Pick<LiveStore, 'times' | 'column' | 'subscribe' | 'length'>,
  track: { get(): TrackSettings; subscribe(fn: () => void): () => void },
): LapTimer {
  const listeners = new Set<() => void>()
  let laps = EMPTY
  let doneT = -Infinity
  let visitBest = Infinity
  let visitT = NaN
  let timedBeacon = track.get().beacon
  let timedSectors = track.get().sectors
  // Per split: the closest fix of the pass in progress.
  let splitBest: number[] = []
  let splitT: number[] = []

  const col: Column = (names) => {
    for (const n of names) {
      const c = store.column(n)
      if (c) return c
    }
    return null
  }
  const emit = () => {
    for (const fn of listeners) fn()
  }
  const clear = () => {
    const had = laps.crossings.length > 0 || laps.splits.length > 0
    laps = EMPTY
    doneT = -Infinity
    visitBest = Infinity
    visitT = NaN
    splitBest = []
    splitT = []
    if (had) emit()
  }

  const run = () => {
    const b = track.get().beacon
    const sectors = track.get().sectors ?? []
    // A moved beacon or changed splits: time again from the oldest data kept.
    if (b !== timedBeacon || track.get().sectors !== timedSectors) {
      timedBeacon = b
      timedSectors = track.get().sectors
      clear()
    }
    if (store.length === 0) {
      clear()
      return
    }
    const times = store.times()
    const lat = col(LAT)
    const lon = col(LON)
    if (!b || !lat || !lon) return
    const { radius, minLap } = track.get()
    const kx = Math.cos((b.lat * Math.PI) / 180) * 111320
    const added: number[] = []
    const addedSplits: { t: number; k: number }[] = []
    const lastSplit = sectors.map(
      (_, k) => [...laps.splits].reverse().find((x) => x.k === k)?.t ?? -Infinity,
    )
    const skx = sectors.map((p) => Math.cos((p.lat * Math.PI) / 180) * 111320)
    let last = laps.crossings[laps.crossings.length - 1] ?? NaN
    let { lastLap, bestLap } = laps
    for (let i = lowerBound(times, doneT + 1e-9); i < times.length; i++) {
      doneT = times[i]
      if (!validFix(lat[i], lon[i])) continue
      for (let k = 0; k < sectors.length; k++) {
        const p = sectors[k]
        const ds = Math.hypot((lon[i] - p.lon) * skx[k], (lat[i] - p.lat) * 111320)
        if (ds <= radius) {
          if (!(ds >= (splitBest[k] ?? Infinity))) {
            splitBest[k] = ds
            splitT[k] = times[i]
          }
        } else if (Number.isFinite(splitT[k])) {
          if (splitT[k] - lastSplit[k] >= SPLIT_GAP_S) {
            addedSplits.push({ t: splitT[k], k })
            lastSplit[k] = splitT[k]
          }
          splitT[k] = NaN
          splitBest[k] = Infinity
        }
      }
      const d = Math.hypot((lon[i] - b.lon) * kx, (lat[i] - b.lat) * 111320)
      if (d <= radius) {
        if (d < visitBest) {
          visitBest = d
          visitT = times[i]
        }
      } else if (Number.isFinite(visitT)) {
        if (!Number.isFinite(last) || visitT - last >= minLap) {
          if (Number.isFinite(last)) {
            lastLap = visitT - last
            if (!Number.isFinite(bestLap) || lastLap < bestLap) bestLap = lastLap
          }
          last = visitT
          added.push(visitT)
        }
        visitT = NaN
        visitBest = Infinity
      }
    }
    if (added.length || addedSplits.length) {
      laps = {
        crossings: [...laps.crossings, ...added],
        lastLap,
        bestLap,
        splits: [...laps.splits, ...addedSplits],
      }
      emit()
    }
  }

  run()
  const offStore = store.subscribe(run)
  const offTrack = track.subscribe(run)
  return {
    laps: () => laps,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    dispose() {
      offStore()
      offTrack()
    },
  }
}

/** Scrollbar markers for the laps: one labelled line per crossing. */
export function lapMarkers(laps: LiveLaps): { x: number; label: string }[] {
  return laps.crossings.map((x, i) => ({ x, label: `L${i + 1}` }))
}

/** The app's live lap timer. */
export const liveLaps = createLapTimer(store, track)

export const useLiveLaps = () => useSyncExternalStore(liveLaps.subscribe, liveLaps.laps)
