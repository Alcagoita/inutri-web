// Open periods and requests from the app (INU-96). Made-up data only.
import {
  decisionError,
  decisionNotice,
  pendingRequests,
  periodDays,
  periodForm,
  periodIsOver,
  sortPeriods,
  validatePeriod,
  weekdayOf,
  type Appointment,
  type ConsultType,
  type Location,
  type Period,
  type PeriodForm,
} from './model'

const types: ConsultType[] = [
  { id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 60, active: true },
  { id: 't2', name: 'Seguimento', duration_minutes: 30, price_eur: 40, active: true },
  { id: 't3', name: 'Antiga', duration_minutes: 45, price_eur: null, active: false },
]
const locations: Location[] = [
  { id: 'l1', kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1', meeting_url: null, active: true },
  { id: 'l2', kind: 'online', name: 'Sala antiga', address: null, meeting_url: 'https://video.example', active: false },
]
const TODAY = '2026-12-14' // a Monday
const context = { types, locations, today: TODAY }
const form = (over: Partial<PeriodForm> = {}): PeriodForm => ({ ...periodForm(TODAY, types, locations), ...over })

const period = (over: Partial<Period> = {}): Period => ({
  id: 'av1', location_id: 'l1', on_date: null, weekday: 0, valid_from: '2026-12-14', valid_until: null,
  starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t1'], ...over,
})

describe('periodForm', () => {
  it('starts weekly on the weekday of today, with the active location and every active type', () => {
    expect(periodForm(TODAY, types, locations)).toEqual({
      repeat: 'weekly', date: TODAY, weekday: '0', valid_from: TODAY, valid_until: '',
      starts: '09:00', ends: '13:00', location_id: 'l1', consult_type_ids: ['t1', 't2'],
    })
    expect(weekdayOf('2026-12-20')).toBe(6)
  })
})

describe('validatePeriod', () => {
  it('makes a weekly period with an optional last day', () => {
    expect(validatePeriod(form({ weekday: '2', valid_until: '2027-03-31' }), context)).toEqual({
      draft: {
        on_date: null, weekday: 2, valid_from: TODAY, valid_until: '2027-03-31',
        location_id: 'l1', starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t1', 't2'],
      },
    })
    expect(validatePeriod(form(), context)).toMatchObject({ draft: { valid_until: null } })
  })

  it('makes a one-day period without the weekly fields', () => {
    expect(validatePeriod(form({ repeat: 'once', date: '2026-12-19', consult_type_ids: ['t2'] }), context)).toEqual({
      draft: {
        on_date: '2026-12-19', weekday: null, valid_from: null, valid_until: null,
        location_id: 'l1', starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t2'],
      },
    })
  })

  it('refuses a past day, hours the wrong way round, and a type longer than the hours', () => {
    expect(validatePeriod(form({ repeat: 'once', date: '2026-12-13' }), context)).toEqual({
      errors: { date: 'Escolha um dia de hoje em diante.' },
    })
    expect(validatePeriod(form({ starts: '13:00', ends: '09:00' }), context)).toEqual({
      errors: { ends: 'A hora de fim tem de ser depois da hora de início.' },
    })
    expect(validatePeriod(form({ starts: '09:00', ends: '09:45' }), context)).toEqual({
      errors: { ends: '«Primeira consulta» dura 1 h: não cabe neste horário.' },
    })
    expect(validatePeriod(form({ starts: '9h', ends: '' }), context)).toMatchObject({
      errors: { starts: expect.any(String), ends: expect.any(String) },
    })
  })

  it('needs an active location, an active type, and a last day after the first', () => {
    expect(validatePeriod(form({ location_id: 'l2', consult_type_ids: ['t3'], valid_until: '2026-12-01' }), context)).toEqual({
      errors: {
        location_id: 'Escolha o local.',
        consult_type_ids: 'Escolha pelo menos um tipo de consulta.',
        valid_until: 'O último dia tem de ser depois do primeiro.',
      },
    })
    expect(validatePeriod(form({ valid_from: '2026-11-01', valid_until: '2026-12-01' }), context)).toEqual({
      errors: { valid_until: 'O último dia já passou.' },
    })
  })

  it('keeps only the active types that were chosen', () => {
    expect(validatePeriod(form({ consult_type_ids: ['t2', 't3'] }), context)).toMatchObject({ draft: { consult_type_ids: ['t2'] } })
  })
})

describe('periods in the list', () => {
  it('says the days of a period', () => {
    expect(periodDays(period())).toBe('Todas as segundas-feiras, a partir de 14 de dezembro de 2026')
    expect(periodDays(period({ weekday: 5, valid_until: '2027-03-31' }))).toBe(
      'Todos os sábados, de 14 de dezembro de 2026 a 31 de março de 2027',
    )
    expect(periodDays(period({ on_date: '2026-12-19', weekday: null, valid_from: null }))).toBe('sábado, 19 de dezembro')
  })

  it('puts running periods first and those that are over last', () => {
    const over = period({ id: 'old', on_date: '2026-12-01', weekday: null, valid_from: null })
    const friday = period({ id: 'fri', weekday: 4 })
    const monday = period({ id: 'mon', weekday: 0, starts_at: '14:00' })
    const once = period({ id: 'once', on_date: '2026-12-19', weekday: null, valid_from: null })
    expect(periodIsOver(over, TODAY)).toBe(true)
    expect(periodIsOver(period({ valid_until: TODAY }), TODAY)).toBe(false)
    expect(sortPeriods([over, once, friday, monday], TODAY).map((p) => p.id)).toEqual(['mon', 'fri', 'once', 'old'])
  })
})

describe('requests', () => {
  const request = (over: Partial<Appointment>): Appointment => ({
    id: 'r', patient_id: 'p1', consult_type_id: 't2', location_id: 'l1',
    starts_at: '2026-12-15T10:00:00.000Z', ends_at: '2026-12-15T10:30:00.000Z', price_eur: 40, status: 'requested', ...over,
  })

  it('lists requests from patients still waiting, earliest first, leaving out those that ended', () => {
    const list = [
      request({ id: 'later', starts_at: '2026-12-20T10:00:00.000Z', ends_at: '2026-12-20T10:30:00.000Z' }),
      request({ id: 'soon' }),
      request({ id: 'past', starts_at: '2026-12-01T10:00:00.000Z', ends_at: '2026-12-01T10:30:00.000Z' }),
      request({ id: 'confirmed', status: 'confirmed' }),
      request({ id: 'public', patient_id: null }),
    ]
    expect(pendingRequests(list, new Date('2026-12-14T00:00:00Z')).map((a) => a.id)).toEqual(['soon', 'later'])
  })

  it('says whether the patient got the email', () => {
    expect(decisionNotice('confirmed', true)).toBe('Consulta confirmada. A paciente é avisada na app e por email.')
    expect(decisionNotice('declined', false)).toBe('Pedido recusado. A paciente é avisada na app; o email não seguiu.')
    expect(decisionError('not_requested')).toMatch(/já não está à espera/)
    expect(decisionError('not_allowed')).toMatch(/Entre de novo/)
    expect(decisionError(undefined)).toBe('Não foi possível guardar a decisão. Tente outra vez.')
  })
})
