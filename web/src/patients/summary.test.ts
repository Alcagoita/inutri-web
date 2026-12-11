import {
  feedbackWeek,
  patientHref,
  planLine,
  readPatientRoute,
  statusLine,
  summaryCards,
  validateConsults,
  type PatientDetail,
  type PatientPageData,
} from './summary'

// Made-up patients only.
const TODAY = '2026-12-03'

const ana: PatientDetail = {
  id: 'p1',
  name: 'Ana Martins',
  email: 'ana.m@exemplo.pt',
  on_glp1: true,
  status: 'active',
  invited_at: '2026-08-30T10:00:00Z',
  activated_at: '2026-09-01T10:00:00Z',
  first_consult_date: '2026-09-01',
  next_consult_date: '2026-12-07',
  activity_level: null,
}

const gil: PatientDetail = {
  id: 'p3',
  name: 'Gil Matos',
  email: null,
  on_glp1: false,
  status: 'no_app',
  invited_at: null,
  activated_at: null,
  first_consult_date: '2026-11-20',
  next_consult_date: null,
  activity_level: null,
}

const anaData: PatientPageData = {
  patient: ana,
  plans: [{ start_date: '2026-09-01', end_date: '2026-12-15' }],
  measures: [
    { measured_on: '2026-11-16', kind: 'weight', value: 86.1 },
    { measured_on: '2026-09-01', kind: 'weight', value: 92.4 },
    { measured_on: '2026-09-01', kind: 'waist', value: 101 },
    { measured_on: '2026-11-16', kind: 'waist', value: 94 },
  ],
  doses: [
    { taken_on: '2026-09-29', medication: 'semaglutido', dose_mg: 2.5 },
    { taken_on: '2026-10-27', medication: 'semaglutido', dose_mg: 5 },
  ],
  feedback: [{ week_start: '2026-11-18', submitted_at: '2026-12-01T09:00:00Z' }],
}

describe('summary', () => {
  it('shows her latest weight, waist, dose and feedback, compared only with herself', () => {
    expect(summaryCards(anaData, TODAY)).toEqual([
      { title: 'Peso (16 nov)', value: '86,1 kg', note: '−6,3 kg desde 1 set' },
      { title: 'Perímetro da cintura (16 nov)', value: '94 cm', note: '−7 cm desde 1 set' },
      { title: 'Última dose registada', value: '5 mg', note: 'semaglutido · a 27 out' },
      { title: 'Feedback semanal', value: 'Semana 12', note: 'enviado há 2 dias' },
    ])
  })

  it('a patient without the app: no data yet, and the feedback says it comes from the app', () => {
    const cards = summaryCards({ patient: gil, plans: [], measures: [], doses: [], feedback: [] }, TODAY)
    expect(cards).toEqual([
      { title: 'Peso', value: '—', note: 'Ainda sem registos' },
      { title: 'Perímetro da cintura', value: '—', note: 'Ainda sem registos' },
      { title: 'Feedback semanal', value: '—', note: 'Sem dados da app' },
    ])
  })

  it('a patient without the app still shows the measurements recorded at the consult', () => {
    const cards = summaryCards(
      { patient: gil, plans: [], measures: [{ measured_on: '2026-11-20', kind: 'weight', value: 70 }], doses: [], feedback: [] },
      TODAY,
    )
    expect(cards[0]).toEqual({ title: 'Peso (20 nov)', value: '70,0 kg', note: 'Primeiro registo' })
  })

  it('shows a gain with a plus sign, as a trend and not a score', () => {
    const cards = summaryCards(
      {
        ...anaData,
        measures: [
          { measured_on: '2026-11-01', kind: 'weight', value: 80 },
          { measured_on: '2026-11-15', kind: 'weight', value: 80.4 },
        ],
      },
      TODAY,
    )
    expect(cards[0].note).toBe('+0,4 kg desde 1 nov')
  })

  it('an active patient with no feedback yet, and a GLP-1 patient with no dose', () => {
    const cards = summaryCards({ ...anaData, doses: [], feedback: [] }, TODAY)
    expect(cards[2]).toEqual({ title: 'Última dose registada', value: '—', note: 'Ainda sem doses registadas' })
    expect(cards[3].note).toBe('Ainda sem feedback')
  })

  it('shows the target weight next to the current weight (INU-88)', () => {
    expect(summaryCards({ ...anaData, target_weight_kg: 78 }, TODAY)[0]).toEqual({
      title: 'Peso (16 nov)',
      value: '86,1 kg',
      note: '−6,3 kg desde 1 set',
      aside: 'Objetivo 78,0 kg',
    })
    const none = summaryCards({ patient: gil, plans: [], measures: [], doses: [], feedback: [], target_weight_kg: 64.5 }, TODAY)
    expect(none[0]).toEqual({ title: 'Peso', value: '—', note: 'Ainda sem registos', aside: 'Objetivo 64,5 kg' })
    expect(summaryCards({ ...anaData, target_weight_kg: null }, TODAY)[0].aside).toBeUndefined()
  })

  it('counts the feedback weeks from the first consult', () => {
    expect(feedbackWeek('2026-09-02', '2026-09-01')).toBe(1)
    expect(feedbackWeek('2026-09-09', '2026-09-01')).toBe(2)
    expect(feedbackWeek('2026-11-18', '2026-09-01')).toBe(12)
  })
})

