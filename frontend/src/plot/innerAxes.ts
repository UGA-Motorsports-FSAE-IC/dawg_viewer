import type uPlot from 'uplot'

/** Round tick values covering [min, max], about `count` of them, on steps of 1, 2 or 5 × 10ⁿ. */
export function niceTicks(
  min: number,
  max: number,
  count = 5,
): { values: number[]; decimals: number } {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min))
    return { values: [], decimals: 0 }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw * (1 - 1e-9)) ?? 10) * mag
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  const values: number[] = []
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step)
    values.push(Number(v.toFixed(decimals)))
  return { values, decimals }
}

export interface InnerAxis {
  unit: string
  color: string
}

const COLUMN_PX = 46
const HALO = '#09090b'

/**
 * Scales for the units past the first two, drawn just inside the plot's left
 * and right edges in their trace's colour (third unit left, fourth right, then
 * further in). Drawing them inside keeps the plot area, and so x positions,
 * the same as the other plots.
 */
export function innerAxes(axes: InnerAxis[]): uPlot.Plugin {
  return {
    hooks: {
      draw(u) {
        if (!axes.length) return
        const dpr = devicePixelRatio
        const { ctx } = u
        const { left, top, width, height } = u.bbox
        ctx.save()
        ctx.font = `${10 * dpr}px Inter, system-ui, sans-serif`
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 3 * dpr
        ctx.lineJoin = 'round'
        axes.forEach((axis, j) => {
          const { min, max } = u.scales[axis.unit] ?? {}
          if (min == null || max == null) return
          const onLeft = j % 2 === 0
          const inset = (4 + Math.floor(j / 2) * COLUMN_PX) * dpr
          const x = onLeft ? left + inset : left + width - inset
          const textX = x
          ctx.textAlign = onLeft ? 'left' : 'right'
          // No tick marks: next to a number they read as a minus sign.
          const label = (text: string, y: number) => {
            ctx.strokeStyle = HALO
            ctx.strokeText(text, textX, y)
            ctx.fillStyle = axis.color
            ctx.fillText(text, textX, y)
          }
          const { values, decimals } = niceTicks(
            min,
            max,
            Math.max(2, Math.round(height / (60 * dpr))),
          )
          for (const v of values) {
            const y = Math.round(u.valToPos(v, axis.unit, true)) + 0.5
            if (y < top + 14 * dpr || y > top + height - 4 * dpr) continue
            label(v.toFixed(decimals), y)
          }
          label(axis.unit, top + 7 * dpr)
        })
        ctx.restore()
      },
    },
  }
}
