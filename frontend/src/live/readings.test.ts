import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import { store } from './connection'
import { liveSync } from './follow'
import { liveReadings } from './readings'

const metas: Record<string, ChannelMeta> = {
  OilTemp: { order: 0, precision: 1, warnMax: 102 } as ChannelMeta,
}

afterEach(() => {
  store.reset()
  vi.restoreAllMocks()
})

describe('liveReadings', () => {
  it('reads the newest value, its limits and its format', () => {
    store.append([
      { t: 1, v: { OilTemp: 90 } },
      { t: 2, v: { OilTemp: 95.25 } },
    ])
    const r = liveReadings(() => metas)
    expect(r.value('OilTemp')).toBe(95.25)
    expect(r.limits('OilTemp')).toBe(metas.OilTemp)
    expect(r.format('OilTemp', 95.25)).toBe('95.3')
  })

  it('finds the min-max over the rows the live plots show', () => {
    store.append([1, 2, 3, 4, 5].map((t) => ({ t, v: { OilTemp: t * 10 } })))
    liveSync.setRange({ min: 2, max: 4 })
    const r = liveReadings(() => metas)
    expect(r.seen('OilTemp')).toEqual([20, 40])
  })

  it('works the min-max out again once its cache is stale', () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    store.append([1, 2, 3].map((t) => ({ t, v: { OilTemp: t } })))
    liveSync.setRange({ min: 1, max: 3 })
    const r = liveReadings(() => metas)
    expect(r.seen('OilTemp')).toEqual([1, 3])
    store.append([{ t: 3, v: { OilTemp: 99 } }])
    expect(r.seen('OilTemp')).toEqual([1, 3])
    now += 300
    expect(r.seen('OilTemp')).toEqual([1, 99])
  })

  it('has nothing to show for a channel without data', () => {
    const r = liveReadings(() => metas)
    expect(r.value('OilTemp')).toBeUndefined()
    expect(r.seen('OilTemp')).toBeNull()
  })
})
