import { expect, it } from 'vitest'
import { buildLaps } from '../analysis/track'
import { sessionFromColumns } from '../data/columns'
import { derivedChannels } from './analysis'
import { lapCsv, lapFileName } from './lapCsv'

const time = [0, 1, 2, 3, 4, 5]
const base = sessionFromColumns(
  new Float64Array([...time, 10, 11, NaN, 13, 14, 15, 1, 2, 3, 4, 5, 6]).buffer,
  time.length,
  [
    { name: 'RadTemp', unit: '°F' },
    { name: 'Odd, "name"', unit: '' },
  ],
  { name: 'Run: 1.csv', path: 'run.csv', source: 'wide', note: '' },
)
const laps = buildLaps(base.time, null, [2, 4])
const session = { ...base, channels: [...base.channels, ...derivedChannels(base, null, laps)] }
const rows = (csv: string) => csv.replace('\uFEFF', '').trimEnd().split('\n')

it('writes names, units and only the rows of the lap', () => {
  const lap = laps.find((l) => l.kind === 'lap')!
  expect(rows(lapCsv(session, laps, lap))).toEqual([
    'timestamp_ms,RadTemp,"Odd, ""name""",Lap Number,Lap Time',
    'ms,°F,,,s',
    '2000,,3,1,0',
    '3000,13,4,1,1',
  ])
})

it('keeps the final sample of a lap that nothing follows', () => {
  const last = laps[laps.length - 1]
  expect(rows(lapCsv(session, laps, last)).slice(2)).toEqual(['4000,14,5,0,0', '5000,15,6,0,1'])
})

it('names the file after the log and lap', () => {
  expect(laps.map((l) => lapFileName(session, l))).toEqual([
    'Run- 1 lap out.csv',
    'Run- 1 lap 1.csv',
    'Run- 1 lap in.csv',
  ])
})
