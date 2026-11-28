import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Limits } from '../data/limits'
import type { Info } from '../../bindings/dawg_viewer/services/models'
import { formatRaw } from '../data/rawView'
import { withRaw, type ChannelReadings } from '../data/readings'
import { info } from '../live/connection'
import { onRawChange, rawChannels, rawFnFor } from '../state/rawChannels'
import { ChannelList, type ListChannel } from './ChannelList'
import { channelListWidth, clampListWidth, LIST_WIDTH } from '../state/channelListWidth'

const ch = (id: string, group = 'Engine'): ListChannel => ({
  id,
  name: id,
  group,
  unit: '°C',
  color: '#f87171',
})

const channels = [ch('Coolant'), ch('Oil Temp'), ch('AFR'), ch('Steer', 'Driver')]
const limits: Record<string, Limits> = {
  Coolant: { warnMax: 100, critMax: 108 },
  'Oil Temp': { warnMax: 102, critMax: 110 },
}

function fakeReadings(values: Record<string, number>) {
  let notify = () => {}
  const readings: ChannelReadings = {
    subscribe: (fn) => {
      notify = fn
      return () => {}
    },
    value: (id) => values[id],
    seen: (id) => (id in values ? [values[id] - 1, values[id] + 1] : null),
    limits: (id) => limits[id],
    format: (_id, v) => v.toFixed(1),
  }
  return { readings, values, notify: () => notify() }
}

const rowOrder = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-channel]')].map((el) => el.dataset.channel)

const show = (readings?: ChannelReadings) =>
  render(
    <ChannelList channels={channels} selectedIds={[]} dispatch={vi.fn()} readings={readings} />,
  )

describe('ChannelList readings', () => {
  it('shows each channel value beside it', () => {
    const { readings } = fakeReadings({ Coolant: 88, 'Oil Temp': 95 })
    show(readings)
    expect(screen.getByRole('button', { name: /Coolant.*88\.0/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Oil Temp.*95\.0/ })).toBeInTheDocument()
  })

  it('lists an out-of-range channel first in its group and counts it', async () => {
    const { readings } = fakeReadings({ Coolant: 88, 'Oil Temp': 104, AFR: 13 })
    const { container } = show(readings)
    expect(await screen.findByText('1 out of range')).toBeInTheDocument()
    expect(rowOrder(container)).toEqual(['Oil Temp', 'Coolant', 'AFR', 'Steer'])
  })

  it('puts critical before warning', async () => {
    const { readings } = fakeReadings({ Coolant: 103, 'Oil Temp': 115, AFR: 13 })
    const { container } = show(readings)
    expect(await screen.findByText('2 out of range')).toBeInTheDocument()
    expect(rowOrder(container).slice(0, 2)).toEqual(['Oil Temp', 'Coolant'])
  })

  it('repaints when the readings say values changed', async () => {
    const r = fakeReadings({ Coolant: 88 })
    show(r.readings)
    r.values.Coolant = 91
    r.notify()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Coolant.*91\.0/ })).toBeInTheDocument(),
    )
  })

  it('keeps the plain list when no readings are given', () => {
    const { container } = show()
    expect(rowOrder(container)).toEqual(['Coolant', 'Oil Temp', 'AFR', 'Steer'])
    expect(screen.queryByText(/out of range/)).not.toBeInTheDocument()
  })

  it('says the level in words, not only in colour', async () => {
    const { readings } = fakeReadings({ 'Oil Temp': 104 })
    show(readings)
    expect(
      await screen.findByRole('button', { name: /Oil Temp.*104\.0, warning/ }),
    ).toBeInTheDocument()
  })

  it('moves a channel back down as soon as it is in range again', async () => {
    const r = fakeReadings({ Coolant: 88, 'Oil Temp': 104, AFR: 13 })
    const { container } = show(r.readings)
    await screen.findByText('1 out of range')
    r.values['Oil Temp'] = 95
    r.notify()
    await waitFor(() => expect(screen.queryByText(/out of range/)).not.toBeInTheDocument())
    expect(rowOrder(container)).toEqual(['Coolant', 'Oil Temp', 'AFR', 'Steer'])
  })

  it('paints rows that come back after the filter is cleared without waiting for data', () => {
    const { readings } = fakeReadings({ Coolant: 88, AFR: 13 })
    show(readings)
    const filter = screen.getByRole('textbox', { name: 'Filter channels' })
    fireEvent.change(filter, { target: { value: 'cool' } })
    fireEvent.change(filter, { target: { value: '' } })
    expect(screen.getByRole('button', { name: /AFR.*13\.0/ })).toBeInTheDocument()
  })
})

