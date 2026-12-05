import {
  activityLabel,
  buildRows,
  readActivityLevel,
  countBy,
  daysBetween,
  endingLabel,
  feedbackLabel,
  filterPatients,
  lisbonToday,
  nextConsultLabel,
  planLabel,
  reactivatedStatus,
  relativeDay,
  sparkPoints,
  validatePatient,
  weightChangeLabel,
  type Patient,
} from './model'

// Made-up patients only.
const TODAY = '2026-12-02'
const patient = (id: string, name: string, over: Partial<Patient> = {}): Patient => ({
  id,
  name,
  email: `${id}@exemplo.pt`,
  on_glp1: false,
  status: 'active',
  invited_at: '2026-10-01T10:00:00Z',
  activated_at: '2026-10-02T10:00:00Z',
  next_consult_date: null,
  activity_level: null,
  ...over,
})

const ana = patient('ana', 'Ana Martins', { on_glp1: true, next_consult_date: '2026-12-07' })
const bruno = patient('bruno', 'Bruno Costa')
const diogo = patient('diogo', 'Diogo Reis')
const eva = patient('eva', 'Éva Lopes', { status: 'invited', activated_at: null })

const rows = buildRows(
  [ana, bruno, diogo, eva],
  [
    { patient_id: 'ana', start_date: '2026-09-01', end_date: '2026-12-15' },
    { patient_id: 'ana', start_date: '2026-05-01', end_date: '2026-08-31' },
    { patient_id: 'bruno', start_date: '2026-10-15', end_date: '2027-01-15' },
    { patient_id: 'diogo', start_date: '2026-08-01', end_date: '2026-12-07' },
  ],
  [
    { patient_id: 'ana', measured_on: '2026-11-01', value: 80.2 },
    { patient_id: 'ana', measured_on: '2026-09-01', value: 86.5 },
    { patient_id: 'bruno', measured_on: '2026-10-15', value: 95 },
  ],
  [
    { patient_id: 'ana', submitted_at: '2026-11-30T10:00:00Z', read_at: '2026-11-30T12:00:00Z' },
    { patient_id: 'ana', submitted_at: '2026-11-23T10:00:00Z', read_at: '2026-11-23T12:00:00Z' },
    { patient_id: 'bruno', submitted_at: '2026-12-02T08:00:00Z', read_at: null },
  ],
  TODAY,
)
const row = (id: string) => rows.find((r) => r.id === id)!

describe('buildRows', () => {
  it('marks "Consentimento por registar" only when the consents are known and she has none (INU-59)', () => {
    const [bruno] = buildRows([rows[0]], [], [], [], TODAY)
    expect(bruno.consentMissing).toBe(false)
    expect(buildRows([rows[0]], [], [], [], TODAY, new Set())[0].consentMissing).toBe(true)
    expect(buildRows([rows[0]], [], [], [], TODAY, new Set([rows[0].id]))[0].consentMissing).toBe(false)
  })

  it('shows the plan running today', () => {
    expect(row('ana').plan).toEqual({ start: '2026-09-01', end: '2026-12-15' })
    expect(row('eva').plan).toBeNull()
  })
  it('flags a plan that ends in the next 7 days', () => {
    expect(row('diogo').planEndsInDays).toBe(5)
    expect(row('ana').planEndsInDays).toBeNull()
  })
  it('orders weights by date', () => {
    expect(row('ana').weights).toEqual([86.5, 80.2])
  })
  it('counts sent feedback and the ones not read yet', () => {
    expect(row('ana')).toMatchObject({ feedbackCount: 2, unreadFeedback: 0, lastFeedbackAt: '2026-11-30T10:00:00Z' })
    expect(row('bruno')).toMatchObject({ feedbackCount: 1, unreadFeedback: 1 })
  })
  it('shows the next plan when none runs today, else the last one', () => {
    const [next] = buildRows([bruno], [{ patient_id: 'bruno', start_date: '2027-01-10', end_date: '2027-03-10' }], [], [], TODAY)
    expect(next.plan?.start).toBe('2027-01-10')
    const [last] = buildRows(
      [bruno],
      [
        { patient_id: 'bruno', start_date: '2026-01-01', end_date: '2026-03-01' },
        { patient_id: 'bruno', start_date: '2026-04-01', end_date: '2026-06-01' },
      ],
      [],
      [],
      TODAY,
    )
    expect(last.plan?.end).toBe('2026-06-01')
    expect(last.planEndsInDays).toBeNull()
  })
})

