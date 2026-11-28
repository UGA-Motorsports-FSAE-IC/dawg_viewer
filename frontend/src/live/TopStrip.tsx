import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { ChannelMeta } from '../../bindings/dawg_viewer/internal/config/models'
import { hasLimits, levelOf, urgency, type Level } from '../data/limits'
import { levelText, levelWords } from '../ui'
import { isLiveShown, onLiveFrame, status, store, useInfo } from './connection'
import { ageColor, formatValue } from './format'
import { formatRaw, RAW_UNIT, rawInverter } from '../data/rawView'
import { rawFnFor, useRawChannels } from '../state/rawChannels'

const VALUE_COLOR: Record<Level, string> = { ...levelText, ok: 'text-zinc-50' }
const CHIP_CLASS: Record<Exclude<Level, 'ok'>, string> = {
  warn: 'border-amber-500/60 bg-amber-950/40 text-amber-300',
  crit: 'border-red-500/70 bg-red-950/50 text-red-300',
}

interface PinnedEls {
  value: HTMLSpanElement
  dot: HTMLSpanElement
}

interface Alert {
  name: string
  level: Exclude<Level, 'ok'>
}

/**
 * One row above the live plots: pinned channels as plain numbers, then a chip
 * for every channel with limits that is out of range. Values are written
 * straight to the DOM; React re-renders only when the set of alerts changes.
 */
export const TopStrip = memo(function TopStrip({
  metas,
}: {
  metas: Record<string, ChannelMeta | undefined>
}) {
  const pinned = useMemo(
    () =>
      Object.entries(metas)
        .filter((e): e is [string, ChannelMeta] => !!e[1]?.pinned)
        .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0])),
    [metas],
  )
  const limited = useMemo(
    () =>
      Object.entries(metas)
        .filter((e): e is [string, ChannelMeta] => hasLimits(e[1]))
        .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0])),
    [metas],
  )
  const rawNames = useRawChannels()
  const live = useInfo()
  const rawShown = useMemo(
    () => new Set(rawNames.filter((n) => rawInverter(live?.calibrations?.[n]))),
    [rawNames, live?.calibrations],
  )
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [hasData, setHasData] = useState(false)
  const pinnedEls = useRef(new Map<string, PinnedEls>())
  const alertEls = useRef(new Map<string, HTMLSpanElement>())

  useEffect(() => {
    let shownKey = ''
    const update = () => {
      const startedAt = status.get().startedAt
      const now = startedAt ? (Date.now() - startedAt) / 1000 : undefined
      for (const [name, meta] of pinned) {
        const el = pinnedEls.current.get(name)
        if (!el) continue
        const v = store.latest(name)
        const at = store.lastUpdate(name)
        // A channel shown raw shows its reading; its colour still follows the
        // calibrated value, like its chip, so switching to raw hides no warning.
        const inv = rawFnFor(name)
        el.value.textContent = inv
          ? formatRaw(v === undefined ? undefined : inv(v))
          : formatValue(v, meta)
        el.value.className = `font-semibold tabular-nums ${meta.large ? 'text-3xl' : 'text-xl'} ${VALUE_COLOR[levelOf(v, meta)]}`
        el.dot.style.background = ageColor(
          now !== undefined && at !== undefined ? now - at : undefined,
        )
      }
      setHasData(store.length > 0)
      const next: Alert[] = []
      for (const [name, meta] of limited) {
        const v = store.latest(name)
        const lvl = levelOf(v, meta)
        if (lvl !== 'ok') next.push({ name, level: lvl })
        const el = alertEls.current.get(name)
        if (el) el.textContent = formatValue(v, meta)
      }
      next.sort((a, b) => urgency(a.level) - urgency(b.level))
      const key = next.map((a) => `${a.name}:${a.level}`).join('|')
      if (key !== shownKey) {
        shownKey = key
        setAlerts(next)
      }
    }
    update()
    const off = onLiveFrame(update)
    const timer = setInterval(() => isLiveShown() && update(), 500)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [pinned, limited, rawShown])

  if (pinned.length === 0 && limited.length === 0) return null
  return (
    <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-zinc-800 px-3 py-1.5">
      {pinned.map(([name, meta]) => (
        <span
          key={name}
          className="flex items-baseline gap-1.5"
          title={name}
          ref={(root) => {
            const value = root?.querySelector<HTMLSpanElement>('[data-value]')
            const dot = root?.querySelector<HTMLSpanElement>('[data-age]')
            if (value && dot) pinnedEls.current.set(name, { value, dot })
            else pinnedEls.current.delete(name)
          }}
        >
          <span
            data-age
            aria-hidden="true"
            className="size-1.5 shrink-0 self-center rounded-full"
            style={{ background: ageColor(undefined) }}
          />
          <span className="text-xs text-zinc-400">{meta.label || name}</span>
          <span
            data-value
            className={`font-semibold tabular-nums ${meta.large ? 'text-3xl' : 'text-xl'} ${VALUE_COLOR.ok}`}
          >
            --
          </span>
          {(rawShown.has(name) || meta.unit) && (
            <span className="text-xs text-zinc-500">
              {rawShown.has(name) ? RAW_UNIT : meta.unit}
            </span>
          )}
        </span>
      ))}
      {pinned.length > 0 && limited.length > 0 && (
        <span aria-hidden="true" className="h-5 w-px bg-zinc-800" />
      )}
      {limited.length > 0 && hasData && alerts.length === 0 && (
        <span className="text-xs text-zinc-500">All channels in range</span>
      )}
      {alerts.map(({ name, level: lvl }) => {
        const meta = metas[name]
        return (
          <span
            key={name}
            className={`flex items-baseline gap-1.5 rounded border px-2 py-0.5 text-xs ${CHIP_CLASS[lvl]}`}
          >
            <span className="text-zinc-300">{meta?.label || name}</span>
            <span
              className="font-semibold tabular-nums"
              ref={(el) => {
                if (!el) return void alertEls.current.delete(name)
                alertEls.current.set(name, el)
                el.textContent = formatValue(store.latest(name), meta)
              }}
            />
            {meta?.unit && <span className="text-zinc-400">{meta.unit}</span>}
            <span>{levelWords[lvl]}</span>
          </span>
        )
      })}
    </div>
  )
})
