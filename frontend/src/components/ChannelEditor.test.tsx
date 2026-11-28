import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Info } from '../../bindings/dawg_viewer/services/models'
import { info } from '../live/connection'
import { ChannelEditor } from './ChannelEditor'

const saveChannel = vi.hoisted(() => vi.fn())
vi.mock('../../bindings/dawg_viewer/services', async (load) => ({
  ...(await load<object>()),
  LiveService: { SaveChannel: saveChannel },
}))

function setMeta(meta: Record<string, unknown>) {
  act(() =>
    info.set({ channels: { CLT1: { order: 0, ...meta } }, calibrations: {} } as unknown as Info),
  )
}

function open() {
  const onClose = vi.fn()
  render(
    <ChannelEditor
      name="CLT1"
      color="#ff0000"
      unit="°C"
      precision={1}
      group="Engine"
      groups={['Engine']}
      canCalibrate={false}
      currentValue={() => 90}
      valueSource="Latest"
      onClose={onClose}
    />,
  )
  return onClose
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

describe('ChannelEditor warning limits', () => {
  afterEach(() => {
    saveChannel.mockReset()
    act(() => info.set(null))
  })

  it('shows the saved limits', () => {
    setMeta({ warnMax: 100, critMax: 108 })
    open()
    expect(screen.getByLabelText('Warning above')).toHaveValue('100')
    expect(screen.getByLabelText('Critical above')).toHaveValue('108')
    expect(screen.getByLabelText('Warning below')).toHaveValue('')
  })

  it('saves new limits to the profile and clears emptied ones', async () => {
    setMeta({ warnMax: 100, critMax: 108, warnMin: 60 })
    saveChannel.mockResolvedValue({ channels: {}, calibrations: {} })
    const onClose = open()
    fireEvent.change(screen.getByLabelText('Warning above'), { target: { value: '102' } })
    fireEvent.change(screen.getByLabelText('Warning below'), { target: { value: '' } })
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(saveChannel.mock.calls[0][0].meta).toMatchObject({
      critMin: null,
      warnMin: null,
      warnMax: 102,
      critMax: 108,
    })
  })

  it('refuses limits in the wrong order and saves nothing', () => {
    setMeta({})
    open()
    fireEvent.change(screen.getByLabelText('Warning above'), { target: { value: '110' } })
    fireEvent.change(screen.getByLabelText('Critical above'), { target: { value: '100' } })
    expect(screen.getAllByText(/critical high limit must be above/).length).toBeGreaterThan(0)
    save()
    expect(saveChannel).not.toHaveBeenCalled()
  })
})
