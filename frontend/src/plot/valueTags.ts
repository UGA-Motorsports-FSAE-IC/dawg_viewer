import type uPlot from 'uplot'

/** Moves tag centres apart so tags of height h don't overlap, keeping them within [top, bottom]. Order is kept. */
export function spreadTags(
  ys: readonly number[],
  h: number,
  top: number,
  bottom: number,
): number[] {
  const order = ys.map((y, i) => [y, i] as const).sort((a, b) => a[0] - b[0])
  const out = new Array<number>(ys.length)
  const lo = top + h / 2
  const hi = bottom - h / 2
  let prev = -Infinity
  const placed = order.map(([y]) => {
    const v = Math.max(Math.min(Math.max(y, lo), hi), prev + h)
    prev = v
    return v
  })
  // If the stack ran past the bottom, push it back up.
  let over = placed.length ? placed[placed.length - 1] - hi : 0
  for (let k = placed.length - 1; k >= 0 && over > 0; k--) {
    placed[k] -= over
    over = k > 0 ? placed[k - 1] + h - placed[k] : 0
  }
  order.forEach(([, i], k) => (out[i] = placed[k]))
  return out
}

export interface TagSeries {
  color: string
}

const TAG_TEXT = '#09090b'

/**
 * Draws the newest value of each visible series as a coloured tag at the plot's
 * right edge, at that value's height. For Live, where the newest sample is the
 * one at the right edge.
 */
export function valueTags(
  series: TagSeries[],
  format: (i: number, v: number) => string,
): uPlot.Plugin {
  return {
    hooks: {
      draw(u) {
        const xs = u.data[0] as ArrayLike<number>
        const xMax = u.scales.x.max
        if (!xs.length || xMax == null) return
        const dpr = devicePixelRatio
        const h = 15 * dpr
        const { left, top, width, height } = u.bbox
        const tags: { y: number; text: string; color: string }[] = []
        for (let i = 0; i < series.length; i++) {
          const s = u.series[i + 1]
          if (!s || s.show === false || !s.scale) continue
          const d = u.data[i + 1] as ArrayLike<number | null | undefined>
          let j = d.length - 1
          while (j >= 0 && (xs[j] > xMax || d[j] == null || !Number.isFinite(d[j] as number))) j--
          if (j < 0) continue
          const v = d[j] as number
          tags.push({ y: u.valToPos(v, s.scale, true), text: format(i, v), color: series[i].color })
        }
        if (!tags.length) return
        const ys = spreadTags(
          tags.map((t) => t.y),
          h + dpr,
          top,
          top + height,
        )
        const { ctx } = u
        ctx.save()
        ctx.font = `600 ${10 * dpr}px Inter, system-ui, sans-serif`
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'right'
        const right = left + width - 2 * dpr
        tags.forEach((t, k) => {
          const w = ctx.measureText(t.text).width + 8 * dpr
          ctx.fillStyle = t.color
          ctx.fillRect(right - w, ys[k] - h / 2, w, h)
          ctx.fillStyle = TAG_TEXT
          ctx.fillText(t.text, right - 4 * dpr, ys[k] + 0.5 * dpr)
        })
        ctx.restore()
      },
    },
  }
}
