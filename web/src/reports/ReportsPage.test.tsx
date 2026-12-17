import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportsPage } from './ReportsPage'
import type { ReportsRepository } from './repository'
import { sample } from './fixtures'
import type { ReportsData } from './repository'

function fakeRepository(extra: Partial<ReportsData> = {}) {
  const data = { ...sample(), ...extra }
  const repo: ReportsRepository = {
    load: vi.fn(async () => ({ ...data })),
    markRead: vi.fn(async (id: string) => {
      data.feedback = data.feedback.map((f) => (f.id === id ? { ...f, read_at: '2026-12-04T10:00:00Z' } : f))
    }),
    reply: vi.fn(async (id: string, text: string) => {
      data.feedback = data.feedback.map((f) => (f.id === id ? { ...f, reply: text } : f))
    }),
    confirm: vi.fn(async (id: string) => {
      data.measurements = data.measurements.map((m) => (m.id === id ? { ...m, status: 'confirmed' as const } : m))
    }),
    correct: vi.fn(async (id: string, value: number) => {
      data.measurements = data.measurements.map((m) => (m.id === id ? { ...m, value, status: 'confirmed' as const } : m))
    }),
    markRequestHandled: vi.fn(async (id: string) => {
      data.requests = data.requests.map((r) => (r.id === id ? { ...r, handled_at: '2026-12-05T10:00:00Z' } : r))
    }),
  }
  return repo
}

describe('ReportsPage', () => {
  it('lists the reports, counts the new ones and filters by type and patient', async () => {
    const onCount = vi.fn()
    render(<ReportsPage repository={fakeRepository()} onCount={onCount} />)
    const list = await screen.findByRole('region', { name: 'Lista de reports' })
    expect(within(list).getAllByRole('button')).toHaveLength(4)
    expect(onCount).toHaveBeenLastCalledWith(4)
    expect(screen.getByRole('button', { name: 'Todos (4)' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Medições' }))
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Todos (4)' }))
    await userEvent.selectOptions(screen.getByLabelText('Paciente'), 'Rita Teste')
    expect(within(list).getAllByRole('button')).toHaveLength(1)
  })

  it('opens a feedback with its three states, marks it read and sends one short reply', async () => {
    const repo = fakeRepository()
    const onCount = vi.fn()
    render(<ReportsPage repository={repo} onCount={onCount} />)
    await userEvent.click(await screen.findByRole('button', { name: /Semana 12/ }))
    expect(screen.getByRole('heading', { name: 'Feedback de Ana · semana 12' })).toBeInTheDocument()
    expect(screen.getByText('23–29 nov · grupo com GLP-1')).toBeInTheDocument()
    const answers = screen.getByRole('list', { name: 'Respostas' })
    expect(within(answers).getByText('Correu bem · 5 dias')).toBeInTheDocument()
    expect(within(answers).getByText('A construir · 3 dias')).toBeInTheDocument()
    expect(within(answers).getByText('Ficou para a próxima · Baixa')).toBeInTheDocument()
    expect(repo.markRead).toHaveBeenCalledWith('f1')
    expect(onCount).toHaveBeenLastCalledWith(2)

    await userEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }))
    expect(screen.getByText('Escreva a resposta.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/Resposta curta para Ana/), 'Sim, pode trocar.')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }))
    expect(repo.reply).toHaveBeenCalledWith('f1', 'Sim, pode trocar.')
    expect(await screen.findByText('Resposta enviada. Ana vê-a na app.')).toBeInTheDocument()
    expect(screen.getByText('Sim, pode trocar.')).toBeInTheDocument()
  })

  it('confirms or corrects a measurement next to her last record', async () => {
    const repo = fakeRepository()
    render(<ReportsPage repository={repo} />)
    await userEvent.click(await screen.findByRole('button', { name: /Peso 79,4 kg/ }))
    expect(screen.getByText('80,1 kg · consulta 16 nov')).toBeInTheDocument()
    expect(screen.getByText('Primeiro registo')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Corrigir o valor de peso' }))
    const input = screen.getByLabelText('Valor certo de peso')
    await userEvent.clear(input)
    await userEvent.type(input, '79,15')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByText('Um número maior que 0, com uma casa decimal.')).toBeInTheDocument()
    await userEvent.clear(input)
    await userEvent.type(input, '79,1')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(repo.correct).toHaveBeenCalledWith('m1', 79.1)

    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar perímetro da cintura' }))
    expect(repo.confirm).toHaveBeenCalledWith('m2')
    expect(await screen.findByText('Valor confirmado.')).toBeInTheDocument()
  })

  it('shows an unknown product with a link to the food base', async () => {
    render(<ReportsPage repository={fakeRepository()} />)
    await userEvent.click(await screen.findByRole('button', { name: /Código 5601234567890/ }))
    expect(screen.getByRole('heading', { name: 'Produto por ligar' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ligar a um alimento' })).toHaveAttribute('href', '#/alimentos')
  })

  it('shows a data request from the app, new until it is marked as handled', async () => {
    const repo = fakeRepository({
      requests: [{ id: 'r1', patient_id: 'p2', kind: 'export', created_at: '2026-12-04T11:00:00Z', handled_at: null }],
    })
    const onCount = vi.fn()
    render(<ReportsPage repository={repo} onCount={onCount} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Pedidos de dados' }))
    await userEvent.click(screen.getByRole('button', { name: /Pedido de cópia dos dados · por tratar/ }))
    expect(screen.getByRole('heading', { name: 'Pedido de dados de Rita Teste' })).toBeInTheDocument()
    expect(onCount).toHaveBeenLastCalledWith(5)
    await userEvent.click(screen.getByRole('button', { name: 'Marcar como tratado' }))
    expect(repo.markRequestHandled).toHaveBeenCalledWith('r1')
    expect(await screen.findByText('Pedido marcado como tratado.')).toBeInTheDocument()
    expect(onCount).toHaveBeenLastCalledWith(4)
  })
})
