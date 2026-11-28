import type { Calibration } from '../../bindings/dawg_viewer/internal/config/models'
import { calDomain, calFn, gainOf } from './calibration'
import type { Limits } from './limits'

/** Turns a calibrated value back into the raw reading; NaN where it can't. */
export type RawFn = ((value: number) => number) & {
  /** Whether the raw reading rises as the value rises. */
  rising: boolean
}

const withDirection = (fn: (v: number) => number, rising: boolean): RawFn =>
  Object.assign(fn, { rising })

const SAMPLES = 4096
const cache = new WeakMap<Calibration, RawFn | null>()

/**
 * The calibration run backwards, fast enough for a whole column: exact for a
 * linear calibration, otherwise interpolated in a table of the calibration
 * over its raw range. Only calibrations that rise or fall all the way can be
 * reversed; for others (and for no calibration, where raw is the value) this
 * is null.
 */
export function rawInverter(cal: Calibration | null | undefined): RawFn | null {
  if (!cal) return null
  if (cache.has(cal)) return cache.get(cal)!
  const inv = build(cal)
  cache.set(cal, inv)
  return inv
}

function build(cal: Calibration): RawFn | null {
  if (cal.type === 'linear') {
    const k = gainOf(cal)
    if (!Number.isFinite(k) || k === 0) return null
    return withDirection((v) => (v - cal.add) / k, k > 0)
  }
  const fn = calFn(cal)
  if (!fn) return null
  const [lo, hi] = calDomain(cal)
  const xs = new Float64Array(SAMPLES + 1)
  const ys = new Float64Array(SAMPLES + 1)
  for (let i = 0; i <= SAMPLES; i++) {
    xs[i] = lo + ((hi - lo) * i) / SAMPLES
    ys[i] = fn(xs[i])
    if (!Number.isFinite(ys[i])) return null
  }
  const rising = ys[SAMPLES] > ys[0]
  for (let i = 1; i <= SAMPLES; i++) {
    if (rising ? !(ys[i] > ys[i - 1]) : !(ys[i] < ys[i - 1])) return null
  }
  return withDirection((v) => {
    if (!Number.isFinite(v)) return NaN
    // Find the sample pair around v.
    let a = 0
    let b = SAMPLES
    if (rising ? v < ys[a] || v > ys[b] : v > ys[a] || v < ys[b]) return NaN
    while (b - a > 1) {
      const m = (a + b) >> 1
      if (rising ? ys[m] <= v : ys[m] >= v) a = m
      else b = m
    }
    const t = (v - ys[a]) / (ys[b] - ys[a])
    return xs[a] + t * (xs[b] - xs[a])
  }, rising)
}

/**
 * Warning limits moved into raw units, so a channel shown raw warns exactly
 * when it would calibrated. For a calibration where raw falls as the value
 * rises, low and high limits swap. A limit the calibration never reaches is
 * dropped.
 */
export function rawLimits(l: Limits | undefined, inv: RawFn): Limits | undefined {
  if (!l) return l
  const at = (v: number | null | undefined) => {
    if (v == null || !Number.isFinite(v)) return null
    const r = inv(v)
    return Number.isFinite(r) ? r : null
  }
  return inv.rising
    ? {
        warnMin: at(l.warnMin),
        warnMax: at(l.warnMax),
        critMin: at(l.critMin),
        critMax: at(l.critMax),
      }
    : {
        warnMin: at(l.warnMax),
        warnMax: at(l.warnMin),
        critMin: at(l.critMax),
        critMax: at(l.critMin),
      }
}

/** A column with every value turned back into its raw reading. */
export function rawColumn(data: ArrayLike<number>, inv: RawFn): Float64Array {
  const out = new Float64Array(data.length)
  for (let i = 0; i < data.length; i++) out[i] = inv(data[i])
  return out
}

const columns = new WeakMap<ArrayLike<number>, Map<RawFn, Float64Array>>()

/** rawColumn, remembered per column and calibration, for log data that doesn't change. */
export function cachedRawColumn(data: ArrayLike<number>, inv: RawFn): Float64Array {
  let byInv = columns.get(data)
  if (!byInv) columns.set(data, (byInv = new Map()))
  let out = byInv.get(inv)
  if (!out) byInv.set(inv, (out = rawColumn(data, inv)))
  return out
}

/** Like rawColumn, written into `out` (at least as long); returns the filled part. */
export function rawColumnInto(
  data: ArrayLike<number>,
  inv: RawFn,
  out: Float64Array,
): Float64Array {
  for (let i = 0; i < data.length; i++) out[i] = inv(data[i])
  return out.subarray(0, data.length)
}

/** Raw readings are usually whole ADC counts; keep a couple of decimals for small ones. */
export function formatRaw(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '–'
  return Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)
}

export const RAW_UNIT = 'raw'
