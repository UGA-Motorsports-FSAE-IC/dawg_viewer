import { MAX_PANEL_ROWS, MIN_PANEL_ROWS } from '../state/layout'

/** Height of one row of a stacked Live panel, the same as the Viewer's grid rows (4.25rem). */
export const LIVE_ROW_PX = 68

export const clampRows = (n: number) => Math.min(MAX_PANEL_ROWS, Math.max(MIN_PANEL_ROWS, n))

/** The height a panel set to `rows` rows takes, or undefined to share the space. */
export const rowsHeight = (rows: number | undefined) =>
  rows === undefined ? undefined : clampRows(rows) * LIVE_ROW_PX
