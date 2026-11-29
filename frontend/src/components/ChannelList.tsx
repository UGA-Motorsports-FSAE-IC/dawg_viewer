import { ORIGINS, originOf, splitOrigin } from '../data/origin'
import { canShowRaw, toggleRaw, useRawChannels } from '../state/rawChannels'
import {
  channelListWidth,
  clampListWidth,
  LIST_WIDTH,
  useChannelListWidth,
} from '../state/channelListWidth'
import {
  memo,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
} from 'react'
import { groupRank } from '../data/groups'
import {
  barFraction,
  barScale,
  barZones,
  levelOf,
  urgency,
  type Level,
  type Limits,
  type Zone,
} from '../data/limits'
import type { ChannelReadings } from '../data/readings'
import { levelText, levelWords } from '../ui'
import { hoverChannel, useHoveredChannel } from '../data/sensors'
import type { Channel } from '../data/session'
import { useInfo } from '../live/connection'
import type { LayoutAction } from '../state/layout'
import { persisted } from '../state/storage'
import { CarDiagram, type DiagramChannel } from './CarDiagram'
import { SensorEditorDialog } from './SensorEditor'

/** A row's tools take no room until the row is pointed at or has the keyboard focus. */
const ON_HOVER = 'hidden group-focus-within:block group-hover:block'

/** Values and bars repaint at most this often; a trailing paint catches the last change. */
const PAINT_MS = 100

const VALUE_BASE = 'shrink-0 text-xs tabular-nums'
const VALUE_CLASS: Record<Level, string> = {
  ok: `${VALUE_BASE} ${levelText.ok}`,
  warn: `${VALUE_BASE} font-medium ${levelText.warn}`,
  crit: `${VALUE_BASE} font-medium ${levelText.crit}`,
}
// Zone colours keep at least 3:1 contrast against the list background.
const ZONE_COLOR: Record<Level, string> = { ok: '#3f7356', warn: '#9a7621', crit: '#b23b42' }
const NO_LIMITS_COLOR = '#52525b'
const MARKER_COLOR: Record<Level, string> = { ok: '#f4f4f5', warn: '#fcd34d', crit: '#f87171' }

interface RowEls {
  value?: HTMLSpanElement
  bar?: HTMLDivElement
}

const part = (bar: HTMLElement, name: string) =>
  bar.querySelector<HTMLElement>(`[data-part="${name}"]`)!

function zoneGradient(zones: Zone[], [lo, hi]: readonly [number, number], limited: boolean) {
  if (!limited) return NO_LIMITS_COLOR
  const span = hi - lo
  const stops = zones.map((z) => {
    const a = (((z.from - lo) / span) * 100).toFixed(2)
    const b = (((z.to - lo) / span) * 100).toFixed(2)
    return `${ZONE_COLOR[z.level]} ${a}% ${b}%`
  })
  return `linear-gradient(to right, ${stops.join(', ')})`
}

// Writes one row's value text and range bar straight to the DOM. React renders
// these elements with constant props (className, style), so it never rewrites
// what is painted here; keep it that way when editing the JSX below.
function paintRow(
  els: RowEls,
  text: string,
  v: number | undefined,
  level: Level,
  limits: Limits | undefined,
  seen: readonly [number, number] | null,
) {
  if (els.value) {
    els.value.className = VALUE_CLASS[level]
    els.value.textContent = text
    if (level !== 'ok') {
      const words = document.createElement('span')
      words.className = 'sr-only'
      words.textContent = `, ${levelWords[level]}`
      els.value.append(words)
    }
  }
  const bar = els.bar
  if (!bar) return
  const hasV = v !== undefined && Number.isFinite(v)
  const scale = barScale(
    limits,
    seen && hasV ? [Math.min(seen[0], v), Math.max(seen[1], v)] : hasV ? [v, v] : seen,
  )
  if (!scale) {
    bar.style.visibility = 'hidden'
    return
  }
  bar.style.visibility = ''
  const track = part(bar, 'track')
  const range = part(bar, 'range')
  const marker = part(bar, 'marker')
  const limited = !!limits && barZones(limits, scale).length > 1
  track.style.background = zoneGradient(barZones(limits, scale), scale, limited)
  if (seen) {
    const a = barFraction(seen[0], scale)
    range.style.display = ''
    range.style.left = `${a * 100}%`
    range.style.width = `${Math.max(0.5, (barFraction(seen[1], scale) - a) * 100)}%`
  } else range.style.display = 'none'
  if (hasV) {
    marker.style.display = ''
    marker.style.left = `calc(${barFraction(v, scale) * 100}% - 1px)`
    marker.style.background = MARKER_COLOR[level]
  } else marker.style.display = 'none'
}

const carOpen = persisted('dawg.carmap.v1', true, (v): v is boolean => typeof v === 'boolean')

