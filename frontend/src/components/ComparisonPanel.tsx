import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LogService } from '../../bindings/dawg_viewer/services'
import type { Session as LibrarySession } from '../../bindings/dawg_viewer/internal/sessionlibrary/models'
import type { Session } from '../data/session'
import type { Lap } from '../analysis/track'
import { beaconCrossings, findGps } from '../analysis/track'
import { sessionDistance, sessionLaps } from '../viewer/analysis'
import { useSplits, useTrack } from '../state/analysis'
import { openLog } from '../viewer/openLog'
import { createViewSync } from '../plot/sync'
import { mountPlot } from '../plot/mountPlot'
import { load, save } from '../state/storage'
import { toolbarButton } from '../ui'

interface Trace {
  path: string
  lap: number
  color: string
}
const COLORS = ['#f87171', '#60a5fa', '#34d399', '#fbbf24', '#c084fc']
const valid = (value: unknown): value is Trace[] =>
  Array.isArray(value) &&
  value.every(
    (t) => typeof t.path === 'string' && Number.isInteger(t.lap) && typeof t.color === 'string',
  )

export function ComparisonPanel({
  base,
  laps,
  onClose,
}: {
  base: Session
  laps: Lap[]
  onClose: () => void
}) {
  const key = `comparison.${base.path}`
  const [traces, setTraces] = useState<Trace[]>(() =>
    load(key, [{ path: base.path, lap: 0, color: COLORS[0] }], valid),
  )
  const [library, setLibrary] = useState<LibrarySession[]>([])
  const [loaded, setLoaded] = useState<Record<string, Session>>({ [base.path]: base })
  const [channel, setChannel] = useState('')
  const [alignment, setAlignment] = useState<'time' | 'distance'>(() =>
    load(`${key}.axis`, 'time', (v): v is 'time' | 'distance' => v === 'time' || v === 'distance'),
  )
  const [error, setError] = useState('')
  const track = useTrack()
  const splits = useSplits()
  const lapsFor = useCallback(
    (session: Session) => {
      if (session.path === base.path) return laps
      const gps = findGps(session.channels)
      const distance = sessionDistance(session, gps, track).distance
      const mode = session.fixedLaps ? 'manual' : (track.lapMode ?? 'loop')
      const crossings =
        gps && track.beacon && (mode === 'loop' || mode === 'gates')
          ? beaconCrossings(session.time, gps, track.beacon, track.radius, track.minLap)
          : []
      const finishes =
        gps && track.finish && mode === 'gates'
          ? beaconCrossings(session.time, gps, track.finish, track.radius, 1)
          : []
      return sessionLaps(
        session,
        distance,
        crossings,
        finishes,
        session.fixedLaps ?? splits[session.path],
        mode,
        undefined,
        track.runLength,
      )
    },
    [base.path, laps, splits, track],
  )
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void LogService.Sessions(false).then(
      (items) => setLibrary(items ?? []),
      (e: unknown) => setError(String(e)),
    )
  }, [])
  useEffect(() => {
    save(key, traces)
  }, [key, traces])
  useEffect(() => {
    save(`${key}.axis`, alignment)
  }, [key, alignment])
  useEffect(() => {
    let active = true
    for (const trace of traces) {
      if (trace.path === base.path || loaded[trace.path]) continue
      void openLog(trace.path).then(
        (session) => {
          if (active) setLoaded((old) => ({ ...old, [trace.path]: session }))
        },
        (e: unknown) => {
          if (active) setError(String(e))
        },
      )
    }
    return () => {
      active = false
    }
  }, [base.path, loaded, traces])
  const names = useMemo(() => {
    const all = traces.map((trace) => loaded[trace.path]).filter((s): s is Session => !!s)
    if (!all.length) return []
    return all[0].channels
      .filter((c) =>
        all.every((s) =>
          s.channels.some((other) => other.name === c.name && other.unit === c.unit),
        ),
      )
      .map((c) => c.name)
  }, [loaded, traces])
  const selected = names.includes(channel) ? channel : names[0]
  useEffect(() => {
    const element = host.current
    if (!element || !selected) return
    const available = traces.flatMap((trace) => {
      const session = loaded[trace.path]
      const data = session?.channels.find((c) => c.name === selected)
      if (!session || !data) return []
      const choices = lapsFor(session)
      const lap = trace.lap
        ? choices.find((l) => l.kind === 'lap' && l.number === trace.lap)
        : undefined
      const start = lap?.start ?? 0
      const end = lap?.end ?? session.time.length - 1
      const axis =
        alignment === 'distance'
          ? sessionDistance(session, findGps(session.channels), track).distance
          : session.time
      if (!axis || (alignment === 'distance' && !lap) || end <= start) return []
      return [{ trace, session, data, start, end, axis }]
    })
    if (!available.length) return
    const duration = Math.max(...available.map(({ axis, start, end }) => axis[end] - axis[start]))
    if (!(duration > 0)) return
    const count = Math.min(5000, Math.max(2, Math.ceil(duration * 50)))
    const x = Array.from({ length: count }, (_, i) => (duration * i) / (count - 1))
    const columns = available.map(({ data, axis, start, end }) => {
      const values: (number | null)[] = []
      let index = start
      for (const position of x) {
        while (index < end && axis[index + 1] - axis[start] < position) index++
        if (position > axis[end] - axis[start] || index >= end) {
          values.push(null)
          continue
        }
        const a = axis[index] - axis[start]
        const b = axis[index + 1] - axis[start]
        const fraction = b > a ? (position - a) / (b - a) : 0
        const value = data.data[index] + fraction * (data.data[index + 1] - data.data[index])
        values.push(Number.isFinite(value) ? value : null)
      }
      return values
    })
    const sync = createViewSync('comparison')
    const plot = mountPlot(element, {
      series: available.map(({ trace, session, data }) => ({
        name: `${session.name}${trace.lap ? ` lap ${trace.lap}` : ''}`,
        unit: data.unit,
        color: trace.color,
      })),
      data: [x, ...columns],
      sync,
      bounds: () => [0, duration],
      minSpan: 0.01,
      onCursor: () => {},
    })
    return () => plot.destroy()
  }, [alignment, base.path, lapsFor, loaded, selected, traces, track])
  const add = (path: string) =>
    setTraces((old) => [...old, { path, lap: 0, color: COLORS[old.length % COLORS.length] }])
  return (
    <section className="border-b border-zinc-800 bg-zinc-950 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-sm">Compare recordings</strong>
        <select
          aria-label="Add session"
          value=""
          onChange={(e) => {
            if (e.target.value) add(e.target.value)
          }}
          className="bg-zinc-900"
        >
          <option value="">Add session…</option>
          {library.map((item) => (
            <option key={item.id} value={`library:${item.id}:${item.revision}`}>
              {item.name} · v{item.revision}
            </option>
          ))}
        </select>
        <select
          aria-label="Comparison channel"
          value={selected ?? ''}
          onChange={(e) => setChannel(e.target.value)}
          className="bg-zinc-900"
        >
          {names.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label="Align traces by"
          value={alignment}
          onChange={(e) => setAlignment(e.target.value as 'time' | 'distance')}
          className="bg-zinc-900"
        >
          <option value="time">Elapsed time</option>
          <option value="distance">Lap distance</option>
        </select>
        <button className={toolbarButton} onClick={onClose}>
          Close
        </button>
      </div>
      {error && <p className="text-red-300">{error}</p>}
      {alignment === 'distance' && (
        <p className="mt-2 text-zinc-400">Select a lap with GPS distance for each trace.</p>
      )}
      <div className="my-2 flex flex-wrap gap-2">
        {traces.map((trace, i) => {
          const session = loaded[trace.path]
          const choices = session ? lapsFor(session) : []
          return (
            <span
              key={i}
              className="rounded border border-zinc-700 px-2 py-1"
              style={{ borderColor: trace.color }}
            >
              {session?.name ?? trace.path}
              <select
                aria-label={`Lap for trace ${i + 1}`}
                value={trace.lap}
                className="ml-2 bg-zinc-900"
                onChange={(e) =>
                  setTraces((old) =>
                    old.map((t, j) => (j === i ? { ...t, lap: Number(e.target.value) } : t)),
                  )
                }
              >
                <option value={0}>Whole recording</option>
                {choices
                  .filter((l) => l.kind === 'lap')
                  .map((lap) => (
                    <option key={lap.key} value={lap.number}>
                      Lap {lap.number}
                    </option>
                  ))}
              </select>
              <button
                aria-label={`Remove trace ${i + 1}`}
                className="ml-2"
                onClick={() => setTraces((old) => old.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </span>
          )
        })}
      </div>
      {selected ? (
        <div ref={host} className="h-56 w-full" />
      ) : (
        <p className="text-zinc-400">Select recordings with a shared channel.</p>
      )}
    </section>
  )
}
