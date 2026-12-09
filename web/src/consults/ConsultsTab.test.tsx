import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConsultsTab } from './ConsultsTab'
import type { ConsultGoal, ConsultNote, ConsultPlan } from './model'
import type { ConsultRepository } from './repository'

// Made-up patients, notes and goals only.
const TODAY = '2026-12-04'
const gil = { id: 'pat-3', name: 'Gil Matos', status: 'no_app' as const, first_consult_date: '2026-11-20' }
const rita = { ...gil, id: 'pat-4', name: 'Rita Lopes', status: 'active' as const }

const goal = (id: string, text: string, consult_date: string, position: number, over: Partial<ConsultGoal> = {}): ConsultGoal => ({
  id,
  consult_date,
  text,
  position,
  review: null,
  reviewed_on: null,
  created_at: `${consult_date}T10:00:00Z`,
  ...over,
})

function fakeRepository(notes: ConsultNote[] = [], goals: ConsultGoal[] = []) {
  const calls: unknown[][] = []
  let savedNotes = [...notes]
  let savedGoals = [...goals]
  const repo: ConsultRepository = {
    load: async () => ({ notes: savedNotes, goals: savedGoals }),
    saveConsult: async (patientId, plan: ConsultPlan) => {
      calls.push(['saveConsult', patientId, plan])
      if (plan.note) savedNotes = [...savedNotes, { id: `n${savedNotes.length + 1}`, consult_date: plan.date, text: plan.note, created_at: `${plan.date}T11:00:00Z` }]
      savedGoals = savedGoals.map((g) => {
        const r = plan.reviews.find((x) => x.id === g.id)
        return r ? { ...g, review: r.review, reviewed_on: plan.date } : g
      })
      savedGoals = [...savedGoals, ...plan.goals.map((g, i) => goal(`new${i}`, g.text, plan.date, g.position))]
    },
    updateNote: async (...args) => {
      calls.push(['updateNote', ...args])
    },
    removeNote: async (id) => {
      calls.push(['removeNote', id])
    },
  }
  return { repo, calls }
}

