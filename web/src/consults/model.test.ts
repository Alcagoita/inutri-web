import { consultHistory, consultLabel, emptyDraft, goalsToReview, planConsult, validateNote, type ConsultGoal, type ConsultNote } from './model'

// Made-up data only.
const TODAY = '2026-12-04'
const note = (id: string, consult_date: string, created_at = `${consult_date}T10:00:00Z`): ConsultNote => ({ id, consult_date, text: `Nota ${id}`, created_at })
const goal = (id: string, consult_date: string, position: number, over: Partial<ConsultGoal> = {}): ConsultGoal => ({
  id,
  consult_date,
  text: `Objetivo ${id}`,
  position,
  review: null,
  reviewed_on: null,
  created_at: `${consult_date}T10:00:00Z`,
  ...over,
})

describe('the history', () => {
  it('one consult per day with a note, a goal or a review, newest first', () => {
    const history = consultHistory(
      [note('n1', '2026-09-01'), note('n2', '2026-11-16')],
      [
        goal('g2', '2026-09-01', 1, { review: 'building', reviewed_on: '2026-11-16' }),
        goal('g1', '2026-09-01', 0, { review: 'went_well', reviewed_on: '2026-11-16' }),
        goal('g3', '2026-11-16', 0),
      ],
    )
    expect(history.map((c) => c.date)).toEqual(['2026-11-16', '2026-09-01'])
    expect(history[0].notes.map((n) => n.id)).toEqual(['n2'])
    expect(history[0].goals.map((g) => g.id)).toEqual(['g3'])
    expect(history[0].reviewed.map((g) => g.id)).toEqual(['g1', 'g2'])
    expect(history[1].goals.map((g) => g.id)).toEqual(['g1', 'g2'])
    expect(history[1].reviewed).toEqual([])
  })

  it('a day with only a review is a consult too', () => {
    const history = consultHistory([], [goal('g1', '2026-09-01', 0, { review: 'next_time', reviewed_on: '2026-10-01' })])
    expect(history.map((c) => [c.date, c.goals.length, c.reviewed.length])).toEqual([
      ['2026-10-01', 0, 1],
      ['2026-09-01', 1, 0],
    ])
  })

  it('marks the first consult', () => {
    expect(consultLabel('2026-09-01', '2026-09-01')).toBe('1 set 2026 · primeira consulta')
    expect(consultLabel('2026-11-16', '2026-09-01')).toBe('16 nov 2026')
  })
})

describe('goals to review', () => {
  it('earlier goals not reviewed yet, oldest first', () => {
    const goals = [
      goal('late', '2026-11-16', 0),
      goal('done', '2026-09-01', 0, { review: 'went_well', reviewed_on: '2026-11-16' }),
      goal('early', '2026-09-01', 1),
      goal('same-day', TODAY, 0),
    ]
    expect(goalsToReview(goals, TODAY).map((g) => g.id)).toEqual(['early', 'late'])
    // A consult on an earlier date only reviews goals set before it.
    expect(goalsToReview(goals, '2026-10-01').map((g) => g.id)).toEqual(['early'])
  })
})

describe('a new consult', () => {
  it('starts today, with one empty goal', () => {
    expect(emptyDraft(TODAY)).toEqual({ date: TODAY, notes: '', goals: [''], reviews: {} })
  })

  it('needs a date not after today and something to save', () => {
    expect(planConsult({ ...emptyDraft(TODAY), date: '2026-12-05', notes: 'x' }, [], TODAY)).toEqual({
      errors: { date: 'A data não pode ser depois de hoje.' },
    })
    expect(planConsult({ ...emptyDraft(TODAY), date: '' }, [], TODAY)).toEqual({ errors: { date: 'Escreva a data da consulta.' } })
    expect(planConsult({ ...emptyDraft(TODAY), notes: '  ', goals: [' '] }, [], TODAY)).toEqual({
      errors: { form: 'Escreva uma nota, um objetivo ou reveja um objetivo anterior.' },
    })
  })

  it('saves the note and the typed goals in order, blank ones left out', () => {
    const out = planConsult({ ...emptyDraft(TODAY), notes: ' Boa semana. ', goals: ['Comer devagar', '', ' Beber água ao almoço '] }, [], TODAY)
    expect(out).toEqual({
      plan: {
        date: TODAY,
        note: 'Boa semana.',
        goals: [
          { text: 'Comer devagar', position: 0 },
          { text: 'Beber água ao almoço', position: 1 },
        ],
        reviews: [],
      },
    })
  })

  it('reviews earlier goals and keeps the reviewed ones asked, first in the list', () => {
    const goals = [goal('g1', '2026-11-16', 0), goal('g2', '2026-11-16', 1), goal('g3', '2026-11-16', 2)]
    const out = planConsult(
      {
        ...emptyDraft(TODAY),
        goals: ['Caminhar ao fim do dia'],
        reviews: {
          g1: { review: 'went_well', keep: false },
          g2: { review: 'building', keep: true },
          // Not reviewed: it cannot be kept, and it stays to review next time.
          g3: { review: null, keep: true },
        },
      },
      goals,
      TODAY,
    )
    expect(out).toEqual({
      plan: {
        date: TODAY,
        note: null,
        goals: [
          { text: 'Objetivo g2', position: 0 },
          { text: 'Caminhar ao fim do dia', position: 1 },
        ],
        reviews: [
          { id: 'g1', review: 'went_well' },
          { id: 'g2', review: 'building' },
        ],
      },
    })
  })

  it('a review alone is enough, and ignores goals not due on that date', () => {
    const goals = [goal('g1', '2026-11-16', 0), goal('today', TODAY, 0)]
    const out = planConsult({ ...emptyDraft(TODAY), reviews: { g1: { review: 'next_time', keep: false }, today: { review: 'went_well', keep: false } } }, goals, TODAY)
    expect('plan' in out && out.plan.reviews).toEqual([{ id: 'g1', review: 'next_time' }])
  })

  it('new goals on a day that already has goals continue its order', () => {
    const out = planConsult({ ...emptyDraft(TODAY), goals: ['Mais um'] }, [goal('a', TODAY, 0), goal('b', TODAY, 3)], TODAY)
    expect('plan' in out && out.plan.goals).toEqual([{ text: 'Mais um', position: 4 }])
  })
})

describe('editing a note', () => {
  it('needs a date not after today and some text', () => {
    expect(validateNote('2026-12-05', ' ', TODAY)).toEqual({ date: 'A data não pode ser depois de hoje.', text: 'Escreva a nota.' })
    expect(validateNote('2026-12-04', 'Avaliação inicial', TODAY)).toEqual({})
  })
})
