import { expect, it } from 'vitest'
import { LiveStore } from './store'
import { createLiveSessionReader } from './snapshot'

const channels = [{ name: 'RPM', id: 11, meta: { order: 0 } }]
const metas = {}

it('reuses unchanged snapshots and keeps published data immutable as rows arrive', () => {
  const store = new LiveStore(4096)
  const read = createLiveSessionReader(store, () => '#fff')
  expect(read(channels, metas, 'car')).toBeNull()
  store.append([
    { t: 0, v: { RPM: 1000 } },
    { t: 1, v: { RPM: 2000 } },
  ])
  const first = read(channels, metas, 'car')!
  expect(read(channels, metas, 'car')).toBe(first)
  store.append([{ t: 2, v: { RPM: 3000 } }])
  const next = read(channels, metas, 'car')!
  expect(next).not.toBe(first)
  expect([...first.channels[0].data]).toEqual([1000, 2000])
  expect([...next.channels[0].data]).toEqual([1000, 2000, 3000])

  const edited = read(channels, { RPM: { order: 0, precision: 0 } }, 'car')!
  expect(edited.time).toBe(next.time)
  expect(edited.channels[0].data).toBe(next.channels[0].data)
  expect(edited.channels[0].precision).toBe(0)
})

it('invalidates snapshots when the store resets even if the row count is unchanged', () => {
  const store = new LiveStore(4096)
  const read = createLiveSessionReader(store, () => '#fff')
  store.append([
    { t: 0, v: { RPM: 1 } },
    { t: 1, v: { RPM: 2 } },
  ])
  const first = read(channels, metas, 'car')!
  store.reset()
  store.append([
    { t: 0, v: { RPM: 3 } },
    { t: 1, v: { RPM: 4 } },
  ])
  const next = read(channels, metas, 'car')!
  expect([...next.channels[0].data]).toEqual([3, 4])
  expect([...first.channels[0].data]).toEqual([1, 2])
})

it('keeps a published snapshot unchanged when the store grows and drops old rows', () => {
  const store = new LiveStore(6000)
  const read = createLiveSessionReader(store, () => '#fff')
  const rows = (from: number, n: number) =>
    Array.from({ length: n }, (_, k) => ({ t: from + k, v: { RPM: 10 * (from + k) } }))
  store.append(rows(0, 4000))
  const first = read(channels, metas, 'car')!
  store.append(rows(4000, 1900)) // grows
  const second = read(channels, metas, 'car')!
  store.append(rows(5900, 4000)) // drops the oldest rows, twice
  const third = read(channels, metas, 'car')!
  for (const [s, from, n] of [
    [first, 0, 4000],
    [second, 0, 5900],
    [third, 9900 - third.time.length, third.time.length],
  ] as const) {
    expect(s.time.length).toBe(n)
    expect(s.time.every((t, i) => t === from + i)).toBe(true)
    expect(s.channels[0].data.every((v, i) => v === 10 * (from + i))).toBe(true)
  }
  expect(third.time[0]).toBeGreaterThan(0)
})

it('drops old rows in place unless a snapshot holds them', () => {
  const store = new LiveStore(4096)
  const rows = (from: number, n: number) =>
    Array.from({ length: n }, (_, k) => ({ t: from + k, v: { RPM: from + k } }))
  const buffers = () => [store.times().buffer, store.column('RPM')!.buffer]
  store.append(rows(0, 4096))
  const unheld = buffers()
  store.append(rows(4096, 1)) // drops
  expect(buffers()).toEqual(unheld)
  expect(buffers()[0]).toBe(unheld[0])

  const read = createLiveSessionReader(store, () => '#fff')
  const held = read(channels, metas, 'car')!
  const first = held.time[0]
  store.append(rows(4097, 1100)) // drops while held
  expect(store.times().buffer).not.toBe(unheld[0])
  expect(held.time[0]).toBe(first)
  expect(held.time.every((t, i) => t === first + i)).toBe(true)

  const after = store.times().buffer
  store.append(rows(5197, 1100)) // nobody has read since: in place again
  expect(store.times().buffer).toBe(after)
})