describe('header', () => {
  it('names the app status, with its date when there is one', () => {
    expect(statusLine(ana, TODAY)).toBe('Ativa desde 1 set')
    expect(statusLine({ ...ana, status: 'invited', activated_at: null, invited_at: '2026-12-02T10:00:00Z' }, TODAY)).toBe(
      'Convidada a 2 dez',
    )
    expect(statusLine(gil, TODAY)).toBe('Sem app')
    expect(statusLine({ ...ana, status: 'deactivated' }, TODAY)).toBe('Desativada')
  })

  it('shows the running plan, else the next, else the last', () => {
    expect(planLine(anaData.plans, TODAY)).toBe('Plano ativo · 1 set – 15 dez 2026')
    expect(planLine([{ start_date: '2027-01-05', end_date: '2027-03-01' }], TODAY)).toBe('Próximo plano · 5 jan – 1 mar 2027')
    expect(planLine([{ start_date: '2026-06-01', end_date: '2026-08-31' }], TODAY)).toBe('Último plano · 1 jun – 31 ago 2026')
    expect(planLine([], TODAY)).toBe('Ainda sem plano')
  })
})

describe('consult dates', () => {
  it('needs the first consult; the next one is optional', () => {
    expect(validateConsults({ first_consult_date: '', next_consult_date: '' })).toEqual({
      errors: { first_consult_date: 'Escreva a data da primeira consulta.' },
    })
    expect(validateConsults({ first_consult_date: '2026-11-20', next_consult_date: '' })).toEqual({
      dates: { first_consult_date: '2026-11-20', next_consult_date: null },
    })
  })

  it('the next consult is not before the first', () => {
    expect(validateConsults({ first_consult_date: '2026-11-20', next_consult_date: '2026-11-01' })).toEqual({
      errors: { next_consult_date: 'A próxima consulta não pode ser antes da primeira.' },
    })
  })
})

describe('address', () => {
  it('reads and writes the patient page address', () => {
    expect(patientHref('p1')).toBe('#/pacientes/p1')
    expect(patientHref('p1', 'ficha')).toBe('#/pacientes/p1/ficha')
    expect(readPatientRoute('#/pacientes/p1')).toEqual({ id: 'p1', tab: 'resumo' })
    expect(readPatientRoute('#/pacientes/p1/plano')).toEqual({ id: 'p1', tab: 'plano' })
    expect(readPatientRoute('#/pacientes/p1/consultas')).toEqual({ id: 'p1', tab: 'consultas' })
    expect(readPatientRoute('#/pacientes/p1/outra')).toBeNull()
    expect(readPatientRoute('#/alimentos')).toBeNull()
    expect(readPatientRoute('#/')).toBeNull()
  })
})