describe('ChannelList repaint throttle', () => {
  afterEach(() => vi.useRealTimers())

  it('paints at most every 100 ms and always catches the last change', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const r = fakeReadings({ Coolant: 80 })
    show(r.readings)
    r.values.Coolant = 81
    r.notify()
    expect(screen.getByRole('button', { name: /Coolant.*80\.0/ })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(100))
    expect(screen.getByRole('button', { name: /Coolant.*81\.0/ })).toBeInTheDocument()
  })

  it('leaves no timer running after it is removed', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const r = fakeReadings({ Coolant: 80 })
    const { unmount } = show(r.readings)
    r.notify()
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('ChannelList width', () => {
  afterEach(() => act(() => channelListWidth.set(LIST_WIDTH.default)))

  const handle = () => screen.getByRole('separator', { name: 'Resize the channel list' })
  const list = () => handle().parentElement!

  it('drags wider without changing the text size, and keeps the width', () => {
    show()
    fireEvent.pointerDown(handle(), { button: 0, clientX: 240 })
    fireEvent.pointerMove(handle(), { clientX: 360 })
    expect(list().style.width).toBe('360px')
    expect(screen.getByRole('button', { name: /Coolant/ })).toHaveClass('text-sm')
    fireEvent.pointerUp(handle())
    expect(channelListWidth.get()).toBe(360)
    expect(handle()).toHaveAttribute('aria-valuenow', '360')
  })

  it('stays within its limits', () => {
    show()
    fireEvent.pointerDown(handle(), { button: 0, clientX: 240 })
    fireEvent.pointerMove(handle(), { clientX: 2000 })
    fireEvent.pointerUp(handle())
    expect(channelListWidth.get()).toBe(LIST_WIDTH.max)
  })

  it('nudges with arrow keys and resets on double-click', () => {
    show()
    fireEvent.keyDown(handle(), { key: 'ArrowRight' })
    expect(channelListWidth.get()).toBe(LIST_WIDTH.default + 16)
    fireEvent.doubleClick(handle())
    expect(channelListWidth.get()).toBe(LIST_WIDTH.default)
  })
})

describe('clampListWidth', () => {
  it('keeps the width within its limits', () => {
    expect(clampListWidth(100)).toBe(LIST_WIDTH.min)
    expect(clampListWidth(300.4)).toBe(300)
    expect(clampListWidth(9999)).toBe(LIST_WIDTH.max)
  })
})

describe('ChannelList raw switch', () => {
  // Coolant raw = value × 10, so its limits 100/108 are 1000/1080 raw.
  beforeEach(() =>
    act(() =>
      info.set({
        channels: {},
        calibrations: { Coolant: { type: 'linear', mult: 0.1, div: 1, add: 0 } },
      } as unknown as Info),
    ),
  )
  afterEach(() =>
    act(() => {
      rawChannels.set([])
      info.set(null)
    }),
  )

  it('offers raw only for channels whose calibration can be reversed', () => {
    show()
    expect(screen.getByRole('button', { name: 'Show Coolant raw' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show AFR raw' })).toBeNull()
  })

  it('shows the raw reading and unit, and still warns', async () => {
    const { readings: inner } = fakeReadings({ Coolant: 104, AFR: 13 })
    const readings = withRaw(inner, rawFnFor, onRawChange, formatRaw)
    const { container } = show(readings)
    expect(await screen.findByText('1 out of range')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show Coolant raw' }))
    expect(screen.getByRole('button', { name: 'Show Coolant raw' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Coolant.*1040/ })).toBeInTheDocument(),
    )
    expect(screen.getByText('1 out of range')).toBeInTheDocument()
    expect(rowOrder(container)[0]).toBe('Coolant')
  })
})
