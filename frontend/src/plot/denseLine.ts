import uPlot from 'uplot'

const uplotLine = uPlot.paths.linear!()

// Draws a line with fillRect, one bar per pixel column. Stroking a path that
// goes up and down once per pixel is the slowest thing a canvas can do: the
// joins and antialiasing cost 10 to 20 times what filling the same pixels does.
class Bars {
  private readonly ctx: CanvasRenderingContext2D
  private readonly thick: number
  private readonly wide: number
  private readonly lo: number
  private readonly hi: number
  // The run of equal bars not drawn yet; a flat trace becomes one rectangle.
  private from = 0
  private to = 0
  private top = NaN
  private height = 0

  constructor(ctx: CanvasRenderingContext2D, thick: number, plotTop: number, plotHeight: number) {
    this.ctx = ctx
    this.thick = thick
    this.wide = Math.max(1, Math.ceil(thick - 0.5))
    this.lo = plotTop
    this.hi = plotTop + plotHeight + thick // a value on the bottom edge still shows
  }

  add(column: number, y0: number, y1: number) {
    let top = Math.max(this.lo, y0)
    let bottom = Math.min(this.hi, y1 + this.thick)
    if (!(bottom > top)) return
    // Part-covered pixels only show where the line is nearly level. Whole
    // pixels fill several times faster in WebKit, so use them for tall bars.
    if (bottom - top > 3 * this.thick) {
      top = Math.round(top)
      bottom = Math.round(bottom)
    }
    const height = bottom - top
    if (top === this.top && height === this.height && column === this.to + 1) {
      this.to = column
      return
    }
    this.flush()
    this.from = this.to = column
    this.top = top
    this.height = height
  }

  flush() {
    if (this.height > 0)
      this.ctx.fillRect(this.from, this.top, this.to - this.from + this.wide, this.height)
    this.top = NaN
    this.height = 0
  }
}

/** Whether a series has at least one sample per pixel column in view. Dashes need a real stroke. */
function isDense(u: uPlot, seriesIdx: number): boolean {
  const [i0, i1] = u.series[0].idxs ?? [0, 0]
  return i1 - i0 >= u.bbox.width && !u.series[seriesIdx].dash
}

/** Leaves dense lines to the `denseLines` plugin and the rest to uPlot. */
export const linePath: uPlot.Series.PathBuilder = (u, seriesIdx, idx0, idx1) =>
  isDense(u, seriesIdx) ? null : uplotLine(u, seriesIdx, idx0, idx1)

/**
 * Draws the samples that share a pixel column as one bar from the lowest to
 * the highest, joined to the columns beside it. As in uPlot, a null breaks
 * the line and a NaN is passed over.
 */
export function drawDenseLine(u: uPlot, seriesIdx: number, color: string) {
  const { ctx } = u
  const xs = u.data[0] as ArrayLike<number>
  const ys = u.data[seriesIdx] as ArrayLike<number | null | undefined>
  const series = u.series[seriesIdx]
  const [i0, i1] = u.series[0].idxs!

  // Both scales are linear and unflipped (mountPlot), so these are uPlot's valToPos.
  const { left, top, width, height } = u.bbox
  const sx = u.scales.x
  const sy = u.scales[series.scale!]
  if (sx.min == null || sx.max == null || sy.min == null || sy.max == null) return
  const x0 = sx.min
  const y0 = sy.min
  const xScale = width / (sx.max - x0)
  const yScale = height / (sy.max - y0)
  const toColumn = (x: number) => Math.round(left + (x - x0) * xScale)
  const toY = (y: number) => top + height - (y - y0) * yScale

  const thick = series.width! * devicePixelRatio
  const steep = 3 * thick
  ctx.save()
  ctx.fillStyle = color
  const bars = new Bars(ctx, thick, top, height)

  // The last finished column, kept back until the next says how far to join it.
  let column = NaN
  let high = 0
  let low = 0
  let out = 0
  let i = i0
  while (i <= i1) {
    const first = ys[i]
    if (first == null) {
      if (column === column) bars.add(column, high, low)
      column = NaN
      i++
      continue
    }
    if (first !== first) {
      i++
      continue
    }
    const at = toColumn(xs[i])
    const nextX = x0 + (at + 0.5 - left) / xScale // the next column starts here
    let min = first
    let max = first
    let last = first
    for (i++; i <= i1 && xs[i] < nextX; i++) {
      const v = ys[i]
      if (v == null) break
      if (v < min) min = v
      else if (v > max) max = v
      if (v === v) last = v
    }
    const inY = toY(first)
    let newHigh = toY(max)
    let newLow = toY(min)
    if (column === column) {
      const gap = at - column
      if (gap > 1) {
        // No samples for some columns: carry the straight line across them.
        const slope = (inY - out) / gap
        bars.add(column, high, low)
        for (let k = 1; k < gap; k++) {
          const a = out + slope * (k - 0.5)
          bars.add(column + k, Math.min(a, a + slope), Math.max(a, a + slope))
        }
      } else {
        // Meet halfway on a slope; keep a step as one straight edge.
        const isStep = Math.abs(inY - out) > steep
        const join = isStep ? out : (out + inY) / 2
        bars.add(column, isStep ? high : Math.min(high, join), isStep ? low : Math.max(low, join))
        newHigh = Math.min(newHigh, join)
        newLow = Math.max(newLow, join)
      }
    }
    column = at
    high = newHigh
    low = newLow
    out = toY(last)
  }
  if (column === column) bars.add(column, high, low)
  bars.flush()
  ctx.restore()
}

/** Draws every dense series; needs `linePath` as their path builder. */
export function denseLines(colors: string[]): uPlot.Plugin {
  return {
    hooks: {
      drawSeries(u, seriesIdx) {
        if (isDense(u, seriesIdx)) drawDenseLine(u, seriesIdx, colors[seriesIdx - 1])
      },
    },
  }
}
