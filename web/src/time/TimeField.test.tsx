import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TimeField } from './TimeField'

const NOW = new Date(2026, 11, 14, 13, 50)

function Harness({ initial = '', onSubmit = () => {} }: { initial?: string; onSubmit?: (time: string) => void }) {
  const [time, setTime] = useState(initial)
  return (
    <form
      aria-label="Consulta"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(time)
      }}
    >
      <label htmlFor="t">Hora</label>
      <TimeField id="t" value={time} onChange={setTime} now={NOW} />
      <button type="submit">Guardar</button>
    </form>
  )
}

const input = () => screen.getByRole('combobox', { name: 'Hora' })
const active = () => screen.getByRole('option', { selected: true })

describe('TimeField', () => {
  it('opens a list every 30 minutes on click, already on the slot nearest to the clock', async () => {
    render(<Harness />)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await userEvent.click(input())
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('07:00')
    expect(options[1]).toHaveTextContent('07:30')
    expect(options.at(-1)).toHaveTextContent('22:00')
    expect(active()).toHaveTextContent('14:00')
  })

  it('opens on the slot nearest to the time already in the field', async () => {
    render(<Harness initial="10:40" />)
    await userEvent.click(input())
    expect(active()).toHaveTextContent('10:30')
    expect(input()).toHaveAttribute('aria-activedescendant', active().id)
  })

  it('picks a slot with the mouse', async () => {
    render(<Harness />)
    await userEvent.click(input())
    await userEvent.click(screen.getByRole('option', { name: '08:30' }))
    expect(input()).toHaveValue('08:30')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input()).toHaveFocus()
  })

  it('works with the keyboard only: arrows, Enter and Esc', async () => {
    const onSubmit = vi.fn()
    render(<Harness initial="09:00" onSubmit={onSubmit} />)
    await userEvent.tab()
    expect(input()).toHaveFocus()
    expect(active()).toHaveTextContent('09:00')
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}')
    expect(active()).toHaveTextContent('09:30')
    await userEvent.keyboard('{Enter}')
    expect(input()).toHaveValue('09:30')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    // With the list closed, Enter submits the form; Esc closes the list without changing the time.
    await userEvent.keyboard('{Enter}')
    expect(onSubmit).toHaveBeenCalledWith('09:30')
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input()).toHaveValue('09:30')
  })

  it('narrows the list while typing', async () => {
    render(<Harness />)
    await userEvent.type(input(), '1')
    expect(screen.getAllByRole('option')).toHaveLength(20)
    expect(active()).toHaveTextContent('10:00')
    await userEvent.type(input(), '7')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['17:00', '17:30'])
  })

  it('keeps any valid time typed by hand, and tidies 9:15 to 09:15 on leaving the field', async () => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await userEvent.type(input(), '09:15')
    expect(active()).toHaveTextContent('09:00')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSubmit).toHaveBeenCalledWith('09:15')
    expect(input()).toHaveValue('09:15')

    await userEvent.clear(input())
    await userEvent.type(input(), '9:15')
    await userEvent.tab()
    expect(input()).toHaveValue('09:15')
    expect(input()).toHaveAttribute('aria-invalid', 'false')
  })

  it('marks a time that is not HH:MM', async () => {
    render(<Harness />)
    await userEvent.type(input(), '25:00')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await userEvent.tab()
    expect(input()).toHaveValue('25:00')
    expect(input()).toHaveAttribute('aria-invalid', 'true')
  })
})
