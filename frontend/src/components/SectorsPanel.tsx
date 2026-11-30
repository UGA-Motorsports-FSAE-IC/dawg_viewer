import { memo, useEffect, useMemo, useState, type Dispatch } from 'react'
import { formatLapTime, type Gps, type Lap } from '../analysis/track'
import type { Session } from '../data/session'
import type { ViewSync } from '../plot/sync'
import { useTrack } from '../state/analysis'
import type { LayoutAction, Panel } from '../state/layout'
import { fastestLap, lapAt, sectorAt, sectorModel } from '../viewer/sectorModel'
import type { XView } from '../viewer/xview'
import { PanelFrame } from './PanelFrame'

interface Props {
  panel: Panel
  index: number
  active: boolean
  session: Session
  gps: Gps | null
  laps: Lap[]
  distance: Float64Array | null
  view: XView
  sync: ViewSync
  dispatch: Dispatch<LayoutAction>
}

const GAIN = 'text-sky-400'
const LOSS = 'text-amber-400'
const GAIN_BG = 'bg-sky-400'
const LOSS_BG = 'bg-amber-400'
/** Differences smaller than this count as level. */
const LEVEL_S = 0.01

const signed = (v: number, digits = 3) =>
  Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}` : '–'
const secs = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '–')
const tone = (d: number) =>
  !Number.isFinite(d) || Math.abs(d) < LEVEL_S ? 'text-zinc-400' : d < 0 ? GAIN : LOSS
const lapName = (l: Lap) => (l.kind === 'lap' ? `L${l.label}` : l.label)

export const SectorsPanel = memo(function SectorsPanel({
  panel,
  index,
  active,
  session,
  gps,
  laps,
  distance,
  view,
  sync,
  dispatch,
}: Props) {
  const { sectors = [], radius, beacon } = useTrack()
  // Overlaid: the ref lap is slot 0 and the lap compared is slot 1.
  // Otherwise the lap under the cursor against the fastest lap.
  const overlaid = view.mode === 'distance'
  const [cursorX, setCursorX] = useState<number | null>(null)
  useEffect(
    () =>
      sync.onCursor((idx) => {
        const x = idx == null ? null : (view.x[idx] ?? null)
        setCursorX((old) => (old === x ? old : x))
      }),
    [sync, view],
  )
  const fastest = useMemo(() => fastestLap(laps), [laps])
  const timed = laps.filter((l) => l.kind === 'lap')
  const lastTimed = timed[timed.length - 1] ?? null
  const cursorLap = !overlaid && cursorX != null ? lapAt(laps, cursorX) : null
  const ref = overlaid ? (view.slots[0]?.lap ?? null) : fastest
  const main = overlaid
    ? (view.slots[1]?.lap ?? view.slots[0]?.lap ?? null)
    : (cursorLap ?? lastTimed ?? fastest)

  const model = useMemo(
    () =>
      gps && main
        ? sectorModel({
            time: session.time,
            lat: gps.lat,
            lon: gps.lon,
            distance,
            laps,
            splits: sectors,
            radius: Math.max(radius, 25),
            main,
            ref,
            mode: overlaid ? 'distance' : 'time',
          })
        : null,
    [gps, main, ref, session.time, distance, laps, sectors, radius, overlaid],
  )
  const here = model && cursorX != null ? sectorAt(model.rows, cursorX) : -1
  const scale = model
    ? Math.max(0.1, ...model.rows.map((r) => (Number.isFinite(r.delta) ? Math.abs(r.delta) : 0)))
    : 1

  const empty = !gps
    ? 'This log has no GPS position (PosLat / PosLong), so sectors can’t be timed.'
    : !beacon || timed.length === 0
      ? 'Set a start/finish line on a track map to time laps; sectors split each lap.'
      : !main
        ? 'No lap to show.'
        : null

  return (
    <PanelFrame
      panel={panel}
      active={active}
      dispatch={dispatch}
      title={`Sectors ${index + 1}`}
      legend={
        model ? (
          <span className="text-xs text-zinc-500">
            {lapName(model.main)}
            {model.ref && model.ref.key !== model.main.key
              ? ` vs ${lapName(model.ref)}${overlaid ? ' (ref)' : ' (fastest)'}`
              : model.ref
                ? ' (fastest)'
                : ''}
            {' · click a sector to zoom'}
          </span>
        ) : null
      }
    >
      <div className="absolute inset-0 overflow-auto text-xs">
        {empty ? (
          <p className="grid h-full place-items-center px-4 text-center text-sm text-zinc-600">
            {empty}
          </p>
        ) : (
          model && (
            <>
              {sectors.length === 0 && (
                <p className="border-b border-zinc-800 px-3 py-2 text-zinc-500">
                  One sector per lap until you add splits: use <b>Add sectors</b> on a track map and
                  click where each sector should end.
                </p>
              )}
              {model.rows.map((r, k) => {
                const frac = Number.isFinite(r.delta) ? (r.delta / scale) * 50 : 0
                return (
                  <button
                    key={r.name}
                    type="button"
                    disabled={!r.zoom}
                    aria-current={k === here ? 'true' : undefined}
                    onClick={() => r.zoom && sync.setRange(r.zoom)}
                    className={`flex w-full flex-col gap-1.5 border-b border-zinc-800/80 px-3 py-2 text-left hover:bg-zinc-900 ${k === here ? 'bg-zinc-900' : ''}`}
                  >
                    <span className="flex w-full items-baseline gap-2 tabular-nums">
                      <span
                        className={`font-medium ${k === here ? 'text-zinc-50' : 'text-zinc-300'}`}
                      >
                        {r.name}
                      </span>
                      {r.span && (
                        <span className="text-[11px] text-zinc-500">
                          {Math.round(r.span[0])}–{Math.round(r.span[1])} m
                        </span>
                      )}
                      <span className="ml-auto text-zinc-100">{secs(r.time)}</span>
                      {model.ref && model.ref.key !== model.main.key && (
                        <>
                          <span className="text-[11px] text-zinc-500">ref {secs(r.refTime)}</span>
                          <span className={`min-w-14 text-right ${tone(r.delta)}`}>
                            {signed(r.delta)}
                          </span>
                        </>
                      )}
                    </span>
                    {model.ref && model.ref.key !== model.main.key && (
                      <span className="relative h-1 w-full bg-zinc-800" aria-hidden="true">
                        <span className="absolute -top-0.5 -bottom-0.5 left-1/2 w-px bg-zinc-600" />
                        <span
                          className={`absolute inset-y-0 ${frac < 0 ? GAIN_BG : LOSS_BG}`}
                          style={{
                            left: `${frac < 0 ? 50 + frac : 50}%`,
                            width: `${Math.abs(frac)}%`,
                          }}
                        />
                      </span>
                    )}
                  </button>
                )
              })}
              <div className="flex items-baseline gap-2 border-b border-zinc-800 px-3 py-2 text-zinc-400 tabular-nums">
                <span>Theoretical best</span>
                <span className="ml-auto font-medium text-violet-300">
                  {formatLapTime(model.theoretical)}
                </span>
                <span className="text-[11px] text-zinc-500">
                  {Number.isFinite(model.theoretical) && fastest
                    ? `${signed(model.theoretical - fastest.time)} vs best lap`
                    : 'needs a time in every sector'}
                </span>
              </div>
              <table className="w-full tabular-nums">
                <thead className="text-[11px] text-zinc-500">
                  <tr>
                    <th className="px-3 py-1 text-left font-normal">Lap</th>
                    {model.rows.map((r) => (
                      <th key={r.name} className="px-2 py-1 text-right font-normal">
                        {r.name}
                      </th>
                    ))}
                    <th className="px-3 py-1 text-right font-normal">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {model.laps.map(({ lap, times }) => (
                    <tr
                      key={lap.key}
                      className={
                        lap.key === model.main.key ? 'bg-zinc-900 text-zinc-100' : 'text-zinc-300'
                      }
                    >
                      <td className="px-3 py-0.5">{lapName(lap)}</td>
                      {times.map((t, k) => (
                        <td
                          key={k}
                          className={`px-2 py-0.5 text-right ${t === model.best[k] ? 'font-medium text-violet-300' : ''}`}
                        >
                          {secs(t)}
                        </td>
                      ))}
                      <td
                        className={`px-3 py-0.5 text-right ${lap.key === fastest?.key ? 'text-violet-300' : ''}`}
                      >
                        {formatLapTime(lap.time)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )
        )}
      </div>
    </PanelFrame>
  )
})