export type ListChannel = Pick<Channel, 'id' | 'name' | 'group' | 'unit' | 'color'> & {
  label?: string
}

interface Props {
  channels: ListChannel[]
  selectedIds: string[]
  dispatch: Dispatch<LayoutAction>
  onEdit?: (id: string) => void
  editable?: (id: string) => boolean
  onFilter?: (id: string) => void
  deletable?: (id: string) => boolean
  onDelete?: (id: string) => void
  /**
   * Shows each channel's value and range bar, and lists out-of-range channels
   * first. Pass a stable object (module-level or useMemo): a new one each
   * render re-subscribes and repaints every row.
   */
  readings?: ChannelReadings
}

export const ChannelList = memo(function ChannelList({
  channels,
  selectedIds,
  dispatch,
  onEdit,
  editable,
  onFilter,
  deletable,
  onDelete,
  readings,
}: Props) {
  const [query, setQuery] = useState('')
  const width = useChannelListWidth()
  const rawNames = useRawChannels()
  const rawSet = useMemo(() => new Set(rawNames), [rawNames])
  const [levels, setLevels] = useState<Record<string, Level>>({})
  // The levels last handed to React; the paint loop compares against them.
  const shownLevels = useRef(levels)
  const rowEls = useRef(new Map<string, RowEls>())
  // Paints every row now, ignoring the throttle; set while readings are subscribed.
  const paintNow = useRef<(() => void) | null>(null)

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const out = new Map<string, ListChannel[]>()
    for (const ch of channels) {
      const text = `${ch.name} ${ch.label ?? ''} ${ch.group}`.toLowerCase()
      if (q && !text.includes(q)) continue
      const list = out.get(ch.group)
      if (list) list.push(ch)
      else out.set(ch.group, [ch])
    }
    if (readings) {
      const rank = (c: ListChannel) => urgency(levels[c.id] ?? 'ok')
      for (const list of out.values()) list.sort((a, b) => rank(a) - rank(b))
    }
    return [...out].sort(([a], [b]) => groupRank(a) - groupRank(b) || a.localeCompare(b))
  }, [channels, query, readings, levels])

  useEffect(() => {
    if (!readings) return
    let last = -Infinity
    let timer: ReturnType<typeof setTimeout> | null = null
    const paint = () => {
      const now = performance.now()
      if (now - last < PAINT_MS) {
        timer ??= setTimeout(
          () => {
            timer = null
            paint()
          },
          PAINT_MS - (now - last),
        )
        return
      }
      last = now
      const next: Record<string, Level> = {}
      for (const ch of channels) {
        const v = readings.value(ch.id)
        const limits = readings.limits(ch.id)
        const level = levelOf(v, limits)
        if (level !== 'ok') next[ch.id] = level
        const els = rowEls.current.get(ch.id)
        if (els) {
          const text = v !== undefined && Number.isFinite(v) ? readings.format(ch.id, v) : ''
          paintRow(els, text, v, level, limits, readings.seen(ch.id))
        }
      }
      const prev = shownLevels.current
      const keys = Object.keys(next)
      if (keys.length !== Object.keys(prev).length || keys.some((k) => prev[k] !== next[k])) {
        shownLevels.current = next
        setLevels(next)
      }
    }
    paintNow.current = () => {
      last = -Infinity
      paint()
    }
    paint()
    const off = readings.subscribe(paint)
    return () => {
      off()
      paintNow.current = null
      if (timer) clearTimeout(timer)
    }
  }, [readings, channels])

  // Rows that (re)appear, e.g. after clearing the filter, are painted at once
  // instead of waiting for the next reading.
  useLayoutEffect(() => {
    paintNow.current?.()
  }, [groups])

  const rowRef = (id: string, key: keyof RowEls) => (el: HTMLElement | null) => {
    const els = rowEls.current.get(id) ?? {}
    if (el) {
      ;(els as Record<string, HTMLElement>)[key] = el
      rowEls.current.set(id, els)
    } else {
      delete els[key]
      if (!els.value && !els.bar) rowEls.current.delete(id)
    }
  }

  const selected = useMemo(() => new Set(selectedIds), [selectedIds])
  const hovered = useHoveredChannel()
  const showCar = useSyncExternalStore(carOpen.subscribe, carOpen.get)
  const metas = useInfo()?.channels
  const diagram = useMemo<DiagramChannel[]>(
    () => channels.map((c) => ({ ...c, pos: metas?.[c.name]?.pos })),
    [channels, metas],
  )
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = listRef.current
    if (!hovered || !list || list.matches(':hover')) return
    const row = list.querySelector(`[data-channel="${CSS.escape(hovered)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }, [hovered])

  return (
    <aside
      className="@container relative flex shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/40"
      style={{ width }}
    >
      <ResizeHandle width={width} />
      <div className="border-b border-zinc-800 p-2">
        <input
          aria-label="Filter channels"
          className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm outline-none placeholder:text-zinc-500 focus:border-red-500"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            setQuery('')
            e.currentTarget.blur()
          }}
          data-filter
          placeholder="Filter channels  ( / )"
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.length === 0 &&
          (channels.length === 0 ? (
            <p className="px-3 py-2 text-sm text-zinc-500">
              No channels yet. They appear here when data arrives.
            </p>
          ) : (
            <div className="space-y-2 px-3 py-2 text-sm text-zinc-500">
              <p>No channels match “{query.trim()}”.</p>
              <button
                type="button"
                className="text-xs text-zinc-300 underline hover:text-white"
                onClick={() => setQuery('')}
              >
                Clear the filter
              </button>
            </div>
          ))}
        {groups.map(([group, list]) => {
          const out = readings ? list.filter((c) => levels[c.id]).length : 0
          const crit = out > 0 && list.some((c) => levels[c.id] === 'crit')
          return (
            <div key={group}>
              <h2 className="flex items-baseline px-3 pt-2 pb-1 text-[11px] tracking-wider text-zinc-500 uppercase">
                <span>{group}</span>
                {out > 0 && (
                  <span
                    className={`ml-auto tracking-normal normal-case ${crit ? 'text-red-400' : 'text-amber-300'}`}
                  >
                    {out} out of range
                  </span>
                )}
              </h2>
              {list.map((ch) => {
                const on = selected.has(ch.id)
                const { title, origin } = splitOrigin(ch.label || ch.name, originOf(ch))
                const tag = ORIGINS[origin]
                return (
                  <div
                    key={ch.id}
                    data-channel={ch.id}
                    className={`group relative flex items-center hover:bg-zinc-800 ${
                      hovered === ch.id
                        ? 'bg-zinc-800'
                        : levels[ch.id] === 'crit'
                          ? 'bg-red-950/40'
                          : levels[ch.id] === 'warn'
                            ? 'bg-amber-950/30'
                            : ''
                    } ${readings ? 'pb-1' : ''}`}
                    onMouseEnter={() => hoverChannel.set(ch.id)}
                    onMouseLeave={() => hoverChannel.set(null)}
                  >
                    <button
                      type="button"
                      aria-pressed={on}
                      title={`${ch.label && ch.label !== ch.name ? `${title} (${ch.name})` : title}: ${tag.tag}`}
                      className={`flex min-w-0 flex-1 items-center gap-2 py-1 pl-3 text-left text-sm ${
                        on ? 'text-zinc-100' : 'text-zinc-400'
                      } pr-3`}
                      onClick={() => dispatch({ type: 'toggleChannel', channelId: ch.id })}
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-sm border"
                        style={{ borderColor: ch.color, background: on ? ch.color : 'transparent' }}
                      />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      <span
                        className={`shrink-0 rounded px-1 text-[9px] tracking-wide uppercase ${
                          origin === 'measured' ? '@max-[20rem]:sr-only' : ''
                        } ${tag.className}`}
                        title={tag.title}
                      >
                        <span className="@max-[20rem]:sr-only">{tag.tag}</span>
                        <span aria-hidden="true" className="@min-[20rem]:hidden">
                          {tag.tag.slice(0, 4)}
                        </span>
                      </span>
                      {readings && <span ref={rowRef(ch.id, 'value')} className={VALUE_CLASS.ok} />}
                      {/* A raw channel's unit is the RAW switch beside it. */}
                      {!(rawSet.has(ch.name) && canShowRaw(ch.name)) && (
                        <span className="shrink-0 text-xs text-zinc-600">{ch.unit}</span>
                      )}
                    </button>
                    {readings && (
                      <div
                        ref={rowRef(ch.id, 'bar')}
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3 bottom-0.5 left-3 h-[3px]"
                        style={{ visibility: 'hidden' }}
                      >
                        <div data-part="track" className="absolute inset-0 rounded-sm" />
                        <div data-part="range" className="absolute -top-[3px] h-px bg-zinc-400" />
                        <div
                          data-part="marker"
                          className="absolute -top-[3px] -bottom-[3px] w-0.5 rounded-sm"
                        />
                      </div>
                    )}
                    {onDelete && deletable?.(ch.id) && (
                      <button
                        type="button"
                        aria-label={
                          confirmDelete === ch.id ? `Confirm delete ${title}` : `Delete ${title}`
                        }
                        title={
                          confirmDelete === ch.id
                            ? 'Click again to delete'
                            : 'Delete this made channel'
                        }
                        className={`shrink-0 px-1 text-xs ${
                          confirmDelete === ch.id
                            ? 'text-red-400'
                            : `text-zinc-400 hover:text-red-300 ${ON_HOVER}`
                        }`}
                        onClick={() => {
                          if (confirmDelete === ch.id) {
                            setConfirmDelete('')
                            onDelete(ch.id)
                          } else setConfirmDelete(ch.id)
                        }}
                        onBlur={() => setConfirmDelete('')}
                      >
                        {confirmDelete === ch.id ? 'Delete?' : '🗑'}
                      </button>
                    )}
                    {canShowRaw(ch.name) && (
                      <button
                        type="button"
                        aria-pressed={rawSet.has(ch.name)}
                        aria-label={`Show ${title} raw`}
                        title={
                          rawSet.has(ch.name)
                            ? 'Showing the raw reading. Click for the calibrated value.'
                            : 'Show the raw reading instead of the calibrated value'
                        }
                        className={`shrink-0 rounded px-1 text-[9px] tracking-wide uppercase ${
                          rawSet.has(ch.name)
                            ? 'bg-sky-950 text-sky-300'
                            : `text-zinc-400 hover:text-zinc-100 ${ON_HOVER}`
                        }`}
                        onClick={() => toggleRaw(ch.name)}
                      >
                        raw
                      </button>
                    )}
                    {onFilter && (
                      <button
                        type="button"
                        aria-label={`Filter ${title}`}
                        title={
                          ch.group === 'Math'
                            ? 'Change the filter (or make a filtered copy of a math channel)'
                            : 'Make a filtered copy (low-pass, high-pass, band-pass…)'
                        }
                        className={`shrink-0 px-1 text-xs text-zinc-400 hover:text-zinc-100 ${ON_HOVER}`}
                        onClick={() => onFilter(ch.id)}
                      >
                        ∿
                      </button>
                    )}
                    {onEdit && (editable?.(ch.id) ?? true) && (
                      <button
                        type="button"
                        aria-label={`Edit ${title}`}
                        title="Title, colour, group, unit and calibration"
                        className={`shrink-0 px-2 text-xs text-zinc-400 hover:text-zinc-100 ${ON_HOVER}`}
                        onClick={() => onEdit(ch.id)}
                      >
                        ✎
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      <div className="border-t border-zinc-800">
        <div className="flex items-center">
          <button
            type="button"
            aria-expanded={showCar}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-3 text-left text-[11px] tracking-wider text-zinc-500 uppercase hover:text-zinc-300"
            onClick={() => carOpen.set(!showCar)}
          >
            <span className="w-3">{showCar ? '▾' : '▸'}</span>
            Sensor map
          </button>
          <button
            type="button"
            className="shrink-0 px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-200"
            aria-label="Edit sensor map"
            title="Move the sensors to where they are on your car"
            onClick={() => setEditing(true)}
          >
            ✎ Edit
          </button>
        </div>
        {editing && (
          <SensorEditorDialog
            extra={editable ? channels.filter((c) => editable(c.id)) : channels}
            onClose={() => setEditing(false)}
          />
        )}
        {showCar && (
          <div className="pb-2">
            <CarDiagram
              channels={diagram}
              selectedIds={selectedIds}
              height="clamp(9rem, 30vh, 15rem)"
              onPick={(id) => dispatch({ type: 'toggleChannel', channelId: id })}
              hint="Point at a channel to see where it is on the car. Click a dot to plot it."
            />
          </div>
        )}
      </div>
    </aside>
  )
})

const KEY_STEP = 16

/**
 * Drag handle on the list's right edge. While dragging it sets the width
 * directly on the element and stores it on release, so the list doesn't
 * re-render on every move. Double-click resets it; arrow keys nudge it.
 */
function ResizeHandle({ width }: { width: number }) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null)
  // The handle sits inside the list, so its parent is the list.
  const apply = (handle: HTMLElement, w: number) => {
    const el = handle.parentElement
    if (!el) return
    el.style.width = `${w}px`
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the channel list"
      aria-valuemin={LIST_WIDTH.min}
      aria-valuemax={LIST_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      className="absolute inset-y-0 -right-1 z-20 w-2 cursor-col-resize outline-none hover:bg-red-500/30 focus-visible:bg-red-500/40"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        drag.current = { x: e.clientX, w: width, last: width }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        d.last = clampListWidth(d.w + e.clientX - d.x)
        apply(e.currentTarget, d.last)
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        if (d) channelListWidth.set(d.last)
      }}
      onPointerCancel={(e) => {
        drag.current = null
        apply(e.currentTarget, width)
      }}
      onDoubleClick={() => channelListWidth.set(LIST_WIDTH.default)}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowLeft' ? -KEY_STEP : e.key === 'ArrowRight' ? KEY_STEP : 0
        if (!by) return
        e.preventDefault()
        channelListWidth.set(clampListWidth(width + by))
      }}
    />
  )
}
