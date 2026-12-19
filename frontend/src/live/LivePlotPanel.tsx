import { memo, useEffect, useMemo, useRef, type Dispatch, type DragEvent } from 'react'
import type uPlot from 'uplot'
import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import { mountPlot, type MountedPlot } from '../plot/mountPlot'
import type { ViewSync } from '../plot/sync'
import type { LayoutAction, Panel } from '../state/layout'
import type { BentoSize } from '../state/liveBento'
import {
  formatRaw,
  RAW_UNIT,
  rawColumnInto,
  rawInverter,
  rawLimits,
  type RawFn,
} from '../data/rawView'
import { useRawChannels } from '../state/rawChannels'
import { ResizeEdge } from '../components/ResizeEdge'
import { rowsHeight } from '../components/liveRows'
import { colorFor, onLiveFrame, store, useInfo } from './connection'
import { formatValue } from './format'

interface Props {
  panel: Panel
  index: number
  active: boolean
  known: ReadonlySet<string>
  metas: Record<string, ChannelMeta | undefined>
  sync: ViewSync
  dispatch: Dispatch<LayoutAction>
  bento?: boolean
  startDrag?: (event: DragEvent<HTMLElement>) => void
  size?: BentoSize
  onSize?: (size: BentoSize) => void
}

type Raws = ReadonlyMap<string, RawFn>

// A channel switched to raw plots its calibrated column run backwards, into a
// buffer kept per channel so a frame doesn't allocate a new column.
function plotData(names: string[], raws: Raws, bufs: Map<string, Float64Array>): uPlot.AlignedData {
  return [
    store.times(),
    ...names.map((n) => {
      const col = store.column(n)
      if (!col) return new Float64Array(store.length)
      const inv = raws.get(n)
      if (!inv) return col
      let buf = bufs.get(n)
      if (!buf || buf.length < col.length) {
        buf = new Float64Array(Math.max(col.length, (buf?.length ?? 0) * 2))
        bufs.set(n, buf)
      }
      return rawColumnInto(col, inv, buf)
    }),
  ]
}

const shown = (n: string, v: number | undefined, raws: Raws, metas: Props['metas']) => {
  const inv = raws.get(n)
  return inv ? formatRaw(v === undefined ? undefined : inv(v)) : formatValue(v, metas[n])
}

