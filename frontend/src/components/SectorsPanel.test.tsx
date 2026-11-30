import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Lap } from '../analysis/track'
import type { Session } from '../data/session'
import { createViewSync } from '../plot/sync'
import { DEFAULT_TRACK, track } from '../state/analysis'
import { panelDefaults, type Panel } from '../state/layout'
import { timeView } from '../viewer/xview'
import { SectorsPanel } from './SectorsPanel'

// Out 20 fixes north and back, three times, 1 fix/s; lap 2 is slow out.
const lat: number[] = []
const time: number[] = []
const laps: Lap[] = []
let t = 0
for (const [n, slow] of [
  [1, 1],
  [2, 1.5],
  [3, 1],
] as const) {
  const start = lat.length
  const t0 = t
  for (let i = 0; i < 20; i++) {
    lat.push(40 + i * 0.0001)
    time.push(t)
    t += i < 10 ? slow : 1
  }
  for (let i = 20; i > 0; i--) {
    lat.push(40 + i * 0.0001)
    time.push(t)
    t += 1
  }
  laps.push({
    key: `L${n}`,
    label: String(n),
    kind: 'lap',
    number: n,
    start,
    end: lat.length - 1,
    t0,
    t1: t,
    time: t - t0,
    distance: 0,
  })
}
const gps = {
  lat: Float64Array.from(lat),
  lon: new Float64Array(lat.length).fill(-75),
  latId: 'PosLat',
  lonId: 'PosLong',
}
const session = {
  time: Float64Array.from(time),
  channels: [],
  byId: new Map(),
} as unknown as Session
const panel: Panel = { id: 1, ...panelDefaults('sectors'), channelIds: [] }

function show() {
  const sync = createViewSync('test-sectors')
  const view = timeView(session.time, laps)
  const setRange = vi.spyOn(sync, 'setRange')
  render(
    <SectorsPanel
      panel={panel}
      index={0}
      active={false}
      session={session}
      gps={gps}
      laps={laps}
      distance={null}
      view={view}
      sync={sync}
      dispatch={vi.fn()}
    />,
  )
  return { setRange }
}

describe('SectorsPanel', () => {
  afterEach(() => act(() => track.set(DEFAULT_TRACK)))

  it('asks for a start/finish line before laps are timed', () => {
    show()
    expect(screen.getByText(/Set a start\/finish line/)).toBeInTheDocument()
  })

  it('compares the last lap with the fastest, sector by sector', () => {
    act(() =>
      track.set({
        ...DEFAULT_TRACK,
        beacon: { lat: 40, lon: -75 },
        sectors: [{ lat: 40 + 19 * 0.0001, lon: -75 }],
      }),
    )
    show()
    expect(screen.getByText(/L3 vs L1 \(fastest\)/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^S[12]/ })).toHaveLength(2)
    expect(screen.getByText('Theoretical best').parentElement).toHaveTextContent(
      /Theoretical best40\.000±0\.000 vs best lap/,
    )
  })

  it('zooms to a sector when clicked', () => {
    act(() =>
      track.set({
        ...DEFAULT_TRACK,
        beacon: { lat: 40, lon: -75 },
        sectors: [{ lat: 40 + 19 * 0.0001, lon: -75 }],
      }),
    )
    const { setRange } = show()
    fireEvent.click(screen.getAllByRole('button', { name: /^S1/ })[0])
    expect(setRange).toHaveBeenCalledWith({ min: laps[2].t0, max: laps[2].t0 + 19 })
  })

  it('explains how to add splits when there are none', () => {
    act(() => track.set({ ...DEFAULT_TRACK, beacon: { lat: 40, lon: -75 } }))
    show()
    expect(screen.getByText(/Add sectors/)).toBeInTheDocument()
  })
})
