import { describe, expect, it, vi } from 'vitest'
import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import type { Channel } from '../data/session'
import { createViewSync } from '../plot/sync'
import { viewerReadings } from './readings'
import type { XView } from './xview'

const channel = {
  id: 'oil',
  name: 'OilTemp',
  group: 'Engine',
  unit: '',
  color: '#fff',
  precision: 1,
  data: Float64Array.from([80, 85, 90, 104, 100, 95]),
} as Channel

// Cursor index i shows sample i + 1; the visible range is samples 1..3.
const view = {
  samplesAt: (idx: number) => [idx + 1],
  visible: () => [{ slot: 0, start: 1, end: 3 }],
} as unknown as XView

function setup() {
  const sync = createViewSync('test')
  const metas = { OilTemp: { order: 0, warnMax: 102 } as ChannelMeta }
  const r = viewerReadings(
    (id) => (id === 'oil' ? channel : undefined),
    view,
    sync,
    () => metas,
  )
  return { sync, r, metas }
}

describe('viewerReadings', () => {
  it('has no value until the cursor is on a plot', () => {
    const { sync, r } = setup()
    r.subscribe(() => {})
    expect(r.value('oil')).toBeUndefined()
    sync.publishCursor(2)
    expect(r.value('oil')).toBe(104)
    sync.publishCursor(null)
    expect(r.value('oil')).toBeUndefined()
  })

  it('tells the list when the cursor or the view moves', () => {
    const { sync, r } = setup()
    const fn = vi.fn()
    const off = r.subscribe(fn)
    sync.publishCursor(1)
    sync.setRange({ min: 0, max: 1 })
    expect(fn).toHaveBeenCalledTimes(2)
    off()
    sync.publishCursor(2)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('finds the min-max over the visible samples, end included', () => {
    const { r } = setup()
    expect(r.seen('oil')).toEqual([85, 104])
  })

  it('matches limits to the log channel by name and formats with its precision', () => {
    const { r, metas } = setup()
    expect(r.limits('oil')).toBe(metas.OilTemp)
    expect(r.format('oil', 104.26)).toBe('104.3')
    expect(r.limits('missing')).toBeUndefined()
  })
})
