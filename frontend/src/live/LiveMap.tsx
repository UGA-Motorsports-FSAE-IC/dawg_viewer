import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { BentoSize } from '../state/liveBento'
import { orderSplits, sectorName } from '../analysis/sectors'
import { formatLapTime, lowerBound } from '../analysis/track'
import { mountTrackMap } from '../plot/trackMap'
import { MapBackgroundSelect } from '../components/MapBackgroundSelect'
import { ResizeEdge } from '../components/ResizeEdge'
import { rowsHeight } from '../components/liveRows'
import { clearSectors, toggleSector, track, useTrack } from '../state/analysis'
import { currentMapSource, mapBackground } from '../state/mapBackground'
import { toolbarButton, toolbarButtonActive } from '../ui'
import { onLiveFrame, store } from './connection'
import { LAT, LON, liveLaps, useLiveLaps } from './laps'
import { gapToBest, liveSectors } from './lapSectors'

const TRAIL_S = 120
const NO_SECTORS: never[] = []

const col = (names: string[]) => {
  for (const n of names) {
    const c = store.column(n)
    if (c) return c
  }
  return null
}

const signed = (v: number) =>
  Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)}` : ''
const tone = (d: number) =>
  !Number.isFinite(d) || Math.abs(d) < 0.01
    ? 'text-zinc-400'
    : d < 0
      ? 'text-sky-400'
      : 'text-amber-400'
const secs = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '–')

/**
 * The live track: the car on the GPS trace with the last two minutes in red,
 * the start/finish line and sector splits, and beside it the lap times and
 * the lap in progress sector by sector. A panel in the plot stack.
 */
export function LiveMap({
  onClose,
  bento = false,
  startDrag,
  size,
  onSize,
}: {
  onClose: () => void
  bento?: boolean
  startDrag?: (event: DragEvent<HTMLElement>) => void
  size?: BentoSize
  onSize?: (size: BentoSize) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const curRef = useRef<HTMLSpanElement>(null)
  const runRef = useRef<HTMLSpanElement>(null)
  const [picking, setPicking] = useState<'beacon' | 'sector' | null>(null)
  // Height in rows when dragged; otherwise it shares the space with the plots.
  const [rows, setRows] = useState<number | undefined>(undefined)
  const height = bento ? undefined : rowsHeight(rows)
  const pickRef = useRef(picking)
  const { beacon, sectors = NO_SECTORS } = useTrack()
  const laps = useLiveLaps()
  const sec = useMemo(() => liveSectors(laps, sectors.length), [laps, sectors.length])
  const gap = gapToBest(sec)
  const secRef = useRef(sec)
  useEffect(() => {
    pickRef.current = picking
    secRef.current = sec
  }, [picking, sec])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const map = mountTrackMap(host, {
      follow: true,
      look: 'live',
      track: () => {
        const lat = col(LAT)
        const lon = col(LON)
        if (!lat || !lon) return { lat: [], lon: [], n: 0 }
        return { lat, lon, n: Math.min(lat.length, lon.length) }
      },
      highlights: () => {
        const times = store.times()
        const n = times.length
        if (n === 0) return []
        return [{ start: lowerBound(times, times[n - 1] - TRAIL_S), end: n - 1, slot: 0 }]
      },
      cursor: () => (store.length > 0 ? [{ i: store.length - 1, slot: 0 }] : []),
      beacon: () => track.get().beacon,
      sectors: () => track.get().sectors ?? NO_SECTORS,
      background: currentMapSource,
      pickActive: () => pickRef.current !== null,
      pickHint: () =>
        pickRef.current === 'sector'
          ? 'Click the track to add a sector split, or click a split to remove it'
          : 'Click the start/finish line on the track',
      onPick: (lat, lon, mpp) => {
        if (pickRef.current === 'sector') {
          // Order splits along the last full lap, so S1, S2… follow the track.
          const { crossings } = liveLaps.laps()
          const times = store.times()
          const la = col(LAT)
          const lo = col(LON)
          const n = crossings.length
          toggleSector({ lat, lon }, Math.max(8, 12 * mpp), (all) =>
            n >= 2 && la && lo
              ? orderSplits(
                  la,
                  lo,
                  {
                    start: lowerBound(times, crossings[n - 2]),
                    end: lowerBound(times, crossings[n - 1]),
                  },
                  all,
                  Math.max(track.get().radius, 30),
                )
              : all,
          )
          return
        }
        track.set({ ...track.get(), beacon: { lat, lon } })
        pickRef.current = null
        setPicking(null)
      },
    })

    // The clocks that run every frame: the lap and the sector in progress.
    const update = () => {
      const times = store.times()
      const now = times.length ? times[times.length - 1] : NaN
      const cur = secRef.current.current
      if (curRef.current) curRef.current.textContent = cur ? formatLapTime(now - cur.start) : '–'
      if (runRef.current) {
        const from = cur ? (cur.passed[cur.passed.length - 1] ?? cur.start) : NaN
        runRef.current.textContent = Number.isFinite(from) ? secs(now - from) : '–'
      }
      map.redraw()
    }
    update()
    const off = onLiveFrame(update)
    const offLaps = liveLaps.subscribe(update)
    const offTrack = track.subscribe(update)
    const offBackground = mapBackground.subscribe(update)
    return () => {
      off()
      offLaps()
      offTrack()
      offBackground()
      map.destroy()
    }
  }, [])

  const cur = sec.current
  const lastLapNo = laps.crossings.length - 1
  const bestNo = sec.bestLap ? sec.perLap.indexOf(sec.bestLap) + 1 : 0

  return (
    <section
      aria-label="Track"
      className={`relative flex min-w-0 flex-1 flex-col bg-zinc-950 ${bento ? 'min-h-0' : height ? '' : 'min-h-[22rem]'}`}
      style={height ? { height, flex: 'none' } : undefined}
      data-fixed-height={height ? '' : undefined}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-1.5 text-xs">
        <span
          draggable={bento}
          onDragStart={startDrag}
          className={`text-zinc-500 ${bento ? 'cursor-grab' : ''}`}
        >
          Track
        </span>
        {bento && onSize && (
          <>
            <button
              type="button"
              aria-label="Toggle height track-map"
              aria-pressed={size?.height === 'tall'}
              className="rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              onClick={() =>
                onSize({
                  width: size?.width ?? 'half',
                  height: size?.height === 'tall' ? 'short' : 'tall',
                })
              }
            >
              T
            </button>
            <button
              type="button"
              aria-label="Toggle width track-map"
              aria-pressed={size?.width === 'full'}
              className="rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              onClick={() =>
                onSize({
                  height: size?.height ?? 'short',
                  width: size?.width === 'full' ? 'half' : 'full',
                })
              }
            >
              W
            </button>
          </>
        )}
        <button
          type="button"
          className={picking === 'beacon' ? toolbarButtonActive : toolbarButton}
          title="Click the track where the start/finish line is"
          onClick={() => setPicking((p) => (p === 'beacon' ? null : 'beacon'))}
        >
          {picking === 'beacon'
            ? 'Click the track…'
            : beacon
              ? 'Move start/finish'
              : 'Set start/finish'}
        </button>
        <button
          type="button"
          aria-pressed={picking === 'sector'}
          className={picking === 'sector' ? toolbarButtonActive : toolbarButton}
          title="Click the track to add sector splits; click a split to remove it"
          onClick={() => setPicking((p) => (p === 'sector' ? null : 'sector'))}
        >
          {picking === 'sector'
            ? 'Done'
            : sectors.length
              ? `Sectors (${sectors.length + 1})`
              : 'Add sectors'}
        </button>
        {picking === 'sector' && sectors.length > 0 && (
          <button type="button" className={toolbarButton} onClick={clearSectors}>
            Clear sectors
          </button>
        )}
        <span className="ml-auto rounded bg-zinc-950/80 text-xs">
          <MapBackgroundSelect />
        </span>
        <button
          type="button"
          aria-label="Hide track map"
          className="text-zinc-600 hover:text-zinc-200"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1">
          <div ref={hostRef} className="absolute inset-0 cursor-crosshair" />
          <p className="pointer-events-none absolute bottom-1 left-2 text-[11px] text-zinc-600">
            Last {TRAIL_S / 60} min in red. Wheel to zoom, drag to pan, double-click to fit.
          </p>
        </div>
        <div className="flex w-64 shrink-0 flex-col overflow-y-auto border-l border-zinc-800 text-xs tabular-nums">
          <div className="grid grid-cols-3 gap-2 border-b border-zinc-800 px-3 py-2">
            <span className="flex flex-col gap-0.5">
              <span className="text-[11px] tracking-wider text-zinc-500 uppercase">Current</span>
              <span ref={curRef} className="text-base font-semibold text-zinc-50">
                –
              </span>
              <span
                title="Against the best lap at the last sector split passed"
                className={`text-[11px] ${gap ? tone(gap.delta) : 'text-zinc-600'}`}
              >
                {gap ? `${signed(gap.delta)} at ${gap.at}` : '–'}
              </span>
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[11px] tracking-wider text-zinc-500 uppercase">Last</span>
              <span className="text-base font-semibold text-zinc-200">
                {formatLapTime(laps.lastLap)}
              </span>
              <span className="text-[11px] text-zinc-500">
                {lastLapNo > 0 ? `L${lastLapNo}` : ''}
              </span>
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[11px] tracking-wider text-zinc-500 uppercase">Best</span>
              <span className="text-base font-semibold text-violet-300">
                {formatLapTime(laps.bestLap)}
              </span>
              <span className="text-[11px] text-zinc-500">{bestNo > 0 ? `L${bestNo}` : ''}</span>
            </span>
          </div>
          <table className="w-full">
            <thead className="text-[11px] text-zinc-500">
              <tr>
                <th className="px-3 py-1 text-left font-normal">Sector</th>
                <th className="px-2 py-1 text-right font-normal">This lap</th>
                <th className="px-2 py-1 text-right font-normal">Δ</th>
                <th className="px-3 py-1 text-right font-normal">Best</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: sec.count }, (_, k) => {
                const passed = cur?.passed ?? []
                const from = k === 0 ? cur?.start : passed[k - 1]
                const done = cur != null && k < passed.length
                const running = cur != null && k === passed.length
                const t = done && from !== undefined ? passed[k] - from : NaN
                const d = t - sec.best[k]
                return (
                  <tr key={k} className={running ? 'bg-zinc-900 text-zinc-50' : 'text-zinc-300'}>
                    <td className="px-3 py-1">{sectorName(k)}</td>
                    <td className="px-2 py-1 text-right">
                      {running ? <span ref={runRef}>–</span> : secs(t)}
                    </td>
                    <td className={`px-2 py-1 text-right ${done ? tone(d) : ''}`}>
                      {done ? signed(d) : ''}
                    </td>
                    <td className="px-3 py-1 text-right text-violet-300">{secs(sec.best[k])}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!beacon && (
            <p className="px-3 py-2 text-zinc-500">
              Set the start/finish line on the map to time laps.
            </p>
          )}
          {beacon && sectors.length === 0 && (
            <p className="px-3 py-2 text-zinc-500">
              Use <b>Add sectors</b> and click the map where each sector should end.
            </p>
          )}
        </div>
      </div>
      {!bento && <ResizeEdge label="track map" rows={rows} onRows={setRows} />}
    </section>
  )
}
