import { LogService } from '../../bindings/dawg_viewer/services'
import type { Lap } from '../analysis/track'
import type { Session } from '../data/session'

const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/**
 * One lap as a log the Viewer can open again: names, then units, then a row per
 * sample. Times count from the start of the whole log, as on the Viewer's axis.
 */
export function lapCsv(session: Session, laps: Lap[], lap: Lap): string {
  // The sample on the line is where the next lap's channels start counting.
  const end = laps.some((l) => l.start === lap.end) ? lap.end - 1 : lap.end
  const { channels, time } = session
  const lines = [
    ['timestamp_ms', ...channels.map((c) => cell(c.name))].join(','),
    ['ms', ...channels.map((c) => cell(c.unit))].join(','),
  ]
  for (let i = lap.start; i <= end; i++) {
    let line = String(Math.round(time[i] * 1e6) / 1e3)
    for (const c of channels) line += Number.isFinite(c.data[i]) ? `,${c.data[i]}` : ','
    lines.push(line)
  }
  // Excel reads units such as °F correctly only with a byte order mark.
  return '\uFEFF' + lines.join('\n') + '\n'
}

export function lapFileName(session: Session, lap: Lap): string {
  const log = session.name.replace(/\.(csv|bin|tsv|txt)$/i, '').replace(/[\\/:*?"<>|]/g, '-')
  return `${log} lap ${lap.label.toLowerCase()}.csv`
}

/** Asks where to save the lap. Resolves to the file's path, or '' if canceled. */
export const exportLap = (session: Session, laps: Lap[], lap: Lap): Promise<string> =>
  LogService.SaveCSV(lapFileName(session, lap), lapCsv(session, laps, lap))
