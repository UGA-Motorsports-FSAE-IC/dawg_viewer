import { memo, useEffect, useRef, useState, type Dispatch } from 'react'
import { rangeStats } from '../analysis/stats'
import { orderSplits } from '../analysis/sectors'
import type { Gps, Lap } from '../analysis/track'
import type { Session } from '../data/session'
import { RAMP_CSS } from '../plot/canvas'
import type { ViewSync } from '../plot/sync'
import { mountTrackMap } from '../plot/trackMap'
import { clearSectors, toggleSector, updateTrack, useTrack } from '../state/analysis'
import { useMapSource } from '../state/mapBackground'
import type { LayoutAction, Panel } from '../state/layout'
import { toolbarButton, toolbarButtonActive } from '../ui'
import type { XView } from '../viewer/xview'
import { MapBackgroundSelect } from './MapBackgroundSelect'
import { ChannelSelect, PanelFrame } from './PanelFrame'

const NO_SECTORS: never[] = []

interface Props {
  panel: Panel
  index: number
  active: boolean
  session: Session
  gps: Gps | null
  /** Laps of the log, to put new sector splits in track order. */
  laps?: Lap[]
  view: XView
  sync: ViewSync
  dispatch: Dispatch<LayoutAction>
}

export const TrackMapPanel = memo(function TrackMapPanel({
  panel,
  index,
  active,
  session,
  gps,
  laps,
  view,
  sync,
  dispatch,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const loRef = useRef<HTMLSpanElement>(null)
  const hiRef = useRef<HTMLSpanElement>(null)
  const { beacon, sectors = NO_SECTORS, radius } = useTrack()
  // What a click on the map sets: the start/finish line, or a sector split.
  const [picking, setPicking] = useState<'beacon' | 'sector' | null>(null)
  const pickRef = useRef(picking)
  const beaconRef = useRef(beacon)
  const sectorsRef = useRef(sectors)
  const lapsRef = useRef(laps)
  const background = useMapSource()
  const backgroundRef = useRef(background)
  const showTrace = !panel.hideTrace
  const showTraceRef = useRef(showTrace)

  const colorId = panel.channelIds[0] ?? ''
  const colorCh = session.byId.get(colorId)
  const redrawRef = useRef<() => void>(() => {})

  useEffect(() => {
    const host = hostRef.current
    if (!host || !gps) return
    let cursorIdx: number | null = null
    let colorRange = { lo: 0, hi: 1 }
    const map = mountTrackMap(host, {
      track: () => ({ lat: gps.lat, lon: gps.lon, n: gps.lat.length }),
      highlights: () => {
        const sets = view.visible(sync.range())
        if (colorCh) {
          let lo = Infinity
          let hi = -Infinity
          for (const s of sets) {
            const st = rangeStats(colorCh.data, s.start, s.end)
            if (st.count === 0) continue
            lo = Math.min(lo, st.min)
            hi = Math.max(hi, st.max)
          }
          colorRange = Number.isFinite(lo) ? { lo, hi } : { lo: 0, hi: 1 }
          const p = colorCh.precision
          if (loRef.current) loRef.current.textContent = colorRange.lo.toFixed(p)
          if (hiRef.current) hiRef.current.textContent = colorRange.hi.toFixed(p)
        }
        return sets
      },
      color: () =>
        colorCh && view.slots.length === 1 ? { data: colorCh.data, ...colorRange } : null,
      cursor: () =>
        cursorIdx == null ? [] : view.samplesAt(cursorIdx).map((i, slot) => ({ i, slot })),
      beacon: () => beaconRef.current,
      sectors: () => sectorsRef.current,
      pickActive: () => pickRef.current !== null,
      pickHint: () =>
        pickRef.current === 'sector'
          ? 'Click the track to add a sector split, or click a split to remove it'
          : 'Click the start/finish line on the track',
      background: () => backgroundRef.current,
      showTrace: () => showTraceRef.current,
      onPick: (lat, lon, mpp) => {
        if (pickRef.current === 'sector') {
          // Order new splits along a full lap, so S1, S2… follow the track.
          const lap = lapsRef.current?.find((l) => l.kind === 'lap')
          toggleSector({ lat, lon }, Math.max(8, 12 * mpp), (all) =>
            lap ? orderSplits(gps.lat, gps.lon, lap, all, Math.max(radius, 30)) : all,
          )
          return
        }
        updateTrack({ beacon: { lat, lon } })
        setPicking(null)
      },
    })
    redrawRef.current = map.redraw
    const offRange = sync.onRange(map.redraw)
    const offCursor = sync.onCursor((idx) => {
      cursorIdx = idx
      map.redrawCursor()
    })
    return () => {
      offRange()
      offCursor()
      map.destroy()
      redrawRef.current = () => {}
    }
    // radius only orders new splits; the map needn't be rebuilt for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gps, colorCh, view, sync])

  useEffect(() => {
    pickRef.current = picking
    beaconRef.current = beacon
    sectorsRef.current = sectors
    lapsRef.current = laps
    backgroundRef.current = background
    showTraceRef.current = showTrace
    redrawRef.current()
  }, [beacon, sectors, laps, picking, background, showTrace])

  return (
    <PanelFrame
      panel={panel}
      active={active}
      dispatch={dispatch}
      title={`Track ${index + 1}`}
      legend={
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <ChannelSelect
            label="Colour"
            value={colorId}
            channels={session.channels}
            allowNone={view.slots.length > 1 ? 'By lap' : 'None'}
            onChange={(v) =>
              dispatch({ type: 'setPanel', panelId: panel.id, patch: { channelIds: v ? [v] : [] } })
            }
          />
          {colorCh && view.slots.length === 1 && (
            <span className="flex items-center gap-1 text-zinc-500 tabular-nums">
              <span ref={loRef} />
              <span className="h-2 w-16 rounded-sm" style={{ background: RAMP_CSS }} />
              <span ref={hiRef} />
            </span>
          )}
          {gps && (
            <button
              type="button"
              className={showTrace ? toolbarButtonActive : toolbarButton}
              aria-pressed={showTrace}
              title="Show the whole session's trace in grey under the laps in view"
              onClick={() =>
                dispatch({
                  type: 'setPanel',
                  panelId: panel.id,
                  patch: { hideTrace: showTrace },
                })
              }
            >
              All laps
            </button>
          )}
          {gps && (
            <button
              type="button"
              className={picking === 'beacon' ? toolbarButtonActive : toolbarButton}
              title="Click the track where the start/finish line is; laps are timed from there"
              onClick={() => setPicking((p) => (p === 'beacon' ? null : 'beacon'))}
            >
              {picking === 'beacon'
                ? 'Click the track…'
                : beacon
                  ? 'Move start/finish'
                  : 'Set start/finish'}
            </button>
          )}
          {gps && (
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
          )}
          {gps && picking === 'sector' && sectors.length > 0 && (
            <button type="button" className={toolbarButton} onClick={clearSectors}>
              Clear sectors
            </button>
          )}
        </div>
      }
    >
      {gps ? (
        <>
          <div ref={hostRef} className="absolute inset-0 cursor-crosshair" />
          <div className="absolute top-1.5 right-1.5 z-10 rounded bg-zinc-950/80 px-1.5 py-0.5 text-xs">
            <MapBackgroundSelect />
          </div>
        </>
      ) : (
        <p className="absolute inset-0 grid place-items-center px-4 text-center text-sm text-zinc-600">
          This log has no GPS position (PosLat / PosLong)
        </p>
      )}
    </PanelFrame>
  )
})