describe('search and filters', () => {
  it('searches name or email, ignoring accents and case, sorted by name', () => {
    expect(filterPatients(rows, 'eva', 'all').map((r) => r.id)).toEqual(['eva'])
    expect(filterPatients(rows, 'BRUNO@', 'all').map((r) => r.id)).toEqual(['bruno'])
    expect(filterPatients(rows, '', 'all').map((r) => r.name)).toEqual(['Ana Martins', 'Bruno Costa', 'Diogo Reis', 'Éva Lopes'])
  })
  it('filters by group, unread feedback and plan ending', () => {
    expect(filterPatients(rows, '', 'glp1').map((r) => r.id)).toEqual(['ana'])
    expect(filterPatients(rows, '', 'no-glp1')).toHaveLength(3)
    expect(filterPatients(rows, '', 'unread').map((r) => r.id)).toEqual(['bruno'])
    expect(filterPatients(rows, '', 'ending').map((r) => r.id)).toEqual(['diogo'])
    expect(countBy(rows, 'all')).toBe(4)
  })
})

describe('texts', () => {
  it('writes plan dates the short Portuguese way', () => {
    expect(planLabel({ start: '2026-09-01', end: '2026-12-15' })).toBe('1 set – 15 dez 2026')
    expect(planLabel({ start: '2026-10-15', end: '2027-01-15' })).toBe('15 out 2026 – 15 jan 2027')
    expect(planLabel(null)).toBe('Ainda sem plano')
  })
  it('asks to book the next consult when a plan is ending', () => {
    expect(endingLabel(5)).toBe('Acaba em 5 dias · marque também a próxima consulta')
    expect(endingLabel(1)).toMatch(/^Acaba amanhã/)
    expect(endingLabel(0)).toMatch(/^Acaba hoje/)
    expect(endingLabel(null)).toBeNull()
  })
  it('shows the next consult or "Por marcar"', () => {
    expect(nextConsultLabel('2026-12-07', TODAY)).toBe('7 dez')
    expect(nextConsultLabel('2027-01-07', TODAY)).toBe('7 jan 2027')
    expect(nextConsultLabel(null, TODAY)).toBe('Por marcar')
  })
  it('shows the weight change as a trend, with a real minus sign', () => {
    expect(weightChangeLabel([86.5, 80.2])).toBe('−6,3 kg')
    expect(weightChangeLabel([80, 81.25])).toBe('+1,3 kg')
    expect(weightChangeLabel([80, 80])).toBe('0,0 kg')
    expect(weightChangeLabel([95])).toBe('—')
  })
  it('says how long ago, in days or weeks', () => {
    expect(relativeDay('2026-12-02T08:00:00Z', TODAY)).toBe('hoje')
    expect(relativeDay('2026-12-01T08:00:00Z', TODAY)).toBe('ontem')
    expect(relativeDay('2026-11-30T08:00:00Z', TODAY)).toBe('há 2 dias')
    expect(relativeDay('2026-11-25T08:00:00Z', TODAY)).toBe('há 1 semana')
    expect(relativeDay('2026-11-10T08:00:00Z', TODAY)).toBe('há 3 semanas')
    expect(relativeDay('2026-08-10T08:00:00Z', TODAY)).toBe('10 ago 2026')
  })
  it('puts unread feedback first in the feedback column', () => {
    expect(feedbackLabel(row('bruno'), TODAY)).toBe('Por ler · hoje')
    expect(feedbackLabel(row('ana'), TODAY)).toBe('Semana 2 · há 2 dias')
    expect(feedbackLabel(row('eva'), TODAY)).toBe('—')
  })
})

describe('dates', () => {
  it('counts days and takes today in Lisbon', () => {
    expect(daysBetween('2026-12-02', '2026-12-07')).toBe(5)
    // 23:30 UTC on 31 March is already 1 April in Lisbon (summer time).
    expect(lisbonToday(new Date('2026-03-31T23:30:00Z'))).toBe('2026-04-01')
  })
})

describe('sparkPoints', () => {
  it('draws the highest weight at the top and needs two weights', () => {
    expect(sparkPoints([90, 80], 90, 24)).toBe('2,2 88,22')
    expect(sparkPoints([80], 90, 24)).toBe('')
  })
})

