import uPlot from 'uplot'

const uplotLine = uPlot.paths.linear!()

/**
 * Draws the same line as uPlot's own path builder, several times faster when
 * there are many samples per pixel. uPlot's builder has to allow for gaps
 * (null samples), which makes its loop slow; our columns are Float64Arrays,
 * which can't hold null. Anything else is left to uPlot.
 *
 * The samples that share a pixel column become one vertical stroke: from the
 * first sample to the lowest, the highest and then the last.
 */
export const linePath: uPlot.Series.PathBuilder = (u, seriesIdx, idx0, idx1) => {
  const xs = u.data[0]
  const ys = u.data[seriesIdx]
  // uPlot only merges samples into columns from 4 samples per pixel.
  const merges = idx1 - idx0 >= u.bbox.width * 4
  if (!merges || !(xs instanceof Float64Array) || !(ys instanceof Float64Array))
    return uplotLine(u, seriesIdx, idx0, idx1)

  // Both scales are linear and unflipped (mountPlot), so these are uPlot's valToPos.
  const { left, top, width, height } = u.bbox
  const sx = u.scales.x
  const sy = u.scales[u.series[seriesIdx].scale!]
  const x0 = sx.min!
  const xSpan = sx.max! - x0
  const y0 = sy.min!
  const ySpan = sy.max! - y0
  const xToPx = (v: number) => Math.round(left + width * ((v - x0) / xSpan))
  const yToPx = (v: number) => Math.round(top + height * (1 - (v - y0) / ySpan))
  const stroke = new Path2D()

  let i = idx0
  while (i <= idx1) {
    const column = xToPx(xs[i])
    const nextX = u.posToVal(column + 1, 'x', true) // the next column starts here
    const first = ys[i]
    let min = first
    let max = first
    let last = first
    for (i++; i <= idx1; i++) {
      if (xs[i] >= nextX && xToPx(xs[i]) !== column) break
      last = ys[i]
      if (last < min) min = last
      else if (last > max) max = last
    }
    const inY = yToPx(first)
    const minY = yToPx(min)
    const maxY = yToPx(max)
    const outY = yToPx(last)
    stroke.lineTo(column, inY)
    if (minY === maxY) continue
    if (inY !== minY && outY !== minY) stroke.lineTo(column, minY)
    if (inY !== maxY && outY !== maxY) stroke.lineTo(column, maxY)
    stroke.lineTo(column, outY)
  }
  // flags: 1 is what uPlot's line builder returns (clip bands to the fill only).
  return { stroke, fill: null, clip: null, band: null, gaps: [], flags: 1 }
}
