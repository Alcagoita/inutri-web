// The waiting-list page (INU-97). Made-up data only.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatientsError } from '../patients/repository'
import type { FreeSlot, WaitlistEntry } from './model'
import type { AgendaRepository } from './repository'
import { WaitlistPage } from './WaitlistPage'

const NOW = new Date('2026-12-14T12:00:00.000Z')

function sample(): WaitlistEntry[] {
  const base = { consult_type_id: 't1', until_date: '2026-12-22', offered_at: null, offered_starts_at: null }
  return [
    { ...base, id: 'w2', patient_id: 'p2', created_at: '2026-12-11T10:00:00+00:00', status: 'waiting' },
    {
      ...base, id: 'w1', patient_id: 'p1', created_at: '2026-12-10T10:00:00+00:00', status: 'offered',
      offered_at: '2026-12-14T09:00:00+00:00', offered_starts_at: '2026-12-18T10:00:00+00:00',
    },
    { ...base, id: 'w3', patient_id: 'p3', created_at: '2026-12-01T10:00:00+00:00', status: 'waiting', until_date: '2026-12-13' },
  ]
}

const SLOTS: FreeSlot[] = [
  { starts_at: '2026-12-17T15:00:00+00:00', ends_at: '2026-12-17T16:00:00+00:00', location_id: 'l2' },
  { starts_at: '2026-12-18T10:00:00+00:00', ends_at: '2026-12-18T11:00:00+00:00', location_id: 'l1' },
]

function fakeRepository(over: { entries?: WaitlistEntry[]; slots?: FreeSlot[] } = {}) {
  let entries = over.entries ?? sample()
  const repo = {
    waitlist: vi.fn(async () => ({
      types: [{ id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 60, active: true }],
      locations: [
        { id: 'l1', kind: 'in_person' as const, name: 'Consultório Exemplo', address: 'Rua Inventada 1', meeting_url: null, active: true },
        { id: 'l2', kind: 'online' as const, name: 'Videochamada', address: null, meeting_url: 'https://video.example/sala', active: true },
      ],
      patients: [
        { id: 'p1', name: 'Ana Exemplo', status: 'active' as const },
        { id: 'p2', name: 'Rita Teste', status: 'active' as const },
        { id: 'p3', name: 'Eva Inventada', status: 'active' as const },
      ],
      entries,
    })),
    freeSlots: vi.fn(async () => over.slots ?? SLOTS),
    offerTime: vi.fn(async (id: string, startsAt: string) => {
      entries = entries.map((e) => (e.id === id ? { ...e, status: 'offered' as const, offered_at: NOW.toISOString(), offered_starts_at: startsAt } : e))
      return { emailQueued: true }
    }),
  }
  return repo as unknown as AgendaRepository & typeof repo
}

describe('WaitlistPage', () => {
  it('lists everyone by the order they joined, with the type, the date and the offer', async () => {
    render(<WaitlistPage repository={fakeRepository()} now={NOW} />)
    const list = await screen.findByRole('list', { name: 'Lista de espera' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual(['1. Eva Inventada', '2. Ana Exemplo', '3. Rita Teste'])
    expect(within(items[1]).getByText('Vaga oferecida')).toBeInTheDocument()
    expect(within(items[1]).getByText('Oferecida: sexta-feira, 18 de dezembro, às 10:00')).toBeInTheDocument()
    expect(within(items[2]).getByText('À espera')).toBeInTheDocument()
    expect(within(items[2]).getByText(/Primeira consulta · antes de 22 de dezembro de 2026 · na lista desde 11 de dezembro de 2026/)).toBeInTheDocument()
    // Her date has passed: nothing to offer.
    expect(within(items[0]).getByText('Data passada')).toBeInTheDocument()
    expect(within(items[0]).queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers a free time to anyone on the list', async () => {
    const repo = fakeRepository()
    render(<WaitlistPage repository={repo} now={NOW} />)
    const rita = await screen.findByRole('listitem', { name: '3. Rita Teste' })
    await userEvent.click(within(rita).getByRole('button', { name: 'Oferecer vaga' }))
    expect(repo.freeSlots).toHaveBeenCalledWith('t1', NOW.toISOString(), '2026-12-22T00:00:00.000Z')
    const form = await within(rita).findByRole('form', { name: 'Oferecer vaga a Rita Teste' })
    expect(within(form).getByText('Online')).toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Hora livre'), 'sexta-feira, 18 de dezembro, às 10:00')
    expect(within(form).getByText('Consultório Exemplo · Rua Inventada 1')).toBeInTheDocument()
    expect(within(form).getByText(/também foi oferecida a Ana Exemplo/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Oferecer' }))
    expect(repo.offerTime).toHaveBeenCalledWith('w2', '2026-12-18T10:00:00.000Z')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Vaga oferecida a Rita Teste: sexta-feira, 18 de dezembro, às 10:00. É avisada na app e por email.',
    )
    expect(within(await screen.findByRole('listitem', { name: '3. Rita Teste' })).getByText('Vaga oferecida')).toBeInTheDocument()
  })

  it('says when the email did not leave', async () => {
    const repo = fakeRepository()
    repo.offerTime.mockResolvedValueOnce({ emailQueued: false })
    render(<WaitlistPage repository={repo} now={NOW} />)
    const rita = await screen.findByRole('listitem', { name: '3. Rita Teste' })
    await userEvent.click(within(rita).getByRole('button', { name: 'Oferecer vaga' }))
    await userEvent.click(await within(rita).findByRole('button', { name: 'Oferecer' }))
    expect(await screen.findByRole('status')).toHaveTextContent('É avisada na app; o email não seguiu.')
  })

  it('explains when there is no free time before her date', async () => {
    render(<WaitlistPage repository={fakeRepository({ slots: [] })} now={NOW} />)
    const rita = await screen.findByRole('listitem', { name: '3. Rita Teste' })
    await userEvent.click(within(rita).getByRole('button', { name: 'Oferecer vaga' }))
    expect(await within(rita).findByText(/Não há horas livres para este tipo de consulta antes de 22 de dezembro de 2026/)).toBeInTheDocument()
    expect(within(rita).queryByRole('button', { name: 'Oferecer' })).not.toBeInTheDocument()
  })

  it('says when the time was taken meanwhile, and reads the list again', async () => {
    const repo = fakeRepository()
    repo.offerTime.mockRejectedValueOnce(new PatientsError('Essa hora já não está livre. Escolha outra hora.'))
    render(<WaitlistPage repository={repo} now={NOW} />)
    const rita = await screen.findByRole('listitem', { name: '3. Rita Teste' })
    await userEvent.click(within(rita).getByRole('button', { name: 'Oferecer vaga' }))
    await userEvent.click(await within(rita).findByRole('button', { name: 'Oferecer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Essa hora já não está livre.')
    expect(repo.waitlist).toHaveBeenCalledTimes(2)
  })

  it('says when nobody is waiting', async () => {
    render(<WaitlistPage repository={fakeRepository({ entries: [] })} now={NOW} />)
    expect(await screen.findByText('Ninguém está à espera de uma consulta mais cedo.')).toBeInTheDocument()
  })
})
