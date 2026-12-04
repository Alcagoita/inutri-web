import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConsentPanel } from './ConsentPanel'
import { ConsentPage } from './ConsentPage'
import type { ConsentLinkRepository, ConsentRepository } from './repository'
import type { Consent, ConsentRequest } from './model'

// Made-up patients only.
const today = '2026-12-04'
const now = () => new Date('2026-12-04T10:00:00Z')
const eva = { id: 'p1', name: 'Eva Lopes', email: null }
const rui = { id: 'p2', name: 'Rui Teles', email: 'rui.t@exemplo.pt' }

function fakeRepository() {
  const state: { consents: Consent[]; requests: ConsentRequest[] } = { consents: [], requests: [] }
  const repo: ConsentRepository = {
    load: vi.fn(async () => ({ consents: [...state.consents], requests: [...state.requests] })),
    request: vi.fn(async () => {
      state.requests.push({ id: 'r1', sent_at: '2026-12-04T10:00:00Z', expires_at: '2026-12-18T10:00:00Z', used_at: null })
    }),
    recordManual: vi.fn(async (_id, form) => {
      state.consents.push({ id: 'c1', method: 'manual', recorded_by: 'professional', text_version: form.text_version, accepted_at: `${form.accepted_on}T12:00:00Z` })
    }),
    documentLink: vi.fn(async () => null),
  }
  return { repo, state }
}

describe('ConsentPanel', () => {
  it('with an email: asks by email, shows "Pedido enviado", then "Consentimento recebido"; no manual record', async () => {
    const { repo, state } = fakeRepository()
    const { unmount } = render(<ConsentPanel patient={rui} repository={repo} today={today} now={now} />)
    expect(await screen.findByText('Consentimento por registar')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registar consentimento manual' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pedir consentimento por email' }))
    expect(repo.request).toHaveBeenCalledWith('p2')
    expect(await screen.findByText('Pedido enviado')).toBeInTheDocument()
    expect(screen.getByText('Pedido enviado para o email de Rui.')).toBeInTheDocument()
    unmount()

    state.consents.push({ id: 'c1', method: 'email', recorded_by: 'patient', text_version: 'v1', accepted_at: '2026-12-04T11:00:00Z' })
    render(<ConsentPanel patient={rui} repository={repo} today={today} now={now} />)
    expect(await screen.findByText('Consentimento recebido')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pedir/ })).not.toBeInTheDocument()
  })

  it('without an email: only the manual record, with date, text version and an optional document', async () => {
    const { repo } = fakeRepository()
    render(<ConsentPanel patient={eva} repository={repo} today={today} now={now} />)
    await screen.findByText('Consentimento por registar')
    expect(screen.queryByRole('button', { name: /por email/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Registar consentimento manual' }))
    expect(screen.getByLabelText('Data do consentimento')).toHaveValue(today)
    await userEvent.clear(screen.getByLabelText('Versão do texto'))
    await userEvent.click(screen.getByRole('button', { name: 'Registar consentimento' }))
    expect(screen.getByText('Escreva a versão do texto que a paciente assinou.')).toBeInTheDocument()
    expect(repo.recordManual).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Versão do texto'), 'v1')
    await userEvent.click(screen.getByRole('button', { name: 'Registar consentimento' }))
    expect(repo.recordManual).toHaveBeenCalledWith('p1', { accepted_on: today, text_version: 'v1', file: null })
    expect(await screen.findByText('Consentimento recebido')).toBeInTheDocument()
  })
})

describe('ConsentPage', () => {
  const link = (first: string, after = 'accepted'): ConsentLinkRepository => ({
    check: vi.fn(async () => first as never),
    accept: vi.fn(async () => after as never),
  })

  it('shows the text and accepts with "Aceito", without any name', async () => {
    const repo = link('ready')
    render(<ConsentPage token="tok" repository={repo} />)
    expect(await screen.findByRole('heading', { name: 'Consentimento para o tratamento de dados de saúde' })).toBeInTheDocument()
    expect(screen.getByText('Texto provisório')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aceito' }))
    expect(repo.accept).toHaveBeenCalledWith('tok')
    expect(await screen.findByRole('heading', { name: 'Consentimento registado' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aceito' })).not.toBeInTheDocument()
  })

  it.each([
    ['used', 'Este link já foi usado'],
    ['expired', 'Este link expirou'],
    ['invalid', 'Este link não é válido'],
  ])('a %s link does not accept again', async (state, title) => {
    render(<ConsentPage token="tok" repository={link(state)} />)
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aceito' })).not.toBeInTheDocument()
  })
})
