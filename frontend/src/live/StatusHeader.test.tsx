import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { emptyStatus, status } from './connection'
import { StatusHeader } from './StatusHeader'

it('shows the connection state and device IP without the listening endpoint', () => {
  status.set({
    ...emptyStatus(),
    state: 'receiving',
    listen: '0.0.0.0:5000',
    deviceIp: '192.168.1.10',
    deviceSource: 'telemetry',
  })
  try {
    render(<StatusHeader />)
    expect(screen.getByText('Receiving')).toBeInTheDocument()
    expect(screen.getByText(/Device 192\.168\.1\.10/)).toBeInTheDocument()
    expect(screen.queryByText(/listening on/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/0\.0\.0\.0:5000/)).not.toBeInTheDocument()
  } finally {
    status.set(emptyStatus())
  }
})
