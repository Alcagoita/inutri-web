import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CONSENT_TEXT } from '../../../supabase/functions/_shared/consent'
import { DataRequestsPanel } from './DataRequestsPanel'
import { PrivacyFooter, PrivacyPage } from './PrivacyPage'
import { PRIVACY_POLICY } from './policy'
import { supabaseDataRequestsRepository, type DataRequestsRepository } from './repository'
import { openCount, requestLine, sortRequests, type DataRequest } from './requests'

// Made-up patients only (CLAUDE.md rule 10).
const today = '2026-12-05'
const open: DataRequest = { id: 'r2', patient_id: 'p1', kind: 'delete', created_at: '2026-12-04T09:00:00Z', handled_at: null }
const handled: DataRequest = {
  id: 'r1',
  patient_id: 'p1',
  kind: 'export',
  created_at: '2026-10-01T09:00:00Z',
  handled_at: '2026-10-03T15:00:00Z',
}

describe('data request rules', () => {
  it('says when a request arrived and whether it was handled', () => {
    expect(requestLine(open, today)).toBe('Recebido a 4 dez · por tratar')
    expect(requestLine(handled, today)).toBe('Recebido a 1 out · tratado a 3 out')
    expect(requestLine({ ...handled, created_at: '2025-12-30T09:00:00Z', handled_at: null }, today)).toBe('Recebido a 30 dez 2025 · por tratar')
  })

  it('puts open requests first and counts them', () => {
    const newerHandled = { ...handled, id: 'r3', created_at: '2026-12-05T08:00:00Z' }
    expect(sortRequests([handled, newerHandled, open]).map((r) => r.id)).toEqual(['r2', 'r3', 'r1'])
    expect(openCount([handled, open])).toBe(1)
  })
})

describe('privacy policy', () => {
  it('is provisional and has the same version as the consent text', () => {
    expect(PRIVACY_POLICY.version).toBe(CONSENT_TEXT.version)
    render(<PrivacyPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Política de privacidade' })).toBeInTheDocument()
    expect(screen.getByText('Texto provisório')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Os seus direitos' })).toBeInTheDocument()
    expect(screen.getByText(`Versão do texto: ${CONSENT_TEXT.version}`)).toBeInTheDocument()
  })

  it('the footer links to it', () => {
    render(<PrivacyFooter />)
    expect(screen.getByRole('link', { name: 'Política de privacidade' })).toHaveAttribute('href', '#/privacidade')
  })
})

function fakeRepository(requests: DataRequest[]) {
  const state = { requests: [...requests] }
  const repo: DataRequestsRepository = {
    list: vi.fn(async () => [...state.requests]),
    markHandled: vi.fn(async (id: string) => {
      state.requests = state.requests.map((r) => (r.id === id ? { ...r, handled_at: '2026-12-05T10:00:00Z' } : r))
    }),
  }
  return repo
}

describe('DataRequestsPanel', () => {
  it('shows nothing while the patient has no requests', async () => {
    const repo = fakeRepository([])
    const { container } = render(<DataRequestsPanel patientId="p1" repository={repo} today={today} />)
    await vi.waitFor(() => expect(repo.list).toHaveBeenCalledWith('p1'))
    expect(container).toBeEmptyDOMElement()
  })

  it('lists her requests and marks an open one as handled', async () => {
    const repo = fakeRepository([handled, open])
    render(<DataRequestsPanel patientId="p1" repository={repo} today={today} />)
    const section = await screen.findByRole('region', { name: 'Pedidos sobre os dados' })
    const items = within(section).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Pedido para apagar a conta')
    expect(items[0]).toHaveTextContent('por tratar')
    expect(items[1]).toHaveTextContent('Pedido de cópia dos dados')
    expect(within(items[1]).queryByRole('button')).not.toBeInTheDocument()

    await userEvent.click(within(items[0]).getByRole('button', { name: 'Marcar como tratado' }))
    expect(repo.markHandled).toHaveBeenCalledWith('r2')
    expect(await screen.findByText('Pedido marcado como tratado.')).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'Marcar como tratado' })).not.toBeInTheDocument()
  })
})

describe('supabaseDataRequestsRepository', () => {
  it('reads a patient\'s requests and marks one handled only if it is still open', async () => {
    const calls: unknown[][] = []
    const chain = (result: unknown) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order', 'update', 'is']) q[m] = (...args: unknown[]) => (calls.push([m, ...args]), q)
      q.then = (resolve: (v: unknown) => unknown) => resolve(result)
      return q
    }
    const db = { from: (t: string) => (calls.push(['from', t]), chain({ data: [open], error: null })) }
    const repo = supabaseDataRequestsRepository(db as never, () => new Date('2026-12-05T10:00:00Z'))
    expect(await repo.list('p1')).toEqual([open])
    await repo.markHandled('r2')
    expect(calls).toContainEqual(['eq', 'patient_id', 'p1'])
    expect(calls).toContainEqual(['update', { handled_at: '2026-12-05T10:00:00.000Z' }])
    expect(calls).toContainEqual(['is', 'handled_at', null])
  })
})
