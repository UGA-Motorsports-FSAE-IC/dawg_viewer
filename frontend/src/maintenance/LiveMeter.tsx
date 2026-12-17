import { useEffect, useState } from 'react'
import { Events } from '@wailsio/runtime'
import type { Vehicle } from '../../bindings/dawg_viewer/internal/maintenance/models'
import { status, testMode, useTestMode, useStatus } from '../live/connection'

export interface Meter {
  vehicle: Vehicle
  next?: { name: string; remaining: number }
}

// Deliberately ephemeral. Only a finalized recording can contribute to the book.
export default function LiveMeter({
  meter,
  shown,
  stop,
}: {
  meter: Meter
  shown: boolean
  stop: () => void
}) {
  const testing = useTestMode()
  const current = useStatus()
  const [seconds, setSeconds] = useState(0)
  const { vehicle: v, next } = meter
  useEffect(() => {
    let total = 0,
      prev = NaN,
      running = false,
      start = 0
    const off = Events.On('live:frame', (e) => {
      const st = status.get()
      if (testMode.get() || (v.profile && st.profile !== v.profile)) {
        prev = NaN
        return
      }
      if (st.startedAt !== start) {
        start = st.startedAt
        prev = NaN
        running = false
      }
      for (const row of e.data.rows ?? []) {
        const rpm = row.v?.[v.rpm]
        if (rpm === undefined) continue
        const dt = row.t - prev
        if (!Number.isFinite(rpm) || rpm < 0) {
          prev = NaN
          continue
        }
        if (dt > 0 && dt <= 2) {
          if (running) total += dt
        } else running = false
        running = rpm >= (running ? 0.8 : 1) * v.running
        prev = row.t
      }
    })
    const timer = window.setInterval(() => setSeconds(total), 1000)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [v])
  if (!shown) return null
  const remaining = next ? next.remaining - seconds / 3600 : undefined
  return (
    <div className="flex items-center gap-4 border-b border-zinc-800 bg-zinc-900 px-4 py-1 text-xs text-zinc-300">
      <strong>{v.name} · Live estimate</strong>
      {testing ? (
        'Paused in test mode'
      ) : v.profile && current.profile !== v.profile ? (
        'Waiting for ' + v.profile
      ) : (
        <>
          +{(seconds / 3600).toFixed(3)} engine h since armed
          {remaining !== undefined && (
            <span className={remaining <= 0 ? 'text-red-300' : ''}>
              {next?.name} · {remaining <= 0 ? 'Due' : remaining.toFixed(3) + ' h left · estimate'}
            </span>
          )}
        </>
      )}
      <button onClick={stop} className="ml-auto text-zinc-300 hover:text-white">
        Stop estimate
      </button>
    </div>
  )
}