describe('access to the app', () => {
  it('reactivating gives back the status she had', () => {
    expect(reactivatedStatus({ activated_at: '2026-10-02T10:00:00Z' })).toBe('active')
    expect(reactivatedStatus({ activated_at: null })).toBe('invited')
  })
})

describe('validatePatient', () => {
  it('asks for name, a valid email when one is written, the group and the consult date', () => {
    const result = validatePatient({ name: ' ', email: 'sem-arroba', group: '', first_consult_date: '' }, 'new')
    expect(result).toEqual({
      errors: {
        name: 'Escreva o nome.',
        email: 'Escreva um email válido.',
        group: 'Escolha o grupo.',
        first_consult_date: 'Escreva a data da consulta.',
      },
    })
  })
  it('creates her without an email, with the consult date', () => {
    expect(validatePatient({ name: '  Gil   Matos ', email: ' ', group: 'no-glp1', first_consult_date: '2026-12-02' }, 'new')).toEqual({
      draft: { name: 'Gil Matos', email: null, on_glp1: false, first_consult_date: '2026-12-02' },
    })
  })
  it('tidies the email', () => {
    expect(validatePatient({ name: 'Ana', email: ' Ana.M@Exemplo.PT ', group: 'glp1', first_consult_date: '2026-12-02' }, 'new')).toEqual({
      draft: { name: 'Ana', email: 'ana.m@exemplo.pt', on_glp1: true, first_consult_date: '2026-12-02' },
    })
  })
  it('editing does not touch the consult date', () => {
    expect(validatePatient({ name: 'Ana', email: '', group: 'glp1', first_consult_date: '' }, 'edit')).toEqual({
      draft: { name: 'Ana', email: null, on_glp1: true },
    })
  })
  it('a patient already invited keeps an email', () => {
    expect(validatePatient({ name: 'Eva', email: '', group: 'glp1', first_consult_date: '' }, 'edit', true)).toEqual({
      errors: { email: 'Esta paciente já foi convidada: o email é necessário.' },
    })
  })
})

describe('filters by app status', () => {
  it('counts each status', () => {
    const mixed = buildRows(
      [
        patient('gil', 'Gil Matos', { status: 'no_app', email: null, invited_at: null, activated_at: null }),
        patient('eva', 'Eva Lopes', { status: 'invited', activated_at: null }),
        patient('ana', 'Ana Martins'),
      ],
      [],
      [],
      [],
      TODAY,
    )
    expect(countBy(mixed, 'app-no_app')).toBe(1)
    expect(filterPatients(mixed, '', 'app-invited').map((r) => r.id)).toEqual(['eva'])
    expect(filterPatients(mixed, 'gil', 'all').map((r) => r.id)).toEqual(['gil'])
  })
})


describe('activity level (INU-68)', () => {
  it('names each level, and "Por definir" while empty', () => {
    expect(activityLabel('sedentary')).toBe('Sedentária')
    expect(activityLabel('moderate')).toBe('Atividade moderada')
    expect(activityLabel('intense')).toBe('Atividade intensa')
    expect(activityLabel(null)).toBe('Por definir')
  })

  it('reads the select: empty is "Por definir", anything else unknown is refused', () => {
    expect(readActivityLevel('')).toBeNull()
    expect(readActivityLevel('moderate')).toBe('moderate')
    expect(readActivityLevel('very_intense')).toBeUndefined()
  })

  it('filters and counts by level, whatever the app status', () => {
    const mixed = buildRows(
      [
        patient('gil', 'Gil Matos', { status: 'no_app', email: null, activity_level: 'sedentary' }),
        patient('eva', 'Eva Lopes', { status: 'invited', activity_level: 'intense' }),
        patient('ana', 'Ana Martins', { activity_level: 'sedentary' }),
        patient('rui', 'Rita Sousa'),
      ],
      [],
      [],
      [],
      TODAY,
    )
    expect(filterPatients(mixed, '', 'activity-sedentary').map((r) => r.id)).toEqual(['ana', 'gil'])
    expect(filterPatients(mixed, '', 'activity-intense').map((r) => r.id)).toEqual(['eva'])
    expect(countBy(mixed, 'activity-moderate')).toBe(0)
    expect(filterPatients(mixed, '', 'activity-none').map((r) => r.id)).toEqual(['rui'])
  })
})
