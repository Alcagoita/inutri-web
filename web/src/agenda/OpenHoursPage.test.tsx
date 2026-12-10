// The hours page (INU-96). Made-up data only.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OpenHoursPage } from './OpenHoursPage'
import type { AgendaRepository } from './repository'
import type { ConsultType, Location, Period } from './model'

const TODAY = '2026-12-14' // a Monday

function fakeRepository(over: { types?: ConsultType[]; periods?: Period[] } = {}) {
  const types: ConsultType[] = over.types ?? [
    { id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 60, active: true },
    { id: 't2', name: 'Seguimento', duration_minutes: 30, price_eur: 40, active: true },
  ]
  const locations: Location[] = [
    { id: 'l1', kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1', meeting_url: null, active: true },
  ]
  let periods: Period[] = over.periods ?? []
  const repo = {
    settings: vi.fn(async () => ({ types, locations })),
    periods: vi.fn(async () => periods),
    savePeriod: vi.fn(async (d) => {
      periods = [...periods, { ...d, id: `av${periods.length + 1}` }]
    }),
    removePeriod: vi.fn(async (id: string) => {
      periods = periods.filter((p) => p.id !== id)
    }),
  }
  return repo as unknown as AgendaRepository & typeof repo
}

describe('OpenHoursPage', () => {
  it('opens a weekly period with hours, location and types, and refuses a type that does not fit', async () => {
    const repo = fakeRepository()
    render(<OpenHoursPage repository={repo} today={TODAY} />)
    expect(await screen.findByText(/Ainda não há horários abertos/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir horário' }))
    const form = screen.getByRole('form', { name: 'Abrir horário' })
    await userEvent.selectOptions(within(form).getByLabelText('Dia da semana'), '2')
    const ends = within(form).getByLabelText('Às')
    await userEvent.clear(ends)
    await userEvent.type(ends, '09:45')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir' }))
    expect(within(form).getByText('«Primeira consulta» dura 1 h: não cabe neste horário.')).toBeInTheDocument()
    expect(repo.savePeriod).not.toHaveBeenCalled()

    await userEvent.click(within(form).getByLabelText(/Primeira consulta/))
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir' }))
    expect(repo.savePeriod).toHaveBeenCalledWith({
      on_date: null, weekday: 2, valid_from: TODAY, valid_until: null,
      location_id: 'l1', starts_at: '09:00', ends_at: '09:45', consult_type_ids: ['t2'],
    })
    const item = await screen.findByRole('listitem', { name: 'Todas as quartas-feiras, a partir de 14 de dezembro de 2026, 09:00–09:45' })
    expect(within(item).getByText(/Consultório Exemplo · Rua Inventada 1 · Seguimento/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Horário aberto.')
  })

  it('opens one day', async () => {
    const repo = fakeRepository()
    render(<OpenHoursPage repository={repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir horário' }))
    const form = screen.getByRole('form', { name: 'Abrir horário' })
    await userEvent.click(within(form).getByLabelText('Um dia'))
    const day = within(form).getByLabelText('Dia')
    await userEvent.clear(day)
    await userEvent.type(day, '2026-12-19')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir' }))
    expect(repo.savePeriod).toHaveBeenCalledWith(expect.objectContaining({ on_date: '2026-12-19', weekday: null, valid_from: null }))
    expect(await screen.findByRole('listitem', { name: 'sábado, 19 de dezembro, 09:00–13:00' })).toBeInTheDocument()
  })

  it('closes a period after a question, and marks those that are over', async () => {
    const repo = fakeRepository({
      periods: [
        { id: 'av1', location_id: 'l1', on_date: null, weekday: 0, valid_from: '2026-12-01', valid_until: null, starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t1'] },
        { id: 'av2', location_id: 'l1', on_date: '2026-12-01', weekday: null, valid_from: null, valid_until: null, starts_at: '14:00', ends_at: '18:00', consult_type_ids: ['t2'] },
      ],
    })
    render(<OpenHoursPage repository={repo} today={TODAY} />)
    const over = await screen.findByRole('listitem', { name: /1 de dezembro, 14:00–18:00/ })
    expect(within(over).getByText('Terminado')).toBeInTheDocument()
    const weekly = screen.getByRole('listitem', { name: /Todas as segundas-feiras/ })
    await userEvent.click(within(weekly).getByRole('button', { name: 'Fechar' }))
    expect(within(weekly).getByText(/As consultas já marcadas ficam/)).toBeInTheDocument()
    await userEvent.click(within(weekly).getByRole('button', { name: 'Sim, fechar' }))
    expect(repo.removePeriod).toHaveBeenCalledWith('av1')
    expect(await screen.findByRole('status')).toHaveTextContent('Horário fechado.')
    expect(screen.queryByRole('listitem', { name: /Todas as segundas-feiras/ })).not.toBeInTheDocument()
  })

  it('asks for a type and a location first', async () => {
    render(<OpenHoursPage repository={fakeRepository({ types: [] })} today={TODAY} />)
    expect(await screen.findByText(/crie primeiro um tipo de consulta e um local/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir horário' })).toBeDisabled()
  })
})