describe('ConsultsTab', () => {
  it('creates a first consult with notes and goals, for a patient without the app', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ConsultsTab patient={gil} repository={repo} today={TODAY} />)

    expect(await screen.findByText('Ainda sem consultas registadas.')).toBeInTheDocument()
    expect(screen.getByLabelText('Data da consulta')).toHaveValue(TODAY)
    expect(screen.getByText('Privada · nunca aparece na app')).toBeInTheDocument()
    expect(screen.getByText('A paciente vê estes objetivos na app, quando a tiver')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Rever os objetivos anteriores' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Notas da consulta'), 'Avaliação e plano combinado.')
    await user.type(screen.getByLabelText('Objetivo 1'), 'Comer devagar')
    await user.click(screen.getByRole('button', { name: 'Acrescentar objetivo' }))
    await user.type(screen.getByLabelText('Objetivo 2'), 'Beber água ao almoço')
    await user.click(screen.getByRole('button', { name: 'Guardar consulta' }))

    expect(calls).toEqual([
      [
        'saveConsult',
        'pat-3',
        {
          date: TODAY,
          note: 'Avaliação e plano combinado.',
          goals: [
            { text: 'Comer devagar', position: 0 },
            { text: 'Beber água ao almoço', position: 1 },
          ],
          reviews: [],
        },
      ],
    ])
    expect(await screen.findByText('Consulta guardada.')).toBeInTheDocument()
    const history = within(screen.getByRole('list', { name: /da mais recente/ }))
    expect(history.getByText('4 dez 2026')).toBeInTheDocument()
    expect(history.getByText('Avaliação e plano combinado.')).toBeInTheDocument()
    expect(history.getByText('Comer devagar')).toBeInTheDocument()
    // The form is empty again.
    expect(screen.getByLabelText('Notas da consulta')).toHaveValue('')
  })

  it('does not save an empty consult', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ConsultsTab patient={rita} repository={repo} today={TODAY} />)
    expect(await screen.findByText('A paciente vê estes objetivos na app')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar consulta' }))
    expect(screen.getByText('Escreva uma nota, um objetivo ou reveja um objetivo anterior.')).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  it('reviews earlier goals with the three states and keeps one for the new consult', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository(
      [{ id: 'n1', consult_date: '2026-11-20', text: 'Primeira avaliação.', created_at: '2026-11-20T10:00:00Z' }],
      [goal('g1', 'Comer devagar', '2026-11-20', 0), goal('g2', 'Caminhar ao fim do dia', '2026-11-20', 1)],
    )
    render(<ConsultsTab patient={rita} repository={repo} today={TODAY} />)

    const review = within((await screen.findByRole('heading', { name: 'Rever os objetivos anteriores' })).closest('section')!)
    const first = within(review.getByRole('group', { name: /Comer devagar/ }))
    const second = within(review.getByRole('group', { name: /Caminhar ao fim do dia/ }))
    for (const state of ['Correu bem', 'A construir', 'Ficou para a próxima', 'Por rever']) expect(first.getByLabelText(state)).toBeInTheDocument()
    expect(first.getByLabelText('Por rever')).toBeChecked()
    // Only a reviewed goal can be kept.
    expect(first.getByLabelText('Manter como objetivo desta consulta')).toBeDisabled()

    await user.click(first.getByLabelText('Correu bem'))
    await user.click(second.getByLabelText('A construir'))
    await user.click(second.getByLabelText('Manter como objetivo desta consulta'))
    await user.click(screen.getByRole('button', { name: 'Guardar consulta' }))

    expect(calls).toEqual([
      [
        'saveConsult',
        'pat-4',
        {
          date: TODAY,
          note: null,
          goals: [{ text: 'Caminhar ao fim do dia', position: 0 }],
          reviews: [
            { id: 'g1', review: 'went_well' },
            { id: 'g2', review: 'building' },
          ],
        },
      ],
    ])

    // Reviewed goals no longer wait for review; the kept one waits for the next consult.
    expect(await screen.findByText('Consulta guardada.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Rever os objetivos anteriores' })).not.toBeInTheDocument()
    const items = Array.from(screen.getByRole('list', { name: /da mais recente/ }).children) as HTMLElement[]
    const today = items.find((li) => li.querySelector('strong')?.textContent === '4 dez 2026')!
    expect(within(today).getByText('Revisão dos objetivos anteriores')).toBeInTheDocument()
    expect(within(today).getAllByText('Correu bem').length).toBeGreaterThan(0)
    const first20 = items.find((li) => li.querySelector('strong')?.textContent === '20 nov 2026 · primeira consulta')!
    expect(within(first20).getByText('Primeira avaliação.')).toBeInTheDocument()
  })

  it('shows the history newest first, with notes, goals and reviews', async () => {
    const { repo } = fakeRepository(
      [
        { id: 'n1', consult_date: '2026-11-20', text: 'Nota da primeira.', created_at: '2026-11-20T10:00:00Z' },
        { id: 'n2', consult_date: '2026-12-01', text: 'Nota da segunda.', created_at: '2026-12-01T10:00:00Z' },
      ],
      [goal('g1', 'Comer devagar', '2026-11-20', 0, { review: 'next_time', reviewed_on: '2026-12-01' }), goal('g2', 'Fruta ao lanche', '2026-12-01', 0)],
    )
    render(<ConsultsTab patient={rita} repository={repo} today={TODAY} />)
    const list = await screen.findByRole('list', { name: /da mais recente/ })
    const consults = Array.from(list.children) as HTMLElement[]
    expect(consults.map((li) => li.querySelector('strong')?.textContent)).toEqual(['1 dez 2026', '20 nov 2026 · primeira consulta'])
    expect(within(consults[0]).getByText('Nota da segunda.')).toBeInTheDocument()
    expect(within(consults[0]).getByText('Fruta ao lanche')).toBeInTheDocument()
    expect(within(consults[0]).getByText('· por rever')).toBeInTheDocument()
    expect(within(consults[0]).getByText('Ficou para a próxima')).toBeInTheDocument()
    expect(within(consults[1]).getByText('Comer devagar')).toBeInTheDocument()
  })

  it('edits and deletes a note from the history', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository([{ id: 'n1', consult_date: '2026-11-20', text: 'Antiga', created_at: '2026-11-20T10:00:00Z' }])
    render(<ConsultsTab patient={rita} repository={repo} today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Editar a nota de 20 nov 2026' }))
    const form = screen.getByRole('form', { name: 'Editar a nota de 20 nov 2026' })
    await user.clear(within(form).getByLabelText('Notas'))
    await user.type(within(form).getByLabelText('Notas'), 'Corrigida')
    await user.click(within(form).getByRole('button', { name: 'Guardar nota' }))
    expect(calls).toContainEqual(['updateNote', 'n1', '2026-11-20', 'Corrigida'])

    await user.click(await screen.findByRole('button', { name: 'Apagar a nota de 20 nov 2026' }))
    await user.click(screen.getByRole('button', { name: 'Apagar mesmo' }))
    expect(calls).toContainEqual(['removeNote', 'n1'])
  })
})
