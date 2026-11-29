import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { sessionFromColumns } from '../data/columns'
import { useRecalibration } from './useRecalibration'

const open = () =>
  sessionFromColumns(new Float64Array([0, 1, 10, 20]).buffer, 2, [{ name: 'P', unit: '' }], {
    name: 'run.csv',
    path: 'run.csv',
    source: 'wide',
    note: '',
  })
const linear = (mult: number) => ({ type: 'linear', mult, div: 1, add: 0 }) as never

it('recalibrates the open log and forgets it when the log is loaded again', () => {
  const first = open()
  const { result, rerender } = renderHook(({ log }) => useRecalibration(log, () => {}), {
    initialProps: { log: first },
  })
  act(() => result.current.recalibrate('P', linear(1), linear(2)))
  expect([...result.current.base.byId.get('P')!.data]).toEqual([20, 40])
  const again = open()
  rerender({ log: again })
  expect(result.current.base).toBe(again)
  rerender({ log: first })
  expect(result.current.base).toBe(first)
})
