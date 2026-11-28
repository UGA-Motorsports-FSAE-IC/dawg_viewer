import type uPlot from 'uplot'
import { barZones, hasLimits, limitLines, type Limits } from '../data/limits'

/** The fields of a plot series the bands need. */
export interface BandSeries {
  unit: string
  limits?: Limits
}

const BAND_FILL = { warn: 'rgba(250, 204, 21, 0.08)', crit: 'rgba(248, 113, 113, 0.12)' }
const LIMIT_STROKE = { warn: 'rgba(250, 204, 21, 0.55)', crit: 'rgba(248, 113, 113, 0.7)' }

// Shades the part of the scale past a channel's warn/crit limits and draws a
// dashed line at each limit, under the traces. Overlaid laps of one channel
// share limits, so each (scale, limits) pair is drawn once. Only the first
// scale with limits is drawn: bands from two scales overlap and can't be told apart.
export function limitBands(series: BandSeries[]): uPlot.Plugin {
  const seen = new Set<string>()
  const shapes = series.flatMap((s, i) => {
    if (!hasLimits(s.limits)) return []
    const key = `${s.unit}|${JSON.stringify(s.limits)}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ index: i + 1, scale: s.unit, limits: s.limits! }]
  })
  const shown = shapes.filter((x) => x.scale === shapes[0]?.scale)
  return {
    hooks: {
      drawAxes(u) {
        const { ctx } = u
        const { left, top, width, height } = u.bbox
        ctx.save()
        ctx.beginPath()
        ctx.rect(left, top, width, height)
        ctx.clip()
        ctx.lineWidth = devicePixelRatio
        ctx.setLineDash([5 * devicePixelRatio, 4 * devicePixelRatio])
        for (const { index, scale, limits } of shown) {
          if (u.series[index]?.show === false) continue
          const { min, max } = u.scales[scale] ?? {}
          if (min == null || max == null || !(max > min)) continue
          for (const z of barZones(limits, [min, max])) {
            if (z.level === 'ok') continue
            const y0 = u.valToPos(z.to, scale, true)
            const y1 = u.valToPos(z.from, scale, true)
            ctx.fillStyle = BAND_FILL[z.level]
            ctx.fillRect(left, Math.min(y0, y1), width, Math.abs(y1 - y0))
          }
          for (const line of limitLines(limits, [min, max])) {
            const y = Math.round(u.valToPos(line.value, scale, true)) + 0.5
            ctx.strokeStyle = LIMIT_STROKE[line.level]
            ctx.beginPath()
            ctx.moveTo(left, y)
            ctx.lineTo(left + width, y)
            ctx.stroke()
          }
        }
        ctx.restore()
      },
    },
  }
}