export const LivePlotPanel = memo(function LivePlotPanel({
  panel,
  index,
  active,
  known,
  metas,
  sync,
  dispatch,
  bento = false,
  startDrag,
  size,
  onSize,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<MountedPlot | null>(null)
  const valueEls = useRef(new Map<string, HTMLSpanElement>())

  const namesKey = panel.channelIds.filter((n) => known.has(n)).join('\n')
  const names = useMemo(() => (namesKey ? namesKey.split('\n') : []), [namesKey])
  const waiting = panel.channelIds.filter((n) => !known.has(n))
  // Which of this plot's channels show raw; the key keeps the plot from
  // rebuilding when other channels are switched.
  const rawNames = useRawChannels()
  const live = useInfo()
  const rawKey = names
    .filter((n) => rawNames.includes(n) && rawInverter(live?.calibrations?.[n]))
    .join('\n')
  const calibrations = live?.calibrations
  const raws = useMemo<Raws>(
    () =>
      new Map((rawKey ? rawKey.split('\n') : []).map((n) => [n, rawInverter(calibrations?.[n])!])),
    [rawKey, calibrations],
  )

  useEffect(() => {
    const host = hostRef.current
    if (!host || names.length === 0) return

    let cursorIdx: number | null = null
    const bufs = new Map<string, Float64Array>()
    const showValues = () => {
      const i = cursorIdx ?? store.length - 1
      for (const n of names) {
        const el = valueEls.current.get(n)
        if (el) el.textContent = shown(n, i >= 0 ? store.column(n)?.[i] : undefined, raws, metas)
      }
    }

    const plot = mountPlot(host, {
      series: names.map((n) => ({
        name: metas[n]?.label || n,
        unit: raws.has(n) ? RAW_UNIT : metas[n]?.unit || n,
        color: colorFor(n),
        limits: raws.has(n) ? rawLimits(metas[n] ?? undefined, raws.get(n)!) : metas[n],
      })),
      data: plotData(names, raws, bufs),
      sync,
      bounds: () => store.bounds(),
      minSpan: 0.05,
      dragZoomDist: 21,
      // The plotted value is already raw for a raw channel.
      tagValue: (i, v) => (raws.has(names[i]) ? formatRaw(v) : formatValue(v, metas[names[i]])),
      onCursor: (idx) => {
        cursorIdx = idx
        showValues()
      },
    })
    showValues()
    const off = onLiveFrame(() => {
      plot.update(plotData(names, raws, bufs))
      showValues()
    })
    plotRef.current = plot
    return () => {
      plotRef.current = null
      off()
      plot.destroy()
    }
  }, [names, metas, sync, raws])

  // Set by dragging the bottom edge; otherwise the plots share the height.
  const height = bento ? undefined : rowsHeight(panel.rows)
  const spikeFree = !panel.fullY
  useEffect(() => {
    plotRef.current?.setSpikeFree(spikeFree)
  }, [spikeFree, names, metas, sync, raws])
  useEffect(
    () => plotRef.current?.setYBounds(panel.yBounds ?? {}),
    [panel.yBounds, names, metas, sync, raws],
  )

  return (
    <section
      className={`relative flex min-w-0 flex-1 flex-col overflow-hidden border-l-2 bg-zinc-950 ${bento ? 'h-full min-h-0' : height ? '' : 'min-h-[17rem]'} ${
        active ? 'border-red-500' : 'border-transparent'
      }`}
      style={height ? { height, flex: 'none' } : undefined}
      data-fixed-height={height ? '' : undefined}
      onPointerDown={() => dispatch({ type: 'setActive', panelId: panel.id })}
      data-panel-id={panel.id}
    >
      <header className="flex items-center gap-3 border-b border-zinc-800 px-3 py-1 text-xs">
        <span
          draggable={bento}
          onDragStart={startDrag}
          className={`shrink-0 text-zinc-500 ${bento ? 'cursor-grab' : ''}`}
        >
          Plot {index + 1}
        </span>
        <ul className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1">
          {panel.channelIds.map((n) => (
            <li key={n} className="group flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: colorFor(n) }} />
              <span className={known.has(n) ? 'text-zinc-300' : 'text-zinc-600'}>
                {metas[n]?.label || n}
              </span>
              <span
                ref={(el) => {
                  if (el) valueEls.current.set(n, el)
                  else valueEls.current.delete(n)
                }}
                className="min-w-12 text-right text-zinc-100 tabular-nums"
              >
                --
              </span>
              {(raws.has(n) || metas[n]?.unit) && (
                <span className="text-zinc-500">{raws.has(n) ? RAW_UNIT : metas[n]?.unit}</span>
              )}
              <button
                type="button"
                aria-label={`Remove ${n}`}
                className="text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-zinc-200 focus-visible:opacity-100"
                onClick={() => dispatch({ type: 'removeChannel', panelId: panel.id, channelId: n })}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        {bento && onSize && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label={`Toggle height plot ${index + 1}`}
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
              aria-label={`Toggle width plot ${index + 1}`}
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
          </div>
        )}
        <button
          type="button"
          aria-pressed={spikeFree}
          aria-label={`Ignore spikes when scaling plot ${index + 1}`}
          title={
            spikeFree
              ? 'Y axis ignores the most extreme 0.1% of points. Click to fit every point.'
              : 'Y axis fits every point. Click to ignore spikes.'
          }
          className={`shrink-0 ${spikeFree ? 'text-zinc-200' : 'text-zinc-600'} hover:text-zinc-100`}
          onClick={() =>
            dispatch({ type: 'setPanel', panelId: panel.id, patch: { fullY: spikeFree } })
          }
        >
          ↕
        </button>
        <button
          type="button"
          aria-label={`Close plot ${index + 1}`}
          className="shrink-0 text-zinc-600 hover:text-zinc-200"
          onClick={() => dispatch({ type: 'removePanel', panelId: panel.id })}
        >
          ✕
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        {names.length === 0 ? (
          <p className="absolute inset-0 grid place-items-center text-sm text-zinc-600">
            {waiting.length > 0
              ? `Waiting for ${waiting.join(', ')} from the device`
              : 'Pick channels from the list to plot them here'}
          </p>
        ) : (
          <div ref={hostRef} className="absolute inset-0" />
        )}
      </div>
      {!bento && (
        <ResizeEdge
          label={`plot ${index + 1}`}
          rows={panel.rows}
          onRows={(rows) => dispatch({ type: 'setPanel', panelId: panel.id, patch: { rows } })}
        />
      )}
    </section>
  )
})
