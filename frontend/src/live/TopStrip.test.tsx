import { afterEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import { setLiveShown, store } from './connection'
import { TopStrip } from './TopStrip'

const meta = (patch: Partial<ChannelMeta>): ChannelMeta =>
  ({ order: 0, precision: 1, ...patch }) as ChannelMeta

afterEach(() => {
  setLiveShown(false)
  store.reset()
})

describe('TopStrip', () => {
  it('shows pinned values and says when every limited channel is in range', () => {
    store.append([{ t: 1, v: { RPM: 9290, OilTemp: 90 } }])
    render(
      <TopStrip
        metas={{
          RPM: meta({ pinned: true, precision: 0 }),
          OilTemp: meta({ warnMax: 102, critMax: 110 }),
        }}
      />,
    )
    expect(screen.getByText('RPM')).toBeInTheDocument()
    expect(screen.getByText('9290')).toBeInTheDocument()
    expect(screen.getByText('All channels in range')).toBeInTheDocument()
  })

  it('adds a chip for each out-of-range channel, critical first', async () => {
    store.append([{ t: 1, v: { OilTemp: 104, Coolant: 112, Battery: 13.6 } }])
    const { container } = render(
      <TopStrip
        metas={{
          OilTemp: meta({ label: 'Oil Temp', warnMax: 102, critMax: 110 }),
          Coolant: meta({ warnMax: 100, critMax: 108, order: 1 }),
          Battery: meta({ warnMin: 12.5, critMin: 11.5, order: 2 }),
        }}
      />,
    )
    expect(await screen.findByText('critical')).toBeInTheDocument()
    expect(screen.getByText('warning')).toBeInTheDocument()
    expect(screen.queryByText('All channels in range')).not.toBeInTheDocument()
    const chips = [...container.querySelectorAll('.border')].map((el) => el.textContent)
    expect(chips[0]).toContain('Coolant')
    expect(chips[0]).toContain('112.0')
    expect(chips[1]).toContain('Oil Temp')
  })

  it('does not claim everything is in range before any data arrives', () => {
    render(<TopStrip metas={{ OilTemp: meta({ warnMax: 102 }) }} />)
    expect(screen.queryByText('All channels in range')).not.toBeInTheDocument()
  })

  it('drops a chip as soon as the channel is back in range', async () => {
    setLiveShown(true)
    store.append([{ t: 1, v: { OilTemp: 104 } }])
    render(<TopStrip metas={{ OilTemp: meta({ warnMax: 102 }) }} />)
    expect(await screen.findByText('warning')).toBeInTheDocument()
    store.append([{ t: 2, v: { OilTemp: 95 } }])
    expect(
      await screen.findByText('All channels in range', {}, { timeout: 1500 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('warning')).not.toBeInTheDocument()
  })

  it('draws nothing with no pinned or limited channels', () => {
    const { container } = render(<TopStrip metas={{ RPM: meta({}) }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
