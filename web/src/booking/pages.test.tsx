import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PRIVACY_POLICY } from '../privacy/policy'
import { Routes } from '../Routes'
import { BookingConfirmPage } from './BookingConfirmPage'
import { BookingPage } from './BookingPage'
import { BookingError, type BookingRepository } from './repository'

// Made-up data only.
const now = () => new Date('2026-12-14T08:00:00Z')

function fakeRepository(over: Partial<BookingRepository> = {}) {
  return {
    types: vi.fn(async () => [
      { id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 50 },
      { id: 't2', name: 'Seguimento', duration_minutes: 30, price_eur: null },
    ]),
    slots: vi.fn(async () => [
      { starts_at: '2026-12-15T10:00:00Z', ends_at: '2026-12-15T11:00:00Z', location_id: 'l1', location_kind: 'in_person' as const, location_name: 'Consultório Exemplo' },
      { starts_at: '2026-12-16T15:00:00Z', ends_at: '2026-12-16T16:00:00Z', location_id: 'l2', location_kind: 'online' as const, location_name: 'Sala' },
    ]),
    request: vi.fn(async () => {}),
    confirm: vi.fn(async () => 'confirmed' as const),
    ...over,
  } satisfies BookingRepository
}

async function fillIn() {
  await userEvent.click(await screen.findByRole('button', { name: /Primeira consulta/ }))
  await userEvent.click(await screen.findByRole('button', { name: '10:00 · Consultório Exemplo' }))
  await userEvent.type(screen.getByLabelText('Nome'), 'Marta Inventada')
  await userEvent.type(screen.getByLabelText('Email'), 'marta@exemplo.pt')
  await userEvent.type(screen.getByLabelText('Telefone'), '910 000 000')
}

describe('BookingPage', () => {
  it('shows the duration, the price and the free times, and filters by place', async () => {
    render(<BookingPage slug="nutri-exemplo" repository={fakeRepository()} now={now} />)
    const first = await screen.findByRole('button', { name: /Primeira consulta/ })
    expect(first).toHaveTextContent(/1 h · 50,00/)
    expect(screen.getByRole('button', { name: /Seguimento/ })).not.toHaveTextContent('Sem preço')
    await userEvent.click(first)
    expect(await screen.findByRole('button', { name: '15:00 · Online' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('group', { name: 'Local' })).getByRole('button', { name: 'Consultório Exemplo' }))
    expect(screen.queryByRole('button', { name: '15:00 · Online' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '10:00 · Consultório Exemplo' })).toBeInTheDocument()
  })

  it('asks for the contacts and the privacy policy, then says to confirm the email', async () => {
    const repo = fakeRepository()
    render(<BookingPage slug="nutri-exemplo" repository={repo} now={now} />)
    await fillIn()
    await userEvent.click(screen.getByRole('button', { name: 'Pedir esta hora' }))
    expect(repo.request).not.toHaveBeenCalled()
    expect(screen.getByText(/aceita a política de privacidade\./)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Li e aceito a política de privacidade'))
    await userEvent.click(screen.getByRole('button', { name: 'Pedir esta hora' }))
    expect(repo.request).toHaveBeenCalledWith({
      slug: 'nutri-exemplo', consultTypeId: 't1', locationId: 'l1', startsAt: '2026-12-15T10:00:00Z',
      name: 'Marta Inventada', email: 'marta@exemplo.pt', phone: '910 000 000', note: '', privacyVersion: PRIVACY_POLICY.version,
    })
    expect(await screen.findByRole('heading', { name: 'Falta só confirmares o email' })).toBeInTheDocument()
  })

  it('goes back to the times, read again, when the chosen one was taken', async () => {
    const repo = fakeRepository({ request: vi.fn(async () => { throw new BookingError('taken') }) })
    render(<BookingPage slug="nutri-exemplo" repository={repo} now={now} />)
    await fillIn()
    await userEvent.click(screen.getByLabelText('Li e aceito a política de privacidade'))
    await userEvent.click(screen.getByRole('button', { name: 'Pedir esta hora' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Essa hora acabou de ser ocupada.')
    expect(await screen.findByRole('button', { name: '10:00 · Consultório Exemplo' })).toBeInTheDocument()
    expect(repo.slots).toHaveBeenCalledTimes(2)
  })

  it('says when the page does not exist', async () => {
    const repo = fakeRepository({ types: vi.fn(async () => { throw new BookingError('no_page') }) })
    render(<BookingPage slug="nao-existe" repository={repo} now={now} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não encontrámos esta página')
  })
})

describe('BookingConfirmPage', () => {
  it('confirms only on the click', async () => {
    const repo = fakeRepository()
    render(<BookingConfirmPage slug="nutri-exemplo" token="tok" repository={repo} />)
    expect(repo.confirm).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar o meu pedido' }))
    expect(repo.confirm).toHaveBeenCalledWith('tok')
    expect(await screen.findByRole('heading', { name: 'O teu pedido foi enviado.' })).toBeInTheDocument()
  })

  it('offers the free times again when the time was taken', async () => {
    render(<BookingConfirmPage slug="nutri-exemplo" token="tok" repository={fakeRepository({ confirm: vi.fn(async () => 'taken' as const) })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar o meu pedido' }))
    expect(await screen.findByRole('link', { name: 'Ver as horas livres' })).toHaveAttribute('href', '#/marcar/nutri-exemplo')
  })
})

it('opens without the login', () => {
  window.location.hash = '#/marcar/nutri-exemplo'
  render(<Routes />)
  expect(screen.queryByLabelText('Palavra-passe')).not.toBeInTheDocument()
  window.location.hash = ''
})
