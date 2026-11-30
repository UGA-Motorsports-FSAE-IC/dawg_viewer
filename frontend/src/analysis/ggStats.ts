import type { GGEnvelope } from './gg'

/** What a G-G is compared against: another lap's envelope or a saved one. */
export interface GGCompare {
  name: string
  area: number
  radius: number
  points: readonly (readonly [number, number])[]
}

export interface GGStat {
  label: string
  value: string
  /** Difference from the comparison, signed, or '' without one. */
  delta: string
  /** True when this lap used more grip than the comparison, null without one. */
  more: boolean | null
}

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)}`

/** Which axis is sideways g, from the channel names; x when neither says. */
export function lateralAxis(xName: string, yName: string): 'x' | 'y' {
  const lat = /lat|accely|\by\b/i
  return !lat.test(xName) && lat.test(yName) ? 'y' : 'x'
}

/**
 * The three numbers to read a G-G by: the envelope's area, the radius of the
 * circle with the same area, and the most sideways grip the envelope reaches,
 * each against the comparison when there is one.
 */
export function ggStats(
  g: GGEnvelope,
  compare: GGCompare | null,
  lateral: 'x' | 'y',
  unit = 'g',
): GGStat[] {
  const maxLat = lateral === 'x' ? Math.max(-g.xMin, g.xMax) : Math.max(-g.yMin, g.yMax)
  const refLat = compare
    ? Math.max(...compare.points.map((p) => Math.abs(p[lateral === 'x' ? 0 : 1])))
    : NaN
  const stat = (label: string, v: number, ref: number, u: string): GGStat => ({
    label,
    value: `${v.toFixed(2)} ${u}`,
    delta: compare && Number.isFinite(ref) ? signed(v - ref) : '',
    more: compare && Number.isFinite(ref) ? v >= ref : null,
  })
  return [
    stat('Envelope', g.area, compare?.area ?? NaN, `${unit}²`),
    stat('Equal-area r', g.radius, compare?.radius ?? NaN, unit),
    stat('Max lateral', maxLat, refLat, unit),
  ]
}

/**
 * The words for each end of an axis, from a channel name like
 * "Long G (+accel −brake)": ['+accel', '−brake']. Null when the name doesn't say.
 */
export function axisEnds(name: string): [string, string] | null {
  const m = /\(\s*\+\s*([^−\-–)]+?)\s*[−\-–]\s*([^)]+?)\s*\)/.exec(name)
  return m ? [`+${m[1]}`, `−${m[2]}`] : null
}
