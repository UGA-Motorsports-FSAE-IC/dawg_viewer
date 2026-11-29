import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AddPanelMenu } from './AddPanelMenu'
import { useShortcuts } from './shortcuts'

function Harness({ act, on }: { act: (key: string) => boolean; on?: boolean }) {
  useShortcuts(act, on)
  return <input aria-label="field" />
}

describe('useShortcuts', () => {
  it('names the key and stops the browser only when the key is used', () => {
    const act = vi.fn((key: string) => key === 'mod+o')
    render(<Harness act={act} />)
    expect(fireEvent.keyDown(document.body, { key: 'o', ctrlKey: true })).toBe(false)
    expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true)
    expect(act.mock.calls).toEqual([['mod+o'], ['/']])
  })

  it('leaves typing, other modifiers, held keys, dialogs and hidden tabs alone', () => {
    const act = vi.fn(() => true)
    const view = render(<Harness act={act} />)
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'r' })
    fireEvent.keyDown(document.body, { key: 'r', altKey: true })
    fireEvent.keyDown(document.body, { key: 'r', ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(document.body, { key: 'r', repeat: true })
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    fireEvent.keyDown(document.body, { key: 'r' })
    dialog.remove()
    view.rerender(<Harness act={act} on={false} />)
    fireEvent.keyDown(document.body, { key: 'r' })
    expect(act).not.toHaveBeenCalled()
  })
})

describe('AddPanelMenu', () => {
  it('adds the chosen kind and closes', async () => {
    const user = userEvent.setup()
    const onAdd = vi.fn()
    render(<AddPanelMenu onAdd={onAdd} />)
    await user.click(screen.getByRole('button', { name: /Add panel/ }))
    await user.click(screen.getByRole('menuitem', { name: /Histogram/ }))
    expect(onAdd).toHaveBeenCalledWith('histogram')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('works from the keyboard', async () => {
    const user = userEvent.setup()
    const onAdd = vi.fn()
    render(<AddPanelMenu onAdd={onAdd} />)
    const button = screen.getByRole('button', { name: /Add panel/ })
    button.focus()
    await user.keyboard('{Enter}{ArrowDown}{Enter}')
    expect(onAdd).toHaveBeenCalledWith('xy')
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})
